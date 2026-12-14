import cookieParser from "cookie-parser";
import express, { type NextFunction, type Request, type Response } from "express";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { HttpError } from "./lib/http.js";
import { csrfMiddleware } from "./middleware/csrf.js";
import { aiQuotaMiddleware } from "./middleware/aiQuota.js";
import { authMiddleware } from "./middleware/auth.js";
import { authRouter } from "./routes/auth.js";
import { financeRouter } from "./routes/finance.js";
import { vaultRouter } from "./routes/vault.js";
import { billingRouter, handleStripeWebhook } from "./routes/billing.js";
import { investmentRouter } from "./routes/investment.js";
import { subscriptionRouter } from "./routes/subscription.js";
import { aiRouter } from "./routes/ai.js";
import { db } from "./lib/prisma.js";

export function createApp(): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    if (req.path.startsWith("/api")) {
      res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    }
    const origin = req.headers.origin;
    const allowed = (process.env.ALLOWED_ORIGINS || "http://localhost:3000")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (origin && allowed.includes(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-CSRF-Token, X-Idempotency-Key");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
      res.setHeader("Vary", "Origin");
    }
    if (req.method === "OPTIONS") {
      res.status(origin && allowed.includes(origin) ? 204 : 403).end();
      return;
    }
    next();
  });

  app.use(cookieParser());
  app.use(csrfMiddleware);
  app.post("/api/billing/webhook", express.raw({ type: "application/json" }), (req, res, next) => {
    handleStripeWebhook(req, res).catch(next);
  });
  app.use((req, res, next) => {
    express.json({ limit: req.path === "/api/ai/analyze-file" ? "2mb" : "256kb" })(req, res, next);
  });

  app.get("/api/health", async (_req, res) => {
    let database = "down";
    try {
      await db().$queryRaw`SELECT 1`;
      database = "ok";
    } catch (error) {
      console.error("[health] database", error);
    }
    res.status(database === "ok" ? 200 : 503).json({
      status: database === "ok" ? "ok" : "degraded",
      checks: { database },
      timestamp: new Date().toISOString(),
    });
  });

  app.use("/api/auth", authRouter);
  app.use("/api/vault", vaultRouter);
  app.use("/api/finance", financeRouter);
  app.use("/api/ai", authMiddleware, (req, res, next) => {
    if (req.method === "GET" || req.method === "OPTIONS") {
      next();
      return;
    }
    aiQuotaMiddleware(req, res, next);
  }, aiRouter);
  app.use("/api/investment", investmentRouter);
  app.use("/api/billing", billingRouter);
  app.use("/api/subscription", subscriptionRouter);
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not Found" });
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof HttpError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    if (error instanceof ZodError) {
      res.status(400).json({ error: error.issues[0]?.message || "Invalid request" });
      return;
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      res.status(409).json({ error: "Conflict" });
      return;
    }
    console.error("[server]", error);
    res.status(500).json({ error: "Server Error" });
  });

  return app;
}
