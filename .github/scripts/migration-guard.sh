#!/usr/bin/env bash
# Fails when a change edits an existing migration, or adds one that the
# previously deployed version could not run on. Env: BASE_SHA, ALLOWED (true
# when the pull request has the migration:contract label).
set -euo pipefail

files='prisma/migrations/*/migration.sql'
bad=0

changed=$(git diff --no-renames --name-only --diff-filter=a "$BASE_SHA...HEAD" -- "$files")
if [ -n "$changed" ]; then
  echo "::error::Existing migrations were edited or deleted. Add a new migration instead:"
  echo "$changed"
  bad=1
fi

added=$(git diff --no-renames --name-only --diff-filter=A "$BASE_SHA...HEAD" -- "$files")
while IFS= read -r f; do
  [ -n "$f" ] || continue
  # Drop "--" comments, then join lines so a statement split over lines still matches.
  sql=$(sed 's/--.*$//' "$f" | tr '\r\n' '  ')
  hits=$(grep -oiE '\bDROP\b[^;,]*|\bRENAME\b[^;,]*|\bALTER +COLUMN\b[^;,]*\bTYPE\b[^;,]*|\bSET +NOT +NULL\b' <<<"$sql" || true)
  if [ -n "$hits" ]; then
    echo "::error file=$f::Not expand-only: the previous version may fail on this schema"
    echo "$hits"
    bad=1
  fi
done <<<"$added"

if [ "$bad" -eq 1 ] && [ "$ALLOWED" = "true" ]; then
  echo "::warning::Allowed by the migration:contract label"
  exit 0
fi
exit "$bad"
