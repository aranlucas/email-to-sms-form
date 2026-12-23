import { DatabaseSync } from "node:sqlite";
import { createApp } from "./app.ts";
import { runPhp } from "./php.ts";
import { createHttpServer } from "./http-server.ts";

process.umask(0o077);
const app = await createApp(
  process.env,
  new DatabaseSync("sessions.sqlite"),
  runPhp,
);
createHttpServer(app).listen(8000, "127.0.0.1");
