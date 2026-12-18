#!/usr/bin/env bash
# Run at repository root with initdb/pg_ctl on PATH and pg in NODE_PATH.
# A fresh password, loopback only, no application database variables.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGSERVICE PGDATABASE PGOPTIONS PGHOSTADDR
tmp=$(mktemp -d)
export HD321_DB_PASSWORD
HD321_DB_PASSWORD=$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))')
umask 077
printf '%s\n' "$HD321_DB_PASSWORD" > "$tmp/password"
initdb -D "$tmp/data" --no-locale -E UTF8 -U hd321 --auth=scram-sha-256 --pwfile="$tmp/password" >/dev/null
pg_ctl -D "$tmp/data" -o "-k '' -p 54921 -c listen_addresses=127.0.0.1 -c max_connections=110" -l "$tmp/log" start
trap 'pg_ctl -D "$tmp/data" -m fast stop; rm -rf "$tmp"' EXIT
case "${1:-cashier}" in
  cashier|creator|settlement|studio-planner) HD321_NATIVE_TEST=1 node --import tsx --test "tests/unit/${1:-cashier}.test.ts" ;;
  *) echo "Choose cashier, creator, settlement or studio-planner" >&2; exit 1 ;;
esac
