// Unit tests for job search (frontend/js/jobs.js) and job details (frontend/js/job-details.js).
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, flush, jsonResponse } = require('./helpers/page');

const backendJob = {
  id: 7,
  title: 'Backend Developer',
  company: 'Acme',
  location: 'Montreal',
  category: 'Software Engineering',
  employmentType: 'Internship',
  salary: '$25/h',
  description: 'Build APIs.',
  requirements: 'Node.js\n\n  SQL  \nTeamwork',
  postedAt: '2026-11-20T12:00:00Z'
};
const categories = { categories: ['Software Engineering', 'Marketing'], employmentTypes: ['Full-time', 'Internship'] };

function searchApi(jobs = [backendJob]) {
  return url => url.endsWith('/categories') ? jsonResponse(categories) : jsonResponse({ jobs });
}

const jobsPage = (t, options = {}) => loadPage(t, { page: 'jobs.html', scripts: ['js/jobs.js'], fetch: searchApi(), ...options });
const searchCalls = page => page.calls.filter(call => !call.url.endsWith('/categories'));

describe('job search page (jobs.js)', () => {
  test('loads filter options and lists open jobs on first visit', async t => {
    const page = jobsPage(t);
    await flush();
    assert.deepEqual(page.$$('#category option').map(o => o.value), ['', 'Software Engineering', 'Marketing']);
    assert.deepEqual(page.$$('#type option').map(o => o.value), ['', 'Full-time', 'Internship']);
    assert.equal(searchCalls(page)[0].url, 'http://localhost:3000/api/jobs');
    assert.equal(page.text('#results-count'), '1 job found');
    assert.equal(page.$('#job-list a').getAttribute('href'), 'job.html?id=7');
    assert.equal(page.text('.job-company'), 'Acme · Montreal');
  });

  test('AT-13.1: Given a keyword, when searching, then the keyword is sent to the API and matching jobs are listed', async t => {
    const page = jobsPage(t);
    await flush();
    page.setValue('#keyword', '  developer ');
    page.submit('#search-form');
    await flush();
    assert.equal(searchCalls(page).at(-1).url, 'http://localhost:3000/api/jobs?q=developer');
    assert.equal(page.text('#job-list h3'), 'Backend Developer');
  });

  test('AT-13.2: Given location and type filters, when they change, then both are combined in one search', async t => {
    const page = jobsPage(t);
    await flush();
    page.setValue('#location', 'Montreal');
    page.change('#type', 'Internship');
    await flush();
    assert.equal(searchCalls(page).at(-1).url, 'http://localhost:3000/api/jobs?location=Montreal&type=Internship');
  });

  test('AT-13.3: Given a shared search URL, when the page opens, then the same filters are selected and searched', async t => {
    const page = jobsPage(t, { query: '?q=developer&category=Marketing&sort=title' });
    await flush();
    assert.equal(page.$('#keyword').value, 'developer');
    assert.equal(page.$('#category').value, 'Marketing');
    assert.equal(page.$('#sort').value, 'title');
    assert.equal(searchCalls(page)[0].url, 'http://localhost:3000/api/jobs?q=developer&category=Marketing&sort=title');
  });

  test('AT-13.3: Given new filters, when searching, then the address bar is updated so the search can be shared', async t => {
    const page = jobsPage(t);
    await flush();
    page.setValue('#keyword', 'data');
    page.change('#sort', 'oldest');
    await flush();
    assert.equal(page.window.location.search, '?q=data&sort=oldest');
  });

  test('AT-13.4: Given no matching jobs, when searching with filters, then a "no jobs found" message is shown', async t => {
    const page = jobsPage(t, { fetch: searchApi([]), query: '?q=astronaut' });
    await flush();
    assert.equal(page.text('#results-count'), 'No jobs found');
    assert.match(page.text('#search-status'), /No jobs match your search/);
    assert.equal(page.$('#search-status').hidden, false);
  });

  test('an empty job board without filters shows a check-back-later message', async t => {
    const page = jobsPage(t, { fetch: searchApi([]) });
    await flush();
    assert.match(page.text('#search-status'), /no job opportunities available/);
  });

  test('clear filters resets every field and searches again', async t => {
    const page = jobsPage(t, { query: '?q=x&location=y&sort=title' });
    await flush();
    page.click('#clear-filters');
    await flush();
    assert.equal(page.$('#keyword').value, '');
    assert.equal(page.$('#location').value, '');
    assert.equal(page.$('#sort').value, 'newest');
    assert.equal(searchCalls(page).at(-1).url, 'http://localhost:3000/api/jobs');
  });

  test('API and network errors are shown instead of results', async t => {
    let mode = 'error';
    const page = jobsPage(t, {
      fetch: url => {
        if (url.endsWith('/categories')) return jsonResponse({}, 500);
        if (mode === 'error') return jsonResponse({ message: 'Invalid sort.' }, 400);
        throw new TypeError('offline');
      }
    });
    await flush();
    assert.equal(page.text('#search-status'), 'Invalid sort.');
    mode = 'offline';
    page.submit('#search-form');
    await flush();
    assert.equal(page.text('#search-status'), 'Unable to connect to the server. Please try again.');
    assert.equal(page.$$('#job-list li').length, 0);
    assert.equal(page.$('#search-button').disabled, false);
  });

  test('a slow older search never replaces newer results', async t => {
    let releaseFirst;
    let searches = 0;
    const page = jobsPage(t, {
      fetch: url => {
        if (url.endsWith('/categories')) return jsonResponse(categories);
        searches += 1;
        if (searches === 1) return new Promise(resolve => { releaseFirst = resolve; });
        return jsonResponse({ jobs: [{ ...backendJob, title: 'Newest result' }] });
      }
    });
    await flush();
    page.submit('#search-form');
    await flush();
    releaseFirst(jsonResponse({ jobs: [{ ...backendJob, title: 'Stale result' }] }));
    await flush();
    assert.equal(page.text('#job-list h3'), 'Newest result');
  });

  test('job text from recruiters is rendered as text, never as HTML', async t => {
    const page = jobsPage(t, { fetch: searchApi([{ ...backendJob, title: '<img src=x onerror=alert(1)>' }]) });
    await flush();
    assert.equal(page.$$('#job-list img').length, 0);
    assert.equal(page.text('#job-list h3'), '<img src=x onerror=alert(1)>');
  });
});

function detailsApi(overrides = {}) {
  return url => {
    if (overrides[url]) return overrides[url](url);
    if (url === 'http://localhost:3000/api/jobs/7') return jsonResponse({ job: backendJob });
    if (url === 'http://localhost:3000/api/resumes') return jsonResponse({ resumes: [{ id: 3, original_name: 'cv.pdf' }] });
    if (url === 'http://localhost:3000/api/jobs/7/match') return jsonResponse({}, 404);
    return jsonResponse({}, 404);
  };
}

const detailsPage = (t, options = {}) => loadPage(t, {
  page: 'job.html', scripts: ['js/job-details.js'], query: '?id=7', fetch: detailsApi(), ...options
});
const seeker = { careerconnect_token: 'token', careerconnect_role: 'job_seeker' };

describe('job details page (job-details.js)', () => {
  test('a non-numeric job id shows an invalid link message without calling the API', async t => {
    const page = detailsPage(t, { query: '?id=abc' });
    await flush();
    assert.match(page.text('#details-status'), /not valid/);
    assert.equal(page.calls.length, 0);
  });

  test('an archived or missing job shows a no-longer-available message', async t => {
    const page = detailsPage(t, { query: '?id=99' });
    await flush();
    assert.match(page.text('#details-status'), /no longer available/);
    assert.equal(page.$('#job-details').hidden, true);
  });

  test('a server error and a network failure are reported', async t => {
    const failing = detailsPage(t, { fetch: () => jsonResponse({ message: 'Database down.' }, 500) });
    const offline = detailsPage(t, { fetch: () => { throw new TypeError('offline'); } });
    await flush();
    assert.equal(failing.text('#details-status'), 'Database down.');
    assert.equal(offline.text('#details-status'), 'Unable to connect to the server. Please try again.');
  });

  test('renders the full job description with trimmed requirements and a salary fallback', async t => {
    const page = detailsPage(t, { fetch: detailsApi({ 'http://localhost:3000/api/jobs/7': () => jsonResponse({ job: { ...backendJob, salary: '' } }) }) });
    await flush();
    assert.equal(page.text('#job-title'), 'Backend Developer');
    assert.equal(page.text('#job-salary'), 'Not specified');
    assert.deepEqual(page.$$('#job-requirements li').map(li => li.textContent), ['Node.js', 'SQL', 'Teamwork']);
    assert.equal(page.document.title, 'Backend Developer at Acme | CareerConnect');
    assert.equal(page.$('#login-hint').hidden, false, 'guests are asked to log in');
  });

  test('the back link returns to the search results the user came from', async t => {
    const page = detailsPage(t, { referrer: 'http://localhost:3000/frontend/jobs.html?q=dev' });
    await flush();
    assert.equal(page.$('#back-to-search').getAttribute('href'), 'jobs.html?q=dev');
  });

  test('a recruiter sees a notice instead of apply and match tools', async t => {
    const page = detailsPage(t, { session: { careerconnect_token: 'token', careerconnect_role: 'recruiter' } });
    await flush();
    assert.equal(page.$('#apply-card').hidden, true);
    assert.equal(page.$('#match-card').hidden, true);
    assert.equal(page.$('#recruiter-view-notice').hidden, false);
  });

  test('applying without logging in asks the user to log in and sends nothing', async t => {
    const page = detailsPage(t);
    await flush();
    page.click('#apply-button');
    await flush();
    assert.equal(page.text('#apply-status'), 'Please log in before applying.');
    assert.equal(page.calls.filter(call => call.method === 'POST').length, 0);
  });

  test('AT-15.2: Given a logged-in job seeker, when they apply, then the application is submitted and confirmed', async t => {
    const page = detailsPage(t, {
      session: seeker,
      fetch: detailsApi({ 'http://localhost:3000/api/applications': () => jsonResponse({ application: { id: 1 } }, 201) })
    });
    await flush();
    page.click('#apply-button');
    await flush();
    const post = page.calls.find(call => call.method === 'POST');
    assert.deepEqual(JSON.parse(post.body), { jobId: 7 });
    assert.equal(post.headers.Authorization, 'Bearer token');
    assert.equal(page.text('#apply-status'), 'Your application was submitted successfully.');
    assert.equal(page.$('#apply-status').dataset.state, 'success');
  });

  test('AT-15.3: Given the job seeker already applied, when applying again, then the duplicate message is shown', async t => {
    const page = detailsPage(t, {
      session: seeker,
      fetch: detailsApi({ 'http://localhost:3000/api/applications': () => jsonResponse({ message: 'You have already applied for this job.' }, 409) })
    });
    await flush();
    page.click('#apply-button');
    await flush();
    assert.equal(page.text('#apply-status'), 'You have already applied for this job.');
    assert.equal(page.$('#apply-button').disabled, false);
  });

  test('an expired session while applying clears the session and shows the login hint', async t => {
    const page = detailsPage(t, {
      session: seeker,
      fetch: detailsApi({ 'http://localhost:3000/api/applications': () => jsonResponse({}, 401) })
    });
    await flush();
    page.click('#apply-button');
    await flush();
    assert.equal(page.text('#apply-status'), 'Your session has expired. Please log in again.');
    assert.equal(page.window.sessionStorage.getItem('careerconnect_token'), null);
    assert.equal(page.$('#login-hint').hidden, false);
  });

  test('loads saved resumes and the previous AI match for a job seeker', async t => {
    const page = detailsPage(t, {
      session: seeker,
      fetch: detailsApi({
        'http://localhost:3000/api/jobs/7/match': () => jsonResponse({
          feedback: { summary: 'Good fit.', jobMatch: { score: 82, matchedSkills: ['Node.js'], missingSkills: ['SQL'] } }
        })
      })
    });
    await flush(8);
    assert.deepEqual(page.$$('#match-resume option').map(o => o.textContent), ['cv.pdf']);
    assert.equal(page.$('#match-button').disabled, false);
    assert.equal(page.text('#match-score'), '82%');
    assert.deepEqual(page.$$('#missing-skills li').map(li => li.textContent), ['SQL']);
    assert.equal(page.$('#match-result').hidden, false);
  });

  test('a job seeker without resumes is asked to upload one before matching', async t => {
    const page = detailsPage(t, {
      session: seeker,
      fetch: detailsApi({ 'http://localhost:3000/api/resumes': () => jsonResponse({ resumes: [] }) })
    });
    await flush(8);
    assert.equal(page.text('#match-status'), 'Upload a resume to enable AI matching.');
  });

  test('running an AI match posts the selected resume and renders the result', async t => {
    const page = detailsPage(t, {
      session: seeker,
      fetch: (url, init) => {
        if (url.endsWith('/match') && init.method === 'POST') {
          return jsonResponse({ feedback: { summary: 'Strong.', jobMatch: { score: 90, matchedSkills: ['SQL'], missingSkills: [] } } });
        }
        return detailsApi()(url);
      }
    });
    await flush(8);
    page.submit('#match-form');
    await flush();
    const post = page.calls.find(call => call.method === 'POST');
    assert.deepEqual(JSON.parse(post.body), { resumeId: 3 });
    assert.equal(page.text('#match-status'), 'Match complete.');
    assert.equal(page.text('#match-score'), '90%');
  });

  test('AI matcher errors are shown to the user', async t => {
    const page = detailsPage(t, {
      session: seeker,
      fetch: (url, init) => init.method === 'POST'
        ? jsonResponse({ message: 'The AI service is busy.' }, 503)
        : detailsApi()(url)
    });
    await flush(8);
    page.submit('#match-form');
    await flush();
    assert.equal(page.text('#match-status'), 'The AI service is busy.');
    assert.equal(page.text('#match-button'), 'Match my resume');
  });
});
