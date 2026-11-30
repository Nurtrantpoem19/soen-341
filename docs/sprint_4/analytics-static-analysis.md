# Analytics maintenance and static analysis

Command: `npm run lint` (repository ESLint recommended rules, browser globals for frontend code). Result: exit 0, no reported findings. The full test run passed 64 tests; seven dedicated frontend/serving cases use the actual dashboard HTML in jsdom. CI configuration includes `lint`, `test` with PostgreSQL, and `frontend` jobs. Remote execution is pending publication.

Maintenance changes: restore a working applications navigation destination; isolate authenticated requests in application-api.js; separate rendering from the request dependency for testing; render user content using textContent; prevent stale responses from replacing newer selections; expose only the frontend directory and explicit home page through Express.

