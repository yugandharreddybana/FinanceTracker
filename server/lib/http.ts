import type { NextFunction, Request, Response } from "express";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export class OptimisticLockError extends Error {
  constructor() {
    super("optimistic lock");
  }
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}

const ID_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

export function assertId(value: string, label = "id"): string {
  if (!ID_PATTERN.test(value)) throw new HttpError(400, `Invalid ${label}`);
  return value;
}

export function requireUser(req: Request): { uid: string; email: string; name: string } {
  if (!req.user) throw new HttpError(401, "Unauthorized");
  return req.user;
}
