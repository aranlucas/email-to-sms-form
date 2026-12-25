---
name: verify
description: Verify the email-to-SMS form by running the real Node server, PHP pages and PHPMailer in a container that has no route out, with a stand-in sign-in provider and mail server, then driving it in a headless browser. Use before shipping a change to sign-in, the form, delivery or CGI handling; skip for docs-only or test-only changes.
---

# Verify email-to-sms-form

`npm run check` covers the suites. This drives the whole path a sender uses: sign-in, form, PHP, SMTP. No secrets are needed.

**No text can be sent.** `tests/verify/` replaces the sign-in provider and PHPMailer's socket to Gmail, and the container has no route to any outside address. It can still open ports that other containers on this machine publish; the app never does. Doctor checks both. A real send texts a person: get the user's explicit go-ahead and number first.

## Launch

Needs Docker, Node, `curl` and Chrome, but not PHP or Composer. Run everything from the repository root in one zsh or bash shell. The run uses a copy of your working tree without ignored or `.env*` files, a temporary home folder and free ports, so two runs can go side by side.

```sh
REPO=$PWD EVIDENCE=${VERIFY_EVIDENCE:-$(mktemp -d)} RUN=$(mktemp -d) APP= NET= URL= SUMS= CHECKED=; COPY=$RUN/app
DOCKER=$(docker context inspect -f '{{.Endpoints.docker.Host}}')
iso() { env -i PATH="$PATH" HOME="${RUN:?}/home" TMPDIR="${TMPDIR:-/tmp}" "$@" < /dev/null; }
dk() { iso DOCKER_HOST="$DOCKER" DOCKER_CONFIG="$RUN/docker" docker "$@"; }
box() { dk run --init --label "verify=$RUN" "$@"; }
tool() { box --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$COPY:/app" -v "$RUN/bin:/out" -w /app "$@"; }
files() { comm -23 <(git --no-optional-locks -C "$REPO" ls-files -co --exclude-standard | sort -u) <(git --no-optional-locks -C "$REPO" ls-files -d | sort -u) | grep -vE '(^|/)\.env'; }
sums() { files | (cd "$REPO" && tr '\n' '\0' | xargs -0 shasum 2> /dev/null); }
web() { iso curl -s --cacert "$RUN/cert.pem" "$@"; }
tree() { local p; for p in $(pgrep -P "$1"); do echo "$p"; tree "$p"; done; }
track() { ps -ww -o pid=,lstart=,command= -p "$( (echo "$1"; tree "$1") | paste -sd, -)" >> "$RUN/procs"; }
alive() { ps -ww -o pid=,lstart=,command= -p "$(awk '{print $1}' "$RUN/procs" | paste -sd, -)" 2> /dev/null | grep -Fxf "$RUN/procs" | awk '{print $1}'; }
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
  [ -n "$RUN" ] && mkdir -p "$EVIDENCE" "$RUN/home" "$RUN/docker" "$RUN/bin" "$COPY" && : > "$RUN/procs" || return 1
  SUMS=$(sums); files | tar -C "$REPO" -cf - -T - | tar -xf - -C "$COPY" || return 1
  echo 'auto_prepend_file=/app/tests/verify/smtp-socket.php' > "$RUN/smtp.ini"
  echo '{"browser":{"launchOptions":{"args":["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]},"contextOptions":{"ignoreHTTPSErrors":true}}}' > "$RUN/pw.json"
  { dk pull -q php:8.5-cli && tool composer:2 composer install --no-interaction --no-progress --no-scripts --no-plugins &&
    tool node:24-trixie-slim sh -c 'npm ci --ignore-scripts && cp /usr/local/bin/node /out/node' &&
    iso npm install --silent --prefix "$RUN/cli" @playwright/cli@0.1.27; } > "$EVIDENCE/build.log" 2>&1 || return 1
  start 2>> "$EVIDENCE/build.log"
}
launch; echo "launch $?"
```

`401` (the signed-out page) and `launch 0` mean something answers; Doctor proves that it is this app. If not, read `build.log` in `$EVIDENCE`, clean up and stop. Clean up before you launch again.

## Doctor

```sh
browser() { (cd "$EVIDENCE" && iso "$RUN/cli/node_modules/.bin/playwright-cli" -s="${RUN##*/}" "$@"); }
gate() { [ -n "$RUN" ] && [ "$CHECKED" = "$RUN" ] || { echo "STOP: Doctor has not passed" >&2; return 1; }; }
is() { dk inspect -f '{{.State.Running}} {{index .Config.Labels "verify"}} {{.HostConfig.NetworkMode}}' "$1"; }
checks() {
  [ "$(is "$NET")" = "true $RUN bridge" ] && [ "$(is "$APP")" = "true $RUN container:$NET" ] && echo "containers are ours" &&
    [ "$(dk port "$NET")" = "4543/tcp -> 127.0.0.1:${URL##*:}" ] && web "$URL/" | grep -q 'Sign in with Sidequest' && echo "page is ours, on loopback only" &&
    [ -n "$SUMS" ] && [ "$SUMS" = "$(sums)" ] && echo "$SUMS" | (cd "$COPY" && shasum -c --status) && echo "code is current" &&
    sealed && [ "$(dk exec "$APP" php -r 'echo @stream_socket_client("tcp://1.1.1.1:443", $c, $e, 3) ? "open" : "blocked";')" = blocked ] && echo "no outside address can be reached" &&
    dk exec "$APP" php-cgi -i | grep -q 'auto_prepend_file.*/app/tests/verify/smtp-socket.php' && [ "$(dk exec "$APP" php -r 'echo trim(fgets(fsockopen("127.0.0.1", 4525)));')" = "220 stub" ] && echo "mail goes to the stand-in" &&
    browser open --config="$RUN/pw.json" "$URL/" > "$RUN/open.txt" && track "$(sed -n 's/.*opened with pid \([0-9]*\).*/\1/p' "$RUN/open.txt")" && [ "$(browser --raw eval '() => location.origin + " " + document.title')" = "\"$URL Sign in · Email to SMS\"" ] && echo "browser shows it"
}
doctor() { CHECKED=; checks > "${EVIDENCE:?run Launch first}/doctor.txt" 2>&1 && CHECKED=$RUN; cat "$EVIDENCE/doctor.txt"; gate; }
doctor
```

Expect all six lines. The checks stop at the first that fails, `doctor` then exits 1, and every helper refuses to run.

## Drive

[features/README.md](features/README.md) has the helpers and lists each feature. Run the files your change touches, or all four for a change to `app.ts`, `php.ts` or shared code.

## Evidence

Everything goes in `$EVIDENCE`, outside the repository. Open every screenshot. Pair each page result with the `sent_mail` lines: the page can claim a send that never reached the mail server.

## Clean up

```sh
ours() { dk ps -aq --filter "label=verify=$RUN"; }
clean() {
  local p id left; CHECKED=; [ -n "$RUN" ] && [ -f "$RUN/procs" ] || { echo "nothing was launched"; return 1; }
  [ -z "$APP" ] || dk logs "$APP" > "$EVIDENCE/app.log" 2>&1
  for p in $(alive); do track "$p"; done; browser close
  alive | xargs kill 2> /dev/null; for p in 1 2 3 4 5 6 7 8 9 10; do [ -z "$(alive)" ] && break; sleep 0.5; done; alive | xargs kill -9 2> /dev/null; sleep 0.2
  for id in $(ours); do dk rm -f "$id"; done
  left=$(ours) && [ -z "$left$(alive)" ] || { echo "STILL RUNNING: $left $(alive)"; return 1; }
  echo "all processes and containers stopped"; rm -rf "$RUN"; RUN= APP= NET=
  ls "$EVIDENCE"; echo "evidence: $EVIDENCE"; git --no-optional-locks -C "$REPO" status --short
}
clean
```

Expect `all processes and containers stopped`. This also works after a crash or a failed Launch: every container carries this run's label. The checkout must show only your own changes. The pulled images stay.

## Report

Give each step you ran, the page and `sent_mail` lines that prove it, and the evidence path. Say that sign-in and the mail server were stand-ins: real Sidequest sign-in, Gmail and arrival on a phone were not covered.
