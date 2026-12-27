import { createClient } from "@supabase/supabase-js";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const usage = "Use seed, adopt <auth-uuid>, revoke <auth-uuid>, regrant <auth-uuid>, or replace <previous-auth-uuid> <new-auth-uuid>.";

async function main() {
  const [operation = "seed", ...ids] = process.argv.slice(2);
  const expectedIds = { seed: 0, adopt: 1, revoke: 1, regrant: 1, replace: 2 };
  if (!Object.hasOwn(expectedIds, operation) || ids.length !== expectedIds[operation] || !ids.every((value) => uuid.test(value))) {
    throw new Error(usage);
  }
  const [id, replacement] = ids.map((value) => value.toLowerCase());

  // Node keeps exported variables and values loaded from higher-priority files.
  for (const file of [".env.local", ".env"]) {
    try {
      loadEnvFile(fileURLToPath(new URL("../" + file, import.meta.url)));
    } catch (error) {
      if (error.code !== "ENOENT") throw new Error("Could not load " + file + ". Check that it is readable.");
    }
  }
  const {
    SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ALAB_ADMIN_EMAIL, ALAB_ADMIN_ORIGIN,
    ALAB_ADMIN_ACCESS_REASON, ALAB_ADMIN_REPLACEMENT_REASON,
  } = process.env;
  const missing = Object.entries({ SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY })
    .filter(([, value]) => !value?.trim()).map(([name]) => name);
  if (missing.length) throw new Error("Set " + missing.join(" and ") + " in .env.local or export it in this terminal.");
  const db = createClient(SUPABASE_URL.trim(), SUPABASE_SERVICE_ROLE_KEY.trim(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const rpc = async (name, body) => {
    const { data, error, status } = await db.rpc(name, body);
    if (error) {
      if (error.code === "PGRST202") {
        throw new Error(name + " is unavailable. Verify the current supabase/schema.sql has been applied to the project in SUPABASE_URL.");
      }
      if (status === 401 || status === 403) {
        throw new Error(name + " was denied. Check the service-role or secret key for the project in SUPABASE_URL.");
      }
      const code = /^[A-Z0-9]{5,8}$/.test(error.code || "") ? " (" + error.code + ")" : "";
      throw new Error(name + " failed" + code + ". Check the project, admin membership, and deployment logs.");
    }
    return data;
  };
  const membership = (user) => rpc("onboarding_admin_membership_status", { p_user: user });
  const email = ALAB_ADMIN_EMAIL?.trim();

  if (operation === "replace") {
    const reason = ALAB_ADMIN_REPLACEMENT_REASON?.trim() || ALAB_ADMIN_ACCESS_REASON?.trim();
    if (!reason) throw new Error("Set ALAB_ADMIN_REPLACEMENT_REASON for the audit record.");
    const [previous, next] = await Promise.all([membership(id), membership(replacement)]);
    if (previous.status !== "active") throw new Error("The previous account has no active admin membership.");
    await rpc("onboarding_replace_admin", {
      p_previous: id, p_next: replacement, p_previous_revision: previous.revision, p_next_revision: next.revision, p_reason: reason,
    });
    console.log("Replacement recorded and the previous account’s sessions revoked.");
    return;
  }

  if (operation === "revoke" || operation === "regrant") {
    const state = await membership(id);
    if (state.status === "missing") throw new Error("No admin membership matches that Auth UUID.");
    if (operation === "regrant") {
      if (!email) throw new Error("Set ALAB_ADMIN_EMAIL to the verified email for the Auth account being regranted.");
      const configured = await rpc("onboarding_seed_status", { p_email: email });
      if (configured.candidate !== id) throw new Error("The configured email and Auth UUID do not match.");
      if (configured.revision !== state.revision) throw new Error("Admin membership changed. Verify the current membership before retrying.");
    }
    const desired = operation === "revoke" ? "revoked" : "active";
    if (state.status === desired) {
      console.log("Admin membership is already " + desired + ".");
      return;
    }
    const reason = ALAB_ADMIN_ACCESS_REASON?.trim();
    if (!reason) throw new Error("Set ALAB_ADMIN_ACCESS_REASON for the audit record.");
    const result = await rpc("onboarding_update_admin_membership", {
      p_user: id, p_action: operation, p_revision: state.revision, p_reason: reason,
      p_email: operation === "regrant" ? email : null,
    });
    if (!result.changed) throw new Error("Admin membership changed. Verify the current membership before retrying.");
    console.log(operation === "revoke" ? "Console access revoked for the specified account."
      : "Console access restored. The admin must start a fresh password and MFA session.");
    return;
  }

  if (!email) throw new Error("Set ALAB_ADMIN_EMAIL.");
  const state = await rpc("onboarding_seed_status", { p_email: email });
  if (operation === "adopt" && state.candidate !== id) {
    throw new Error("No account matches the configured email and adoption UUID.");
  }
  if (state.revoked) throw new Error("This admin membership was revoked. Verify the account and use regrant with its Auth UUID.");
  if (state.linked) {
    console.log("The configured admin is already linked.");
    return;
  }

  let userId = state.candidate;
  if (userId && operation !== "adopt") {
    throw new Error("An account already uses this email. Verify its UUID in Supabase Auth, then run adopt with that UUID.");
  }
  if (!userId) {
    if (!ALAB_ADMIN_ORIGIN) throw new Error("Set ALAB_ADMIN_ORIGIN for the invitation.");
    const origin = new URL(ALAB_ADMIN_ORIGIN);
    if (origin.protocol !== "https:" || origin.href !== origin.origin + "/") {
      throw new Error("ALAB_ADMIN_ORIGIN must be the HTTPS origin of the hosted ALAB site.");
    }
    const { data, error } = await db.auth.admin.inviteUserByEmail(email, { redirectTo: origin.origin + "/admin/invite" });
    if (error || !data.user?.id) {
      throw new Error("Invitation failed. If an account was created, verify its UUID before retrying with adopt.");
    }
    userId = data.user.id;
  }
  const linked = await rpc("onboarding_seed_link", { p_email: email, p_user: userId });
  const checked = await rpc("onboarding_seed_status", { p_email: email });
  if (linked !== userId || checked.linked !== userId) throw new Error("Could not verify admin membership.");
  console.log("The configured admin is linked. Verify password and MFA setup before rollout.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Provisioning failed.");
  process.exitCode = 1;
});
