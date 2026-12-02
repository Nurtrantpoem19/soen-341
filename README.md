# CareerConnect

## Project Description

CareerConnect is a web-based job search and application tracking platform for job seekers and recruiters, developed for SOEN 341 Software Process, Fall 2026.

Repository: [Nurtrantpoem19/soen-341](https://github.com/Nurtrantpoem19/soen-341)

## Identified Problem

Managing job listings, resumes, deadlines, and application updates across different tools makes it difficult for job seekers to stay organized. Recruiters also need a central place to manage postings and review applicants.

## Proposed Solution

CareerConnect brings job searching, resume management, application tracking, recruiter tools, notifications, analytics, and AI-assisted resume feedback and job matching into one platform.

## Team Members

| Name | Student ID |
| --- | --- |
| Lounis Benhamouche | 40319314 |
| Aymane Mekkaoui | 40287951 |
| Ahmed Meziani | 40329506 |
| Michael Theodore | 40282178 |
| Jack Wu | 40157717 |
| Qing Che Yu | 40328033 |

## Technologies

- **Version control & CI/CD:** Git, GitHub, and GitHub Actions (`lint`, PostgreSQL `test`, and `frontend` jobs).
- **Frontend:** HTML, CSS, and vanilla JavaScript (`index.html`, `frontend/`).
- **Backend:** Node.js 22+, Express 5, bcrypt, JWT (`jsonwebtoken`) with server-side token revocation, Multer, JSZip.
- **Database:** PostgreSQL 17 (`pg`), versioned SQL migrations (`db/migrations/`).
- **Generative AI:** Google Gemini API (`@google/genai`) for AI resume feedback and job-matching suggestions.
- **Quality & Testing:** ESLint (`npm run lint`), Node.js test runner (`npm test`, `npm run test:frontend`), `pg-mem`, and `jsdom`.

## Repository Structure

- `server.js` — Express application setup and public asset serving.
- `middleware/` — JWT authentication and token revocation middleware.
- `routes/` — REST API modules (`auth`, `profile`, `resumes`, `jobs`, `applications`, `application-analytics`, `notifications`, `recruiters`, `resume-feedback`, `job-matches`, `resume-matching`).
- `services/` — Business logic services (`notifications`, `resume-feedback`).
- `db/` — PostgreSQL pool setup and numbered SQL migrations (`001`–`008`).
- `frontend/` — HTML pages, stylesheets, and client scripts.
- `test/` — Unit, integration, acceptance, and jsdom frontend tests.
- `scripts/` — Migration and local startup helper scripts.
- `docs/` — Sprint plans, meeting minutes, API docs, and static analysis reports.
- `AI_Log/` — Individual team member AI usage logs.

## Setup Instructions

Clone the repository:

```bash
git clone https://github.com/Nurtrantpoem19/soen-341.git
cd soen-341
```

Install Node.js 22+ and Docker with Compose, then run:

```bash
npm ci
```

Copy `.env.example` to `.env` (`Copy-Item .env.example .env` in PowerShell, or `cp .env.example .env` on macOS/Linux). Set `JWT_SECRET` in `.env` (and optionally `GEMINI_API_KEY` for AI features), then run:

```bash
docker compose up -d --wait db
npm run db:migrate
npm start
```

Open `http://localhost:3000/` for the web app and check `http://localhost:3000/api/health`.

## Testing & Static Analysis

```bash
npm run lint           # ESLint static analysis across backend, frontend, and tests
npm test               # Full unit, integration, acceptance, and frontend test suite
npm run test:frontend  # Dashboard and notification UI acceptance tests
npm run test:lifecycle # Real HTTP application lifecycle and dashboard integration
```

Locally, `npm test` runs against `pg-mem` unless `TEST_DATABASE_URL` is set. GitHub Actions CI runs `npm run lint`, `npm test` against a PostgreSQL 17 container, and `npm run test:frontend` on every push and pull request.

## Implemented Features

- User registration, JWT login, server-side logout revocation, and role-aware job seeker & recruiter profiles.
- Resume upload (PDF/DOCX with content validation), listing, download, replacement, deletion, and profile display.
- Job search and filtering by keyword (including requirements), location, category, employment type, and sort order, plus detailed job views.
- Job application submission, status lifecycle tracking (`Applied`, `Under Review`, `Interview`, `Offered`, `Rejected`), and application history & analytics dashboard.
- Recruiter dashboard for creating, editing, archiving job postings, reviewing/filtering applicants, updating statuses, and sending interview invitations.
- In-app notifications center for application submissions, status updates, and interview invitations.
- AI-powered resume feedback and AI job-matching suggestions via Google Gemini.
