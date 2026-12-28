#!/usr/bin/env bash
# Gate before any phone update or build: the live delete-account function must be on the contract the app needs.
# The app sends expectedUserId and relies on the server refusing any other account (409) before it erases anything.
# A POST with no sign-in changes nothing and gets 401; its x-insight-delete-contract header says which contract
# is live. A Supabase deploy that is still queued or running gets time to land (40 tries, 30 s apart, each answer
# waited for 10 s at most: about 26.5 minutes at the very worst, inside the ship job's 45); a failed deploy, an old function or
# no answer stops the run before anything is published or built (tests/delete-contract-gate.test.mjs).
set -uo pipefail

url="${DELETE_ACCOUNT_URL:-https://pvodxxmfgflvgvbdotlv.supabase.co/functions/v1/delete-account}"
want="${DELETE_CONTRACT:-2}"
attempts="${ATTEMPTS:-40}"
wait_s="${SLEEP_SECONDS:-30}"

for ((i = 1; i <= attempts; i++)); do
  headers=$(curl -sS -o /dev/null -D - --max-time 10 -X POST -H 'Content-Type: application/json' --data '{}' "$url" 2>/dev/null || true)
  status=$(printf '%s\n' "$headers" | tr -d '\r' | awk 'toupper($1) ~ /^HTTP/ {code=$2} END {print code}')
  contract=$(printf '%s\n' "$headers" | tr -d '\r' | awk -F': ' 'tolower($1)=="x-insight-delete-contract" {print $2}')
  if [ "$status" = "401" ] && [ "$contract" = "$want" ]; then
    echo "delete-account is live on contract ${want} (try ${i})."
    exit 0
  fi
  echo "Try ${i}/${attempts}: delete-account answered '${status:-nothing}' with contract '${contract:-none}', waiting for contract ${want}."
  [ "$i" -lt "$attempts" ] && sleep "$wait_s"
done
echo "::error::delete-account is not live on contract ${want}. Nothing was published or built."
exit 1
