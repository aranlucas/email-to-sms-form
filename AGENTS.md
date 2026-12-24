# Agent notes

- Before finishing, run `npm run check` after installing the locked dependencies (about 3 seconds). It does not cover the CI PHP version matrix, `composer audit --locked` (needs network access), or real sign-in, SMTP delivery and browser flows.
- HTTP results must omit recipient lists, message contents and SMTP diagnostics.
- Before adding a script file, try a tool's own flag, its config, a maintained plugin, a one-line composer.json script, then a test in the existing PHP tests. A custom script needs a first comment naming the native option it couldn't use and why (quoted in the PR), and a test.
- Use a maintained library for general-purpose code, first one already installed: PHPMailer for SMTP and message construction, `filter_var` with `FILTER_VALIDATE_EMAIL` for sender email. The PR says why a dependency was added, or why no library fit.

## Tests

- Before adding a test, name the behavior, a credible regression it catches, and an independently justified expected result.
- Prefer small, fast tests; use integration/E2E tests for interactions isolated tests cannot establish.
- Assert observable contracts, not internals. Do not copy implementation logic into assertions or mocks.
- Never delete or weaken a failing test to make the suite pass.
