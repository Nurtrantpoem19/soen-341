#!/usr/bin/env bash
# Posts one acceptance-test comment per user story issue. Requires: gh auth login
set -euo pipefail
cd "$(dirname "$0")/acceptance-comments"
for f in *.md; do
  n="${f%.md}"
  echo "Commenting on #$n"
  gh issue comment "$n" --repo Nurtrantpoem19/soen-341 --body-file "$f"
done
