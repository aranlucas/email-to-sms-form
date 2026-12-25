# Requests that skip the form

The Node server is the only way in. It must refuse requests from other sites, from signed-out visitors, for source files, and that are too large. PHP must refuse to run without it.

## Sub-features

- Sign-in and origin checks on a direct POST.
- Source files are not served.
- A body limit of 64 KiB.
- PHP pages run only through Node.

## How to get to it (user POV)

A visitor cannot. An attacker calls the address directly.

## Driving it with curl

Preconditions: the helpers from [README.md](README.md).

1. Post the form signed out. Expect `401`.

   ```sh
   count; status_of -H "origin: $URL" -d 'email=2025550100&message=x' "$URL/smtpgmail.php"
   ```

2. Post from another site, then without an origin. Expect `403` twice.

   ```sh
   status_of -H 'origin: https://evil.test' -d 'email=2025550100&message=x' "$URL/smtpgmail.php"; status_of -d 'email=2025550100&message=x' "$URL/smtpgmail.php"
   ```

3. Ask for source files and the session database. Expect `404` three times.

   ```sh
   status_of "$URL/src/ReminderForm.php"; status_of "$URL/app.ts"; status_of "$URL/sessions.sqlite"
   ```

4. Post more than 64 KiB. Expect `413`.

   ```sh
   gate && head -c 70000 /dev/zero | tr '\0' x > "$RUN/big" && status_of -H "origin: $URL" --data-binary "@$RUN/big" "$URL/smtpgmail.php"
   ```

5. Run both PHP pages without Node. Expect `Status: 403 Forbidden` twice. Then expect the first count again: nothing was sent.

   ```sh
   for p in index smtpgmail; do inside env REDIRECT_STATUS=200 REQUEST_METHOD=GET SCRIPT_FILENAME=/app/$p.php php-cgi | head -1; done; count
   ```

## Gotchas

- `web` and `status_of` trust only this run's certificate, so an answer from another server fails.
