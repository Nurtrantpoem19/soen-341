const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const profileHtml = fs.readFileSync(path.join(__dirname, '../../frontend/profile.html'), 'utf8');
const profileScript = fs.readFileSync(path.join(__dirname, '../../frontend/js/profile.js'), 'utf8');

const invitations = [
  {
    jobTitle: 'Later interview',
    company: 'CareerConnect',
    scheduledAt: '2040-06-15T16:30:00.000Z',
    location: 'Montreal office',
    meetingLink: 'https://meet.example/later',
    message: 'Please bring a portfolio.'
  },
  {
    jobTitle: 'Recent past interview',
    company: 'Northstar',
    scheduledAt: '2023-08-15T16:30:00.000Z'
  },
  {
    jobTitle: 'Sooner interview',
    company: 'CareerConnect',
    scheduledAt: '2040-02-15T16:30:00.000Z',
    meetingLink: 'https://meet.example/sooner'
  },
  {
    jobTitle: 'Older past interview',
    company: 'Northstar',
    scheduledAt: '2020-04-15T16:30:00.000Z'
  }
];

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

function setupProfilePage(t) {
  const dom = new JSDOM(profileHtml, {
    url: 'http://localhost:3000/frontend/profile.html',
    runScripts: 'outside-only'
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  window.sessionStorage.setItem('careerconnect_token', 'candidate-token');
  window.fetch = async url => {
    if (url.endsWith('/auth/me')) {
      return jsonResponse({ user: { role: 'job_seeker', email: 'candidate@example.com' } });
    }
    if (url.endsWith('/profile/me')) {
      return jsonResponse({ message: 'No profile saved.' }, 404);
    }
    if (url.endsWith('/resumes')) {
      return jsonResponse({ resumes: [] });
    }
    if (url.endsWith('/applications/me/interviews')) {
      return jsonResponse({ invitations });
    }
    throw new Error(`Unexpected profile request: ${url}`);
  };
  window.eval(profileScript);
  return window;
}

test('candidate profile sorts interviews, formats ET details, and keeps meeting links and messages', async t => {
  const window = setupProfilePage(t);
  await flushTasks();
  const { document } = window;

  assert.deepEqual(
    [...document.querySelectorAll('#upcoming-interview-list h5')].map(heading => heading.textContent),
    ['Sooner interview at CareerConnect', 'Later interview at CareerConnect']
  );
  assert.deepEqual(
    [...document.querySelectorAll('#past-interview-list h5')].map(heading => heading.textContent),
    ['Recent past interview at Northstar', 'Older past interview at Northstar']
  );
  assert.equal(document.getElementById('upcoming-interview-count').textContent, '2');
  assert.equal(document.getElementById('past-interview-count').textContent, '2');

  const soonerCard = document.querySelector('#upcoming-interview-list .interview-card');
  assert.match(soonerCard.querySelector('time').textContent, /ET$/);
  assert.equal(soonerCard.querySelector('time').dateTime, invitations[2].scheduledAt);
  assert.equal(soonerCard.querySelector('.interview-status-badge').textContent, 'Upcoming');
  assert.equal(soonerCard.querySelectorAll('.interview-hide-button').length, 0);

  const laterCard = [...document.querySelectorAll('#upcoming-interview-list .interview-card')]
    .find(card => card.textContent.includes('Later interview'));
  assert.equal(laterCard.querySelector('a.interview-meeting-link').href, 'https://meet.example/later');
  assert.match(laterCard.querySelector('.interview-message').textContent, /Please bring a portfolio\./);
  assert.ok(laterCard.querySelector('.interview-detail svg'));
});

test('candidate can hide and restore only past interviews, and hidden state resets on page load', async t => {
  const window = setupProfilePage(t);
  await flushTasks();
  const { document } = window;

  document.querySelector('#past-interview-list .interview-hide-button').click();
  assert.equal(document.getElementById('past-interview-count').textContent, '1');
  assert.equal(document.querySelectorAll('#upcoming-interview-list .interview-hide-button').length, 0);
  assert.equal(document.getElementById('toggle-hidden-interviews').hidden, false);

  document.getElementById('toggle-hidden-interviews').click();
  assert.equal(document.getElementById('past-interview-count').textContent, '2');
  document.querySelector('#past-interview-list .interview-hide-button').click();
  assert.equal(document.getElementById('past-interview-count').textContent, '2');

  document.getElementById('hide-all-past-interviews').click();
  assert.equal(document.getElementById('past-interview-count').textContent, '0');
  assert.equal(document.getElementById('upcoming-interview-count').textContent, '2');
  assert.match(document.getElementById('past-interviews-empty').textContent, /hidden/);

  document.getElementById('toggle-hidden-interviews').click();
  assert.equal(document.getElementById('past-interview-count').textContent, '2');

  const refreshedWindow = setupProfilePage(t);
  await flushTasks();
  assert.equal(refreshedWindow.document.getElementById('past-interview-count').textContent, '2');
});
