const { createApplicationSubmissionNotifications } = require('../services/notifications');

const APPLICATION_STATUSES = ['Applied', 'Under Review', 'Interview', 'Offered', 'Rejected'];
const applicationColumns = 'id, user_id AS "userId", job_id AS "jobId", job_title AS "jobTitle", company, cover_letter AS "coverLetter", status, applied_at AS "appliedAt", updated_at AS "updatedAt"';

function validateApplication(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  if (typeof body.jobId !== 'number' && (typeof body.jobId !== 'string' || !/^\d+$/.test(body.jobId))) return null;
  const jobId = Number(body.jobId);
  if (!Number.isSafeInteger(jobId) || jobId < 1 || jobId > 2147483647) return null;
  const coverLetter = body.coverLetter === undefined ? '' : body.coverLetter;
  if (typeof coverLetter !== 'string' || coverLetter.length > 2000) return null;
  return [jobId, coverLetter.trim()];
}

function registerApplicationRoutes(app, pool, authenticateUser) {
  async function requireJobSeeker(req, res, next) {
    try {
      const result = await pool.query('SELECT role FROM users WHERE id=$1', [req.user.id]);
      if (!result.rowCount) return res.status(401).json({ message: 'Authentication required.' });
      if (result.rows[0].role !== 'job_seeker') {
        return res.status(403).json({ message: 'Job seeker access required.' });
      }
      next();
    } catch (error) {
      next(error);
    }
  }
  const jobSeeker = [authenticateUser, requireJobSeeker];

  app.get('/api/applications/me/deadline-reminders/:jobId', jobSeeker, async (req, res, next) => {
    const jobId = Number(req.params.jobId);
    if (!/^\d+$/.test(req.params.jobId) || !Number.isSafeInteger(jobId) || jobId < 1 || jobId > 2147483647) {
      return res.status(400).json({ message: 'Invalid job ID.' });
    }
    try {
      const result = await pool.query(
        `SELECT j.application_deadline AS "applicationDeadline",
                j.is_open AS "isOpen",
                j.application_deadline > clock_timestamp() AS "deadlineFuture",
                s.candidate_id IS NOT NULL AS subscribed,
                a.id IS NOT NULL AS applied
         FROM jobs j
         LEFT JOIN deadline_reminder_subscriptions s
           ON s.job_id = j.id AND s.candidate_id = $2
         LEFT JOIN applications a
           ON a.job_id = j.id AND a.user_id = $2
         WHERE j.id = $1`,
        [jobId, req.user.id]
      );
      if (!result.rowCount) return res.status(404).json({ message: 'Job not found.' });
      const state = result.rows[0];
      res.json({
        subscribed: state.subscribed,
        eligible: state.isOpen && state.deadlineFuture && !state.applied,
        applicationDeadline: state.applicationDeadline,
        reason: !state.isOpen
          ? 'This job is no longer open.'
          : !state.applicationDeadline
            ? 'This job has no application deadline.'
            : !state.deadlineFuture
              ? 'The application deadline has passed.'
              : state.applied
                ? 'You have already applied for this job.'
                : null
      });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/applications/me/deadline-reminders/:jobId', jobSeeker, async (req, res, next) => {
    const jobId = Number(req.params.jobId);
    if (!/^\d+$/.test(req.params.jobId) || !Number.isSafeInteger(jobId) || jobId < 1 || jobId > 2147483647) {
      return res.status(400).json({ message: 'Invalid job ID.' });
    }

    let client;
    let transactionOpen = false;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      transactionOpen = true;

      const job = await client.query(
        `SELECT id, is_open AS "isOpen",
                application_deadline AS "applicationDeadline",
                application_deadline > clock_timestamp() AS "deadlineFuture"
         FROM jobs WHERE id = $1 FOR UPDATE`,
        [jobId]
      );
      if (!job.rowCount) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(404).json({ message: 'Job not found.' });
      }
      if (!job.rows[0].isOpen) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(409).json({ message: 'This job is no longer open.' });
      }
      if (!job.rows[0].applicationDeadline || !job.rows[0].deadlineFuture) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(409).json({ message: 'This job does not have a future application deadline.' });
      }

      const application = await client.query(
        'SELECT 1 FROM applications WHERE user_id = $1 AND job_id = $2',
        [req.user.id, jobId]
      );
      if (application.rowCount) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(409).json({ message: 'You have already applied for this job.' });
      }

      const existingSubscription = await client.query(
        'SELECT 1 FROM deadline_reminder_subscriptions WHERE candidate_id = $1 AND job_id = $2',
        [req.user.id, jobId]
      );
      if (existingSubscription.rowCount) {
        await client.query('COMMIT');
        transactionOpen = false;
        return res.status(200).json({
          subscribed: true,
          message: 'You are already subscribed to this deadline reminder.'
        });
      }

      const inserted = await client.query(
        `INSERT INTO deadline_reminder_subscriptions (candidate_id, job_id)
         VALUES ($1, $2)
         ON CONFLICT (candidate_id, job_id) DO NOTHING
         RETURNING candidate_id`,
        [req.user.id, jobId]
      );
      await client.query('COMMIT');
      transactionOpen = false;
      res.status(inserted.rowCount ? 201 : 200).json({
        subscribed: true,
        message: inserted.rowCount ? 'Deadline reminder enabled.' : 'You are already subscribed to this deadline reminder.'
      });
    } catch (error) {
      if (transactionOpen) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          return next(rollbackError);
        }
      }
      next(error);
    } finally {
      if (client) client.release();
    }
  });

  app.delete('/api/applications/me/deadline-reminders/:jobId', jobSeeker, async (req, res, next) => {
    const jobId = Number(req.params.jobId);
    if (!/^\d+$/.test(req.params.jobId) || !Number.isSafeInteger(jobId) || jobId < 1 || jobId > 2147483647) {
      return res.status(400).json({ message: 'Invalid job ID.' });
    }

    let client;
    let transactionOpen = false;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      transactionOpen = true;
      await client.query('SELECT id FROM jobs WHERE id = $1 FOR UPDATE', [jobId]);
      await client.query(
        'DELETE FROM deadline_reminder_subscriptions WHERE candidate_id = $1 AND job_id = $2',
        [req.user.id, jobId]
      );
      await client.query('COMMIT');
      transactionOpen = false;
      res.json({ subscribed: false, message: 'Deadline reminder cancelled.' });
    } catch (error) {
      if (transactionOpen) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          return next(rollbackError);
        }
      }
      next(error);
    } finally {
      if (client) client.release();
    }
  });

  app.post('/api/applications', authenticateUser, async (req, res, next) => {
    const values = validateApplication(req.body);
    if (!values) {
      return res.status(400).json({
        message: 'Provide a positive integer jobId and an optional coverLetter of at most 2000 characters.'
      });
    }

    let client;
    let transactionOpen = false;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      transactionOpen = true;

      const jobResult = await client.query(
        `SELECT id, title, company, recruiter_id AS "recruiterId",
                application_deadline <= clock_timestamp() AS "deadlinePassed"
         FROM jobs
         WHERE id = $1 AND is_open = TRUE
         FOR SHARE`,
        [values[0]]
      );
      if (!jobResult.rowCount) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(404).json({ message: 'Open job not found.' });
      }

      const job = jobResult.rows[0];
      if (job.deadlinePassed) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(409).json({ message: 'The application deadline has passed.' });
      }
      const result = await client.query(
        `INSERT INTO applications (user_id, job_id, job_title, company, cover_letter)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING ${applicationColumns}`,
        [req.user.id, job.id, job.title, job.company, values[1]]
      );
      const application = result.rows[0];
      await createApplicationSubmissionNotifications(client, application, job.recruiterId);
      await client.query(
        'DELETE FROM deadline_reminder_subscriptions WHERE candidate_id = $1 AND job_id = $2',
        [req.user.id, job.id]
      );
      await client.query('COMMIT');
      transactionOpen = false;

      res.status(201).json({
        message: 'Application submitted successfully.',
        application
      });
    } catch (error) {
      if (transactionOpen) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          return next(rollbackError);
        }
      }
      if (error.code === '23505') return res.status(409).json({ message: 'You have already applied for this job.' });
      next(error);
    } finally {
      if (client) client.release();
    }
  });

  app.get('/api/applications/me', authenticateUser, async (req, res, next) => {
    const { status } = req.query;
    if (status !== undefined && !APPLICATION_STATUSES.includes(status)) {
      return res.status(400).json({ message: 'Invalid application status filter.' });
    }
    try {
      const query = status
        ? `SELECT ${applicationColumns} FROM applications WHERE user_id=$1 AND status=$2 ORDER BY applied_at DESC, id DESC`
        : `SELECT ${applicationColumns} FROM applications WHERE user_id=$1 ORDER BY applied_at DESC, id DESC`;
      const params = status ? [req.user.id, status] : [req.user.id];
      const result = await pool.query(query, params);
      res.json({ applications: result.rows });
    } catch (error) {
      next(error);
    }
  });

  app.patch('/api/applications/:id/status', authenticateUser, async (req, res, next) => {
    const appId = Number(req.params.id);
    const { status } = req.body || {};
    if (!Number.isSafeInteger(appId) || appId < 1 || appId > 2147483647) {
      return res.status(400).json({ message: 'Provide a valid application id.' });
    }
    if (typeof status !== 'string' || !APPLICATION_STATUSES.includes(status)) {
      return res.status(400).json({
        message: 'Provide a valid status: Applied, Under Review, Interview, Offered, or Rejected.'
      });
    }
    try {
      const result = await pool.query(
        `UPDATE applications SET status=$1, updated_at=CURRENT_TIMESTAMP WHERE id=$2 AND user_id=$3 RETURNING ${applicationColumns}`,
        [status, appId, req.user.id]
      );
      if (!result.rowCount) return res.status(404).json({ message: 'Application not found.' });
      res.json({
        message: 'Application status updated successfully.',
        application: result.rows[0]
      });
    } catch (error) {
      next(error);
    }
  });
}

module.exports = { registerApplicationRoutes, validateApplication, APPLICATION_STATUSES };
