const express = require('express');
const { z } = require('zod');
const { query } = require('../config/database');
const { getClient } = require('../config/redis');
const { authenticate } = require('../middleware/auth');
const { validate, phoneSchema } = require('../middleware/validate');
const { spamReportLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

const AUTO_BLOCK_THRESHOLD = 5;
const SPAM_CACHE_TTL = 3600;

// GET /api/v1/spam/check?number=+91XXXXXXXXXX
router.get('/check', authenticate, async (req, res) => {
  try {
    const { number } = req.query;
    if (!number) {
      return res.status(400).json({ error: 'number_required', message: 'Query param ?number= is required' });
    }

    const redis = await getClient();
    const cacheKey = `spam:number:${number}`;
    const cached = await redis.get(cacheKey);
    if (cached) {
      return res.json({ ...JSON.parse(cached), source: 'cache' });
    }

    const result = await query(
      'SELECT phone_number, spam_score, report_count, categories, auto_blocked, last_reported FROM spam_numbers WHERE phone_number = $1',
      [number]
    );

    if (result.rows.length === 0) {
      const response = { phone_number: number, is_spam: false, spam_score: 0, report_count: 0, source: 'db' };
      await redis.set(cacheKey, JSON.stringify(response), { EX: SPAM_CACHE_TTL });
      return res.json(response);
    }

    const row = result.rows[0];
    const response = {
      phone_number: row.phone_number,
      is_spam: row.auto_blocked || row.spam_score >= 0.7,
      spam_score: row.spam_score,
      report_count: row.report_count,
      categories: row.categories,
      auto_blocked: row.auto_blocked,
      last_reported: row.last_reported,
      source: 'db',
    };

    await redis.set(cacheKey, JSON.stringify(response), { EX: SPAM_CACHE_TTL });
    res.json(response);
  } catch (err) {
    console.error('Spam check error:', err);
    res.status(500).json({ error: 'internal_error' });
  }
});

// POST /api/v1/spam/report
router.post(
  '/report',
  authenticate,
  spamReportLimiter,
  validate(
    z.object({
      phone_number: phoneSchema,
      category: z.string().max(30).optional(),
      notes: z.string().max(500).optional(),
    })
  ),
  async (req, res) => {
    try {
      const { phone_number, category, notes } = req.validated;

      await query(
        'INSERT INTO spam_reports (user_id, phone_number, category, notes) VALUES ($1, $2, $3, $4)',
        [req.user.id, phone_number, category, notes]
      );

      const existing = await query('SELECT id, report_count FROM spam_numbers WHERE phone_number = $1', [phone_number]);

      let spamEntry;
      if (existing.rows.length === 0) {
        const categories = category ? [category] : [];
        spamEntry = await query(
          `INSERT INTO spam_numbers (phone_number, categories, report_count, spam_score)
           VALUES ($1, $2, 1, 0.5)
           RETURNING *`,
          [phone_number, categories]
        );
      } else {
        const newCount = existing.rows[0].report_count + 1;
        const autoBlocked = newCount >= AUTO_BLOCK_THRESHOLD;
        const spamScore = Math.min(0.5 + newCount * 0.1, 1.0);

        spamEntry = await query(
          `UPDATE spam_numbers
           SET report_count = $1,
               auto_blocked = $2,
               spam_score = $3,
               last_reported = now(),
               categories = array_append(categories, $4)
           WHERE phone_number = $5
           RETURNING *`,
          [newCount, autoBlocked, spamScore, category, phone_number]
        );
      }

      const redis = await getClient();
      await redis.del(`spam:number:${phone_number}`);

      res.status(201).json({
        message: 'Report submitted',
        spam_entry: spamEntry.rows[0],
      });
    } catch (err) {
      console.error('Spam report error:', err);
      res.status(500).json({ error: 'internal_error' });
    }
  }
);

// GET /api/v1/spam/sync — Delta sync (returns numbers updated since last_sync)
router.get('/sync', authenticate, async (req, res) => {
  try {
    const since = req.query.since ? new Date(req.query.since) : new Date(Date.now() - 24 * 3600 * 1000);
    const limit = Math.min(parseInt(req.query.limit) || 500, 1000);

    const syncInterval = req.user.plan === 'premium' ? 3600 * 1000 : 24 * 3600 * 1000;

    const result = await query(
      `SELECT phone_number, spam_score, report_count, categories, auto_blocked, last_reported
       FROM spam_numbers
       WHERE last_reported > $1 OR created_at > $1
       ORDER BY spam_score DESC
       LIMIT $2`,
      [since.toISOString(), limit]
    );

    res.json({
      data: result.rows,
      count: result.rows.length,
      synced_at: new Date().toISOString(),
      next_sync_ms: syncInterval,
    });
  } catch (err) {
    console.error('Spam sync error:', err);
    res.status(500).json({ error: 'internal_error' });
  }
});

module.exports = router;
