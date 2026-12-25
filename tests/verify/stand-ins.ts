// Preloaded into server.ts by the verify skill: a Sidequest stand-in, the HTTPS
// front door Portless would provide, and a loopback mail server. State lives in
// the working directory: `sub` is the account that signs in, `mail.jsonl` the mail.
// Runs in a container without a route out. Only the front door is published, on the
// host's loopback address, so it is the one server that listens on every address.
import { appendFileSync, readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { SignJWT, exportJWK, generateKeyPair } from "jose";

const origin = process.env.BETTER_AUTH_URL!;
const issuer = "https://auth.aranlucas.workers.dev/api/auth";
const keys = await generateKeyPair("RS256");
const subject = () => readFileSync("sub", "utf8").trim();
let nonce = "";

const routes: Record<string, () => Promise<unknown>> = {
  "/.well-known/openid-configuration": async () => ({
    issuer,
    authorization_endpoint: origin + "/stub/authorize",
    token_endpoint: issuer + "/oauth2/token",
    jwks_uri: issuer + "/jwks",
    userinfo_endpoint: issuer + "/oauth2/userinfo",
    id_token_signing_alg_values_supported: ["RS256"],
  }),
  "/jwks": async () => ({
    keys: [{ ...(await exportJWK(keys.publicKey)), alg: "RS256", kid: "key" }],
  }),
  "/oauth2/userinfo": async () => ({
    sub: subject(),
    name: "Verify Sender",
    email: subject() + "@example.test",
    email_verified: true,
  }),
  "/oauth2/token": async () => ({
    access_token: "fake",
    token_type: "Bearer",
    scope: "openid profile email",
    id_token: await new SignJWT({ nonce })
      .setProtectedHeader({ alg: "RS256", kid: "key" })
      .setSubject(subject())
      .setIssuer(issuer)
      .setAudience("verify")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(keys.privateKey),
  }),
};
globalThis.fetch = async (input, init) => {
  const { url } = new Request(input, init);
  const route = routes[url.replace(issuer, "")];
  if (!route) throw Error("Unexpected request to " + url);
  return Response.json(await route());
};

https
  .createServer(
    { key: readFileSync("key.pem"), cert: readFileSync("cert.pem") },
    (req, res) => {
      const url = new URL(req.url!, origin);
      if (url.pathname === "/stub/authorize") {
        nonce = url.searchParams.get("nonce") ?? "";
        const state = url.searchParams.get("state") ?? "";
        const query = new URLSearchParams({ code: "fake", iss: issuer, state });
        const location = `${origin}/api/auth/callback/sidequest?${query}`;
        res.writeHead(302, { location }).end();
        return;
      }
      const upstream = http.request(
        {
          host: "127.0.0.1",
          port: 8000,
          path: req.url,
          method: req.method,
          headers: req.headers,
        },
        (reply) => {
          res.writeHead(reply.statusCode!, reply.headers);
          reply.pipe(res);
        },
      );
      upstream.on("error", () => res.writeHead(502).end());
      req.pipe(upstream);
    },
  )
  .listen(4543, "0.0.0.0");

// Speaks enough SMTP for PHPMailer. vtext.com refuses messages that say PARTIAL.
net
  .createServer((socket) => {
    let to = "";
    let data: string[] | undefined;
    const say = (line: string) => socket.write(line + "\r\n");
    const receive = (line: string) => {
      if (data && line !== ".") data.push(line);
      else if (data) {
        const text = data.slice(data.indexOf("") + 1).join("\n").trim();
        const ok = !(text.includes("PARTIAL") && to.endsWith("@vtext.com"));
        appendFileSync("mail.jsonl", JSON.stringify({ to, text, ok }) + "\n");
        data = undefined;
        say(ok ? "250 ok" : "550 refused");
      } else if (line.startsWith("EHLO")) say("250-stub\r\n250 AUTH PLAIN");
      else if (line === "AUTH PLAIN") say("334 ");
      else if (line === "DATA") {
        data = [];
        say("354 go");
      } else if (line === "QUIT") socket.end("221 bye\r\n");
      else if (/^(MAIL|RCPT|RSET)/.test(line)) {
        to = line.match(/^RCPT TO:<(.*)>/)?.[1] ?? to;
        say("250 ok");
      } else say("235 ok");
    };
    let rest = "";
    socket.on("error", () => {});
    socket.on("data", (chunk) => {
      const lines = (rest + chunk).split("\r\n");
      rest = lines.pop()!;
      lines.forEach(receive);
    });
    say("220 stub");
  })
  .listen(4525, "127.0.0.1");
