import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const assets = new Map([
  ["/css/bootstrap.min.css", "text/css"],
  ["/css/reminder.css", "text/css"],
  ["/assets/apple-touch-icon.png", "image/png"],
  ["/assets/icon.svg", "image/svg+xml"],
]);

const BODY_LIMIT = 65536;
const DRAIN_LIMIT = 10 * 1024 * 1024;

export function createHttpServer(app: (req: Request) => Promise<Response>) {
  return createServer(async (req, res) => {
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
        // Discard an oversized upload instead of answering mid-stream: closing the socket
        // with unread data would reset the connection and hide the 413 from the client.
        if (size > DRAIN_LIMIT) {
          res.writeHead(413, { Connection: "close" }).end();
          return;
        }
        if (size <= BODY_LIMIT) chunks.push(chunk);
      }
      if (size > BODY_LIMIT) {
        res.writeHead(413).end();
        return;
      }
      const response = await app(
        new Request(process.env.BETTER_AUTH_URL?.trim() + path, {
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
    } catch (error) {
      console.error(
        "Request failed:",
        error instanceof Error ? error.constructor.name : typeof error,
      );
      res.writeHead(500).end("Request failed");
    }
  });
}
