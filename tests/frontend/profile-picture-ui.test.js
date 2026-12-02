const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const profileHtml = fs.readFileSync(path.join(__dirname, '../../frontend/profile.html'), 'utf8');
const profileScript = fs.readFileSync(path.join(__dirname, '../../frontend/js/profile.js'), 'utf8');
const MAX_FILE_SIZE = 2 * 1024 * 1024;

function response(status, data = {}, blob = null) {
  return {
    status,
    ok: status >= 200 && status < 300,
    async json() { return data; },
    async blob() { return blob; }
  };
}

async function flushTasks() {
  for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve));
}

function setupProfilePage(t, { role = 'job_seeker', savedPicture = false, putStatus = 200 } = {}) {
  const dom = new JSDOM(profileHtml, {
    url: 'http://localhost:3000/frontend/profile.html',
    runScripts: 'outside-only'
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  const state = {
    savedPicture,
    putStatus,
    requests: [],
    objectUrls: [],
    revokedUrls: []
  };
  window.sessionStorage.setItem('careerconnect_token', 'picture-token');
  window.URL.createObjectURL = () => {
    const url = `blob:profile-picture-${state.objectUrls.length + 1}`;
    state.objectUrls.push(url);
    return url;
  };
  window.URL.revokeObjectURL = url => state.revokedUrls.push(url);
  window.fetch = async (url, options = {}) => {
    state.requests.push({ url, options });
    if (url.endsWith('/auth/me')) {
      return response(200, { user: { role, email: `${role}@example.test` } });
    }
    if (url.endsWith('/profile/me/picture')) {
      if (options.method === 'PUT') {
        if (state.putStatus >= 200 && state.putStatus < 300) state.savedPicture = true;
        return response(state.putStatus, {
          message: state.putStatus < 300 ? 'Profile picture saved.' : 'The picture could not be saved.'
        });
      }
      if (options.method === 'DELETE') {
        state.savedPicture = false;
        return response(200, { message: 'Profile picture removed.' });
      }
      return state.savedPicture
        ? response(200, {}, new window.Blob(['saved webp'], { type: 'image/webp' }))
        : response(404, { message: 'Profile picture not found.' });
    }
    if (url.endsWith('/profile/me')) {
      return response(404, { message: 'No profile saved.' });
    }
    if (url.endsWith('/resumes')) return response(200, { resumes: [] });
    if (url.endsWith('/applications/me/interviews')) return response(200, { invitations: [] });
    throw new Error(`Unexpected profile request: ${url}`);
  };
  window.eval(profileScript);
  return { window, state };
}

function selectFile(window, file) {
  const input = window.document.getElementById('profile-picture-file');
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
}

test('job seekers and recruiters preview, save, and reload profile pictures with initials fallback', async t => {
  const candidate = setupProfilePage(t);
  await flushTasks();
  const { document } = candidate.window;

  assert.equal(document.getElementById('profile-initials').hidden, false);
  assert.equal(document.getElementById('profile-picture-image').hidden, true);
  assert.equal(document.getElementById('profile-picture-trigger').getAttribute('aria-label'), 'Choose a profile picture');

  const file = new candidate.window.File(['candidate image'], 'candidate.png', { type: 'image/png' });
  selectFile(candidate.window, file);
  assert.equal(document.getElementById('profile-picture-image').hidden, false);
  assert.equal(document.getElementById('profile-picture-save').hidden, false);
  assert.match(document.getElementById('profile-picture-status').textContent, /Preview selected/);
  const previewUrl = document.getElementById('profile-picture-image').src;

  document.getElementById('profile-picture-save').click();
  await flushTasks();
  const upload = candidate.state.requests.find(request => request.options.method === 'PUT');
  assert.ok(upload);
  assert.equal(upload.options.headers.Authorization, 'Bearer picture-token');
  assert.equal(upload.options.body.get('picture').name, 'candidate.png');
  assert.equal(candidate.state.savedPicture, true);
  assert.equal(document.getElementById('profile-picture-image').src, previewUrl);
  assert.equal(document.getElementById('profile-picture-remove').hidden, false);
  assert.match(document.getElementById('profile-picture-status').textContent, /saved/i);

  const recruiter = setupProfilePage(t, { role: 'recruiter', savedPicture: true });
  recruiter.window.sessionStorage.setItem('careerconnect_token', 'fresh-recruiter-token');
  await flushTasks();
  assert.equal(recruiter.window.document.getElementById('profile-page-title').textContent, 'Recruiter Profile');
  assert.equal(recruiter.window.document.getElementById('profile-picture-image').hidden, false);
  assert.equal(recruiter.window.document.getElementById('profile-picture-trigger').getAttribute('aria-label'), 'Change profile picture');
  const pictureRequest = recruiter.state.requests.find(request => request.url.endsWith('/profile/me/picture'));
  assert.equal(pictureRequest.options.headers.Authorization, 'Bearer fresh-recruiter-token');
});

test('cancel and failed replacement keep the saved picture; removal restores initials', async t => {
  const setup = setupProfilePage(t, { savedPicture: true, putStatus: 500 });
  await flushTasks();
  const { window } = setup;
  const { document } = window;
  const savedUrl = document.getElementById('profile-picture-image').src;

  selectFile(window, new window.File(['replacement'], 'replacement.webp', { type: 'image/webp' }));
  const cancelledPreview = document.getElementById('profile-picture-image').src;
  assert.notEqual(cancelledPreview, savedUrl);
  document.getElementById('profile-picture-cancel').click();
  assert.equal(document.getElementById('profile-picture-image').src, savedUrl);
  assert.ok(setup.state.revokedUrls.includes(cancelledPreview));

  selectFile(window, new window.File(['replacement'], 'replacement.webp', { type: 'image/webp' }));
  document.getElementById('profile-picture-save').click();
  await flushTasks();
  assert.equal(document.getElementById('profile-picture-image').src, savedUrl);
  assert.equal(document.getElementById('profile-picture-remove').hidden, false);
  assert.match(document.getElementById('profile-picture-status').textContent, /could not be saved/i);
  assert.equal(setup.state.savedPicture, true);

  document.getElementById('profile-picture-remove').click();
  await flushTasks();
  assert.equal(setup.state.savedPicture, false);
  assert.equal(document.getElementById('profile-picture-image').hidden, true);
  assert.equal(document.getElementById('profile-initials').hidden, false);
  assert.equal(document.getElementById('profile-picture-controls').hidden, true);
  assert.match(document.getElementById('profile-picture-status').textContent, /removed/i);
});

test('frontend rejects unsupported and oversized files without sending uploads', async t => {
  const setup = setupProfilePage(t);
  await flushTasks();
  const { window } = setup;
  const { document } = window;

  selectFile(window, new window.File(['not an image'], 'script.svg', { type: 'image/svg+xml' }));
  assert.match(document.getElementById('profile-picture-status').textContent, /JPEG, PNG, or WebP/);
  assert.equal(setup.state.requests.some(request => request.options.method === 'PUT'), false);

  selectFile(window, new window.File([new Uint8Array(MAX_FILE_SIZE + 1)], 'too-large.png', { type: 'image/png' }));
  assert.match(document.getElementById('profile-picture-status').textContent, /2 MiB/);
  assert.equal(setup.state.requests.some(request => request.options.method === 'PUT'), false);
});
