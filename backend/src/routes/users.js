const express = require('express');
const { z } = require('zod');
const { query } = require('../config/database');
const { getClient } = require('../config/redis');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validate');

const router = express.Router();

// GET /api/v1/users/me
router.get('/me', authenticate, async (req, res) => {
  try {
    const result = await query(
      `SELECT id, phone, name, plan, sensitivity, cloud_ai_on, local_only, device_token, created_at
       FROM users WHERE id = $1`,
      [req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    const stats = await query(
      `SELECT
         COUNT(*) FILTER (WHERE action_taken = 'blocked') AS total_blocked,
         COUNT(*) FILTER (WHERE action_taken = 'forwarded') AS total_forwarded,
         COUNT(*) AS total_calls
       FROM calls WHERE user_id = $1`,
      [req.user.id]
    );

    res.json({ ...result.rows[0], stats: stats.rows[0] });
  } catch (err) {
    console.error('Get user error:', err);
    res.status(500).json({ error: 'internal_error' });
  }
});

// PATCH /api/v1/users/me
router.patch(
  '/me',
  authenticate,
  validate(
    z.object({
      name: z.string().max(100).optional(),
      sensitivity: z.enum(['low', 'medium', 'high']).optional(),
      cloud_ai_on: z.boolean().optional(),
      local_only: z.boolean().optional(),
      device_token: z.string().max(500).optional(),
    })
  ),
  async (req, res) => {
    try {
      const { name, sensitivity, cloud_ai_on, local_only, device_token } = req.validated;

      const result = await query(
        `UPDATE users
         SET name = COALESCE($1, name),
             sensitivity = COALESCE($2, sensitivity),
             cloud_ai_on = COALESCE($3, cloud_ai_on),
             local_only = COALESCE($4, local_only),
             device_token = COALESCE($5, device_token),
             updated_at = now()
         WHERE id = $6
         RETURNING id, phone, name, plan, sensitivity, cloud_ai_on, local_only`,
        [name, sensitivity, cloud_ai_on, local_only, device_token, req.user.id]
      );

      res.json(result.rows[0]);
    } catch (err) {
      console.error('Update user error:', err);
      res.status(500).json({ error: 'internal_error' });
    }
  }
);

// DELETE /api/v1/users/me — GDPR right to erasure
router.delete('/me', authenticate, async (req, res) => {
  try {
    const redis = await getClient();

    await query('DELETE FROM calls WHERE user_id = $1', [req.user.id]);
    await query('DELETE FROM spam_reports WHERE user_id = $1', [req.user.id]);
    await query('DELETE FROM api_keys WHERE user_id = $1', [req.user.id]);
    await query('DELETE FROM users WHERE id = $1', [req.user.id]);

    await redis.del(`user:session:${req.user.id}`);
    await redis.del(`ratelimit:api:${req.user.id}`);
    await redis.del(`ratelimit:cloud:${req.user.id}`);

    res.json({ message: 'Account and all associated data deleted' });
  } catch (err) {
    console.error('Delete account error:', err);
    res.status(500).json({ error: 'internal_error' });
  }
});

module.exports = router;
