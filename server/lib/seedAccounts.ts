import {
  findUserByEmail,
  registerUser,
  markEmailVerified,
} from "./auth.js";

export const DEMO_EMAIL = "demo@yugifinance.com";

export interface SeedAccount {
  email: string;
  name: string;
  password: string;
}

const ADMIN_PASSWORD = process.env.ADMIN_SEED_PASSWORD || "Test@1234";
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || "demo123456";

// Single seed account for the solo user. Replace with your own credentials below.
export const SEED_ACCOUNTS: SeedAccount[] = [
  { email: DEMO_EMAIL, name: "User", password: DEMO_PASSWORD },
];

const SEED_EMAILS = new Set(SEED_ACCOUNTS.map((a) => a.email.toLowerCase()));

export function isSeedAdminEmail(email: string | undefined | null): boolean {
  if (!email) return false;
  return SEED_EMAILS.has(email.toLowerCase());
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function ensureOneAccount(account: SeedAccount): Promise<void> {
  let user = await findUserByEmail(account.email);
  if (!user) {
    await registerUser(account.email, account.password, account.name);
    await markEmailVerified(account.email);
    user = await findUserByEmail(account.email);
    console.log(`[seed] Created ${account.email}`);
  } else {
    await markEmailVerified(account.email);
    console.log(`[seed] ${account.email} exists — verified`);
  }

  if (!user?.uid) {
    console.error(`[seed] Could not resolve user id for ${account.email}`);
    return;
  }
}

export async function ensureSeedAccounts(): Promise<void> {
  for (const account of SEED_ACCOUNTS) {
    try {
      await ensureOneAccount(account);
    } catch (err) {
      console.error(`[seed] Failed for ${account.email}:`, err);
    }
  }
}
