#!/usr/bin/env bash
# Verifies OpenTodo's Workers edition: edge checks with curl, then a browser
# journey (Access login, first-run setup, quick add, reload, service worker).
# usage: verify.sh <prod|local> [all|doctor|edge|browser|my-turn|urgent|areas|task-areas|agents|screens]
# Exit: 0 every check passed, 1 a check failed, 2 the run could not start.
set -uo pipefail

usage() { echo "usage: $0 <prod|local> [all|doctor|edge|browser|my-turn|urgent|areas|task-areas|agents|screens]" >&2; }
target=${1:-}
mode=${2:-all}
case $target in prod|local) ;; *) usage; exit 2 ;; esac
case $mode in all|doctor|edge|browser|my-turn|urgent|areas|task-areas|agents|screens) ;; *) usage; exit 2 ;; esac

[[ $mode == areas && $target != local ]] && { echo 'areas creates, moves and deletes projects: local only' >&2; exit 2; }
[[ $mode == task-areas && $target != local ]] && { echo 'task-areas creates, moves and deletes tasks and areas: local only' >&2; exit 2; }
[[ $mode == urgent && $target != local ]] && { echo 'urgent creates and completes tasks: local only' >&2; exit 2; }
[[ $mode == screens && $target != local ]] && { echo 'screens reads the request log of dev.mjs: local only' >&2; exit 2; }
[[ $mode == agents && $target != local ]] && { echo 'agents makes an agent, its key and tasks: local only' >&2; exit 2; }
[[ $mode == my-turn && $target != local ]] && { echo 'my-turn runs against the fake observation: local only' >&2; exit 2; }

here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../.." && pwd)
web="$repo/worker/.void-web"
run_id="$(date +%Y%m%d-%H%M%S)-$target"
out="${OTCF_ARTIFACTS:-$repo/artifacts/verify}/$run_id"
mkdir -p "$out"
checks="$out/checks.jsonl"
log="$out/run.log"
: >"$checks"
session="otcf-verify-$run_id"
title_prefix='verify-opentodo-cf '
title="$title_prefix$run_id"
config_file="$HOME/.config/opentodo-cf/verify.env"
# shellcheck source=/dev/null
[[ -z ${OTCF_EMAIL:-} && -r $config_file ]] && source "$config_file"
prod_email=${OTCF_EMAIL:-}
export OTCF_EMAIL=$prod_email
settings=${OTCF_CONFIG:-$repo/worker/opentodo.config.json}
lock=${OTCF_LOCK:-$repo/worker/void.lock.json}
prod_base="" team_domain="" d1_id=""
if [[ $target == prod ]]; then
  prod_host=$(jq -er .domain "$settings") && team_domain=$(jq -er .access.teamDomain "$settings") \
    && d1_id=$(jq -er '.resolved.d1_databases[] | select(.binding == "DB") | .database_id' "$lock") \
    || { echo "prod needs your settings ($settings, or OTCF_CONFIG) and void.lock.json ($lock, or OTCF_LOCK)" >&2; exit 2; }
  prod_base=https://$prod_host
  export OTCF_HOST=${OTCF_HOST:-$prod_host}
fi
token_file="$HOME/.config/opentodo-cf/deploy-token.json"

secrets=$(mktemp -d)
chmod 700 "$secrets"
hdr="$secrets/access-headers"
dev_pid=""
fake_pid=""
fake_env="{}"
base=""
expect_email=""
browser_open=0
in_app=0
skipped_setup=0
jar="$secrets/cookies"
requests="$out/requests.jsonl"
agent_client=verify-agent.access
agent_name='Night watch'

say() { printf '%s %s\n' "$(date +%H:%M:%S)" "$*" | tee -a "$log" >&2; }
json_or_string() { [[ -n $1 ]] && jq . >/dev/null 2>&1 <<<"$1" && printf '%s' "$1" || jq -Rn --arg s "$1" '$s'; }
record() {
  local detail
  detail=$(json_or_string "${4:-null}")
  jq -cn --arg id "$1" --argjson pass "$2" --arg name "$3" --argjson detail "$detail" \
    '{id: $id, pass: $pass, name: $name, detail: $detail}' >>"$checks"
  if [[ $2 == true ]]; then say "PASS $1 $3"; else say "FAIL $1 $3 :: $(jq -c . <<<"$detail" | cut -c1-300)"; fi
}

ab() { agent-browser --session "$session" "$@"; }
page() {
  local arg=${2:-}
  [[ -n $arg ]] || arg='{}'
  { printf '(async (P) => {\n'; cat "$here/js/$1"; printf '\n})(%s)\n' "$arg"; } \
    | ab eval --stdin 2>>"$log" | jq -c . 2>/dev/null || echo 'null'
}
wait_app() {
  ab wait --fn "!!(document.querySelector('[data-setup]') || document.querySelector('[data-quick-add-row] [role=combobox]') || document.querySelector('[data-lane], [data-my-turn-failure], [data-empty-state=\"my-turn\"]'))" --timeout 45000 >/dev/null 2>>"$log"
}
open_inbox() {
  ab click '[data-sidebar-primary] [data-destination=inbox]' >/dev/null 2>>"$log"
  ab wait '[data-quick-add-row] [role=combobox]' --timeout 20000 >/dev/null 2>>"$log"
}
shot() { ab screenshot "$out/$1.png" >/dev/null 2>>"$log"; }
aria() { ab snapshot >"$out/$1.aria.txt" 2>>"$log"; }
sha() { shasum -a 256 "$1" | cut -d' ' -f1; }
origin_of() { sed -E 's#^(https?://[^/?]+).*#\1#'; }

launch_local() {
  local others
  others=$(ps -axo pid=,comm=,args= | awk '$2 ~ /(^|\/)(node|bun)$/ && /scripts\/dev\.mjs/ {print $1}')
  if [[ -n $others ]]; then
    record L0 false "launch: no other dev.mjs is running (they share worker/.cloudflare/state/dev)" "$(jq -Rsc 'split("\n") | map(select(length > 0))' <<<"$others")"
    return 1
  fi
  [[ -f "$web/index.html" ]] || { record L0 false "launch: worker/.void-web is staged (cd worker && bun run stage:web)" null; return 1; }
  local port
  port=$(node -e "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})")
  expect_email="verify-$run_id@example.com"
  local connect=()
  if [[ $mode == my-turn ]]; then
    (cd "$repo/worker" && exec node scripts/fake-observation.mjs empty) >"$secrets/fake.json" 2>>"$log" &
    fake_pid=$!
    for _ in $(seq 1 50); do [[ -s "$secrets/fake.json" ]] && break; sleep 0.1; done
    fake_env=$(cat "$secrets/fake.json")
    while IFS= read -r line; do connect+=("$line"); done < <(jq -r 'to_entries[] | "\(.key)=\(.value)"' <<<"$fake_env")
  fi
  [[ $mode == agents ]] && connect+=("AGENT_CLIENT_IDS=$agent_client")
  [[ $mode == all || $mode == screens ]] && connect+=("REQUEST_LOG=$requests")
  (cd "$repo/worker" && export "${connect[@]:-OTCF_UNCONNECTED=1}" && PORT=$port DEV_ACCESS_EMAIL=$expect_email exec node scripts/dev.mjs) >"$out/dev-server.log" 2>&1 &
  dev_pid=$!
  base="http://127.0.0.1:$port"
  for _ in $(seq 1 90); do
    grep -q 'dev proxy running at' "$out/dev-server.log" && break
    kill -0 "$dev_pid" 2>/dev/null || break
    sleep 1
  done
  if grep -q 'dev proxy running at' "$out/dev-server.log"; then
    record L0 true "launch: dev.mjs ready at $base (pid $dev_pid)" "$(jq -cn --arg b "$base" --arg e "$expect_email" '{base: $b, email: $e}')"
  else
    record L0 false "launch: dev.mjs did not report ready within 90s" "$(tail -20 "$out/dev-server.log" | jq -Rsc .)"
    return 1
  fi
}

doctor() {
  local missing=()
  for c in agent-browser jq curl shasum node; do command -v "$c" >/dev/null || missing+=("$c"); done
  [[ $target == prod ]] && for c in gog cf; do command -v "$c" >/dev/null || missing+=("$c"); done
  [[ ${#missing[@]} -eq 0 ]] || { record D0 false "doctor: tools on PATH" "$(printf '%s\n' "${missing[@]}" | jq -Rsc 'split("\n")[:-1]')"; return 1; }
  local build
  build=$(jq -cn --arg head "$(git -C "$repo" rev-parse --short HEAD)" --arg index "$(sha "$web/index.html" 2>/dev/null)" \
    --argjson dirty "$(git -C "$repo" status --porcelain -- worker web | wc -l | tr -d ' ')" \
    '{head: $head, uncommitted_in_worker_or_web: $dirty, staged_index_html: $index}')
  if [[ $target == prod ]]; then
    if [[ -z $prod_email ]]; then
      record D0 false "doctor: OTCF_EMAIL set (or in $config_file)" null; return 1
    fi
    if ! jq -e '.client_id and .client_secret' "$token_file" >/dev/null 2>&1; then
      record D0 false "doctor: Access service token at $token_file" null; return 1
    fi
    (umask 077; jq -r '"CF-Access-Client-Id: \(.client_id)\nCF-Access-Client-Secret: \(.client_secret)"' "$token_file" >"$hdr")
    local ready
    ready=$(curl -s -m 20 -H @"$hdr" "$base/__void/ready")
    if ! jq -e '.ready == true' >/dev/null 2>&1 <<<"$ready"; then
      record D0 false "doctor: /__void/ready answers ready behind Access" "$(json_or_string "$ready")"; return 1
    fi
    if ! gog -a "$prod_email" gmail messages search 'newer_than:1d' --max 1 --json --readonly >/dev/null 2>>"$log"; then
      record D0 false "doctor: gog can read $prod_email's Gmail" null; return 1
    fi
    record D0 true "doctor: tools, token, readiness, gog" "$(jq -c --argjson b "$build" '{versionId, build: $b}' <<<"$ready")"
  else
    local hz
    curl -s -m 20 -c "$jar" -o /dev/null "$base/cdn-cgi/access/login?redirect_url=/healthz"
    hz=$(curl -s -m 20 -b "$jar" -o /dev/null -w '%{http_code}' "$base/healthz")
    [[ $hz == 200 ]] || { record D0 false "doctor: $base/healthz is 200" "\"$hz\""; return 1; }
    record D0 true "doctor: tools and dev server" "$build"
  fi
}

# get <path> [auth]: sets st (final status), hops (status chain), body file, headers file
get() {
  local path=$1 auth=${2:-auth} args=(-s -m 30 -L -D "$secrets/h" -o "$secrets/b")
  [[ $auth == auth && $target == prod ]] && args+=(-H @"$hdr")
  [[ $auth == auth && $target == local ]] && args+=(-b "$jar")
  st=$(curl "${args[@]}" -w '%{http_code}' "$base$path")
  hops=$(grep -E '^HTTP/' "$secrets/h" | awk '{print $2}' | paste -sd'>' -)
}

edge() {
  if [[ $target == prod ]]; then
    local loc
    loc=$(curl -s -m 20 -o /dev/null -w '%{http_code} %{redirect_url}' "$base/")
    local code=${loc%% *} to
    to=$(origin_of <<<"${loc#* }")
    if [[ $code == 302 && $to == "$team_domain" ]]; then pass=true; else pass=false; fi
    record E1 "$pass" "edge: unauthenticated / redirects to the Access login" "$(jq -cn --arg s "$code" --arg t "$to" '{status: $s, to: $t}')"
  fi

  get /healthz
  if [[ $st == 200 && $(tr -d '\n' <"$secrets/b") == ok ]]; then pass=true; else pass=false; fi
  record E2 "$pass" "edge: /healthz is 200 ok" "$(jq -cn --arg s "$st" --arg b "$(head -c 100 "$secrets/b")" '{status: $s, body: $b}')"

  get /api/v1/me
  if [[ $target == prod ]]; then
    if [[ $st == 403 ]] && jq -e '.error.code == "forbidden"' "$secrets/b" >/dev/null 2>&1; then pass=true; else pass=false; fi
    record E3 "$pass" "edge: /api/v1/me with a service token is 403 (human identity required)" "$(jq -cn --arg s "$st" --slurpfile b "$secrets/b" '{status: $s, body: $b[0]}' 2>/dev/null || echo null)"
  else
    if [[ $st == 200 ]] && jq -e --arg e "$expect_email" '.user.email == $e' "$secrets/b" >/dev/null 2>&1; then pass=true; else pass=false; fi
    record E3 "$pass" "edge: /api/v1/me is 200 for the dev identity" "$(jq -cn --arg s "$st" '{status: $s}')"
  fi

  get /__void/ready
  if [[ $st == 200 ]] && jq -e '.ready == true' "$secrets/b" >/dev/null 2>&1; then pass=true; else pass=false; fi
  record E4 "$pass" "edge: /__void/ready is ready" "$(jq -c --arg s "$st" '{status: $s, versionId}' "$secrets/b" 2>/dev/null || echo null)"

  get /app-manifest.json
  local listed
  listed=$(node -e 'const e = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); const m = JSON.parse(Buffer.from(e.payload, "base64url").toString()); process.stdout.write(JSON.stringify({ version: m.version, files: Object.fromEntries(Object.entries(m.files).map(([k, v]) => [k, v.sha256])) }))' "$secrets/b" 2>/dev/null || echo '{"files":{}}')

  local path file listed_sha built got cc ok
  for pair in /:index.html /index.html:index.html /t.html:t.html /sw.js:sw.js; do
    path=${pair%%:*} file=${pair#*:}
    get "$path"
    got=$(sha "$secrets/b")
    listed_sha=$(jq -r --arg f "$file" '.files[$f] // ""' <<<"$listed")
    built=$(sha "$web/$file")
    cc=$(grep -i '^cache-control:' "$secrets/h" | tail -1 | tr -d '\r' | sed -E 's/^[^:]*: *//')
    ok=false
    if [[ $st == 200 && -n $listed_sha && $got == "$listed_sha" ]]; then
      if [[ $file == *.html ]]; then [[ $cc == *no-transform* ]] && ok=true; else ok=true; fi
    fi
    record "E5$path" "$ok" "edge: $path matches the served app-manifest.json entry for $file$([[ $file == *.html ]] && echo ' and carries no-transform')" \
      "$(jq -cn --arg st "$st" --arg hops "$hops" --arg got "$got" --arg listed "$listed_sha" --arg cc "$cc" --arg v "$(jq -r '.version // ""' <<<"$listed")" '{status: $st, hops: $hops, sha256: $got, listed: $listed, manifest_version: $v, cache_control: $cc}')"
    if [[ $got == "$built" ]]; then pass=true; else pass=false; fi
    record "E6$path" "$pass" "build: $path equals this checkout's worker/.void-web/$file" \
      "$(jq -cn --arg got "$got" --arg built "$built" '{sha256: $got, staged: $built}')"
  done
}

login_prod() {
  ab open "$base" >/dev/null 2>>"$log"
  local at
  at=$(ab get url 2>>"$log" | origin_of)
  if [[ $at == "$base" ]]; then
    record B1 true "login: already signed in" null; return 0
  fi
  [[ $at == "$team_domain" ]] || { record B1 false "login: / opens the Access login" "\"$at\""; return 1; }
  shot 01-access-login
  local since code
  since=$(date +%s)
  ab fill 'input[type=email]' "$prod_email" >/dev/null 2>>"$log" && ab click 'button[type=submit]' >/dev/null 2>>"$log"
  ab wait '#code' --timeout 30000 >/dev/null 2>>"$log" || { record B1 false "login: Access asks for the code" null; return 1; }
  code=$("$here/otp.sh" "$since" 120) || { record B1 false "login: the code arrives in $prod_email's Gmail (otp.sh)" null; return 1; }
  printf 'const i = document.querySelector("#code"); i.value = "%s"; i.dispatchEvent(new Event("input", { bubbles: true })); true\n' "$code" \
    | ab eval --stdin >/dev/null 2>>"$log"
  code=""
  ab click '[data-testid=verify-otp-code-button]' >/dev/null 2>>"$log"
  ab wait --url "$base/**" --timeout 30000 >/dev/null 2>>"$log"
  at=$(ab get url 2>>"$log" | origin_of)
  [[ $at == "$base" ]] || { record B1 false "login: the code signs in and returns to $base" "\"$at\""; return 1; }
  record B1 true "login: Access one-time PIN for $prod_email" null
}

browser() {
  ab set viewport 1280 800 >/dev/null 2>>"$log"
  browser_open=1
  if [[ $target == prod ]]; then
    expect_email=$prod_email
    login_prod || return 1
  else
    ab open "$base" >/dev/null 2>>"$log"
  fi

  wait_app
  [[ $target == local ]] && ab wait '[data-setup]' --timeout 20000 >/dev/null 2>>"$log"
  in_app=1
  local state
  state=$(page state.js)
  echo "$state" >"$out/state-after-login.json"
  if jq -e --arg e "$expect_email" '.me.status == 200 and .me.email == $e and (.setup != null or .quickAdd or .myTurn)' >/dev/null 2>&1 <<<"$state"; then pass=true; else pass=false; fi
  record B2 "$pass" "app: signed in as $expect_email and the app shell is up" "$state"
  shot 02-app-after-login

  local prefs
  prefs=$(page prefs.js)
  echo "$prefs" >"$out/prefs-before.json"
  if jq -e --arg p "$title_prefix" '[.liveTasks[]? | select(.title | startswith($p))] | length > 0' >/dev/null 2>&1 <<<"$prefs"; then
    say "removing leftover tasks from an earlier run"
    page delete-tasks.js "$(jq -cn --arg p "$title_prefix" '{prefix: $p}')" >"$out/leftovers-removed.json"
    ab reload >/dev/null 2>>"$log"; wait_app
    state=$(page state.js)
  fi

  if [[ $(jq -r '.setup // empty' <<<"$state") != "" ]]; then
    ab click '[data-setup-skip]' >/dev/null 2>>"$log"
    skipped_setup=1
    if ab wait --fn "!document.querySelector('[data-setup]') && !!document.querySelector('[data-page-body]')" --timeout 20000 >/dev/null 2>>"$log"; then pass=true; else pass=false; fi
    record B3 "$pass" "setup: [data-setup-skip] closes the first-run setup" "$(jq -c '{first_run, welcome}' <<<"$prefs")"
  else
    record B3 true "setup: not shown (first_run already done or tasks exist)" "$(jq -c '{first_run, welcome}' <<<"$prefs")"
  fi

  if [[ $target == local ]]; then
    local first
    first=$(page my-turn.js)
    if jq -e '.path == "/my-turn" and .api.state == "off" and .empty and .failure == null' >/dev/null 2>&1 <<<"$first"; then pass=true; else pass=false; fi
    record M1 "$pass" "my turn: the app opens on it; with nothing connected it is empty and shows no failure" "$first"
    shot 02b-my-turn-unconnected
  fi
  open_inbox
  ab fill '[data-quick-add-row] [role=combobox]' "$title" >/dev/null 2>>"$log" && ab press Enter >/dev/null 2>>"$log"
  local found
  found=$(page find-task.js "$(jq -cn --arg t "$title" '{title: $t, timeoutMs: 20000}')")
  if jq -e '.found' >/dev/null 2>&1 <<<"$found"; then pass=true; else pass=false; fi
  record B4 "$pass" "task: quick add shows li[data-task-id] and GET /api/v1/tasks has it" "$found"
  shot 03-task-created
  aria 03-task-created

  ab reload >/dev/null 2>>"$log"
  wait_app
  ab wait 1000 >/dev/null 2>>"$log"
  found=$(page find-task.js "$(jq -cn --arg t "$title" '{title: $t, timeoutMs: 20000}')")
  if jq -e '.found' >/dev/null 2>&1 <<<"$found" && [[ $(ab get url 2>>"$log") == "$base/" ]]; then pass=true; else pass=false; fi
  record B5 "$pass" "task: a reload stays on the Inbox, with the task still listed and served by the API" "$found"
  shot 04-after-reload

  if [[ $target == prod ]]; then
    local d1
    d1=$(cf d1 query "$d1_id" --sql "SELECT COUNT(*) AS users, SUM(email = '$prod_email') AS matching FROM users" 2>>"$log" | jq -c '.[0].results[0]' 2>/dev/null)
    if jq -e '.matching == 1' >/dev/null 2>&1 <<<"$d1"; then pass=true; else pass=false; fi
    record B6 "$pass" "d1: one users row for $prod_email (read-only query)" "${d1:-null}"
  fi

  local sw
  for _ in 1 2 3; do
    sw=$(page sw.js '{"timeoutMs":20000}')
    jq -e '.registration.active == "activated" and .trust.lastCheck != null' >/dev/null 2>&1 <<<"$sw" && break
  done
  echo "$sw" >"$out/service-worker.json"
  if jq -e '.passed and .registration.active == "activated"' >/dev/null 2>&1 <<<"$sw"; then pass=true; else pass=false; fi
  record B7 "$pass" "service worker: installed, trust lastCheck.passed with no cause" "$sw"
}

scenario() { curl -s -m 5 "$(jq -r .OBSERVATION_URL <<<"$fake_env")/scenario/$1" >/dev/null; }
see() {
  page my-turn.js "$(jq -c --argjson more "${1:-null}" '{secrets: [.OBSERVATION_CLIENT_ID, .OBSERVATION_CLIENT_SECRET]} + $more' <<<"$fake_env")"
}
expect_my_turn() {
  local id=$1 name=$2 rule=$3 seen=$4
  echo "$seen" >"$out/$id.json"
  if jq -e "(.leaked == 0) and (.pwned | not) and (.markup == 0) and (.overflow | not) and ($rule)" >/dev/null 2>&1 <<<"$seen"; then pass=true; else pass=false; fi
  record "$id" "$pass" "my turn: $name" "$seen"
}

my_turn() {
  local observation size width app_tab before opened tab
  observation=$(jq -r .OBSERVATION_URL <<<"$fake_env")
  ab set viewport 1280 800 >/dev/null 2>>"$log"
  browser_open=1
  ab open "$base" >/dev/null 2>>"$log"
  wait_app
  in_app=1
  page prefs.js >"$out/prefs-before.json"
  ab wait '[data-setup-skip]' --timeout 20000 >/dev/null 2>>"$log"
  ab click '[data-setup-skip]' >/dev/null 2>>"$log" && skipped_setup=1
  ab wait --fn "!document.querySelector('[data-setup]')" --timeout 20000 >/dev/null 2>>"$log"
  expect_my_turn M2 "nothing waiting is an empty page" '.path == "/my-turn" and .api.state == "ready" and .empty and .failure == null' "$(see)"
  shot m2-empty

  local name reason
  for name in timeout:timeout down:unreachable forbidden:refused login:refused html:unreadable; do
    reason=${name#*:} name=${name%%:*}
    scenario "$name"
    ab open "$base/my-turn" >/dev/null 2>>"$log"
    expect_my_turn "M3-$name" "observation $name is shown as $reason" ".api.status == 200 and .failure == \"$reason\" and (.empty | not)" "$(see '{"until":"[data-my-turn-failure]"}')"
    shot "m3-$name"
  done

  for size in 1280x800 390x844; do
    width=${size%x*}
    ab set viewport "$width" "${size#*x}" >/dev/null 2>>"$log"
    scenario many
    ab open "$base/my-turn" >/dev/null 2>>"$log"
    expect_my_turn "M4-$width" "four items to decide, and the runs, at $width px" '.decide == 4 and .running and .detail == null' "$(see '{"until":"[data-lane=running]"}')"
    shot "m4-$width-list"
    ab click '[data-lane=running] button[aria-expanded]' >/dev/null 2>>"$log"
    shot "m4-$width-background"
    ab click '[data-work-item="intervention:h_000000000001:1:approval"]' >/dev/null 2>>"$log"
    ab wait '[data-work-open]' --timeout 10000 >/dev/null 2>>"$log"
    ab wait 500 >/dev/null 2>>"$log"
    expect_my_turn "M5-$width" "an item opens with the link to answer it, at $width px" ".detail == \"intervention:h_000000000001:1:approval\" and .answerHref == \"$observation/inbox/h_000000000001%3A1%3Aapproval\"" "$(see)"
    shot "m5-$width-item"
    before=$(ab tab list --json 2>>"$log" | jq -c '.data.tabs')
    app_tab=$(jq -r '.[] | select(.active) | .tabId' <<<"$before")
    ab click '[data-work-open]' >/dev/null 2>>"$log"
    ab wait 1000 >/dev/null 2>>"$log"
    opened=$(ab tab list --json 2>>"$log" | jq -c --argjson before "$before" '[.data.tabs[] | select(.tabId as $id | $before | all(.tabId != $id)) | {tabId, url}]')
    if jq -e --arg url "$observation/inbox/h_000000000001%3A1%3Aapproval" 'length == 1 and .[0].url == $url' >/dev/null 2>&1 <<<"$opened"; then pass=true; else pass=false; fi
    record "M6-$width" "$pass" "my turn: the link opens one new tab, at the item in observation, at $width px" "$opened"
    ab tab "$app_tab" >/dev/null 2>>"$log"
    for tab in $(jq -r '.[].tabId' <<<"$opened"); do ab tab close "$tab" >/dev/null 2>>"$log"; done
  done

  scenario hostile
  ab set viewport 1280 800 >/dev/null 2>>"$log"
  ab open "$base/my-turn" >/dev/null 2>>"$log"
  see '{"until":"[data-work-item]"}' >/dev/null
  ab click '[data-work-item]' >/dev/null 2>>"$log"
  ab wait '[data-work-open]' --timeout 10000 >/dev/null 2>>"$log"
  ab wait 500 >/dev/null 2>>"$log"
  expect_my_turn M7 "markup and instructions in outside text stay text" '.detail != null and .decide == 2' "$(see)"
  shot m7-hostile

  my_turn_failures
}

open_scenario() {
  scenario "$1"
  ab open "$base/my-turn" >/dev/null 2>>"$log"
  see '{"until":"[data-lane], [data-empty-state=\"my-turn\"]"}' >/dev/null
}

my_turn_failures() {
  local size width
  local failed='[data-work-item="execution:h_000000000002:3"]' second="$session-b"
  for size in 1280x800 390x844; do
    width=${size%x*}
    ab set viewport "$width" "${size#*x}" >/dev/null 2>>"$log"
    open_scenario limited
    expect_my_turn "M8-$width" "five failures of three issues are one to decide and two to retry later, at $width px" '.api.items == 3 and .decide == 1 and .running and .waiting == 0' "$(see)"
    ab click '[data-lane=running] button[aria-expanded]' >/dev/null 2>>"$log"
    expect_my_turn "M8-$width-later" "the two wait in the background, at $width px" '.waiting == 2 and .clearable == 3' "$(see '{"until":"[data-lane=running] [data-work-item]"}')"
    shot "m8-$width-limited"
  done

  open_scenario retry-past
  expect_my_turn M8-past "a failure whose time to retry has passed is to decide" '.decide == 1 and (.running | not)' "$(see)"
  open_scenario repeated
  ab click '[data-lane=decide] li [data-work-clear]' >/dev/null 2>>"$log"
  expect_my_turn M9-390 "one tap clears a failure on a phone and opens nothing" '.empty and .detail == null' "$(see '{"until":"[data-empty-state=\"my-turn\"]"}')"
  shot m9-390-cleared
  ab click '[data-toast-undo]' >/dev/null 2>>"$log"
  expect_my_turn M9-390-undo "Undo in the toast brings it back" '.decide == 1 and .detail == null' "$(see '{"until":"[data-lane=decide]"}')"

  ab set viewport 1280 800 >/dev/null 2>>"$log"
  open_scenario repeated
  ab hover "$failed" >/dev/null 2>>"$log"
  ab click '[data-lane=decide] li [data-work-clear]' >/dev/null 2>>"$log"
  expect_my_turn M9-clear "one press clears a failure" '.empty and .decide == 0 and .api.items == 1' "$(see '{"until":"[data-empty-state=\"my-turn\"]"}')"
  shot m9-cleared
  ab wait 1500 >/dev/null 2>>"$log"
  agent-browser --session "$second" open "$base/my-turn" >/dev/null 2>>"$log"
  expect_my_turn M9-device "it stays cleared on another device" '.empty and .decide == 0 and .api.items == 1' "$(session=$second see '{"until":"[data-empty-state=\"my-turn\"]"}')"
  agent-browser --session "$second" close >/dev/null 2>&1
  open_scenario failed-later
  expect_my_turn M9-again "the same run failing again is listed again" '.decide == 1' "$(see '{"until":"[data-lane=decide]"}')"
  open_scenario failed-anew
  expect_my_turn M9-anew "a new run failing is listed again" '.decide == 1' "$(see '{"until":"[data-lane=decide]"}')"
  open_scenario full-failures
  expect_my_turn M10 "200 failures of 100 issues are 100 rows" '.api.items == 100 and .decide == 100' "$(see)"
  shot m10-full
}

urgent_write() {
  page urgent.js "$(jq -cn --arg m "$1" --arg p "$2" --argjson b "$3" '{write: {method: $m, path: $p, body: $b}}')"
}
urgent_task() {
  urgent_write POST /api/v1/tasks "$(jq -cn --arg t "$title $1" --argjson more "$2" '{title: $t} + $more')" | jq -r '.id // empty'
}
expect_urgent() {
  local id=$1 name=$2 rule=$3 want=$4 seen
  for _ in 1 2 3; do
    seen=$(page urgent.js "$(jq -cn --arg p "$title" --argjson w "$want" '{prefix: $p} + $w')")
    jq -e '.asExpected' >/dev/null 2>&1 <<<"$seen" && break
  done
  echo "$seen" >"$out/$id.json"
  if jq -e ".asExpected and (.overflow | not) and ($rule)" >/dev/null 2>&1 <<<"$seen"; then pass=true; else pass=false; fi
  record "$id" "$pass" "urgent: $name" "$seen"
}

urgent() {
  local undated late parent sub other second="$session-b"
  ab set viewport 1280 800 >/dev/null 2>>"$log"
  browser_open=1
  ab open "$base" >/dev/null 2>>"$log"
  wait_app
  in_app=1
  page prefs.js >"$out/prefs-before.json"
  ab wait '[data-setup-skip]' --timeout 20000 >/dev/null 2>>"$log"
  ab click '[data-setup-skip]' >/dev/null 2>>"$log" && skipped_setup=1
  ab wait --fn "!document.querySelector('[data-setup]')" --timeout 20000 >/dev/null 2>>"$log"

  ab open "$base/urgent" >/dev/null 2>>"$log"
  ab wait '[data-empty-state="urgent"]' --timeout 20000 >/dev/null 2>>"$log"
  expect_urgent U1 "its address opens an empty list, between Upcoming and Anytime, with no count" \
    '.path == "/urgent" and .empty and (.destinations | .[index("urgent") - 1] == "upcoming" and .[index("urgent") + 1] == "anytime")' '{"titles":[],"pill":null}'
  shot u1-empty

  undated=$(urgent_task undated '{"priority":1}')
  late=$(urgent_task late '{"priority":1,"due":{"date":"2020-03-02"}}')
  parent=$(urgent_task ordinary '{"priority":2}')
  sub=$(urgent_task subtask "$(jq -cn --arg p "$parent" '{priority: 1, parent_id: $p}')")
  other=$(urgent_task done '{"priority":1}')
  urgent_write PATCH "/api/v1/tasks/$other" "{\"completed_at\":$(date +%s)000}" >/dev/null
  ab reload >/dev/null 2>>"$log"
  expect_urgent U2 "tasks made over the API with priority 1 are listed and counted; P2 and completed ones are not" 'true' '{"titles":["undated","late","subtask"],"pill":3}'
  shot u2-1280

  ab fill '[data-quick-add-row] [role=combobox]' "$title added" >/dev/null 2>>"$log" && ab press Enter >/dev/null 2>>"$log"
  ab wait 1500 >/dev/null 2>>"$log"
  expect_urgent U3 "a task added in Urgent gets priority 1, on the server too" '.task.priority == 1' '{"titles":["undated","late","subtask","added"],"pill":4,"api":"added"}'

  agent-browser --session "$second" set viewport 390 844 >/dev/null 2>>"$log"
  agent-browser --session "$second" open "$base/urgent" >/dev/null 2>>"$log"
  session=$second expect_urgent U4 "a second device at 390 px lists the same tasks; the tabs are the default ones" '.tabs == ["my-turn","today","upcoming","projects"]' '{"titles":["undated","late","subtask","added"]}'
  session=$second shot u4-390
  agent-browser --session "$second" click "[data-task-id=\"$undated\"] [data-check-mark]" >/dev/null 2>>"$log"
  session=$second expect_urgent U5-here "completing a task there takes it off" 'true' '{"titles":["late","subtask","added"]}'
  expect_urgent U5-device "it leaves the first device too, and its count" '.task.completed' '{"titles":["late","subtask","added"],"pill":3,"api":"undated"}'

  urgent_write PATCH "/api/v1/tasks/$late" '{"priority":4}' >/dev/null
  expect_urgent U6 "priority 4 over the API takes a task off" '.task.priority == 4' '{"titles":["subtask","added"],"pill":2,"api":"late"}'

  ab wait --fn "navigator.serviceWorker.controller != null" --timeout 30000 >/dev/null 2>>"$log"
  ab set offline on >/dev/null 2>>"$log"
  ab reload >/dev/null 2>>"$log"
  expect_urgent U7-offline "offline, a reload of its address shows the list" '.online | not' '{"titles":["subtask","added"],"pill":2}'
  ab click "[data-task-id=\"$sub\"] [data-check-mark]" >/dev/null 2>>"$log"
  expect_urgent U7-complete "a task completed offline leaves at once" '.online | not' '{"titles":["added"],"pill":1}'
  shot u7-offline
  ab set offline off >/dev/null 2>>"$log"
  ab reload >/dev/null 2>>"$log"
  ab wait 3000 >/dev/null 2>>"$log"
  expect_urgent U7-online "back online, the server has it completed" '.online and .task.completed' '{"titles":["added"],"pill":1,"api":"subtask"}'

  ab press g >/dev/null 2>>"$log"; ab press i >/dev/null 2>>"$log"
  ab wait --fn "location.pathname !== '/urgent'" --timeout 5000 >/dev/null 2>>"$log"
  ab press g >/dev/null 2>>"$log"; ab press Shift+U >/dev/null 2>>"$log"
  ab wait --fn "location.pathname === '/urgent'" --timeout 5000 >/dev/null 2>>"$log"
  expect_urgent U8 "g then Shift+U opens it from the Inbox" '.path == "/urgent"' '{"titles":["added"],"pill":1}'
  ab open "$base" >/dev/null 2>>"$log"
  wait_app
}

areas_write() {
  page areas.js "$(jq -cn --arg m "$1" --arg p "$2" --argjson b "$3" '{write: {method: $m, path: $p, body: $b}}')"
}
expect_areas() {
  local id=$1 name=$2 rule=$3 want=$4 seen
  for _ in 1 2 3; do
    seen=$(page areas.js "$want")
    jq -e '.asExpected' >/dev/null 2>&1 <<<"$seen" && break
  done
  echo "$seen" >"$out/$id.json"
  if jq -e ".asExpected and (.overflow | not) and ($rule)" >/dev/null 2>&1 <<<"$seen"; then pass=true; else pass=false; fi
  record "$id" "$pass" "areas: $name" "$seen"
}
add_project() {
  if [[ $1 == areas ]]; then
    ab click '[data-testid="sidebar-areas"] [data-new-area]' >/dev/null 2>>"$log"
  else
    ab click '[data-testid="sidebar-projects"] [data-group-actions] [aria-haspopup]' >/dev/null 2>>"$log"
    ab wait '[role=menu] [role=menuitem]:first-of-type' --timeout 5000 >/dev/null 2>>"$log"
    ab click '[role=menu] [role=menuitem]:first-of-type' >/dev/null 2>>"$log"
  fi
  ab wait '[data-new-project-form] input' --timeout 5000 >/dev/null 2>>"$log"
  ab fill '[data-new-project-form] input' "$2" >/dev/null 2>>"$log"
  ab press Enter >/dev/null 2>>"$log"
  ab wait --fn "[...document.querySelectorAll('[data-testid=\"sidebar-$1\"] [data-project-id]')].some((b) => b.textContent.includes('$2'))" --timeout 10000 >/dev/null 2>>"$log"
}
project_menu() {
  ab hover "[data-project-row=\"$1\"]" >/dev/null 2>>"$log"
  ab click "[data-project-row=\"$1\"] button[aria-haspopup]" >/dev/null 2>>"$log"
  ab wait '[role=menu] [data-action=delete]' --timeout 5000 >/dev/null 2>>"$log"
}

areas() {
  local contracts sales task second="$session-b" before
  ab set viewport 1280 800 >/dev/null 2>>"$log"
  browser_open=1
  ab open "$base" >/dev/null 2>>"$log"
  wait_app
  in_app=1
  page prefs.js >"$out/prefs-before.json"
  ab wait '[data-setup-skip]' --timeout 20000 >/dev/null 2>>"$log"
  ab click '[data-setup-skip]' >/dev/null 2>>"$log" && skipped_setup=1
  ab wait --fn "!document.querySelector('[data-setup]')" --timeout 20000 >/dev/null 2>>"$log"
  ab open "$base/inbox" >/dev/null 2>>"$log"
  ab wait '[data-testid="sidebar-areas"]' --timeout 20000 >/dev/null 2>>"$log"

  expect_areas A1 "with no area the heading, its add button and one line stay under Projects; no Favourites" \
    '.groups[0:2] == ["projects","areas"] and .hint and .add and (.favourites | not)' '{"areas":[]}'
  shot a1-empty

  add_project areas Accounting; add_project areas Contracts; add_project areas Sales
  add_project projects Website; add_project projects Booking
  expect_areas A2 "areas and projects made from their own headings are areas and projects on the server" \
    '(.server | map(select(.area) | .name) | sort) == ["Accounting","Contracts","Sales"] and (.server | length) == 5' '{"areas":["Accounting","Contracts","Sales"],"projects":["Website","Booking"],"server":5}'
  [[ $pass == true ]] || { say "areas: the rest needs the five projects of A2, stopped"; return; }
  before=$(jq -c '[.server[] | select(.area | not) | .position]' "$out/A2.json")
  sales=$(jq -r '.server[] | select(.name == "Sales") | .id' "$out/A2.json")
  contracts=$(jq -r '.server[] | select(.name == "Contracts") | .id' "$out/A2.json")
  shot a2-1280

  ab focus "[data-project-id=\"$sales\"]" >/dev/null 2>>"$log"
  ab press Alt+ArrowUp >/dev/null 2>>"$log"
  ab wait 2500 >/dev/null 2>>"$log"
  expect_areas A3 "Alt+Up moves an area among the areas, and no project's position changes" \
    "([.server[] | select(.area | not) | .position] == $before) and ([.server[] | select(.area)] | sort_by(.position) | map(.name)) == [\"Accounting\",\"Sales\",\"Contracts\"]" '{"areas":["Accounting","Sales","Contracts"],"projects":["Website","Booking"],"server":5}'

  project_menu "$contracts"
  ab click '[role=menu] [data-action=flow]' >/dev/null 2>>"$log"
  ab wait '[data-action=flow-parallel]' --timeout 5000 >/dev/null 2>>"$log"
  ab click '[data-action=flow-parallel]' >/dev/null 2>>"$log"
  ab wait 2500 >/dev/null 2>>"$log"
  expect_areas A4 "the Flow menu turns an area into a project" \
    '(.server | map(select(.area) | .name) | sort) == ["Accounting","Sales"]' '{"areas":["Accounting","Sales"],"has":"Contracts","server":5}'
  areas_write PATCH "/api/v1/projects/$contracts" '{"flow_mode":"area"}' >/dev/null
  expect_areas A4-back "set to Area on another device, it is back among the areas, in its place" 'true' '{"areas":["Accounting","Sales","Contracts"],"projects":["Website","Booking"]}'

  task=$(areas_write POST /api/v1/tasks "$(jq -cn --arg t "$title sales" --arg p "$sales" '{title: $t, project_id: $p}')" | jq -r '.id // empty')
  ab open "$base/project/$sales" >/dev/null 2>>"$log"
  ab wait "li[data-task-id=\"$task\"]" --timeout 60000 >/dev/null 2>>"$log"
  expect_areas A5 "an area's page lists its task, with no ring and no percentage" '.tasks == 1 and (.progress | not)' '{"areas":["Accounting","Sales","Contracts"]}'
  shot a5-area
  project_menu "$sales"
  ab click '[role=menu] [data-action=delete]' >/dev/null 2>>"$log"
  ab wait '[role=alertdialog], [role=dialog]' --timeout 5000 >/dev/null 2>>"$log"
  shot a6-confirm
  ab click '[data-testid="confirm-dialog"] [data-autofocus] + button' >/dev/null 2>>"$log"
  ab wait 2500 >/dev/null 2>>"$log"
  ab open "$base/trash" >/dev/null 2>>"$log"
  ab wait "[data-trash-id=\"$sales\"]" --timeout 20000 >/dev/null 2>>"$log"
  expect_areas A6 "deleted, it leaves Areas and is in the Trash" \
    "(.trash | index(\"$sales\") != null) and (.server | map(.name) | index(\"Sales\") | not)" '{"areas":["Accounting","Contracts"],"server":4}'
  shot a6-trash
  ab click "[data-trash-id=\"$sales\"] button[aria-haspopup]" >/dev/null 2>>"$log"
  ab wait '[role=menu] [data-action=restore]' --timeout 5000 >/dev/null 2>>"$log"
  ab click '[role=menu] [data-action=restore]' >/dev/null 2>>"$log"
  ab wait 2500 >/dev/null 2>>"$log"
  ab open "$base/project/$sales" >/dev/null 2>>"$log"
  ab wait "li[data-task-id=\"$task\"]" --timeout 20000 >/dev/null 2>>"$log"
  expect_areas A7 "restored, it is back in its place with its task" '.tasks == 1' '{"areas":["Accounting","Sales","Contracts"],"server":5}'

  ab wait --fn "navigator.serviceWorker.controller != null" --timeout 30000 >/dev/null 2>>"$log"
  ab set offline on >/dev/null 2>>"$log"
  ab reload >/dev/null 2>>"$log"
  expect_areas A8 "offline, a reload shows both groups" '.online | not' '{"areas":["Accounting","Sales","Contracts"],"projects":["Website","Booking"]}'
  ab set offline off >/dev/null 2>>"$log"

  for n in 1 2 3 4 5 6 7 8; do areas_write POST /api/v1/projects "{\"name\":\"Client $n\"}" >/dev/null; done
  for n in 1 2 3; do areas_write POST /api/v1/projects "{\"name\":\"Area $n\",\"flow_mode\":\"area\"}" >/dev/null; done
  agent-browser --session "$second" set viewport 390 844 >/dev/null 2>>"$log"
  agent-browser --session "$second" open "$base/projects" >/dev/null 2>>"$log"
  agent-browser --session "$second" wait '[data-to-areas]' --timeout 60000 >/dev/null 2>>"$log"
  session=$second expect_areas A9 "a phone lists ten projects, then six areas, under the same four tabs" \
    '.tabs == ["my-turn","today","upcoming","projects"] and .sides == ["project","area"]' '{"cards":{"project":10,"area":6}}'
  session=$second shot a9-390
  agent-browser --session "$second" click '[data-to-areas]' >/dev/null 2>>"$log"
  agent-browser --session "$second" wait 700 >/dev/null 2>>"$log"
  session=$second expect_areas A9-areas "one tap on the first heading brings all six areas on screen" '.areasOnScreen == 6' '{"cards":{"project":10,"area":6}}'
  session=$second shot a9-390-areas
  agent-browser --session "$second" click '[data-phone-header] button' >/dev/null 2>>"$log"
  agent-browser --session "$second" wait --fn "document.querySelector('aside[data-sidebar] [data-testid=\"sidebar-areas\"]')?.getBoundingClientRect().left >= 0" --timeout 10000 >/dev/null 2>>"$log"
  session=$second expect_areas A9-drawer "the drawer has Projects, then Areas" '.groups[0:2] == ["projects","areas"]' '{}'
  session=$second shot a9-390-drawer
  ab open "$base" >/dev/null 2>>"$log"
  wait_app
}

# as_agent <method> <path> [json] [client id]: sets st and leaves the answer in $secrets/a
expect_places() {
  local id=$1 name=$2 rule=$3 seen=null
  for _ in $(seq 1 30); do
    seen=$(page task-areas.js "$(jq -c '{area: .sales}' <<<"$made")")
    jq -e "$rule" >/dev/null 2>&1 --argjson m "$made" <<<"$seen" && break
    ab wait 500 >/dev/null 2>>"$log"
  done
  echo "$seen" >"$out/$id.json"
  if jq -e --argjson m "$made" "(.overflow | not) and ($rule)" >/dev/null 2>&1 <<<"$seen"; then pass=true; else pass=false; fi
  record "$id" "$pass" "task-areas: $name" "$(jq -c 'del(.tasks)' <<<"$seen")"
}
made_id() { jq -r ".$1" <<<"$made"; }
go_to() {
  ab open "$base$1" >/dev/null 2>>"$log"
  ab wait "$2" --timeout 30000 >/dev/null 2>>"$log"
}
choose_area() {
  go_to "/task/$1" '[data-fact=project]'
  if [[ $(ab get count '[data-fact=area] button' 2>>"$log") == 0 ]]; then
    ab click '[data-add-property] button[aria-haspopup]' >/dev/null 2>>"$log"
    ab wait '[role=menu] [data-action=area]' --timeout 5000 >/dev/null 2>>"$log"
    ab click '[role=menu] [data-action=area]' >/dev/null 2>>"$log"
  else
    ab click '[data-fact=area] button' >/dev/null 2>>"$log"
  fi
  ab wait '[data-facet-editor] [role=option]' --timeout 5000 >/dev/null 2>>"$log"
  page task-areas.js "$(jq -cn --argjson pick "$2" '{pick: $pick}')" >>"$log"
  ab wait --fn "!document.querySelector('[data-facet-editor]')" --timeout 10000 >/dev/null 2>>"$log"
}
header_menu() {
  ab click ':is([data-page-header], [data-phone-header]) button[aria-haspopup=menu]' >/dev/null 2>>"$log"
  ab wait "[role=menu] [data-action=$1]" --timeout 5000 >/dev/null 2>>"$log"
  ab click "[role=menu] [data-action=$1]" >/dev/null 2>>"$log"
}
themed() {
  shot "$1"
  ab set media dark >/dev/null 2>>"$log"; ab wait 400 >/dev/null 2>>"$log"
  shot "$1-dark"
  ab set media light >/dev/null 2>>"$log"
}
count_page() { [[ $1 == 390 ]] && go_to /projects "[data-project-card=\"$(made_id sales)\"]"; }
task_areas_at() {
  local w=$1 height=$2 made sales site quote weekly title_field=':is([data-inline-title], textarea[role=combobox][class*=font-semibold])'
  ab set viewport "$w" "$height" >/dev/null 2>>"$log"
  go_to /inbox main
  made=$(page task-areas.js "$(jq -cn --arg w "$w" --arg p "$title_prefix" '{seed: {
    projects: {site: {name: "Website \($w)"}, sales: {name: "Sales \($w)", flow_mode: "area"}},
    tasks: {quote: {title: ($p + "Send the quote"), project: "site"}, plain: {title: ($p + "New header"), project: "site"}, only: {title: ($p + "Call back"), project: "sales"},
      weekly: {title: ($p + "Weekly call"), project: "site", due: {date: (now | strflocaltime("%Y-%m-%d"))}, recurrence: "every week"}}}}')")
  sales=$(made_id sales) site=$(made_id site) quote=$(made_id quote) weekly=$(made_id weekly)
  jq -e 'length == 6 and all(.[]; type == "string")' >/dev/null 2>&1 <<<"$made" || { record "T$w-0" false "task-areas: the projects and tasks are made" "$made"; return; }

  choose_area "$quote" "\"Sales $w\""
  expect_places "T$w-1" "an area chosen in a task's details is above its project, and both are on the server" \
    '.facts == ["area","project"] and any(.tasks[]; .id == $m.quote and .project == $m.site and .area == $m.sales)'
  themed "t$w-1-task"
  choose_area "$weekly" "\"Sales $w\""

  go_to "/project/$sales" "li[data-task-id=\"$quote\"]"
  expect_places "T$w-2" "the area lists its own task and the two of the project, which name the project" \
    ".rows | (keys | sort) == ([\$m.quote, \$m.weekly, \$m.only] | sort) and .[\$m.quote].place == \"Website $w\" and .[\$m.weekly].place == \"Website $w\" and .[\$m.only].place == null"
  themed "t$w-2-area"
  count_page "$w"
  expect_places "T$w-2-count" "its count is 3, each task once" '.count == 3'
  go_to "/project/$site" "li[data-task-id=\"$quote\"]"
  expect_places "T$w-2-project" "the project names the area of the two, and none on the third" \
    ".rows | length == 3 and .[\$m.quote].place == \"Sales $w\" and .[\$m.plain].place == null"
  themed "t$w-2-project"

  go_to "/project/$sales" "li[data-task-id=\"$quote\"]"
  if [[ $w == 390 ]]; then
    ab click "li[data-task-id=\"$quote\"] [data-row-title]" >/dev/null 2>>"$log"
  else
    ab hover "li[data-task-id=\"$quote\"]" >/dev/null 2>>"$log"
    ab click "li[data-task-id=\"$quote\"] [data-row-action=edit]" >/dev/null 2>>"$log"
  fi
  ab wait "$title_field" --timeout 10000 >/dev/null 2>>"$log"
  ab focus "$title_field" >/dev/null 2>>"$log"
  ab press Meta+a >/dev/null 2>>"$log"
  ab keyboard type "${title_prefix}Send the new quote" >/dev/null 2>>"$log"
  ab press Enter >/dev/null 2>>"$log"
  ab wait 1000 >/dev/null 2>>"$log"
  go_to "/project/$site" "li[data-task-id=\"$quote\"]"
  expect_places "T$w-3" "renamed from the area, it has the new name in the project: one task" \
    '(.rows[$m.quote].title | contains("Send the new quote")) and ([.tasks[] | select((.title | endswith("Send the new quote")))] | length) == 1'

  choose_area "$quote" null
  expect_places "T$w-4" "No area leaves it in its project" 'any(.tasks[]; .id == $m.quote and .project == $m.site and .area == null)'
  go_to "/project/$sales" "li[data-task-id=\"$weekly\"]"
  expect_places "T$w-4-area" "and takes it off the area's list" '(.rows | has($m.quote) | not) and (.rows | has($m.only))'
  choose_area "$quote" "\"Sales $w\""

  header_menu duplicate
  expect_places "T$w-5" "a duplicate is in both too" '[.tasks[] | select(.title | contains("Send the new quote"))] | length == 2 and all(.[]; .project == $m.site and .area == $m.sales)'

  go_to "/project/$sales" "li[data-task-id=\"$weekly\"]"
  ab click "li[data-task-id=\"$weekly\"] [data-check-mark]" >/dev/null 2>>"$log"
  expect_places "T$w-6" "completing a repeating task in the area leaves a record and a next one, both in both" \
    '[.tasks[] | select((.title | endswith("Weekly call")) and .project == $m.site)] | (map(.done) | sort) == [false, true] and all(.[]; .area == $m.sales)'
  count_page "$w"
  expect_places "T$w-6-count" "the copy is counted, the record is not" '.count == 4'

  go_to "/project/$sales" "li[data-task-id=\"$quote\"]"
  header_menu delete
  ab wait '[data-testid="confirm-dialog"]' --timeout 5000 >/dev/null 2>>"$log"
  ab click '[data-testid="confirm-dialog"] [data-autofocus] + button' >/dev/null 2>>"$log"
  expect_places "T$w-7" "the area is deleted" '.areaDeleted'
  go_to "/project/$site" "li[data-task-id=\"$quote\"]"
  expect_places "T$w-7-project" "its project's tasks stay, with no area named, and keep area_id" \
    '.rows[$m.quote].place == null and (.rows | has($m.weekly)) and any(.tasks[]; .id == $m.quote and .area == $m.sales and (.deleted | not))'

  go_to /trash "[data-trash-id=\"$sales\"]"
  ab click "[data-trash-id=\"$sales\"] button[aria-haspopup]" >/dev/null 2>>"$log"
  ab wait '[role=menu] [data-action=restore]' --timeout 5000 >/dev/null 2>>"$log"
  ab click '[role=menu] [data-action=restore]' >/dev/null 2>>"$log"
  expect_places "T$w-8" "the area is restored" '.areaDeleted | not'
  go_to "/project/$sales" "li[data-task-id=\"$quote\"]"
  expect_places "T$w-8-area" "with its own task and those of the project" '.rows | has($m.only) and has($m.quote) and has($m.weekly) and length == 4'
}
task_areas() {
  browser_open=1
  ab set viewport 1280 800 >/dev/null 2>>"$log"
  ab open "$base" >/dev/null 2>>"$log"
  wait_app
  in_app=1
  page prefs.js >"$out/prefs-before.json"
  ab wait '[data-setup-skip]' --timeout 20000 >/dev/null 2>>"$log"
  ab click '[data-setup-skip]' >/dev/null 2>>"$log" && skipped_setup=1
  ab wait --fn "!document.querySelector('[data-setup]')" --timeout 20000 >/dev/null 2>>"$log"
  task_areas_at 1280 800
  task_areas_at 390 844
  ab set viewport 1280 800 >/dev/null 2>>"$log"
  ab open "$base" >/dev/null 2>>"$log"
  wait_app
}

as_agent() {
  local args=(-s -m 30 -o "$secrets/a" -w '%{http_code}' -X "$1" -H "CF-Access-Client-Id: ${4:-$agent_client}" -H 'Content-Type: application/json')
  [[ -s "$secrets/agent-key" ]] && args+=(-H @"$secrets/agent-key")
  [[ -n ${3:-} ]] && args+=(-d "$3")
  st=$(curl "${args[@]}" "$base$2")
}
expect_agents() {
  local id=$1 name=$2 want=$3 seen
  for _ in 1 2 3; do
    seen=$(page agents.js "$(jq -cn --arg p "$title" --arg m "$agent_name" --argjson w "$want" '{prefix: $p, madeBy: $m, want: $w}')")
    jq -e '.asExpected' >/dev/null 2>&1 <<<"$seen" && break
  done
  echo "$seen" >"$out/$id.json"
  if jq -e '.asExpected and (.overflow | not) and .markup == 0' >/dev/null 2>&1 <<<"$seen"; then pass=true; else pass=false; fi
  record "$id" "$pass" "agents: $name" "$seen"
}
expect_answers() {
  local id=$1 name=$2 got=$3 want=$4
  if [[ $got == "$want" ]]; then pass=true; else pass=false; fi
  record "$id" "$pass" "agents: $name" "$(jq -cn --arg g "$got" --arg w "$want" '{got: $g, want: $w}')"
}

agents() {
  local theirs made memo got name method path body width
  ab set viewport 1280 800 >/dev/null 2>>"$log"
  browser_open=1
  ab open "$base" >/dev/null 2>>"$log"
  wait_app
  in_app=1
  page prefs.js >"$out/prefs-before.json"
  ab wait '[data-setup-skip]' --timeout 20000 >/dev/null 2>>"$log"
  ab click '[data-setup-skip]' >/dev/null 2>>"$log" && skipped_setup=1
  ab wait --fn "!document.querySelector('[data-setup]')" --timeout 20000 >/dev/null 2>>"$log"

  as_agent GET /api/v1/agent/tasks
  expect_answers G1 "the service token without a key gets nothing" "$st" 401
  ab open "$base/settings/ai/agents" >/dev/null 2>>"$log"
  ab wait '[data-agent-new]' --timeout 20000 >/dev/null 2>>"$log"
  shot g2-1280-none
  ab click '[data-agent-new]' >/dev/null 2>>"$log"
  ab fill '[data-testid=new-agent] input' "$agent_name" >/dev/null 2>>"$log" && ab press Enter >/dev/null 2>>"$log"
  ab wait '[data-agent-new-key]' --timeout 10000 >/dev/null 2>>"$log"
  ab click '[data-agent-new-key]' >/dev/null 2>>"$log"
  ab wait '[data-agent-secret] code' --timeout 10000 >/dev/null 2>>"$log"
  (umask 077; printf 'document.querySelector("[data-agent-secret] code").textContent' | ab eval --stdin 2>/dev/null | jq -r '"X-OpenTodo-Agent-Key: \(.)"' >"$secrets/agent-key")
  expect_agents G2 "Settings makes an agent and a key, shown once" "{\"agents\":[\"$agent_name\"],\"keys\":1,\"secretShown\":true}"
  ab reload >/dev/null 2>>"$log"
  ab wait '[data-agent-row] button' --timeout 20000 >/dev/null 2>>"$log"
  ab click '[data-agent-row] button' >/dev/null 2>>"$log"
  expect_agents G2-again "opened again, the key is listed and its value is not" '{"keys":1,"secretShown":false}'
  ab press Escape >/dev/null 2>>"$log"
  for width in 1280 390; do
    ab set viewport "$width" 844 >/dev/null 2>>"$log"
    ab wait 600 >/dev/null 2>>"$log"
    shot "g2-$width-list"
    ab click '[data-agent-row] button' >/dev/null 2>>"$log"
    ab wait '[data-agent-keys]' --timeout 10000 >/dev/null 2>>"$log"
    ab wait 600 >/dev/null 2>>"$log"
    shot "g2-$width-agent"
    ab press Escape >/dev/null 2>>"$log"
  done
  ab set viewport 1280 800 >/dev/null 2>>"$log"

  theirs=$(urgent_task theirs '{"priority":3}')
  ab open "$base/urgent" >/dev/null 2>>"$log"
  ab wait '[data-empty-state="urgent"]' --timeout 20000 >/dev/null 2>>"$log"
  as_agent POST /api/v1/agent/tasks "$(jq -cn --arg t "$title made" '{title: $t, priority: 1}')"
  made=$(jq -r '.id // empty' "$secrets/a")
  expect_answers G3 "curl adds an urgent task" "$st" 201
  expect_agents G3-screen "the open Urgent list shows it with the agent's name" "{\"rows\":[{\"title\":\"made\",\"agent\":\"$agent_name\"}]}"
  as_agent POST "/api/v1/agent/tasks/$theirs/urgent"
  expect_answers G4 "curl marks a person's task urgent" "$st $(jq -r .priority "$secrets/a")" "200 1"
  expect_agents G4-screen "it joins the open Urgent list" "{\"rows\":[{\"title\":\"made\",\"agent\":\"$agent_name\"},{\"title\":\"theirs\",\"agent\":null}]}"
  shot g4-1280-urgent

  memo='Disk is **91%** full <img src=x onerror=alert(1)> [log](javascript:void)'
  as_agent POST "/api/v1/agent/tasks/$theirs/comments" "$(jq -cn --arg b "$memo" '{body: $b}')"
  expect_answers G5 "curl adds a comment" "$st" 201
  for width in 1280 390; do
    ab set viewport "$width" 844 >/dev/null 2>>"$log"
    ab open "$base/task/$theirs" >/dev/null 2>>"$log"
    expect_agents "G5-$width" "the task shows the comment under the agent's name, cleaned, at $width px" "{\"memos\":[{\"author\":\"$agent_name\",\"text\":\"Disk is 91% full <img src=x onerror=alert(1)> log\"}]}"
    shot "g5-$width-comment"
    if [[ $width == 1280 ]]; then
      ab eval "(async () => { for (const b of document.querySelectorAll('[aria-haspopup=menu]')) { if (!b.querySelector('svg') || b.closest('[data-sidebar-primary], aside, nav, article')) continue; b.click(); await new Promise((r) => setTimeout(r, 300)); if (document.querySelector('[data-open-history]')) return; b.click(); } })()" >/dev/null 2>>"$log"
      ab wait '[data-open-history]' --timeout 5000 >/dev/null 2>>"$log"
      ab click '[data-open-history]' >/dev/null 2>>"$log"
      expect_agents G5-history "Version history names the agent that made it urgent" '{"history":true}'
      shot g5-1280-history
    fi
    ab open "$base/task/$made" >/dev/null 2>>"$log"
    expect_agents "G6-$width" "the task it made says who added it, at $width px" '{"madeBy":true}'
    shot "g6-$width-made"
    ab open "$base/urgent" >/dev/null 2>>"$log"
    expect_agents "G6-$width-list" "the list names it on the task it made only, at $width px" "{\"rows\":[{\"title\":\"made\",\"agent\":\"$agent_name\"},{\"title\":\"theirs\",\"agent\":null}]}"
    shot "g6-$width-list"
  done
  ab set viewport 1280 800 >/dev/null 2>>"$log"

  got=""
  while read -r name method path body; do
    as_agent "$method" "$path" "$body"
    got+="$name:$st "
  done <<REFUSED
complete PATCH /api/v1/agent/tasks/$made {"completed_at":1}
delete DELETE /api/v1/agent/tasks/$made
lower POST /api/v1/agent/tasks/$made/urgent {"priority":4}
extra POST /api/v1/agent/tasks {"title":"x","completed_at":1}
rest-complete PATCH /api/v1/tasks/$made {"completed_at":1}
rest-delete DELETE /api/v1/tasks/$made
sync POST /api/v1/sync {"device":"d","cursor":0,"ops":[]}
export GET /api/v1/export
my-turn GET /api/v1/my-turn
agents GET /api/v1/agents
REFUSED
  expect_answers G7 "completing, deleting, lowering, unknown fields and every other address are refused" "$got" \
    "complete:403 delete:403 lower:400 extra:400 rest-complete:403 rest-delete:403 sync:403 export:403 my-turn:403 agents:403 "
  as_agent GET /api/v1/agent/tasks '' other.access
  expect_answers G7-client "another service token is refused with the same key" "$st" 403
  as_agent GET "/api/v1/agent/tasks/$made"
  expect_answers G7-after "the task is still open and unchanged" "$(jq -r '"\(.title == $t) \(.completed_at) \(.priority)"' --arg t "$title made" "$secrets/a")" "true null 1"

  ab open "$base/settings/ai/agents" >/dev/null 2>>"$log"
  ab wait '[data-agent-row] button' --timeout 20000 >/dev/null 2>>"$log"
  ab click '[data-agent-row] button' >/dev/null 2>>"$log"
  ab wait '[data-agent-toggle]' --timeout 10000 >/dev/null 2>>"$log"
  got=""
  for name in stopped again; do
    ab click '[data-agent-toggle]' >/dev/null 2>>"$log"
    ab wait 1500 >/dev/null 2>>"$log"
    as_agent GET /api/v1/agent/tasks
    got+="$name:$st "
  done
  ab click '[data-agent-delete]' >/dev/null 2>>"$log"
  ab wait '[data-testid=confirm-dialog]' --timeout 10000 >/dev/null 2>>"$log"
  shot g8-delete
  ab eval "[...document.querySelectorAll('[data-testid=confirm-dialog] button')].at(-1)?.click()" >/dev/null 2>>"$log"
  ab wait 1500 >/dev/null 2>>"$log"
  as_agent GET /api/v1/agent/tasks
  got+="deleted:$st"
  expect_answers G8 "stopping, starting and deleting the agent count from the next request" "$got" "stopped:401 again:200 deleted:401"
  ab open "$base/urgent" >/dev/null 2>>"$log"
  expect_agents G8-stays "its task keeps the agent's name after that" "{\"rows\":[{\"title\":\"made\",\"agent\":\"$agent_name\"},{\"title\":\"theirs\",\"agent\":null}]}"
  if grep -rqF "$(sed 's/^[^:]*: //' "$secrets/agent-key")" "$out"; then pass=false; else pass=true; fi
  record G9 "$pass" "agents: the key is in no log or evidence of this run" null
  ab open "$base" >/dev/null 2>>"$log"
  wait_app
}

screen_paths='["/my-turn","/inbox","/today","/upcoming","/urgent","/someday","/anytime","/completed","/assigned","/day","/week","/month","/quarter","/plan","/labels","/locations","/projects","/routines","/routines/runs","/routines/starters","/routines/new","/views","/views/new","/triage","/trash","/activity","/ask","/help","/review","/review/monthly","/waiting","/stats","/habits","/goals","/focus","/notes","/notes?view=graph","/notes?view=stream","/notes/resurface","/import","/settings/import","/share","/settings"]'
settings_sections='["account","appearance","general","features","notifications","capture","workspaces","ai","integrations","data","people","server","about"]'

# walk <browser session> <width> <paths json>: opens each path in the page, writes what it saw
walk() {
  local who=$1 width=$2 paths=$3 part
  jq -c '_nwise(12)' <<<"$paths" | while IFS= read -r part; do
    session=$who page screens.js "$(jq -cn --argjson p "$part" '{paths: $p, quietMs: 350, maxMs: 1500}')" </dev/null
  done | jq -sc '{visits: map(.visits[]?), links: (map(.links[]?) | unique)}' >"$out/screens-$width.json"
}

screens_at() {
  local who=$1 size=$2 width=${2%x*} seeded=$3 paths pages
  agent-browser --session "$who" set viewport "$width" "${size#*x}" >/dev/null 2>>"$log"
  agent-browser --session "$who" open "$base" >/dev/null 2>>"$log"
  session=$who wait_app
  agent-browser --session "$who" wait '[data-setup-skip]' --timeout 10000 >/dev/null 2>>"$log" \
    && agent-browser --session "$who" click '[data-setup-skip]' >/dev/null 2>>"$log"
  agent-browser --session "$who" wait 1500 >/dev/null 2>>"$log"
  walk "$who" "$width-settings" "$(jq -c 'map("/settings/" + .)' <<<"$settings_sections")"
  pages=$(jq -c '[.links[] | select(startswith("/settings/"))]' "$out/screens-$width-settings.json")
  paths=$(jq -cn --argjson a "$screen_paths" --argjson b "$pages" --argjson c "$seeded" '$a + $c + $b | unique')
  walk "$who" "$width" "$paths"
}

screens() {
  local task project note seeded size width visits bad seen
  local second="$session-b"
  ab set viewport 1280 800 >/dev/null 2>>"$log"
  browser_open=1
  ab open "$base" >/dev/null 2>>"$log"
  wait_app
  in_app=1
  page prefs.js >"$out/prefs-before.json"
  make() { ab eval "fetch('/api/v1/$1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify($2) }).then((r) => r.json()).then((r) => r.id)" 2>>"$log" | jq -r .; }
  project=$(make projects "{ name: '$title' }")
  task=$(make tasks "{ title: '$title', project_id: '$project' }")
  note=$(make notes "{ title: '$title', description: 'text' }")
  seeded=$(jq -cn --arg t "$task" --arg p "$project" --arg n "$note" '["/task/" + $t, "/project/" + $p, "/notes/" + $n]')

  seen=$(node "$here/install-check.mjs" "$(ab get cdp-url 2>>"$log")" "$base" 2>>"$log")
  if jq -e '.installabilityErrors == [] and .manifestErrors == [] and .start == "/" and (.icons | length > 0)' >/dev/null 2>&1 <<<"$seen"; then pass=true; else pass=false; fi
  record S1 "$pass" "install: the browser reads the manifest behind Access and finds nothing against installing" "${seen:-null}"
  local file files=""
  for file in / /sw.js /manifest.webmanifest $(jq -r '.icons[]?' <<<"${seen:-null}"); do
    get "$file"; files+="$file:$st "
  done
  if [[ $files == *manifest.webmanifest:200* ]] && ! grep -qE ':([^2]|2[^0])' <<<"$files"; then pass=true; else pass=false; fi
  record S2 "$pass" "install: a signed-in person reads the start page, the service worker, the manifest and its icons" "$(jq -Rn --arg f "$files" '$f')"
  get /manifest.webmanifest none
  if [[ $(awk '/^HTTP/ {print $2; exit}' "$secrets/h") == 302 ]]; then pass=true; else pass=false; fi
  record S3 "$pass" "install: without the Access cookie the manifest is still refused" "\"$hops\""

  screens_at "$session" 1280x800 "$seeded" &
  local wide=$!
  screens_at "$second" 390x844 "$seeded" &
  local narrow=$!
  wait "$wide" "$narrow"
  skipped_setup=1

  for width in 1280 390; do
    visits=$(jq -c '.visits' "$out/screens-$width.json")
    if jq -e --argjson n "$(jq length <<<"$screen_paths")" 'length > $n + 20 and all(.crashed | not) and all(.overflow | not) and all(.text > 0)' >/dev/null 2>&1 <<<"$visits"; then pass=true; else pass=false; fi
    record "S4-$width" "$pass" "screens: every screen and settings page opens at $width px" \
      "$(jq -c '{opened: length, wrong: map(select(.crashed or .overflow or .text == 0) | {path, crashed, overflow, text})}' <<<"$visits")"
  done
  bad=$(jq -sc '[.[] | select(.url | startswith("/cdn-cgi/") | not) | select(.status >= 300 and .status != 304)
      | select((.signedIn | not) and .status == 302 and ((.to // "") | startswith("/cdn-cgi/")) | not)
      | select((.url == "/manifest.webmanifest" and (.signedIn | not) and .at < $until) | not)]
      | group_by(.method + " " + (.url | split("?")[0]) + " " + (.status | tostring))
      | map({request: (.[0].method + " " + (.[0].url | split("?")[0])), status: .[0].status, times: length})' \
    --argjson until "$(jq '[.visits[].at] | min' "$out/screens-1280-settings.json")" "$requests")
  echo "$bad" >"$out/failed-requests.json"
  if [[ $bad == "[]" ]]; then pass=true; else pass=false; fi
  record S5 "$pass" "screens: no request of any screen is answered with 302, 404 or another failure" "$bad"
  local moved
  moved=$(jq -c --argjson want '{"/routines":"/","/settings/import":"/settings/data","/settings/ai":"/settings/ai/agents","/settings/integrations":"/settings/integrations/app-links","/settings/notifications":"/settings/notifications/reminders"}' \
    '[.visits[] | select($want[.path]) | {path, shown, want: $want[.path]}]' "$out/screens-1280.json")
  if jq -e 'length == 5 and all(.shown == .want)' >/dev/null 2>&1 <<<"$moved"; then pass=true; else pass=false; fi
  record S6 "$pass" "screens: the address of something this edition lacks opens a page that is there" "$moved"

  local due how rang seen_after out_of
  due=$(ab eval "fetch('/api/v1/reminders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ task_id: '$task', kind: 'absolute', fire_at: Date.now() + 3000 }) }).then((r) => r.status)" 2>>"$log")
  ab open "$base/" >/dev/null 2>>"$log"
  wait_app
  if ab wait '[data-reminder-done]' --timeout 40000 >/dev/null 2>>"$log"; then rang=true; else rang=false; fi
  shot screens-reminder
  record S7 "$rang" "screens: a reminder appears in the open app when it is due" "\"create answered $due\""
  for how in here everywhere delete; do
    ab open "$base/settings/account/security" >/dev/null 2>>"$log"
    ab wait '#sessions button' --timeout 20000 >/dev/null 2>>"$log"
    [[ $how == here ]] && shot screens-security
    seen=$(page leave.js "$(jq -cn --arg h "$how" '{how: $h}')")
    out_of=$(jq -r '.redirect // empty' <<<"$seen")
    [[ $out_of == "$base/cdn-cgi/access/logout?"* ]] && { ab open "$out_of" >/dev/null 2>>"$log"; wait_app; }
    seen_after=$(jq -sc --argjson at "$(jq '.at // 0' <<<"$seen")" '[.[] | select(.at >= $at and (.url | test("/auth/logout|/me$|sign-out-everywhere|/cdn-cgi/access/|/auth/continue"))) | "\(.method) \(.url | sub("[?].*"; "")) \(.status) \(if .signedIn then "in" else "out" end)"]' "$requests")
    case $how in
      here) jq -e 'index("POST /api/v1/auth/logout 200 in")' >/dev/null <<<"$seen_after" && pass=true || pass=false ;;
      everywhere) jq -e 'index("POST /api/v1/me/sign-out-everywhere 200 in") and index("POST /api/v1/auth/logout 200 in")' >/dev/null <<<"$seen_after" && pass=true || pass=false ;;
      delete) jq -e 'index("DELETE /api/v1/me 204 in") and index("POST /api/v1/auth/logout 200 in")' >/dev/null <<<"$seen_after" && pass=true || pass=false ;;
    esac
    jq -e 'index("GET /cdn-cgi/access/logout 302 in") and index("GET /api/v1/auth/continue 302 out") and index("GET /cdn-cgi/access/login 302 out")' >/dev/null <<<"$seen_after" || pass=false
    record "S8-$how" "$pass" "screens: leaving the account from Settings ($how) goes through" "$(jq -cn --argjson p "${seen:-null}" --argjson r "$seen_after" '{page: $p, requests: $r}')"
  done
  ab open "$base/" >/dev/null 2>>"$log"
  wait_app
}

cleanup_browser() {
  [[ $browser_open == 1 ]] || return 0
  if [[ $in_app != 1 ]]; then ab close >/dev/null 2>&1; return 0; fi
  local origin
  origin=$(ab get url 2>/dev/null | origin_of)
  if [[ $origin == "$base" ]]; then
    local removed
    removed=$(page delete-tasks.js "$(jq -cn --arg p "$title_prefix" '{prefix: $p}')")
    if jq -e '.left == 0' >/dev/null 2>&1 <<<"$removed"; then pass=true; else pass=false; fi
    record C1 "$pass" "cleanup: verification tasks deleted and purged" "$removed"
    if [[ $skipped_setup == 1 ]]; then
      local values restored
      values=$(jq -c '{values: {first_run: (.first_run.value // ""), welcome: (.welcome.value // "")}}' "$out/prefs-before.json" 2>/dev/null || echo '{"values":{"first_run":"","welcome":""}}')
      restored=$(page restore-prefs.js "$values")
      if jq -e '.status == 200 and .rejected == [] and .applied == 2' >/dev/null 2>&1 <<<"$restored"; then pass=true; else pass=false; fi
      record C2 "$pass" "cleanup: first_run and welcome written back through POST /api/v1/sync" "$restored"
      ab reload >/dev/null 2>>"$log"
      if ab wait '[data-setup="welcome"]' --timeout 30000 >/dev/null 2>>"$log"; then pass=true; else pass=false; fi
      record C3 "$pass" "cleanup: the first-run setup shows again after reload" "$(page state.js)"
      shot 05-after-restore
    fi
  else
    record C1 false "cleanup: browser is not on $base, nothing removed" "\"$origin\""
  fi
  ab close >/dev/null 2>&1
  agent-browser --session "$session-b" close >/dev/null 2>&1
}

take_prod_lock() {
  lock="${OTCF_ARTIFACTS:-$repo/artifacts/verify}/.prod.lock"
  if ! mkdir "$lock" 2>/dev/null; then
    local holder
    holder=$(cat "$lock/pid" 2>/dev/null)
    if [[ -n $holder ]] && kill -0 "$holder" 2>/dev/null; then
      record D0 false "doctor: no other prod run is active (Access codes and test tasks would collide)" "$(jq -cn --arg p "$holder" '{lock_pid: $p}')"
      lock=""
      return 1
    fi
    say "taking over a stale prod lock (pid ${holder:-unknown} is gone)"
  fi
  echo $$ >"$lock/pid"
}

finish() {
  trap - EXIT INT TERM
  cleanup_browser
  [[ -n ${lock:-} ]] && rm -rf "$lock"
  if [[ -n $dev_pid ]] && kill -0 "$dev_pid" 2>/dev/null; then
    kill -TERM "$dev_pid" 2>/dev/null
    for _ in $(seq 1 10); do kill -0 "$dev_pid" 2>/dev/null || break; sleep 1; done
    kill -0 "$dev_pid" 2>/dev/null && kill -KILL "$dev_pid" 2>/dev/null
    say "stopped dev.mjs pid $dev_pid"
  fi
  if [[ -n $fake_pid ]] && kill -0 "$fake_pid" 2>/dev/null; then kill -TERM "$fake_pid"; say "stopped fake-observation.mjs pid $fake_pid"; fi
  rm -rf "$secrets"
  local rc
  if [[ ! -s $checks ]]; then rc=2
  elif jq -se 'all(.pass)' "$checks" >/dev/null; then rc=0
  elif jq -se 'any(.[]; (.id | test("^(L0|D0)$")) and (.pass | not))' "$checks" >/dev/null; then rc=2
  else rc=1; fi
  jq -sc --arg run "$run_id" --arg target "$target" --arg mode "$mode" --argjson rc "$rc" \
    '{run: $run, target: $target, mode: $mode, exit: $rc, passed: (map(select(.pass)) | length), failed: map(select(.pass | not) | .id)}' \
    "$checks" >"$out/summary.json"
  say "summary: $(cat "$out/summary.json")"
  say "evidence: $out"
  exit "$rc"
}
trap finish EXIT
trap 'exit 130' INT TERM

say "verify-opentodo-cf $target $mode -> $out"
if [[ $target == local ]]; then
  launch_local || exit 2
else
  base=$prod_base
  take_prod_lock || exit 2
fi
doctor || exit 2
[[ $mode == doctor ]] && exit 0
[[ $mode == all || $mode == edge ]] && edge
[[ $mode == all || $mode == browser ]] && browser
[[ $mode == my-turn ]] && my_turn
[[ $mode == urgent ]] && urgent
[[ $mode == areas ]] && areas
[[ $mode == task-areas ]] && task_areas
[[ $mode == agents ]] && agents
[[ $mode == screens ]] && screens
exit 0
