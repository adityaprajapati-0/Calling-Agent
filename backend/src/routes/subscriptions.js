const express = require('express');
const router = express.Router();
const { query } = require('../config/database');
const { authenticate } = require('../middleware/auth');

const PRODUCT_PLANS = {
  'spamify_smart_monthly':  { name: 'smart_protect',   price_inr: 99  },
  'spamify_pro_monthly':    { name: 'ai_pro',          price_inr: 249 },
  'spamify_family_monthly': { name: 'family_shield',   price_inr: 499 },
};

/**
 * POST /api/v1/subscriptions/verify
 * Verify a Google Play purchase token server-side.
 * In production: call Google Play Developer API to verify.
 * https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.subscriptionsv2/get
 */
router.post('/verify', authenticate, async (req, res) => {
  const { purchase_token, product_id, order_id, package_name } = req.body;
  const userId = req.user.id;

  if (!purchase_token || !product_id) {
    return res.status(400).json({ error: 'missing_fields', message: 'purchase_token and product_id required' });
  }

  if (!PRODUCT_PLANS[product_id]) {
    return res.status(400).json({ error: 'invalid_product', message: `Unknown product: ${product_id}` });
  }

  try {
    let verifiedExpiry = Date.now() + 31 * 24 * 60 * 60 * 1000;
    let isActive = true;

    /*
     * TODO Production: verify via Google Play Developer API
     *
     * const { google } = require('googleapis');
     * const auth = new google.auth.GoogleAuth({ keyFile: './service-account.json',
     *   scopes: ['https://www.googleapis.com/auth/androidpublisher'] });
     * const androidpublisher = google.androidpublisher({ version: 'v3', auth });
     * const result = await androidpublisher.purchases.subscriptionsv2.get({
     *   packageName: package_name,
     *   token: purchase_token,
     * });
     * verifiedExpiry = Number(result.data.lineItems[0]?.expiryTime);
     * isActive = result.data.subscriptionState === 'SUBSCRIPTION_STATE_ACTIVE';
     */

    const plan = PRODUCT_PLANS[product_id];

    await query(
      `INSERT INTO subscriptions
         (user_id, product_id, plan_name, purchase_token, order_id, package_name,
          purchase_state, acknowledgement_state, auto_renewing, expiry_time_ms, is_active, verified_at)
       VALUES ($1, $2, $3, $4, $5, $6, 1, 1, true, $7, $8, now())
       ON CONFLICT (purchase_token) DO UPDATE
         SET is_active = EXCLUDED.is_active,
             expiry_time_ms = EXCLUDED.expiry_time_ms,
             verified_at = now()`,
      [userId, product_id, plan.name, purchase_token, order_id || null,
       package_name || 'com.spamifyai', verifiedExpiry, isActive]
    );

    if (isActive) {
      await query(
        `UPDATE users SET plan = 'premium' WHERE id = $1`,
        [userId]
      );
    }

    return res.json({
      verified: true,
      plan: plan.name,
      is_active: isActive,
      expiry_time_ms: verifiedExpiry,
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'duplicate_token', message: 'Purchase already verified' });
    }
    console.error('subscription verify error:', err);
    return res.status(500).json({ error: 'server_error' });
  }
});

/**
 * GET /api/v1/subscriptions/status
 * Get current active subscription for user.
 */
router.get('/status', authenticate, async (req, res) => {
  try {
    const result = await query(
      `SELECT product_id, plan_name, is_active, expiry_time_ms, auto_renewing, verified_at
       FROM subscriptions
       WHERE user_id = $1 AND is_active = true
       ORDER BY verified_at DESC
       LIMIT 1`,
      [req.user.id]
    );

    if (result.rows.length === 0) {
      return res.json({ subscribed: false, plan: 'free' });
    }

    const sub = result.rows[0];
    const expired = sub.expiry_time_ms && sub.expiry_time_ms < Date.now();

    if (expired) {
      await query('UPDATE subscriptions SET is_active = false WHERE user_id = $1', [req.user.id]);
      await query("UPDATE users SET plan = 'free' WHERE id = $1", [req.user.id]);
      return res.json({ subscribed: false, plan: 'free' });
    }

    return res.json({
      subscribed: true,
      plan: sub.plan_name,
      product_id: sub.product_id,
      expiry_time_ms: sub.expiry_time_ms,
      auto_renewing: sub.auto_renewing,
    });
  } catch (err) {
    console.error('subscription status error:', err);
    return res.status(500).json({ error: 'server_error' });
  }
});

/**
 * POST /api/v1/subscriptions/cancel
 * Mark subscription as cancelled locally (Play handles actual cancellation).
 */
router.post('/cancel', authenticate, async (req, res) => {
  try {
    await query(
      `UPDATE subscriptions SET auto_renewing = false WHERE user_id = $1 AND is_active = true`,
      [req.user.id]
    );
    return res.json({ cancelled: true });
  } catch (err) {
    console.error('subscription cancel error:', err);
    return res.status(500).json({ error: 'server_error' });
  }
});

module.exports = router;
