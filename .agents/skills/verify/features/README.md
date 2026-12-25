# Features

| File | Covers | Run it when you change |
| --- | --- | --- |
| [sign-in.md](sign-in.md) | sign in, allowlist, sign out | `app.ts`, sessions |
| [send-message.md](send-message.md) | sending, partial failure, replay | `src/`, `smtpgmail.php`, `php.ts` |
| [check-input.md](check-input.md) | phone and message rules | `src/ReminderDelivery.php`, `index.php` |
| [direct-requests.md](direct-requests.md) | requests that skip the form | `app.ts`, `http-server.ts`, `php.ts` |

## Preconditions for every file

Launch and Doctor from [SKILL.md](../SKILL.md) passed in this shell. Then paste the helpers. They refuse to run until Doctor has passed.

```sh
pw() { gate && browser "$@"; }
quiet() { local out; out=$(pw --raw "$@") || { echo "FAILED: $*"; echo "$out"; return 1; }; }
inside() { gate && dk exec -w /tmp "$APP" "$@"; }
tap() { quiet click "getByRole('button', { name: '$1' })"; }
show_page() { pw --raw eval "() => document.querySelector('main').innerText"; }
open_page() { quiet goto "$URL/"; show_page; }
account() { inside sh -c 'echo "$1" > sub' sh "$1"; }
enter() { account "$1" && quiet cookie-clear && quiet goto "$URL/" && tap 'Sign in with Sidequest' && show_page; }
send() { quiet goto "$URL/" && quiet fill "getByRole('textbox', { name: 'Phone number' })" "$1" && quiet fill "getByRole('textbox', { name: 'Message' })" "$2" && tap 'Send message' && show_page; }
sent_mail() { gate && inside cat mail.jsonl | tee "${EVIDENCE:?run Launch first}/mail.jsonl"; }
count() { inside sh -c 'wc -l < mail.jsonl'; }
status_of() { gate && web -o /dev/null -w '%{http_code}\n' "$@"; }
```

`enter NAME` signs in as that account; only `sender` is on the allowlist. `show_page` prints the page. `sent_mail` prints every message that reached the stand-in mail server, one line per gateway.

## Proof rules

- Give the page text and the `sent_mail` or `count` line together.
- Any `FAILED:` line is a finding.
- Each file starts with its own sign-in, so the files can run in any order. Compare counts before and after, not with a fixed total.
