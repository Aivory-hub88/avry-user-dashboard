-- Evidence that a user agreed to how the Deep Diagnostic handles their data.
-- Append-only: a grant is a row, a later withdrawal is another row; the latest
-- row per user is the current state. `version` is the wording they saw
-- (lib/diagnosticConsent.ts CONSENT_VERSION), so a change of wording asks again.
-- Apply once on the dashboard database before deploying the consent gate.

CREATE SCHEMA IF NOT EXISTS dashboard;

CREATE TABLE IF NOT EXISTS dashboard.diagnostic_consents (
  id         bigserial PRIMARY KEY,
  user_id    text NOT NULL,
  version    text NOT NULL,
  granted    boolean NOT NULL DEFAULT true,
  scopes     jsonb NOT NULL DEFAULT '{}'::jsonb,
  locale     text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS diagnostic_consents_user_id_created_at_idx
  ON dashboard.diagnostic_consents (user_id, created_at DESC);
