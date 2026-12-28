# Check the phone number and message

The server checks both fields before it opens a mail connection. A rejected message must reach no gateway.

## Sub-features

- North American numbers, in the usual formats, with or without `+1`.
- A message that is not blank.

## How to get to it (user POV)

Sign in, fill in the form with a wrong value, and choose `Send message`.

## Driving it with playwright-cli

Preconditions: the helpers from [README.md](README.md), then a sender signed in:

```sh
enter sender; count
```

1. Send to a number that is too short, then to a foreign one, then to two numbers. Expect the form to stay open with both fields intact, the phone field invalid, and the count unchanged.

   ```sh
   send 555-0100 "too short"; send "+44 2025550100" "wrong country"; send "2025550100,3035550100" "two people"; count
   ```

2. Send a blank message. Expect `Enter a message before sending.` and the count unchanged.

   ```sh
   send 2025550100 "   "; count
   ```

3. Leave the message empty. Expect the browser to keep the form open, and the count unchanged.

   ```sh
   send 2025550100 ""; count
   ```

4. Send to a number with dots. Expect `Gateways accepted your message` and five lines to `2025550100@…`.

   ```sh
   send 202.555.0100 "dots are fine"; sent_mail | tail -5
   ```

## Gotchas

- Browser validation keeps the token available. A server-rejected form is used up. Go back to the form for a new one; `send` does this.
