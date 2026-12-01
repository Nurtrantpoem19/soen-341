# Testing strategy

CareerConnect uses the built-in Node.js test runner (`node:test`) for every kind of test, so there is one command, one report format and one coverage tool for the whole project.

## Layout

| Folder | What is tested | How |
| --- | --- | --- |
| `tests/backend/` | Express routes, validation helpers, services, database migrations | Unit tests call pure helpers directly (e.g. `validateJob`, `categorize`). Integration and acceptance tests start the real app with `createApp()` against PostgreSQL (CI) or `pg-mem` (local default). Gemini is always replaced by a fake client. |
| `tests/frontend/` | Every script in `frontend/js/` | Each test loads the real HTML page from `frontend/` into [jsdom](https://github.com/jsdom/jsdom), runs the real page scripts, fakes `fetch`, and drives the page with DOM events (typing, clicking, submitting). |
| `tests/frontend/helpers/page.js` | Shared frontend harness | `loadPage()` loads a page, fakes network and browser-only APIs (`fetch`, `confirm`, `matchMedia`, `<dialog>`, object URLs), and records every request so tests can assert on URLs, methods, headers and bodies. |

Frontend scripts are classic browser scripts (no bundler). The harness runs them with `vm.Script` inside the jsdom window, using the real file name, so coverage is reported per file in `frontend/js/`, and top-level helper functions (for example `validateFile` in `resume.js` or `isExpiredTokenHint` in `home.js`) can be unit tested directly through `window`.

### Frontend test files

| Test file | Production code |
| --- | --- |
| `auth-pages.test.js` | `login.html` + `auth.js`, `register.html` + `register.js` |
| `home.test.js` | `index.html` + `home.js` (session-aware navigation, logout, sidebar) |
| `jobs.test.js` | `jobs.html` + `jobs.js`, `job.html` + `job-details.js` (search, filters, details, apply, AI match) |
| `profile.test.js` | `profile.html` + `profile.js` (profile create/update, resumes, interview invitations) |
| `resume.test.js` | `resume.html` + `resume.js`, `resume-feedback.js`, `resume-matching.js` |
| `recruiter.test.js` | `recruiter.html` + `recruiter.js` (postings, applicants, statuses, interviews) |
| `analytics-frontend.test.js` | `applications.html` + `applications.js`, `application-api.js` |
| `notifications-ui.test.js` | `notifications.js` |

## Acceptance tests

Acceptance tests are written as Given / When / Then scenarios in [acceptance-tests.md](acceptance-tests.md). Automated acceptance tests put the ID at the start of the test name:

```js
test('AT-13.3: Given a shared search URL, when the page opens, then the same filters are selected and searched', ...)
```

The [traceability matrix](traceability-matrix.md) maps every ID to its tests and status, and `npm run acceptance:check` verifies the mapping in CI.

## Commands

```bash
npm test                 # everything (backend + frontend)
npm run test:backend     # backend only
npm run test:frontend    # frontend only
npm run test:coverage    # everything, with a coverage table and coverage/lcov.info
npm run acceptance:check # acceptance-test traceability
npm run check            # lint + traceability + tests, the same gates as CI
```

Set `TEST_DATABASE_URL` to run the backend tests against a real PostgreSQL database, as CI does.

## Coverage gates

CI fails if line coverage drops below 85%, branch coverage below 75%, or function coverage below 85%, separately for `backend/` and `frontend/` (see `env` in [.github/workflows/ci.yml](../../.github/workflows/ci.yml)). The LCOV reports are uploaded as build artifacts on every run.

## Writing a new test

1. Put backend tests in `tests/backend/<area>.test.js` and frontend tests in `tests/frontend/<page>.test.js`.
2. For a frontend page, start from `loadPage(t, { page, scripts, fetch })` and assert on what the user sees (`page.text('#status')`) and on what was sent (`page.calls`).
3. If the test proves an acceptance test, start its name with the ID and update the traceability matrix.
4. Never call real external services: inject fakes (see `tests/backend/resume-matching.test.js`).
