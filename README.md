# email-to-sms-form

A PHP form that sends messages immediately through email-to-SMS gateways; it does not schedule reminders.

## Local setup

Install Node.js 24.14+ and put both `php` and `php-cgi` on PATH. Use Composer and a PHP version satisfying the patch-level requirements in [composer.json](composer.json), with the filter, OpenSSL and session extensions. Install the locked dependencies:

```sh
composer install --no-interaction --no-scripts --no-plugins
npm ci --ignore-scripts
```

### Sender access

An operator must provision each sender in [shared Auth](https://auth.aranlucas.workers.dev/account/operator). There is no public sign-up. For a new sender, the operator runs `pnpm run create-user "<email>" "<display name>"` from the shared Auth repository with its remote D1 credentials, without admin privileges. Save the generated password securely. Use the shared user ID (`sub`) for access.

In **Create client**, register a confidential web client named **Email to SMS (local)** with only the `authorization_code` grant, PKCE, HTTP Basic (`client_secret_basic`), scopes `openid profile email`, and exactly this redirect URI:

```text
https://email-to-sms-form.localhost/api/auth/callback/sidequest
```

Logout clears only the app session. Leave post-logout URLs empty. There is no hosted environment yet. For each future HTTPS origin create a separate client with that origin plus `/api/auth/callback/sidequest`.

Configure the Node process with:

- `BETTER_AUTH_URL` set to `https://email-to-sms-form.localhost` locally (no trailing slash)
- `BETTER_AUTH_CLIENT_ID` and `BETTER_AUTH_CLIENT_SECRET` from that client
- `BETTER_AUTH_SECRET`, a unique random secret (generate with `openssl rand -hex 32`)
- `REMINDER_SENDER_SUBS`, a comma-separated list of permitted shared user IDs. Restart after edits. An empty list prevents startup.

Run `composer dev` from the project root. Node binds to loopback on port 8000. Only proxy to Node, never serve the project directory or PHP directly. Leave `REMINDER_AUTHORIZED` unset. Node sets it only for an authorized CGI subprocess. Keep the writable SQLite session file (`sessions.sqlite`, initialized at startup) private and persistent. The app checks the Sidequest account for each form and submission. Sign-in requires shared Auth discovery at startup and a verified RS256 ID token. The gateway uses the access token to fetch UserInfo only after ID-token verification. The subjects must match. If UserInfo omits email, the local profile uses `<sub>@users.sidequest.invalid`. Only the subject determines access.

Before sending, configure these additional variables in the Node process for the PHP transport:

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

Before any public deployment, review the sender list, rate limiting and carrier availability.

## Offline checks

```sh
npm run check
```

It runs the TypeScript check and Node tests, checks Composer platform requirements against the lock file, validates `composer.json`, and lints and tests the PHP code. The Node tests mock OIDC discovery, token exchange and signing keys. The PHP tests use fake delivery outcomes and an in-memory SMTP adapter, and unset SMTP configuration for entrypoint checks. They require the installed dependencies but no credentials, and do not contact SMTP servers or send notifications.

Run `composer audit --locked` separately when network access is available; it queries the advisory service and is not an offline check.

### Git hooks

Install [hk](https://hk.jdx.dev/getting_started.html) 2.15 or newer and run `hk install` once in your clone. The pre-commit hook formats whitespace and lints staged PHP. The pre-push hook installs locked Composer dependencies and runs `npm run check` on your local Node and PHP versions. Install dependencies during setup and push from a clean checkout of the branch you are pushing so the hook checks that tree.

### CI matrix

With [act](https://github.com/nektos/act) and Docker, run the five PHP jobs, the Node type check and auth and CGI tests, and the aggregate check from a clean checkout:

```sh
act push -W .github/workflows/ci.yml -j ci \
  -P ubuntu-24.04=ghcr.io/catthehacker/ubuntu:act-24.04 \
  -P ubuntu-slim=ghcr.io/catthehacker/ubuntu:act-24.04 \
  --container-daemon-socket -
```

act copies the repository into separate containers. Keep this behavior so the PHP jobs each install their own dependencies. The Dependabot merge workflow is triggered by a completed GitHub Actions run for a GitHub PR and uses GitHub's workflow token.
