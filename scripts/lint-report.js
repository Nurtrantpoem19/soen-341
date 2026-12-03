#!/usr/bin/env node
// Runs ESLint and writes the static analysis report in three formats under reports/:
//   eslint-report.json  raw ESLint results (CI artifact)
//   eslint-report.md    human-readable summary (CI artifact and job summary)
//   eslint.sarif        SARIF 2.1.0, uploaded to GitHub code scanning so each finding is linked to its commit
// Exits with status 1 when there is any error or warning, like `npm run lint`.
const fs = require('node:fs');
const path = require('node:path');
const { ESLint } = require('eslint');

const ROOT = path.join(__dirname, '..');
const REPORT_DIR = path.join(ROOT, 'reports');

function relative(file) {
  return path.relative(ROOT, file).split(path.sep).join('/');
}

function toSarif(results, rulesMeta, version) {
  const ruleIds = [...new Set(results.flatMap(result => result.messages.map(message => message.ruleId || 'parse-error')))];
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: {
        driver: {
          name: 'ESLint',
          version,
          informationUri: 'https://eslint.org',
          rules: ruleIds.map(id => ({
            id,
            shortDescription: { text: rulesMeta[id]?.docs?.description || id },
            helpUri: rulesMeta[id]?.docs?.url
          }))
        }
      },
      results: results.flatMap(result => result.messages.map(message => ({
        ruleId: message.ruleId || 'parse-error',
        level: message.severity === 2 ? 'error' : 'warning',
        message: { text: message.message },
        locations: [{
          physicalLocation: {
            artifactLocation: { uri: relative(result.filePath) },
            region: {
              startLine: message.line || 1,
              startColumn: message.column || 1,
              ...(message.endLine ? { endLine: message.endLine } : {}),
              ...(message.endColumn ? { endColumn: message.endColumn } : {})
            }
          }
        }]
      })))
    }]
  };
}

function toMarkdown(results, filesChecked) {
  const findings = results.flatMap(result => result.messages.map(message => ({ file: relative(result.filePath), ...message })));
  const errors = findings.filter(finding => finding.severity === 2).length;
  const warnings = findings.length - errors;
  const byRule = new Map();
  for (const finding of findings) byRule.set(finding.ruleId || 'parse-error', (byRule.get(finding.ruleId || 'parse-error') || 0) + 1);
  const lines = [
    '## ESLint static analysis',
    '',
    `Files analyzed: **${filesChecked}** · Errors: **${errors}** · Warnings: **${warnings}**`,
    ''
  ];
  if (findings.length === 0) {
    lines.push('No findings. ✅');
  } else {
    lines.push('| Rule | Findings |', '| --- | ---: |', ...[...byRule].sort((a, b) => b[1] - a[1]).map(([rule, count]) => `| \`${rule}\` | ${count} |`), '');
    lines.push('| Location | Severity | Rule | Message |', '| --- | --- | --- | --- |');
    for (const finding of findings) {
      lines.push(`| \`${finding.file}:${finding.line}\` | ${finding.severity === 2 ? 'error' : 'warning'} | \`${finding.ruleId}\` | ${finding.message.replace(/[\\|]/g, '\\$&')} |`);
    }
  }
  return `${lines.join('\n')}\n`;
}

async function main() {
  const eslint = new ESLint({ cwd: ROOT });
  const results = await eslint.lintFiles(['.']);
  const rulesMeta = eslint.getRulesMetaForResults(results);
  fs.mkdirSync(REPORT_DIR, { recursive: true });

  const json = await (await eslint.loadFormatter('json')).format(results);
  fs.writeFileSync(path.join(REPORT_DIR, 'eslint-report.json'), json);
  fs.writeFileSync(path.join(REPORT_DIR, 'eslint.sarif'), JSON.stringify(toSarif(results, rulesMeta, ESLint.version), null, 2));
  const markdown = toMarkdown(results, results.length);
  fs.writeFileSync(path.join(REPORT_DIR, 'eslint-report.md'), markdown);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);

  console.log((await (await eslint.loadFormatter('stylish')).format(results)) || 'ESLint: no findings.');
  console.log(`Reports written to ${relative(REPORT_DIR)}/ (eslint-report.json, eslint-report.md, eslint.sarif)`);
  const findingCount = results.reduce((sum, result) => sum + result.errorCount + result.warningCount, 0);
  if (findingCount > 0) process.exitCode = 1;
}

main().catch(error => {
  console.error(error);
  process.exitCode = 2;
});
