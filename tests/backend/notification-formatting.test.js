const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
    createInterviewInvitationNotification,
    createInterviewReminderNotification,
    createDeadlineReminderNotification
} = require('../../backend/services/notifications');

async function createMessages(instant) {
    const client = {
        async query(sql, parameters) {
            if (sql.startsWith('SELECT')) {
                return { rowCount: 0, rows: [] };
            }
            return {
                rowCount: 1,
                rows: [{ message: parameters[3] }]
            };
        }
    };
    const interview = {
        id: 1,
        userId: 2,
        applicationId: 3,
        jobId: 4,
        jobTitle: 'Software Engineer',
        company: 'CareerConnect',
        recruiterId: 5,
        scheduledAt: instant
    };
    const invitation = await createInterviewInvitationNotification(client, interview);
    const interviewReminder = await createInterviewReminderNotification(client, interview);
    const deadlineReminder = await createDeadlineReminderNotification(client, {
        candidateId: 2,
        jobId: 4,
        jobTitle: 'Software Engineer',
        company: 'CareerConnect',
        applicationDeadline: instant
    });
    return [invitation.message, interviewReminder.message, deadlineReminder.message];
}

for (const { season, instant, expected } of [
    {
        season: 'winter',
        instant: '2026-12-02T15:00:00.000Z',
        expected: 'December 2, 2026, at 10:00 AM (ET)'
    },
    {
        season: 'summer',
        instant: '2026-07-02T14:00:00.000Z',
        expected: 'July 2, 2026, at 10:00 AM (ET)'
    }
]) {
    test(`deadline and interview notifications use Toronto ${season} time`, async () => {
        const messages = await createMessages(instant);
        for (const message of messages) {
            assert.ok(message.includes(expected), message);
            assert.doesNotMatch(message, /\bUTC\b|T\d{2}:\d{2}:\d{2}\.\d{3}Z/);
        }
    });
}
