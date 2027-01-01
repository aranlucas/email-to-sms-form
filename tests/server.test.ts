import assert from "node:assert/strict";
import { test, afterEach, vi, type TestContext } from "vitest";
import { createHttpServer } from "../http-server.ts";

afterEach(() => { vi.restoreAllMocks(); });

process.env.BETTER_AUTH_URL = "https://form.test";

async function startServer(
  t: TestContext,
  app: (req: Request) => Promise<Response>,
) {
  const server = createHttpServer(app);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.onTestFinished(
    () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  );
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return `http://127.0.0.1:${address.port}`;
}

test("forwards multiple Set-Cookie headers", async (t) => {
  const base = await startServer(t, async () => {
    const headers = new Headers({ "content-type": "text/plain" });
    headers.append("set-cookie", "a=1; Path=/; HttpOnly");
    headers.append("set-cookie", "b=2; Path=/; Secure");
    return new Response("ok", { status: 201, headers });
  });
  const response = await fetch(base + "/login");
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("content-type"), "text/plain");
  assert.equal(
    response.headers.get("content-security-policy"),
    "frame-ancestors 'none'",
  );
  assert.deepEqual(response.headers.getSetCookie(), [
    "a=1; Path=/; HttpOnly",
    "b=2; Path=/; Secure",
  ]);
  assert.equal(await response.text(), "ok");
});

test("accepts a body of exactly 64 KiB and rejects one byte more", async (t) => {
  let calls = 0;
  let received = -1;
  const base = await startServer(t, async (req) => {
    calls++;
    received = (await req.arrayBuffer()).byteLength;
    return new Response(null, { status: 204 });
  });
  const exact = await fetch(base + "/submit", {
    method: "POST",
    body: Buffer.alloc(65536, 1),
  });
  assert.equal(exact.status, 204);
  assert.equal(calls, 1);
  assert.equal(received, 65536);
  const over = await fetch(base + "/submit", {
    method: "POST",
    body: Buffer.alloc(65537, 1),
  });
  assert.equal(over.status, 413);
  assert.equal(calls, 1);
  assert.equal(received, 65536);
});

test("serves known assets and forwards unknown asset paths", async (t) => {
  const paths: string[] = [];
  const base = await startServer(t, async (req) => {
    paths.push(new URL(req.url).pathname);
    return new Response("app", { status: 404 });
  });
  const asset = await fetch(base + "/assets/icon.svg");
  assert.equal(asset.status, 200);
  assert.equal(asset.headers.get("content-type"), "image/svg+xml");
  assert.match(await asset.text(), /<svg/);
  const touchIcon = await fetch(base + "/assets/apple-touch-icon.png");
  assert.equal(touchIcon.status, 200);
  assert.equal(touchIcon.headers.get("content-type"), "image/png");
  const image = Buffer.from(await touchIcon.arrayBuffer());
  assert.equal(image.subarray(1, 4).toString(), "PNG");
  assert.equal(image.readUInt32BE(16), 180);
  assert.equal(image.readUInt32BE(20), 180);
  assert.deepEqual(paths, []);
  const missing = await fetch(base + "/assets/missing.svg");
  assert.equal(missing.status, 404);
  assert.equal(await missing.text(), "app");
  assert.deepEqual(paths, ["/assets/missing.svg"]);
});

test("handler failure returns 500 and logs only the error class", async (t) => {
  class FixtureFailure extends Error {
    name = "recipient@example.test";
  }
  const logs: unknown[][] = [];
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    logs.push(args);
  });
  const base = await startServer(t, async () => {
    throw new FixtureFailure("secret message body cookie=session");
  });
  const response = await fetch(base + "/submit", { method: "POST", body: "x" });
  assert.equal(response.status, 500);
  assert.equal(await response.text(), "Request failed");
  assert.deepEqual(logs, [["Request failed:", "FixtureFailure"]]);
});

test("answers 413 to every oversized upload instead of resetting the connection", async (t) => {
  const base = await startServer(t, async () => new Response(null, { status: 204 }));
  const body = Buffer.alloc(1_000_000, 1);
  const statuses = await Promise.all(
    Array.from({ length: 20 }, () =>
      fetch(base + "/submit", { method: "POST", body }).then(
        (response) => response.status,
        () => "connection error",
      ),
    ),
  );
  assert.deepEqual(statuses, Array(20).fill(413));
});

test("trims the configured base URL like the startup check", async (t) => {
  const configured = process.env.BETTER_AUTH_URL;
  process.env.BETTER_AUTH_URL = "https://form.test ";
  t.onTestFinished(() => {
    process.env.BETTER_AUTH_URL = configured;
  });
  const base = await startServer(t, async (req) => new Response(new URL(req.url).origin));
  const response = await fetch(base + "/login");
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "https://form.test");
});
