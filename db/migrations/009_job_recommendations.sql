-- Sprint 4: AI job matching suggestions. Each row is one set of recommended jobs for one resume.
-- Only job IDs, scores and reasons are stored; job details are read fresh so closed jobs can be hidden.
CREATE TABLE IF NOT EXISTS job_recommendations (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    resume_id INTEGER NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,
    model TEXT,
    recommendations JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS job_recommendations_user_idx ON job_recommendations(user_id, created_at);
