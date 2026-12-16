# email-to-sms-form

A PHP form that sends messages immediately through email-to-SMS gateways; it does not schedule reminders.

## Local setup

Use Composer and a PHP version satisfying the patch-level requirements in [composer.json](composer.json), with the filter, OpenSSL and session extensions. Install the locked dependencies:

```sh
composer install --no-interaction --no-scripts --no-plugins
```

Before sending, configure these environment variables in the PHP server's environment:

- `REMINDER_SMTP_USERNAME`: Gmail SMTP username
- `REMINDER_SMTP_PASSWORD`: the account's SMTP credential
- `REMINDER_FROM_ADDRESS`: the verified sender email address

Keep credentials out of source control and publicly served files; rotate any previously committed credentials before reuse. The application does not read `.env` files. It uses Gmail SMTPS (`smtp.gmail.com:465`); missing configuration prevents sending and returns an unavailable response.

`composer dev` serves the app at `https://email-to-sms-form.localhost/index.php` through [Portless](https://github.com/vercel-labs/portless) (`npm install -g portless`); its first run may ask for `sudo` to bind port 443 and trust a local certificate.

## Delivery contract

Messages are sent as literal UTF-8 text, not interpreted as HTML or local attachment paths.

The app attempts every configured carrier gateway without discovering the recipient's carrier. Providers may no longer offer email-to-SMS delivery. SMTP acceptance does not confirm arrival on a phone, and retrying after partial or unconfirmed acceptance can duplicate messages.

Open `index.php` with cookies enabled. Each form includes a single-use `submission` token. The server consumes it before validation and delivery. Replaying the POST, including after a timeout, returns HTTP 409 without sending again. Missing tokens and expired sessions also return 409. Open a fresh form to correct an error or intentionally send again. A fresh form can duplicate an earlier delivery.

The last 20 outstanding forms per session stay valid until session expiry. Use a locking PHP session handler (the default file handler works) with shared storage across workers handling the same session. Only random tokens are stored for this feature.

HTTP results omit recipient lists, message contents and SMTP diagnostics.

Before any public deployment, review access control/rate limiting and carrier availability. The application has no authentication.

## Offline checks

```sh
composer check-platform-reqs --lock
composer validate --strict
composer check
```

The tests use fake delivery outcomes and an in-memory SMTP adapter, and unset SMTP configuration for entrypoint checks. They require the installed dependencies but no credentials, and do not contact SMTP servers or send notifications.

Run `composer audit --locked` separately when network access is available; it queries the advisory service and is not an offline check.

### Git hooks

Install [hk](https://hk.jdx.dev/getting_started.html) 2.15 or newer and run `hk install` once in your clone. The pre-commit hook formats whitespace and lints staged PHP. The pre-push hook verifies your PHP platform, installs locked dependencies, validates the manifest, and runs the full suite on your local PHP version. Install dependencies during setup and push from a clean checkout of the branch you are pushing so the hook checks that tree.

### CI matrix

With [act](https://github.com/nektos/act) and Docker, run the four PHP jobs and their aggregate check from a clean checkout:

```sh
act push -W .github/workflows/ci.yml -j ci \
  -P ubuntu-24.04=ghcr.io/catthehacker/ubuntu:act-24.04 \
  -P ubuntu-slim=ghcr.io/catthehacker/ubuntu:act-24.04 \
  --container-daemon-socket -
```

act copies the repository into separate containers. Keep this behavior so the PHP jobs each install their own dependencies. The Dependabot merge workflow is triggered by a completed GitHub Actions run for a GitHub PR and uses GitHub's workflow token.
