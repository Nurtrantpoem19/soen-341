#!/usr/bin/env node
// Builds one GitHub issue comment per user story from docs/testing/acceptance-tests.md and the
// traceability matrix, so issue comments never drift from the repository.
//
//   node scripts/build-acceptance-comments.js [output-directory]   (default: reports/acceptance-comments)
//
// Each file is named <issue-number>.md. scripts/post-acceptance-comments.sh posts them with the gh CLI.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const REPO_URL = 'https://github.com/Nurtrantpoem19/soen-341/blob/main';
const outputDirectory = path.resolve(process.argv[2] || path.join(ROOT, 'reports', 'acceptance-comments'));
const acceptance = fs.readFileSync(path.join(ROOT, 'docs', 'testing', 'acceptance-tests.md'), 'utf8');
const matrix = fs.readFileSync(path.join(ROOT, 'docs', 'testing', 'traceability-matrix.md'), 'utf8');

// Story sections of acceptance-tests.md, keyed by story number.
const sections = new Map();
for (const section of acceptance.split(/^## /m).slice(1)) {
  const heading = section.match(/^Story (\d+) \(#(\d+)\)/);
  if (heading) sections.set(heading[1], { issue: heading[2], body: section.split('\n').slice(1).join('\n').trim() });
}

// Matrix tables, keyed by story number.
const tables = new Map();
for (const section of matrix.split(/^## /m).slice(1)) {
  const heading = section.match(/^Story (\d+)/);
  if (heading) tables.set(heading[1], section.split('\n').filter(line => line.startsWith('|')).join('\n'));
}

fs.mkdirSync(outputDirectory, { recursive: true });
for (const [story, { issue, body }] of sections) {
  const scenarios = body.replace(/^Status and evidence:.*$/m, '').trim();
  const comment = [
    '## Acceptance tests (XP)',
    '',
    scenarios,
    '',
    '### Status and automated evidence',
    '',
    tables.get(story) || '_Not in the traceability matrix yet._',
    '',
    `_Source: [docs/testing/acceptance-tests.md](${REPO_URL}/docs/testing/acceptance-tests.md) · [traceability matrix](${REPO_URL}/docs/testing/traceability-matrix.md#story-${story})_`
  ].join('\n');
  fs.writeFileSync(path.join(outputDirectory, `${issue}.md`), `${comment}\n`);
}
console.log(`Wrote ${sections.size} acceptance comments to ${path.relative(ROOT, outputDirectory) || outputDirectory}`);
