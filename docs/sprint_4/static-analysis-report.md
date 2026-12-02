# Sprint 4 Static Analysis & Maintenance Report

## Tool Setup & CI Integration

| Tool | What it finds | Where it runs | Report |
| --- | --- | --- | --- |
| **ESLint** (`eslint`, `@eslint/js`, `globals`), configured in [eslint.config.js](../../eslint.config.js) | Bugs, code smells, maintainability and basic security issues | `npm run lint` locally; `static-analysis` job in [.github/workflows/ci.yml](../../.github/workflows/ci.yml) on every push to `main` and every pull request | `npm run lint:report` writes `reports/eslint-report.json`, `reports/eslint-report.md` and `reports/eslint.sarif`. CI uploads them as the `eslint-report-<commit>` artifact, prints the summary on the run page, and uploads the SARIF file to **Security → Code scanning**, where each finding is linked to the commit that introduced or fixed it. |
| **GitHub CodeQL** (`security-and-quality` queries) | Vulnerabilities (injection, SSRF, XSS, path traversal) and quality issues | [.github/workflows/codeql.yml](../../.github/workflows/codeql.yml) on pushes and PRs to `main`, and weekly | **Security → Code scanning** |
| **npm audit** | Known-vulnerable production dependencies | `dependency-audit` job in CI (`--audit-level=high`) | CI log |

The lint job uses `--max-warnings 0`: any error **or warning** fails the build, so new findings cannot be merged.

**Rules enabled:** the `@eslint/js` recommended set plus bug rules (`eqeqeq`, `array-callback-return`, `no-promise-executor-return`, `no-self-compare`, `no-template-curly-in-string`, `no-unmodified-loop-condition`, `no-unreachable-loop`, `no-unused-vars` including unused `catch` bindings), security rules (`no-eval`, `no-implied-eval`, `no-new-func`, `no-throw-literal`, `no-script-url` in the browser), code-smell rules (`no-var`, `prefer-const`, `no-shadow`, `no-else-return`, `no-lonely-if`, `no-useless-concat`, `no-useless-return`, `object-shorthand`, `no-console` in the browser) and maintainability thresholds (`complexity` ≤ 25, `max-depth` ≤ 4, `max-params` ≤ 5, `max-nested-callbacks` ≤ 4).

---

## Issues Identified & Repaired

### 1. Issues caught during the auth/profile cleanup (commit `dd4f6f3`)

| File | Issue | Category | Fix |
| --- | --- | --- | --- |
| `server.js` | Duplicate `authenticateUser` function declaration and duplicate empty `POST /api/auth/login` route stub | Bug / Dead code | Removed duplicate definitions and moved auth middleware to `middleware/auth.js` and routes to `routes/auth.js`. |
| `server.js` | Unused `demoUser` middleware left over from Sprint 1 | Dead code / Security smell | Removed `demoUser` and cleaned up `DEMO_AUTH` from `.env.example`. |
| `frontend/profile.html` | Three duplicated `Skills` inputs with identical `id="skills"` attributes | Bug / Invalid HTML | Removed the two duplicate input blocks and kept one valid `#skills` field. |
| `test/database.test.js` | Unused duplicate `authenticateUser` function pasted at the bottom of the file | Dead code | Removed unused function. |

### 2. Issues flagged by initial `npm run lint` scan (commit `ac998be`)

Initial ESLint run reported **10 real errors** (plus false positives on object rest-destructuring and `t.after` variable declarations, which were resolved in `eslint.config.js` via `ignoreRestSiblings` and `ignoreReadBeforeAssign`):

| File & Line | Rule | Category | What was wrong | Fix |
| --- | --- | --- | --- | --- |
| `frontend/js/job-details.js:146` | `no-undef` | Bug | Unreachable/broken recursive call `loadMatchData(job.id)` referencing undefined `job` inside a duplicate function block from a previous merge. | Removed the duplicate lines 106–147, keeping the complete implementation below it. |
| `frontend/js/job-details.js:149,154,176` | `no-redeclare` | Bug / Code smell | `setMatchStatus`, `renderMatch`, and `loadMatchData` were declared twice in the same file. | Removed the duplicate block (lines 106–147). |
| `frontend/js/notifications.js:95,108` | `preserve-caught-error` | Maintainability | Re-throwing `new Error(...)` inside `catch (error)` dropped the original cause. | Passed `{ cause: error }` when throwing. |
| `frontend/js/recruiter.js:68` | `preserve-caught-error` | Maintainability | Re-throwing `new Error(...)` inside `catch (error)` dropped the original cause. | Passed `{ cause: error }` when throwing. |
| `services/notifications.js:56` | `preserve-caught-error` | Maintainability | Re-throwing `new TypeError(...)` inside `catch (error)` dropped the original URL parsing error. | Passed `{ cause: error }` when throwing. |
| `server.js:173` | `no-unused-vars` | Code smell | Express error middleware had unused `next` parameter. | Renamed to `_next` so Express still recognizes the 4-arg error handler while satisfying ESLint. |
| `test/database.test.js:134,242` | `no-unused-vars` | Dead code | Unused `uploadedResumeId`, `path`, and `resumeDirectory` variables. | Removed unused declarations. |

### 3. Maintenance fixes during Job Search & Listings cleanup (branch `feature/sprint4-job-search`)

| File | Issue | Category | Fix |
| --- | --- | --- | --- |
| `frontend/job.html` | Duplicate `Resume and skills match` card with repeated element IDs (`#match-form`, `#match-resume`, etc.) | Bug / Invalid HTML | Removed duplicate card block so all IDs are unique. |
| `frontend/css/jobs.css` | Duplicate `.match-*` CSS block (lines 423–435) | Code smell / Duplication | Removed duplicate block. |
| `frontend/js/jobs.js` | Used `innerHTML` to render "View details" link arrow | Maintainability / Security hygiene | Replaced with `document.createTextNode` and `document.createElement`. |

### 4. Repository cleanup & refactoring (branch `refactor/sprint4-repo-cleanup`)

| File | Issue | Category | Fix |
| --- | --- | --- | --- |
| `server.js` | Remaining inline `/api/applications*` routes and `validateApplication` helper | Maintainability / Organization | Extracted into `routes/applications.js` and added unit tests in `test/applications-unit.test.js`. |
| `.gitignore` | `.DS_Store` not ignored for future macOS commits | Repository organization | Added `.DS_Store` to `.gitignore`. |
| `README.md` | Outdated Sprint 1 status notes (`DEMO_AUTH`, pending login/AI) | Documentation | Updated to reflect Sprint 4 features, structure, and lint/test commands. |

---

### 5. Stricter rule set, dead code and test-driven bug fixes (branch `chore/sprint4-quality-tests-ci`)

Turning on the stricter rule set above reported **68 findings** (64 errors, 4 warnings) across 25 files:

| Rule | Findings | Category | Resolution |
| --- | ---: | --- | --- |
| `no-unused-vars` (unused `catch (error)` bindings) | 20 | Code smell | Replaced with optional catch binding `catch {` in `frontend/js/home.js`, `job-details.js`, `jobs.js`, `notifications.js`, `profile.js`, `register.js`, `resume-feedback.js`; the backend one disappeared in the refactor below. |
| `complexity` | 2 | Maintainability | `validateInterviewInvitation` (complexity 28) split into `parseFutureDateTime`, `optionalText` and `isSafeMeetingLink` in `backend/routes/recruiters.js`; `createNotification` (26) now uses `isInternalPath` in `backend/services/notifications.js`. Existing unit tests passed unchanged. |
| `object-shorthand` | 5 | Code style | `{ email: email }` → `{ email }` in `auth.js`, `register.js`, `recruiter.js`. |
| `no-shadow` | 2 | Maintainability | Renamed shadowing `client` / `response` variables in two backend tests. |
| `no-promise-executor-return` | 37 | False positive in tests | All in the `new Promise(resolve => server.close(resolve))` idiom; rule disabled for `tests/**` only. |
| `no-alert` | 2 | Accepted | `window.confirm` before deleting/replacing a resume is the confirmation dialog required by AT-10.1; rule not enabled. |

Other maintenance in the same branch:

| File | Issue | Category | Fix |
| --- | --- | --- | --- |
| `routes/recruiter.js` | 189-line older copy of `routes/recruiters.js` that nothing imported | Dead code / Duplication | Deleted. |
| `backend/routes/resume-matching.js` | Invalid or private job URLs returned **500** instead of 400, because the status-coded error escaped to the generic error handler; unreachable URLs also returned 500 | Bug (found by the new unit tests) | Outer `catch` now returns the error's own status; fetch failures return 422 with "paste the description instead". |
| `backend/routes/resume-matching.js` | SSRF filter did not block `0.0.0.0`, link-local `169.254.x.x` (cloud metadata) or IPv6 private ranges | Security vulnerability | Added to the `PRIVATE_HOST` pattern, covered by a test. |
| `backend/routes/resumes.js` | Downloading a resume whose stored file was deleted returned a generic **500** (AT-9.3) | Bug | Returns 404 "This resume file is no longer available. Please upload it again." |
| `frontend/js/auth.js` | When the server was unreachable, the login page showed the browser's raw "Failed to fetch" text (AT-3.3) | Bug / UX | Network failures now show "Unable to connect to the server. Please try again." |
| `frontend/resume.html` | AI feedback was not labelled as AI-assisted suggestions (AT-20.1, AI privacy/limitations) | Requirement gap | Added a disclaimer under the feedback result. |
| Repository | `.DS_Store` files committed in three folders | Repository hygiene | Removed from git (already in `.gitignore`). |

### 6. CodeQL findings on PR #138

The first CodeQL run (new `codeql.yml` workflow) reported 2 alerts, which were fixed in the same pull request:

| Alert | File | Category | Fix |
| --- | --- | --- | --- |
| [#1 Server-side request forgery](https://github.com/Nurtrantpoem19/soen-341/security/code-scanning/1) | `backend/routes/resume-matching.js` | Security vulnerability | The hostname regex could be bypassed by a public domain that resolves to a private address. URL fetching moved to `backend/services/public-fetch.js`, which checks every resolved IP address in the socket `lookup` hook (so DNS rebinding is also blocked), checks IP literals directly (`http://2130706433/`, `http://[::ffff:7f00:1]/`), does not follow redirects, and caps the body at 1 MB. Covered by `tests/backend/public-fetch.test.js`. |
| [#2 Incomplete string escaping](https://github.com/Nurtrantpoem19/soen-341/security/code-scanning/2) | `scripts/lint-report.js` | Bug | Markdown table cells now escape backslashes as well as `\|` (`replace(/[\\|]/g, '\\$&')`). |

The second CodeQL run reported two more alerts:

| Alert | File | Category | Resolution |
| --- | --- | --- | --- |
| [#3 Missing rate limiting](https://github.com/Nurtrantpoem19/soen-341/security/code-scanning/3) | `backend/routes/resumes.js` | Security (denial of service) | Added `express-rate-limit` through `backend/middleware/rate-limit.js`: 120 requests per minute per client on every resume route (they read and write files), and 20 per minute on `POST /api/resume-matches` (external fetch + AI call). Tests check the `429` response. |
| [#4 Server-side request forgery](https://github.com/Nurtrantpoem19/soen-341/security/code-scanning/4) | `backend/services/public-fetch.js` | Accepted risk (pending team decision) | The feature's purpose is to fetch a URL the user gives, so the request URL is always user-controlled and CodeQL keeps reporting it. It is mitigated by the IP checks above plus rate limiting; the alert should be dismissed as "won't fix / mitigated" in Code Scanning if the team keeps URL import. |

A reviewer also noted that `res.download` sets an attachment header before opening the file; `backend/routes/resumes.js` now checks the file exists first (AT-9.3), and the test asserts no `Content-Disposition` header on the 404.

## Verification

After applying all fixes:

- `npm run lint` → **0 errors, 0 warnings** (57 files)
- `npm run acceptance:check` → every acceptance test traced (70 IDs)
- `npm test` → all backend and frontend tests passing; `npm run test:coverage` ≈ 92% lines for both `backend/` and `frontend/`
- `npm audit --omit=dev` → 0 vulnerabilities

Historical tables above keep the file paths from the time of each fix; the backend has since moved to `backend/` and tests to `tests/`.
