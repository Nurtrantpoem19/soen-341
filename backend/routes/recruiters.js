const {
  createApplicationStatusNotification,
  createInterviewInvitationNotification
} = require('../services/notifications');

// Recruiter dashboard and posting management (Sprint 3).
// Every route requires a valid JWT and the recruiter role, and only ever touches the recruiter's own postings.
const STATUSES = ['Applied', 'Under Review', 'Interview', 'Offered', 'Rejected'];
const EMPLOYMENT_TYPES = ['Full-time', 'Part-time', 'Internship', 'Contract'];
const jobColumns = 'id, title, company, location, category, employment_type AS "employmentType", salary, description, requirements, application_deadline AS "applicationDeadline", is_open AS "isOpen", posted_at AS "postedAt"';
// Field name -> [maximum length, required]. Limits match the CHECK constraints of the jobs table.
const jobFields = {
  title: [200, true],
  company: [200, true],
  location: [200, true],
  category: [100, true],
  salary: [100, false],
  description: [5000, true],
  requirements: [5000, false]
};

// Returns the trimmed posting values in column order, or null when the body is invalid.
function validateApplicationDeadline(value, now = new Date(), allowPast = false) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') return undefined;
  const dateTime = value.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/
  );
  if (!dateTime) return undefined;
  const [, year, month, day, hour, minute, second = '0'] = dateTime;
  const localDate = new Date(0);
  localDate.setUTCFullYear(Number(year), Number(month) - 1, Number(day));
  localDate.setUTCHours(Number(hour), Number(minute), Number(second), 0);
  if (
    localDate.getUTCFullYear() !== Number(year) ||
    localDate.getUTCMonth() !== Number(month) - 1 ||
    localDate.getUTCDate() !== Number(day) ||
    Number(hour) > 23 ||
    Number(minute) > 59 ||
    Number(second) > 59
  ) return undefined;

  const deadline = new Date(value);
  if (Number.isNaN(deadline.getTime()) || (!allowPast && deadline <= now)) return undefined;
  return deadline.toISOString();
}

function validateJob(body, now = new Date(), { allowPastDeadline = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const values = {};
  for (const [name, [limit, required]] of Object.entries(jobFields)) {
    const value = body[name] === undefined && !required ? '' : body[name];
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if ((required && !trimmed) || [...trimmed].length > limit) return null;
    values[name] = trimmed;
  }
  if (!EMPLOYMENT_TYPES.includes(body.employmentType)) return null;
  const applicationDeadline = validateApplicationDeadline(
    body.applicationDeadline,
    now,
    allowPastDeadline
  );
  if (applicationDeadline === undefined) return null;
  return [
    values.title,
    values.company,
    values.location,
    values.category,
    body.employmentType,
    values.salary,
    values.description,
    values.requirements,
    applicationDeadline
  ];
}

function readId(value) {
  const id = Number(value);
  return /^\d+$/.test(value) && Number.isSafeInteger(id) && id >= 1 && id <= 2147483647 ? id : null;
}

// Returns the Date for a valid ISO-8601 date-time string (with explicit offset) in the future, else null.
function parseFutureDateTime(value, now) {
  if (typeof value !== 'string') return null;
  const dateTime = value.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/
  );
  if (!dateTime) return null;
  const [year, month, day, hour, minute, second = 0] = dateTime.slice(1, 7).map(part => (part === undefined ? undefined : Number(part)));
  const calendarDate = new Date(0);
  calendarDate.setUTCFullYear(year, month - 1, day);
  // Reject rolled-over dates such as February 30th and out-of-range clock times.
  const validCalendarDate = calendarDate.getUTCFullYear() === year &&
    calendarDate.getUTCMonth() === month - 1 &&
    calendarDate.getUTCDate() === day;
  if (!validCalendarDate || hour > 23 || minute > 59 || second > 59) return null;

  const scheduledAt = new Date(value);
  return Number.isNaN(scheduledAt.getTime()) || scheduledAt <= now ? null : scheduledAt;
}

// Trimmed optional text: '' when absent, null when invalid or longer than the limit.
function optionalText(value, limit) {
  if (value === undefined) return '';
  if (typeof value !== 'string' || [...value.trim()].length > limit) return null;
  return value.trim();
}

function isSafeMeetingLink(link) {
  try {
    const url = new URL(link);
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function validateInterviewInvitation(body, now = new Date()) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const scheduledAt = parseFutureDateTime(body.scheduledAt, now);
  if (!scheduledAt) return null;

  const location = optionalText(body.location, 250);
  const message = optionalText(body.message, 700);
  const meetingLink = optionalText(body.meetingLink, 500);
  if (location === null || message === null || meetingLink === null) return null;
  if (meetingLink && !isSafeMeetingLink(meetingLink)) return null;

  return {
    scheduledAt: scheduledAt.toISOString(),
    location: location || null,
    meetingLink: meetingLink || null,
    message: message || null
  };
}

// Accepts YYYY-MM-DD only and returns the UTC midnight of that day (plus addDays), or null when invalid.
function readDate(value, addDays = 0) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  date.setUTCDate(date.getUTCDate() + addDays);
  return date;
}

// Adds the number of applications, in total and per status, to each posting.
function summarizePostings(jobs, applications) {
  const counts = new Map(jobs.map(job => [job.id, Object.fromEntries(STATUSES.map(status => [status, 0]))]));
  for (const row of applications) {
    const byStatus = counts.get(row.job_id);
    if (byStatus && row.status in byStatus) byStatus[row.status] += 1;
  }
  return jobs.map(job => {
    const byStatus = counts.get(job.id);
    return { ...job, applicationCount: Object.values(byStatus).reduce((sum, count) => sum + count, 0), applicationsByStatus: byStatus };
  });
}

function registerRecruiterRoutes(app, pool, authenticateUser) {
  // The role is read from the database on every request, so it cannot be forged in the token or request.
  async function requireRecruiter(req, res, next) {
    try {
      const result = await pool.query('SELECT role FROM users WHERE id=$1', [req.user.id]);
      if (!result.rowCount) return res.status(401).json({ message: 'Authentication required.' });
      if (result.rows[0].role !== 'recruiter') return res.status(403).json({ message: 'Recruiter access required.' });
      next();
    } catch (error) { next(error); }
  }
  const recruiter = [authenticateUser, requireRecruiter];

  // All postings of the logged-in recruiter (active and archived) with application counts.
  app.get('/api/recruiter/jobs', recruiter, async (req, res, next) => {
    try {
      const jobs = await pool.query(`SELECT ${jobColumns} FROM jobs WHERE recruiter_id=$1 ORDER BY posted_at DESC, id DESC`, [req.user.id]);
      const applications = await pool.query(
        'SELECT a.job_id, a.status FROM applications a JOIN jobs j ON j.id = a.job_id WHERE j.recruiter_id=$1',
        [req.user.id]
      );
      res.json({ jobs: summarizePostings(jobs.rows, applications.rows) });
    } catch (error) { next(error); }
  });

  app.post('/api/recruiter/jobs', recruiter, async (req, res, next) => {
    const values = validateJob(req.body);
    if (!values) return res.status(400).json({ message: 'Provide a title, company, location, category, description and a valid employment type, within the length limits.' });
    let client;
    let transactionOpen = false;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      transactionOpen = true;
      const deadlineCheck = await client.query(
        'SELECT $1::timestamptz IS NULL OR $1::timestamptz > clock_timestamp() AS valid',
        [values[8]]
      );
      if (!deadlineCheck.rows[0].valid) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(400).json({ message: 'A new application deadline must be in the future.' });
      }
      const result = await client.query(
        `INSERT INTO jobs
           (recruiter_id, title, company, location, category, employment_type, salary, description, requirements, application_deadline)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING ${jobColumns}`,
        [req.user.id, ...values]
      );
      const stillFuture = await client.query(
        'SELECT $1::timestamptz IS NULL OR $1::timestamptz > clock_timestamp() AS valid',
        [values[8]]
      );
      if (!stillFuture.rows[0].valid) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(400).json({ message: 'A new application deadline must be in the future.' });
      }
      await client.query('COMMIT');
      transactionOpen = false;
      res.status(201).json({ message: 'Job posting created.', job: result.rows[0] });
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

  app.put('/api/recruiter/jobs/:id', recruiter, async (req, res, next) => {
    const id = readId(req.params.id);
    if (!id) return res.status(400).json({ message: 'Invalid job ID.' });
    const values = validateJob(req.body, new Date(), { allowPastDeadline: true });
    if (!values) return res.status(400).json({ message: 'Provide a title, company, location, category, description and a valid employment type, within the length limits.' });
    let client;
    let transactionOpen = false;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      transactionOpen = true;
      const current = await client.query(
        'SELECT application_deadline AS "applicationDeadline" FROM jobs WHERE id=$1 AND recruiter_id=$2 FOR UPDATE',
        [id, req.user.id]
      );
      if (!current.rowCount) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(404).json({ message: 'Job posting not found.' });
      }
      const requestedDeadline = values[8];
      const currentDeadline = current.rows[0].applicationDeadline;
      if (
        requestedDeadline &&
        new Date(requestedDeadline) <= new Date() &&
        (!currentDeadline || new Date(currentDeadline).getTime() !== new Date(requestedDeadline).getTime())
      ) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(400).json({ message: 'A new application deadline must be in the future.' });
      }
      const result = await client.query(
        `UPDATE jobs SET title=$3, company=$4, location=$5, category=$6, employment_type=$7, salary=$8, description=$9, requirements=$10, application_deadline=$11
         WHERE id=$1 AND recruiter_id=$2 RETURNING ${jobColumns}`,
        [id, req.user.id, ...values]
      );
      await client.query('COMMIT');
      transactionOpen = false;
      res.json({ message: 'Job posting updated.', job: result.rows[0] });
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

  // Archiving closes the posting: it leaves job search and stops accepting applications, but keeps its applications.
  app.patch('/api/recruiter/jobs/:id/archive', recruiter, async (req, res, next) => {
    const id = readId(req.params.id);
    if (!id) return res.status(400).json({ message: 'Invalid job ID.' });
    const archived = req.body ? req.body.archived : undefined;
    if (typeof archived !== 'boolean') return res.status(400).json({ message: 'archived must be true or false.' });
    try {
      const result = await pool.query(`UPDATE jobs SET is_open=$3 WHERE id=$1 AND recruiter_id=$2 RETURNING ${jobColumns}`, [id, req.user.id, !archived]);
      if (!result.rowCount) return res.status(404).json({ message: 'Job posting not found.' });
      res.json({ message: archived ? 'Job posting archived.' : 'Job posting restored.', job: result.rows[0] });
    } catch (error) { next(error); }
  });

  // Applications received for one posting, optionally filtered by status and by submission date (inclusive days, UTC).
  app.get('/api/recruiter/jobs/:id/applications', recruiter, async (req, res, next) => {
    const id = readId(req.params.id);
    if (!id) return res.status(400).json({ message: 'Invalid job ID.' });
    const { status, from, to } = req.query;
    if (status !== undefined && !STATUSES.includes(status)) return res.status(400).json({ message: 'Invalid application status filter.' });
    const fromDate = from === undefined ? undefined : readDate(from);
    const toDate = to === undefined ? undefined : readDate(to, 1);
    if (fromDate === null || toDate === null) return res.status(400).json({ message: 'from and to must be dates in YYYY-MM-DD format.' });
    try {
      const job = await pool.query(`SELECT ${jobColumns} FROM jobs WHERE id=$1 AND recruiter_id=$2`, [id, req.user.id]);
      if (!job.rowCount) return res.status(404).json({ message: 'Job posting not found.' });
      const conditions = ['a.job_id = $1'];
      const params = [id];
      if (status) { params.push(status); conditions.push(`a.status = $${params.length}`); }
      if (fromDate) { params.push(fromDate); conditions.push(`a.applied_at >= $${params.length}`); }
      if (toDate) { params.push(toDate); conditions.push(`a.applied_at < $${params.length}`); }
      const result = await pool.query(
        `SELECT a.id, a.status, a.cover_letter AS "coverLetter", a.applied_at AS "appliedAt", a.updated_at AS "updatedAt",
                u.email, p.first_name AS "firstName", p.last_name AS "lastName", p.headline, p.location, p.phone
         FROM applications a
         JOIN users u ON u.id = a.user_id
         LEFT JOIN profiles p ON p.user_id = a.user_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY a.applied_at DESC, a.id DESC`,
        params
      );
      res.json({ job: job.rows[0], applications: result.rows });
    } catch (error) { next(error); }
  });

  // Recruiters move candidates through the hiring process, only for applications to their own postings.
  app.patch('/api/recruiter/applications/:id/status', recruiter, async (req, res, next) => {
    const id = readId(req.params.id);
    if (!id) return res.status(400).json({ message: 'Invalid application ID.' });
    const status = req.body ? req.body.status : undefined;
    if (typeof status !== 'string' || !STATUSES.includes(status)) {
      return res.status(400).json({ message: 'Provide a valid status: Applied, Under Review, Interview, Offered, or Rejected.' });
    }

    let client;
    let transactionOpen = false;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      transactionOpen = true;

      const owned = await client.query(
        `SELECT a.id, a.user_id AS "userId", a.job_id AS "jobId",
                a.job_title AS "jobTitle", a.company, a.status,
                j.recruiter_id AS "recruiterId"
         FROM applications a
         JOIN jobs j ON j.id = a.job_id
         WHERE a.id=$1 AND j.recruiter_id=$2
         FOR UPDATE`,
        [id, req.user.id]
      );
      if (!owned.rowCount) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(404).json({ message: 'Application not found.' });
      }

      const application = owned.rows[0];
      const result = await client.query(
        'UPDATE applications SET status=$1, updated_at=CURRENT_TIMESTAMP WHERE id=$2 RETURNING id, job_id AS "jobId", status, applied_at AS "appliedAt", updated_at AS "updatedAt"',
        [status, id]
      );
      if (!result.rowCount) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(404).json({ message: 'Application not found.' });
      }
      if (application.status !== status) {
        await createApplicationStatusNotification(client, application, application.status, status);
      }

      await client.query('COMMIT');
      transactionOpen = false;
      res.json({ message: 'Application status updated.', application: result.rows[0] });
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

  app.post('/api/recruiter/applications/:id/interviews', recruiter, async (req, res, next) => {
    const applicationId = readId(req.params.id);
    if (!applicationId) return res.status(400).json({ message: 'Invalid application ID.' });
    const invitation = validateInterviewInvitation(req.body);
    if (!invitation) {
      return res.status(400).json({
        message: 'Provide a future scheduledAt ISO timestamp with a timezone, optional location (250 characters), HTTPS meetingLink (500 characters), and message (700 characters).'
      });
    }

    let client;
    let transactionOpen = false;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      transactionOpen = true;

      const applicationResult = await client.query(
        `SELECT a.id AS "applicationId", a.user_id AS "userId", a.job_id AS "jobId",
                a.job_title AS "jobTitle", a.company, j.recruiter_id AS "recruiterId"
         FROM applications a
         JOIN jobs j ON j.id = a.job_id
         WHERE a.id=$1 AND j.recruiter_id=$2
         FOR UPDATE`,
        [applicationId, req.user.id]
      );
      if (!applicationResult.rowCount) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(404).json({ message: 'Application not found.' });
      }

      const application = applicationResult.rows[0];
      const inserted = await client.query(
        `INSERT INTO interview_invitations
           (application_id, recruiter_id, scheduled_at, location, meeting_link, message)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, application_id AS "applicationId", scheduled_at AS "scheduledAt",
                   location, meeting_link AS "meetingLink", message,
                   created_at AS "createdAt"`,
        [
          application.applicationId,
          req.user.id,
          invitation.scheduledAt,
          invitation.location,
          invitation.meetingLink,
          invitation.message
        ]
      );
      const savedInvitation = {
        ...inserted.rows[0],
        userId: application.userId,
        jobId: application.jobId,
        jobTitle: application.jobTitle,
        company: application.company,
        recruiterId: application.recruiterId
      };
      await createInterviewInvitationNotification(client, savedInvitation);
      await client.query('COMMIT');
      transactionOpen = false;

      res.status(201).json({ invitation: inserted.rows[0] });
    } catch (error) {
      if (transactionOpen) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          return next(rollbackError);
        }
      }
      if (error.code === '23505') {
        return res.status(409).json({ message: 'An invitation already exists for this application and interview time.' });
      }
      next(error);
    } finally {
      if (client) client.release();
    }
  });

  app.get('/api/applications/me/interviews', authenticateUser, async (req, res, next) => {
    try {
      const result = await pool.query(
        `SELECT i.id, i.application_id AS "applicationId", a.job_id AS "jobId",
                a.job_title AS "jobTitle", a.company,
                i.scheduled_at AS "scheduledAt", i.location,
                i.meeting_link AS "meetingLink", i.message,
                i.created_at AS "createdAt"
         FROM interview_invitations i
         JOIN applications a ON a.id = i.application_id
         WHERE a.user_id = $1
         ORDER BY i.scheduled_at ASC, i.id ASC`,
        [req.user.id]
      );
      res.json({ invitations: result.rows });
    } catch (error) {
      next(error);
    }
  });
}

module.exports = {
  registerRecruiterRoutes,
  validateJob,
  validateApplicationDeadline,
  readDate,
  summarizePostings,
  validateInterviewInvitation
};
