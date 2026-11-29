#!/usr/bin/env bash
# A client of the peer API with nothing but openssl, curl, jq and sha256sum: its own key and
# certificate, ovai's certificate as its listener shows it, the three pairing calls, then one
# message each way. The worked example of the API, run by tests/peer-api.test.mjs.
#
#   tests/peer-pair.sh <host> <port> <name> <directory>
#
# It prints `digits: NNNNNN` before it waits on confirm, so whoever presses the card can compare,
# and stops at the first step that fails.
set -euo pipefail

HOST="$1"
PORT="$2"
NAME="$3"
cd "$4"

# 1. The client's own key and certificate.
openssl genpkey -algorithm ed25519 -out client.key 2>/dev/null
openssl req -new -x509 -key client.key -subj "/CN=$NAME" -days 365 -out client.crt 2>/dev/null

# 2. ovai's certificate, as its listener shows it to anyone, and both fingerprints.
{ openssl s_client -connect "$HOST:$PORT" -servername ovai </dev/null 2>/dev/null || true; } | openssl x509 -out ovai.crt
fS=$(openssl x509 -in ovai.crt -outform DER | sha256sum | cut -c1-64)
fC=$(openssl x509 -in client.crt -outform DER | sha256sum | cut -c1-64)
C=(curl -sS --fail-with-body --resolve "ovai:$PORT:$HOST" --cacert ovai.crt --cert client.crt --key client.key)

# 3. start, committing to a nonce first.
nC=$(openssl rand -hex 32)
commitment=$(printf '%s\n' ovai-commit "$fC" "$fS" "$nC" | sha256sum | cut -c1-64)
start=$("${C[@]}" -H 'content-type: application/json' -d "{\"name\":\"$NAME\",\"commitment\":\"$commitment\"}" "https://ovai:$PORT/v1/pairing/start")
nameS=$(jq -r .name <<<"$start")
nS=$(jq -r .nonce <<<"$start")

# 4. reveal: ovai checks the nonce against the commitment.
"${C[@]}" -H 'content-type: application/json' -d "{\"nonce\":\"$nC\"}" "https://ovai:$PORT/v1/pairing/reveal" >/dev/null

# 5. The six digits, to compare with ovai's card.
h=$(printf '%s\n' ovai-digits "$fC" "$fS" "$nC" "$nS" "$NAME" "$nameS" | sha256sum | cut -c1-8)
printf 'digits: %06d\n' $((16#$h % 1000000))

# 6. confirm: waits for the press on the card.
"${C[@]}" -X POST "https://ovai:$PORT/v1/pairing/confirm" | jq -r .token >token
chmod 600 token client.key

# 7. One message each way.
printf 'sent: %s\n' "$("${C[@]}" -H "Authorization: Bearer $(cat token)" -H 'content-type: application/json' -d '{"text":"Hello from curl."}' "https://ovai:$PORT/v1/messages")"
printf 'got: %s\n' "$("${C[@]}" -H "Authorization: Bearer $(cat token)" "https://ovai:$PORT/v1/messages?wait=20")"
