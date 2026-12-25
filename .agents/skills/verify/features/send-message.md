# Send a message

A sender types a phone number and a message. The app tries five carrier gateways over one mail connection and reports whether they accepted it.

## Sub-features

- All gateways accept.
- One gateway refuses.
- The same form cannot send twice.

## How to get to it (user POV)

Sign in, fill in `Phone number` and `Message`, and choose `Send message`.

## Driving it with playwright-cli

Preconditions: the helpers from [README.md](README.md), then a sender signed in:

```sh
enter sender; count
```

1. Send a message with markup and accents. Expect `Gateways accepted your message` and five more `sent_mail` lines, one per gateway, to `2025550100@…`. The text is the literal `<b>Hi</b> & "0" ñ`, and `ok` is true.

   ```sh
   send "(202) 555-0100" '<b>Hi</b> & "0" ñ'; sent_mail | tail -5; pw screenshot --filename=sent.png
   ```

2. Reload the result page, which sends the same form again. Expect `Form no longer active` and the same count twice.

   ```sh
   count; quiet reload; show_page; count
   ```

3. Send a message that one gateway refuses. Expect `Some gateways accepted your message`, a warning about duplicates, and exactly one of the five new lines with `"ok":false`.

   ```sh
   send "+1 202 555 0100" "PARTIAL please"; sent_mail | tail -5
   ```

4. Send the text `0`. Expect `Gateways accepted your message` and five lines with the text `0`.

   ```sh
   send 2025550100 0; sent_mail | tail -5
   ```

## Gotchas

- The stand-in refuses `vtext.com` when the text contains `PARTIAL`.
- Acceptance does not mean that a phone got the message. The page must never claim that.
