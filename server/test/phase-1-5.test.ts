import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("Vercel adapter api/[...path].ts exports an Express app", async () => {
  const mod = await import("../../api/[...path].js");
  assert.equal(typeof mod.default, "function");
});

test("Missing /api route returns 404 JSON, not HTML", async () => {
  const { createApp } = await import("../app.js");
  const server = createApp().listen(0);
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/does-not-exist`);
    assert.equal(res.status, 404);
    const contentType = res.headers.get("content-type") || "";
    assert.ok(!contentType.includes("text/html"), `Unexpected HTML content-type: ${contentType}`);
  } finally {
    server.close();
    server.closeAllConnections?.();
  }
});

test("vercel.json and railway.json preserve build and rewrite contracts", () => {
  const vercel = JSON.parse(fs.readFileSync(path.resolve("vercel.json"), "utf8"));
  assert.equal(vercel.outputDirectory, "dist");
  assert.ok(Array.isArray(vercel.rewrites));
  assert.ok(vercel.rewrites.some((r: { source: string }) => r.source === "/api/(.*)"));

  const railway = JSON.parse(fs.readFileSync(path.resolve("railway.json"), "utf8"));
  assert.equal(railway.deploy.startCommand, "npx prisma migrate deploy && npm start");
});
