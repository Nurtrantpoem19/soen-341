// Unit tests for backend/server.js: health check, static serving and the global error handler.
// A fake pool is used, so no database is needed.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../../backend/server');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'server-test-only-secret';

async function start(t, pool) {
  const server = createApp(pool).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

describe('backend server', () => {
  test('AT-1.1: Given a running database, when GET /api/health is called, then it reports ok and connected', async t => {
    const base = await start(t, { query: async () => ({ rows: [{ '?column?': 1 }] }) });
    const response = await fetch(`${base}/api/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok', database: 'connected' });
  });

  test('AT-1.2: Given the database is down, when GET /api/health is called, then it returns 503 without internal details', async t => {
    const base = await start(t, { query: async () => { throw new Error('connect ECONNREFUSED 127.0.0.1:5432'); } });
    const response = await fetch(`${base}/api/health`);
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.deepEqual(body, { status: 'unavailable' });
    assert.doesNotMatch(JSON.stringify(body), /ECONNREFUSED/);
  });

  test('the site root redirects to the frontend home page', async t => {
    const base = await start(t, { query: async () => ({ rows: [] }) });
    const response = await fetch(`${base}/`, { redirect: 'manual' });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), '/frontend/index.html');
  });

  test('malformed JSON bodies are rejected with 400', async t => {
    const base = await start(t, { query: async () => ({ rows: [] }) });
    const response = await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"email":'
    });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { message: 'Invalid JSON.' });
  });

  test('JSON bodies over 32 KB are rejected with 413', async t => {
    const base = await start(t, { query: async () => ({ rows: [] }) });
    const response = await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'x'.repeat(40 * 1024) })
    });
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { message: 'Request too large.' });
  });

  test('unexpected errors return a generic 500 message', async t => {
    const base = await start(t, { query: async () => { throw new Error('secret database detail'); } });
    const response = await fetch(`${base}/api/jobs`);
    assert.equal(response.status, 500);
    const text = await response.text();
    assert.doesNotMatch(text, /secret database detail/);
  });
});
