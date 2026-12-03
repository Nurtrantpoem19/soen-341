// Unit tests for the resume page: upload/list/download/replace/delete (resume.js),
// AI resume feedback (resume-feedback.js) and AI job compatibility (resume-matching.js).
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, flush, jsonResponse, fakeFile } = require('./helpers/page');

const API = 'http://localhost:3000/api';
const PDF = 'application/pdf';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const session = { careerconnect_token: 'token' };
const savedResume = { id: 5, original_name: 'cv.pdf', file_size: 2048, uploaded_at: '2026-11-01T00:00:00Z' };

function resumeApi({ resumes = [savedResume], jobs = [], overrides = {} } = {}) {
  return (url, init) => {
    const key = `${init.method} ${url}`;
    if (overrides[key]) return overrides[key](url, init);
    if (key === `GET ${API}/resumes`) return jsonResponse({ resumes });
    if (key === `GET ${API}/jobs`) return jsonResponse({ jobs });
    if (key === `GET ${API}/resumes/5/feedback`) return jsonResponse({ message: 'No feedback yet.' }, 404);
    return jsonResponse({}, 404);
  };
}

const resumePage = (t, options = {}) => loadPage(t, {
  page: 'resume.html',
  scripts: ['js/resume.js', 'js/resume-feedback.js', 'js/resume-matching.js'],
  session,
  fetch: resumeApi(),
  ...options
});

describe('validateFile and formatFileSize (resume.js)', () => {
  test('accepts PDF and DOCX files up to 5 MB', t => {
    const { window } = resumePage(t, { session: {} });
    assert.equal(window.validateFile(fakeFile(window, 'cv.PDF', { type: PDF })), '');
    assert.equal(window.validateFile(fakeFile(window, 'cv.docx', { type: DOCX, size: 5 * 1024 * 1024 })), '');
    assert.equal(window.validateFile(fakeFile(window, 'cv.pdf', { type: '' })), '', 'a missing MIME type falls back to the extension');
  });

  test('rejects unsupported, mislabeled, empty and oversized files', t => {
    const { window } = resumePage(t, { session: {} });
    assert.match(window.validateFile(fakeFile(window, 'photo.png', { type: 'image/png' })), /PDF or DOCX/);
    assert.match(window.validateFile(fakeFile(window, 'cv.pdf', { type: 'text/plain' })), /not identified as a PDF/);
    assert.match(window.validateFile(fakeFile(window, 'cv.docx', { type: PDF })), /not identified as a DOCX/);
    assert.match(window.validateFile(fakeFile(window, 'cv.pdf', { type: PDF, size: 0 })), /empty/);
    assert.match(window.validateFile(fakeFile(window, 'cv.pdf', { type: PDF, size: 5 * 1024 * 1024 + 1 })), /larger than 5 MB/);
  });

  test('formats sizes in KB below 1 MB and MB above', t => {
    const { window } = resumePage(t, { session: {} });
    assert.equal(window.formatFileSize(2048), '2 KB');
    assert.equal(window.formatFileSize(3 * 1024 * 1024), '3.00 MB');
  });
});

describe('resume management (resume.js)', () => {
  test('a guest is asked to log in and no resume request is sent', async t => {
    const page = resumePage(t, { session: {} });
    await flush();
    assert.equal(page.text('#resume-list-status'), 'Please log in to view your saved resumes.');
    assert.equal(page.calls.length, 0);
  });

  test('lists saved resumes with name, size and upload date', async t => {
    const page = resumePage(t);
    await flush();
    assert.equal(page.text('.resume-list-name'), 'cv.pdf');
    assert.match(page.text('.resume-list-metadata'), /^2 KB · Uploaded /);
  });

  test('shows an empty state when no resume was uploaded', async t => {
    const page = resumePage(t, { fetch: resumeApi({ resumes: [] }) });
    await flush();
    assert.equal(page.text('#resume-list-status'), 'You have not uploaded a resume yet.');
  });

  test('AT-8.1: Given a valid PDF, when uploading, then it is sent as multipart data and the list is refreshed', async t => {
    const page = resumePage(t, { fetch: resumeApi({ overrides: { [`POST ${API}/resumes`]: () => jsonResponse({ resume: savedResume }, 201) } }) });
    await flush();
    page.chooseFile('#resume-file', fakeFile(page.window, 'new-cv.pdf', { type: PDF, size: 4096 }));
    assert.equal(page.text('#file-name'), 'new-cv.pdf');
    assert.equal(page.text('#file-size'), '4 KB');
    assert.equal(page.$('#upload-button').disabled, false);
    page.submit('#resume-form');
    await flush();
    const upload = page.calls.find(call => call.method === 'POST');
    assert.ok(upload.body instanceof page.window.FormData);
    assert.equal(upload.body.get('resume').name, 'new-cv.pdf');
    assert.equal(page.text('#upload-status'), 'Your resume was uploaded successfully.');
    assert.equal(page.calls.filter(call => call.url === `${API}/resumes` && call.method === 'GET').length, 2);
  });

  test('AT-8.2: Given an image file, when it is selected, then it is refused with the reason and cannot be uploaded', async t => {
    const page = resumePage(t);
    await flush();
    page.chooseFile('#resume-file', fakeFile(page.window, 'photo.png', { type: 'image/png' }));
    assert.match(page.text('#upload-status'), /Choose a PDF or DOCX file/);
    assert.equal(page.$('#file-details').hidden, true);
    assert.equal(page.$('#upload-button').disabled, true);
  });

  test('AT-8.2: Given a PDF over 5 MB, when submitted, then the size problem is shown and nothing is uploaded', async t => {
    const page = resumePage(t);
    await flush();
    const big = fakeFile(page.window, 'big.pdf', { type: PDF, size: 6 * 1024 * 1024 });
    Object.defineProperty(page.$('#resume-file'), 'files', { configurable: true, value: [big] });
    page.submit('#resume-form');
    await flush();
    assert.match(page.text('#upload-status'), /larger than 5 MB/);
    assert.equal(page.calls.filter(call => call.method === 'POST').length, 0);
  });

  test('server upload errors are shown', async t => {
    const page = resumePage(t, { fetch: resumeApi({ overrides: { [`POST ${API}/resumes`]: () => jsonResponse({ message: 'File content is not a valid PDF.' }, 400) } }) });
    await flush();
    page.chooseFile('#resume-file', fakeFile(page.window, 'cv.pdf', { type: PDF }));
    page.submit('#resume-form');
    await flush();
    assert.equal(page.text('#upload-status'), 'File content is not a valid PDF.');
  });

  test('removing the selected file resets the form', async t => {
    const page = resumePage(t);
    await flush();
    page.chooseFile('#resume-file', fakeFile(page.window, 'cv.pdf', { type: PDF }));
    page.click('#remove-file');
    assert.equal(page.$('#file-details').hidden, true);
    assert.equal(page.text('#upload-status'), 'The selected file was removed.');
  });

  test('AT-10.1: Given the delete dialog, when the user cancels, then the resume is kept', async t => {
    const page = resumePage(t, { confirm: false });
    await flush();
    page.click('.resume-delete-button');
    await flush();
    assert.match(page.confirmations[0], /Delete "cv.pdf"\? This cannot be undone./);
    assert.equal(page.calls.filter(call => call.method === 'DELETE').length, 0);
  });

  test('AT-10.1: Given the delete dialog, when the user confirms, then the resume is deleted and the list refreshed', async t => {
    let resumes = [savedResume];
    const page = resumePage(t, {
      fetch: (url, init) => {
        if (init.method === 'DELETE') { resumes = []; return jsonResponse({ message: 'Deleted' }); }
        return resumeApi({ resumes })(url, init);
      }
    });
    await flush();
    page.click('.resume-delete-button');
    await flush(8);
    assert.equal(page.calls.find(call => call.method === 'DELETE').url, `${API}/resumes/5`);
    assert.equal(page.text('#resume-list-status'), 'Your resume was deleted.');
    assert.equal(page.$$('.resume-list-item').length, 0);
  });

  test('AT-10.2: Given a confirmed replacement, when a valid file is chosen, then it is uploaded with PUT', async t => {
    const page = resumePage(t, { fetch: resumeApi({ overrides: { [`PUT ${API}/resumes/5`]: () => jsonResponse({ resume: savedResume }) } }) });
    await flush();
    page.click('.resume-replace-button');
    page.chooseFile('#replacement-file', fakeFile(page.window, 'updated.docx', { type: DOCX }));
    await flush(8);
    assert.match(page.confirmations[0], /Replace "cv.pdf" with "updated.docx"\?/);
    const put = page.calls.find(call => call.method === 'PUT');
    assert.equal(put.body.get('resume').name, 'updated.docx');
    assert.equal(page.text('#resume-list-status'), 'Your resume was replaced successfully.');
  });

  test('an invalid replacement file is refused before any request', async t => {
    const page = resumePage(t);
    await flush();
    page.click('.resume-replace-button');
    page.chooseFile('#replacement-file', fakeFile(page.window, 'notes.txt', { type: 'text/plain' }));
    await flush();
    assert.match(page.text('#resume-list-status'), /PDF or DOCX/);
    assert.equal(page.calls.filter(call => call.method === 'PUT').length, 0);
  });

  test('downloading a resume saves the returned file', async t => {
    const page = resumePage(t, { fetch: resumeApi({ overrides: { [`GET ${API}/resumes/5/download`]: () => jsonResponse({}) } }) });
    await flush();
    page.click('.resume-download-button');
    await flush();
    assert.equal(page.objectUrls.length, 1);
    assert.equal(page.text('.resume-download-button'), 'Download');
  });

  test('AT-9.3: Given the stored file is missing, when downloading, then an unavailable message is shown and nothing is saved', async t => {
    const page = resumePage(t, {
      fetch: resumeApi({ overrides: { [`GET ${API}/resumes/5/download`]: () => jsonResponse({ message: 'This resume file is no longer available. Please upload it again.' }, 404) } })
    });
    await flush();
    page.click('.resume-download-button');
    await flush();
    assert.equal(page.text('#resume-list-status'), 'This resume file is no longer available. Please upload it again.');
    assert.equal(page.objectUrls.length, 0);
  });

  test('an expired session while loading resumes clears the token', async t => {
    const page = resumePage(t, { fetch: () => jsonResponse({}, 401) });
    await flush();
    assert.equal(page.text('#resume-list-status'), 'Your session has expired. Please log in again.');
    assert.equal(page.window.sessionStorage.getItem('careerconnect_token'), null);
  });
});

const feedbackEntry = {
  createdAt: '2026-11-20T15:00:00Z',
  jobTitle: 'Backend Developer',
  feedback: {
    overallScore: 72,
    summary: 'Solid resume.',
    strengths: ['Clear projects'],
    gaps: [],
    formatting: ['Use bullet points'],
    jobMatch: { score: 55, matchedSkills: ['Node.js'], missingSkills: ['SQL'] }
  }
};

describe('AI resume feedback panel (resume-feedback.js)', () => {
  test('a guest is told to log in to get AI feedback', async t => {
    const page = resumePage(t, { session: {} });
    await flush();
    assert.equal(page.text('#feedback-status'), 'Please log in to get AI feedback on your resume.');
  });

  test('offers saved resumes and open jobs as targets', async t => {
    const page = resumePage(t, { fetch: resumeApi({ jobs: [{ id: 7, title: 'Backend Developer', company: 'Acme' }] }) });
    await flush(8);
    assert.deepEqual(page.$$('#feedback-resume option').map(o => o.textContent), ['cv.pdf']);
    assert.equal(page.$('#feedback-button').disabled, false);
    assert.ok(page.$$('#feedback-job option').some(o => o.textContent === 'Backend Developer — Acme'));
  });

  test('AT-20.1: Given a saved resume, when requesting AI feedback, then score, summary, strengths, gaps and tips are shown', async t => {
    const page = resumePage(t, {
      fetch: resumeApi({ jobs: [{ id: 7, title: 'Backend Developer', company: 'Acme' }], overrides: { [`POST ${API}/resumes/5/feedback`]: () => jsonResponse(feedbackEntry, 201) } })
    });
    await flush(8);
    page.change('#feedback-job', '7');
    await flush();
    page.submit('#feedback-form');
    assert.equal(page.text('#feedback-status'), 'This usually takes 20 to 60 seconds.');
    await flush();
    assert.deepEqual(JSON.parse(page.calls.find(call => call.method === 'POST').body), { jobId: 7 });
    assert.equal(page.text('#overall-score'), '72');
    assert.equal(page.$('#overall-score-badge').dataset.level, 'medium');
    assert.equal(page.$('#match-score-badge').dataset.level, 'low');
    assert.equal(page.text('#feedback-summary'), 'Solid resume.');
    assert.match(page.text('#feedback-meta'), /^Reviewed for Backend Developer · /);
    const headings = page.$$('#feedback-sections h3').map(h => h.textContent);
    assert.deepEqual(headings, ['Strengths', 'Gaps to address', 'Formatting tips', 'Matches the job', 'Missing for the job']);
    assert.equal(page.$('#feedback-sections [data-kind="gaps"] .empty').textContent, 'Nothing to note.');
    assert.equal(page.text('#feedback-status'), 'Feedback ready.');
    assert.match(page.text('#feedback-disclaimer'), /AI-assisted suggestions, not professional career advice/);
  });

  test('AT-20.2: Given saved feedback for a resume, when the page loads, then the latest feedback is shown for that resume', async t => {
    const page = resumePage(t, { fetch: resumeApi({ overrides: { [`GET ${API}/resumes/5/feedback`]: () => jsonResponse({ ...feedbackEntry, jobTitle: null, feedback: { ...feedbackEntry.feedback, jobMatch: null, overallScore: 90 } }) } }) });
    await flush(8);
    assert.equal(page.$('#feedback-result').hidden, false);
    assert.equal(page.$('#overall-score-badge').dataset.level, 'high');
    assert.equal(page.$('#match-score-badge').hidden, true);
    assert.match(page.text('#feedback-meta'), /^General review · /);
  });

  test('AT-20.3: Given the AI service is unavailable, when requesting feedback, then a clear message is shown', async t => {
    const page = resumePage(t, { fetch: resumeApi({ overrides: { [`POST ${API}/resumes/5/feedback`]: () => jsonResponse({ message: 'AI feedback is not configured on this server.' }, 503) } }) });
    await flush(8);
    page.submit('#feedback-form');
    await flush();
    assert.equal(page.text('#feedback-status'), 'AI feedback is not configured on this server.');
    assert.equal(page.$('#feedback-result').hidden, true);
    assert.equal(page.text('#feedback-button'), 'Get AI feedback');
  });
});

describe('AI job compatibility panel (resume-matching.js)', () => {
  const matchResult = {
    score: 74,
    matched: { keywords: ['api'], hardSkills: ['Python'], softSkills: ['teamwork'] },
    missing: { keywords: [], hardSkills: ['SQL'], softSkills: [] }
  };

  test('requires the user to be logged in', async t => {
    const page = resumePage(t, { session: {} });
    await flush();
    page.submit('#matching-form');
    assert.equal(page.text('#matching-status'), 'Please log in to analyze a resume.');
  });

  test('AT-21.4: Given neither or both resume inputs, when matching, then the user is asked to choose exactly one', async t => {
    const page = resumePage(t);
    await flush(8);
    page.submit('#matching-form');
    assert.equal(page.text('#matching-status'), 'Select a saved resume or paste your profile/resume text.');
    page.change('#matching-resume', '5');
    page.setValue('#matching-resume-text', 'My resume');
    page.submit('#matching-form');
    assert.equal(page.text('#matching-status'), 'Select a saved resume or paste your profile/resume text.');
    assert.equal(page.calls.filter(call => call.url.includes('resume-matches')).length, 0);
  });

  test('requires a pasted job description; there is no URL field', async t => {
    const page = resumePage(t);
    await flush(8);
    assert.equal(page.$('#matching-url'), null);
    page.change('#matching-resume', '5');
    page.submit('#matching-form');
    assert.equal(page.text('#matching-status'), 'Paste the job description to compare with your resume.');
    assert.equal(page.calls.filter(call => call.url.includes('resume-matches')).length, 0);
  });

  test('AT-21.3: Given a pasted job description, when matching, then the pasted text is sent with the saved resume', async t => {
    const page = resumePage(t, { fetch: resumeApi({ overrides: { [`POST ${API}/resume-matches`]: () => jsonResponse(matchResult) } }) });
    await flush(8);
    assert.deepEqual(page.$$('#matching-resume option').map(o => o.value), ['', '5']);
    page.change('#matching-resume', '5');
    page.setValue('#matching-description', 'We need Python and SQL.');
    page.submit('#matching-form');
    await flush();
    assert.deepEqual(JSON.parse(page.calls.find(call => call.method === 'POST').body), { resumeId: '5', description: 'We need Python and SQL.' });
  });

  test('AT-21.2: Given a match result, when displayed, then matched and missing skills are grouped by category', async t => {
    const page = resumePage(t, { fetch: resumeApi({ overrides: { [`POST ${API}/resume-matches`]: () => jsonResponse(matchResult) } }) });
    await flush(8);
    page.setValue('#matching-resume-text', 'Python developer who loves teamwork');
    page.setValue('#matching-description', 'Python developer with SQL and teamwork.');
    page.submit('#matching-form');
    await flush();
    assert.equal(page.text('#compatibility-score'), '74');
    assert.equal(page.$('#compatibility-badge').dataset.level, 'high');
    const groups = Object.fromEntries(page.$$('#matching-categories section').map(s => [s.querySelector('h3').textContent, [...s.querySelectorAll('li')].map(li => li.textContent)]));
    assert.deepEqual(groups['Matched Hard skills'], ['Python']);
    assert.deepEqual(groups['Missing Hard skills'], ['SQL']);
    assert.deepEqual(groups['Matched Soft skills'], ['teamwork']);
    assert.deepEqual(groups['Missing Keywords'], ['None identified']);
    assert.equal(page.text('#matching-status'), 'Compatibility analysis complete.');
  });

  test('AT-21.4: Given a description the server rejects as too short, when matching, then the validation message is shown', async t => {
    const page = resumePage(t, { fetch: resumeApi({ overrides: { [`POST ${API}/resume-matches`]: () => jsonResponse({ message: 'Paste the full job description (at least 50 words).' }, 400) } }) });
    await flush(8);
    page.setValue('#matching-resume-text', 'resume');
    page.setValue('#matching-description', 'too short');
    page.submit('#matching-form');
    await flush();
    assert.equal(page.text('#matching-status'), 'Paste the full job description (at least 50 words).');
    assert.equal(page.$('#matching-result').hidden, true);
  });

  test('an expired session while matching clears the token', async t => {
    const page = resumePage(t, { fetch: resumeApi({ overrides: { [`POST ${API}/resume-matches`]: () => jsonResponse({}, 401) } }) });
    await flush(8);
    page.setValue('#matching-resume-text', 'resume');
    page.setValue('#matching-description', 'job');
    page.submit('#matching-form');
    await flush();
    assert.equal(page.text('#matching-status'), 'Your session has expired. Please log in again.');
    assert.equal(page.window.sessionStorage.getItem('careerconnect_token'), null);
  });
});
