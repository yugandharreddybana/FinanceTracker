import { Decimal, money } from "../../shared/money.js";
import { HttpError } from "./http.js";

export function requireMoney(value: unknown, label: string, scale = 4): string {
  if (typeof value !== "string" || !/^-?\d+(\.\d+)?$/.test(value.trim())) {
    throw new HttpError(400, `${label} must be a decimal string`);
  }
  try {
    return money(value.trim(), scale);
  } catch {
    throw new HttpError(400, `${label} must be a decimal string`);
  }
}

export function optionalMoney(value: unknown, label: string, scale = 4): string | undefined {
  if (value == null || value === "") return undefined;
  return requireMoney(value, label, scale);
}

export function positiveMoney(value: unknown, label: string, scale = 4): string {
  const parsed = requireMoney(value, label, scale);
  const amount = new Decimal(parsed);
  if (amount.lte(0)) throw new HttpError(400, `${label} must be positive`);
  return parsed;
}

export function fromDb(value: { toString(): string } | null | undefined, scale: number): string {
  if (value == null) return money("0", scale);
  return money(value.toString(), scale);
}

export function fromDbOpt(value: { toString(): string } | null | undefined, scale: number): string | undefined {
  if (value == null) return undefined;
  return money(value.toString(), scale);
}
