import { test, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import { createApp } from "../app.ts";

afterEach(() => { vi.unstubAllGlobals(); });

const origin = "https://email-to-sms-form.localhost";
const issuer = "https://auth.lucasarango.space/api/auth";
const config = {
  BETTER_AUTH_URL: origin,
  BETTER_AUTH_SECRET: crypto.randomUUID(),
  BETTER_AUTH_CLIENT_ID: "fixture",
  BETTER_AUTH_CLIENT_SECRET: crypto.randomUUID(),
  REMINDER_SENDER_SUBS: "sender",
};
const stylesheets = (html: string) =>
  [...html.matchAll(/<link[^>]*href="\/?(css\/[^"]+)"/g)].map((m) => m[1]);
const formStyles = ["css/bootstrap.min.css", "css/reminder.css"];
const keys = await generateKeyPair("RS256");
const other = await generateKeyPair("RS256");
for (const scenario of [
  "allowed",
  "other subject",
  "no email",
  "userinfo mismatch",
  "userinfo unavailable",
  "wrong issuer",
  "wrong audience",
  "expired",
  "bad signature",
  "nonce mismatch",
  "missing token",
  "missing scope",
  "discovery issuer",
  "RS384",
  "empty allowlist",
]) {
  test(scenario, async (t) => {
    const db = new DatabaseSync(":memory:");
    t.onTestFinished(() => db.close());
    const subject = scenario === "other subject" ? "other" : "sender";
    const allowed = scenario === "allowed" || scenario === "no email";
    let nonce = "",
      calls = 0,
      tokenResponses = 0,
      userInfoCalls = 0;
    const alg = scenario === "RS384" ? "RS384" : "RS256";
    const pair = alg === "RS384" ? await generateKeyPair(alg) : keys;
    vi.stubGlobal("fetch",
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        const url = req.url;
        if (url === issuer + "/.well-known/openid-configuration")
          return Response.json({
            issuer: scenario === "discovery issuer" ? origin : issuer,
            authorization_endpoint: issuer + "/oauth2/authorize",
            token_endpoint: issuer + "/oauth2/token",
            jwks_uri: issuer + "/jwks",
            userinfo_endpoint: issuer + "/oauth2/userinfo",
            id_token_signing_alg_values_supported: [alg],
          });
        if (url === issuer + "/jwks")
          return Response.json({
            keys: [{ ...(await exportJWK(pair.publicKey)), alg, kid: "key" }],
          });
        if (url === issuer + "/oauth2/userinfo") {
          userInfoCalls++;
          if (req.headers.get("authorization") !== "Bearer fake")
            return new Response(null, { status: 401 });
          if (scenario === "userinfo unavailable")
            return new Response(null, { status: 503 });
          return Response.json({
            sub: scenario === "userinfo mismatch" ? "other" : subject,
            email: scenario === "no email" ? undefined : "sender@example.test",
            email_verified: true,
            name: "Fixture",
          });
        }
        if (url !== issuer + "/oauth2/token") throw Error("Unexpected request");
        const body = new URLSearchParams(await req.text());
        const basic = btoa(
          config.BETTER_AUTH_CLIENT_ID + ":" + config.BETTER_AUTH_CLIENT_SECRET,
        );
        if (
          req.headers.get("authorization") !== "Basic " + basic ||
          body.has("client_secret") ||
          body.has("client_id")
        )
          return Response.json({ error: "invalid_client" }, { status: 401 });
        const token = await new SignJWT({
          nonce: scenario === "nonce mismatch" ? "different" : nonce,
        })
          .setProtectedHeader({ alg, kid: "key" })
          .setSubject(subject)
          .setIssuer(scenario === "wrong issuer" ? origin : issuer)
          .setAudience(scenario === "wrong audience" ? "other" : "fixture")
          .setIssuedAt()
          .setExpirationTime(scenario === "expired" ? 1 : "5m")
          .sign(
            scenario === "bad signature" ? other.privateKey : pair.privateKey,
          );
        const response = Response.json({
          scope:
            scenario === "missing scope"
              ? "profile email"
              : "openid profile email",
          access_token: "fake",
          token_type: "Bearer",
          id_token: scenario === "missing token" ? undefined : token,
        });
        tokenResponses++;
        return response;
      },
    );
    const init = () =>
      createApp(
        {
          ...config,
          REMINDER_SENDER_SUBS:
            scenario === "empty allowlist"
              ? " , "
              : config.REMINDER_SENDER_SUBS,
        },
        db,
        async () => {
          calls++;
          return new Response("fake");
        },
      );
    if (scenario === "empty allowlist")
      return assert.rejects(init, /Empty REMINDER_SENDER_SUBS/);
    if (scenario === "discovery issuer" || scenario === "RS384")
      return assert.rejects(init, /Expected Sidequest issuer and RS256 only/);
    const app = await init();
    const jar = new Map<string, string>();
    async function request(path: string, method = "GET", source = origin) {
      const cookie = Array.from(jar.values()).join("; ");
      const res = await app(
        new Request(origin + path, {
          method,
          headers: {
            cookie,
            origin: source,
            ...(method === "POST"
              ? { "content-type": "application/x-www-form-urlencoded" }
              : {}),
          },
        }),
      );
      for (const line of res.headers.getSetCookie()) {
        const value = line.split(";")[0];
        jar.set(value.split("=")[0], value);
      }
      return res;
    }
    assert.equal((await request("/smtpgmail.php")).status, 404);
    const send = () => request("/smtpgmail.php", "POST");
    assert.equal((await send()).status, 401);
    for (const path of ["/", "/api/auth/error"]) {
      const signedOut = await request(path);
      assert.equal(signedOut.status, 401);
      assert.deepEqual(stylesheets(await signedOut.text()), formStyles);
    }
    const login = await request("/login", "POST");
    const url = new URL(login.headers.get("location")!);
    assert.equal(
      url.searchParams.get("redirect_uri"),
      origin + "/api/auth/callback/sidequest",
    );
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.deepEqual(url.searchParams.get("scope")!.split(" ").sort(), [
      "email",
      "openid",
      "profile",
    ]);
    nonce = url.searchParams.get("nonce")!;
    assert.ok(nonce);
    await request(
      "/api/auth/callback/sidequest?code=test&iss=" +
        encodeURIComponent(issuer) +
        "&state=" +
        encodeURIComponent(url.searchParams.get("state")!),
    );
    assert.equal(
      tokenResponses,
      1,
      "Callback must receive the fixture token response",
    );
    assert.equal(
      (await request("/smtpgmail.php", "POST", "https://other.test")).status,
      403,
    );
    assert.equal(
      (await send()).status,
      allowed ? 200 : scenario === "other subject" ? 403 : 401,
    );
    const form = await request("/index.php");
    assert.equal(
      form.status,
      allowed ? 200 : scenario === "other subject" ? 403 : 401,
    );
    if (!allowed) assert.deepEqual(stylesheets(await form.text()), formStyles);
    const needsProfile =
      allowed ||
      scenario === "other subject" ||
      scenario.startsWith("userinfo");
    assert.equal(userInfoCalls, needsProfile ? 1 : 0);
    if (allowed) {
      const user = db.prepare("SELECT email, name FROM user").get();
      assert.equal(user?.name, "Fixture");
      assert.equal(
        user?.email,
        scenario === "no email"
          ? "sender@users.sidequest.invalid"
          : "sender@example.test",
      );
    }
    assert.equal(calls, allowed ? 2 : 0);
    if (allowed) {
      // Using the form extends the session, so the browser's cookie must be extended too.
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 2 * 86400_000 });
      t.onTestFinished(() => { vi.useRealTimers(); });
      const used = await request("/");
      assert.equal(used.status, 200);
      assert.equal(await used.text(), "fake");
      const renewed = used.headers
        .getSetCookie()
        .find((cookie) => cookie.includes("session_token="));
      assert.match(renewed ?? "", /Max-Age=604800/);
      vi.useRealTimers();
    }
    await request("/logout", "POST");
    assert.equal((await send()).status, 401);
  });
}
