#!/bin/sh
set -eu
cd "$(dirname "$0")"

# The root-owned .env contains trusted file paths. Compose's dotenv parser
# does not read file contents, so resolve secrets here before interpolation.
. ./.env

read_secret() {
  value=$(cat "$1")
  case "$value" in
    ''|*[!0123456789abcdef]*) printf 'Invalid secret file: %s\n' "$1" >&2; exit 1 ;;
  esac
  [ "${#value}" -ge 48 ] || { printf 'Secret too short: %s\n' "$1" >&2; exit 1; }
  printf '%s' "$value"
}

postgres_password=$(read_secret "$POSTGRES_PASSWORD_FILE")
REDIS_PASSWORD=$(read_secret "$REDIS_PASSWORD_FILE")
SESSION_SECRET=$(read_secret "$SESSION_SECRET_FILE")
CRYPTO_SECRET=$(read_secret "$CRYPTO_SECRET_FILE")
SQL_DSN="postgresql://newapi:$postgres_password@postgres:5432/newapi?sslmode=disable"
REDIS_CONN_STRING="redis://default:$REDIS_PASSWORD@redis:6379/0"
export SQL_DSN REDIS_CONN_STRING REDIS_PASSWORD SESSION_SECRET CRYPTO_SECRET

exec docker compose --env-file .env -f compose.yaml "$@"
