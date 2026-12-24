import { createClient } from "@supabase/supabase-js";

// Written out in full: Next.js replaces these exact names with their values when it builds (see next.config.mjs).
export const supabaseConfig = {
  url: process.env.NEXT_PUBLIC_SUPABASE_URL,
  anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
};

export const isConfigured = Boolean(supabaseConfig.url && supabaseConfig.anonKey);

// The instructor signs in again on every new visit: the session lives in sessionStorage,
// so closing the tab signs out. (A plain reload keeps you signed in.)
const sessionStore = {
  getItem: (k) => { try { return window.sessionStorage.getItem(k); } catch { return null; } },
  setItem: (k, v) => { try { window.sessionStorage.setItem(k, v); } catch { /* storage blocked */ } },
  removeItem: (k) => { try { window.sessionStorage.removeItem(k); } catch { /* storage blocked */ } },
};

/* What a quiz reports while the student is leaving the page: `keepalive` lets the browser finish sending it after the page is hidden. */
const LEAVING = /\/rpc\/(quiz_status|log_quiz_event)$/;
export const patientFetch = (url, options) => fetch(url, LEAVING.test(String(url)) ? { ...options, keepalive: true } : options);

let client = null;

/* One shared client: database calls, realtime and auth all go through it. */
export function getDb() {
  if (!client) {
    client = createClient(supabaseConfig.url, supabaseConfig.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storage: sessionStore },
      global: { fetch: patientFetch },
    });
    /* Sends a small message at once: a normal call first looks up the session, and a phone that is leaving the page can stop it
       there. The public key is in the address and the body is a plain form, so the browser need not ask the server's permission first.
       Not navigator.sendBeacon: some privacy blockers drop it and still answer "sent". */
    client.sendNow = (fn, args) => {
      try {
        fetch(supabaseConfig.url + "/rest/v1/rpc/" + fn + "?apikey=" + encodeURIComponent(supabaseConfig.anonKey), { method: "POST", body: new URLSearchParams(args), keepalive: true }).catch(() => {});
        return true;
      } catch { return false; }
    };
  }
  return client;
}

export const getAuth = () => getDb().auth;
