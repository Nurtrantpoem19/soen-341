# CareerConnect acceptance tests (XP story cards)

In XP every user story card needs customer-readable acceptance tests that say when the story is done. The task lists in issues #3–#17 describe how to build each story, not how to accept it, and the criteria in #94–#98 and #128 are mostly not written as testable scenarios. This file adds Given / When / Then acceptance tests for every story issue that does not have them yet.

Stories that already have acceptance test issues are not repeated:

- #8 Story 6, View and Edit Candidate Profile: #87, #88
- #11 Story 9, Resume Download & Preview: #89, #90 (one error-handling scenario is added below)

**Status** says where the test is automated today. "Manual" means a person runs it in the browser. "Not implemented" means the story itself is not built yet, so the test is the target for when it is.

---

## Story 1 (#3): Local Development Environment & Database Scaffolding

**AT-1.1: Fresh clone starts with one command**
Given a developer has cloned the repository and copied `.env.example` to `.env`,
When they run `docker compose up` and then `npm run db:migrate`,
Then the database, backend and frontend start without manual edits
And `GET /api/health` returns `200` with `{ "status": "ok", "database": "connected" }`.

**AT-1.2: Health check reports a down database**
Given the backend is running but the database is stopped,
When `GET /api/health` is called,
Then it returns `503` with `{ "status": "unavailable" }` and no internal error details.

**AT-1.3: Migrations are repeatable**
Given migrations have already been applied,
When `npm run db:migrate` is run a second time,
Then it completes without errors and no data is lost.

Status: AT-1.3 is covered by `test/database.test.js`. AT-1.1 and AT-1.2 are manual.

## Story 2 (#4): User Registration with Email and Password

**AT-2.1: Register a new account**
Given a visitor is on the registration page,
When they enter a new valid email and a password of at least 8 characters and submit,
Then their account is created and they can log in with those credentials
And the password is not stored in plain text.

**AT-2.2: Duplicate email is rejected**
Given an account already exists for `sam@example.com`,
When a visitor registers again with `sam@example.com`,
Then registration fails with a "this email is already registered" message (`409`)
And no second account is created.

**AT-2.3: Invalid input is caught before submission**
Given a visitor is on the registration page,
When they enter a malformed email or a password shorter than 8 characters,
Then the form shows which field is invalid and does not create an account.

Status: automated in `test/auth-profile-resumes.test.js` and `test/database.test.js` (API). Form messages are manual.

## Story 3 (#5): User Authentication & Session Management

**AT-3.1: Log in with valid credentials**
Given a registered user is on the login page,
When they enter their correct email and password,
Then they are taken to their home page (recruiters to the recruiter dashboard)
And they stay logged in while moving between pages and after a page refresh.

**AT-3.2: Wrong credentials**
Given a registered user is on the login page,
When they enter a wrong password or an unknown email,
Then they see one generic "invalid email or password" message that does not reveal which part was wrong
And they are not logged in.

**AT-3.3: Server unreachable**
Given the backend is not reachable,
When a user submits the login form,
Then they see a clear message that the server could not be reached, not a blank page.

Status: AT-3.1 and AT-3.2 automated at API level in `test/auth-profile-resumes.test.js`. UI messages are manual.

## Story 4 (#6): Secure User Logout

**AT-4.1: Log out ends the session**
Given a logged-in user,
When they click Log out in the navigation bar,
Then they are returned to the login page
And reusing their old token on any protected API returns `401`.

**AT-4.2: Protected pages need a session**
Given a user is not logged in (or has just logged out),
When they open a protected page such as My Profile or My Applications,
Then they are sent to the login page and no private data is shown.

Status: AT-4.1 token revocation automated in `test/auth-profile-resumes.test.js` ("auth logout revocation"). Redirects are manual.

## Story 5 (#7): Candidate Profile Initial Data Model & Creation

**AT-5.1: Create a profile**
Given a newly registered job seeker with no profile,
When they fill in first name, last name, phone, location and headline and submit,
Then the profile is saved to their account and shown on My Profile.

**AT-5.2: Required fields**
Given a job seeker is on the profile setup form,
When they leave a required field blank and submit,
Then the form shows which field is missing and nothing is saved (`400`).

**AT-5.3: One profile per user, private to that user**
Given user A already has a profile,
When user A tries to create a second profile, or user B requests user A's profile,
Then the duplicate is refused (`409`) and user B never sees user A's data.

**AT-5.4: Profile picture upload, replacement and removal**
Given an authenticated job seeker or recruiter,
When they choose a JPEG, PNG, or WebP image no larger than 2 MiB from the circular avatar,
Then they can preview it before saving and the saved picture persists after refresh and a new login
And the avatar shows their initials when no picture is saved.

When they replace or remove their picture,
Then only their own picture changes, and a failed replacement leaves the saved picture unchanged.

And unauthenticated requests, forged or corrupted images, animated images, unsupported formats, and oversized uploads are rejected.

Status: automated in `test/profile-pictures.test.js` and `test/profile-picture-ui.test.js`.

## Story 7 (#9): Profile Professional Summary Section

**AT-7.1: Add a summary**
Given a logged-in job seeker on My Profile,
When they write a professional summary and save,
Then the summary is shown on their profile after a page refresh.

**AT-7.2: Character limit**
Given a job seeker is typing a summary,
When the text approaches 2,000 characters,
Then a live counter shows the remaining characters
And a summary over 2,000 characters cannot be saved (`400`).

**AT-7.3: Script is shown as text**
Given a job seeker saves a summary containing `<script>alert(1)</script>`,
When their profile is displayed,
Then the text is shown literally and no script runs.

Status: AT-7.1 and AT-7.2 limits automated in `test/auth-profile-resumes.test.js` (`validateProfile`). Counter and AT-7.3 are manual.

## Story 8 (#10): Resume File Upload

**AT-8.1: Upload a PDF or DOCX**
Given a logged-in job seeker on the Resume page,
When they drag in or choose a PDF or DOCX file of 5 MB or less,
Then the upload succeeds and the resume appears in their list with its name, size and upload date.

**AT-8.2: Wrong type or too large**
Given a logged-in job seeker on the Resume page,
When they choose a `.png` file, or a PDF larger than 5 MB,
Then the upload is refused with a message naming the problem (type or size)
And nothing is added to their resume list.

**AT-8.3: Login required**
Given a visitor who is not logged in,
When they try to upload a resume,
Then the request is refused (`401`) and no file is stored.

Status: automated in `test/auth-profile-resumes.test.js` ("DOCX upload") and `test/database.test.js`. Drag and drop is manual.

## Story 9 (#11): Resume Download & Document Preview (addition)

Download and preview already have #89 and #90. Missing: the error state from the story's third criterion.

**AT-9.3: Stored file is missing**
Given a job seeker's resume record exists but its file was removed from storage,
When they click Download or Preview,
Then they see a message that the file is unavailable and can upload it again
And the page does not crash or download an empty file.

**AT-9.4: Cannot download another user's resume**
Given user B knows the ID of user A's resume,
When user B requests `GET /api/resumes/:id/download` for it,
Then the request is refused (`404`) and no file content is returned.

Status: AT-9.4 automated in `test/database.test.js`. AT-9.3 is manual.

## Story 10 (#12): Resume Deletion and Replacement

**AT-10.1: Delete needs confirmation**
Given a job seeker has an uploaded resume,
When they click Delete,
Then a confirmation dialog appears
And choosing Cancel keeps the resume, while choosing Confirm removes it from the list and from storage.

**AT-10.2: Replace a resume**
Given a job seeker has an uploaded resume,
When they choose Replace and upload a valid new file,
Then the new file is shown in place of the old one
And downloading it returns the new file, not the old one.

**AT-10.3: Only the owner can delete**
Given user B knows the ID of user A's resume,
When user B tries to delete or replace it,
Then the request is refused (`404`) and user A's resume is unchanged.

Status: automated in `test/auth-profile-resumes.test.js` ("resume delete"). The confirmation dialog is manual.

## Story 11 (#13): Structured Work Experience & Education History

**AT-11.1: Add a work experience**
Given a logged-in job seeker on My Profile,
When they add a job with title, company, start date and end date and save,
Then it appears in their experience list, newest first, and stays after a refresh.

**AT-11.2: Current role**
Given a job seeker is adding a work experience,
When they tick "I currently work here",
Then the end-date field is disabled and the entry shows "Present".

**AT-11.3: Dates must make sense**
Given a job seeker is adding an experience or education entry,
When the end date is before the start date,
Then the entry is not saved and the form explains the date problem.

**AT-11.4: Edit and remove**
Given a job seeker has an education entry,
When they edit it or delete it,
Then the list shows the change after a refresh, and no other user's entries are affected.

Status: not implemented.

## Story 12 (#14): Standardized Skills Tagging & Auto-Complete

**AT-12.1: Auto-complete suggestions**
Given a job seeker is on the skills field of their profile,
When they type "jav",
Then suggestions such as "Java" and "JavaScript" from the standard skills list appear quickly.

**AT-12.2: Add and remove skill tags**
Given a job seeker selects "JavaScript" from the suggestions,
When they save their profile,
Then "JavaScript" is shown as a tag on their profile
And clicking the tag's remove button and saving removes it.

**AT-12.3: No duplicates**
Given "JavaScript" is already one of the job seeker's skills,
When they select "JavaScript" again,
Then it is not added a second time.

Status: partial. Profile skills are saved and deduplicated (`test/auth-profile-resumes.test.js`, `validateProfile`). A standard skills list and auto-complete are not implemented.

## Story 13 (#15): Job Search with Multi-Facet Filtering

**AT-13.1: Keyword search**
Given open postings titled "Backend Developer" and "Marketing Intern",
When a job seeker searches for "developer",
Then "Backend Developer" is listed and "Marketing Intern" is not.

**AT-13.2: Combine filters**
Given open postings in different locations and employment types,
When a job seeker filters by location "Montreal" and type "Internship",
Then only open Montreal internships are listed.

**AT-13.3: Shareable search**
Given a job seeker has applied a keyword and filters,
When they copy the page URL and open it in a new tab,
Then the same filters are selected and the same results are shown.

**AT-13.4: No results and closed postings**
Given no open posting matches the search, or a matching posting has been archived,
When the job seeker searches,
Then a "no jobs found" message is shown and archived postings never appear.

Status: AT-13.1, AT-13.2 and AT-13.4 automated in `test/jobs.test.js`. AT-13.3 is manual. Note: the Remote/On-site toggle in the story is not implemented; filters today are keyword, location, category, employment type and sort.

## Story 14 (#16): Job Application Pipeline Tracking Board

**AT-14.1: See applications by stage**
Given a job seeker has applications in different stages,
When they open My Applications,
Then each application is shown under its current stage with the job title, company and the date of its last change.

**AT-14.2: Move an application**
Given an application is in "Applied",
When the job seeker moves it to "Interview",
Then it appears under "Interview" with an updated date, and stays there after a refresh.

**AT-14.3: Invalid stage or someone else's application**
Given a job seeker,
When they set an application to a status that does not exist, or change an application that belongs to another user,
Then the change is refused (`400` or `404`) and nothing is updated.

Status: AT-14.2 and AT-14.3 automated at API level in `test/database.test.js`. The board view is manual. Note: implemented stages are Applied, Under Review, Interview, Offered, Rejected (the story says Screening and Offer). Transition rules between stages are not enforced.

## Story 15 (#17): One-Click Quick Apply via Saved Profile

**AT-15.1: Review before applying**
Given a logged-in job seeker with a saved profile and at least one resume,
When they click Quick Apply on an open posting,
Then a review window shows their saved contact details and lets them pick one of their resumes.

**AT-15.2: Apply in one step**
Given the Quick Apply review window is open,
When the job seeker confirms,
Then an application is created with their profile details and chosen resume
And it appears in My Applications as "Applied".

**AT-15.3: Already applied**
Given the job seeker has already applied to this posting,
When they click Quick Apply again,
Then they see "You have already applied for this job" and no second application is created.

**AT-15.4: Missing profile or resume**
Given a job seeker has no profile or no resume,
When they click Quick Apply,
Then they are told what is missing and given a link to add it.

Status: partial. Applying to an open posting and the duplicate check are automated in `test/application-submission.test.js` (the API returns `409`, not the `400` in the story). Profile and resume bundling and the review window are not implemented.

## Story 16 (#94): Recruiter Dashboard

**AT-16.1: Only my data**
Given recruiters A and B each have postings and applications,
When recruiter A opens the dashboard,
Then counts and lists include only recruiter A's postings and their applications.

**AT-16.2: Summary counts and links**
Given recruiter A has 2 active, 1 draft and 1 archived posting and 3 applications in "Applied",
When they open the dashboard,
Then it shows those counts, highlights the 3 applications needing review
And clicking a count opens the matching postings or applications list.

**AT-16.3: Empty state**
Given a new recruiter with no postings,
When they open the dashboard,
Then they see a message explaining there are no postings yet and a button to create one.

**AT-16.4: Not a recruiter**
Given a logged-in job seeker,
When they open the recruiter dashboard or call a recruiter API,
Then access is refused (`403`) and no recruiter data is shown.

Status: AT-16.1 and AT-16.4 automated in `test/recruiter.test.js`. AT-16.2 and AT-16.3 are manual. Note: draft postings are not implemented.

## Story 17 (#95): Job Posting Management

**AT-17.1: Create a posting**
Given a logged-in recruiter,
When they fill in all required fields and save a new posting,
Then it appears on their dashboard and in public job search.

**AT-17.2: Validation**
Given a recruiter is creating a posting,
When they leave the title empty or choose an unsupported employment type,
Then the form shows what is wrong and the posting is not saved.

**AT-17.3: Edit, archive and restore**
Given a recruiter has an active posting,
When they edit it, then archive it and confirm,
Then the edit is visible after refresh, the posting is marked archived and disappears from job search
And restoring it makes it searchable again with its applications kept.

**AT-17.4: Review applications**
Given a posting has applications in different statuses and dates,
When the recruiter filters by status "Applied" and a date range, opens a candidate and sets the status to "Interview",
Then only matching applications are listed and the candidate's status is saved as "Interview".

**AT-17.5: Another recruiter's posting**
Given recruiter B knows the ID of recruiter A's posting,
When recruiter B tries to view, edit or archive it or its applications,
Then the request is refused (`404`) and no candidate data is exposed.

Status: automated in `test/recruiter.test.js` and `test/jobs.test.js` ("recruiter postings appear, update, and disappear").

## Story 18 (#96): Application History & Analytics

Already written and automated as AC-AN-01 to AC-AN-09 in `docs/sprint_4/analytics-acceptance.md`. The main ones, for the issue:

**AT-18.1: History and status breakdown**
Given a job seeker has saved applications,
When they open My Applications,
Then they see every application with its current status, the total, and a count for each status.

**AT-18.2: Activity over time**
Given applications submitted in different weeks and months,
When the job seeker switches between weekly and monthly view,
Then the activity chart shows the number submitted in each period.

**AT-18.3: Empty and error states**
Given a job seeker with no applications, or a failed request,
When they open the dashboard,
Then they see zero totals with a helpful message, or an error with a Refresh button that reloads the data.

**AT-18.4: Only my data**
Given two job seekers with applications,
When one opens analytics, even with another user's ID in the request,
Then only their own applications are counted.

Status: automated in `test/analytics-frontend.test.js` and `test/application-analytics.test.js`.

## Story 19 (#97): Notifications & Reminders

**AT-19.1: Status change notification**
Given a job seeker has applied to a posting,
When the recruiter changes the application status to "Interview",
Then the job seeker's bell shows one new unread notification with the job, the new status and the time.

**AT-19.2: New application notification**
Given a recruiter owns an open posting,
When a job seeker applies to it,
Then the recruiter receives a "new application" notification linking to that application.

**AT-19.3: Interview invitation**
Given a recruiter sends an interview invitation for a future date and time,
When the job seeker opens notifications,
Then they see the invitation with its date, time and details, and can open it from the notification.

**AT-19.4: Read, unread and privacy**
Given a user has unread notifications,
When they mark one as read, or mark all as read,
Then the unread count updates
And no user can read or change another user's notifications.

**AT-19.5: No duplicates**
Given a recruiter sets an application to a status it already has,
When the change is saved,
Then no new notification is created.

**AT-19.6: Automatic reminders and interview management**
Given a job seeker has an upcoming interview or opts in to reminders for an open job with a future application deadline,
When the interview is within 24 hours or the application deadline is within 24 hours,
Then the reminder worker generates an appropriate unread notification for the eligible job seeker
And repeated runs do not create duplicate reminders.

Acceptance criteria:
- Interview reminders apply only to non-rejected applications with persisted invitations scheduled strictly after the current time and no more than 24 hours ahead.
- Application deadline reminders apply only to active subscriptions for open jobs with future deadlines and candidates who have not already applied.
- Deadline subscriptions are available only to authenticated job seekers for their own candidate ID.
- A repeated subscription request is idempotent; cancellation removes the subscription.
- Ineligible jobs, deadlines, or applications are rejected or reported without creating a subscription or reminder.
- Reminders use stable dedupe keys and database constraints prevent duplicate notifications under concurrent generation.
- Notification timestamps and application deadlines are stored in UTC; Eastern Time is used for user-facing interview and deadline display.
- Past interviews are grouped separately and may be hidden temporarily, without deleting them or changing their stored status.
- The reminder worker runs every 60 seconds and also performs an initial check when the backend starts.
- Both reminder types require the backend to remain active.

Status: AT-19.1 to AT-19.5 are automated in `test/notifications.test.js`, `test/notifications-ui.test.js` and `test/recruiter.test.js`. AT-19.6 is implemented and covered by `test/notification-reminders.test.js` and `test/deadline-reminders.test.js`, including reminder windows, eligibility, authorization, cancellation, stable dedupe keys, and concurrent duplicate prevention.

**Sprint 4 verification**

Manual end-to-end testing completed the notification and interview flows, including reminder eligibility and display, deadline subscription and cancellation, and temporary hiding/restoration of past interviews.

- PostgreSQL 17 validation: 85 passed, 0 failed, 0 skipped.
- Frontend tests: 12/12 passed.
- ESLint: passed.
- Security: `cross-spawn` was updated from 7.0.6 to 7.1.2; `npm audit` reports zero vulnerabilities.

Known limitations:
- Temporary hiding of past interviews resets on refresh; hiding does not delete or permanently archive invitations.
- Reminders are generated only while the backend is active and the reminder worker is running.

## Story 20 (#98): AI-Assisted Resume Feedback

**AT-20.1: Get feedback**
Given a logged-in job seeker with an uploaded resume,
When they click Get AI Feedback,
Then they see that analysis is in progress
And then a score, summary, strengths, gaps and formatting tips labeled as AI-assisted suggestions, not professional advice.

**AT-20.2: Feedback is saved with the right resume**
Given feedback was generated for resume A,
When the job seeker reloads the Resume page,
Then the latest feedback is shown next to resume A and not next to any other resume.

**AT-20.3: AI unavailable or file unreadable**
Given the AI service is busy, not configured, or the resume cannot be read,
When the job seeker requests feedback,
Then they see a clear message explaining what happened and nothing incorrect is saved.

**AT-20.4: Privacy**
Given user B knows the ID of user A's resume,
When user B requests feedback for it or tries to read its feedback,
Then the request is refused (`404`).

Status: automated in `test/resume-feedback.test.js` (Gemini is mocked). A live run with a real API key is manual.

## Story 21 (#128): AI Resume-to-Job Matching

**AT-21.1: Match score in time**
Given a logged-in job seeker with a readable resume and a saved profile with skills,
When they choose a job posting and click Match,
Then a compatibility score from 0 to 100% is shown within 10 seconds.

**AT-21.2: Matched and missing skills**
Given a job posting requires "Python, SQL, teamwork" and the resume mentions Python and teamwork,
When the match result is shown,
Then "Python" and "teamwork" are listed as Matched and "SQL" as Missing, grouped into keywords, hard skills and soft skills.

**AT-21.3: Paste a job description**
Given a job seeker has a job description from another site,
When they paste its text instead of choosing a CareerConnect posting,
Then the match runs on the pasted text.

**AT-21.4: Input too short or unreadable**
Given a pasted job description under 50 words, or a resume that cannot be read,
When the job seeker clicks Match,
Then a validation message asks for the full description or a valid file, and no match is saved.

Status: partial. Matching against open CareerConnect postings exists (`routes/job-matches.js`). Pasting text or a URL, the 50-word check and the 10-second target are not implemented or tested.
