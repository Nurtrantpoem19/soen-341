# Sprint 4 AI usage log

Tool: Claude Code (model Claude Opus 5.5), used as the coding assistant. The
feature itself runs on Google Gemini's free tier.

> Draft written by the AI assistant from the session record. Review it, add your
> own reflection, and export it into your Sprint 4 PDF report.

---

## AI Job Matching Suggestions (job recommendations), 2026-11-30

Feature doc: `docs/sprint_4/ai-job-recommendations.md`. Acceptance criteria:
AT-22.1 to AT-22.6 in `docs/acceptance-tests.md`.

### Prompt

"Add another ai feature following the same procedures, Respect the ci and cl
pipeline and implement tests before adding the feature to follow test driven
development."

I had attached a PDF by mistake (my COMP 352 research project, not a SOEN 341
document). The AI pointed this out and did not use it.

### How the feature was chosen

- The AI read the team's Sprint 4 plan and found both planned AI features
  already existed: my resume feedback, and Qing Che Yu's job match, which scores
  one job the user picks.
- It pointed out that the plan requires TA approval for any new team-proposed
  feature, and that today (Nov 30) is the Sprint 4 due date.
- It offered four options. I chose **job recommendations**: it is the course's
  own "AI Job Matching Suggestions: recommend relevant jobs based on user
  profiles and resumes", so no extra TA approval is needed. The existing job
  match never suggests jobs, so this does not duplicate it. It is in Qing Che
  Yu's area, so I need to tell them.

### Decisions the AI made, and why

- **Candidate jobs:** only the 40 newest open jobs the user has not applied to,
  with descriptions shortened, to keep the request small and fast on the free tier.
- **No invented jobs:** jobs are numbered in the prompt, and the server drops any
  job ID it did not offer, plus duplicates, weak fits (below 40) and malformed
  items, so a hallucinated job can never appear.
- **Fresh job details:** only IDs, scores and reasons are saved; titles and
  companies are read from the database each time, so jobs closed later are hidden.
- **Reuse instead of copy:** the Gemini client, resume reading, blocked-answer
  checks and backup model were moved into shared helpers in
  `services/resume-feedback.js`, with no change in behaviour.
- **Separate URL:** `/api/job-recommendations` instead of
  `/api/jobs/recommendations`, which the existing `/api/jobs/:id` route would
  have caught first.
- **Testable frontend:** the panel follows the team's `applications.js` pattern
  (an exported `initialize…` function), so it is tested on the real page HTML
  with jsdom.

### CI pipeline

The CI has three jobs: lint (ESLint), tests on real PostgreSQL, and frontend DOM
tests. The new DOM test file was added to `npm run test:frontend` so the frontend
job runs it.

Before starting, my local setup failed lint and two tests because teammates had
added packages (ESLint, jsdom) since my last install; `npm install` fixed it and
the baseline was green (67 tests, 7 frontend tests).

### Validation

- TDD: acceptance criteria first, then 11 backend tests (6 unit, plus one API
  test with 6 acceptance cases) and 5 DOM tests, all seen failing because the
  modules did not exist.
- The shared-helper refactor was done while the 18 resume feedback tests stayed green.
- After implementation: `npm run lint` 0 errors, `npm test` 85/85,
  `npm run test:frontend` 12/12.
- Real Gemini run with a fictional sample resume, through the API and on the job
  search page: three sensible jobs (scores 90, 85, 80) with reasons citing the
  resume, in 2 to 3 seconds. Logged-out and phone-width views were also checked.

### Not yet done

- The API tests ran on pg-mem locally; CI will be the first run on real PostgreSQL.
- Tell Qing Che Yu, open the GitHub issue for Story 22, and get the pull request
  reviewed by a teammate, as the Definition of Done requires.
- Add the "AI Feature 3" column from the feature doc to the Sprint 4 plan's AI
  feature table.
- My own reflection.
