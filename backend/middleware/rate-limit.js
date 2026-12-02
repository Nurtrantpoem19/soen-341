// Per-client request rate limiting (express-rate-limit), used on routes that read files from disk
// or fetch external URLs. A new limiter (with its own in-memory counter) is created per app instance,
// so tests that build several apps do not share counts.
const { rateLimit } = require('express-rate-limit');

function createRateLimit({ windowMs = 60 * 1000, limit = 120, message = 'Too many requests. Please wait a moment and try again.' } = {}) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ message })
  });
}

module.exports = { createRateLimit };
