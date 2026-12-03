// Unit tests for the profile page (frontend/js/profile.js).
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, flush, jsonResponse } = require('./helpers/page');

const API = 'http://localhost:3000/api';
const seekerSession = { careerconnect_token: 'token' };
const savedProfile = {
  firstName: 'Sam', lastName: 'Lee', phone: '514-555-0100', location: 'Montreal',
  headline: 'Junior Developer', summary: 'Hello', skills: ['JavaScript', 'SQL'], company: ''
};

function profileApi({ role = 'job_seeker', profile = null, resumes = [], invitations = [], overrides = {} } = {}) {
  return (url, init) => {
    const key = `${init.method} ${url}`;
    if (overrides[key]) return overrides[key](url, init);
    if (key === `GET ${API}/auth/me`) return jsonResponse({ user: { role, email: 'sam@example.com' } });
    if (key === `GET ${API}/profile/me`) return profile ? jsonResponse({ profile }) : jsonResponse({ message: 'Not found' }, 404);
    if (key === `GET ${API}/resumes`) return jsonResponse({ resumes });
    if (key === `GET ${API}/applications/me/interviews`) return jsonResponse({ invitations });
    return jsonResponse({}, 404);
  };
}

const profilePage = (t, options = {}) => loadPage(t, {
  page: 'profile.html', scripts: ['js/profile.js'], session: seekerSession, fetch: profileApi(), ...options
});

function fillProfile(page, values) {
  const ids = { firstName: '#first-name', lastName: '#last-name', company: '#company', phone: '#phone', location: '#location', headline: '#headline', summary: '#summary', skills: '#skills' };
  for (const [name, value] of Object.entries(values)) page.setValue(ids[name], value);
}

describe('profile page (profile.js)', () => {
  test('AT-4.2: Given no session, when opening My Profile, then a login prompt is shown and no private request is sent', async t => {
    const page = profilePage(t, { session: {} });
    await flush();
    assert.equal(page.text('#error-message'), 'Please log in to view your profile.');
    assert.equal(page.$('#login-prompt').hidden, false);
    assert.equal(page.calls.length, 0);
  });

  test('AT-4.2: Given an expired session, when opening My Profile, then the session is cleared and the user is asked to log in', async t => {
    const page = profilePage(t, { fetch: () => jsonResponse({}, 401) });
    await flush();
    assert.equal(page.text('#error-message'), 'Your session has expired. Please log in again.');
    assert.equal(page.window.sessionStorage.getItem('careerconnect_token'), null);
    assert.equal(page.$('#login-prompt').hidden, false);
  });

  test('a new job seeker is invited to complete their profile', async t => {
    const page = profilePage(t);
    await flush(8);
    assert.equal(page.text('#profile-page-title'), 'My Profile');
    assert.equal(page.text('#error-message'), 'Complete your profile to start applying to jobs.');
    assert.equal(page.$('#company-field').hidden, true);
    assert.equal(page.$('#skills-field').hidden, false);
  });

  test('AT-5.1: Given a new job seeker, when they submit a complete profile, then it is created with POST and shown', async t => {
    const page = profilePage(t, {
      fetch: profileApi({ overrides: { [`POST ${API}/profile`]: (_url, init) => jsonResponse({ profile: JSON.parse(init.body) }, 201) } })
    });
    await flush(8);
    fillProfile(page, { ...savedProfile, skills: 'JavaScript, , SQL ' });
    page.submit('#profile-form');
    await flush();
    const post = page.calls.find(call => call.method === 'POST');
    assert.deepEqual(JSON.parse(post.body).skills, ['JavaScript', 'SQL']);
    assert.equal(page.text('#error-message'), 'Profile saved successfully.');
    assert.equal(page.text('#summary-name'), 'Sam Lee');
    assert.equal(page.text('#profile-initials'), 'SL');
  });

  test('AT-5.2: Given a missing required field, when saving, then the user is told and nothing is sent', async t => {
    const page = profilePage(t);
    await flush(8);
    fillProfile(page, { ...savedProfile, skills: 'SQL', phone: '' });
    page.submit('#profile-form');
    await flush();
    assert.equal(page.text('#error-message'), 'Please complete all required fields.');
    assert.equal(page.calls.filter(call => call.method !== 'GET').length, 0);
  });

  test('a job seeker must list at least one skill', async t => {
    const page = profilePage(t);
    await flush(8);
    fillProfile(page, { ...savedProfile, skills: ' , ' });
    page.submit('#profile-form');
    assert.equal(page.text('#error-message'), 'Please add at least one skill.');
  });

  test('an existing profile is loaded into the form and updated with PUT', async t => {
    const page = profilePage(t, {
      fetch: profileApi({
        profile: savedProfile,
        overrides: { [`PUT ${API}/profile/me`]: (_url, init) => jsonResponse({ profile: JSON.parse(init.body) }) }
      })
    });
    await flush(8);
    assert.equal(page.$('#first-name').value, 'Sam');
    assert.equal(page.$('#skills').value, 'JavaScript, SQL');
    page.setValue('#headline', 'Backend Developer');
    page.submit('#profile-form');
    await flush();
    assert.ok(page.calls.some(call => call.method === 'PUT'));
    assert.equal(page.text('#summary-headline'), 'Backend Developer');
  });

  test('server validation errors are shown when saving fails', async t => {
    const page = profilePage(t, {
      fetch: profileApi({ overrides: { [`POST ${API}/profile`]: () => jsonResponse({ message: 'Phone number is invalid.' }, 400) } })
    });
    await flush(8);
    fillProfile(page, { ...savedProfile, skills: 'SQL' });
    page.submit('#profile-form');
    await flush();
    assert.equal(page.text('#error-message'), 'Phone number is invalid.');
    assert.equal(page.$('#profile-button').disabled, false);
  });

  test('AT-7.2: Given a job seeker typing a summary, when the text changes, then the live character counter updates', async t => {
    const page = profilePage(t);
    await flush(8);
    page.setValue('#summary', 'x'.repeat(1234));
    assert.equal(page.text('#summary-count'), '1234');
  });

  test('AT-7.3: Given a summary or headline containing a script, when displayed, then it is shown as text and never executed', async t => {
    const script = '<script>alert(1)</script>';
    const page = profilePage(t, { fetch: profileApi({ profile: { ...savedProfile, headline: script, summary: script } }) });
    await flush(8);
    assert.equal(page.text('#summary-headline'), script);
    assert.equal(page.$('#summary').value, script);
    assert.equal(page.$$('#summary-headline script, .profile-summary script').length, 0);
  });

  test('a recruiter sees the company field and no resume or interview sections', async t => {
    const page = profilePage(t, { fetch: profileApi({ role: 'recruiter' }) });
    await flush(8);
    assert.equal(page.text('#profile-page-title'), 'Recruiter Profile');
    assert.equal(page.$('#company-field').hidden, false);
    assert.equal(page.$('#resumes-section').hidden, true);
    assert.equal(page.$('#interviews').hidden, true);
    assert.equal(page.window.sessionStorage.getItem('careerconnect_role'), 'recruiter');
    fillProfile(page, { ...savedProfile, company: '' });
    page.submit('#profile-form');
    assert.equal(page.text('#error-message'), 'Please enter your company or organization.');
  });

  test('lists uploaded resumes and downloads one on request', async t => {
    const resumes = [{ id: 4, original_name: 'cv.pdf', file_size: 2 * 1024 * 1024, uploaded_at: '2026-11-01T00:00:00Z' }];
    const page = profilePage(t, {
      fetch: profileApi({ resumes, overrides: { [`GET ${API}/resumes/4/download`]: () => jsonResponse({}) } })
    });
    await flush(8);
    assert.equal(page.text('#profile-resume-list h4'), 'cv.pdf');
    assert.match(page.text('#profile-resume-list p'), /^2\.00 MB · Uploaded/);
    page.click('#profile-resume-list button');
    await flush();
    assert.equal(page.objectUrls.length, 1);
    assert.equal(page.text('#profile-resume-list button'), 'Download');
  });

  test('AT-19.3: Given interview invitations, when the profile loads, then upcoming and past ones are grouped with safe meeting links', async t => {
    const invitations = [
      { jobTitle: 'Developer', company: 'Acme', scheduledAt: '2099-12-10T15:00:00Z', location: 'Office', meetingLink: 'https://meet.example.com/abc', message: 'See you!' },
      { jobTitle: 'Analyst', company: 'Beta', scheduledAt: '2099-12-11T15:00:00Z', meetingLink: 'javascript:alert(1)' },
      { jobTitle: 'Tester', company: 'Gamma', scheduledAt: '2020-01-05T15:00:00Z' }
    ];
    const page = profilePage(t, { fetch: profileApi({ invitations }) });
    await flush(8);
    const upcoming = page.$$('#upcoming-interview-list li');
    assert.equal(upcoming.length, 2);
    assert.equal(page.text('#upcoming-interview-count'), '2');
    assert.equal(page.text('#past-interview-count'), '1');
    assert.equal(page.text('#past-interview-list h5'), 'Tester at Gamma');
    assert.equal(upcoming[0].querySelector('h5').textContent, 'Developer at Acme');
    assert.equal(upcoming[0].querySelector('a').href, 'https://meet.example.com/abc');
    assert.equal(upcoming[0].querySelector('a').rel, 'noopener noreferrer');
    assert.equal(upcoming[1].querySelector('a'), null, 'unsafe links are not clickable');
    assert.match(upcoming[1].textContent, /javascript:alert\(1\)/);
  });

  test('shows empty states for resumes and interviews', async t => {
    const page = profilePage(t);
    await flush(8);
    assert.equal(page.text('#profile-resumes-status'), 'You have not uploaded a resume yet.');
    assert.equal(page.text('#interview-status'), 'You have no interview invitations yet.');
  });

  test('logout revokes the token, clears the session, and leaves the page', async t => {
    const page = profilePage(t, { fetch: profileApi({ overrides: { [`POST ${API}/auth/logout`]: () => jsonResponse({}, 204) } }) });
    await flush(8);
    page.click('#logout-button');
    await flush();
    assert.ok(page.calls.some(call => call.url === `${API}/auth/logout`));
    assert.equal(page.window.sessionStorage.getItem('careerconnect_token'), null);
    assert.equal(page.navigations.length, 1);
  });

  test('a network failure while loading the account is reported', async t => {
    const page = profilePage(t, { fetch: () => { throw new TypeError('offline'); } });
    await flush();
    assert.equal(page.text('#error-message'), 'Unable to connect to the server. Please try again.');
  });
});
