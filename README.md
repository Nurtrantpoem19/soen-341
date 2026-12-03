# CareerConnect

## Project Description

CareerConnect is a web-based job search and application tracking platform for job seekers and recruiters, developed for SOEN 341 Software Process, Fall 2026.

Repository: [Nurtrantpoem19/soen-341](https://github.com/Nurtrantpoem19/soen-341)

[![CI](https://github.com/Nurtrantpoem19/soen-341/actions/workflows/ci.yml/badge.svg)](https://github.com/Nurtrantpoem19/soen-341/actions/workflows/ci.yml) [![CodeQL](https://github.com/Nurtrantpoem19/soen-341/actions/workflows/codeql.yml/badge.svg)](https://github.com/Nurtrantpoem19/soen-341/actions/workflows/codeql.yml)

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

- **Version control & CI/CD:** Git, GitHub, and GitHub Actions (static analysis, acceptance traceability, frontend tests, PostgreSQL backend tests, dependency audit, CodeQL).
- **Frontend:** HTML, CSS, and vanilla JavaScript (`index.html`, `frontend/`).
- **Backend:** Node.js 22+, Express 5, bcrypt, JWT (`jsonwebtoken`) with server-side token revocation, Multer, JSZip.
- **Database:** PostgreSQL 17 (`pg`), versioned SQL migrations (`db/migrations/`).
- **Generative AI:** Google Gemini API (`@google/genai`) for AI resume feedback and job-matching suggestions.
- **Quality & Testing:** Node.js test runner with built-in coverage, `jsdom` (frontend unit tests), `pg-mem` (local database), ESLint and CodeQL (static analysis), npm audit.

## Repository Structure

```text
soen-341/
├── backend/                 Node.js + Express API
│   ├── server.js            App setup, static serving, error handling
│   ├── routes/              REST API modules (auth, profile, resumes, jobs, applications,
│   │                        analytics, notifications, recruiters, resume feedback, matching)
│   ├── services/            Business logic (notifications, Gemini resume feedback)
│   ├── middleware/          JWT authentication and token revocation
│   └── db/                  PostgreSQL pool, migration runner, numbered SQL migrations
├── frontend/                HTML pages (index.html is the home page), css/, js/
├── tests/
│   ├── backend/             Unit, integration and acceptance tests for the API
│   └── frontend/            jsdom unit and acceptance tests for every page script (+ helpers/)
├── scripts/                 Dev tooling: migrations, local start, lint report, acceptance checks
├── docs/                    Documentation (see docs/README.md)
│   ├── testing/             Acceptance tests, traceability matrix, testing strategy
│   ├── ai-features/         AI feature validation (purpose, prompts, limits, privacy, failures)
│   ├── architecture/        Database design
│   ├── process/             Team workflow and branching
│   └── sprint_1 … sprint_4/ Plans, meeting minutes, feature notes, static analysis reports
├── AI_Log/                  Individual AI usage logs (one folder per team member) and team log
├── .github/                 CI and CodeQL workflows, Dependabot, PR and issue templates
├── compose.yaml             Local PostgreSQL 17
└── eslint.config.js         Static analysis rules
```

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

Open `http://localhost:3000/` for the web app (it redirects to `frontend/index.html`) and check `http://localhost:3000/api/health`.

## Testing & Static Analysis

```bash
npm run lint             # ESLint static analysis (fails on any error or warning)
npm run lint:report      # ESLint + JSON, Markdown and SARIF reports in reports/
npm test                 # All backend and frontend tests
npm run test:backend     # Backend unit, integration and acceptance tests
npm run test:frontend    # Frontend (jsdom) unit and acceptance tests
npm run test:coverage    # All tests with a coverage table and coverage/lcov.info
npm run acceptance:check # Every acceptance test is traced to existing tests
npm run check            # lint + acceptance:check + test (same gates as CI)
```

Locally, backend tests use `pg-mem` unless `TEST_DATABASE_URL` points to PostgreSQL.

- **Testing strategy:** [docs/testing/testing-strategy.md](docs/testing/testing-strategy.md)
- **Acceptance tests:** [docs/testing/acceptance-tests.md](docs/testing/acceptance-tests.md), tracked in the [traceability matrix](docs/testing/traceability-matrix.md)
- **Static analysis report:** [docs/sprint_4/static-analysis-report.md](docs/sprint_4/static-analysis-report.md)

### Continuous integration

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every pull request and every push to `main`:

| Job | What it does |
| --- | --- |
| Static analysis (ESLint) | Lints everything with zero warnings allowed, uploads the report as an artifact and to GitHub code scanning |
| Acceptance test traceability | Checks the traceability matrix against the acceptance tests and test files |
| Frontend unit tests | Node 22 and 24, with coverage gates (85% lines, 75% branches, 85% functions) |
| Backend tests with PostgreSQL | Against a PostgreSQL 17 service container, Node 22 and 24, same coverage gates |
| Dependency audit | `npm audit` fails on high or critical vulnerabilities |
| CI passed | Single status check to require in branch protection |

[`.github/workflows/codeql.yml`](.github/workflows/codeql.yml) runs GitHub CodeQL security analysis on `main`, pull requests and weekly.

## Implemented Features

- User registration, JWT login, server-side logout revocation, and role-aware job seeker & recruiter profiles.
- Resume upload (PDF/DOCX with content validation), listing, download, replacement, deletion, and profile display.
- Job search and filtering by keyword (including requirements), location, category, employment type, and sort order, plus detailed job views.
- Job application submission, status lifecycle tracking (`Applied`, `Under Review`, `Interview`, `Offered`, `Rejected`), and application history & analytics dashboard.
- Recruiter dashboard for creating, editing, archiving job postings, reviewing/filtering applicants, updating statuses, and sending interview invitations.
- In-app notifications center for application submissions, status updates, and interview invitations.
- AI-powered resume feedback and AI job-matching suggestions via Google Gemini ([validation notes](docs/ai-features/README.md)).
