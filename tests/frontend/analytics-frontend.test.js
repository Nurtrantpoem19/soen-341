const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { initializeApplications } = require('../../frontend/js/applications');
const { createApplicationApi } = require('../../frontend/js/application-api');
const html = fs.readFileSync(path.join(__dirname, '../../frontend/applications.html'), 'utf8');
const jobHtml = fs.readFileSync(path.join(__dirname, '../../frontend/job.html'), 'utf8');
const recruiterHtml = fs.readFileSync(path.join(__dirname, '../../frontend/recruiter.html'), 'utf8');
const jobDetailsScript = fs.readFileSync(path.join(__dirname, '../../frontend/js/job-details.js'), 'utf8');
const recruiterScript = fs.readFileSync(path.join(__dirname, '../../frontend/js/recruiter.js'), 'utf8');
const jobsStyles = fs.readFileSync(path.join(__dirname, '../../frontend/css/jobs.css'), 'utf8');
const analytics = { total: 4, byStatus: { Applied: 2, 'Under Review': 1, Interview: 1, Offered: 0, Rejected: 0 }, overTime: [{ period: '2026-10-01', count: 1 }, { period: '2026-11-01', count: 3 }] };
const application = { jobId: 1, jobTitle: '<img src=x onerror=alert(1)>', company: 'Demo company', status: 'Interview', appliedAt: '2026-11-01', updatedAt: '2026-11-02', coverLetter: '<script>bad()</script>' };
const tick = () => new Promise(resolve => setImmediate(resolve));
function setup(t, request) {
  const dom = new JSDOM(html, { url: 'http://localhost:3000/frontend/applications.html' });
  t.after(() => dom.window.close());
  return { document: dom.window.document, window: dom.window, ui: initializeApplications({ document: dom.window.document, request }) };
}
test('AC-AN-01: Given saved applications, when dashboard loads, then totals, status bars, activity and safe history agree', async t => {
  const { document, ui } = setup(t, async p => p.includes('analytics') ? { analytics } : { applications: [application] });
  await ui.ready;
  assert.equal(document.querySelector('#summary strong').textContent, '4');
  assert.equal(document.querySelectorAll('#status-chart .analytics-bar').length, 5);
  assert.equal(document.querySelector('#status-chart .analytics-bar').style.width, '50%');
  assert.equal(document.querySelectorAll('#activity-chart .analytics-bar')[1].style.width, '100%');
  assert.equal(document.querySelectorAll('#timeline tbody tr').length, 2);
  assert.equal(document.querySelector('#application-list h3').textContent, application.jobTitle);
  assert.equal(document.querySelectorAll('#application-list img, #application-list script').length, 0);
});
test('AC-AN-02: Given a dashboard, when week grouping or status filter changes, then correct requests update independent sections', async t => {
  const paths = [];
  const { document, window, ui } = setup(t, async p => { paths.push(p); return p.includes('analytics') ? { analytics } : { applications: [] }; });
  await ui.ready;
  document.querySelector('#bucket').value = 'week';
  document.querySelector('#bucket').dispatchEvent(new window.Event('change')); await tick();
  assert.equal(paths.at(-1), '/me/analytics?bucket=week');
  document.querySelector('#status-filter').value = 'Under Review';
  document.querySelector('#status-filter').dispatchEvent(new window.Event('change')); await tick();
  assert.equal(paths.at(-1), '/me?status=Under%20Review');
  assert.match(document.querySelector('#history-status').textContent, /No applications match/);
  assert.equal(document.querySelector('#summary strong').textContent, '4');
});
test('AC-AN-03: Given no applications, when dashboard loads, then zero totals and helpful empty states appear', async t => {
  const empty = { ...analytics, total: 0, byStatus: Object.fromEntries(Object.keys(analytics.byStatus).map(s => [s, 0])), overTime: [] };
  const { document, ui } = setup(t, async p => p.includes('analytics') ? { analytics: empty } : { applications: [] }); await ui.ready;
  assert.match(document.querySelector('#history-status').textContent, /No applications yet/);
  assert.match(document.querySelector('#activity-chart').textContent, /No application activity/);
  assert.equal(document.querySelector('#summary strong').textContent, '0');
  assert.equal(document.querySelector('#status-chart .analytics-bar').style.width, '0%');
});
test('AC-AN-04: Given a failed request, when Refresh succeeds, then the error clears; expired sessions hide private data', async t => {
  let mode = 'offline';
  const { document, window, ui } = setup(t, async p => {
    if (mode === 'offline') throw new Error('Offline. Retry.');
    if (mode === 'expired') throw Object.assign(new Error('Log in again.'), { status: 401 });
    return p.includes('analytics') ? { analytics } : { applications: [] };
  }); await ui.ready;
  assert.match(document.querySelector('#analytics-status').textContent, /Offline/);
  mode = 'ok'; document.querySelector('#refresh').click(); await tick();
  assert.equal(document.querySelector('#analytics-status').textContent, '');
  mode = 'expired'; document.querySelector('#bucket').dispatchEvent(new window.Event('change')); await tick();
  assert.equal(document.querySelector('#application-content').hidden, true);
  assert.equal(document.querySelector('#login-link').hidden, false);
});
test('AC-AN-05: Given overlapping analytics requests, when an old response arrives late, then the newest selection stays visible', async t => {
  let finishOld;
  const { document, ui } = setup(t, async p => {
    if (p.endsWith('month')) return new Promise(resolve => { finishOld = resolve; });
    return p.includes('analytics') ? { analytics: { ...analytics, total: 9 } } : { applications: [] };
  });
  document.querySelector('#bucket').value = 'week'; await ui.loadAnalytics();
  finishOld({ analytics }); await ui.ready;
  assert.equal(document.querySelector('#summary strong').textContent, '9');
});
test('AC-AN-06: Given no token or an expired session, when requesting analytics, then private requests are blocked or session is cleared', async () => {
  let token = null, calls = 0;
  const request = createApplicationApi({ sessionStorage: { getItem: () => token, removeItem: () => { token = null; } }, fetch: async (_url, options) => { calls++; assert.equal(options.headers.Authorization, 'Bearer test'); return { status: 401 }; } });
  await assert.rejects(request('/me/analytics'), { status: 401 }); assert.equal(calls, 0);
  token = 'test'; await assert.rejects(request('/me/analytics'), { status: 401 }); assert.equal(token, null);
});
test('AC-AN-07: Given the app server, when public pages or private files are requested, then only public assets are served', async t => {
  const { createApp } = require('../../backend/server');
  const server = createApp({ query: async () => ({ rows: [] }) }).listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(base + '/frontend/applications.html')).status, 200);
  assert.match(await (await fetch(base + '/')).text(), /href="applications.html"/);
  for (const file of ['/.env', '/server.js', '/backend/server.js', '/package.json', '/frontend/../package.json']) assert.equal((await fetch(base + file)).status, 404);
});

function jsonResponse(data, status = 200) {
  return {
    status,
    ok: status >= 200 && status < 300,
    async json() { return data; }
  };
}

async function flushTasks() {
  for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve));
}

test('recruiter deadline form converts local times to ISO and supports clearing deadlines', async t => {
  const dom = new JSDOM(recruiterHtml, {
    url: 'http://localhost:3000/frontend/recruiter.html',
    runScripts: 'outside-only'
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  const job = {
    id: 8,
    title: 'Local Time Engineer',
    company: 'Deadline Co',
    location: 'Montreal',
    category: 'Engineering',
    employmentType: 'Full-time',
    salary: '',
    description: 'Build software.',
    requirements: '',
    applicationDeadline: '2027-01-15T15:00:00.000Z',
    isOpen: true,
    postedAt: '2026-11-30T12:00:00.000Z',
    applicationCount: 0,
    applicationsByStatus: { Applied: 0, 'Under Review': 0, Interview: 0, Offered: 0, Rejected: 0 }
  };
  const calls = [];
  window.sessionStorage.setItem('careerconnect_token', 'recruiter-token');
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  window.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    if (url.endsWith('/jobs') && (!options.method || options.method === 'GET')) {
      return jsonResponse({ jobs: [job] });
    }
    if (options.method === 'POST' || options.method === 'PUT') {
      return jsonResponse({ job });
    }
    throw new Error(`Unexpected recruiter UI request: ${options.method} ${url}`);
  };
  window.eval(recruiterScript);
  await flushTasks();

  const deadlineInput = window.document.getElementById('posting-application-deadline');
  assert.equal(deadlineInput.type, 'datetime-local');
  assert.match(window.document.querySelector('label[for="posting-application-deadline"]').textContent, /optional/i);
  const deadlineHint = window.document.querySelector('.deadline-timezone-hint');
  assert.match(deadlineHint.textContent, /local time zone/i);

  window.document.getElementById('new-posting').click();
  for (const [name, value] of Object.entries({
    title: 'New Deadline Role',
    company: 'Deadline Co',
    location: 'Montreal',
    category: 'Engineering',
    employmentType: 'Full-time',
    description: 'Build software.'
  })) {
    window.document.getElementById(`posting-${name === 'employmentType' ? 'type' : name}`).value = value;
  }
  deadlineInput.value = '2027-02-20T09:30';
  window.document.getElementById('posting-form').dispatchEvent(
    new window.Event('submit', { bubbles: true, cancelable: true })
  );
  await flushTasks();
  const createCall = calls.find(call => call.options.method === 'POST');
  assert.ok(createCall);
  assert.equal(JSON.parse(createCall.options.body).applicationDeadline, new Date(deadlineInput.value).toISOString());

  const editButton = [...window.document.querySelectorAll('.posting-card .link-button')]
    .find(button => button.textContent === 'Edit');
  editButton.click();
  assert.equal(new Date(deadlineInput.value).toISOString(), job.applicationDeadline);

  deadlineInput.value = '';
  window.document.getElementById('posting-form').dispatchEvent(
    new window.Event('submit', { bubbles: true, cancelable: true })
  );
  await flushTasks();
  const editCall = calls.filter(call => call.options.method === 'PUT').at(-1);
  assert.equal(JSON.parse(editCall.options.body).applicationDeadline, null);
});

function setupJobDetails(t, { token = 'candidate-token', jobDeadline, state, onSubscribe } = {}) {
  const dom = new JSDOM(jobHtml, {
    url: 'http://localhost:3000/frontend/job.html?id=7',
    runScripts: 'outside-only'
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  const calls = [];
  if (token) {
    window.sessionStorage.setItem('careerconnect_token', token);
    window.sessionStorage.setItem('careerconnect_role', 'job_seeker');
  }
  window.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    if (url === 'http://localhost:3000/api/jobs/7') {
      return jsonResponse({
        job: {
          id: 7,
          title: 'Candidate Time Role',
          company: 'Deadline Co',
          category: 'Engineering',
          employmentType: 'Full-time',
          location: 'Montreal',
          salary: '',
          postedAt: '2026-11-30T12:00:00.000Z',
          description: 'Build software.',
          requirements: '',
          applicationDeadline: jobDeadline
        }
      });
    }
    if (url === 'http://localhost:3000/api/resumes') {
      return jsonResponse({ resumes: [] });
    }
    if (url.endsWith('/deadline-reminders/7')) {
      if (options.method === 'POST' || options.method === 'DELETE') {
        return onSubscribe
          ? onSubscribe(options)
          : jsonResponse({ subscribed: options.method === 'POST', message: options.method === 'POST' ? 'Deadline reminder enabled.' : 'Deadline reminder cancelled.' });
      }
      return jsonResponse(typeof state === 'function'
        ? state()
        : state || { subscribed: false, eligible: true, reason: null });
    }
    throw new Error(`Unexpected job-details UI request: ${options.method} ${url}`);
  };
  window.eval(jobDetailsScript);
  return { window, calls };
}

test('candidate deadline reminder persists across page loads and supports subscribe and cancel', async t => {
  let subscribed = false;
  const deadline = '2027-01-15T15:00:00.000Z';
  const state = () => ({ subscribed, eligible: true, reason: null });
  const buildPage = () => setupJobDetails(t, {
    jobDeadline: deadline,
    state,
    onSubscribe: async options => {
      assert.equal(options.headers.Authorization, 'Bearer candidate-token');
      assert.equal(options.body, undefined);
      subscribed = options.method === 'POST';
      return jsonResponse({
        subscribed,
        message: subscribed ? 'Deadline reminder enabled.' : 'Deadline reminder cancelled.'
      });
    }
  });

  const first = buildPage();
  await flushTasks();
  const firstDocument = first.window.document;
  const deadlineLabel = firstDocument.getElementById('application-deadline').textContent;
  assert.ok(deadlineLabel.includes(Intl.DateTimeFormat().resolvedOptions().timeZone));
  assert.equal(firstDocument.getElementById('deadline-reminder-button').textContent, 'Remind me before the deadline');
  assert.ok(firstDocument.getElementById('deadline-reminder-button').classList.contains('primary-button'));
  assert.match(jobsStyles, /background:\s*#4b0d1f/);

  firstDocument.getElementById('deadline-reminder-button').click();
  await flushTasks();
  assert.equal(subscribed, true);
  assert.equal(firstDocument.getElementById('deadline-reminder-button').textContent, 'Cancel deadline reminder');
  assert.match(firstDocument.getElementById('deadline-reminder-status').textContent, /enabled/i);
  assert.ok(first.calls.some(call => call.options.method === 'POST'));

  const refreshed = buildPage();
  await flushTasks();
  const refreshedButton = refreshed.window.document.getElementById('deadline-reminder-button');
  assert.equal(refreshedButton.textContent, 'Cancel deadline reminder');
  refreshedButton.click();
  await flushTasks();
  assert.equal(subscribed, false);
  assert.equal(refreshedButton.textContent, 'Remind me before the deadline');
  assert.match(refreshed.window.document.getElementById('deadline-reminder-status').textContent, /cancelled/i);
  assert.ok(refreshed.calls.some(call => call.options.method === 'DELETE'));
});

test('candidate deadline UI hides ineligible reminders, identifies expiry, and reports request failures', async t => {
  const expired = setupJobDetails(t, {
    jobDeadline: '2020-01-01T00:00:00.000Z',
    state: { subscribed: false, eligible: false, reason: 'The application deadline has passed.' }
  });
  await flushTasks();
  assert.ok(expired.window.document.getElementById('application-deadline').textContent.startsWith(
    new Date('2020-01-01T00:00:00.000Z').toLocaleString(undefined, {
      dateStyle: 'long',
      timeStyle: 'short'
    })
  ));
  assert.equal(expired.window.document.getElementById('apply-button').disabled, true);
  assert.equal(expired.window.document.getElementById('deadline-reminder-button').hidden, true);
  assert.match(expired.window.document.getElementById('apply-status').textContent, /deadline has passed/i);

  const applied = setupJobDetails(t, {
    jobDeadline: '2027-01-15T15:00:00.000Z',
    state: { subscribed: false, eligible: false, reason: 'You have already applied for this job.' }
  });
  await flushTasks();
  assert.equal(applied.window.document.getElementById('deadline-reminder-button').hidden, true);
  assert.match(applied.window.document.getElementById('deadline-reminder-status').textContent, /already applied/i);

  const failed = setupJobDetails(t, {
    jobDeadline: '2027-01-15T15:00:00.000Z',
    state: { subscribed: false, eligible: true, reason: null },
    onSubscribe: async () => jsonResponse({ message: 'Subscription service unavailable.' }, 503)
  });
  await flushTasks();
  const button = failed.window.document.getElementById('deadline-reminder-button');
  button.click();
  await flushTasks();
  assert.match(failed.window.document.getElementById('deadline-reminder-status').textContent, /service unavailable/i);
  assert.equal(button.disabled, false);
});
