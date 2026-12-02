const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { JSDOM } = require('jsdom');
const { migrate } = require('../db/migrate');
const { createApp } = require('../server');
const { initializeApplications } = require('../frontend/js/applications');
const { createApplicationApi } = require('../frontend/js/application-api');

process.env.JWT_SECRET = 'lifecycle-integration-test-only';

// Real HTTP, real persisted records and production frontend code. No Gemini calls.
test('AC-LC: full application lifecycle connects recruiter, candidate, notifications and analytics', async t => {
  let pool;
  if (process.env.TEST_DATABASE_URL) {
    const { Pool } = require('pg');
    pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  } else {
    const { newDb, DataType } = require('pg-mem');
    const db = newDb({ noAstCoverageCheck: true });
    db.public.registerFunction({ name: 'trim', args: [DataType.text], returns: DataType.text, implementation: value => value.trim() });
    db.public.registerFunction({ name: 'length', args: [DataType.text], returns: DataType.integer, implementation: value => [...value].length });
    db.public.registerFunction({ name: 'strpos', args: [DataType.text, DataType.text], returns: DataType.integer, implementation: (value, search) => value.indexOf(search) + 1 });
    const { Pool } = db.adapters.createPg();
    pool = new Pool();
  }
  const users = [], jobs = [], windows = [];
  let server, base;
  t.after(async () => {
    windows.forEach(window => window.close());
    try {
      if (server?.listening) await new Promise(resolve => server.close(resolve));
      for (const id of jobs) await pool.query('DELETE FROM jobs WHERE id=$1', [id]);
      for (const id of users) await pool.query('DELETE FROM users WHERE id=$1', [id]);
    } finally { await pool.end(); }
  });
  await migrate(pool);
  async function start() {
    server = createApp(pool).listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  }
  await start();
  async function request(url, token, method = 'GET', body, expected = 200) {
    const response = await fetch(base + url, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const data = await response.json();
    assert.equal(response.status, expected, `${method} ${url}: ${JSON.stringify(data)}`);
    return data;
  }
  async function account(role) {
    const credentials = { email: `lifecycle-${randomUUID()}@example.test`, password: 'TestOnlyPassword42!', role };
    const { user } = await request('/api/auth/register', null, 'POST', credentials, 201);
    users.push(user.id);
    const { token } = await request('/api/auth/login', null, 'POST', credentials);
    return { ...user, token };
  }
  const recruiter = await account('recruiter');
  const candidate = await account('job_seeker');
  const outsider = await account('job_seeker');
  const otherRecruiter = await account('recruiter');
  await request('/api/profile', candidate.token, 'POST', {
    firstName: 'Demo', lastName: 'Candidate', phone: '555-0100', location: 'Montreal', headline: 'Developer', skills: ['JavaScript']
  }, 201);
  const posting = { title: `Lifecycle developer ${randomUUID()}`, company: 'Demo Labs', location: 'Montreal', category: 'Engineering', employmentType: 'Full-time', description: 'Build tested applications.', requirements: 'JavaScript\nSQL' };
  const { job } = await request('/api/recruiter/jobs', recruiter.token, 'POST', posting, 201);
  jobs.push(job.id);

  // Remap only the production localhost origin to this isolated ephemeral test server.
  const browserFetch = (url, options) => fetch(String(url).replace('http://localhost:3000', base), options);
  function page(file, token, role, query = '') {
    const dom = new JSDOM(fs.readFileSync(path.join(__dirname, '../frontend', file), 'utf8'), {
      url: `http://localhost:3000/frontend/${file}${query}`, runScripts: 'outside-only'
    });
    windows.push(dom.window);
    dom.window.fetch = browserFetch;
    dom.window.sessionStorage.setItem('careerconnect_token', token);
    dom.window.sessionStorage.setItem('careerconnect_role', role);
    return dom.window;
  }
  async function until(predicate, label) {
    for (let i = 0; i < 200; i++) {
      if (predicate()) return;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.fail(`Timed out: ${label}`);
  }
  let application;
  await t.test('Given a public posting, when the candidate applies through the page, then confirmation and one saved application appear', async () => {
    const search = await request(`/api/jobs?q=${encodeURIComponent(posting.title)}`);
    assert.equal(search.jobs.length, 1);
    assert.ok(search.jobs.some(item => item.id === job.id));
    const window = page('job.html', candidate.token, 'job_seeker', `?id=${job.id}`);
    window.eval(fs.readFileSync(path.join(__dirname, '../frontend/js/job-details.js'), 'utf8'));
    await until(() => !window.document.getElementById('job-details').hidden, 'job details');
    window.document.getElementById('apply-button').click();
    await until(() => window.document.getElementById('apply-status').dataset.state === 'success', 'submission confirmation');
    const history = await request('/api/applications/me', candidate.token);
    assert.equal(history.applications.length, 1);
    application = history.applications[0];
    assert.equal(application.status, 'Applied');
    assert.equal(application.jobTitle, posting.title);
    await request('/api/applications', candidate.token, 'POST', { jobId: job.id }, 409);
    const notifications = await request('/api/notifications', recruiter.token);
    assert.ok(notifications.notifications.some(item => item.type === 'new_application'));
  });

  const window = page('applications.html', candidate.token, 'job_seeker');
  const ui = initializeApplications({ document: window.document, request: createApplicationApi(window) });
  await ui.ready;
  for (const status of ['Applied', 'Under Review', 'Interview', 'Offered', 'Rejected']) {
    await t.test(`Given an owned application, when its recruiter sets ${status}, then history, notifications and dashboard agree`, async () => {
      if (status !== 'Applied') await request(`/api/recruiter/applications/${application.id}/status`, recruiter.token, 'PATCH', { status });
      const history = await request(`/api/applications/me?status=${encodeURIComponent(status)}`, candidate.token);
      assert.equal(history.applications.length, 1);
      assert.equal(history.applications[0].status, status);
      const analytics = (await request('/api/applications/me/analytics', candidate.token)).analytics;
      assert.equal(analytics.total, 1);
      assert.equal(analytics.byStatus[status], 1);
      assert.equal(Object.values(analytics.byStatus).reduce((a, b) => a + b, 0), 1);
      assert.equal(analytics.overTime.reduce((sum, row) => sum + row.count, 0), 1);
      await ui.refresh();
      assert.equal(window.document.querySelector('#summary strong').textContent, '1');
      assert.equal(window.document.querySelector('#application-list .job-type').textContent, status);
      const statusCard = [...window.document.querySelectorAll('#summary p')].find(card => card.querySelector('span').textContent === status);
      assert.equal(statusCard.querySelector('strong').textContent, '1');
      if (status !== 'Applied') {
        const notices = (await request('/api/notifications', candidate.token)).notifications;
        assert.ok(notices.some(item => item.type === 'application_status' && item.message.includes(status)));
        const count = notices.length;
        await request(`/api/recruiter/applications/${application.id}/status`, recruiter.token, 'PATCH', { status });
        assert.equal((await request('/api/notifications', candidate.token)).notifications.length, count, 'same status must not duplicate notifications');
      }
    });
  }
  await t.test('Given other accounts, when they access or mutate this application, then ownership is enforced', async () => {
    await request(`/api/applications/${application.id}/status`, candidate.token, 'PATCH', { status: 'Offered' }, 403);
    await request(`/api/recruiter/applications/${application.id}/status`, candidate.token, 'PATCH', { status: 'Offered' }, 403);
    await request(`/api/recruiter/applications/${application.id}/status`, otherRecruiter.token, 'PATCH', { status: 'Offered' }, 404);
    assert.equal((await request('/api/applications/me', outsider.token)).applications.length, 0);
    assert.equal((await request('/api/applications/me/analytics', outsider.token)).analytics.total, 0);
    assert.equal((await request('/api/notifications', outsider.token)).notifications.length, 0);
  });
  await t.test('Given an interview invitation, when the candidate checks notifications, then the persisted invitation is visible and readable', async () => {
    const scheduledAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
    await request(`/api/recruiter/applications/${application.id}/interviews`, recruiter.token, 'POST', { scheduledAt, location: 'Demo office' }, 201);
    assert.equal((await request('/api/applications/me/interviews', candidate.token)).invitations.length, 1);
    const notices = (await request('/api/notifications', candidate.token)).notifications;
    const invitation = notices.find(item => item.type === 'interview_invitation');
    assert.ok(invitation);
    await request(`/api/notifications/${invitation.id}/read`, outsider.token, 'PATCH', {}, 404);
    await request(`/api/notifications/${invitation.id}/read`, candidate.token, 'PATCH', {});
  });
  await t.test('Given an archived posting and a server restart, when history is loaded, then the past application and analytics remain', async () => {
    await request(`/api/recruiter/jobs/${job.id}/archive`, recruiter.token, 'PATCH', { archived: true });
    await request(`/api/jobs/${job.id}`, null, 'GET', undefined, 404);
    await request('/api/applications', outsider.token, 'POST', { jobId: job.id }, 404);
    await new Promise(resolve => server.close(resolve));
    await start();
    assert.equal((await request('/api/applications/me', candidate.token)).applications[0].status, 'Rejected');
    assert.equal((await request('/api/applications/me/analytics?bucket=week', candidate.token)).analytics.total, 1);
    await ui.refresh();
    assert.equal(window.document.querySelector('#application-list h3').textContent, posting.title);
  });
  await t.test('Given logout, when the old session reloads the dashboard, then the API refuses it and private content is hidden', async () => {
    await request('/api/auth/logout', candidate.token, 'POST', {});
    await request('/api/applications/me', candidate.token, 'GET', undefined, 401);
    await ui.refresh();
    assert.equal(window.document.getElementById('application-content').hidden, true);
    assert.equal(window.sessionStorage.getItem('careerconnect_token'), null);
  });
});
