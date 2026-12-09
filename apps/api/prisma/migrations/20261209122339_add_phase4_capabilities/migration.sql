/*
  Warnings:

  - The primary key for the `evaluation_counts` table will be changed. If it partially fails, the table could be left without primary key constraint.

*/
-- AlterTable
ALTER TABLE "environments" ADD COLUMN     "require_approval" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "require_self_approval_block" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "evaluation_counts" DROP CONSTRAINT "evaluation_counts_pkey",
ADD COLUMN     "reason_kind" TEXT NOT NULL DEFAULT 'FALLTHROUGH',
ADD CONSTRAINT "evaluation_counts_pkey" PRIMARY KEY ("flag_id", "environment_id", "variant_key", "reason_kind", "hour_bucket");

-- AlterTable
ALTER TABLE "flag_environment_configs" ADD COLUMN     "last_evaluated_at" TIMESTAMPTZ;

-- CreateTable
CREATE TABLE "segments" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "included_keys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "excluded_keys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "rules" JSONB NOT NULL DEFAULT '[]',
    "version" INTEGER NOT NULL DEFAULT 1,
    "archived_at" TIMESTAMPTZ,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "segments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scheduled_changes" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "environment_id" UUID NOT NULL,
    "flag_id" UUID NOT NULL,
    "action_type" TEXT NOT NULL,
    "proposed_enabled" BOOLEAN NOT NULL,
    "proposed_config" JSONB,
    "scheduled_at" TIMESTAMPTZ NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "comment" TEXT,
    "approval_request_id" UUID,
    "execution_attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "applied_version" INTEGER,
    "executed_at" TIMESTAMPTZ,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "scheduled_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_requests" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "environment_id" UUID NOT NULL,
    "flag_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "requester_id" UUID NOT NULL,
    "reviewer_id" UUID,
    "base_version" INTEGER NOT NULL,
    "proposed_enabled" BOOLEAN NOT NULL,
    "proposed_config" JSONB NOT NULL,
    "comment" TEXT,
    "review_comment" TEXT,
    "applied_version" INTEGER,
    "expires_at" TIMESTAMPTZ,
    "reviewed_at" TIMESTAMPTZ,
    "applied_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rollout_guardrails" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "environment_id" UUID NOT NULL,
    "flag_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "metric_name" TEXT NOT NULL,
    "operator" TEXT NOT NULL DEFAULT 'gt',
    "threshold" DOUBLE PRECISION NOT NULL,
    "min_sample_size" INTEGER NOT NULL DEFAULT 50,
    "window_minutes" INTEGER NOT NULL DEFAULT 15,
    "action" TEXT NOT NULL DEFAULT 'pause',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'insufficient_data',
    "last_checked_at" TIMESTAMPTZ,
    "last_triggered_at" TIMESTAMPTZ,
    "last_trigger_details" JSONB,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rollout_guardrails_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "telemetry_samples" (
    "id" UUID NOT NULL,
    "environment_id" UUID NOT NULL,
    "flag_id" UUID NOT NULL,
    "metric_name" TEXT NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "sample_size" INTEGER NOT NULL,
    "window_start" TIMESTAMPTZ NOT NULL,
    "window_end" TIMESTAMPTZ NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'sdk',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telemetry_samples_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_limit_buckets" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "reset_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "rate_limit_buckets_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "segments_project_id_archived_at_idx" ON "segments"("project_id", "archived_at");

-- CreateIndex
CREATE UNIQUE INDEX "segments_project_id_key_key" ON "segments"("project_id", "key");

-- CreateIndex
CREATE INDEX "scheduled_changes_status_scheduled_at_idx" ON "scheduled_changes"("status", "scheduled_at");

-- CreateIndex
CREATE INDEX "scheduled_changes_project_id_created_at_idx" ON "scheduled_changes"("project_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "scheduled_changes_flag_id_environment_id_idx" ON "scheduled_changes"("flag_id", "environment_id");

-- CreateIndex
CREATE INDEX "approval_requests_project_id_status_created_at_idx" ON "approval_requests"("project_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "approval_requests_flag_id_environment_id_status_idx" ON "approval_requests"("flag_id", "environment_id", "status");

-- CreateIndex
CREATE INDEX "rollout_guardrails_flag_id_environment_id_idx" ON "rollout_guardrails"("flag_id", "environment_id");

-- CreateIndex
CREATE INDEX "rollout_guardrails_environment_id_status_idx" ON "rollout_guardrails"("environment_id", "status");

-- CreateIndex
CREATE INDEX "telemetry_samples_flag_id_environment_id_metric_name_window_idx" ON "telemetry_samples"("flag_id", "environment_id", "metric_name", "window_end" DESC);

-- CreateIndex
CREATE INDEX "rate_limit_buckets_reset_at_idx" ON "rate_limit_buckets"("reset_at");

-- CreateIndex
CREATE INDEX "evaluation_counts_environment_id_hour_bucket_idx" ON "evaluation_counts"("environment_id", "hour_bucket" DESC);

-- CreateIndex
CREATE INDEX "flags_project_id_archived_at_idx" ON "flags"("project_id", "archived_at");

-- CreateIndex
CREATE INDEX "refresh_tokens_expires_at_idx" ON "refresh_tokens"("expires_at");

-- AddForeignKey
ALTER TABLE "segments" ADD CONSTRAINT "segments_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "segments" ADD CONSTRAINT "segments_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_changes" ADD CONSTRAINT "scheduled_changes_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_changes" ADD CONSTRAINT "scheduled_changes_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_changes" ADD CONSTRAINT "scheduled_changes_flag_id_fkey" FOREIGN KEY ("flag_id") REFERENCES "flags"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_changes" ADD CONSTRAINT "scheduled_changes_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_flag_id_fkey" FOREIGN KEY ("flag_id") REFERENCES "flags"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rollout_guardrails" ADD CONSTRAINT "rollout_guardrails_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rollout_guardrails" ADD CONSTRAINT "rollout_guardrails_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rollout_guardrails" ADD CONSTRAINT "rollout_guardrails_flag_id_fkey" FOREIGN KEY ("flag_id") REFERENCES "flags"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rollout_guardrails" ADD CONSTRAINT "rollout_guardrails_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "telemetry_samples" ADD CONSTRAINT "telemetry_samples_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "telemetry_samples" ADD CONSTRAINT "telemetry_samples_flag_id_fkey" FOREIGN KEY ("flag_id") REFERENCES "flags"("id") ON DELETE CASCADE ON UPDATE CASCADE;
