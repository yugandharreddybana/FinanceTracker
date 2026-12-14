import { Router } from "express";
import { z } from "zod";
import { asyncHandler, HttpError, requireUser } from "../lib/http.js";
import { authMiddleware } from "../middleware/auth.js";
import { vaultDelete, vaultList, vaultSeal } from "../services/vault.js";

export const vaultRouter = Router();
vaultRouter.use(authMiddleware);

vaultRouter.get("/secrets", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const entries = await vaultList(user.uid);
  res.json({ entries });
}));

vaultRouter.get("/secrets/:id", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const entries = await vaultList(user.uid);
  const entry = entries.find((row) => row.id === req.params.id);
  if (!entry) throw new HttpError(404, "Vault entry not found");
  res.json(entry);
}));

vaultRouter.post("/secrets", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    purpose: z.string().min(1).max(64),
    plaintext: z.string().min(1),
  }).parse(req.body);
  const result = await vaultSeal(user.uid, body.purpose, body.plaintext);
  res.status(201).json(result);
}));

vaultRouter.delete("/secrets/:id", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  await vaultDelete(user.uid, String(req.params.id));
  res.status(204).end();
}));
