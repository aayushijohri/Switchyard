-- Stage 2 hardening: expectedVersion on schedules + explicit rollback target on guardrails
ALTER TABLE "scheduled_changes"
  ADD COLUMN "expected_version" INTEGER;

ALTER TABLE "rollout_guardrails"
  ADD COLUMN "rollback_enabled" BOOLEAN,
  ADD COLUMN "rollback_config" JSONB;
