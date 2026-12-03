const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateApplication } = require('../../backend/routes/applications');

test('validateApplication trims cover letters and rejects invalid payloads', () => {
  assert.deepEqual(validateApplication({ jobId: 5 }), [5, '']);
  assert.deepEqual(validateApplication({ jobId: '12', coverLetter: '  Excited to apply!  ' }), [12, 'Excited to apply!']);

  for (const invalid of [
    null,
    [],
    {},
    { jobId: 0 },
    { jobId: -3 },
    { jobId: 1.5 },
    { jobId: 'abc' },
    { jobId: 2147483648 },
    { jobId: 1, coverLetter: 123 },
    { jobId: 1, coverLetter: 'x'.repeat(2001) }
  ]) {
    assert.equal(validateApplication(invalid), null, JSON.stringify(invalid));
  }
});
