import { betterAuth } from "better-auth";
import { genericOAuth } from "better-auth/plugins";
import { getMigrations } from "better-auth/db/migration";
import { decodeJwt } from "jose";
import type { DatabaseSync } from "node:sqlite";

const issuer = "https://auth.lucasarango.space/api/auth";
const providerId = "sidequest";

// Signed-out visitors never reach the PHP pages, so these three need the same frame.
function page(status: number, heading: string, content: string) {
  const html = `<!doctype html><html lang="en"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="icon" type="image/svg+xml" href="/assets/icon.svg">
    <link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
    <title>${heading} · Email to SMS</title>
    <link rel="stylesheet" href="/css/bootstrap.min.css"><link rel="stylesheet" href="/css/reminder.css">
    </head><body><header class="app-header">
    <div class="page-width"><a class="app-name" href="/"><img src="/assets/icon.svg" alt="" width="32" height="32">Email to SMS</a></div>
    </header><main class="page-width result-layout"><h1>${heading}</h1>${content}</main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export async function createApp(
  env: NodeJS.ProcessEnv,
  db: DatabaseSync,
  php: (req: Request) => Promise<Response>,
) {
  function required(key: string) {
    const value = env[key]?.trim();
    if (!value) throw Error("Missing " + key);
    return value;
  }
  const baseURL = required("BETTER_AUTH_URL");
  if (new URL(baseURL).origin !== baseURL || !baseURL.startsWith("https://"))
    throw Error("BETTER_AUTH_URL must be an HTTPS origin");
  const allowed = new Set(
    required("REMINDER_SENDER_SUBS")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
  if (!allowed.size) throw Error("Empty REMINDER_SENDER_SUBS");
  const auth = betterAuth({
    baseURL,
    secret: required("BETTER_AUTH_SECRET"),
    database: db,
    account: { encryptOAuthTokens: true, accountLinking: { enabled: false } },
    emailAndPassword: { enabled: false },
    plugins: [
      genericOAuth({
        config: [
          {
            providerId,
            clientId: required("BETTER_AUTH_CLIENT_ID"),
            clientSecret: required("BETTER_AUTH_CLIENT_SECRET"),
            authentication: "basic",
            discoveryUrl: issuer + "/.well-known/openid-configuration",
            pkce: true,
            scopes: ["openid", "profile", "email"],
            requireIdTokenVerification: true,
            disableProviderLogout: true,
            async getUserInfo(tokens) {
              // genericOAuth checks signature, audience, expiry and nonce before this hook
              // for ID tokens, but also calls the hook on access-token-only responses.
              if (
                !tokens.idToken ||
                !tokens.accessToken ||
                !tokens.scopes?.includes("openid")
              )
                return null;
              const { sub, exp } = decodeJwt(tokens.idToken);
              if (!sub || typeof sub !== "string" || typeof exp !== "number")
                return null;

              const response = await fetch(issuer + "/oauth2/userinfo", {
                headers: { Authorization: "Bearer " + tokens.accessToken },
                redirect: "error",
                signal: AbortSignal.timeout(5000),
              });
              if (!response.ok) return null;
              const profile = await response.json();
              if (profile?.sub !== sub) return null;
              const email =
                typeof profile.email === "string" ? profile.email.trim() : "";
              return {
                id: sub,
                sub,
                email: email || sub + "@users.sidequest.invalid",
                emailVerified: !!email && profile.email_verified === true,
                name: typeof profile.name === "string" ? profile.name : sub,
                image:
                  typeof profile.picture === "string"
                    ? profile.picture
                    : undefined,
              };
            },
          },
        ],
      }),
    ],
  });
  // Check the actual discovery configuration used by Better Auth before
  // exposing any routes. Refuse startup even if discovery would be retried.
  const provider = (await auth.$context).socialProviders.find(
    (p) => p.id === providerId,
  );
  const settings = provider?.idToken;
  if (
    !settings ||
    !("issuer" in settings) ||
    settings.issuer !== issuer ||
    settings.algorithms?.length !== 1 ||
    settings.algorithms[0] !== "RS256"
  )
    throw Error("Expected Sidequest issuer and RS256 only");
  await (await getMigrations(auth.options)).runMigrations();
  const account = db.prepare(
    "SELECT accountId FROM account WHERE userId = ? AND providerId = ?",
  );
  return async (req: Request) => {
    const path = new URL(req.url).pathname;
    const post = req.method === "POST";
    if (post && req.headers.get("origin") !== baseURL)
      return new Response(null, { status: 403 });
    if (path === "/api/auth/callback/sidequest" && req.method === "GET")
      return auth.handler(req);
    if (path === "/api/auth/error" && req.method === "GET")
      return page(
        401,
        "Sign-in failed",
        '<p><a class="result-return" href="/">Return to sign-in</a></p>',
      );
    if (post && (path === "/login" || path === "/logout")) {
      const headers = req.headers;
      const response =
        path === "/login"
          ? await auth.api.signInSocial({
              headers,
              body: { provider: providerId, callbackURL: baseURL + "/" },
              asResponse: true,
            })
          : await auth.api.signOut({ headers, asResponse: true });
      if (!response.ok) return response;
      const redirect = new Headers({
        location: response.headers.get("location") ?? "/",
      });
      for (const cookie of response.headers.getSetCookie())
        redirect.append("set-cookie", cookie);
      return new Response(null, { status: 303, headers: redirect });
    }
    const form =
      (path === "/" || path === "/index.php") && req.method === "GET";
    if (!form && !(post && path === "/smtpgmail.php"))
      return new Response(null, { status: 404 });
    const { response: session, headers: renewed } = await auth.api.getSession({
      headers: req.headers,
      returnHeaders: true,
    });
    const row = session && account.get(session.user.id, providerId);
    if (
      !session ||
      typeof row?.accountId !== "string" ||
      !allowed.has(row.accountId)
    ) {
      return session
        ? page(
            403,
            "Access denied",
            '<p>This account may not send messages.</p><form action="/logout" method="post"><button class="btn btn-primary send-button">Sign out</button></form>',
          )
        : page(
            401,
            "Sign in",
            '<form action="/login" method="post"><button class="btn btn-primary send-button">Sign in with Sidequest</button></form>',
          );
    }
    const response = await php(req);
    // Better Auth extends a session in use; pass its new cookie expiry to the browser.
    for (const cookie of renewed.getSetCookie())
      response.headers.append("set-cookie", cookie);
    return response;
  };
}
