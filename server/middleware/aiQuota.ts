import type { NextFunction, Request, Response } from "express";
import { consumeAiCredit } from "../services/subscription.js";

export async function aiQuotaMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!process.env.NVIDIA_API_KEY) {
      next();
      return;
    }
    const userId = req.user?.uid;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    await consumeAiCredit(userId);
    next();
  } catch (error) {
    next(error);
  }
}
