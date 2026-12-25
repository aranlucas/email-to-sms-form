# Sign in

Only people on the allowlist can open the form. Everyone signs in with the shared Sidequest account, which a stand-in plays here.

## Sub-features

- Signed-out page with one button.
- Sign in, then the form.
- An account that is not on the allowlist is refused.
- Sign out ends the session.

## How to get to it (user POV)

Open the site and choose `Sign in with Sidequest`.

## Driving it with playwright-cli

Preconditions: the helpers from [README.md](README.md).

1. Open the site signed out. Expect the button `Sign in with Sidequest`, under the same dark header as the form.

   ```sh
   quiet cookie-clear; open_page; pw screenshot --filename=signed-out.png
   ```

2. Sign in as a sender. Expect the heading `Send a text message` and the form.

   ```sh
   enter sender; pw screenshot --filename=form.png
   ```

3. Sign out. Expect the sign-in button again, also after a reload.

   ```sh
   tap 'Sign out'; show_page; open_page
   ```

4. Sign in with an account that is not on the allowlist. Expect `Access denied` and a `Sign out` button, not the form.

   ```sh
   enter stranger; pw screenshot --filename=denied.png
   ```

## Gotchas

- The stand-in signs its tokens with a key made at startup. It does not prove that the real provider accepts this client.
- The allowlist is read once, at startup.
