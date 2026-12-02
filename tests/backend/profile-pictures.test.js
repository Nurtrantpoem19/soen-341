const { test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const sharp = require('sharp');
const { migrate } = require('../../backend/db/migrate');
const { createApp } = require('../../backend/server');
const {
  MAX_UPLOAD_BYTES,
  sanitizeProfilePicture
} = require('../../backend/routes/profile-pictures');

const JWT_SECRET = 'profile-picture-test-secret';
process.env.JWT_SECRET = JWT_SECRET;

async function createImage(format, width = 700, height = 600) {
  const image = sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 122, g: 31, b: 61 }
    }
  });
  return image[format]().toBuffer();
}

function makeChunk(name, data) {
  const header = Buffer.alloc(8);
  header.write(name, 0, 4, 'ascii');
  header.writeUInt32LE(data.length, 4);
  const padding = data.length % 2 ? Buffer.from([0]) : Buffer.alloc(0);
  return Buffer.concat([header, data, padding]);
}

function writeUInt24LE(value) {
  return Buffer.from([value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff]);
}

async function createAnimatedWebp() {
  const width = 2;
  const height = 2;
  const staticWebp = await createImage('webp', width, height);
  let offset = 12;
  let frameImage;
  while (offset < staticWebp.length) {
    const name = staticWebp.toString('ascii', offset, offset + 4);
    const size = staticWebp.readUInt32LE(offset + 4);
    if (name === 'VP8 ' || name === 'VP8L' || name === 'ALPH') {
      const end = offset + 8 + size + size % 2;
      frameImage = staticWebp.subarray(offset, end);
      if (name !== 'ALPH') break;
    }
    offset += 8 + size + size % 2;
  }
  assert.ok(frameImage);

  const extendedHeader = Buffer.alloc(10);
  extendedHeader[0] = 0x02;
  writeUInt24LE(width - 1).copy(extendedHeader, 4);
  writeUInt24LE(height - 1).copy(extendedHeader, 7);
  const animationControl = Buffer.alloc(6);
  const frameHeader = Buffer.concat([
    Buffer.alloc(6),
    writeUInt24LE(width - 1),
    writeUInt24LE(height - 1),
    writeUInt24LE(100),
    Buffer.from([0])
  ]);
  const frames = [
    makeChunk('ANMF', Buffer.concat([frameHeader, frameImage])),
    makeChunk('ANMF', Buffer.concat([frameHeader, frameImage]))
  ];
  const chunks = [
    makeChunk('VP8X', extendedHeader),
    makeChunk('ANIM', animationControl),
    ...frames
  ];
  const body = Buffer.concat([Buffer.from('WEBP'), ...chunks]);
  const riffHeader = Buffer.alloc(8);
  riffHeader.write('RIFF', 0, 4, 'ascii');
  riffHeader.writeUInt32LE(body.length, 4);
  return Buffer.concat([riffHeader, body]);
}

test('profile picture sanitizer accepts static JPEG, PNG, and WebP and re-encodes to bounded WebP', async () => {
  for (const format of ['jpeg', 'png', 'webp']) {
    const output = await sanitizeProfilePicture(await createImage(format));
    const metadata = await sharp(output).metadata();

    assert.equal(metadata.format, 'webp');
    assert.ok(metadata.width <= 512);
    assert.ok(metadata.height <= 512);
    assert.ok(output.length <= MAX_UPLOAD_BYTES);
  }
});

test('profile picture sanitizer rejects forged, corrupted, unsupported, animated, and excessive-pixel images', async () => {
  const forgedJpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('not an image')]);
  const animatedWebp = await createAnimatedWebp();
  const excessivePixels = await createImage('webp', 4500, 4500);

  for (const invalid of [
    Buffer.from('not an image'),
    forgedJpeg,
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
    animatedWebp,
    excessivePixels
  ]) {
    await assert.rejects(sanitizeProfilePicture(invalid));
  }
});

async function createPool() {
  if (process.env.TEST_DATABASE_URL) {
    const { Pool } = require('pg');
    return new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  }

  const { newDb, DataType } = require('pg-mem');
  const database = newDb({ noAstCoverageCheck: true });
  database.public.registerFunction({
    name: 'trim',
    args: [DataType.text],
    returns: DataType.text,
    implementation: value => value.trim()
  });
  database.public.registerFunction({
    name: 'length',
    args: [DataType.text],
    returns: DataType.integer,
    implementation: value => [...value].length
  });
  const { Pool } = database.adapters.createPg();
  const pool = new Pool();
  pool.pgMemTestPool = true;
  return pool;
}

test('profile picture API protects accounts, persists both roles, preserves replacements on failure, and removes pictures', async t => {
  const pool = await createPool();
  await migrate(pool);
  await migrate(pool);

  const migrationProbe = await pool.query(
    `INSERT INTO users (email, password_hash, role)
     VALUES ($1, 'test-only', 'job_seeker')
     RETURNING id`,
    [`picture-migration-${Date.now()}@example.test`]
  );
  const migrationProbeId = migrationProbe.rows[0].id;
  const migrationProbePicture = Buffer.from('sanitized picture bytes');
  await pool.query(
    `INSERT INTO profile_pictures (user_id, image_data, mime_type)
     VALUES ($1, $2, 'image/webp')`,
    [migrationProbeId, migrationProbePicture]
  );
  await assert.rejects(
    pool.query(
      `INSERT INTO profile_pictures (user_id, image_data, mime_type)
       VALUES ($1, $2, 'image/webp')`,
      [migrationProbeId, migrationProbePicture]
    ),
    error => error.code === '23505'
  );
  await pool.query('DELETE FROM users WHERE id = $1', [migrationProbeId]);
  assert.equal(Number((await pool.query(
    'SELECT COUNT(*) AS count FROM profile_pictures WHERE user_id = $1',
    [migrationProbeId]
  )).rows[0].count), 0);

  const memoryPictures = new Map();
  if (pool.pgMemTestPool) {
    const databaseQuery = pool.query.bind(pool);
    pool.query = async (sql, values = []) => {
      const statement = sql.replace(/\s+/g, ' ').trim().toLowerCase();
      if (statement === 'select image_data from profile_pictures where user_id = $1') {
        const imageData = memoryPictures.get(values[0]);
        return { rowCount: imageData ? 1 : 0, rows: imageData ? [{ image_data: Buffer.from(imageData) }] : [] };
      }
      if (statement.startsWith('insert into profile_pictures ')) {
        memoryPictures.set(values[0], Buffer.from(values[1]));
        return { rowCount: 1, rows: [] };
      }
      if (statement === 'delete from profile_pictures where user_id = $1') {
        const deleted = memoryPictures.delete(values[0]);
        return { rowCount: deleted ? 1 : 0, rows: [] };
      }
      if (statement === 'select user_id, mime_type from profile_pictures order by user_id') {
        return {
          rowCount: memoryPictures.size,
          rows: [...memoryPictures.keys()].sort((a, b) => a - b).map(user_id => ({ user_id, mime_type: 'image/webp' }))
        };
      }
      if (statement === 'select count(*) as count from profile_pictures where user_id = $1') {
        return { rowCount: 1, rows: [{ count: memoryPictures.has(values[0]) ? 1 : 0 }] };
      }
      if (statement === 'delete from users where id = $1') {
        const result = await databaseQuery(sql, values);
        memoryPictures.delete(values[0]);
        return result;
      }
      return databaseQuery(sql, values);
    };
  }

  const server = createApp(pool).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const userIds = [];

  t.after(async () => {
    try {
      if (server.listening) {
        await new Promise(resolve => server.close(resolve));
      }
      for (const userId of userIds) {
        await pool.query('DELETE FROM users WHERE id = $1', [userId]);
      }
    } finally {
      await pool.end();
    }
  });

  async function addUser(role, name) {
    const result = await pool.query(
      'INSERT INTO users (email, password_hash, role) VALUES ($1, $2, $3) RETURNING id',
      [`${name}-${Date.now()}@example.test`, 'test-only', role]
    );
    userIds.push(result.rows[0].id);
    return result.rows[0].id;
  }

  const recruiterId = await addUser('recruiter', 'picture-recruiter');
  const candidateId = await addUser('job_seeker', 'picture-candidate');
  const otherId = await addUser('job_seeker', 'picture-other');
  const tokenFor = userId => jwt.sign({ userId }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  const pictureUrl = `${baseUrl}/api/profile/me/picture`;

  async function request(url, { method = 'GET', token, body } = {}) {
    return fetch(url, {
      method,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body
    });
  }

  function pictureForm(buffer, type, name = 'profile-picture') {
    const form = new FormData();
    form.append('picture', new Blob([buffer], { type }), name);
    return form;
  }

  for (const method of ['GET', 'PUT', 'DELETE']) {
    const response = await request(pictureUrl, {
      method,
      body: method === 'PUT' ? pictureForm(await createImage('png'), 'image/png') : undefined
    });
    assert.equal(response.status, 401);
  }

  assert.equal((await request(pictureUrl, { token: tokenFor(candidateId) })).status, 404);

  const recruiterJpeg = await createImage('jpeg');
  const recruiterUpload = await request(pictureUrl, {
    method: 'PUT',
    token: tokenFor(recruiterId),
    body: pictureForm(recruiterJpeg, 'application/octet-stream', 'untrusted-name.bin')
  });
  assert.equal(recruiterUpload.status, 200);
  assert.equal((await recruiterUpload.json()).message, 'Profile picture saved.');

  const recruiterPicture = await request(pictureUrl, { token: tokenFor(recruiterId) });
  assert.equal(recruiterPicture.status, 200);
  assert.equal(recruiterPicture.headers.get('content-type'), 'image/webp');
  assert.equal(recruiterPicture.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(recruiterPicture.headers.get('cache-control'), 'private, no-store');
  const savedRecruiterBytes = Buffer.from(await recruiterPicture.arrayBuffer());
  assert.equal((await sharp(savedRecruiterBytes).metadata()).format, 'webp');
  const storedRecruiterPicture = await pool.query(
    'SELECT image_data FROM profile_pictures WHERE user_id = $1',
    [recruiterId]
  );
  assert.deepEqual(storedRecruiterPicture.rows[0].image_data, savedRecruiterBytes);

  const candidatePng = await createImage('png');
  const candidateUpload = await request(pictureUrl, {
    method: 'PUT',
    token: tokenFor(candidateId),
    body: pictureForm(candidatePng, 'image/png', 'candidate.png')
  });
  assert.equal(candidateUpload.status, 200);

  const freshCandidateToken = tokenFor(candidateId);
  const persistedCandidatePicture = await request(pictureUrl, { token: freshCandidateToken });
  assert.equal(persistedCandidatePicture.status, 200);
  assert.equal((await sharp(Buffer.from(await persistedCandidatePicture.arrayBuffer())).metadata()).format, 'webp');

  assert.equal((await request(pictureUrl, { token: tokenFor(otherId) })).status, 404);
  assert.equal((await request(`${pictureUrl}/${recruiterId}`, { token: tokenFor(otherId) })).status, 404);

  const forgedUpload = await request(pictureUrl, {
    method: 'PUT',
    token: tokenFor(recruiterId),
    body: pictureForm(Buffer.from('not a PNG'), 'image/png', 'forged.png')
  });
  assert.equal(forgedUpload.status, 400);

  const animatedUpload = await request(pictureUrl, {
    method: 'PUT',
    token: tokenFor(recruiterId),
    body: pictureForm(await createAnimatedWebp(), 'image/webp', 'animated.webp')
  });
  assert.equal(animatedUpload.status, 400);

  const oversizedUpload = await request(pictureUrl, {
    method: 'PUT',
    token: tokenFor(recruiterId),
    body: pictureForm(Buffer.alloc(MAX_UPLOAD_BYTES + 1), 'image/jpeg', 'oversized.jpg')
  });
  assert.equal(oversizedUpload.status, 413);

  const unchangedRecruiterPicture = await request(pictureUrl, { token: tokenFor(recruiterId) });
  assert.deepEqual(Buffer.from(await unchangedRecruiterPicture.arrayBuffer()), savedRecruiterBytes);

  const rows = await pool.query(
    'SELECT user_id, mime_type FROM profile_pictures ORDER BY user_id'
  );
  assert.deepEqual(rows.rows, [
    { user_id: recruiterId, mime_type: 'image/webp' },
    { user_id: candidateId, mime_type: 'image/webp' }
  ]);

  const replacement = await request(pictureUrl, {
    method: 'PUT',
    token: tokenFor(recruiterId),
    body: pictureForm(await createImage('webp', 128, 128), 'image/webp', 'replacement.webp')
  });
  assert.equal(replacement.status, 200);
  const replacementPicture = await request(pictureUrl, { token: tokenFor(recruiterId) });
  assert.equal(replacementPicture.status, 200);
  const replacementBytes = Buffer.from(await replacementPicture.arrayBuffer());
  const replacementMetadata = await sharp(replacementBytes).metadata();
  assert.equal(replacementMetadata.width, 128);
  assert.equal(replacementMetadata.height, 128);
  assert.notDeepEqual(replacementBytes, savedRecruiterBytes);
  assert.equal(Number((await pool.query(
    'SELECT COUNT(*) AS count FROM profile_pictures WHERE user_id = $1',
    [recruiterId]
  )).rows[0].count), 1);

  const removeCandidatePicture = await request(pictureUrl, {
    method: 'DELETE',
    token: freshCandidateToken
  });
  assert.equal(removeCandidatePicture.status, 200);
  assert.equal((await request(pictureUrl, { token: freshCandidateToken })).status, 404);
  assert.equal((await request(pictureUrl, { token: tokenFor(recruiterId) })).status, 200);

  await pool.query('DELETE FROM users WHERE id = $1', [recruiterId]);
  userIds.splice(userIds.indexOf(recruiterId), 1);
  assert.equal(Number((await pool.query(
    'SELECT COUNT(*) AS count FROM profile_pictures WHERE user_id = $1',
    [recruiterId]
  )).rows[0].count), 0);

  const duplicateRemoval = await request(pictureUrl, {
    method: 'DELETE',
    token: freshCandidateToken
  });
  assert.equal(duplicateRemoval.status, 200);
});
