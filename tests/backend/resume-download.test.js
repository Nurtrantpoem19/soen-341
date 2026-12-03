// Unit tests for GET /api/resumes/:id/download error handling (backend/routes/resumes.js).
// Uses a fake database and user so no PostgreSQL instance is needed.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const { registerResumeRoutes } = require('../../backend/routes/resumes');

async function start(t, rows) {
  const app = express();
  const queries = [];
  registerResumeRoutes(app, { query: async (sql, params) => { queries.push(params); return { rowCount: rows.length, rows }; } }, (req, _res, next) => {
    req.user = { id: 1 };
    next();
  });
  app.use((_error, _req, res, _next) => res.status(500).json({ message: 'Internal server error' }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return { base: `http://127.0.0.1:${server.address().port}`, queries };
}

test('downloads the stored file with its original name for the owner', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-resume-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const storagePath = path.join(directory, 'stored.pdf');
  await fs.writeFile(storagePath, '%PDF-1.4 test');
  const { base, queries } = await start(t, [{ original_name: 'My CV.pdf', storage_path: storagePath }]);
  const response = await fetch(`${base}/api/resumes/3/download`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-disposition'), /My CV\.pdf/);
  assert.equal(await response.text(), '%PDF-1.4 test');
  assert.deepEqual(queries[0], [3, 1], 'the lookup is scoped to the logged-in user');
});

test('AT-9.3: Given a resume record whose file was removed, when downloading, then a clear 404 message is returned', async t => {
  const { base } = await start(t, [{ original_name: 'cv.pdf', storage_path: path.join(os.tmpdir(), 'cc-missing-resume-does-not-exist.pdf') }]);
  const response = await fetch(`${base}/api/resumes/3/download`);
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('content-disposition'), null, 'no download header on the error response');
  assert.deepEqual(await response.json(), { message: 'This resume file is no longer available. Please upload it again.' });
});

test('AT-9.4: Given another user\'s resume id, when downloading, then 404 is returned and no file content', async t => {
  const { base } = await start(t, []);
  const response = await fetch(`${base}/api/resumes/3/download`);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { message: 'Resume not found.' });
});

test('an invalid resume id is rejected with 400', async t => {
  const { base, queries } = await start(t, []);
  const response = await fetch(`${base}/api/resumes/abc/download`);
  assert.equal(response.status, 400);
  assert.equal(queries.length, 0);
});

test('resume routes are rate limited per client', async t => {
  const { base } = await start(t, []);
  const statuses = [];
  for (let i = 0; i < 121; i += 1) statuses.push((await fetch(`${base}/api/resumes/3/download`)).status);
  assert.equal(statuses.slice(0, 120).every(status => status === 404), true);
  const limited = await fetch(`${base}/api/resumes/3/download`);
  assert.equal(limited.status, 429);
  assert.match((await limited.json()).message, /Too many requests/);
});
