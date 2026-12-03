#!/usr/bin/env node
// Verifies that docs/testing/traceability-matrix.md matches docs/testing/acceptance-tests.md and the test suite.
//
//   node scripts/check-acceptance-traceability.js          check only (used in CI)
//   node scripts/check-acceptance-traceability.js --write  also refresh the summary table in the matrix
//
// In GitHub Actions the summary is also written to the job summary page.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const ACCEPTANCE_DOC = path.join(ROOT, 'docs', 'testing', 'acceptance-tests.md');
const MATRIX_DOC = path.join(ROOT, 'docs', 'testing', 'traceability-matrix.md');
const TEST_DIR = path.join(ROOT, 'tests');
const STATUSES = ['Automated', 'Partial', 'Manual', 'Not implemented'];
const SUMMARY_START = '<!-- acceptance-summary:start -->';
const SUMMARY_END = '<!-- acceptance-summary:end -->';

function listTestFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return listTestFiles(full);
    return entry.name.endsWith('.test.js') ? [full] : [];
  });
}

function readAcceptanceTests() {
  const ids = new Map();
  for (const match of fs.readFileSync(ACCEPTANCE_DOC, 'utf8').matchAll(/^\*\*(AT-\d+\.\d+): (.+?)\*\*$/gm)) {
    ids.set(match[1], match[2]);
  }
  return ids;
}

// Parses "`file` › "name" › "name"<br>`file`" into [{ file, names }].
function parseEvidence(cell) {
  if (cell.trim() === '—') return [];
  return cell.split('<br>').map(part => {
    const file = part.match(/`([^`]+)`/);
    const names = [...part.matchAll(/"([^"]+)"/g)].map(match => match[1]);
    return { file: file ? file[1] : null, names, raw: part.trim() };
  });
}

function readMatrix(text) {
  const rows = [];
  let story = null;
  for (const line of text.split('\n')) {
    const heading = line.match(/^## Story (\d+)/);
    if (heading) story = heading[1];
    const row = line.match(/^\| (AT-\d+\.\d+) \| (.*?) \| (.*?) \| (.*?) \| (.*?) \|$/);
    if (row) {
      rows.push({ id: row[1], title: row[2], status: row[3], evidence: parseEvidence(row[4]), notes: row[5], story });
    }
  }
  return rows;
}

function summarize(rows) {
  const counts = Object.fromEntries(STATUSES.map(status => [status, 0]));
  for (const row of rows) counts[row.status] = (counts[row.status] || 0) + 1;
  const total = rows.length;
  const percent = count => (total ? `${Math.round((count / total) * 100)}%` : '0%');
  return [
    '| Status | Acceptance tests | Share |',
    '| --- | ---: | ---: |',
    ...STATUSES.map(status => `| ${status} | ${counts[status]} | ${percent(counts[status])} |`),
    `| **Total** | **${total}** | |`
  ].join('\n');
}

function checkEvidence(row, testSources, errors) {
  for (const evidence of row.evidence) {
    if (!evidence.file) {
      errors.push(`${row.id}: evidence "${evidence.raw}" does not name a file in backticks.`);
      continue;
    }
    const source = testSources.get(evidence.file);
    if (source === undefined) {
      errors.push(`${row.id}: evidence file ${evidence.file} does not exist under tests/.`);
      continue;
    }
    if (evidence.names.length === 0 && !source.includes(`${row.id}:`)) {
      errors.push(`${row.id}: no test name in ${evidence.file} contains "${row.id}:".`);
    }
    for (const name of evidence.names) {
      if (!source.includes(name)) errors.push(`${row.id}: ${evidence.file} has no test named "${name}".`);
    }
  }
}

function checkRow(row, defined, testSources, errors) {
  if (!defined.has(row.id)) errors.push(`${row.id}: in the matrix but not defined in acceptance-tests.md.`);
  else if (defined.get(row.id) !== row.title) errors.push(`${row.id}: title "${row.title}" does not match acceptance-tests.md ("${defined.get(row.id)}").`);
  if (!STATUSES.includes(row.status)) errors.push(`${row.id}: unknown status "${row.status}" (use ${STATUSES.join(', ')}).`);

  const needsEvidence = row.status === 'Automated' || row.status === 'Partial';
  if (needsEvidence && row.evidence.length === 0) errors.push(`${row.id}: ${row.status} but no test evidence is listed.`);
  if (!needsEvidence && row.evidence.length > 0) errors.push(`${row.id}: ${row.status} rows must not list test evidence.`);
  if (row.status === 'Partial' && row.notes.trim() === '—') errors.push(`${row.id}: Partial rows need a note saying what is not covered.`);
  checkEvidence(row, testSources, errors);
}

function check() {
  const errors = [];
  const defined = readAcceptanceTests();
  const matrixText = fs.readFileSync(MATRIX_DOC, 'utf8');
  const rows = readMatrix(matrixText);
  const testSources = new Map(listTestFiles(TEST_DIR).map(file => [path.relative(ROOT, file).split(path.sep).join('/'), fs.readFileSync(file, 'utf8')]));

  const seen = new Set();
  for (const row of rows) {
    if (seen.has(row.id)) errors.push(`${row.id}: listed more than once in the matrix.`);
    seen.add(row.id);
    checkRow(row, defined, testSources, errors);
  }
  for (const id of defined.keys()) {
    if (!seen.has(id)) errors.push(`${id}: defined in acceptance-tests.md but missing from the traceability matrix.`);
  }
  for (const [file, source] of testSources) {
    for (const match of source.matchAll(/\b(AT-\d+\.\d+):/g)) {
      if (!defined.has(match[1])) errors.push(`${file}: refers to ${match[1]}, which is not defined in acceptance-tests.md.`);
    }
  }

  const summary = summarize(rows);
  const block = `${SUMMARY_START}\n${summary}\n${SUMMARY_END}`;
  const summaryPattern = new RegExp(`${SUMMARY_START}[\\s\\S]*?${SUMMARY_END}`);
  if (process.argv.includes('--write')) {
    fs.writeFileSync(MATRIX_DOC, matrixText.replace(summaryPattern, block));
  } else if (!matrixText.includes(block)) {
    errors.push('The summary table in traceability-matrix.md is out of date. Run: npm run acceptance:check -- --write');
  }

  return { errors, summary, rows };
}

const { errors, summary, rows } = check();
console.log(`Acceptance traceability: ${rows.length} acceptance tests\n\n${summary}\n`);
if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Acceptance test traceability\n\n${summary}\n\n${errors.length ? `**${errors.length} problem(s) found.**` : 'All acceptance tests are traced.'}\n`);
}
if (errors.length) {
  console.error(errors.map(error => `✖ ${error}`).join('\n'));
  process.exitCode = 1;
} else {
  console.log('✔ Every acceptance test is traced to existing tests.');
}
