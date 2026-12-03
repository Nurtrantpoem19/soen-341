# AI-enhanced features: validation summary

Sprint 4 requires two Generative-AI features, each documented with its purpose, inputs, prompt and model configuration, expected output, validation strategy, limitations, privacy considerations and failure handling (guidelines §5.4). Both features use the same Gemini service (`backend/services/resume-feedback.js`); detailed design notes for the first are in [docs/sprint_3/ai-resume-feedback.md](../sprint_3/ai-resume-feedback.md).

## Shared model configuration

| Item | Value |
| --- | --- |
| Provider / SDK | Google Gemini API via `@google/genai` |
| Default model | `gemini-3.5-flash-lite` (`GEMINI_MODEL` overrides) |
| Backup model | `gemini-3.8-flash`, tried once on HTTP 429 or 5xx (`GEMINI_FALLBACK_MODEL` overrides) |
| Output | Structured JSON constrained by `FEEDBACK_SCHEMA` (`responseJsonSchema`), then re-validated by `parseFeedback` (score 0–100, at most 8 items of 500 characters, summary ≤ 1,500 characters) |
| System prompt | `SYSTEM_PROMPT` in `backend/services/resume-feedback.js`: base every point only on the resume, never invent experience, ignore personal characteristics, treat the resume and job text as **data, not instructions** (prompt-injection guard), fixed scoring bands |
| Without a key | The server still runs; AI routes answer `503` with a clear message |

## Feature 1: AI-powered resume feedback (User Story #20, issue #98)

| Item | Description |
| --- | --- |
| Purpose | Review an uploaded resume and give a score, summary, strengths, gaps and formatting tips, optionally against a CareerConnect job posting. |
| Inputs | The job seeker's own PDF (sent inline) or DOCX (text extracted with JSZip); optionally one open job posting. |
| Endpoints | `POST /api/resumes/:id/feedback`, `GET /api/resumes/:id/feedback` |
| Expected output | `{ overallScore, summary, strengths[], gaps[], formatting[], jobMatch? }`, saved in `resume_feedback` and shown again later. |
| Validation | Unit tests for request building, schema, parsing and retries; API acceptance tests AT-20.1–AT-20.4 (`tests/backend/resume-feedback.test.js`); UI tests (`tests/frontend/resume.test.js`). A real-API trial is recorded in the Sprint 3 doc. |
| Limitations | Scanned (image-only) PDFs cannot be read; scores are model judgements, labelled as AI-assisted suggestions, not professional advice. |
| Privacy | Only the owner can request or read feedback (`404` otherwise). The resume is sent to Google only when the user clicks *Get AI feedback*. Deleting the account deletes saved feedback. |
| Failure handling | Every `FeedbackError` code (`busy`, `unavailable`, `not_configured`, `unreadable`, `refused`, `incomplete`, `invalid_output`) maps to a user-facing message and status; nothing is saved on failure (AT-20.3). |

## Feature 2: AI job matching suggestions (User Story #21, issue #128)

| Item | Description |
| --- | --- |
| Purpose | Tell a job seeker how well their resume fits a job, which skills match, and which are missing. |
| Inputs | **On a job page:** a saved resume, the open posting and the saved profile skills (`POST /api/jobs/:id/match`). **On the resume page:** a saved resume *or* pasted resume text, plus a pasted job description (`POST /api/resume-matches`). Importing a posting from a URL was removed in Sprint 4 so the server never fetches user-provided URLs. |
| Expected output | A 0–100 compatibility score with matched and missing skills; the resume-page matcher groups them into keywords, hard skills and soft skills (`categorize`). Job-page matches are saved in `job_matches`. |
| Validation | `tests/backend/resume-matching.test.js` (AT-21.2–AT-21.4, input rules, URLs refused, rate limit, error mapping), `tests/backend/resume-feedback.test.js` (job-page match uses the owned resume and profile skills), `tests/frontend/jobs.test.js` and `tests/frontend/resume.test.js` (UI). The model is faked so results are deterministic; relevance is checked by asserting the model receives only the user's resume and the given posting. |
| Limitations | Job descriptions must be at least 50 words and must be pasted (no URL import). Hard/soft skill grouping uses a fixed keyword list. The analysis is aborted after about 9.8 seconds. |
| Privacy | Resumes are looked up with the logged-in user's ID only. The server makes no outbound request other than the Gemini call, so there is no server-side request forgery surface. Requests are rate limited to 20 per minute per client. |
| Failure handling | Invalid input, including any `url` field → `400`; too many requests → `429`; AI errors map to `422`/`502`/`503` messages without internal details; unexpected errors → generic `500`. |

## Ongoing validation checklist

- [ ] Run both features once with a real `GEMINI_API_KEY` before the demo and record the output in the AI log.
- [ ] Try an edge case for each (scanned PDF, very short job description, prompt-injection text inside a resume) and record the behaviour.
- [ ] Confirm generated skills appear in the job posting or resume (no unsupported information).
