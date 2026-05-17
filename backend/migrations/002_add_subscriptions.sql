-- ─────────────────────────────────────────────────────────────────────────────
-- Migration 002: Device Usage + Subscriptions
-- Spamify AI — PostgreSQL 16
-- ─────────────────────────────────────────────────────────────────────────────

-- ─────────────────────────────────────────
-- DEVICE_USAGE (one free trial per device)
-- ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS device_usage (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_fingerprint TEXT UNIQUE NOT NULL,    -- SHA256(androidId + model + installUUID)
  user_id           UUID REFERENCES users(id) ON DELETE SET NULL,
  ai_calls_used     INTEGER DEFAULT 0,        -- count of AI-screened calls
  free_limit        INTEGER DEFAULT 20,       -- default free tier limit
  trial_exhausted   BOOLEAN DEFAULT false,
  integrity_verdict VARCHAR(20) DEFAULT 'unknown', -- MEETS_DEVICE_INTEGRITY | MEETS_STRONG_INTEGRITY | fails
  is_rooted         BOOLEAN DEFAULT false,
  is_emulator       BOOLEAN DEFAULT false,
  first_seen        TIMESTAMPTZ DEFAULT now(),
  last_seen         TIMESTAMPTZ DEFAULT now(),
  created_at        TIMESTAMPTZ DEFAULT now(),
  updated_at        TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_device_fingerprint ON device_usage(device_fingerprint);
CREATE INDEX IF NOT EXISTS idx_device_user_id     ON device_usage(user_id);

CREATE TRIGGER device_usage_updated_at
  BEFORE UPDATE ON device_usage
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- ─────────────────────────────────────────
-- SUBSCRIPTIONS (Google Play Billing)
-- ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS subscriptions (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id          VARCHAR(100) NOT NULL,  -- e.g. spamify_smart_monthly
  plan_name           VARCHAR(50) NOT NULL,   -- smart_protect | ai_pro | family_shield
  purchase_token      TEXT UNIQUE NOT NULL,   -- Google Play purchase token
  order_id            VARCHAR(200),
  package_name        VARCHAR(200),
  purchase_state      INTEGER DEFAULT 0,      -- 0=pending, 1=purchased, 2=pending
  acknowledgement_state INTEGER DEFAULT 0,   -- 0=not acked, 1=acked
  auto_renewing       BOOLEAN DEFAULT true,
  expiry_time_ms      BIGINT,                 -- Unix ms from Play API
  is_active           BOOLEAN DEFAULT false,
  verified_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ DEFAULT now(),
  updated_at          TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_user_id       ON subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_product_id    ON subscriptions(product_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_purchase_token ON subscriptions(purchase_token);

CREATE TRIGGER subscriptions_updated_at
  BEFORE UPDATE ON subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- Add free_calls_used to users table
ALTER TABLE users ADD COLUMN IF NOT EXISTS free_calls_used INTEGER DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS play_customer_id TEXT;
