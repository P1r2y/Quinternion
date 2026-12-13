#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
domain=${1:-}
zh=false
if grep -qx 'zh-CN' language.txt 2>/dev/null; then zh=true; fi
say() { if "$zh"; then printf '%s\n' "$2"; else printf '%s\n' "$1"; fi; }
case "$domain" in
  ""|*[!a-zA-Z0-9.-]*|.*|*..*|*.) say "Usage: sh deploy.sh sync.example.com" "用法：sh deploy.sh sync.example.com" >&2; exit 1 ;;
  *.*) ;;
  *) say "Enter a domain name pointing to this server." "请输入已解析到此服务器的域名。" >&2; exit 1 ;;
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
    say "Check $field in the existing .env file." "请核对现有 .env 文件中的 $field。" >&2
    exit 1
  fi
fi
if ! grep -q '^QUINTERNION_ADMIN_TOKEN=.' .env; then
  admin=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
  [ "${#admin}" -eq 64 ] || exit 1
  printf '\nQUINTERNION_ADMIN_TOKEN=%s\n' "$admin" >> .env
fi
docker compose up -d --build --wait
say "Quinternion server https://$domain" "五纸帖服务地址 https://$domain"
say "Default connection code: QUINTERNION_TOKEN in .env." "默认协作码位于 .env 的 QUINTERNION_TOKEN。"
say "Admin: https://$domain/admin (use QUINTERNION_ADMIN_TOKEN from .env)" "管理页 https://$domain/admin ，管理码位于 .env 的 QUINTERNION_ADMIN_TOKEN。"
