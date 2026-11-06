#!/bin/sh
set -e

# Postgres and Redis start well before the app in compose, but "started" is not
# "accepting connections", so migrations retry instead of aborting the boot.
attempt=1
until npx prisma migrate deploy; do
  if [ "$attempt" -ge 10 ]; then
    echo "prisma migrate deploy failed after $attempt attempts" >&2
    exit 1
  fi
  echo "database not ready (attempt $attempt), retrying in 3s" >&2
  attempt=$((attempt + 1))
  sleep 3
done

exec node dist/main
