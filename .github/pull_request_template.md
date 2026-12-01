## Summary

<!-- What does this PR change and why? -->

Closes #<!-- issue number -->

## Acceptance tests

<!-- List the acceptance test IDs from docs/testing/acceptance-tests.md this PR implements or changes,
     and update docs/testing/traceability-matrix.md. `npm run acceptance:check` must pass. -->

- AT-

## How it was tested

- [ ] `npm run lint` passes (0 errors, 0 warnings)
- [ ] `npm test` passes locally
- [ ] New or changed code has unit tests (`tests/backend/` or `tests/frontend/`)
- [ ] Manually checked in the browser (describe below if relevant)

## Static analysis

<!-- If this PR fixes ESLint or CodeQL findings, link the CI run / code scanning alert and
     add a row to docs/sprint_4/static-analysis-report.md. -->

## Reviewer checklist (at least one reviewer other than the author)

- [ ] **Correctness:** the change does what the issue and acceptance tests describe
- [ ] **Maintainability:** clear names, no duplication, follows the repository structure
- [ ] **Security:** input validated server-side, user text rendered with `textContent`, ownership checks on every query
- [ ] **Performance:** no unnecessary queries or requests
- [ ] **Testing:** tests cover success, failure and edge cases
- [ ] **Documentation:** README / docs updated where needed

## AI usage

<!-- Was AI used for this change? If yes, note it in your AI_Log/<name>/ log (prompt, output, what you changed, how you validated it). -->
