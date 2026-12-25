import React, { useEffect, useRef, useState } from "react";
import { getAuth } from "../../supabase.js";
import { onboardingRpc } from "../../lib/onboarding.js";

export default function AdminGrants({ onDenied }) {
  const [request, setRequest] = useState(null);
  const [challenge, setChallenge] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState("");
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const run = async (operation, errorMessage) => {
    setBusy(true);
    setFailure("");
    setMessage("");
    try {
      await operation();
    } catch (error) {
      if (!mounted.current) return;
      if (error.code === "42501" || error.code === "PGRST301") onDenied();
      console.error("Admin console action failed:", error);
      if (error.code === "PGRST202" && errorMessage.startsWith("Could not look up")) {
        setFailure("The admin lookup function is missing from this Supabase project's API schema. Apply the latest supabase/schema.sql and reload the schema cache.");
      } else {
        const code = typeof error.code === "string" ? ` (Supabase error ${error.code})` : "";
        setFailure(`${errorMessage}${code} Check the browser console and Supabase logs for details.`);
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const findAccount = (event) => {
    event.preventDefault();
    const email = new FormData(event.currentTarget).get("email").trim();
    return run(async () => {
      const result = await onboardingRpc("onboarding_prepare_admin_grant", { p_email: email });
      if (!mounted.current) return;
      if (result.status === "ready") setRequest(result);
      else if (result.status === "already_admin") setMessage("This account already has onboarding admin access.");
      else if (result.status === "rate_limited") setFailure("Too many account lookups. Try again in a few minutes.");
      else if (result.status === "not_found") setFailure("No Supabase account matches this email. The person must register at /teacher first.");
      else if (result.status === "email_unverified") setFailure("This account exists, but its email is not confirmed in Supabase Auth. The account holder must open the confirmation link sent to their email, then sign in again.");
      else setFailure("This account is unavailable for an admin grant. Check the verified email address.");
    }, "Could not look up the account. Try again.");
  };

  const confirmRecipient = (event) => {
    event.preventDefault();
    const reason = new FormData(event.currentTarget).get("reason").trim();
    if (!reason) {
      setFailure("Enter a reason for granting access.");
      return;
    }
    return run(async () => {
      const auth = getAuth();
      const { data: factors, error: factorError } = await auth.mfa.listFactors();
      if (!mounted.current) return;
      if (factorError) throw factorError;
      const factor = factors.totp[0];
      if (!factor) {
        setFailure("Enroll an authenticator before granting admin access.");
        return;
      }
      const { data, error } = await auth.mfa.challenge({ factorId: factor.id });
      if (!mounted.current) return;
      if (error) throw error;
      const result = await onboardingRpc("onboarding_bind_admin_grant", {
        p_request: request.request_id, p_challenge: data.id, p_reason: reason,
      });
      if (!mounted.current) return;
      if (result.status !== "bound") {
        setRequest(null);
        setFailure("This request could not be verified. Find the account again to start a new grant.");
        return;
      }
      setChallenge({ id: data.id, factorId: factor.id, reason, verified: false });
    }, "Could not start the authenticator check. Try again.");
  };

  const finish = async (reason) => {
    const result = await onboardingRpc("onboarding_complete_admin_grant", { p_request: request.request_id, p_reason: reason });
    if (!mounted.current) return;
    setChallenge(null);
    setRequest(null);
    if (result.status === "granted") setMessage(`Admin access granted to ${request.email}.`);
    else if (result.status === "already_admin") setMessage("This account already has onboarding admin access.");
    else setFailure("This request is no longer eligible. Find the account again to start a new grant.");
  };

  const verify = (event) => {
    event.preventDefault();
    const code = new FormData(event.currentTarget).get("code").trim();
    event.currentTarget.reset();
    if (!/^[0-9]{6}$/.test(code)) {
      setFailure("Enter the six-digit authenticator code.");
      return;
    }
    return run(async () => {
      const result = await getAuth().mfa.verify({ factorId: challenge.factorId, challengeId: challenge.id, code });
      if (!mounted.current) return;
      if (result.error) throw result.error;
      setChallenge({ ...challenge, verified: true });
      await finish(challenge.reason);
    }, "Could not complete the authenticator check or grant. Check the code and try again.");
  };

  const cancel = () => {
    setRequest(null);
    setChallenge(null);
    setFailure("");
    setMessage("");
  };

  return <section className="card">
    <h2>Manage admins</h2>
    {message && <p role="status">{message}</p>}
    {failure && <p role="alert">{failure}</p>}
    {!request && <form className="login" onSubmit={findAccount}>
      <label>Verified account email<input name="email" type="email" maxLength={254} required /></label>
      <button className="btn primary" disabled={busy}>Find account</button>
    </form>}
    {request && <>
      <p>Grant onboarding admin access to <strong>{request.email}</strong>.</p>
      {!challenge ? <form className="login" onSubmit={confirmRecipient}>
        <label>Reason for granting access<textarea name="reason" maxLength={500} required /></label>
        <button className="btn primary" disabled={busy}>Confirm recipient</button>
      </form> : challenge.verified
        ? <button className="btn primary" disabled={busy}
          onClick={() => run(() => finish(challenge.reason), "Could not finish the grant. Try again.")}>Finish grant</button>
        : <form className="login" onSubmit={verify}>
          <label>Authenticator code<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required /></label>
          <button className="btn primary" disabled={busy}>Verify and grant access</button>
        </form>}
      <button className="btn" onClick={cancel} disabled={busy}>Cancel</button>
    </>}
  </section>;
}
