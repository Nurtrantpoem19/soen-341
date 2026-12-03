const { test } = require('node:test');
const assert = require('node:assert/strict');
const { migrate } = require('../../backend/db/migrate');
const {
    generateInterviewReminders,
    startNotificationReminderWorker,
    WORKER_INTERVAL_MS
} = require('../../backend/services/notification-reminders');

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

test('interview reminders select eligible candidates, include the 24-hour boundary, and deduplicate', async t => {
    const pool = await createPool();
    const userIds = [];
    const jobIds = [];
    t.after(async () => {
        try {
            for (const jobId of jobIds) {
                await pool.query('DELETE FROM jobs WHERE id=$1', [jobId]);
            }
            for (const userId of userIds) {
                await pool.query('DELETE FROM users WHERE id=$1', [userId]);
            }
        } finally {
            await pool.end();
        }
    });
    await migrateTestPool(pool);

    async function addUser(label) {
        const result = await pool.query(
            'INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id',
            [`reminders-${Date.now()}-${label}@example.com`, 'test-only']
        );
        userIds.push(result.rows[0].id);
        return result.rows[0].id;
    }

    async function addJob(recruiterId, title, company) {
        const result = await pool.query(
            `INSERT INTO jobs
                (recruiter_id, title, company, location, category, employment_type, description)
             VALUES ($1, $2, $3, 'Montreal', 'Engineering', 'Full-time', 'Build software')
             RETURNING id`,
            [recruiterId, title, company]
        );
        jobIds.push(result.rows[0].id);
        return result.rows[0].id;
    }

    async function addApplication(userId, jobId, status, title, company) {
        const result = await pool.query(
            `INSERT INTO applications (user_id, job_id, job_title, company, status)
             VALUES ($1, $2, $3, $4, $5) RETURNING id`,
            [userId, jobId, title, company, status]
        );
        return result.rows[0].id;
    }

    async function addInterview(applicationId, recruiterId, scheduledAt) {
        const result = await pool.query(
            `INSERT INTO interview_invitations (application_id, recruiter_id, scheduled_at)
             VALUES ($1, $2, $3) RETURNING id`,
            [applicationId, recruiterId, scheduledAt]
        );
        return result.rows[0].id;
    }

    const now = new Date('2026-12-01T12:00:00.000Z');
    const recruiterId = await addUser('recruiter');
    const candidateId = await addUser('candidate');
    const rejectedCandidateId = await addUser('rejected-candidate');
    const jobId = await addJob(recruiterId, 'Backend Engineer', 'CareerConnect Labs');
    const applicationId = await addApplication(
        candidateId,
        jobId,
        'Applied',
        'Backend Engineer',
        'CareerConnect Labs'
    );
    const rejectedJobId = await addJob(recruiterId, 'QA Engineer', 'Test Company');
    const rejectedApplicationId = await addApplication(
        rejectedCandidateId,
        rejectedJobId,
        'Rejected',
        'QA Engineer',
        'Test Company'
    );

    const withinWindowId = await addInterview(
        applicationId,
        recruiterId,
        new Date(now.getTime() + 6 * 60 * 60 * 1000)
    );
    const exactlyAtBoundaryId = await addInterview(
        applicationId,
        recruiterId,
        new Date(now.getTime() + 24 * 60 * 60 * 1000)
    );
    const outsideWindowId = await addInterview(
        applicationId,
        recruiterId,
        new Date(now.getTime() + 24 * 60 * 60 * 1000 + 1)
    );
    const pastInterviewId = await addInterview(
        applicationId,
        recruiterId,
        new Date(now.getTime() - 1)
    );
    const rejectedInterviewId = await addInterview(
        rejectedApplicationId,
        recruiterId,
        new Date(now.getTime() + 2 * 60 * 60 * 1000)
    );

    assert.ok(withinWindowId);
    assert.ok(exactlyAtBoundaryId);
    assert.ok(outsideWindowId);
    assert.ok(pastInterviewId);
    assert.ok(rejectedInterviewId);

    assert.equal(await generateInterviewReminders(pool, now), 2);

    const candidateNotifications = await pool.query(
        'SELECT * FROM notifications WHERE user_id=$1 ORDER BY dedupe_key',
        [candidateId]
    );
    assert.equal(candidateNotifications.rowCount, 2);
    assert.ok(candidateNotifications.rows.every(row => row.type === 'interview_reminder'));
    assert.ok(candidateNotifications.rows.every(row => row.application_id === applicationId));
    assert.ok(candidateNotifications.rows.every(row => row.job_id === jobId));
    assert.ok(candidateNotifications.rows.every(row => row.link === '/frontend/profile.html#interviews'));
    assert.ok(candidateNotifications.rows.some(row => row.dedupe_key === `interview:${withinWindowId}:reminder:${candidateId}`));
    assert.ok(candidateNotifications.rows.some(row => row.dedupe_key === `interview:${exactlyAtBoundaryId}:reminder:${candidateId}`));

    const withinMessage = candidateNotifications.rows.find(
        row => row.dedupe_key === `interview:${withinWindowId}:reminder:${candidateId}`
    ).message;
    assert.match(withinMessage, /Backend Engineer/);
    assert.match(withinMessage, /CareerConnect Labs/);
    assert.match(withinMessage, /December 1, 2026, at 1:00 PM \(ET\)/);

    assert.equal(Number((await pool.query(
        'SELECT COUNT(*) AS count FROM notifications WHERE user_id=$1',
        [recruiterId]
    )).rows[0].count), 0);
    assert.equal(Number((await pool.query(
        'SELECT COUNT(*) AS count FROM notifications WHERE user_id=$1',
        [rejectedCandidateId]
    )).rows[0].count), 0);
    assert.equal(await generateInterviewReminders(pool, now), 0);

    const additionalInterviewId = await addInterview(
        applicationId,
        recruiterId,
        new Date(now.getTime() + 12 * 60 * 60 * 1000)
    );
    const concurrentResults = pool.pgMemTestPool
        ? [
            await generateInterviewReminders(pool, now),
            await generateInterviewReminders(pool, now)
        ]
        : await Promise.all([
            generateInterviewReminders(pool, now),
            generateInterviewReminders(pool, now)
        ]);
    assert.equal(concurrentResults[0] + concurrentResults[1], 1);
    assert.equal(Number((await pool.query(
        'SELECT COUNT(*) AS count FROM notifications WHERE user_id=$1',
        [candidateId]
    )).rows[0].count), 3);
    assert.equal(Number((await pool.query(
        'SELECT COUNT(*) AS count FROM notifications WHERE user_id=$1 AND dedupe_key=$2',
        [candidateId, `interview:${additionalInterviewId}:reminder:${candidateId}`]
    )).rows[0].count), 1);
});

test('interview reminder generation rolls back and releases its client on database failure', async () => {
    const calls = [];
    const pool = {
        async connect() {
            return {
                async query(sql) {
                    calls.push(sql);
                    if (sql.startsWith('SELECT')) {
                        throw new Error('database unavailable');
                    }
                    return { rows: [] };
                },
                release() {
                    calls.push('RELEASE');
                }
            };
        }
    };

    await assert.rejects(
        generateInterviewReminders(pool, new Date('2026-12-01T12:00:00.000Z')),
        /database unavailable/
    );
    assert.equal(calls[0], 'BEGIN');
    assert.match(calls[1], /^SELECT/);
    assert.deepEqual(calls.slice(2), ['ROLLBACK', 'RELEASE']);
});

test('reminder worker starts immediately, runs on its interval, and waits for active work on stop', async () => {
    let tick;
    let timerId;
    let clearedTimerId;
    let resolveRun;
    let runCount = 0;
    const pool = {};
    const worker = startNotificationReminderWorker(pool, {
        generateReminders: () => {
            runCount += 1;
            return new Promise(resolve => {
                resolveRun = resolve;
            });
        },
        setInterval(callback, intervalMs) {
            tick = callback;
            timerId = 42;
            assert.equal(intervalMs, WORKER_INTERVAL_MS);
            return timerId;
        },
        clearInterval(id) {
            clearedTimerId = id;
        },
        logger: { error() {} }
    });

    assert.equal(runCount, 1);
    const overlappingRun = worker.runOnce();
    assert.equal(runCount, 1);
    let stopped = false;
    const stopping = worker.stop().then(() => {
        stopped = true;
    });
    assert.equal(clearedTimerId, timerId);
    assert.equal(stopped, false);

    resolveRun(1);
    assert.equal(await worker.initialRun, 1);
    assert.equal(await overlappingRun, 1);
    await stopping;
    assert.equal(stopped, true);

    tick();
    assert.equal(await worker.runOnce(), 0);
    assert.equal(runCount, 1);
});

test('worker logs failures and remains available for the next interval', async () => {
    let tick;
    let runCount = 0;
    const errors = [];
    const worker = startNotificationReminderWorker({}, {
        generateReminders: async () => {
            runCount += 1;
            if (runCount === 1) {
                throw new Error('database unavailable');
            }
            return 2;
        },
        setInterval(callback) {
            tick = callback;
            return 1;
        },
        clearInterval() {},
        logger: { error: (...args) => errors.push(args) }
    });

    assert.equal(await worker.initialRun, 0);
    assert.equal(errors.length, 1);
    assert.match(errors[0][1].message, /database unavailable/);

    tick();
    assert.equal(await worker.runOnce(), 2);
    assert.equal(runCount, 2);
    await worker.stop();
});

test('importing the application and creating an app instance do not start a worker', () => {
    const serverPath = require.resolve('../../backend/server');
    const cachedServer = require.cache[serverPath];
    delete require.cache[serverPath];
    const originalSetInterval = global.setInterval;
    global.setInterval = () => {
        throw new Error('background worker should not start');
    };

    try {
        const { createApp } = require('../../backend/server');
        assert.ok(createApp({ query: async () => ({ rows: [] }) }));
    } finally {
        global.setInterval = originalSetInterval;
        delete require.cache[serverPath];
        if (cachedServer) {
            require.cache[serverPath] = cachedServer;
        }
    }
});
