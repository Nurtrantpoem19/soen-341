# Aymane Mekkaoui - Sprint 4 contribution and acceptance evidence

Date: November 29, 2026. Student ID: 40287951.

## Assigned scope

The team plan assigns Aymane recruiter dashboard finalization: integration with public job listings and posting validation. Existing recruiter features were reviewed and reused, not claimed as newly implemented. The earlier database work remains in PR #103 and is not counted as a new Sprint 4 feature.

## Changes

- Reject NUL characters in posting text before PostgreSQL writes: invalid create/update requests return 400 rather than a database error.
- Reject reversed applicant date ranges, while preserving inclusive same-day filtering.
- Add three regression/acceptance cases to `test/recruiter.test.js`, including Unicode limits, invalid-write preservation, and the public-search/archive/restore flow.
- Register `strpos` in the pg-mem recruiter fixture so filtered-search integration tests can run without PostgreSQL too.

## Acceptance criteria

| Given | When | Then | Evidence |
| --- | --- | --- | --- |
| A recruiter edits their posting | Requirements, location and category are changed | Combined public search filters find the same posting and the dashboard shows the updated title | Sprint 4 edited-postings acceptance case |
| A matching posting is public | Its owner archives and restores it | It disappears from filtered search and reappears after restoration | Same acceptance case; existing tests also preserve applications |
| A valid public posting exists | A create or edit contains a NUL character | HTTP 400; the existing public posting remains unchanged | Sprint 4 invalid-edits case |
| A recruiter filters applicants | Start is after end, or both are the same day | Reversed dates return 400; a same-day range remains valid | Sprint 4 invalid-edits case |
| Posting title length is validated | 200 or 201 Unicode code points are supplied | 200 accepted; 201 rejected | Sprint 4 Unicode validation unit case |

## Static analysis and validation

`npm run lint` (ESLint) passed before and after the fixes with no errors or warnings. Static analysis did not detect the NUL/date-range behavior; those findings came from review and regression tests. The NUL regression failed before the fix. Existing CI runs lint, PostgreSQL tests and frontend acceptance tests.

The combined branch passed all 74 tests against PostgreSQL 17 (zero failures/skips). This includes the four earlier database tests. Tests use artificial data; AI-service tests use mocks, not live paid requests. No performance benchmark or full manual browser walkthrough is claimed.

## Review and demo

An independent teammate review is pending; this document is not evidence of approval. Review the active `routes/recruiters.js` changes and the tests in the accompanying PR. Demonstrate create/edit, public filtered search, archive/restore, and invalid posting/date input. The original unused `routes/recruiter.js` is left unchanged to avoid unrelated refactoring.

AI assistance: Codex reviewed the repository, generated the fixes/tests and this documentation, and ran validation. Aymane must review and be able to explain the submitted changes. The personal Sprint 4 PDF records this assistance. No personal reflection or unperformed manual validation is asserted.
