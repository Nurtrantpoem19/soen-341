const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const { migrate } = require('../../backend/db/migrate');
const { createApp } = require('../../backend/server');
const { generateDeadlineReminders } = require('../../backend/services/notification-reminders');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'deadline-reminder-test-secret';

async function createPool() {
  if (process.env.TEST_DATABASE_URL) {
    const { Pool } = require('pg');
    return new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  }
  const { newDb, DataType } = require('pg-mem');
  const database = newDb({ noAstCoverageCheck: true });
  database.public.registerFunction({
    name: 'trim',
    args: [DataType.text],
    returns: DataType.text,
    implementation: value => value.trim()
  });
  database.public.registerFunction({
    name: 'length',
    args: [DataType.text],
    returns: DataType.integer,
    implementation: value => [...value].length
  });
  database.public.registerFunction({
    name: 'strpos',
    args: [DataType.text, DataType.text],
    returns: DataType.integer,
    implementation: (text, search) => text.indexOf(search) + 1
  });
  database.public.registerFunction({
    name: 'clock_timestamp',
    args: [],
    returns: DataType.timestamptz,
    implementation: () => new Date()
  });
  const { Pool } = database.adapters.createPg();
  const pool = new Pool();
  pool.pgMemTestPool = true;
  return pool;
}

async function migrateTestPool(pool) {
  if (!pool.pgMemTestPool) {
    await migrate(pool);
    return;
  }
  const originalConnect = pool.connect.bind(pool);
  pool.connect = async () => {
    const client = await originalConnect();
    const originalQuery = client.query.bind(client);
    client.query = (sql, ...args) => originalQuery(
      typeof sql === 'string'
        ? sql.replace(
          'DROP CONSTRAINT IF EXISTS notifications_type_check',
          'DROP CONSTRAINT IF EXISTS notifications_constraint_1'
        )
        : sql,
      ...args
    );
    return client;
  };
  try {
    await migrate(pool);
  } finally {
    pool.connect = originalConnect;
  }
}

function makeJob(title, deadline = null) {
  return {
    title,
    company: 'Deadline Test Co',
    location: 'Montreal',
    category: 'Engineering',
    employmentType: 'Full-time',
    description: 'Build software.',
    applicationDeadline: deadline
  };
}

test('migration 010 is idempotent and preserves existing jobs and notifications', async t => {
  const pool = await createPool();
  const userIds = [];
  const jobIds = [];
  t.after(async () => {
    try {
      for (const id of jobIds) await pool.query('DELETE FROM jobs WHERE id=$1', [id]);
      for (const id of userIds) await pool.query('DELETE FROM users WHERE id=$1', [id]);
    } finally {
      await pool.end();
    }
  });
  await migrateTestPool(pool);

  const user = await pool.query(
    "INSERT INTO users (email, password_hash) VALUES ($1, 'test-only') RETURNING id",
    [`deadline-migration-${Date.now()}@example.test`]
  );
  userIds.push(user.rows[0].id);
  const job = await pool.query(
    `INSERT INTO jobs (title, company, location, category, employment_type, description)
     VALUES ('Legacy posting', 'Legacy Co', 'Montreal', 'Engineering', 'Full-time', 'Existing data')
     RETURNING id`,
  );
  jobIds.push(job.rows[0].id);
  await pool.query(
    `INSERT INTO notifications (user_id, type, title, message, dedupe_key)
     VALUES ($1, 'application_submitted', 'Existing notice', 'Keep this row', 'deadline-migration:legacy')`,
    [user.rows[0].id]
  );

  const before = await pool.query(
    'SELECT id, user_id, type, title, message, dedupe_key FROM notifications WHERE user_id=$1',
    [user.rows[0].id]
  );
  const migration = await fs.readFile(
    path.join(__dirname, '../../backend/db/migrations/010_application_deadline_subscriptions.sql'),
    'utf8'
  );
  await pool.query(migration);
  await pool.query(migration);
  const after = await pool.query(
    'SELECT id, user_id, type, title, message, dedupe_key FROM notifications WHERE user_id=$1',
    [user.rows[0].id]
  );
  const savedJob = await pool.query(
    'SELECT title, application_deadline AS "applicationDeadline" FROM jobs WHERE id=$1',
    [jobIds[0]]
  );

  assert.deepEqual(after.rows, before.rows);
  assert.deepEqual(savedJob.rows[0], { title: 'Legacy posting', applicationDeadline: null });
  const columns = await pool.query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_name='jobs' AND column_name='application_deadline'`
  );
  assert.equal(columns.rowCount, 1);
});

test('recruiters manage optional deadlines and only candidates can manage their own subscriptions', async t => {
  const pool = await createPool();
  const users = [];
  const jobs = [];
  let server;
  t.after(async () => {
    try {
      if (server?.listening) await new Promise(resolve => server.close(resolve));
      for (const id of jobs) await pool.query('DELETE FROM jobs WHERE id=$1', [id]);
      for (const id of users) await pool.query('DELETE FROM users WHERE id=$1', [id]);
    } finally {
      await pool.end();
    }
  });
  await migrateTestPool(pool);

  const marker = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  async function addUser(role, name) {
    const result = await pool.query(
      'INSERT INTO users (email, password_hash, role) VALUES ($1, $2, $3) RETURNING id',
      [`${name}-${marker}@example.test`, 'test-only', role]
    );
    users.push(result.rows[0].id);
    return result.rows[0].id;
  }
  const recruiter = await addUser('recruiter', 'recruiter');
  const otherRecruiter = await addUser('recruiter', 'other-recruiter');
  const candidate = await addUser('job_seeker', 'candidate');
  const otherCandidate = await addUser('job_seeker', 'other-candidate');

  server = createApp(pool).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const token = id => jwt.sign({ userId: id }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  async function request(method, url, as, body) {
    const response = await fetch(base + url, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(as ? { Authorization: `Bearer ${token(as)}` } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: response.status, body: await response.json() };
  }

  const future = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const created = await request('POST', '/api/recruiter/jobs', recruiter, makeJob(`Reminder role ${marker}`, future));
  assert.equal(created.status, 201);
  assert.equal(created.body.job.applicationDeadline, future);
  const jobId = created.body.job.id;
  jobs.push(jobId);

  const noDeadline = await request('POST', '/api/recruiter/jobs', recruiter, makeJob(`No deadline ${marker}`));
  assert.equal(noDeadline.status, 201);
  assert.equal(noDeadline.body.job.applicationDeadline, null);
  jobs.push(noDeadline.body.job.id);
  assert.equal((await request('POST', '/api/recruiter/jobs', recruiter, makeJob(`Bad date ${marker}`, '2026-02-30T10:00:00.000Z'))).status, 400);
  assert.equal((await request('POST', '/api/recruiter/jobs', recruiter, makeJob(`No zone ${marker}`, '2027-01-01T10:00:00'))).status, 400);
  assert.equal((await request('POST', '/api/recruiter/jobs', recruiter, makeJob(`Past date ${marker}`, '2020-01-01T00:00:00.000Z'))).status, 400);

  assert.equal((await request('PUT', `/api/recruiter/jobs/${jobId}`, otherRecruiter, makeJob('Forged edit', future))).status, 404);
  assert.equal((await request('PUT', `/api/recruiter/jobs/${jobId}`, recruiter, makeJob(`Updated ${marker}`, null))).status, 200);
  assert.equal((await pool.query('SELECT application_deadline FROM jobs WHERE id=$1', [jobId])).rows[0].application_deadline, null);
  assert.equal((await request('PUT', `/api/recruiter/jobs/${jobId}`, recruiter, makeJob(`Updated ${marker}`, future))).body.job.applicationDeadline, future);

  const subscriptionPath = `/api/applications/me/deadline-reminders/${jobId}`;
  assert.equal((await request('GET', subscriptionPath, null)).status, 401);
  assert.equal((await request('POST', subscriptionPath, recruiter)).status, 403);
  assert.equal((await request('POST', subscriptionPath, candidate, { candidateId: otherCandidate })).status, 201);
  assert.deepEqual(
    (await pool.query(
      'SELECT candidate_id, job_id FROM deadline_reminder_subscriptions WHERE job_id=$1',
      [jobId]
    )).rows,
    [{ candidate_id: candidate, job_id: jobId }]
  );
  assert.equal((await request('GET', subscriptionPath, candidate)).body.subscribed, true);
  assert.equal((await request('POST', subscriptionPath, candidate)).status, 200);
  assert.equal(Number((await pool.query(
    'SELECT COUNT(*) AS count FROM deadline_reminder_subscriptions WHERE candidate_id=$1 AND job_id=$2',
    [candidate, jobId]
  )).rows[0].count), 1);
  assert.equal((await request('GET', `/api/applications/me/deadline-reminders/${jobId}`, otherCandidate)).body.subscribed, false);
  assert.equal((await request('DELETE', subscriptionPath, candidate)).status, 200);
  assert.equal((await request('GET', subscriptionPath, candidate)).body.subscribed, false);

  await pool.query(
    `INSERT INTO applications (user_id, job_id, job_title, company)
     VALUES ($1, $2, 'Reminder role', 'Deadline Test Co')`,
    [candidate, jobId]
  );
  assert.equal((await request('POST', subscriptionPath, candidate)).status, 409);

  const expiredJob = await pool.query(
    `INSERT INTO jobs (recruiter_id, title, company, location, category, employment_type, description, application_deadline)
     VALUES ($1, $2, 'Deadline Test Co', 'Montreal', 'Engineering', 'Full-time', 'Expired posting', clock_timestamp() - interval '1 minute')
     RETURNING id`,
    [recruiter, `Expired ${marker}`]
  );
  jobs.push(expiredJob.rows[0].id);
  assert.equal((await request('POST', `/api/applications/me/deadline-reminders/${expiredJob.rows[0].id}`, otherCandidate)).status, 409);
  assert.equal((await request('POST', '/api/applications', candidate, { jobId: expiredJob.rows[0].id })).status, 409);

  const applyJob = await request('POST', '/api/recruiter/jobs', recruiter, makeJob(`Apply before deadline ${marker}`, future));
  assert.equal(applyJob.status, 201);
  jobs.push(applyJob.body.job.id);
  assert.equal((await request('POST', '/api/applications', candidate, { jobId: applyJob.body.job.id })).status, 201);

  const archive = await request('PATCH', `/api/recruiter/jobs/${jobId}/archive`, recruiter, { archived: true });
  assert.equal(archive.status, 200);
  assert.equal((await request('POST', subscriptionPath, candidate)).status, 409);
});

test('deadline reminders honor the opt-in, deadline window, application state, and stable dedupe key', async t => {
  const pool = await createPool();
  const users = [];
  const jobs = [];
  t.after(async () => {
    try {
      for (const id of jobs) await pool.query('DELETE FROM jobs WHERE id=$1', [id]);
      for (const id of users) await pool.query('DELETE FROM users WHERE id=$1', [id]);
    } finally {
      await pool.end();
    }
  });
  await migrateTestPool(pool);
  const now = new Date('2026-12-01T12:00:00.000Z');
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  async function addCandidate(name) {
    const result = await pool.query(
      "INSERT INTO users (email, password_hash) VALUES ($1, 'test-only') RETURNING id",
      [`${name}-${suffix}@example.test`]
    );
    users.push(result.rows[0].id);
    return result.rows[0].id;
  }
  async function addJob(name, deadline, isOpen = true) {
    const result = await pool.query(
      `INSERT INTO jobs (title, company, location, category, employment_type, description, is_open, application_deadline)
       VALUES ($1, 'Deadline Test Co', 'Montreal', 'Engineering', 'Full-time', 'Reminder fixture', $2, $3)
       RETURNING id`,
      [name, isOpen, deadline]
    );
    jobs.push(result.rows[0].id);
    return result.rows[0].id;
  }
  async function subscribe(candidateId, jobId) {
    await pool.query(
      'INSERT INTO deadline_reminder_subscriptions (candidate_id, job_id) VALUES ($1, $2)',
      [candidateId, jobId]
    );
  }

  const candidate = await addCandidate('opted-in');
  const otherCandidate = await addCandidate('not-opted-in');
  const withinJob = await addJob('Within deadline', new Date(now.getTime() + 23 * 60 * 60 * 1000));
  const boundaryJob = await addJob('Boundary deadline', new Date(now.getTime() + 24 * 60 * 60 * 1000));
  const distantJob = await addJob('Distant deadline', new Date(now.getTime() + 24 * 60 * 60 * 1000 + 1));
  const expiredJob = await addJob('Expired deadline', new Date(now.getTime() - 1));
  const archivedJob = await addJob('Archived deadline', new Date(now.getTime() + 2 * 60 * 60 * 1000), false);
  const noDeadlineJob = await addJob('No deadline', null);
  const appliedJob = await addJob('Already applied', new Date(now.getTime() + 3 * 60 * 60 * 1000));
  await subscribe(candidate, withinJob);
  await subscribe(candidate, boundaryJob);
  await subscribe(candidate, distantJob);
  await subscribe(candidate, expiredJob);
  await subscribe(candidate, archivedJob);
  await subscribe(candidate, noDeadlineJob);
  await subscribe(candidate, appliedJob);
  await pool.query(
    `INSERT INTO applications (user_id, job_id, job_title, company)
     VALUES ($1, $2, 'Already applied', 'Deadline Test Co')`,
    [candidate, appliedJob]
  );

  assert.equal(await generateDeadlineReminders(pool, now), 2);
  assert.equal(await generateDeadlineReminders(pool, now), 0);
  const reminders = await pool.query(
    `SELECT user_id, type, title, message, link, job_id, dedupe_key
     FROM notifications WHERE type='deadline_reminder' AND user_id=$1 ORDER BY job_id`,
    [candidate]
  );
  assert.equal(reminders.rowCount, 2);
  assert.deepEqual(reminders.rows.map(row => row.job_id), [withinJob, boundaryJob].sort((a, b) => a - b));
  for (const row of reminders.rows) {
    assert.equal(row.user_id, candidate);
    assert.equal(row.type, 'deadline_reminder');
    assert.equal(row.title, 'Application deadline approaching');
    assert.match(row.message, /Deadline Test Co/);
    assert.match(row.message, /December 2, 2026, at/);
    assert.match(row.message, /\(ET\)\./);
    assert.equal(row.link, `/frontend/job.html?id=${row.job_id}`);
    assert.match(row.dedupe_key, new RegExp(`^deadline:${candidate}:${row.job_id}:`));
  }
  assert.equal(Number((await pool.query(
    "SELECT COUNT(*) AS count FROM notifications WHERE type='deadline_reminder' AND user_id=$1",
    [otherCandidate]
  )).rows[0].count), 0);

  const changedAt = new Date(now.getTime() + 6 * 60 * 60 * 1000);
  await pool.query('UPDATE jobs SET application_deadline=$1 WHERE id=$2', [changedAt, distantJob]);
  assert.equal(await generateDeadlineReminders(pool, now), 1);
  assert.equal(await generateDeadlineReminders(pool, now), 0);
  const changedNotifications = await pool.query(
    "SELECT dedupe_key FROM notifications WHERE type='deadline_reminder' AND user_id=$1 AND job_id=$2",
    [candidate, distantJob]
  );
  assert.deepEqual(changedNotifications.rows.map(row => row.dedupe_key), [
    `deadline:${candidate}:${distantJob}:${changedAt.toISOString()}`
  ]);

  const cancelledJob = await addJob('Cancelled subscription', new Date(now.getTime() + 60 * 60 * 1000));
  await subscribe(candidate, cancelledJob);
  await pool.query('DELETE FROM deadline_reminder_subscriptions WHERE candidate_id=$1 AND job_id=$2', [candidate, cancelledJob]);
  assert.equal(await generateDeadlineReminders(pool, now), 0);
});

test('simultaneous deadline reminder generation inserts one notification per candidate and job', async t => {
  const pool = await createPool();
  const users = [];
  const jobs = [];
  t.after(async () => {
    try {
      for (const id of jobs) await pool.query('DELETE FROM jobs WHERE id=$1', [id]);
      for (const id of users) await pool.query('DELETE FROM users WHERE id=$1', [id]);
    } finally {
      await pool.end();
    }
  });
  await migrateTestPool(pool);
  const candidate = (await pool.query(
    "INSERT INTO users (email, password_hash) VALUES ($1, 'test-only') RETURNING id",
    [`deadline-race-${Date.now()}@example.test`]
  )).rows[0].id;
  users.push(candidate);
  const job = (await pool.query(
    `INSERT INTO jobs (title, company, location, category, employment_type, description, application_deadline)
     VALUES ('Concurrent deadline', 'Deadline Test Co', 'Montreal', 'Engineering', 'Full-time', 'Race test', $1)
     RETURNING id`,
    [new Date('2026-12-01T20:00:00.000Z')]
  )).rows[0].id;
  jobs.push(job);
  await pool.query(
    'INSERT INTO deadline_reminder_subscriptions (candidate_id, job_id) VALUES ($1, $2)',
    [candidate, job]
  );
  const now = new Date('2026-12-01T12:00:00.000Z');
  const results = pool.pgMemTestPool
    ? [await generateDeadlineReminders(pool, now), await generateDeadlineReminders(pool, now)]
    : await Promise.all([
      generateDeadlineReminders(pool, now),
      generateDeadlineReminders(pool, now)
    ]);
  assert.equal(results.reduce((sum, count) => sum + count, 0), 1);
  assert.equal(Number((await pool.query(
    "SELECT COUNT(*) AS count FROM notifications WHERE type='deadline_reminder' AND user_id=$1 AND job_id=$2",
    [candidate, job]
  )).rows[0].count), 1);
});

test('deadline reminder generation rolls back and releases its client on database failure', async () => {
  const calls = [];
  const pool = {
    async connect() {
      return {
        async query(sql) {
          calls.push(sql);
          if (sql.startsWith('SELECT')) throw new Error('database unavailable');
          return { rows: [] };
        },
        release() { calls.push('RELEASE'); }
      };
    }
  };
  await assert.rejects(
    generateDeadlineReminders(pool, new Date('2026-12-01T12:00:00.000Z')),
    /database unavailable/
  );
  assert.deepEqual(calls, ['BEGIN', calls[1], 'ROLLBACK', 'RELEASE']);
  assert.match(calls[1], /^SELECT/);
});
