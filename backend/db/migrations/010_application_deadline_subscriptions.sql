ALTER TABLE jobs
    ADD COLUMN IF NOT EXISTS application_deadline TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS deadline_reminder_subscriptions (
    candidate_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (candidate_id, job_id)
);

CREATE INDEX IF NOT EXISTS deadline_reminder_subscriptions_job_idx
    ON deadline_reminder_subscriptions(job_id, candidate_id);

CREATE INDEX IF NOT EXISTS jobs_application_deadline_idx
    ON jobs(application_deadline, id)
    WHERE is_open = TRUE AND application_deadline IS NOT NULL;
