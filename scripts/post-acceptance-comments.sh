#!/usr/bin/env bash
# Posts one acceptance-test comment per user story issue, generated from docs/testing/.
# Requires the GitHub CLI and `gh auth login`. Review the generated files before posting.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/reports/acceptance-comments"
node "$ROOT/scripts/build-acceptance-comments.js" "$OUT"
for f in "$OUT"/*.md; do
  n="$(basename "$f" .md)"
  echo "Commenting on #$n"
  gh issue comment "$n" --repo Nurtrantpoem19/soen-341 --body-file "$f"
done
