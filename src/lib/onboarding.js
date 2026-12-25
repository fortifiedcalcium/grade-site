import { getDb } from "../supabase.js";
import { withTimeout } from "./db.js";

export async function onboardingRpc(name, args = {}) {
  const { data, error } = await withTimeout(getDb().rpc(name, args));
  if (error) throw error;
  return data;
}

export const onboardingSupportEmail = (process.env.NEXT_PUBLIC_ALAB_ONBOARDING_SUPPORT_EMAIL || "").trim();
