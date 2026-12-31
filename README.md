# Email to SMS

Send a text from a PHP form through a configured email-to-SMS gateway. Submitting the form sends the message immediately. There is no scheduling or reminder queue.

![A paper envelope opens into a mint-green message bubble.](docs/images/cover.jpg)

## Setup

Install Node.js 24.14+, Composer, and a PHP version satisfying [composer.json](composer.json) with the filter, OpenSSL and session extensions. Put both `php` and `php-cgi` on PATH.

```sh
composer install --no-interaction --no-scripts --no-plugins
pnpm install --frozen-lockfile --ignore-scripts
pnpm run prepare
composer dev      # varlock + portless: https://email-to-sms-form.localhost/index.php
pnpm run check     # offline checks; no credentials
```

Portless may ask for `sudo` on its first run. Optionally install [hk](https://hk.jdx.dev/getting_started.html) 2.15 or newer to include the existing PHP checks in the Husky hooks.

## Configuration

Set these in the Node process; the app does not read `.env` files. `composer dev` (`pnpm run dev`) runs under [Varlock](https://varlock.dev), which checks [.env.schema](.env.schema) and loads the values from the `/email-to-sms-form` folder (`dev` environment) of our self-hosted Infisical, using the `infisical-personal-dev` Keychain login. Values already in the environment win. Without an Infisical login, set `NO_INFISICAL=true` and supply the values yourself.

- `BETTER_AUTH_URL`: `https://email-to-sms-form.localhost` locally (no trailing slash)
- `BETTER_AUTH_CLIENT_ID`, `BETTER_AUTH_CLIENT_SECRET`: a confidential web client from [shared Auth](https://auth.lucasarango.space/account/operator) with only `authorization_code`, PKCE, `client_secret_basic`, scopes `openid profile email` and the redirect URI `<BETTER_AUTH_URL>/api/auth/callback/sidequest`
- `BETTER_AUTH_SECRET`: a unique random secret (`openssl rand -hex 32`)
- `REMINDER_SENDER_SUBS`: comma-separated shared user IDs allowed to send. An empty list prevents startup. Restart after edits.
- `REMINDER_SMTP_USERNAME`, `REMINDER_SMTP_PASSWORD`, `REMINDER_FROM_ADDRESS`: Gmail SMTP account and verified sender; required only for sending

There is no public sign-up; an operator provisions each sender in shared Auth. Leave `REMINDER_AUTHORIZED` unset: Node sets it only for an authorized CGI subprocess. Keep credentials out of source control and `sessions.sqlite` private and persistent.

Only proxy to Node on loopback port 8000. Never serve the project directory or PHP directly. Before any public deployment, review the sender list, rate limiting and carrier availability.

## Delivery

- The app tries every configured carrier gateway without knowing the recipient's carrier. Providers may no longer offer email-to-SMS, and SMTP acceptance does not confirm arrival on a phone.
- Each form works once. Replaying the POST, even after a timeout, returns HTTP 409 without sending again. Sending from a fresh form can duplicate an earlier delivery.

## Local code checks

Run `pnpm run lint` for repository-wide correctness checks. Husky checks staged
source files and applies the complete Oxforge preset to new files. Use
`pnpm run lint:strict` to see outstanding findings across existing files.
