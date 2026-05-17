-- ─────────────────────────────────────────────────────────────────────────────
-- Migration 001: Initial Schema
-- Spamify AI — PostgreSQL 16
-- ─────────────────────────────────────────────────────────────────────────────

-- Enable pg_trgm for fuzzy number search
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ─────────────────────────────────────────
-- USERS
-- ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone           VARCHAR(20) UNIQUE NOT NULL,
  name            VARCHAR(100),
  plan            VARCHAR(20) DEFAULT 'free',        -- free | premium
  device_token    TEXT,                              -- FCM push token
  sensitivity     VARCHAR(10) DEFAULT 'medium',     -- low | medium | high
  cloud_ai_on     BOOLEAN DEFAULT true,
  local_only      BOOLEAN DEFAULT false,
  created_at      TIMESTAMPTZ DEFAULT now(),
  updated_at      TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_users_phone ON users(phone);

-- ─────────────────────────────────────────
-- CALLS
-- ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS calls (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID REFERENCES users(id) ON DELETE CASCADE,
  caller_number   VARCHAR(20) NOT NULL,
  classification  VARCHAR(30),
  confidence      FLOAT,
  urgency_score   FLOAT,
  transcript      TEXT,
  ai_summary      TEXT,
  ai_suggested    TEXT,
  action_taken    VARCHAR(30),
  escalated       BOOLEAN DEFAULT false,
  duration_secs   INTEGER,
  created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_calls_user_id       ON calls(user_id);
CREATE INDEX IF NOT EXISTS idx_calls_caller_number ON calls(caller_number);
CREATE INDEX IF NOT EXISTS idx_calls_created_at    ON calls(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_calls_classification ON calls(classification);

-- ─────────────────────────────────────────
-- SPAM NUMBERS (shared community blacklist)
-- ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS spam_numbers (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_number    VARCHAR(20) UNIQUE NOT NULL,
  spam_score      FLOAT DEFAULT 0.5,
  report_count    INTEGER DEFAULT 1,
  categories      TEXT[],
  last_reported   TIMESTAMPTZ DEFAULT now(),
  auto_blocked    BOOLEAN DEFAULT false,
  created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_spam_phone  ON spam_numbers(phone_number);
CREATE INDEX IF NOT EXISTS idx_spam_score  ON spam_numbers(spam_score DESC);
CREATE INDEX IF NOT EXISTS idx_spam_trgm   ON spam_numbers USING gin (phone_number gin_trgm_ops);

-- ─────────────────────────────────────────
-- SPAM REPORTS (per-user report log)
-- ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS spam_reports (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID REFERENCES users(id),
  phone_number    VARCHAR(20) NOT NULL,
  category        VARCHAR(30),
  notes           TEXT,
  created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_spam_reports_user   ON spam_reports(user_id);
CREATE INDEX IF NOT EXISTS idx_spam_reports_number ON spam_reports(phone_number);

-- ─────────────────────────────────────────
-- API KEYS (future B2B SDK)
-- ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS api_keys (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID REFERENCES users(id),
  key_hash        TEXT UNIQUE NOT NULL,
  label           VARCHAR(100),
  plan            VARCHAR(20),
  rate_limit      INTEGER DEFAULT 100,
  is_active       BOOLEAN DEFAULT true,
  last_used       TIMESTAMPTZ,
  created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_api_keys_user   ON api_keys(user_id);
CREATE INDEX IF NOT EXISTS idx_api_keys_hash   ON api_keys(key_hash);

-- ─────────────────────────────────────────
-- Auto-update updated_at trigger
-- ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- ─────────────────────────────────────────
-- Seed: demo spam numbers (remove in prod)
-- ─────────────────────────────────────────
INSERT INTO spam_numbers (phone_number, spam_score, report_count, categories, auto_blocked)
VALUES
  ('+919999999999', 0.95, 42, ARRAY['scam', 'banking'], true),
  ('+918888888888', 0.80, 18, ARRAY['promotional'], true),
  ('+917777777777', 0.70, 12, ARRAY['scam'], true),
  ('+1800123456',   0.90, 67, ARRAY['promotional', 'scam'], true)
ON CONFLICT (phone_number) DO NOTHING;
