const multer = require('multer');
const express = require('express');
const cors = require('cors');
const path = require('node:path');
const { createPool } = require('./db');
const { createAuthenticateUser } = require('./middleware/auth');
const { registerAuthRoutes } = require('./routes/auth');
const { registerProfileRoutes } = require('./routes/profile');
const { registerProfilePictureRoutes } = require('./routes/profile-pictures');
const { registerResumeRoutes } = require('./routes/resumes');
const { registerJobRoutes } = require('./routes/jobs');
const { registerApplicationRoutes } = require('./routes/applications');
const { registerApplicationAnalytics } = require('./routes/application-analytics');
const { registerNotificationRoutes } = require('./routes/notifications');
const { registerRecruiterRoutes } = require('./routes/recruiters');
const { registerResumeFeedbackRoutes } = require('./routes/resume-feedback');
const { createResumeFeedbackService } = require('./services/resume-feedback');
const { registerJobMatchRoutes } = require('./routes/job-matches');
const { registerResumeMatchingRoutes } = require('./routes/resume-matching');
const { startNotificationReminderWorker } = require('./services/notification-reminders');

const FRONTEND_DIR = path.join(__dirname, '..', 'frontend');

function createApp(pool, { resumeFeedback = createResumeFeedbackService() } = {}) {
  const app = express();
  const authenticateUser = createAuthenticateUser(pool);

  const allowedOrigins = new Set([
    'http://localhost:5500',
    ...(process.env.CORS_ALLOWED_ORIGINS || '')
      .split(',')
      .map(origin => origin.trim())
      .filter(Boolean)
  ]);

  app.use('/api', cors({
    origin(origin, callback) {
      callback(null, !origin || allowedOrigins.has(origin));
    }
  }));
  app.use(express.json({ limit: '32kb' }));
  // Only public assets are served; never expose the repository or uploads directory.
  app.use('/frontend', express.static(FRONTEND_DIR));
  app.get(['/', '/index.html'], (_req, res) => res.redirect('/frontend/index.html'));

  app.get('/api/health', async (req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ok', database: 'connected' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });

  registerAuthRoutes(app, pool, authenticateUser);
  registerProfileRoutes(app, pool, authenticateUser);
  registerProfilePictureRoutes(app, pool, authenticateUser);
  registerResumeRoutes(app, pool, authenticateUser);
  registerJobRoutes(app, pool);
  registerApplicationAnalytics(app, pool, authenticateUser);
  registerApplicationRoutes(app, pool, authenticateUser);
  registerNotificationRoutes(app, pool, authenticateUser);
  registerRecruiterRoutes(app, pool, authenticateUser);
  registerResumeFeedbackRoutes(app, pool, authenticateUser, resumeFeedback);
  registerJobMatchRoutes(app, pool, authenticateUser, resumeFeedback);
  registerResumeMatchingRoutes(app, pool, authenticateUser, resumeFeedback);

  app.use((error, req, res, _next) => {
    if (error.type === 'entity.parse.failed') {
      return res.status(400).json({ message: 'Invalid JSON.' });
    }

    if (error.type === 'entity.too.large') {
      return res.status(413).json({ message: 'Request too large.' });
    }

    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          message: 'Resume exceeds the 5 MB file size limit.'
        });
      }

      return res.status(400).json({
        message: 'File upload error: ' + error.message
      });
    }

    if (error.message === 'Only PDF and DOCX resumes are allowed') {
      return res.status(400).json({
        message: error.message
      });
    }

    console.error('Backend error:', error);
    res.status(500).json({ message: 'Internal server error' });
  });

  return app;
}

if (require.main === module) {
  const pool = createPool();
  const reminderWorker = startNotificationReminderWorker(pool);
  const server = createApp(pool).listen(
    process.env.PORT || 3000,
    '127.0.0.1',
    () => console.log('CareerConnect backend started on localhost.')
  );
  let shuttingDown = false;
  async function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    await reminderWorker.stop();
    server.close(() => pool.end());
  }
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, () => { void shutdown(); });
  }
}

module.exports = { createApp };
