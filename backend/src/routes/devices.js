const express = require('express');
const router = express.Router();
const { query } = require('../config/database');
const { authenticate } = require('../middleware/auth');
const crypto = require('crypto');

/**
 * POST /api/v1/devices/register
 * Register device fingerprint and check/set free trial usage.
 * Called on first launch and after login.
 */
router.post('/register', authenticate, async (req, res) => {
  const { device_fingerprint, integrity_verdict, is_rooted, is_emulator } = req.body;
  const userId = req.user.id;

  if (!device_fingerprint || typeof device_fingerprint !== 'string') {
    return res.status(400).json({ error: 'invalid_fingerprint', message: 'device_fingerprint required' });
  }

  const safeFingerprint = crypto
    .createHash('sha256')
    .update(device_fingerprint)
    .digest('hex');

  try {
    const result = await query(
      `INSERT INTO device_usage
         (device_fingerprint, user_id, integrity_verdict, is_rooted, is_emulator, last_seen)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (device_fingerprint) DO UPDATE
         SET user_id = EXCLUDED.user_id,
             integrity_verdict = COALESCE(EXCLUDED.integrity_verdict, device_usage.integrity_verdict),
             is_rooted  = COALESCE(EXCLUDED.is_rooted, device_usage.is_rooted),
             is_emulator = COALESCE(EXCLUDED.is_emulator, device_usage.is_emulator),
             last_seen  = now()
       RETURNING *`,
      [safeFingerprint, userId, integrity_verdict || 'unknown', is_rooted || false, is_emulator || false]
    );

    const device = result.rows[0];

    return res.json({
      device_id: device.id,
      ai_calls_used: device.ai_calls_used,
      free_limit: device.free_limit,
      trial_exhausted: device.trial_exhausted,
      is_rooted: device.is_rooted,
      is_emulator: device.is_emulator,
    });
  } catch (err) {
    console.error('device register error:', err);
    return res.status(500).json({ error: 'server_error' });
  }
});

/**
 * POST /api/v1/devices/increment-usage
 * Increment AI call counter for device. Called after each AI-screened call.
 */
router.post('/increment-usage', authenticate, async (req, res) => {
  const { device_fingerprint } = req.body;
  if (!device_fingerprint) {
    return res.status(400).json({ error: 'invalid_fingerprint' });
  }

  const safeFingerprint = crypto
    .createHash('sha256')
    .update(device_fingerprint)
    .digest('hex');

  try {
    const result = await query(
      `UPDATE device_usage
         SET ai_calls_used = ai_calls_used + 1,
             trial_exhausted = (ai_calls_used + 1) >= free_limit,
             last_seen = now()
       WHERE device_fingerprint = $1
       RETURNING ai_calls_used, free_limit, trial_exhausted`,
      [safeFingerprint]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'device_not_found' });
    }

    const d = result.rows[0];
    return res.json({
      ai_calls_used: d.ai_calls_used,
      free_limit: d.free_limit,
      trial_exhausted: d.trial_exhausted,
    });
  } catch (err) {
    console.error('device increment error:', err);
    return res.status(500).json({ error: 'server_error' });
  }
});

/**
 * GET /api/v1/devices/status
 * Get device usage status by fingerprint.
 */
router.get('/status', authenticate, async (req, res) => {
  const { fingerprint } = req.query;
  if (!fingerprint) {
    return res.status(400).json({ error: 'fingerprint_required' });
  }

  const safeFingerprint = crypto
    .createHash('sha256')
    .update(String(fingerprint))
    .digest('hex');

  try {
    const result = await query(
      'SELECT ai_calls_used, free_limit, trial_exhausted, integrity_verdict FROM device_usage WHERE device_fingerprint = $1',
      [safeFingerprint]
    );

    if (result.rows.length === 0) {
      return res.json({ registered: false, ai_calls_used: 0, free_limit: 20, trial_exhausted: false });
    }

    return res.json({ registered: true, ...result.rows[0] });
  } catch (err) {
    console.error('device status error:', err);
    return res.status(500).json({ error: 'server_error' });
  }
});

module.exports = router;
