import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

// Only these two fixed scripts run, with CGI parameters built here. Never
// forward client headers as environment variables or pass auth cookies to PHP.
export async function runPhp(request: Request) {
  const post = request.method === "POST";
  const script = post ? "smtpgmail.php" : "index.php";
  const body = Buffer.from(await request.arrayBuffer());
  const cookie = request.headers
    .get("cookie")
    ?.match(/(?:^|;\s*)(PHPSESSID=[a-zA-Z0-9,-]+)(?:;|$)/)?.[1];
  const {
    PATH,
    REMINDER_FROM_ADDRESS,
    REMINDER_SMTP_USERNAME,
    REMINDER_SMTP_PASSWORD,
  } = process.env;
  const output = await new Promise<string>((resolve, reject) => {
    const child = execFile(
      "php-cgi",
      [
        "-d",
        "display_errors=0",
        "-d",
        "session.cookie_secure=1",
        "-d",
        "session.cookie_httponly=1",
        "-d",
        "session.use_strict_mode=1",
      ],
      {
        timeout: 120000,
        env: {
          PATH,
          REMINDER_FROM_ADDRESS,
          REMINDER_SMTP_USERNAME,
          REMINDER_SMTP_PASSWORD,
          REMINDER_AUTHORIZED: "1",
          REDIRECT_STATUS: "200",
          GATEWAY_INTERFACE: "CGI/1.1",
          SERVER_PROTOCOL: "HTTP/1.1",
          HTTPS: "on",
          SCRIPT_FILENAME: fileURLToPath(new URL(script, import.meta.url)),
          SCRIPT_NAME: "/" + script,
          REQUEST_METHOD: request.method,
          HTTP_COOKIE: cookie ?? "",
          CONTENT_TYPE: "application/x-www-form-urlencoded",
          CONTENT_LENGTH: String(body.length),
        },
      },
      (err, out) => (err ? reject(err) : resolve(out)),
    );
    child.stdin!.on("error", reject).end(body);
  });
  const boundary = output.indexOf("\r\n\r\n");
  if (boundary < 0) throw Error("Invalid CGI response");
  const headers = new Headers();
  let status = 200;
  for (const line of output.slice(0, boundary).split("\r\n")) {
    const i = line.indexOf(":");
    const key = line.slice(0, i).toLowerCase();
    const value = line.slice(i + 1).trim();
    if (key === "status") status = parseInt(value, 10);
    else if (["set-cookie", "content-type", "cache-control"].includes(key))
      headers.append(key, value);
  }
  return new Response(output.slice(boundary + 4), { status, headers });
}
