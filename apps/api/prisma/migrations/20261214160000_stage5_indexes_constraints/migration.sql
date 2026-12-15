-- Stage 5: Cursor Pagination Composite Indexes + Retention Indexes + Database Check Constraints

-- Composite indexes for tie-breaker cursor pagination and retention cleanup
CREATE INDEX IF NOT EXISTS projects_org_archived_created_id_idx
  ON projects (org_id, archived_at, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS api_keys_env_created_id_idx
  ON api_keys (environment_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS rollout_guardrails_project_created_id_idx
  ON rollout_guardrails (project_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS refresh_tokens_expires_at_idx
  ON refresh_tokens (expires_at);

CREATE INDEX IF NOT EXISTS refresh_tokens_revoked_at_idx
  ON refresh_tokens (revoked_at);

CREATE INDEX IF NOT EXISTS evaluation_counts_hour_bucket_idx
  ON evaluation_counts (hour_bucket);

CREATE INDEX IF NOT EXISTS telemetry_samples_window_end_idx
  ON telemetry_samples (window_end);

-- Enum & Domain Check Constraints
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_memberships_role') THEN
    ALTER TABLE memberships
      ADD CONSTRAINT chk_memberships_role CHECK (role IN ('owner', 'admin', 'editor', 'viewer'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_org_invitations_role') THEN
    ALTER TABLE org_invitations
      ADD CONSTRAINT chk_org_invitations_role CHECK (role IN ('owner', 'admin', 'editor', 'viewer'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_api_keys_type') THEN
    ALTER TABLE api_keys
      ADD CONSTRAINT chk_api_keys_type CHECK (type IN ('server', 'client'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_flags_kind') THEN
    ALTER TABLE flags
      ADD CONSTRAINT chk_flags_kind CHECK (kind IN ('boolean', 'string', 'number', 'json'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_approval_requests_status') THEN
    ALTER TABLE approval_requests
      ADD CONSTRAINT chk_approval_requests_status CHECK (
        status IN ('pending', 'approved', 'applied', 'rejected', 'cancelled', 'expired', 'failed')
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_scheduled_changes_action_type') THEN
    ALTER TABLE scheduled_changes
      ADD CONSTRAINT chk_scheduled_changes_action_type CHECK (action_type IN ('toggle', 'config_update'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_scheduled_changes_status') THEN
    ALTER TABLE scheduled_changes
      ADD CONSTRAINT chk_scheduled_changes_status CHECK (
        status IN ('pending', 'completed', 'cancelled', 'failed')
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rollout_guardrails_status') THEN
    ALTER TABLE rollout_guardrails
      ADD CONSTRAINT chk_rollout_guardrails_status CHECK (status IN ('armed', 'triggered', 'paused'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rollout_guardrails_action') THEN
    ALTER TABLE rollout_guardrails
      ADD CONSTRAINT chk_rollout_guardrails_action CHECK (action IN ('pause', 'rollback'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rollout_guardrails_operator') THEN
    ALTER TABLE rollout_guardrails
      ADD CONSTRAINT chk_rollout_guardrails_operator CHECK (operator IN ('gt', 'gte'));
  END IF;
END
$$;
