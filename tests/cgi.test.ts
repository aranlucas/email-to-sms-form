import assert from "node:assert/strict";
import { test } from "vitest";
import { runPhp } from "../php.ts";

test(
  "CGI preserves the PHP session and consumes a form token once",
  async () => {
    // Node runs each test file in a separate process. No transport credentials
    // or recipient can reach the subprocess even if validation regresses.
    delete process.env.REMINDER_FROM_ADDRESS;
    delete process.env.REMINDER_SMTP_USERNAME;
    delete process.env.REMINDER_SMTP_PASSWORD;
    const form = await runPhp(new Request("https://form.test/"));
    assert.equal(form.status, 200);
    const cookie = form.headers.get("set-cookie")?.split(";")[0];
    const html = await form.text();
    assert.match(html, /href="css\/bootstrap\.min\.css"/);
    assert.match(html, /href="css\/reminder\.css"/);
    assert.match(html, /href="#message-form"/);
    const submission = html.match(/name="submission" value="([^"]+)"/)?.[1];
    assert.ok(cookie && submission);
    for (const status of [422, 409]) {
      const response = await runPhp(
        new Request("https://form.test/smtpgmail.php", {
          method: "POST",
          headers: { cookie },
          body: new URLSearchParams({ submission }),
        }),
      );
      assert.equal(response.status, status);
      const result = await response.text();
      assert.match(result, /href="css\/reminder\.css"/);
      assert.doesNotMatch(result, /href="#message-form"/);
    }
  },
);

test("the phone field catches malformed numbers before submission", async () => {
  const form = await runPhp(new Request("https://form.test/"));
  const html = await form.text();
  const pattern = html.match(/<input id="recipient"[^>]* pattern="([^"]+)"/)?.[1];
  assert.ok(pattern);
  // HTML pattern matches the full value in Unicode sets mode.
  const phone = new RegExp(`^(?:${pattern})$`, "v");
  for (const value of [
    "2025550100",
    "1-202-555-0100",
    " +1 (202) 555-0100 ",
    "202.555.0100",
  ]) {
    assert.ok(phone.test(value), value);
  }
  for (const value of [
    "555-0100",
    "+44 2025550100",
    "2025550100,3035550100",
    "2025550100x1",
    "1202555010",
  ]) {
    assert.ok(!phone.test(value), value);
  }
});
