const {
    createInterviewReminderNotification,
    createDeadlineReminderNotification
} = require('./notifications');

const INTERVIEW_REMINDER_WINDOW_MS = 24 * 60 * 60 * 1000;
const WORKER_INTERVAL_MS = 60 * 1000;

async function generateInterviewReminders(pool, now = new Date()) {
    if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
        throw new TypeError('now must be a valid Date.');
    }

    const client = await pool.connect();
    let transactionOpen = false;
    try {
        await client.query('BEGIN');
        transactionOpen = true;

        const upcoming = await client.query(
            `SELECT i.id, i.application_id AS "applicationId",
                    i.scheduled_at AS "scheduledAt", i.recruiter_id AS "recruiterId"
             FROM interview_invitations i
             WHERE i.scheduled_at > $1
               AND i.scheduled_at <= $2
             ORDER BY i.scheduled_at ASC, i.id ASC`,
            [now, new Date(now.getTime() + INTERVIEW_REMINDER_WINDOW_MS)]
        );

        let createdCount = 0;
        for (const interview of upcoming.rows) {
            const applicationResult = await client.query(
                `SELECT user_id AS "userId", job_id AS "jobId",
                        job_title AS "jobTitle", company
                 FROM applications
                 WHERE id = $1 AND status <> 'Rejected'
                 FOR UPDATE`,
                [interview.applicationId]
            );
            if (!applicationResult.rowCount) {
                continue;
            }

            const notification = await createInterviewReminderNotification(client, {
                ...interview,
                ...applicationResult.rows[0]
            });
            if (notification) {
                createdCount += 1;
            }
        }

        await client.query('COMMIT');
        transactionOpen = false;
        return createdCount;
    } catch (error) {
        if (transactionOpen) {
            try {
                await client.query('ROLLBACK');
            } catch (rollbackError) {
                throw new AggregateError(
                    [error, rollbackError],
                    'Interview reminder generation and rollback both failed.',
                    { cause: rollbackError }
                );
            }
        }
        throw error;
    } finally {
        client.release();
    }
}

async function generateDeadlineReminders(pool, now = new Date()) {
    if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
        throw new TypeError('now must be a valid Date.');
    }

    const client = await pool.connect();
    let transactionOpen = false;
    try {
        await client.query('BEGIN');
        transactionOpen = true;

        const jobs = await client.query(
            `SELECT id, title AS "jobTitle", company,
                    application_deadline AS "applicationDeadline"
             FROM jobs
             WHERE is_open = TRUE
               AND application_deadline > $1
               AND application_deadline <= $2
             ORDER BY id ASC
             FOR UPDATE`,
            [now, new Date(now.getTime() + INTERVIEW_REMINDER_WINDOW_MS)]
        );

        let createdCount = 0;
        for (const job of jobs.rows) {
            const subscriptions = await client.query(
                `SELECT candidate_id AS "candidateId"
                 FROM deadline_reminder_subscriptions
                 WHERE job_id = $1
                 ORDER BY candidate_id ASC
                 FOR UPDATE`,
                [job.id]
            );

            for (const subscription of subscriptions.rows) {
                const application = await client.query(
                    'SELECT 1 FROM applications WHERE user_id = $1 AND job_id = $2',
                    [subscription.candidateId, job.id]
                );
                if (application.rowCount) {
                    await client.query(
                        'DELETE FROM deadline_reminder_subscriptions WHERE candidate_id = $1 AND job_id = $2',
                        [subscription.candidateId, job.id]
                    );
                    continue;
                }

                const notification = await createDeadlineReminderNotification(client, {
                    ...job,
                    candidateId: subscription.candidateId,
                    jobId: job.id
                });
                if (notification) {
                    createdCount += 1;
                }
            }
        }

        await client.query('COMMIT');
        transactionOpen = false;
        return createdCount;
    } catch (error) {
        if (transactionOpen) {
            try {
                await client.query('ROLLBACK');
            } catch (rollbackError) {
                throw new AggregateError(
                    [error, rollbackError],
                    'Deadline reminder generation and rollback both failed.',
                    { cause: rollbackError }
                );
            }
        }
        throw error;
    } finally {
        client.release();
    }
}

async function generateNotificationReminders(pool, now = new Date()) {
    const interviewCount = await generateInterviewReminders(pool, now);
    const deadlineCount = await generateDeadlineReminders(pool, now);
    return interviewCount + deadlineCount;
}

function startNotificationReminderWorker(pool, {
    intervalMs = WORKER_INTERVAL_MS,
    generateReminders = generateNotificationReminders,
    logger = console,
    setInterval: setIntervalFn = setInterval,
    clearInterval: clearIntervalFn = clearInterval
} = {}) {
    let stopped = false;
    let activeRun = null;

    function runOnce() {
        if (stopped) {
            return Promise.resolve(0);
        }
        if (activeRun) {
            return activeRun;
        }

        activeRun = (async () => {
            try {
                return await generateReminders(pool);
            } catch (error) {
                logger.error('Notification reminder worker failed:', error);
                return 0;
            } finally {
                activeRun = null;
            }
        })();
        return activeRun;
    }

    const initialRun = runOnce();
    const timer = setIntervalFn(() => {
        void runOnce();
    }, intervalMs);

    return {
        initialRun,
        runOnce,
        async stop() {
            if (!stopped) {
                stopped = true;
                clearIntervalFn(timer);
            }
            if (activeRun) {
                await activeRun;
            }
        }
    };
}

module.exports = {
    INTERVIEW_REMINDER_WINDOW_MS,
    WORKER_INTERVAL_MS,
    generateInterviewReminders,
    generateDeadlineReminders,
    generateNotificationReminders,
    startNotificationReminderWorker
};
