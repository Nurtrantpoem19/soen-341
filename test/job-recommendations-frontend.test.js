// AI Job Matching Suggestions panel on the job search page, tested on the real page HTML with jsdom.
// Written before the implementation (test-driven development).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { initializeJobRecommendations } = require('../frontend/js/job-recommendations');

const html = fs.readFileSync(path.join(__dirname, '../frontend/jobs.html'), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
const resumes = [{ id: 4, original_name: 'Alex_Resume.pdf' }, { id: 7, original_name: 'Alex_Resume_v2.pdf' }];
const recommendation = (jobId, score, title = 'Junior Backend Developer') => ({
  jobId, title, company: 'Aurora Fintech', location: 'Toronto, ON', employmentType: 'Full-time',
  score, reason: 'Your Node.js internship matches the API work.', matchedSkills: ['Node.js', 'Express']
});
const saved = { id: 1, resumeId: 7, model: 'gemini-test', createdAt: '2026-11-30T15:00:00Z', recommendations: [recommendation(11, 88), recommendation(12, 61, 'Data Analyst')] };

function setup(t, request) {
  const dom = new JSDOM(html, { url: 'http://localhost:5500/frontend/jobs.html' });
  t.after(() => dom.window.close());
  const { document, window } = dom.window;
  return { document, window, ui: initializeJobRecommendations({ document, request }) };
}

test('AT-22.6: Given a logged-out visitor, when the job search page loads, then the panel asks them to log in', async t => {
  const { document, ui } = setup(t, async () => { throw Object.assign(new Error('Please log in to get job recommendations.'), { status: 401 }); });
  await ui.ready;
  assert.equal(document.querySelector('#recommendation-form').hidden, true);
  assert.equal(document.querySelector('#recommendation-login').hidden, false);
  assert.equal(document.querySelectorAll('#recommendation-list li').length, 0);
});

test('AT-22.3 (page): Given saved recommendations, when the page loads, then resumes and ranked cards appear safely', async t => {
  const paths = [];
  const unsafe = { ...saved, recommendations: [{ ...recommendation(11, 88), title: '<img src=x onerror=alert(1)>', reason: '<script>bad()</script>' }] };
  const { document, ui } = setup(t, async p => { paths.push(p); return p === '/resumes' ? { resumes } : unsafe; });
  await ui.ready;
  assert.deepEqual(paths.sort(), ['/job-recommendations', '/resumes']);
  const select = document.querySelector('#recommendation-resume');
  assert.deepEqual([...select.options].map(option => option.textContent), ['Alex_Resume.pdf', 'Alex_Resume_v2.pdf']);
  assert.equal(select.value, '7', 'the resume used for the saved recommendations is selected');
  const cards = document.querySelectorAll('#recommendation-list li');
  assert.equal(cards.length, 1);
  assert.equal(cards[0].querySelector('h3 a').textContent, '<img src=x onerror=alert(1)>');
  assert.equal(cards[0].querySelector('h3 a').getAttribute('href'), 'job.html?id=11');
  assert.match(cards[0].textContent, /88/);
  assert.equal(document.querySelectorAll('#recommendation-list img, #recommendation-list script').length, 0);
  assert.equal(document.querySelector('#recommendation-form').hidden, false);
});

test('AT-22.1 (page): Given a resume, when Get recommendations is clicked, then it posts the resume and shows ranked jobs', async t => {
  const posts = [];
  let finish;
  const { document, ui } = setup(t, async (p, options = {}) => {
    if (p === '/resumes') return { resumes };
    if (options.method === 'POST') { posts.push(JSON.parse(options.body)); return new Promise(resolve => { finish = resolve; }); }
    throw Object.assign(new Error('No recommendations yet.'), { status: 404 });
  });
  await ui.ready;
  assert.equal(document.querySelector('#recommendation-status').textContent, '', 'no saved result is not an error');
  document.querySelector('#recommendation-resume').value = '4';
  document.querySelector('#recommendation-button').click();
  await tick();
  assert.deepEqual(posts, [{ resumeId: 4 }]);
  assert.equal(document.querySelector('#recommendation-button').disabled, true, 'no double submit while waiting');
  finish(saved);
  await tick();
  const titles = [...document.querySelectorAll('#recommendation-list h3')].map(h3 => h3.textContent);
  assert.deepEqual(titles, ['Junior Backend Developer', 'Data Analyst']);
  assert.match(document.querySelector('#recommendation-list li').textContent, /Node\.js internship/);
  assert.match(document.querySelector('#recommendation-list li').textContent, /Express/);
  assert.equal(document.querySelector('#recommendation-button').disabled, false);
});

test('AT-22.5 (page): Given an AI failure or no good fit, then the panel explains it and can be retried', async t => {
  let answer = () => { throw Object.assign(new Error('The AI recommender is busy right now. Please try again in a minute.'), { status: 503 }); };
  const { document, ui } = setup(t, async (p, options = {}) => {
    if (p === '/resumes') return { resumes };
    if (options.method === 'POST') return answer();
    throw Object.assign(new Error('No recommendations yet.'), { status: 404 });
  });
  await ui.ready;
  document.querySelector('#recommendation-button').click(); await tick();
  assert.match(document.querySelector('#recommendation-status').textContent, /busy/);
  assert.equal(document.querySelector('#recommendation-button').disabled, false);
  answer = () => ({ ...saved, recommendations: [] });
  document.querySelector('#recommendation-button').click(); await tick();
  assert.match(document.querySelector('#recommendation-status').textContent, /No strong matches/);
  assert.equal(document.querySelectorAll('#recommendation-list li').length, 0);
});

test('AT-22.6 (page): Given a logged-in user without a resume, then the panel links to the resume page', async t => {
  const { document, ui } = setup(t, async p => {
    if (p === '/resumes') return { resumes: [] };
    throw Object.assign(new Error('No recommendations yet.'), { status: 404 });
  });
  await ui.ready;
  assert.equal(document.querySelector('#recommendation-button').disabled, true);
  assert.match(document.querySelector('#recommendation-status').textContent, /Upload a resume/);
  assert.equal(document.querySelector('#recommendation-status a').getAttribute('href'), 'resume.html');
});
