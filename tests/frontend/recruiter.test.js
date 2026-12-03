// Unit tests for the recruiter dashboard (frontend/js/recruiter.js).
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, flush, jsonResponse } = require('./helpers/page');

const API = 'http://localhost:3000/api/recruiter';
const session = { careerconnect_token: 'token', careerconnect_role: 'recruiter' };
const counts = { Applied: 2, 'Under Review': 0, Interview: 1, Offered: 0, Rejected: 0 };
const activeJob = {
  id: 1, title: 'Backend Developer', company: 'Acme', location: 'Montreal', category: 'Engineering',
  employmentType: 'Full-time', salary: '$80k', description: 'APIs', requirements: 'Node.js',
  isOpen: true, postedAt: '2026-11-01T00:00:00Z', applicationCount: 3, applicationsByStatus: counts
};
const archivedJob = { ...activeJob, id: 2, title: 'Old Role', isOpen: false, applicationCount: 0, applicationsByStatus: {} };
const application = {
  id: 10, firstName: 'Sam', lastName: 'Lee', email: 'sam@example.com', headline: 'Developer', phone: '514',
  location: 'Montreal', coverLetter: '', status: 'Applied', appliedAt: '2026-11-05T00:00:00Z'
};

function recruiterApi({ jobs = [activeJob, archivedJob], applications = [application], overrides = {} } = {}) {
  return (url, init) => {
    const path = url.replace(API, '').split('?')[0];
    const key = `${init.method} ${path}`;
    if (overrides[key]) return overrides[key](url, init);
    if (key === 'GET /jobs') return jsonResponse({ jobs });
    if (key === 'GET /jobs/1/applications') return jsonResponse({ job: activeJob, applications });
    return jsonResponse({}, 404);
  };
}

const dashboardPage = (t, options = {}) => loadPage(t, {
  page: 'recruiter.html', scripts: ['js/recruiter.js'], session, fetch: recruiterApi(), ...options
});
const postingTitles = page => page.$$('#posting-list h3').map(h => h.textContent);
const buttonByText = (root, text) => [...root.querySelectorAll('button')].find(b => b.textContent.startsWith(text));

describe('recruiter dashboard (recruiter.js)', () => {
  test('a visitor without a session is asked to log in', async t => {
    const page = dashboardPage(t, { session: {} });
    await flush();
    assert.match(page.text('#page-status'), /Please log in with a recruiter account/);
    assert.equal(page.$('#page-status a').getAttribute('href'), 'login.html');
    assert.equal(page.calls.length, 0);
  });

  test('AT-16.4: Given a job seeker account, when opening the dashboard, then access is refused with a link to job search', async t => {
    const page = dashboardPage(t, { fetch: () => jsonResponse({ message: 'Recruiter access required.' }, 403) });
    await flush();
    assert.match(page.text('#page-status'), /only available to recruiter accounts/);
    assert.equal(page.$('#page-status a').getAttribute('href'), 'jobs.html');
    assert.equal(page.$('#dashboard').hidden, true);
  });

  test('an expired session clears the token and links to login', async t => {
    const page = dashboardPage(t, { fetch: () => jsonResponse({}, 401) });
    await flush();
    assert.match(page.text('#page-status'), /session has expired/);
    assert.equal(page.window.sessionStorage.getItem('careerconnect_token'), null);
  });

  test('AT-16.2: Given active and archived postings, when the dashboard loads, then counts and per-status tags are shown', async t => {
    const page = dashboardPage(t);
    await flush();
    assert.equal(page.$('#dashboard').hidden, false);
    assert.equal(page.text('#active-count'), '(1)');
    assert.equal(page.text('#archived-count'), '(1)');
    assert.deepEqual(postingTitles(page), ['Backend Developer']);
    assert.deepEqual(page.$$('.status-tag').map(tag => tag.textContent), ['2 Applied', '1 Interview']);
    page.click('.tab[data-view="archived"]');
    assert.deepEqual(postingTitles(page), ['Old Role']);
    assert.equal(page.$('.tab[data-view="archived"]').getAttribute('aria-pressed'), 'true');
  });

  test('AT-16.3: Given a new recruiter with no postings, when the dashboard loads, then an empty-state message is shown', async t => {
    const page = dashboardPage(t, { fetch: recruiterApi({ jobs: [] }) });
    await flush();
    assert.equal(page.$('#postings-empty').hidden, false);
    assert.match(page.text('#postings-empty'), /no active postings/);
    assert.ok(page.$('#new-posting'), 'a New posting button is available');
  });

  test('AT-17.2: Given a posting without a title, when saving, then the form explains the problem and nothing is sent', async t => {
    const page = dashboardPage(t);
    await flush();
    page.click('#new-posting');
    assert.equal(page.$('#posting-dialog').open, true);
    page.setValue('#posting-company', 'Acme');
    page.submit('#posting-form');
    await flush();
    assert.match(page.text('#posting-error'), /Please fill in the title/);
    assert.equal(page.calls.filter(call => call.method === 'POST').length, 0);
  });

  test('AT-17.1: Given a complete new posting, when saving, then it is created and the list is reloaded', async t => {
    const page = dashboardPage(t, { fetch: recruiterApi({ overrides: { 'POST /jobs': () => jsonResponse({ job: activeJob }, 201) } }) });
    await flush();
    page.click('#new-posting');
    for (const [field, value] of Object.entries({ title: 'QA Intern', company: 'Acme', location: 'Remote', category: 'QA', description: 'Test things' })) {
      page.setValue(`#posting-${field}`, value);
    }
    page.change('#posting-type', 'Internship');
    page.submit('#posting-form');
    await flush();
    const post = page.calls.find(call => call.method === 'POST');
    assert.equal(post.url, `${API}/jobs`);
    assert.equal(JSON.parse(post.body).title, 'QA Intern');
    assert.equal(JSON.parse(post.body).employmentType, 'Internship');
    assert.equal(page.$('#posting-dialog').open, false);
    assert.equal(page.calls.filter(call => call.url === `${API}/jobs` && call.method === 'GET').length, 2);
  });

  test('AT-17.3: Given an active posting, when editing it, then the form is pre-filled and saved with PUT', async t => {
    const page = dashboardPage(t, { fetch: recruiterApi({ overrides: { 'PUT /jobs/1': () => jsonResponse({ job: activeJob }) } }) });
    await flush();
    buttonByText(page.$('#posting-list'), 'Edit').click();
    assert.equal(page.text('#posting-dialog-title'), 'Edit posting');
    assert.equal(page.$('#posting-title').value, 'Backend Developer');
    page.setValue('#posting-title', 'Senior Backend Developer');
    page.submit('#posting-form');
    await flush();
    const put = page.calls.find(call => call.method === 'PUT');
    assert.equal(JSON.parse(put.body).title, 'Senior Backend Developer');
  });

  test('server validation errors keep the posting dialog open', async t => {
    const page = dashboardPage(t, { fetch: recruiterApi({ overrides: { 'PUT /jobs/1': () => jsonResponse({ message: 'Invalid employment type.' }, 400) } }) });
    await flush();
    buttonByText(page.$('#posting-list'), 'Edit').click();
    page.submit('#posting-form');
    await flush();
    assert.equal(page.text('#posting-error'), 'Invalid employment type.');
    assert.equal(page.$('#posting-dialog').open, true);
  });

  test('AT-17.3: Given an active posting, when archiving it, then the archive request is sent and postings reload', async t => {
    const page = dashboardPage(t, { fetch: recruiterApi({ overrides: { 'PATCH /jobs/1/archive': () => jsonResponse({ job: { ...activeJob, isOpen: false } }) } }) });
    await flush();
    buttonByText(page.$('#posting-list'), 'Archive').click();
    await flush();
    const patch = page.calls.find(call => call.method === 'PATCH');
    assert.deepEqual(JSON.parse(patch.body), { archived: true });
    assert.equal(page.calls.filter(call => call.url === `${API}/jobs` && call.method === 'GET').length, 2);
  });

  test('AT-17.4: Given a posting with applications, when filtering by status and dates, then the filters are sent and results shown', async t => {
    const page = dashboardPage(t);
    await flush();
    buttonByText(page.$('#posting-list'), 'Applications').click();
    await flush();
    assert.equal(page.$('#applications-section').hidden, false);
    assert.equal(page.text('#applications-count'), '1 application');
    assert.equal(page.text('#application-list h3'), 'Sam Lee');
    assert.equal(page.text('.cover-letter'), 'No cover letter provided.');

    page.change('#filter-status', 'Applied');
    page.setValue('#filter-from', '2026-11-01');
    page.submit('#filter-form');
    await flush();
    assert.equal(page.calls.at(-1).url, `${API}/jobs/1/applications?status=Applied&from=2026-11-01`);
  });

  test('a filter with no results shows a no-match message', async t => {
    const page = dashboardPage(t, { fetch: recruiterApi({ applications: [] }) });
    await flush();
    buttonByText(page.$('#posting-list'), 'Applications').click();
    await flush();
    assert.equal(page.text('#applications-status'), 'No one has applied to this posting yet.');
    page.change('#filter-status', 'Offered');
    page.submit('#filter-form');
    await flush();
    assert.equal(page.text('#applications-status'), 'No applications match these filters.');
  });

  test('AT-17.4: Given a candidate, when the recruiter sets the status to Interview, then it is saved', async t => {
    const page = dashboardPage(t, {
      fetch: recruiterApi({ overrides: { 'PATCH /applications/10/status': (_url, init) => jsonResponse({ application: { status: JSON.parse(init.body).status } }) } })
    });
    await flush();
    buttonByText(page.$('#posting-list'), 'Applications').click();
    await flush();
    page.change('#status-10', 'Interview');
    await flush();
    assert.deepEqual(JSON.parse(page.calls.find(call => call.method === 'PATCH').body), { status: 'Interview' });
    assert.equal(page.text('.status-feedback'), 'Saved');
  });

  test('a failed status update restores the previous status and shows why', async t => {
    const page = dashboardPage(t, {
      fetch: recruiterApi({ overrides: { 'PATCH /applications/10/status': () => jsonResponse({ message: 'Invalid status.' }, 400) } })
    });
    await flush();
    buttonByText(page.$('#posting-list'), 'Applications').click();
    await flush();
    page.change('#status-10', 'Offered');
    await flush();
    assert.equal(page.$('#status-10').value, 'Applied');
    assert.equal(page.text('.status-feedback'), 'Invalid status.');
  });

  test('an interview invitation in the past is refused', async t => {
    const page = dashboardPage(t);
    await flush();
    buttonByText(page.$('#posting-list'), 'Applications').click();
    await flush();
    buttonByText(page.$('#application-list'), 'Invite').click();
    assert.equal(page.text('#interview-candidate'), 'For Sam Lee');
    page.setValue('#interview-date', '2020-01-01');
    page.setValue('#interview-time', '10:00');
    page.submit('#interview-form');
    await flush();
    assert.equal(page.text('#interview-error'), 'Choose a future interview date and time.');
    assert.equal(page.calls.filter(call => call.url.includes('/interviews')).length, 0);
  });

  test('AT-19.3: Given a future date, when the recruiter sends an interview invitation, then it is posted and confirmed', async t => {
    const page = dashboardPage(t, { fetch: recruiterApi({ overrides: { 'POST /applications/10/interviews': () => jsonResponse({ invitation: { id: 1 } }, 201) } }) });
    await flush();
    buttonByText(page.$('#posting-list'), 'Applications').click();
    await flush();
    buttonByText(page.$('#application-list'), 'Invite').click();
    page.setValue('#interview-date', '2099-06-01');
    page.setValue('#interview-time', '14:30');
    page.setValue('#interview-link', 'https://meet.example.com/x');
    page.submit('#interview-form');
    await flush();
    const body = JSON.parse(page.calls.find(call => call.url.endsWith('/interviews')).body);
    assert.equal(body.meetingLink, 'https://meet.example.com/x');
    assert.equal(new Date(body.scheduledAt).getFullYear(), 2099);
    assert.equal(page.$('#interview-dialog').open, false);
    assert.equal(page.text('#applications-status'), 'Interview invitation sent to Sam Lee.');
  });
});
