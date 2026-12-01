ALTER TABLE notifications
    DROP CONSTRAINT IF EXISTS notifications_type_check;

ALTER TABLE notifications
    ADD CONSTRAINT notifications_type_check CHECK (type IN (
        'application_submitted',
        'new_application',
        'application_status',
        'interview_invitation',
        'interview_reminder',
        'deadline_reminder'
    ));

CREATE INDEX IF NOT EXISTS interview_invitations_scheduled_at_idx
    ON interview_invitations(scheduled_at);
