const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { z } = require('zod');
const { query } = require('../config/database');
const { getClient } = require('../config/redis');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validate');

const router = express.Router();

const CLASSIFICATIONS = ['scam', 'promotional', 'delivery', 'personal', 'emergency', 'banking', 'business', 'unknown'];
const ACTIONS = ['blocked', 'forwarded', 'user_accepted', 'user_rejected', 'timeout'];

// POST /api/v1/calls — Create call record, returns call_id for WebSocket session
router.post(
  '/',
  authenticate,
  validate(
    z.object({
      caller_number: z.string().min(7).max(20),
    })
  ),
  async (req, res) => {
    try {
      const { caller_number } = req.validated;
      const callId = uuidv4();

      const result = await query(
        `INSERT INTO calls (id, user_id, caller_number, action_taken)
         VALUES ($1, $2, $3, 'timeout')
         RETURNING id, caller_number, created_at`,
        [callId, req.user.id, caller_number]
      );

      const redis = await getClient();
      await redis.set(
        `call:live:${callId}`,
        JSON.stringify({ call_id: callId, user_id: req.user.id, caller_number, transcript: '', turn: 0 }),
        { EX: 600 }
      );

      res.status(201).json(result.rows[0]);
    } catch (err) {
      console.error('Create call error:', err);
      res.status(500).json({ error: 'internal_error' });
    }
  }
);

// POST /api/v1/calls/:id/transcript — Append transcript chunk
router.post(
  '/:id/transcript',
  authenticate,
  validate(z.object({ chunk: z.string().max(5000), is_final: z.boolean().optional() })),
  async (req, res) => {
    try {
      const { chunk, is_final } = req.validated;

      const redis = await getClient();
      const liveKey = `call:live:${req.params.id}`;
      const liveData = await redis.get(liveKey);
      if (!liveData) {
        return res.status(404).json({ error: 'call_not_found', message: 'Call session not found or expired' });
      }

      const live = JSON.parse(liveData);
      if (live.user_id !== req.user.id) {
        return res.status(403).json({ error: 'forbidden' });
      }

      live.transcript = (live.transcript + ' ' + chunk).trim();
      await redis.set(liveKey, JSON.stringify(live), { EX: 600 });

      if (is_final) {
        await query('UPDATE calls SET transcript = $1 WHERE id = $2 AND user_id = $3', [
          live.transcript,
          req.params.id,
          req.user.id,
        ]);
      }

      res.json({ received: true, transcript_length: live.transcript.length });
    } catch (err) {
      console.error('Transcript error:', err);
      res.status(500).json({ error: 'internal_error' });
    }
  }
);

// POST /api/v1/calls/:id/classify — Trigger cloud AI classification
router.post('/:id/classify', authenticate, async (req, res) => {
  try {
    const redis = await getClient();
    const liveData = await redis.get(`call:live:${req.params.id}`);
    if (!liveData) {
      return res.status(404).json({ error: 'call_not_found' });
    }
    const live = JSON.parse(liveData);
    if (live.user_id !== req.user.id) {
      return res.status(403).json({ error: 'forbidden' });
    }

    const { Queue } = require('bullmq');
    const classifyQueue = new Queue('classify', {
      connection: { url: process.env.REDIS_URL },
    });

    const job = await classifyQueue.add('classify', {
      call_id: req.params.id,
      user_id: req.user.id,
      caller_number: live.caller_number,
      transcript: live.transcript,
      turn_count: live.turn,
    });

    res.json({ job_id: job.id, status: 'queued', message: 'Classification queued' });
  } catch (err) {
    console.error('Classify route error:', err);
    res.status(500).json({ error: 'internal_error' });
  }
});

// PUT /api/v1/calls/:id/action — Record action taken
router.put(
  '/:id/action',
  authenticate,
  validate(
    z.object({
      action_taken: z.enum(ACTIONS),
      classification: z.enum(CLASSIFICATIONS).optional(),
      confidence: z.number().min(0).max(1).optional(),
      urgency_score: z.number().min(0).max(1).optional(),
      ai_summary: z.string().max(2000).optional(),
      duration_secs: z.number().int().min(0).optional(),
    })
  ),
  async (req, res) => {
    try {
      const { action_taken, classification, confidence, urgency_score, ai_summary, duration_secs } = req.validated;

      const result = await query(
        `UPDATE calls
         SET action_taken = $1,
             classification = COALESCE($2, classification),
             confidence = COALESCE($3, confidence),
             urgency_score = COALESCE($4, urgency_score),
             ai_summary = COALESCE($5, ai_summary),
             duration_secs = COALESCE($6, duration_secs)
         WHERE id = $7 AND user_id = $8
         RETURNING *`,
        [action_taken, classification, confidence, urgency_score, ai_summary, duration_secs, req.params.id, req.user.id]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'call_not_found' });
      }

      res.json(result.rows[0]);
    } catch (err) {
      console.error('Action update error:', err);
      res.status(500).json({ error: 'internal_error' });
    }
  }
);

// GET /api/v1/calls — List call history (paginated)
router.get('/', authenticate, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(50, parseInt(req.query.limit) || 20);
    const offset = (page - 1) * limit;
    const classification = req.query.classification;
    const action = req.query.action;

    const maxRecords = req.user.plan === 'premium' ? null : 200;

    let whereClause = 'WHERE user_id = $1';
    const params = [req.user.id];
    let paramIdx = 2;

    if (classification) {
      whereClause += ` AND classification = $${paramIdx++}`;
      params.push(classification);
    }
    if (action) {
      whereClause += ` AND action_taken = $${paramIdx++}`;
      params.push(action);
    }

    const countResult = await query(`SELECT COUNT(*) FROM calls ${whereClause}`, params);
    const total = parseInt(countResult.rows[0].count);

    params.push(limit, offset);
    const result = await query(
      `SELECT id, caller_number, classification, confidence, urgency_score,
              ai_summary, action_taken, escalated, duration_secs, created_at
       FROM calls ${whereClause}
       ORDER BY created_at DESC
       LIMIT $${paramIdx++} OFFSET $${paramIdx}`,
      params
    );

    res.json({
      data: result.rows,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      plan_limit: maxRecords,
    });
  } catch (err) {
    console.error('List calls error:', err);
    res.status(500).json({ error: 'internal_error' });
  }
});

// GET /api/v1/calls/:id — Get single call
router.get('/:id', authenticate, async (req, res) => {
  try {
    const result = await query(
      'SELECT * FROM calls WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'call_not_found' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('Get call error:', err);
    res.status(500).json({ error: 'internal_error' });
  }
});

// DELETE /api/v1/calls/:id
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const result = await query(
      'DELETE FROM calls WHERE id = $1 AND user_id = $2 RETURNING id',
      [req.params.id, req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'call_not_found' });
    }

    res.json({ message: 'Call record deleted' });
  } catch (err) {
    console.error('Delete call error:', err);
    res.status(500).json({ error: 'internal_error' });
  }
});

module.exports = router;
