import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import { createApp } from "./server/app.js";
import { ensureDemoUser } from "./server/services/users.js";
import { startSchedulers } from "./server/jobs/schedulers.js";

dotenv.config();

const required = ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET", "CSRF_SECRET", "DATABASE_URL", "KEY_ENCRYPTION_SECRET"];
const missing = required.filter((key) => !process.env[key]);
if (missing.length > 0) {
  console.error(`FATAL: Missing required environment variables: ${missing.join(", ")}`);
  process.exit(1);
}

const port = Number(process.env.PORT || 3000);
const app = createApp();

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve("dist");
  app.use(express.static(dist));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api")) {
      next();
      return;
    }
    const index = path.join(dist, "index.html");
    if (!fs.existsSync(index)) {
      res.status(404).json({ error: "Frontend build not found" });
      return;
    }
    res.sendFile(index);
  });
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV !== "production") {
    const { createServer } = await import("vite");
    const vite = await createServer({
      root: process.cwd(),
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }
  await ensureDemoUser();
  startSchedulers();
  app.listen(port, "0.0.0.0", () => {
    console.log(`FinanceTracker listening on 0.0.0.0:${port}`);
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
