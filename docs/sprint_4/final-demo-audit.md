# Final demo audit and application lifecycle evidence

## Scope

Base: main at `c2f74c5`, including merged resume matching and repository reorganization (PRs 129 and 135). This branch completes Michael's assigned applications/history, analytics validation and tests/CI work. It does not merge outstanding teammate PRs or change database schemas.

## Fixes and maintenance

- `513002e` blocks the legacy candidate status PATCH endpoint and stops the launcher from serving the entire repository through Python. Authenticated candidates get 403; missing sessions get 401. Only the owning recruiter route changes hiring status and sends its transactional notification.
- `d37656c` integrates current main and carries the permission fix into `routes/applications.js`, preserving the team's route extraction and resume-matching integration.
- `test/application-lifecycle.test.js` follows real registered accounts, a real posting and a frontend application submission through all five statuses. Production dashboard HTML and scripts read the actual HTTP API and persisted records, rather than mocked analytics responses.
- `npm run test:frontend` now includes notification UI tests as well as dashboard tests. `npm run test:lifecycle` provides a focused integration check. The existing CI PostgreSQL job runs it automatically through `npm test`.
- Story 14 acceptance criteria now match recruiter-controlled hiring decisions. The UI is a filterable application history, not a drag-and-drop board or a stored transition timeline.

## Executed validation

Full suite: **79 passed, 0 failed** on both pg-mem and a separate PostgreSQL test database. Frontend command: **14 passed, 0 failed**. ESLint: **0 errors or warnings**. These are local results; remote CI and independent approval must be checked on the published revision.

| Given / When / Then | Evidence | Result |
| --- | --- | --- |
| Given a public posting, when a candidate submits through the job page, then confirmation appears, one application is saved, duplicates are refused and the recruiter is notified. | application-lifecycle.test.js | Passed |
| Given an owned application, when its recruiter sets each of the five statuses, then history, dashboard totals and notifications agree. Repeating a status creates no duplicate notice. | application-lifecycle.test.js | Passed |
| Given another account, when it reads or mutates private application data, then ownership checks prevent access and unauthorized status changes. | application-lifecycle.test.js | Passed |
| Given an invitation, when the candidate checks the account, then the persisted interview and notification are available only to that candidate. | application-lifecycle.test.js | Passed |
| Given an archived posting and a restarted server, when history reloads, then the prior application remains while new submissions to the closed posting are refused. | application-lifecycle.test.js | Passed |
| Given logout, when the old token reloads the dashboard, then the API returns 401 and private content is hidden. | application-lifecycle.test.js | Passed |
| Given Express, when public pages and private repository paths are requested, then public pages load while .env, server.js and package.json return 404. | analytics-frontend.test.js AC-AN-07 | Passed |

Manual local browser check: signed in with synthetic candidate and recruiter accounts; searched for the demo posting, submitted an application, updated it to Interview, sent an invitation, verified notification content and the profile schedule, and checked weekly analytics and the Interview history filter. The dashboard showed one total application and one Interview. Chrome disconnected midway; the remaining checks succeeded in the in-app browser. No live Gemini calls were made.

## Team items still outside this branch

- Yacine owns deadline/upcoming-interview reminders. No delivery scheduler was found on this main revision; an invitation notification is not a future reminder.
- Gemini setup and live-output validation are deferred at Michael's request. Mocked AI tests validate integration and failures, not real output relevance.
- Review outstanding PRs separately, including missing-resume-file handling (#136), reports (#134), recommendations (#133) and database work (#103). Those changes are not covered as merged code here.
- Jack is Michael's assigned reviewer. Obtain independent review and verify Actions on the submitted head before merging. Local success does not imply approval or green remote CI.
- Final reports, personal logs, board/Wiki state and confirmed minutes remain team tasks. The untracked local minutes draft is not included as an approved meeting record.

The applications/analytics demonstration is verified on this branch. This is not a claim that every outstanding team feature or submission requirement is complete.
