#!/bin/sh
# Random secrets for the disposable pilot stack only. Never reuse them.
set -eu
cd "$(dirname "$0")"
[ -e stack-secrets.env ] && { echo "stack-secrets.env already exists"; exit 0; }
umask 077
{
  echo "OVERLEAF_SESSION_SECRET=$(openssl rand -hex 32)"
  echo "OVERLEAF_INVITE_TOKEN_SECRET=$(openssl rand -hex 32)"
  echo "WEB_API_PASSWORD=$(openssl rand -hex 24)"
} > stack-secrets.env
echo "wrote stack-secrets.env (mode 0600)"
