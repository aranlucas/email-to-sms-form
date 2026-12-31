---
name: verify
description: Verify the email-to-SMS form by running the real Node server, PHP pages and PHPMailer in a container that has no route out, with a stand-in sign-in provider and mail server, then driving it in a headless browser. Use before shipping a change to sign-in, the form, delivery or CGI handling; skip for docs-only or test-only changes.
---

# Verify email-to-sms-form

`pnpm run check` covers the suites. This drives the whole path a sender uses: sign-in, form, PHP, SMTP. No secrets are needed.

**No text can be sent.** `tests/verify/` replaces the sign-in provider and PHPMailer's socket to Gmail, and the container has no route to any outside address. It can still open ports that other containers on this machine publish; the app never does. Doctor checks both. A real send texts a person: get the user's explicit go-ahead and number first.

## Launch

Needs Python 3, Docker, Node, `lsof`, `curl` and Chrome, but not PHP or Composer. Run everything from the repository root in one zsh or bash shell. The run uses a copy of your working tree without ignored or `.env*` files, a temporary home folder and free ports, so two runs can go side by side.

```sh
valid_run() {
  [ -n "${RUN:-}" ] && [ -n "${EVIDENCE:-}" ] && [ -n "${OWNER:-}" ] &&
    [ "$(cd "$RUN" && pwd -P)" = "$RUN" ] && [ "$(cd "$EVIDENCE" && pwd -P)" = "$EVIDENCE" ] &&
    [ -f "$RUN/.verify-run" ] && [ ! -L "$RUN/.verify-run" ] && printf '%s\n' "sms" "$RUN" "$EVIDENCE" "$OWNER" | cmp -s - "$RUN/.verify-run"
}
prepare() {
  RUN= EVIDENCE= OWNER= CHECKED=
  RUN=$(mktemp -d "${TMPDIR:-/tmp}/verify.XXXXXXXXXX") && [ -n "$RUN" ] && RUN=$(cd "$RUN" && pwd -P) &&
    EVIDENCE=${VERIFY_EVIDENCE:-$(mktemp -d "${TMPDIR:-/tmp}/verify.XXXXXXXXXX")} && [ -n "$EVIDENCE" ] && mkdir -p "$EVIDENCE" && EVIDENCE=$(cd "$EVIDENCE" && pwd -P) || return 1
  case "$EVIDENCE/" in "$RUN/"*) return 1;; esac
  OWNER=${RUN##*/}-$$
  printf '%s\n' "sms" "$RUN" "$EVIDENCE" "$OWNER" > "$RUN/.verify-run" && valid_run || return 1
  : > "$RUN/procs" || return 1
  printf 'RUN=%q EVIDENCE=%q OWNER=%q\n' "$RUN" "$EVIDENCE" "$OWNER"
}
processes() {
  valid_run && python3 - "$RUN" "$$" "$@" <<'PYTHON'
import os, subprocess, sys, time
from pathlib import Path
run, shell, mode, *args = sys.argv[1:]
records = Path(run, "procs")
def read(*cmd):
    return subprocess.check_output(cmd, text=True, errors="replace").splitlines()
def check(ok):
    if not ok: sys.exit("Incomplete inspection or stale process identity")
def scan():
    rows = [line.split(None, 2) for line in read("ps","-ww","-axo","pid=,ppid=,lstart=,command=")]
    table = {pid: (parent, info) for pid, parent, info in rows}
    cwd = read("lsof","-nP","-a","-u",str(os.getuid()),"-d","cwd","-Fpn")
    dirs = {}
    for line in cwd:
        if line.startswith("p"): current = line[1:]
        if line.startswith("n/"): dirs[current] = line[1:]
    check({shell, str(os.getpid())} <= table.keys() & dirs.keys())
    check(records.is_file() and not records.is_symlink())
    saved = dict(line.split(" ",1) for line in records.read_text().splitlines())
    for pid, identity in saved.items():
        try: os.getpgid(int(pid))
        except ProcessLookupError: continue
        check(pid in table and table[pid][1] == identity)
    live = set(saved) & table.keys()
    for pid, (_, info) in table.items():
        if " "+run+"/cli/node_modules/" in info and ("daemon" in info or [pid]==args):
            check(info.split(None, 6)[5].split("/")[-1] == "node")
            live.add(pid)
    while True:
        children = {p for p,(parent,_) in table.items() if parent in live}
        if children <= live: break
        live.update(children)
    check(all(pid in live for pid,path in dirs.items() if (path+"/").startswith(run+"/")))
    if mode == "record": check(len(args)==1 and args[0] in live)
    if mode in ("record","stop"):
        records.write_text("".join(p+" "+table[p][1]+"\n" for p in live))
    return live
live = scan()
if mode == "empty": check(not live)
if mode == "stop":
    for pid in live:
        if pid in scan(): os.kill(int(pid), 15)
    for _ in range(30):
        if not scan(): break
        time.sleep(.2)
    else: sys.exit("Still running")
PYTHON
}
DOCKER=$(docker context inspect -f '{{.Endpoints.docker.Host}}')
iso() { env -i PATH="$PATH" HOME="${RUN:?}/home" TMPDIR="${TMPDIR:-/tmp}" "$@" < /dev/null; }
dk() { iso DOCKER_HOST="$DOCKER" DOCKER_CONFIG="$RUN/docker" docker "$@"; }
box() { dk run --init --label "verify=$RUN" "$@"; }
tool() { box --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$COPY:/app" -v "$RUN/bin:/out" -w /app "$@"; }
files() { comm -23 <(git --no-optional-locks -C "$REPO" ls-files -co --exclude-standard | sort -u) <(git --no-optional-locks -C "$REPO" ls-files -d | sort -u) | grep -vE '(^|/)\.env'; }
sums() { files | (cd "$REPO" && tr '\n' '\0' | xargs -0 shasum 2> /dev/null); }
web() { iso curl -s --cacert "$RUN/cert.pem" "$@"; }
sealed() { [ "$(dk exec "$NET" sh -c 'ip route | grep -E "default|/"; ip -6 route | grep default; echo end')" = end ]; }
start() {
  NET=$(box -d --cap-add NET_ADMIN -p 127.0.0.1::4543 composer:2 sh -c 'set -- $(ip route); ip route add "$3" dev eth0 && ip route del default && ip route del $(ip route | grep -o "^[0-9.]*/[0-9]*") && touch /sealed; ip -6 route del default; exec sleep infinity') || return 1
  dk exec "$NET" sh -c 'for i in $(seq 50); do [ -e /sealed ] && exit; sleep 0.2; done; exit 1' && sealed || return 1
  URL=https://$(dk port "$NET" 4543/tcp)
  APP=$(box -d --network "container:$NET" --user "$(id -u):$(id -g)" -w /tmp -v "$COPY:/app:ro" -v "$RUN/bin/node:/usr/local/bin/node:ro" -v "$RUN/smtp.ini:/usr/local/etc/php/conf.d/verify.ini:ro" \
    -e HOME=/tmp -e BETTER_AUTH_URL="$URL" -e BETTER_AUTH_CLIENT_ID=verify -e BETTER_AUTH_CLIENT_SECRET=stub -e REMINDER_SENDER_SUBS=sender -e REMINDER_SMTP_USERNAME=stub -e REMINDER_SMTP_PASSWORD=stub -e REMINDER_FROM_ADDRESS=verify@example.test \
    php:8.5-cli sh -c 'openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=127.0.0.1 -addext subjectAltName=IP:127.0.0.1 -keyout key.pem -out new.pem && mv new.pem cert.pem && echo sender > sub && : > mail.jsonl && BETTER_AUTH_SECRET=$(openssl rand -hex 32) exec node --import /app/tests/verify/stand-ins.ts /app/server.ts') || return 1
  dk exec "$APP" sh -c 'for i in $(seq 50); do [ -e cert.pem ] && exit; sleep 0.2; done; exit 1' && dk cp -q "$APP:/tmp/cert.pem" "$RUN/cert.pem" || return 1
  web -o /dev/null -w '%{http_code}\n' --retry 40 --retry-delay 1 --retry-all-errors "$URL/"
}
launch() {
  prepare || return 1
  REPO=$PWD APP= NET= URL= SUMS= CHECKED=; COPY=$RUN/app
  [ -n "$DOCKER" ] && mkdir -p "$EVIDENCE" "$RUN/home" "$RUN/docker" "$RUN/bin" "$COPY" || return 1
  SUMS=$(sums); files | tar -C "$REPO" -cf - -T - | tar -xf - -C "$COPY" || return 1
  echo 'auto_prepend_file=/app/tests/verify/smtp-socket.php' > "$RUN/smtp.ini"
  echo '{"browser":{"launchOptions":{"args":["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]},"contextOptions":{"ignoreHTTPSErrors":true}}}' > "$RUN/pw.json"
  { dk pull -q php:8.5-cli && tool composer:2 composer install --no-interaction --no-progress --no-scripts --no-plugins &&
    tool node:24-trixie-slim sh -c 'npx --yes pnpm@12.30.1 install --frozen-lockfile --ignore-scripts && cp /usr/local/bin/node /out/node' &&
    iso npm install --silent --prefix "$RUN/cli" @playwright/cli@0.1.27; } > "$EVIDENCE/build.log" 2>&1 || return 1
  start 2>> "$EVIDENCE/build.log"
}
launch && echo "launch 0" || { echo "launch failed"; false; }
```

`401` (the signed-out page) and `launch 0` mean something answers; Doctor proves that it is this app. If not, read `build.log` in `$EVIDENCE`, clean up and stop. Clean up before you launch again.

## Doctor

```sh
browser() { (cd "$EVIDENCE" && iso "$RUN/cli/node_modules/.bin/playwright-cli" -s="${RUN##*/}" "$@"); }
gate() { valid_run && [ "$CHECKED" = "$RUN" ] || { echo "STOP: Doctor has not passed" >&2; return 1; }; }
is() { dk inspect -f '{{.State.Running}} {{index .Config.Labels "verify"}} {{.HostConfig.NetworkMode}}' "$1"; }
checks() {
  net=$(is "$NET") && app_state=$(is "$APP") && [ "$net" = "true $RUN bridge" ] && [ "$app_state" = "true $RUN container:$NET" ] && echo "containers are ours" &&
    [ "$(dk port "$NET")" = "4543/tcp -> 127.0.0.1:${URL##*:}" ] && web "$URL/" | grep -q 'Sign in with Sidequest' && echo "page is ours, on loopback only" &&
    [ -n "$SUMS" ] && [ "$SUMS" = "$(sums)" ] && echo "$SUMS" | (cd "$COPY" && shasum -c --status) && echo "code is current" &&
    sealed && [ "$(dk exec "$APP" php -r 'echo @stream_socket_client("tcp://1.1.1.1:443", $c, $e, 3) ? "open" : "blocked";')" = blocked ] && echo "no outside address can be reached" &&
    dk exec "$APP" php-cgi -i | grep -q 'auto_prepend_file.*/app/tests/verify/smtp-socket.php' && [ "$(dk exec "$APP" php -r 'echo trim(fgets(fsockopen("127.0.0.1", 4525)));')" = "220 stub" ] && echo "mail goes to the stand-in" &&
    browser open --config="$RUN/pw.json" "$URL/" > "$RUN/open.txt" && processes record "$(sed -n 's/.*opened with pid \([0-9]*\).*/\1/p' "$RUN/open.txt")" && [ "$(browser --raw eval '() => location.origin + " " + document.title')" = "\"$URL Sign in · Email to SMS\"" ] && echo "browser shows it"
}
doctor() { CHECKED=; valid_run || return 1; checks > "${EVIDENCE:?run Launch first}/doctor.txt" 2>&1 && CHECKED=$RUN; cat "$EVIDENCE/doctor.txt"; gate; }
doctor
```

Expect all six lines. The checks stop at the first that fails, `doctor` then exits 1, and every helper refuses to run.

## Drive

[features/README.md](features/README.md) has the helpers and lists each feature. Run the files your change touches, or all four for a change to `app.ts`, `php.ts` or shared code.

## Evidence

Everything goes in `$EVIDENCE`, outside the repository. Open every screenshot. Pair each page result with the `sent_mail` lines: the page can claim a send that never reached the mail server.

## Clean up

Use the Launch shell. If inspection fails, keep the run and evidence. Restore access and retry.

```sh
inventory() {
  local rows id owner
  rows=$(dk ps -a --no-trunc --filter "label=verify=$RUN" --format 'table {{.ID}}') || return 1
  [ "${rows%%$'\n'*}" = 'CONTAINER ID' ] || return 1
  IDS=()
  while IFS= read -r id; do
    [ "$id" != 'CONTAINER ID' ] || continue
    [[ "$id" =~ ^[0-9a-f]{64}$ ]] && owner=$(dk inspect -f '{{index .Config.Labels "verify"}}' "$id") && [ "$owner" = "$RUN" ] || return 1
    IDS+=("$id")
  done <<< "$rows"
}
clean() {
  local id; CHECKED=
  [ -n "$DOCKER" ] && valid_run && processes check && inventory || return 1
  for id in "$APP" "$NET"; do [ -z "$id" ] || case " ${IDS[*]} " in *" $id "*) :;; *) return 1;; esac; done
  [ -z "$APP" ] || dk logs "$APP" > "$EVIDENCE/app.log" 2>&1 || return 1
  processes stop || return 1
  for id in "${IDS[@]}"; do dk rm -f -v "$id" || return 1; done
  inventory && [ "${#IDS[@]}" = 0 ] && processes empty && valid_run && rm -rf "${RUN:?}" || return 1
  RUN=
  echo "all processes and containers stopped"; git --no-optional-locks -C "$REPO" status --short || return 1
  ls -d "$EVIDENCE"
}
clean
```

Expect `all processes and containers stopped`. This also works after a crash or a failed Launch: every container carries this run's label. The checkout must show only your own changes. The pulled images stay.

## Report

Give each step you ran, the page and `sent_mail` lines that prove it, and the evidence path. Say that sign-in and the mail server were stand-ins: real Sidequest sign-in, Gmail and arrival on a phone were not covered.
