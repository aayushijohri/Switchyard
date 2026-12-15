-- P0 Remediation: refresh_tokens.org_id, guardrail stale telemetry policy,
-- multi-reporter telemetry identity & optional variant attribution, least-privilege DB role enforcement.

-- 1. Bind every refresh token to an explicit organization context
ALTER TABLE "refresh_tokens" ADD COLUMN "org_id" UUID;

UPDATE "refresh_tokens" AS rt
SET "org_id" = (
  SELECT m."org_id"
  FROM "memberships" AS m
  WHERE m."user_id" = rt."user_id"
  ORDER BY m."created_at" ASC
  LIMIT 1
)
WHERE rt."org_id" IS NULL;

DELETE FROM "refresh_tokens" WHERE "org_id" IS NULL;

ALTER TABLE "refresh_tokens" ALTER COLUMN "org_id" SET NOT NULL;
CREATE INDEX "refresh_tokens_org_id_idx" ON "refresh_tokens"("org_id");
ALTER TABLE "refresh_tokens"
  ADD CONSTRAINT "refresh_tokens_org_id_fkey"
  FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 2. Explicit bounded stale-telemetry handling and armed timestamp for rollout guardrails
ALTER TABLE "rollout_guardrails"
  ADD COLUMN "stale_action" TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN "stale_timeout_minutes" INTEGER,
  ADD COLUMN "armed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "rollout_guardrails"
SET "armed_at" = COALESCE("rearmed_at", "created_at");

ALTER TABLE "rollout_guardrails"
  DROP CONSTRAINT IF EXISTS "rollout_guardrails_stale_action_check";
ALTER TABLE "rollout_guardrails"
  ADD CONSTRAINT "rollout_guardrails_stale_action_check"
  CHECK ("stale_action" IN ('none', 'pause', 'rollback'));

-- 3. Multi-instance reporter identity and optional variant attribution for telemetry samples
ALTER TABLE "telemetry_samples"
  ADD COLUMN "reporter_id" TEXT NOT NULL DEFAULT 'default',
  ADD COLUMN "variant_key" TEXT;

DROP INDEX IF EXISTS "telemetry_samples_environment_id_flag_id_metric_name_idempotency_key_key";
DROP INDEX IF EXISTS "telemetry_samples_environment_id_flag_id_metric_name_idempote";
DROP INDEX IF EXISTS "telemetry_samples_window_range_idx";

CREATE UNIQUE INDEX "telemetry_samples_env_flag_metric_reporter_idem_key"
  ON "telemetry_samples"("environment_id", "flag_id", "metric_name", "reporter_id", "idempotency_key");

CREATE INDEX "telemetry_samples_window_range_idx"
  ON "telemetry_samples"("flag_id", "environment_id", "metric_name", "reporter_id", "variant_key", "window_start", "window_end");

-- 4. Re-assert least-privilege grants without shipping any static password
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'switchyard_app') THEN
    GRANT USAGE ON SCHEMA public TO "switchyard_app";
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "switchyard_app";
    GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO "switchyard_app";
    REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "audit_logs" FROM "switchyard_app", PUBLIC;
    GRANT SELECT, INSERT ON TABLE "audit_logs" TO "switchyard_app";
    GRANT USAGE, SELECT ON SEQUENCE "audit_logs_id_seq" TO "switchyard_app";
  END IF;
END
$$;
