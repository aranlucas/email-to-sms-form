import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { createApp } from "./app.ts";
import { runPhp } from "./php.ts";

process.umask(0o077);
const app = await createApp(
  process.env,
  new DatabaseSync("sessions.sqlite"),
  runPhp,
);
const assets = new Map([
  ["/css/bootstrap.min.css", "text/css"],
  ["/css/reminder.css", "text/css"],
  ["/assets/icon.svg", "image/svg+xml"],
]);
createServer(async (req, res) => {
  try {
    const path = req.url!;
    const type = assets.get(path);
    if (type && req.method === "GET") {
      res.setHeader("Content-Type", type);
      res.end(await readFile(new URL("." + path, import.meta.url)));
      return;
    }
    const headers = new Headers();
    for (const key of ["cookie", "origin", "content-type"] as const)
      if (req.headers[key]) headers.set(key, req.headers[key]);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 65536) {
        res.writeHead(413).end();
        return;
      }
      chunks.push(chunk);
    }
    const response = await app(
      new Request(process.env.BETTER_AUTH_URL + path, {
        method: req.method,
        headers,
        body: size ? Buffer.concat(chunks) : undefined,
      }),
    );
    res.statusCode = response.status;
    for (const [key, value] of response.headers)
      if (key !== "set-cookie") res.setHeader(key, value);
    res.setHeader("Set-Cookie", response.headers.getSetCookie());
    res.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(500).end("Request failed");
  }
}).listen(8000, "127.0.0.1");
