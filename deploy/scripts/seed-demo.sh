#!/usr/bin/env bash
# Loads deploy/seed/demo-data.sql into the PRODUCTION compose database only
# (compose project "shopapp-prod"; the dev stack uses a different project and volume).
# Idempotent: safe to run more than once.  Usage: deploy/scripts/seed-demo.sh [env-file]
set -euo pipefail
cd "$(dirname "$0")/../.."
ENV_FILE=${1:-.env.production}
[ -f "$ENV_FILE" ] || { echo "$ENV_FILE not found" >&2; exit 1; }
dc() { docker compose -f compose.production.yml --env-file "$ENV_FILE" "$@"; }

# Migrations run when the API starts; refuse to seed an un-migrated database.
dc exec -T db sh -c 'psql -tAq -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "select 1 from information_schema.tables where table_schema='"'"'Urunler'"'"' and table_name='"'"'UrunVaryant'"'"'"' | grep -q 1 \
  || { echo "Schema not found: start the API first so it applies migrations." >&2; exit 1; }

dc exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < deploy/seed/demo-data.sql
dc exec -T db sh -c 'psql -tA -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "select '"'"'categories='"'"' || (select count(*) from \"Urunler\".\"Kategori\") || '"'"' products='"'"' || (select count(*) from \"Urunler\".\"Urun\") || '"'"' variants='"'"' || (select count(*) from \"Urunler\".\"UrunVaryant\")"'
