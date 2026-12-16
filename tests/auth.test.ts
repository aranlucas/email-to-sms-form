import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import { createApp } from "../app.ts";

const origin = "https://form.test";
const issuer = "https://auth.aranlucas.workers.dev/api/auth";
const config = {
  BETTER_AUTH_URL: origin,
  BETTER_AUTH_SECRET: crypto.randomUUID(),
  BETTER_AUTH_CLIENT_ID: "fixture",
  BETTER_AUTH_CLIENT_SECRET: crypto.randomUUID(),
  REMINDER_SENDER_SUBS: "sender",
};
const keys = await generateKeyPair("RS256");
const other = await generateKeyPair("RS256");
for (const scenario of [
  "allowed",
  "other subject",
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
    t.after(() => db.close());
    let nonce = "",
      calls = 0,
      userInfoCalls = 0;
    const alg = scenario === "RS384" ? "RS384" : "RS256";
    const pair = alg === "RS384" ? await generateKeyPair(alg) : keys;
    t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url === issuer + "/.well-known/openid-configuration")
        return Response.json({
          issuer: scenario === "discovery issuer" ? origin : issuer,
          authorization_endpoint: issuer + "/authorize",
          token_endpoint: issuer + "/token",
          jwks_uri: issuer + "/jwks",
          userinfo_endpoint: issuer + "/userinfo",
          id_token_signing_alg_values_supported: [alg],
        });
      if (url === issuer + "/jwks")
        return Response.json({
          keys: [{ ...(await exportJWK(pair.publicKey)), alg, kid: "key" }],
        });
      if (url === issuer + "/userinfo") {
        userInfoCalls++;
        return Response.json({
          sub: "sender",
          email: "sender@example.test",
          name: "Fixture",
        });
      }
      if (url !== issuer + "/token") throw Error("Unexpected request");
      const token = await new SignJWT({
        nonce: scenario === "nonce mismatch" ? "different" : nonce,
        email: "sender@example.test",
        email_verified: true,
        name: "Fixture",
      })
        .setProtectedHeader({ alg, kid: "key" })
        .setSubject(scenario === "other subject" ? "other" : "sender")
        .setIssuer(scenario === "wrong issuer" ? origin : issuer)
        .setAudience(scenario === "wrong audience" ? "other" : "fixture")
        .setIssuedAt()
        .setExpirationTime(scenario === "expired" ? 1 : "5m")
        .sign(
          scenario === "bad signature" ? other.privateKey : pair.privateKey,
        );
      return Response.json({
        scope:
          scenario === "missing scope"
            ? "profile email"
            : "openid profile email",
        access_token: "fake",
        token_type: "Bearer",
        id_token: scenario === "missing token" ? undefined : token,
      });
    });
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
    if (["discovery issuer", "RS384", "empty allowlist"].includes(scenario))
      return assert.rejects(init, /issuer|RS256|REMINDER_SENDER_SUBS/);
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
    const send = () => request("/smtpgmail.php", "POST");
    assert.equal((await send()).status, 401);
    assert.equal((await request("/")).status, 401);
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
      (await request("/smtpgmail.php", "POST", "https://other.test")).status,
      403,
    );
    assert.equal(
      (await send()).status,
      scenario === "allowed" ? 200 : scenario === "other subject" ? 403 : 401,
    );
    assert.equal(
      (await request("/index.php")).status,
      scenario === "allowed" ? 200 : scenario === "other subject" ? 403 : 401,
    );
    assert.equal(userInfoCalls, 0);
    assert.equal(calls, scenario === "allowed" ? 2 : 0);
    await request("/logout", "POST");
    assert.equal((await send()).status, 401);
  });
}
