# Acceptance test traceability matrix

This matrix links every acceptance test in [acceptance-tests.md](acceptance-tests.md) to the automated tests that prove it, so the team, the TA and CI can see at a glance which acceptance criteria are met.

**How it is kept honest:** `npm run acceptance:check` ([scripts/check-acceptance-traceability.js](../../scripts/check-acceptance-traceability.js)) runs in CI and fails when

- an acceptance test ID in `acceptance-tests.md` has no row here, or a row here has no acceptance test;
- an *Automated* or *Partial* row has no evidence, or *Manual* / *Not implemented* rows list evidence;
- an evidence file does not exist, or does not contain the quoted test name (or, when no name is quoted, the test ID itself);
- a test name mentions an `AT-` ID that is not defined.

Because CI also runs every test, a green pipeline means each *Automated* row is passing on that commit.

**Status values:** *Automated*: every criterion is checked by the listed tests. *Partial*: the listed tests cover part of it; the note says what is missing or manual. *Manual*: checked by a person during the lab demo. *Not implemented*: the feature is not built yet; the test is the target.

**Evidence format:** `` `file` `` alone means the test names in that file contain the ID (e.g. `AT-13.3: Given a shared search URL, ...`). `` `file` › "name" `` points at a test whose name predates the IDs.

Acceptance tests for Story 6 (#8) and the download/preview part of Story 9 (#11) live in issues #87, #88, #89 and #90.

<!-- acceptance-summary:start -->
| Status | Acceptance tests | Share |
| --- | ---: | ---: |
| Automated | 55 | 77% |
| Partial | 9 | 13% |
| Manual | 0 | 0% |
| Not implemented | 7 | 10% |
| **Total** | **71** | |
<!-- acceptance-summary:end -->

<a id="story-1"></a>
## Story 1 (#3): Local Development Environment & Database Scaffolding

| ID | Acceptance test | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| AT-1.1 | Fresh clone starts with one command | Partial | `tests/backend/server.test.js` | Health endpoint automated; a clean clone with `docker compose up` is a manual lab check. |
| AT-1.2 | Health check reports a down database | Automated | `tests/backend/server.test.js` | — |
| AT-1.3 | Migrations are repeatable | Automated | `tests/backend/database.test.js` › "database migrations, constraints and API persistence" | — |

<a id="story-2"></a>
## Story 2 (#4): User Registration with Email and Password

| ID | Acceptance test | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| AT-2.1 | Register a new account | Automated | `tests/frontend/auth-pages.test.js`<br>`tests/backend/database.test.js` › "database migrations, constraints and API persistence" | — |
| AT-2.2 | Duplicate email is rejected | Automated | `tests/frontend/auth-pages.test.js`<br>`tests/backend/database.test.js` › "database migrations, constraints and API persistence" | — |
| AT-2.3 | Invalid input is caught before submission | Automated | `tests/frontend/auth-pages.test.js`<br>`tests/backend/auth-profile-resumes.test.js` › "validateRegistration and validateLogin check email, password, and role" | — |

<a id="story-3"></a>
## Story 3 (#5): User Authentication & Session Management

| ID | Acceptance test | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| AT-3.1 | Log in with valid credentials | Automated | `tests/frontend/auth-pages.test.js`<br>`tests/backend/auth-profile-resumes.test.js` › "acceptance: auth logout revocation, recruiter/seeker profiles, DOCX upload and resume delete" | — |
| AT-3.2 | Wrong credentials | Automated | `tests/frontend/auth-pages.test.js`<br>`tests/backend/auth-profile-resumes.test.js` › "acceptance: auth logout revocation, recruiter/seeker profiles, DOCX upload and resume delete" | — |
| AT-3.3 | Server unreachable | Automated | `tests/frontend/auth-pages.test.js` | — |

<a id="story-4"></a>
## Story 4 (#6): Secure User Logout

| ID | Acceptance test | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| AT-4.1 | Log out ends the session | Automated | `tests/frontend/home.test.js`<br>`tests/backend/auth-profile-resumes.test.js` › "acceptance: auth logout revocation, recruiter/seeker profiles, DOCX upload and resume delete" | — |
| AT-4.2 | Protected pages need a session | Partial | `tests/frontend/home.test.js`<br>`tests/frontend/profile.test.js` | Private pages show a login prompt and send no request; they do not redirect to the login page. |

<a id="story-5"></a>
## Story 5 (#7): Candidate Profile Initial Data Model & Creation

| ID | Acceptance test | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| AT-5.1 | Create a profile | Automated | `tests/frontend/profile.test.js`<br>`tests/backend/database.test.js` › "database migrations, constraints and API persistence" | — |
| AT-5.2 | Required fields | Automated | `tests/frontend/profile.test.js`<br>`tests/backend/database.test.js` › "database migrations, constraints and API persistence" | — |
| AT-5.3 | One profile per user, private to that user | Automated | `tests/backend/database.test.js` › "database migrations, constraints and API persistence" | — |
| AT-5.4 | Profile picture upload, replacement and removal | Automated | `tests/backend/profile-pictures.test.js` › "profile picture sanitizer rejects forged, corrupted, unsupported, animated, and excessive-pixel images" › "profile picture API protects accounts, persists both roles, preserves replacements on failure, and removes pictures"<br>`tests/frontend/profile-picture-ui.test.js` › "job seekers and recruiters preview, save, and reload profile pictures with initials fallback" › "cancel and failed replacement keep the saved picture; removal restores initials" › "frontend rejects unsupported and oversized files without sending uploads" | — |

<a id="story-7"></a>
## Story 7 (#9): Profile Professional Summary Section

| ID | Acceptance test | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| AT-7.1 | Add a summary | Automated | `tests/backend/auth-profile-resumes.test.js` › "validateProfile validates required fields, optional company/summary, and deduplicates skills"<br>`tests/frontend/profile.test.js` › "an existing profile is loaded into the form and updated with PUT" | — |
| AT-7.2 | Character limit | Automated | `tests/frontend/profile.test.js`<br>`tests/backend/auth-profile-resumes.test.js` › "validateProfile validates required fields, optional company/summary, and deduplicates skills" | — |
| AT-7.3 | Script is shown as text | Automated | `tests/frontend/profile.test.js` | — |

<a id="story-8"></a>
## Story 8 (#10): Resume File Upload

| ID | Acceptance test | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| AT-8.1 | Upload a PDF or DOCX | Automated | `tests/frontend/resume.test.js`<br>`tests/backend/auth-profile-resumes.test.js` › "acceptance: auth logout revocation, recruiter/seeker profiles, DOCX upload and resume delete" | The drag-and-drop gesture itself is checked manually. |
| AT-8.2 | Wrong type or too large | Automated | `tests/frontend/resume.test.js`<br>`tests/backend/database.test.js` › "database migrations, constraints and API persistence" | — |
| AT-8.3 | Login required | Automated | `tests/backend/database.test.js` › "database migrations, constraints and API persistence" | — |

<a id="story-9"></a>
## Story 9 (#11): Resume Download & Document Preview (addition)

| ID | Acceptance test | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| AT-9.3 | Stored file is missing | Automated | `tests/backend/resume-download.test.js`<br>`tests/frontend/resume.test.js` | — |
| AT-9.4 | Cannot download another user's resume | Automated | `tests/backend/resume-download.test.js`<br>`tests/backend/database.test.js` › "database migrations, constraints and API persistence" | — |

<a id="story-10"></a>
## Story 10 (#12): Resume Deletion and Replacement

| ID | Acceptance test | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| AT-10.1 | Delete needs confirmation | Automated | `tests/frontend/resume.test.js` | — |
| AT-10.2 | Replace a resume | Automated | `tests/frontend/resume.test.js`<br>`tests/backend/database.test.js` › "database migrations, constraints and API persistence" | — |
| AT-10.3 | Only the owner can delete | Automated | `tests/backend/auth-profile-resumes.test.js` › "acceptance: auth logout revocation, recruiter/seeker profiles, DOCX upload and resume delete" | — |

<a id="story-11"></a>
## Story 11 (#13): Structured Work Experience & Education History

| ID | Acceptance test | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| AT-11.1 | Add a work experience | Not implemented | — | — |
| AT-11.2 | Current role | Not implemented | — | — |
| AT-11.3 | Dates must make sense | Not implemented | — | — |
| AT-11.4 | Edit and remove | Not implemented | — | — |

<a id="story-12"></a>
## Story 12 (#14): Standardized Skills Tagging & Auto-Complete

| ID | Acceptance test | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| AT-12.1 | Auto-complete suggestions | Not implemented | — | No standard skills list or auto-complete yet. |
| AT-12.2 | Add and remove skill tags | Partial | `tests/backend/auth-profile-resumes.test.js` › "validateProfile validates required fields, optional company/summary, and deduplicates skills" | Skills are saved as a comma-separated list; tag chips are not implemented. |
| AT-12.3 | No duplicates | Partial | `tests/backend/auth-profile-resumes.test.js` › "validateProfile validates required fields, optional company/summary, and deduplicates skills" | Duplicates are removed when saving, not in the input. |

<a id="story-13"></a>
## Story 13 (#15): Job Search with Multi-Facet Filtering

| ID | Acceptance test | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| AT-13.1 | Keyword search | Automated | `tests/frontend/jobs.test.js`<br>`tests/backend/jobs.test.js` › "job search, filtering, sorting and job details" | — |
| AT-13.2 | Combine filters | Automated | `tests/frontend/jobs.test.js`<br>`tests/backend/jobs.test.js` › "job search, filtering, sorting and job details" | — |
| AT-13.3 | Shareable search | Automated | `tests/frontend/jobs.test.js` | — |
| AT-13.4 | No results and closed postings | Automated | `tests/frontend/jobs.test.js`<br>`tests/backend/jobs.test.js` › "job search, filtering, sorting and job details" | — |

<a id="story-14"></a>
## Story 14 (#16): Job Application Pipeline Tracking Board

| ID | Acceptance test | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| AT-14.1 | See applications by stage | Partial | `tests/frontend/analytics-frontend.test.js` › "AC-AN-01" | History lists each application with its status; there is no column-per-stage board. |
| AT-14.2 | Move an application | Partial | `tests/backend/database.test.js` › "database migrations, constraints and API persistence" | Status updates are automated at API level; no drag-and-drop board. |
| AT-14.3 | Invalid stage or someone else's application | Automated | `tests/backend/database.test.js` › "database migrations, constraints and API persistence" | — |

<a id="story-15"></a>
## Story 15 (#17): One-Click Quick Apply via Saved Profile

| ID | Acceptance test | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| AT-15.1 | Review before applying | Not implemented | — | No review window before applying. |
| AT-15.2 | Apply in one step | Partial | `tests/frontend/jobs.test.js`<br>`tests/backend/application-submission.test.js` › "acceptance: submitting a real job uses saved details and JWT ownership" | One-step apply works; the chosen resume is not attached. |
| AT-15.3 | Already applied | Automated | `tests/frontend/jobs.test.js`<br>`tests/backend/application-submission.test.js` › "simultaneous duplicate submissions save only one application" | The API returns `409` (the story says `400`). |
| AT-15.4 | Missing profile or resume | Not implemented | — | — |

<a id="story-16"></a>
## Story 16 (#94): Recruiter Dashboard

| ID | Acceptance test | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| AT-16.1 | Only my data | Automated | `tests/backend/recruiter.test.js` › "acceptance: a recruiter edits only their own postings"<br>`tests/backend/recruiter.test.js` › "recruiter dashboard and posting management" | — |
| AT-16.2 | Summary counts and links | Partial | `tests/frontend/recruiter.test.js` | Counts per tab and per status are shown; highlighting and click-through counts are not implemented. |
| AT-16.3 | Empty state | Automated | `tests/frontend/recruiter.test.js` | — |
| AT-16.4 | Not a recruiter | Automated | `tests/frontend/recruiter.test.js`<br>`tests/backend/recruiter.test.js` › "acceptance: only recruiters can reach recruiter routes" | — |

<a id="story-17"></a>
## Story 17 (#95): Job Posting Management

| ID | Acceptance test | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| AT-17.1 | Create a posting | Automated | `tests/frontend/recruiter.test.js`<br>`tests/backend/recruiter.test.js` › "acceptance: a recruiter creates a posting that appears in job search and on the dashboard" | — |
| AT-17.2 | Validation | Automated | `tests/frontend/recruiter.test.js`<br>`tests/backend/recruiter.test.js` › "validateJob trims valid postings and rejects invalid ones" | — |
| AT-17.3 | Edit, archive and restore | Automated | `tests/frontend/recruiter.test.js`<br>`tests/backend/recruiter.test.js` › "acceptance: archiving hides a posting from job seekers and keeps its applications" | — |
| AT-17.4 | Review applications | Automated | `tests/frontend/recruiter.test.js`<br>`tests/backend/recruiter.test.js` › "acceptance: each posting shows the applications received, with status and date filters"<br>`tests/backend/recruiter.test.js` › "acceptance: a recruiter updates the status of candidates on their own postings" | — |
| AT-17.5 | Another recruiter's posting | Automated | `tests/backend/recruiter.test.js` › "acceptance: a recruiter edits only their own postings" | — |

<a id="story-18"></a>
## Story 18 (#96): Application History & Analytics

| ID | Acceptance test | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| AT-18.1 | History and status breakdown | Automated | `tests/frontend/analytics-frontend.test.js` › "AC-AN-01" | — |
| AT-18.2 | Activity over time | Automated | `tests/frontend/analytics-frontend.test.js` › "AC-AN-02"<br>`tests/backend/application-analytics.test.js` › "analytics uses UTC months and Monday-start weeks across year boundaries" | — |
| AT-18.3 | Empty and error states | Automated | `tests/frontend/analytics-frontend.test.js` › "AC-AN-03" › "AC-AN-04" | — |
| AT-18.4 | Only my data | Automated | `tests/backend/application-analytics.test.js` › "acceptance #96: authenticated users get only their persisted application analytics" | — |

<a id="story-19"></a>
## Story 19 (#97): Notifications & Reminders

| ID | Acceptance test | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| AT-19.1 | Status change notification | Automated | `tests/backend/notifications.test.js` › "notifications persist, enforce ownership, deduplicate, and share application transactions"<br>`tests/frontend/notifications-ui.test.js` › "authenticated notification requests use Bearer auth and render safe, keyboard-accessible content" | — |
| AT-19.2 | New application notification | Automated | `tests/backend/notifications.test.js` › "notifications persist, enforce ownership, deduplicate, and share application transactions" | — |
| AT-19.3 | Interview invitation | Automated | `tests/backend/recruiter.test.js` › "acceptance: recruiter sends a real interview invitation to only the candidate"<br>`tests/frontend/recruiter.test.js`<br>`tests/frontend/profile.test.js` | — |
| AT-19.4 | Read, unread and privacy | Automated | `tests/backend/notifications.test.js` › "notifications persist, enforce ownership, deduplicate, and share application transactions"<br>`tests/frontend/notifications-ui.test.js` › "notification actions call their PATCH endpoints and refresh state" | — |
| AT-19.5 | No duplicates | Automated | `tests/backend/notifications.test.js` › "notifications persist, enforce ownership, deduplicate, and share application transactions" | — |
| AT-19.6 | Automatic reminders and interview management | Automated | `tests/backend/notification-reminders.test.js` › "interview reminders select eligible candidates, include the 24-hour boundary, and deduplicate" › "reminder worker starts immediately, runs on its interval, and waits for active work on stop"<br>`tests/backend/deadline-reminders.test.js` › "recruiters manage optional deadlines and only candidates can manage their own subscriptions" › "deadline reminders honor the opt-in, deadline window, application state, and stable dedupe key" › "simultaneous deadline reminder generation inserts one notification per candidate and job"<br>`tests/frontend/profile-interviews.test.js` › "candidate can hide and restore only past interviews, and hidden state resets on page load" | Reminders are only generated while the backend is running. |

<a id="story-20"></a>
## Story 20 (#98): AI-Assisted Resume Feedback

| ID | Acceptance test | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| AT-20.1 | Get feedback | Automated | `tests/frontend/resume.test.js`<br>`tests/backend/resume-feedback.test.js` › "acceptance: a job seeker gets general feedback on an uploaded PDF resume and it is saved" | Gemini is mocked; a live run with a real API key is a manual check. |
| AT-20.2 | Feedback is saved with the right resume | Automated | `tests/frontend/resume.test.js`<br>`tests/backend/resume-feedback.test.js` › "acceptance: the latest saved feedback is shown again later" | — |
| AT-20.3 | AI unavailable or file unreadable | Automated | `tests/frontend/resume.test.js`<br>`tests/backend/resume-feedback.test.js` › "AI failures return clear errors and save nothing" | — |
| AT-20.4 | Privacy | Automated | `tests/backend/resume-matching.test.js`<br>`tests/backend/resume-feedback.test.js` › "acceptance: only the resume owner can request or read feedback" | — |

<a id="story-21"></a>
## Story 21 (#128): AI Resume-to-Job Matching

| ID | Acceptance test | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| AT-21.1 | Match score in time | Partial | `tests/backend/resume-matching.test.js` › "AT-21.2: Given a resume and a job description, when matching, then a score and grouped matched/missing skills are returned"<br>`tests/frontend/resume.test.js` › "AT-21.2: Given a match result, when displayed, then matched and missing skills are grouped by category" | A 0–100 score is returned and shown; the route aborts after ~9.8 s, but the 10-second target is not measured by a test. |
| AT-21.2 | Matched and missing skills | Automated | `tests/backend/resume-matching.test.js`<br>`tests/frontend/resume.test.js` | — |
| AT-21.3 | Paste a job description | Automated | `tests/backend/resume-matching.test.js`<br>`tests/frontend/resume.test.js` | — |
| AT-21.4 | Input too short or unreadable | Automated | `tests/backend/resume-matching.test.js`<br>`tests/frontend/resume.test.js` | — |
