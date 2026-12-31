#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${PGHOST:?}" "${PGUSER:?}" "${PGDATABASE:?}" "${PGPASSWORD:?}" "${BACKUP_PUBLIC_KEY:?}"
output=${1:?Specify an unused .gpg file}
[[ "$output" == *.gpg && ! -e "$output" ]]
export PGSSLMODE=verify-full PGSSLROOTCERT=system PGCONNECT_TIMEOUT=15
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
printf '%s\n' "$BACKUP_PUBLIC_KEY" > "$work/recipient.asc"
grep -qx -- '-----BEGIN PGP PUBLIC KEY BLOCK-----' "$work/recipient.asc"
# Keep the plaintext dump in a pipe and publish only a complete archive.
pg_dump --no-password --format=custom |
  env -u PGPASSWORD gpg --homedir "$work" --batch --no-tty --trust-model always \
    --recipient-file "$work/recipient.asc" --encrypt --output "$work/snapshot.gpg"
test -s "$work/snapshot.gpg"
(set -C; cat "$work/snapshot.gpg" > "$output")
