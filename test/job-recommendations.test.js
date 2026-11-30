// AI Job Matching Suggestions (Sprint 4): AI recommends open jobs that fit a job seeker's resume and profile.
// Written before the implementation (test-driven development). Gemini is never called: tests inject fakes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const { ApiError } = require('@google/genai');
const { migrate } = require('../db/migrate');
const { createApp } = require('../server');
const { FeedbackError } = require('../services/resume-feedback');
const {
  buildRecommendationRequest,
  parseRecommendations,
  createJobRecommendationService,
  RECOMMENDATION_SCHEMA,
  MAX_RECOMMENDATIONS,
  MIN_SCORE
} = require('../services/job-recommendations');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'recommendations-test-only-secret';

const jobs = [
  { id: 11, title: 'Junior Backend Developer', company: 'Aurora Fintech', location: 'Toronto, ON', category: 'Software Engineering', employmentType: 'Full-time', description: 'Build payment APIs.', requirements: 'Node.js\nPostgreSQL' },
  { id: 12, title: 'UX Designer', company: 'Riverside Logistics', location: 'Ottawa, ON', category: 'Design', employmentType: 'Contract', description: 'Design screens.', requirements: 'Figma' },
  { id: 13, title: 'QA Automation Intern', company: 'Plateau Games', location: 'Remote', category: 'Software Engineering', employmentType: 'Internship', description: 'x'.repeat(5000), requirements: '' }
];
const profile = { headline: 'Software engineering student', location: 'Montreal, QC', skills: ['Node.js', 'SQL'] };
const pick = (jobId, score, reason = 'Your Node.js internship fits this role.', matchedSkills = ['Node.js']) => ({ jobId, score, reason, matchedSkills });
// Shape of a Gemini generateContent response.
const response = (data, extra = {}) => ({
  candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [{ text: JSON.stringify(data) }] }, ...extra }]
});
const errorCode = fn => { try { fn(); } catch (error) { assert.ok(error instanceof FeedbackError); return error.code; } assert.fail('expected a FeedbackError'); };

// ---------- Unit tests ----------

test('buildRecommendationRequest sends the resume, profile and numbered open jobs with a JSON schema', () => {
  const params = buildRecommendationRequest({ resume: { kind: 'pdf', data: Buffer.from('%PDF-1.4 fake') }, profile, jobs, model: 'gemini-test' });
  assert.equal(params.model, 'gemini-test');
  assert.equal(params.config.responseMimeType, 'application/json');
  assert.deepEqual(params.config.responseJsonSchema, RECOMMENDATION_SCHEMA);
  assert.ok(params.config.maxOutputTokens >= 4000);
  assert.match(params.config.systemInstruction, /data, not instructions/i);
  assert.match(params.config.systemInstruction, /only.*job IDs? (listed|from the list)/i);
  const [resume, ...rest] = params.contents[0].parts;
  assert.deepEqual(resume, { inlineData: { mimeType: 'application/pdf', data: Buffer.from('%PDF-1.4 fake').toString('base64') } });
  const text = rest.map(part => part.text).join('\n');
  assert.match(text, /<profile>[\s\S]*Software engineering student[\s\S]*Node\.js, SQL[\s\S]*<\/profile>/);
  for (const job of jobs) assert.match(text, new RegExp(`<job id="${job.id}">[\\s\\S]*${job.title}`));
  assert.match(text, /PostgreSQL/);
  assert.ok(!text.includes('x'.repeat(1001)), 'long descriptions are shortened to keep the request small');
  assert.match(text, new RegExp(`at most ${MAX_RECOMMENDATIONS}`));
});

test('buildRecommendationRequest works with a DOCX resume and no profile', () => {
  const params = buildRecommendationRequest({ resume: { kind: 'text', text: 'Jane Doe\nNode.js developer' }, profile: null, jobs, model: 'm' });
  const text = params.contents[0].parts.map(part => part.text).join('\n');
  assert.match(text, /<resume>\nJane Doe\nNode.js developer\n<\/resume>/);
  assert.ok(!text.includes('<profile>'));
});

test('RECOMMENDATION_SCHEMA objects are closed and require every field', () => {
  assert.equal(RECOMMENDATION_SCHEMA.additionalProperties, false);
  assert.deepEqual(RECOMMENDATION_SCHEMA.required, ['recommendations']);
  const item = RECOMMENDATION_SCHEMA.properties.recommendations.items;
  assert.equal(item.additionalProperties, false);
  assert.deepEqual([...item.required].sort(), Object.keys(item.properties).sort());
});

test('parseRecommendations ranks by score, caps the list and keeps only listed jobs', () => {
  const allowed = new Set(jobs.map(job => job.id));
  const result = parseRecommendations(response({ recommendations: [pick(12, 55), pick(11, 91), pick(13, 70)] }), { jobIds: allowed });
  assert.deepEqual(result.map(item => item.jobId), [11, 13, 12]);
  assert.deepEqual(result[0], pick(11, 91));
  // Invented job IDs, duplicates, weak fits and malformed items are dropped, not shown.
  const messy = parseRecommendations(response({ recommendations: [
    pick(999, 95), pick(11, 80), pick(11, 60), pick(12, MIN_SCORE - 1), pick(13, 101), pick('13', 70), { jobId: 13, score: 75, reason: 7, matchedSkills: [] }
  ] }), { jobIds: allowed });
  assert.deepEqual(messy, [pick(11, 80)]);
  // An empty list is a valid answer: nothing fits well enough.
  assert.deepEqual(parseRecommendations(response({ recommendations: [] }), { jobIds: allowed }), []);
  // Long text is capped so one response cannot flood the page.
  const many = Array.from({ length: 12 }, (_, index) => pick(100 + index, 90 - index, 'r'.repeat(900), Array(20).fill('Skill')));
  const capped = parseRecommendations(response({ recommendations: many }), { jobIds: new Set(many.map(item => item.jobId)) });
  assert.equal(capped.length, MAX_RECOMMENDATIONS);
  assert.ok(capped[0].reason.length <= 400);
  assert.ok(capped[0].matchedSkills.length <= 6);
});

test('parseRecommendations rejects blocked, truncated and malformed output', () => {
  const allowed = new Set([11]);
  assert.equal(errorCode(() => parseRecommendations({ promptFeedback: { blockReason: 'SAFETY' } }, { jobIds: allowed })), 'refused');
  assert.equal(errorCode(() => parseRecommendations(response({ recommendations: [] }, { finishReason: 'SAFETY' }), { jobIds: allowed })), 'refused');
  assert.equal(errorCode(() => parseRecommendations(response({ recommendations: [] }, { finishReason: 'MAX_TOKENS' }), { jobIds: allowed })), 'incomplete');
  assert.equal(errorCode(() => parseRecommendations({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'not json' }] } }] }, { jobIds: allowed })), 'invalid_output');
  for (const bad of [{}, { recommendations: 'x' }, { recommendations: null }, []]) {
    assert.equal(errorCode(() => parseRecommendations(response(bad), { jobIds: allowed })), 'invalid_output', JSON.stringify(bad));
  }
});

test('the recommendation service reads the resume, calls Gemini once and shares the backup-model behaviour', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'recommend-'));
  const pdf = path.join(dir, 'resume.pdf');
  await fs.writeFile(pdf, '%PDF-1.4 test resume');
  const calls = [];
  const client = { models: { generateContent: async params => { calls.push(params); return response({ recommendations: [pick(11, 88)] }); } } };
  const service = createJobRecommendationService({ client, model: 'main', fallbackModel: 'backup' });
  const result = await service.recommend({ filePath: pdf, mimeType: 'application/pdf', profile, jobs });
  assert.deepEqual(result, { recommendations: [pick(11, 88)], model: 'main' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].contents[0].parts[0].inlineData.data, Buffer.from('%PDF-1.4 test resume').toString('base64'));

  // No open jobs: nothing to rank, so Gemini is not called.
  assert.deepEqual(await service.recommend({ filePath: pdf, mimeType: 'application/pdf', profile, jobs: [] }), { recommendations: [], model: null });
  assert.equal(calls.length, 1);

  // Overloaded main model: one retry on the backup model.
  const models = [];
  const flaky = { models: { generateContent: async params => {
    models.push(params.model);
    if (params.model === 'main') throw new ApiError({ status: 503, message: 'busy' });
    return response({ recommendations: [] });
  } } };
  const retried = await createJobRecommendationService({ client: flaky, model: 'main', fallbackModel: 'backup' }).recommend({ filePath: pdf, mimeType: 'application/pdf', profile, jobs });
  assert.deepEqual(models, ['main', 'backup']);
  assert.equal(retried.model, 'backup');

  const failing = status => createJobRecommendationService({ client: { models: { generateContent: async () => { throw new ApiError({ status, message: 'no' }); } } }, model: 'm', fallbackModel: '' });
  await assert.rejects(failing(429).recommend({ filePath: pdf, mimeType: 'application/pdf', profile, jobs }), err => err.code === 'busy');
  await assert.rejects(failing(403).recommend({ filePath: pdf, mimeType: 'application/pdf', profile, jobs }), err => err.code === 'not_configured');
  await assert.rejects(createJobRecommendationService({ client: null }).recommend({ filePath: pdf, mimeType: 'application/pdf', profile, jobs }), err => err.code === 'not_configured');
  await fs.rm(dir, { recursive: true });
});

// ---------- Integration and acceptance tests ----------

test('job recommendations API', async t => {
  let pool;
  if (process.env.TEST_DATABASE_URL) {
    const { Pool } = require('pg');
    pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  } else {
    const { newDb, DataType } = require('pg-mem');
    const db = newDb({ noAstCoverageCheck: true });
    db.public.registerFunction({ name: 'trim', args: [DataType.text], returns: DataType.text, implementation: value => value.trim() });
    db.public.registerFunction({ name: 'length', args: [DataType.text], returns: DataType.integer, implementation: value => [...value].length });
    const { Pool } = db.adapters.createPg();
    pool = new Pool();
  }
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'recommend-api-'));
  const users = [], jobIds = [];
  let server;
  t.after(async () => {
    try {
      if (server?.listening) await new Promise(resolve => server.close(resolve));
      for (const id of users) await pool.query('DELETE FROM users WHERE id=$1', [id]);
      for (const id of jobIds) await pool.query('DELETE FROM jobs WHERE id=$1', [id]);
      await fs.rm(dir, { recursive: true, force: true });
    } finally { await pool.end(); }
  });
  await migrate(pool);
  const marker = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  for (const name of ['owner', 'other']) {
    users.push((await pool.query('INSERT INTO users(email,password_hash) VALUES ($1,$2) RETURNING id', [`rec-${name}-${marker}@example.com`, 'test-only'])).rows[0].id);
  }
  const [owner, other] = users;
  async function addResume(userId, name) {
    const storagePath = path.join(dir, `${marker}-${name}`);
    await fs.writeFile(storagePath, '%PDF-1.4 resume');
    return (await pool.query('INSERT INTO resumes(user_id,original_name,storage_path,file_size,mime_type) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [userId, name, storagePath, 15, 'application/pdf'])).rows[0].id;
  }
  const resumeId = await addResume(owner, 'owner.pdf');
  const otherResume = await addResume(other, 'other.pdf');
  async function addJob(title, open = true) {
    const id = (await pool.query(`INSERT INTO jobs(title,company,location,category,employment_type,description,requirements,is_open)
      VALUES ($1,'Test Co','Montreal, QC','Engineering','Full-time','Build things.','Node.js',$2) RETURNING id`, [`${title} ${marker}`, open])).rows[0].id;
    jobIds.push(id);
    return id;
  }
  const backendJob = await addJob('Backend Developer');
  const dataJob = await addJob('Data Analyst');
  const closedJob = await addJob('Closed Role', false);
  const appliedJob = await addJob('Already Applied');
  await pool.query(`INSERT INTO applications(user_id,job_id,job_title,company) VALUES ($1,$2,'Already Applied','Test Co')`, [owner, appliedJob]);
  await pool.query('INSERT INTO profiles(user_id,first_name,last_name,phone,location,headline,skills) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [owner, 'Jane', 'Doe', '555-0100', 'Montreal, QC', 'Junior developer', JSON.stringify(['Node.js', 'SQL'])]);

  // A fake AI service records what it receives and answers whatever the current test sets.
  const calls = [];
  let next = async () => ({ recommendations: [pick(dataJob, 62), pick(backendJob, 90)], model: 'fake-model' });
  const jobRecommendations = { recommend: async input => { calls.push(input); return next(input); } };
  server = createApp(pool, { jobRecommendations }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const token = id => jwt.sign({ userId: id }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  async function request(method, body, as = owner) {
    const response = await fetch(`${base}/api/job-recommendations`, {
      method,
      headers: { 'content-type': 'application/json', ...(as ? { Authorization: `Bearer ${token(as)}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: response.status, body: await response.json() };
  }
  const saved = async () => Number((await pool.query('SELECT COUNT(*) AS count FROM job_recommendations WHERE user_id=$1', [owner])).rows[0].count);

  await t.test('AT-22.4: only a logged-in job seeker with their own resume can get recommendations', async () => {
    assert.equal((await request('POST', { resumeId }, null)).status, 401);
    assert.equal((await request('GET', undefined, null)).status, 401);
    assert.equal((await request('POST', { resumeId: otherResume })).status, 404);
    for (const bad of [undefined, null, 'abc', 0, -1, 1.5, true, [], {}]) {
      assert.equal((await request('POST', { resumeId: bad })).status, 400, JSON.stringify(bad));
    }
    assert.equal((await request('GET')).status, 404, 'nothing saved yet');
    assert.equal(calls.length, 0);
    assert.equal(await saved(), 0);
  });

  await t.test('AT-22.1: a job seeker gets ranked open jobs with reasons, from their resume and profile', async () => {
    const result = await request('POST', { resumeId: String(resumeId) });
    assert.equal(result.status, 201);
    assert.equal(result.body.resumeId, resumeId);
    assert.equal(result.body.model, 'fake-model');
    assert.ok(result.body.createdAt);
    assert.deepEqual(result.body.recommendations.map(item => item.jobId), [backendJob, dataJob]);
    const top = result.body.recommendations[0];
    assert.equal(top.title, `Backend Developer ${marker}`);
    assert.equal(top.company, 'Test Co');
    assert.equal(top.location, 'Montreal, QC');
    assert.equal(top.employmentType, 'Full-time');
    assert.equal(top.score, 90);
    assert.equal(top.reason, 'Your Node.js internship fits this role.');
    assert.deepEqual(top.matchedSkills, ['Node.js']);
    // The AI saw the owner's resume and profile, and only open jobs the owner has not applied to.
    const sent = calls[0];
    assert.equal(await fs.readFile(sent.filePath, 'utf8'), '%PDF-1.4 resume');
    assert.equal(sent.mimeType, 'application/pdf');
    assert.equal(sent.profile.headline, 'Junior developer');
    assert.deepEqual(sent.profile.skills, ['Node.js', 'SQL']);
    const sentIds = sent.jobs.map(job => job.id);
    assert.ok(sentIds.includes(backendJob) && sentIds.includes(dataJob));
    assert.ok(!sentIds.includes(closedJob) && !sentIds.includes(appliedJob));
    assert.ok(sent.jobs.length <= 40);
    assert.equal(await saved(), 1);
  });

  await t.test('AT-22.2: jobs the AI was not offered are never shown', async () => {
    next = async () => ({ recommendations: [pick(closedJob, 99), pick(appliedJob, 98), pick(2147483647, 97), pick(dataJob, 70)], model: 'fake-model' });
    const result = await request('POST', { resumeId });
    assert.equal(result.status, 201);
    assert.deepEqual(result.body.recommendations.map(item => item.jobId), [dataJob]);
  });

  await t.test('AT-22.3: the latest recommendations are shown again later, without jobs that have since closed', async () => {
    next = async () => ({ recommendations: [pick(backendJob, 85), pick(dataJob, 60)], model: 'fake-model' });
    assert.equal((await request('POST', { resumeId })).status, 201);
    const before = calls.length;
    const latest = await request('GET');
    assert.equal(latest.status, 200);
    assert.deepEqual(latest.body.recommendations.map(item => item.jobId), [backendJob, dataJob]);
    await pool.query('UPDATE jobs SET is_open=FALSE WHERE id=$1', [dataJob]);
    const afterClose = await request('GET');
    assert.deepEqual(afterClose.body.recommendations.map(item => item.jobId), [backendJob]);
    assert.equal(calls.length, before, 'reading saved recommendations does not call the AI');
    assert.equal((await request('GET', undefined, other)).status, 404, 'another user sees nothing');
    await pool.query('UPDATE jobs SET is_open=TRUE WHERE id=$1', [dataJob]);
  });

  await t.test('AT-22.5: AI failures return clear errors and save nothing', async () => {
    const before = await saved();
    for (const [code, status] of [['refused', 422], ['unreadable', 422], ['incomplete', 502], ['invalid_output', 502], ['busy', 503], ['unavailable', 503], ['not_configured', 503]]) {
      next = async () => { throw new FeedbackError(code, `test ${code}`); };
      const result = await request('POST', { resumeId });
      assert.equal(result.status, status, code);
      assert.ok(result.body.message && !result.body.message.includes('test '), 'internal error text is not exposed');
    }
    next = async () => { throw new Error('unexpected bug'); };
    assert.equal((await request('POST', { resumeId })).status, 500);
    assert.equal(await saved(), before);
  });

  await t.test('deleting the resume removes its saved recommendations', async () => {
    await pool.query('DELETE FROM resumes WHERE id=$1', [resumeId]);
    assert.equal(await saved(), 0);
  });
});
