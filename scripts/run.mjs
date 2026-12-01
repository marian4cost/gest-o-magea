import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const mode = process.argv[2];
if (mode !== "dev" && mode !== "start") throw new Error("Use dev ou start.");

const envFile = fileURLToPath(new URL(".env", root));
if (existsSync(envFile)) process.loadEnvFile(envFile);

if (!process.env.MAGEA_ADMIN_EMAIL?.trim() || !process.env.MAGEA_ADMIN_PASSWORD) {
  console.error("Preencha MAGEA_ADMIN_EMAIL e MAGEA_ADMIN_PASSWORD no arquivo .env.");
  process.exit(1);
}

const next = fileURLToPath(new URL("../node_modules/next/dist/bin/next", import.meta.url));
const apiArgs = mode === "dev" ? ["--watch", "src/main.js"] : ["src/main.js"];
const host = process.env.MAGEA_WEB_HOST || "127.0.0.1";
const port = process.env.PORT || "3000";

const children = [
  spawn(process.execPath, apiArgs, {
    cwd: new URL("apps/api/", root),
    env: { ...process.env, NODE_ENV: mode === "start" ? "production" : "development" },
    stdio: "inherit",
  }),
  spawn(process.execPath, [next, mode, "--hostname", host, "--port", port], {
    cwd: new URL("apps/web/", root),
    stdio: "inherit",
  }),
];

let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill();
}

for (const child of children) {
  child.on("exit", (code) => stop(code ?? 1));
  child.on("error", (error) => {
    console.error(error.message);
    stop(1);
  });
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
