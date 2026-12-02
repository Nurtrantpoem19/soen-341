# CareerConnect — Sprint 4 Summary Report

**Course:** SOEN 341 Software Process, Fall 2026  
**Sprint due date:** December 4, 2026  
**Repository:** [Nurtrantpoem19/soen-341](https://github.com/Nurtrantpoem19/soen-341)

## Sprint Objectives

Sprint 4 focused on finalizing and integrating CareerConnect’s core job-seeker and recruiter workflows, delivering at least two AI-enhanced features, and improving software quality through tests, refactoring, code review, static analysis, and CI. The sprint plan proposed 35 story points. According to our previous velocity of around 22.4 points per sprint, this final sprint will be more ambitious than the previous, but certainly doable.

## Features and Functionality Implemented

- **Authentication, profiles, and résumés:** Registration and login, authenticated profile management for job seekers and recruiters, and resume upload and management are implemented in the application.
- **Job search and listings:** Job seekers can search and filter postings and view job details. Recruiters can manage postings and review applications through the recruiter dashboard.
- **Applications and tracking:** Job seekers can submit applications and view their application history and status. The application lifecycle includes Applied, Under Review, Interview, Offered, and Rejected.
- **Notifications and interviews:** The application supports notifications for application submissions, status changes, scheduled interview invitations, automatic upcoming interview reminders, and application deadline reminders. Recruiters can configure optional application deadlines, and job seekers can subscribe to or cancel deadline reminders. The candidate interview interface also separates upcoming and past interviews and supports temporarily hiding and restoring past interviews. These features complete AT-19.6 and are documented in PR #137.
- **Application analytics:** The dashboard shows totals, current status breakdowns, and application activity with weekly/monthly grouping. Its acceptance criteria and behavior are documented in [analytics-acceptance.md](./analytics-acceptance.md).

### AI-Enhanced Features

| Feature | Purpose, inputs, and output | Validation, limitations, and privacy |
| --- | --- | --- |
| **AI résumé feedback** | A job seeker submits an uploaded PDF or DOCX, optionally with an open job posting. Gemini returns a structured overall score, summary, strengths, gaps, formatting suggestions, and optional job-match feedback. | Automated tests use a mocked Gemini client to validate request construction, output schema, malformed or blocked responses, error mapping, and persistence. Gemini free-tier limits and scanned/image-only PDF readability can affect results. Resume content is sent to Google; users are advised not to submit information they do not want shared. Missing configuration, quota/service errors, and invalid output produce explicit errors and do not save a review. See [AI résumé feedback documentation](../sprint_3/ai-resume-feedback.md). |
| **AI job matching** | For an open job, the job seeker selects their own uploaded résumé. The analysis also uses saved profile headline, location, and skills, plus the posting’s title, company, description, and requirements. Gemini returns a match score, matched skills, and missing skills; results are saved and shown on the job-details page. | API tests cover authentication, resume ownership, open-job validation, and saved results; structured AI outputs are validated by the shared feedback service. Results depend on accurate profile skills and are advisory rather than calibrated hiring predictions. The résumé and selected profile fields are sent to Gemini; name, email, and phone are not included in the matching profile context. Missing skills, inaccessible resources, and AI service failures are reported without saving a failed result. |


## Quality and Maintenance Work

- **Automated tests:** `npm test` completed locally with **67 tests passing and 0 failing** on November 30, 2026. This includes unit, API/acceptance, and frontend DOM tests. These are local results, not a claim that the latest remote GitHub Actions run passed.
- **Static analysis:** `npm run lint` completed locally with no ESLint findings. ESLint is included in CI alongside the PostgreSQL-backed test job and a dedicated frontend test job.
- **Repairs and refactoring:** The static-analysis report documents ten initial ESLint errors and their repairs, including duplicate frontend declarations, an undefined reference, dropped error causes, and unused variables. Authentication, profile, and resume code was separated into middleware and route modules. Frontend rendering uses text-safe APIs, and dashboard request versions prevent stale responses from replacing newer selections.
- **Public asset serving:** Express serves only the public `frontend/` directory and the explicit homepage route. The AC-AN-07 test verifies repository files such as `.env`, `server.js`, and `package.json` remain inaccessible.
- **Code review:** Sprint work was delivered through GitHub pull requests, including #123 and #127. PR #127 includes documented review follow-up. The analytics execution record still marks peer review and final remote checks as pending; verify current GitHub approvals and checks before treating every review/CI criterion as complete.

Detailed static-analysis findings and implementation references are in [static-analysis-report.md](./static-analysis-report.md).

## Team Innovation and Original Features

CareerConnect combines job-search and recruiter workflows with two different uses of generative AI: actionable résumé coaching and job-specific fit analysis using both résumé content and saved profile skills. Both features use structured outputs, surface failure states, and disclose that résumé/profile data is sent to Gemini. The system’s application analytics and interview notifications complement these features by helping users track the progress of their job search.

## Challenges and Resolutions

- **Static-analysis findings in legacy and merged code:** ESLint exposed duplicate declarations, an undefined variable, and maintainability issues. The team documented and repaired the findings; see the linked static-analysis report and commit references there.
- **Frontend and backend integration:** The analytics dashboard needed public asset serving without exposing repository files. Express was configured to serve the frontend directory and homepage explicitly, with a regression test for private paths.
- **Asynchronous dashboard updates:** Overlapping analytics requests could otherwise display an older response after a newer selection. Request-version checks and an acceptance test ensure the latest selection remains visible.
- **AI provider availability and privacy:** Gemini free-tier quota and overload can interrupt analysis. The service uses a backup model for eligible failures and returns clear errors without persisting unsuccessful analyses. The UI discloses external processing and advises users to avoid sharing unwanted personal details.

## Team Contributions


| Team member | Sprint 4 contribution area |
| --- | --- |
| **Jack Wu** | Authentication, profiles, résumé finalization, job search, and ESLint/static-analysis work. The repository records PRs #123 and #127 and includes a Sprint 4 AI usage report. |
| **Michael Theodore** | Application tracking and analytics, frontend acceptance tests, and CI work. Analytics implementation and local validation are documented in [Sprint 4 analytics work](../../AI_Log/Michael%20Theodore/Sprint4_analytics.md). |
| **Lounis Benhamouche** | AI résumé feedback refinement and validation. |
| **Qing Che Yu** | AI job-matching suggestions and GitHub board/story coordination. |
| **Ahmed Yacine Meziani** | Notifications, interview invitations, and reminder work. |
| **Aymane Mekkaoui** | Recruiter dashboard, database migrations, and repository organization. |


## Repository Reference and Evidence

The project is available at [https://github.com/Nurtrantpoem19/soen-341](https://github.com/Nurtrantpoem19/soen-341). Supporting sprint artifacts include:

- [Sprint 4 static-analysis report](./static-analysis-report.md)
- [Analytics acceptance criteria and local results](./analytics-acceptance.md)
- [Analytics maintenance and static-analysis notes](./analytics-static-analysis.md)
- [AI résumé feedback documentation](../sprint_3/ai-resume-feedback.md)
- [Sprint 4 plan](./Sprint%204%20Plan%20%E2%80%94%20CareerConnect.docx)

