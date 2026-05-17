const express = require('express');
const { z } = require('zod');
const axios = require('axios');
const { authenticate } = require('../middleware/auth');
const { cloudAILimiter } = require('../middleware/rateLimiter');
const { validate } = require('../middleware/validate');

const router = express.Router();

// POST /api/v1/ai/classify — Enqueue cloud AI classification
// Accepts both: { call_id, transcript } from web/WS clients
//          and: { caller_number, transcript } from native CloudAiClient (no call_id)
router.post(
  '/classify',
  authenticate,
  cloudAILimiter,
  validate(
    z.object({
      call_id:       z.string().uuid().optional(),
      transcript:    z.string().min(1).max(5000),
      caller_number: z.string().max(20).optional(),
      turn_count:    z.number().int().min(0).max(10).optional(),
    }).refine((d) => d.call_id || d.caller_number, {
      message: 'Either call_id or caller_number is required',
    })
  ),
  async (req, res) => {
    try {
      const { call_id, transcript, caller_number, turn_count } = req.validated;

      const { Queue } = require('bullmq');
      const classifyQueue = new Queue('classify', {
        connection: { url: process.env.REDIS_URL },
      });

      const job = await classifyQueue.add(
        'classify',
        {
          call_id,
          user_id: req.user.id,
          caller_number,
          transcript,
          turn_count: turn_count || 0,
        },
        {
          attempts: 3,
          backoff: { type: 'exponential', delay: 500 },
          removeOnComplete: 100,
          removeOnFail: 50,
        }
      );

      res.json({
        job_id: job.id,
        status: 'queued',
        estimated_ms: 1200,
        message: 'Classification job queued. Result will be pushed via WebSocket.',
      });
    } catch (err) {
      console.error('AI classify route error:', err);

      try {
        const fallbackRes = await axios.post(
          `${process.env.AI_WORKER_URL}/classify/sync`,
          { transcript: req.validated.transcript, caller_number: req.validated.caller_number },
          { timeout: parseInt(process.env.AI_WORKER_TIMEOUT_MS) || 2000 }
        );
        const d = fallbackRes.data;
        return res.json({
          category:   d.category   || 'unknown',
          confidence: d.confidence || 0.5,
          action:     d.action     || 'notify_user',
          ai_summary: d.ai_summary || d.summary || '',
          source:     'sync_fallback',
        });
      } catch (fallbackErr) {
        console.error('AI worker fallback also failed:', fallbackErr.message);
      }

      res.status(500).json({ error: 'internal_error', message: 'Classification service unavailable' });
    }
  }
);

module.exports = router;
