#!/usr/bin/env bash
# Prints the Cloudflare Access one-time code for your OpenTodo hostname that Gmail received
# at or after <since-epoch-seconds>, read from $OTCF_EMAIL's Gmail with gog (read-only).
# stdout carries only the code; callers must not log it.
# usage: otp.sh <since-epoch-seconds> [timeout-seconds]
set -euo pipefail

since=${1:?since epoch seconds}
timeout=${2:-120}
account=${OTCF_MAIL_ACCOUNT:-${OTCF_EMAIL:?set OTCF_EMAIL}}
host=${OTCF_HOST:?set OTCF_HOST}
subject="Cloudflare Access login code for $host"
deadline=$(( $(date +%s) + timeout ))

while :; do
  ids=$(gog -a "$account" gmail messages search "subject:\"$subject\" after:$(( since - 60 ))" \
          --json --results-only --readonly --max 5 2>/dev/null \
        | jq -r --arg s "$subject" '.[]? | select(.subject == $s) | .id' || true)
  for id in $ids; do
    msg=$(gog -a "$account" gmail get "$id" --json --readonly 2>/dev/null || true)
    received=$(jq -r '(.message.internalDate // "0") | tonumber / 1000 | floor' <<<"$msg" 2>/dev/null || echo 0)
    (( received >= since )) || continue
    code=$(jq -r '.message.snippet // ""' <<<"$msg" | grep -oE 'Your login code: [0-9]{6}' | head -1 | grep -oE '[0-9]{6}' || true)
    [[ -n "$code" ]] || code=$(jq -r '.body // ""' <<<"$msg" | grep -E '^[[:space:]]*[0-9]{6}[[:space:]]*$' | head -1 | tr -d '[:space:]' || true)
    if [[ "$code" =~ ^[0-9]{6}$ ]]; then
      printf '%s' "$code"
      exit 0
    fi
  done
  (( $(date +%s) >= deadline )) && { echo "otp.sh: no Access code for $host since $since within ${timeout}s" >&2; exit 4; }
  sleep 5
done
