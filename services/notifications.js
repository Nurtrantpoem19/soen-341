const { randomUUID } = require('node:crypto');

const NOTIFICATION_TYPES = new Set([
    'application_submitted',
    'new_application',
    'application_status',
    'interview_invitation',
    'interview_reminder',
    'deadline_reminder'
]);

const notificationColumns = `
    id,
    user_id AS "userId",
    type,
    title,
    message,
    link,
    application_id AS "applicationId",
    job_id AS "jobId",
    actor_user_id AS "actorUserId",
    dedupe_key AS "dedupeKey",
    created_at AS "createdAt",
    read_at AS "readAt",
    dismissed_at AS "dismissedAt"`;

function formatEasternDateTime(value) {
    const date = new Date(value);
    const dateLabel = date.toLocaleDateString('en-US', {
        timeZone: 'America/Toronto',
        year: 'numeric',
        month: 'long',
        day: 'numeric'
    });
    const timeLabel = date.toLocaleTimeString('en-US', {
        timeZone: 'America/Toronto',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
    });
    return `${dateLabel}, at ${timeLabel} (ET)`;
}

async function createNotification(client, notification) {
    const {
        userId,
        type,
        title,
        message,
        link = null,
        applicationId = null,
        jobId = null,
        actorUserId = null,
        dedupeKey
    } = notification;

    if (!Number.isSafeInteger(userId) || userId < 1) {
        throw new TypeError('Notification userId must be a positive safe integer.');
    }
    if (!NOTIFICATION_TYPES.has(type)) {
        throw new TypeError('Notification type is not supported.');
    }
    if (typeof title !== 'string' || !title.trim() || title.length > 160) {
        throw new TypeError('Notification title must contain 1 to 160 characters.');
    }
    if (typeof message !== 'string' || !message.trim() || message.length > 2000) {
        throw new TypeError('Notification message must contain 1 to 2000 characters.');
    }
    if (link !== null) {
        let parsedLink;
        try {
            parsedLink = new URL(link, 'http://careerconnect.local');
        } catch (error) {
            throw new TypeError('Notification link must be an internal path.', { cause: error });
        }
        if (
            typeof link !== 'string' ||
            !link.startsWith('/') ||
            link.startsWith('//') ||
            link.includes('\\') ||
            parsedLink.origin !== 'http://careerconnect.local'
        ) {
            throw new TypeError('Notification link must be an internal path.');
        }
    }
    if (typeof dedupeKey !== 'string' || !dedupeKey.trim() || dedupeKey.length > 200) {
        throw new TypeError('Notification dedupeKey must contain 1 to 200 characters.');
    }

    const existing = await client.query(
        'SELECT id FROM notifications WHERE user_id = $1 AND dedupe_key = $2',
        [userId, dedupeKey]
    );
    if (existing.rowCount) {
        return null;
    }

    const result = await client.query(
        `INSERT INTO notifications
            (user_id, type, title, message, link, application_id, job_id, actor_user_id, dedupe_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (user_id, dedupe_key) DO NOTHING
         RETURNING ${notificationColumns}`,
        [userId, type, title.trim(), message.trim(), link, applicationId, jobId, actorUserId, dedupeKey]
    );

    return result.rows[0] || null;
}

async function createApplicationSubmissionNotifications(client, application, recruiterId) {
    const { id, userId, jobId, jobTitle, company } = application;
    const submittedKey = `application:${id}:submitted:${userId}`;

    const applicantNotification = await createNotification(client, {
        userId,
        type: 'application_submitted',
        title: 'Application submitted',
        message: `Your application for ${jobTitle} at ${company} was submitted.`,
        link: `/frontend/job.html?id=${encodeURIComponent(jobId)}`,
        applicationId: id,
        jobId,
        dedupeKey: submittedKey
    });

    let recruiterNotification = null;
    if (recruiterId !== null && recruiterId !== undefined) {
        recruiterNotification = await createNotification(client, {
            userId: recruiterId,
            type: 'new_application',
            title: 'New application received',
            message: `A candidate applied for ${jobTitle} at ${company}.`,
            applicationId: id,
            jobId,
            actorUserId: userId,
            dedupeKey: `application:${id}:received:${recruiterId}`
        });
    }

    return { applicantNotification, recruiterNotification };
}

async function createApplicationStatusNotification(client, application, previousStatus, status) {
    const { id, userId, jobId, jobTitle, company } = application;
    return createNotification(client, {
        userId,
        type: 'application_status',
        title: 'Application status updated',
        message: `Your application for ${jobTitle} at ${company} moved from ${previousStatus} to ${status}.`,
        link: `/frontend/job.html?id=${encodeURIComponent(jobId)}`,
        applicationId: id,
        jobId,
        actorUserId: application.recruiterId,
        dedupeKey: `application:${id}:status:${randomUUID()}`
    });
}

async function createInterviewInvitationNotification(client, invitation) {
    const {
        id,
        userId,
        applicationId,
        jobId,
        jobTitle,
        company,
        recruiterId,
        scheduledAt,
        location,
        meetingLink,
        message: invitationMessage
    } = invitation;
    const scheduledLabel = formatEasternDateTime(scheduledAt);
    const details = [
        `Interview invitation for ${jobTitle} at ${company}: ${scheduledLabel}.`,
        location ? `Location: ${location}.` : null,
        meetingLink ? `Meeting link: ${meetingLink}` : null,
        invitationMessage || null
    ].filter(Boolean);

    return createNotification(client, {
        userId,
        type: 'interview_invitation',
        title: 'Interview invitation',
        message: details.join(' '),
        link: '/frontend/profile.html#interviews',
        applicationId,
        jobId,
        actorUserId: recruiterId,
        dedupeKey: `interview:${id}:candidate:${userId}`
    });
}

async function createInterviewReminderNotification(client, interview) {
    const {
        id,
        userId,
        applicationId,
        jobId,
        jobTitle,
        company,
        recruiterId,
        scheduledAt
    } = interview;
    const scheduledLabel = formatEasternDateTime(scheduledAt);

    return createNotification(client, {
        userId,
        type: 'interview_reminder',
        title: 'Upcoming interview',
        message: `Your interview for ${jobTitle} at ${company} is scheduled for ${scheduledLabel}.`,
        link: '/frontend/profile.html#interviews',
        applicationId,
        jobId,
        actorUserId: recruiterId,
        dedupeKey: `interview:${id}:reminder:${userId}`
    });
}

async function createDeadlineReminderNotification(client, reminder) {
    const {
        candidateId,
        jobId,
        jobTitle,
        company,
        applicationDeadline
    } = reminder;
    const deadlineDate = new Date(applicationDeadline);
    const deadline = deadlineDate.toISOString();
    const deadlineLabel = formatEasternDateTime(deadlineDate);

    return createNotification(client, {
        userId: candidateId,
        type: 'deadline_reminder',
        title: 'Application deadline approaching',
        message: `Applications for ${jobTitle} at ${company} close on ${deadlineLabel}.`,
        link: `/frontend/job.html?id=${encodeURIComponent(jobId)}`,
        jobId,
        dedupeKey: `deadline:${candidateId}:${jobId}:${deadline}`
    });
}

module.exports = {
    NOTIFICATION_TYPES,
    notificationColumns,
    createNotification,
    createApplicationSubmissionNotifications,
    createApplicationStatusNotification,
    createInterviewInvitationNotification,
    createInterviewReminderNotification,
    createDeadlineReminderNotification
};
