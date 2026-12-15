-- Stage 3: reliability, auth concurrency, decoupled eval activity, invitations, clientVisible flags, and append-only audit logs

-- H. Decouple evaluation activity from FlagEnvironmentConfig.updated_at
CREATE TABLE "flag_evaluation_activity" (
    "flag_id" UUID NOT NULL,
    "environment_id" UUID NOT NULL,
    "last_evaluated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "flag_evaluation_activity_pkey" PRIMARY KEY ("flag_id","environment_id")
);

CREATE INDEX "flag_evaluation_activity_environment_id_last_evaluated_at_idx"
  ON "flag_evaluation_activity"("environment_id", "last_evaluated_at");

ALTER TABLE "flag_evaluation_activity"
  ADD CONSTRAINT "flag_evaluation_activity_flag_id_fkey" FOREIGN KEY ("flag_id") REFERENCES "flags"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "flag_evaluation_activity"
  ADD CONSTRAINT "flag_evaluation_activity_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "flag_evaluation_activity" ("flag_id", "environment_id", "last_evaluated_at")
SELECT "flag_id", "environment_id", "last_evaluated_at"
FROM "flag_environment_configs"
WHERE "last_evaluated_at" IS NOT NULL
ON CONFLICT ("flag_id", "environment_id") DO NOTHING;

-- I. Refresh token concurrent rotation grace tracking
ALTER TABLE "refresh_tokens"
  ADD COLUMN "replaced_by_token_hash" TEXT,
  ADD COLUMN "grace_used" BOOLEAN NOT NULL DEFAULT false;

-- J. Scheduler backoff & next_attempt_at
ALTER TABLE "scheduled_changes"
  ADD COLUMN "next_attempt_at" TIMESTAMPTZ;

CREATE INDEX "scheduled_changes_status_scheduled_at_next_attempt_at_idx"
  ON "scheduled_changes"("status", "scheduled_at", "next_attempt_at");

-- M. Explicit client-visible flag opt-in/gating (defaults true to preserve existing flags safely)
ALTER TABLE "flags"
  ADD COLUMN "client_visible" BOOLEAN NOT NULL DEFAULT true;

-- L. Organization invitations
CREATE TABLE "org_invitations" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "invited_by" UUID NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "accepted_at" TIMESTAMPTZ,
    "revoked_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "org_invitations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "org_invitations_token_hash_key" ON "org_invitations"("token_hash");
CREATE INDEX "org_invitations_org_id_created_at_id_idx" ON "org_invitations"("org_id", "created_at" DESC, "id" DESC);
CREATE INDEX "org_invitations_org_id_email_idx" ON "org_invitations"("org_id", "email");

ALTER TABLE "org_invitations"
  ADD CONSTRAINT "org_invitations_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "org_invitations"
  ADD CONSTRAINT "org_invitations_invited_by_fkey" FOREIGN KEY ("invited_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- K. Database-enforced append-only audit_logs trigger & restricted runtime application DB role
CREATE OR REPLACE FUNCTION enforce_audit_logs_append_only() RETURNS TRIGGER AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = current_user AND rolsuper = true
  ) AND current_setting('switchyard.test_cleanup', true) = 'true' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  RAISE EXCEPTION 'audit_logs is append-only; UPDATE and DELETE operations are prohibited for role %', current_user;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "audit_logs_append_only" ON "audit_logs";
CREATE TRIGGER "audit_logs_append_only"
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW
  EXECUTE FUNCTION enforce_audit_logs_append_only();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'switchyard_app') THEN
    CREATE ROLE "switchyard_app" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD 'switchyard_app_runtime';
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO "switchyard_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "switchyard_app";
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO "switchyard_app";
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "audit_logs" FROM "switchyard_app", PUBLIC;
GRANT SELECT, INSERT ON TABLE "audit_logs" TO "switchyard_app";
GRANT USAGE, SELECT ON SEQUENCE "audit_logs_id_seq" TO "switchyard_app";
