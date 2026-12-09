-- AlterTable
ALTER TABLE "rollout_guardrails" ADD COLUMN     "rearmed_at" TIMESTAMPTZ,
ADD COLUMN     "rearmed_by" UUID,
ALTER COLUMN "status" SET DEFAULT 'armed';

-- Migrate existing pre-hardening lifecycle statuses cleanly
UPDATE "rollout_guardrails" SET "status" = 'armed' WHERE "status" IN ('active', 'insufficient_data');

-- AlterTable
ALTER TABLE "telemetry_samples" ADD COLUMN     "histogram_buckets" JSONB,
ADD COLUMN     "idempotency_key" TEXT;

-- CreateTable
CREATE TABLE "analytics_ingestion_batches" (
    "id" UUID NOT NULL,
    "environment_id" UUID NOT NULL,
    "batch_id" TEXT NOT NULL,
    "accepted_count" INTEGER NOT NULL,
    "ignored_count" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "analytics_ingestion_batches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "analytics_ingestion_batches_created_at_idx" ON "analytics_ingestion_batches"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "analytics_ingestion_batches_environment_id_batch_id_key" ON "analytics_ingestion_batches"("environment_id", "batch_id");

-- CreateIndex
CREATE INDEX "approval_requests_org_id_project_id_created_at_id_idx" ON "approval_requests"("org_id", "project_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "scheduled_changes_org_id_project_id_created_at_id_idx" ON "scheduled_changes"("org_id", "project_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "telemetry_samples_window_range_idx" ON "telemetry_samples"("flag_id", "environment_id", "metric_name", "window_start", "window_end");

-- CreateIndex
CREATE UNIQUE INDEX "telemetry_samples_environment_id_flag_id_metric_name_idempo_key" ON "telemetry_samples"("environment_id", "flag_id", "metric_name", "idempotency_key");

-- AddForeignKey
ALTER TABLE "analytics_ingestion_batches" ADD CONSTRAINT "analytics_ingestion_batches_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
