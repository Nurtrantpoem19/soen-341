// Unit tests for AI resume-to-job matching (User Story #21, backend/routes/resume-matching.js).
// The route is mounted on a bare Express app with a fake user, database and AI service,
// so the tests are offline, free and deterministic.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { registerResumeMatchingRoutes, countWords, categorize } = require('../../backend/routes/resume-matching');
const { FeedbackError } = require('../../backend/services/resume-feedback');

const longDescription = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ') + ' Python SQL teamwork';

async function startApp(t, { analyze, rows = [{ id: 5, storage_path: '/tmp/cv.pdf', mime_type: 'application/pdf' }] } = {}) {
  const queries = [];
  const analyses = [];
  const pool = { query: async (sql, params) => { queries.push({ sql, params }); return { rowCount: rows.length, rows }; } };
  const resumeFeedback = {
    analyze: async input => {
      analyses.push(input);
      return analyze ? analyze(input) : {
        feedback: { jobMatch: { score: 67, matchedSkills: ['Python', 'teamwork', 'fintech'], missingSkills: ['SQL', 'SQL'] } }
      };
    }
  };
  const app = express();
  app.use(express.json());
  registerResumeMatchingRoutes(app, pool, (req, _res, next) => { req.user = { id: 42 }; next(); }, resumeFeedback);
  app.use((error, _req, res, _next) => res.status(500).json({ message: error.message }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const post = async body => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/resume-matches`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    return { status: response.status, body: await response.json() };
  };
  return { post, queries, analyses };
}

describe('resume matching helpers', () => {
  test('countWords ignores extra whitespace', () => {
    assert.equal(countWords('  one two\n\tthree  '), 3);
    assert.equal(countWords('   '), 0);
  });

  test('categorize splits skills into hard skills, soft skills and keywords without duplicates', () => {
    assert.deepEqual(categorize(['Python', 'Teamwork', 'fintech', 'Python', 'REST API', 'problem-solving']), {
      keywords: ['fintech'],
      hardSkills: ['Python', 'REST API'],
      softSkills: ['Teamwork', 'problem-solving']
    });
  });
});

describe('POST /api/resume-matches', () => {
  test('AT-21.2: Given a resume and a job description, when matching, then a score and grouped matched/missing skills are returned', async t => {
    const app = await startApp(t);
    const { status, body } = await app.post({ resumeId: '5', description: longDescription });
    assert.equal(status, 200);
    assert.deepEqual(body, {
      score: 67,
      matched: { keywords: ['fintech'], hardSkills: ['Python'], softSkills: ['teamwork'] },
      missing: { keywords: [], hardSkills: ['SQL'], softSkills: [] }
    });
    assert.deepEqual(app.queries[0].params, [5, 42], 'the resume is looked up for the logged-in user only');
    assert.equal(app.analyses[0].filePath, '/tmp/cv.pdf');
    assert.equal(app.analyses[0].job.description, longDescription);
  });

  test('AT-21.3: Given pasted resume text and a pasted job description, when matching, then no database lookup is needed', async t => {
    const app = await startApp(t);
    const { status } = await app.post({ resumeText: 'Python developer', description: longDescription });
    assert.equal(status, 200);
    assert.equal(app.queries.length, 0);
    assert.equal(app.analyses[0].resumeText, 'Python developer');
  });

  test('AT-21.4: Given a job description under 50 words, when matching, then it is rejected before calling the AI', async t => {
    const app = await startApp(t);
    const { status, body } = await app.post({ resumeText: 'resume', description: 'Too short to match.' });
    assert.equal(status, 400);
    assert.match(body.message, /at least 50 words/);
    assert.equal(app.analyses.length, 0);
  });

  test('requires exactly one resume source', async t => {
    const app = await startApp(t);
    for (const body of [{ description: longDescription }, { resumeId: 5, resumeText: 'x', description: longDescription }, { resumeId: 'abc', description: longDescription }]) {
      const result = await app.post(body);
      assert.equal(result.status, 400);
      assert.match(result.body.message, /Select a saved resume/);
    }
  });

  test('rejects pasted resume text over 100,000 characters', async t => {
    const app = await startApp(t);
    const { status, body } = await app.post({ resumeText: 'x'.repeat(100001), description: longDescription });
    assert.equal(status, 400);
    assert.match(body.message, /100,000 characters/);
  });

  test('rejects a request that sends both a URL and a description', async t => {
    const app = await startApp(t);
    const { status } = await app.post({ resumeText: 'x', description: longDescription, url: 'https://example.com/job' });
    assert.equal(status, 400);
  });

  test('refuses private, local and malformed job URLs (SSRF protection)', async t => {
    const app = await startApp(t);
    for (const url of ['http://localhost:3000/api', 'http://127.0.0.1/admin', 'http://192.168.1.10/', 'http://169.254.169.254/latest/meta-data', 'http://0.0.0.0/', 'http://[::1]/', 'ftp://example.com/job', 'https://user:pass@example.com/', 'not a url']) {
      const { status } = await app.post({ resumeText: 'x', url });
      assert.equal(status, 400, url);
    }
    assert.equal(app.analyses.length, 0);
  });

  test('AT-20.4: Given another user\'s resume id, when matching, then the resume is not found', async t => {
    const app = await startApp(t, { rows: [] });
    const { status, body } = await app.post({ resumeId: 99, description: longDescription });
    assert.equal(status, 404);
    assert.equal(body.message, 'Resume not found.');
  });

  test('AT-21.4: Given an unreadable resume, when the AI cannot read it, then a clear 422 message is returned', async t => {
    const app = await startApp(t, { analyze: () => { throw new FeedbackError('unreadable', 'no text'); } });
    const { status, body } = await app.post({ resumeId: 5, description: longDescription });
    assert.equal(status, 422);
    assert.match(body.message, /could not read this resume/);
  });

  test('maps AI service failures to user-facing messages and status codes', async t => {
    const cases = { busy: 503, not_configured: 503, invalid_output: 502, incomplete: 502, refused: 422 };
    for (const [code, expected] of Object.entries(cases)) {
      const app = await startApp(t, { analyze: () => { throw new FeedbackError(code, 'details'); } });
      const { status, body } = await app.post({ resumeId: 5, description: longDescription });
      assert.equal(status, expected, code);
      assert.doesNotMatch(body.message, /details/, 'internal details are not leaked');
    }
  });

  test('an unreachable job URL asks the user to paste the description instead', async t => {
    const app = await startApp(t);
    const { status, body } = await app.post({ resumeText: 'x', url: 'http://unreachable.invalid/job' });
    assert.equal(status, 422);
    assert.match(body.message, /Paste its description instead/);
  });

  test('match requests are rate limited to 20 per minute per client', async t => {
    const app = await startApp(t);
    for (let i = 0; i < 20; i += 1) assert.equal((await app.post({ resumeText: 'x', description: 'short' })).status, 400);
    const { status, body } = await app.post({ resumeText: 'x', description: 'short' });
    assert.equal(status, 429);
    assert.match(body.message, /Too many match requests/);
  });

  test('unexpected errors are passed to the error handler', async t => {
    const app = await startApp(t, { analyze: () => { throw new Error('boom'); } });
    const { status } = await app.post({ resumeId: 5, description: longDescription });
    assert.equal(status, 500);
  });
});
