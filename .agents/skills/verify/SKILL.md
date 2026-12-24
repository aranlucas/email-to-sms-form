---
name: verify
description: Verify the email-to-SMS form by running the real Node server, PHP pages and PHPMailer against a loopback sign-in provider and mail server, then driving it in a headless browser. Use before shipping a change to sign-in, the form, delivery or CGI handling; skip for docs-only or test-only changes.
---

# Verify email-to-sms-form

`npm run check` covers the suites. This drives the whole path a sender uses: sign-in, form, PHP, SMTP. The stand-ins in `tests/verify/` replace only Sidequest and the socket to Gmail, so no text can leave the machine. No secrets. Run everything from the repository root in one shell.

## Launch

Ports 8000 (fixed in `server.ts`), 4543 and 4525 must be free. `php-cgi` must be on PATH. `$OUT` holds the session database.

```sh
OUT=$(mktemp -d); REPO=$PWD; mkdir $OUT/bin
composer install --no-interaction --no-scripts --no-plugins && npm ci --ignore-scripts
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=127.0.0.1 -keyout $OUT/key.pem -out $OUT/cert.pem 2>/dev/null
printf '#!/bin/sh\nexec %s -d auto_prepend_file=%s "$@"\n' "$(command -v php-cgi)" $REPO/tests/verify/smtp-socket.php > $OUT/bin/php-cgi; chmod +x $OUT/bin/php-cgi
echo sender > $OUT/sub; touch $OUT/mail.jsonl
(cd $OUT; exec env PATH="$OUT/bin:$PATH" BETTER_AUTH_URL=https://127.0.0.1:4543 BETTER_AUTH_CLIENT_ID=verify BETTER_AUTH_CLIENT_SECRET=stub BETTER_AUTH_SECRET=$(openssl rand -hex 32) REMINDER_SENDER_SUBS=sender REMINDER_SMTP_USERNAME=stub REMINDER_SMTP_PASSWORD=stub REMINDER_FROM_ADDRESS=verify@example.test node --import $REPO/tests/verify/stand-ins.ts $REPO/server.ts) > $OUT/app.log 2>&1 & APP=$!
curl -sk -o /dev/null -w '%{http_code}\n' --retry 20 --retry-delay 1 --retry-all-errors https://127.0.0.1:4543/
echo '{"browser":{"contextOptions":{"ignoreHTTPSErrors":true}}}' > $OUT/pw.json
pw() { (cd "$OUT" && npx -y @playwright/cli@latest -s=email-to-sms "$@"); }
quiet() { pw "$@" | grep -A3 '^### Error'; }
write() { quiet fill "getByRole('textbox', { name: 'Phone number' })" "$1"; quiet fill "getByRole('textbox', { name: 'Message' })" "$2"; quiet click "getByRole('button', { name: 'Send message' })"; pw --raw eval "document.querySelector('main').innerText"; }
```

Ready at `401`, the signed-out page.

## Drive

1. Sign in and send. Expect `Gateways accepted your message` and five lines, one per gateway, whose text is the literal `<b>Hi</b> & "0" ñ`, not HTML.

   ```sh
   pw open --config=$OUT/pw.json https://127.0.0.1:4543/
   pw click "getByRole('button', { name: 'Sign in with Sidequest' })"
   pw screenshot --filename=form.png
   write "(202) 555-0100" '<b>Hi</b> & "0" ñ'; cat $OUT/mail.jsonl
   ```

2. Replay. Resubmitting the same POST must say `Form no longer active` and leave the count at 5.

   ```sh
   quiet reload; pw --raw eval "document.querySelector('h1').innerText"; wc -l < $OUT/mail.jsonl
   ```

3. Partial and invalid. Expect `Some gateways accepted your message` with one `"ok":false`, then `Check your message` twice with the count still 10.

   ```sh
   quiet goto https://127.0.0.1:4543/; write "+1 202 555 0100" "PARTIAL please"; tail -5 $OUT/mail.jsonl | grep -c '"ok":false'
   quiet goto https://127.0.0.1:4543/; write "555-0100" "too short a number"
   quiet goto https://127.0.0.1:4543/; write "2025550100" "   "; wc -l < $OUT/mail.jsonl
   ```

4. Attack the server. Expect `401` signed out, `403` for a foreign origin, `404` for a source file, `413` for an oversized body, `403` from PHP run without Node.

   ```sh
   code() { curl -sk -o /dev/null -w '%{http_code}\n' "$@"; }
   code -H 'origin: https://127.0.0.1:4543' -d 'email=2025550100&message=x' https://127.0.0.1:4543/smtpgmail.php
   code -H 'origin: https://evil.test' -d 'email=2025550100' https://127.0.0.1:4543/smtpgmail.php
   code https://127.0.0.1:4543/src/ReminderForm.php
   head -c 70000 /dev/zero | tr '\0' x > $OUT/big; code -H 'origin: https://127.0.0.1:4543' --data-binary @$OUT/big https://127.0.0.1:4543/smtpgmail.php
   env -i PATH="$PATH" REDIRECT_STATUS=200 REQUEST_METHOD=GET SCRIPT_FILENAME=$REPO/index.php php-cgi | head -1
   ```

5. A shared account that is not on the allowlist gets `Access denied.` after signing in.

   ```sh
   echo stranger > $OUT/sub; quiet goto https://127.0.0.1:4543/
   pw click "getByRole('button', { name: 'Sign out' })"; pw click "getByRole('button', { name: 'Sign in with Sidequest' })"
   pw --raw eval "document.querySelector('main').innerText"
   ```

Real Sidequest sign-in, Gmail and arrival on a phone stay unverified. A real send texts a person: get the user's explicit go-ahead and number first.

## Clean up

```sh
pw close; kill $APP
```

Screenshots and `mail.jsonl` stay in `$OUT`.

## Report

List the journeys driven, the values printed, and the screenshot paths. Say that sign-in and the mail server were stand-ins. If launch failed, quote `$OUT/app.log`.
