#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
domain=${1:-}
case "$domain" in
  ""|*[!a-zA-Z0-9.-]*|.*|*..*|*.) echo "Usage: sh deploy.sh sync.example.com" >&2; exit 1 ;;
  *.*) ;;
  *) echo "Enter a domain name pointing to this server." >&2; exit 1 ;;
esac
docker compose version >/dev/null
if [ ! -d type ]; then
  mkdir -p type
  cp ../assets/type/*.woff2 ../assets/type/*-OFL.txt type/
fi
if [ ! -e .env ]; then
  token=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
  [ "${#token}" -eq 64 ] || exit 1
  printf 'COMPOSE_PROJECT_NAME=quinternion\nQUINTERNION_DOMAIN=%s\nQUINTERNION_TOKEN=%s\n' "$domain" "$token" > .env
else
  # Keep the original project, connection code and volumes on upgrades.
  field=QUINTERNION_DOMAIN
  if ! grep -Fxq "$field=$domain" .env; then
    echo "Check $field in the existing .env file." >&2
    exit 1
  fi
fi
if ! grep -q '^QUINTERNION_ADMIN_TOKEN=.' .env; then
  admin=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
  [ "${#admin}" -eq 64 ] || exit 1
  printf '\nQUINTERNION_ADMIN_TOKEN=%s\n' "$admin" >> .env
fi
docker compose up -d --build --wait
printf 'Quinternion server https://%s\n' "$domain"
printf "Default connection code: QUINTERNION_TOKEN in .env.\n"
printf 'Admin: https://%s/admin (use QUINTERNION_ADMIN_TOKEN from .env)\n' "$domain"
