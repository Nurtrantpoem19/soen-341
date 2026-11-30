// AI Job Matching Suggestions routes (Sprint 4). A job seeker gets open jobs recommended from their own resume and profile.
const { FeedbackError } = require('../services/resume-feedback');
const { MAX_CANDIDATE_JOBS } = require('../services/job-recommendations');

const ERRORS = {
  refused: [422, 'The AI recommender could not analyze this resume. Try a different file.'],
  unreadable: [422, 'The AI recommender could not read this resume. Upload a text-based PDF or DOCX and try again.'],
  incomplete: [502, 'The AI recommendations were cut short. Please try again.'],
  invalid_output: [502, 'The AI recommendations came back in an unexpected format. Please try again.'],
  busy: [503, 'The AI recommender is busy right now. Please try again in a minute.'],
  unavailable: [503, 'The AI recommender is unavailable right now. Please try again later.'],
  not_configured: [503, 'AI job recommendations are not configured on this server.']
};
const jobColumns = 'id, title, company, location, category, employment_type AS "employmentType", description, requirements';

const readId = value => {
  const id = typeof value === 'number' ? value : (typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN);
  return Number.isSafeInteger(id) && id >= 1 && id <= 2147483647 ? id : null;
};

function parseJson(value, fallback) {
  if (typeof value !== 'string') return value ?? fallback;
  try { return JSON.parse(value); } catch { return fallback; }
}

// Open jobs the user has not applied to yet, newest first: the only jobs that may be recommended.
async function candidateJobs(pool, userId) {
  const result = await pool.query(
    `SELECT ${jobColumns} FROM jobs
     WHERE is_open = TRUE AND id NOT IN (SELECT job_id FROM applications WHERE user_id = $1)
     ORDER BY posted_at DESC, id DESC LIMIT ${MAX_CANDIDATE_JOBS}`,
    [userId]
  );
  return result.rows;
}

// Adds current job details to saved recommendations, dropping jobs that are closed or no longer offered.
function withJobDetails(recommendations, jobs) {
  const byId = new Map(jobs.map(job => [job.id, job]));
  return recommendations.filter(item => byId.has(item.jobId)).map(item => {
    const job = byId.get(item.jobId);
    return { jobId: item.jobId, title: job.title, company: job.company, location: job.location, employmentType: job.employmentType, score: item.score, reason: item.reason, matchedSkills: item.matchedSkills };
  });
}

const present = (row, recommendations) => ({ id: row.id, resumeId: row.resume_id, model: row.model, createdAt: row.created_at, recommendations });

function registerJobRecommendationRoutes(app, pool, authenticateUser, jobRecommendations) {
  app.post('/api/job-recommendations', authenticateUser, async (req, res, next) => {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const resumeId = readId(body.resumeId);
    if (!resumeId) return res.status(400).json({ message: 'resumeId must be a positive integer.' });
    try {
      const resume = await pool.query('SELECT id, storage_path, mime_type FROM resumes WHERE id=$1 AND user_id=$2', [resumeId, req.user.id]);
      if (!resume.rowCount) return res.status(404).json({ message: 'Resume not found.' });
      const jobs = await candidateJobs(pool, req.user.id);
      if (!jobs.length) return res.status(404).json({ message: 'There are no open jobs you have not applied to yet.' });
      const profileResult = await pool.query('SELECT headline, location, skills FROM profiles WHERE user_id=$1', [req.user.id]);
      const profile = profileResult.rowCount ? { ...profileResult.rows[0], skills: parseJson(profileResult.rows[0].skills, []) } : null;
      let result;
      try {
        result = await jobRecommendations.recommend({ filePath: resume.rows[0].storage_path, mimeType: resume.rows[0].mime_type, profile, jobs });
      } catch (error) {
        if (!(error instanceof FeedbackError) || !ERRORS[error.code]) throw error;
        console.error(`Job recommendations failed (${error.code}):`, error.message);
        const [status, message] = ERRORS[error.code];
        return res.status(status).json({ message });
      }
      // Only jobs that were offered to the AI can be shown, best first, even if a service returns others.
      const recommendations = withJobDetails(result.recommendations, jobs).sort((a, b) => b.score - a.score);
      const stored = recommendations.map(({ jobId, score, reason, matchedSkills }) => ({ jobId, score, reason, matchedSkills }));
      const saved = await pool.query(
        'INSERT INTO job_recommendations (user_id, resume_id, model, recommendations) VALUES ($1,$2,$3,$4) RETURNING id, resume_id, model, created_at',
        [req.user.id, resumeId, result.model, JSON.stringify(stored)]
      );
      res.status(201).json(present(saved.rows[0], recommendations));
    } catch (error) { next(error); }
  });

  app.get('/api/job-recommendations', authenticateUser, async (req, res, next) => {
    try {
      const latest = await pool.query(
        'SELECT id, resume_id, model, recommendations, created_at FROM job_recommendations WHERE user_id=$1 ORDER BY created_at DESC, id DESC LIMIT 1',
        [req.user.id]
      );
      if (!latest.rowCount) return res.status(404).json({ message: 'No recommendations yet.' });
      const row = latest.rows[0];
      const saved = parseJson(row.recommendations, []);
      const ids = saved.map(item => item.jobId).filter(Number.isInteger);
      let jobs = [];
      if (ids.length) {
        const placeholders = ids.map((_, index) => `$${index + 1}`).join(',');
        jobs = (await pool.query(`SELECT ${jobColumns} FROM jobs WHERE is_open = TRUE AND id IN (${placeholders})`, ids)).rows;
      }
      res.json(present(row, withJobDetails(saved, jobs)));
    } catch (error) { next(error); }
  });
}

module.exports = { registerJobRecommendationRoutes };
