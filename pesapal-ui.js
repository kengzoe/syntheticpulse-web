const orderReference = /^SPP-[a-f0-9]{32}$/;
const returnKey = "sp_pesapal_return";
const primaryButton = "mt-4 flex min-h-11 w-full items-center justify-center rounded-full bg-[#20B5A5] px-5 text-[14px] font-semibold text-[#061311] hover:brightness-110 disabled:opacity-50";
const secondaryButton = "mt-3 inline-flex min-h-10 items-center justify-center rounded-full bg-white/[0.08] px-5 text-[13px] font-semibold text-white hover:bg-white/[0.15] disabled:opacity-50";
const statusCopy = {
  pending: "Your payment is still processing. Check again shortly.",
  paid: "Payment confirmed. Your subscription access is active.",
  failed: "Your payment could not be completed. You can try checkout again.",
  reversed: "Your payment was reversed. Your subscription access has been updated.",
};
const checkoutErrors = {
  signin_required: "Sign in before you continue to Mobile Money.",
  confirmed_email_required: "Verify your email address before starting checkout.",
  mfa_required: "Verify your authenticator code before starting checkout.",
  lifetime_access: "Your account already has lifetime access.",
  recurring_already_requested: "A monthly schedule already exists. Use the link in your payment confirmation email to manage it.",
  checkout_conflict: "This checkout has changed. Close it and choose your plan again.",
};

function load(key) {
  try { return JSON.parse(sessionStorage.getItem(key)); }
  catch { return null; }
}

function save(key, value) {
  try {
    if (value == null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export function formatPayment(amount, currency) {
  const value = Number(amount);
  return Number.isFinite(value) && /^[A-Z]{3}$/.test(currency)
    ? new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value)
    : "";
}

export function capturePaymentReturn() {
  const url = new URL(window.location.href);
  const reference = url.searchParams.get("OrderMerchantReference");
  if (!orderReference.test(reference ?? "")) return;
  save(returnKey, reference);
  for (const key of ["OrderMerchantReference", "OrderTrackingId", "OrderNotificationType"]) {
    url.searchParams.delete(key);
  }
  url.hash = "/pricing";
  history.replaceState(null, "", url);
}

function checkoutUrl(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port &&
        (url.hostname === "pesapal.com" || url.hostname.endsWith(".pesapal.com"))) return url.href;
  } catch {}
  return null;
}

export function createPesapalUI(React, { authBase, getToken, request }) {
  const { createElement: h, useEffect, useRef, useState } = React;
  const apiBase = authBase + "/api/billing/pesapal";
  let optionsRequest;
  let optionsLoadedAt = 0;
  const sessionAttempts = new Map();

  function useOptions(enabled = true) {
    const [options, setOptions] = useState(null);
    useEffect(() => {
      if (!enabled) return;
      let active = true;
      if (!optionsRequest || Date.now() - optionsLoadedAt > 60_000) {
        optionsLoadedAt = Date.now();
        optionsRequest = request(authBase + "/api/billing/plans").then(response => {
          if (!response.ok) throw new Error("Billing plans unavailable.");
          return response.json();
        }).catch(() => {
          optionsRequest = null;
          return null;
        });
      }
      optionsRequest.then(data => { if (active) setOptions(data); });
      return () => { active = false; };
    }, [enabled]);
    return options;
  }

  function clearAttempt(uid, plan, reference) {
    for (const mode of ["once", "monthly"]) {
      const key = "sp_pesapal_attempt_" + uid + "_" + plan + "_" + mode;
      const attempt = sessionAttempts.get(key) ?? load(key);
      if (attempt?.reference !== reference) continue;
      sessionAttempts.delete(key);
      save(key, null);
    }
  }

  function Checkout({ uid, plan, quote, options, onClose, onRequireAuth, onShowReturn }) {
    const [monthly, setMonthly] = useState(false);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");
    const [review, setReview] = useState(null);
    const submitting = useRef(false);
    const active = useRef(true);
    useEffect(() => {
      active.current = true;
      return () => { active.current = false; };
    }, []);

    const canRenew = plan === "operator" && options.renewal_months > 0;
    const recurring = canRenew && monthly;

    async function continueToPayment() {
      if (!uid) {
        onRequireAuth();
        return;
      }
      if (submitting.current) return;
      submitting.current = true;
      setBusy(true);
      setMessage("");
      const key = "sp_pesapal_attempt_" + uid + "_" + plan + "_" + (recurring ? "monthly" : "once");
      try {
        const token = await getToken();
        if (!active.current) return;
        if (!token) {
          onRequireAuth();
          return;
        }
        let attempt = sessionAttempts.get(key) ?? load(key);
        if (!attempt) attempt = { id: crypto.randomUUID() };
        sessionAttempts.set(key, attempt);
        save(key, attempt);
        const response = await request(apiBase + "/checkout", {
          method: "POST",
          headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify({ plan, recurring, request_id: attempt.id }),
        }, 30000);
        const order = await response.json();
        if (response.ok && orderReference.test(order.code ?? "")) {
          attempt.reference = order.code;
          save(key, attempt);
        }
        if (!active.current) return;
        if (!response.ok) {
          if (response.status === 401) onRequireAuth();
          if (order.error === "mfa_required") onRequireAuth();
          throw new Error(checkoutErrors[order.error] ?? "Mobile Money checkout is temporarily unavailable. Try again shortly.");
        }
        if (!orderReference.test(order.code ?? "")) throw new Error("The payment service did not return a valid reference.");
        save(returnKey, order.code);
        if (!order.redirect_url) {
          onClose();
          onShowReturn(order.code);
          return;
        }
        const destination = checkoutUrl(order.redirect_url);
        if (!destination) throw new Error("The payment service returned an invalid checkout address.");
        if (order.currency !== quote.currency || Number(order.price) !== Number(quote.amount)) {
          const amount = formatPayment(order.price, order.currency);
          if (!amount) throw new Error("The payment service did not return a valid amount.");
          if (review?.amount !== amount || review?.destination !== destination) {
            setReview({ amount, destination });
            setMessage("The saved checkout is for " + amount + ". Review the total before continuing.");
            return;
          }
        }
        window.location.assign(destination);
      } catch (error) {
        if (active.current) setMessage(error.message || "Unable to open Mobile Money checkout.");
      } finally {
        submitting.current = false;
        if (active.current) setBusy(false);
      }
    }

    return h("div", { className: "mt-4 rounded-2xl bg-[#0D1018] p-4", role: "tabpanel", id: "pesapal-options", "aria-labelledby": "payment-method-pesapal" },
      h("p", { className: "text-[13px] leading-relaxed text-[#B8C0D0]" },
        options.environment === "sandbox"
          ? "Use Mobile Money sandbox checkout for test payments."
          : "Pay with an available mobile wallet or card. Your access starts when payment is confirmed."),
      canRenew && h("label", { className: "mt-3 flex items-start gap-2 text-[13px] text-[#B8C0D0]" },
        h("input", { type: "checkbox", className: "mt-1", checked: monthly, disabled: busy,
          onChange: event => { setMonthly(event.target.checked); setMessage(""); setReview(null); } }),
        "Renew monthly by card. Review the payment schedule before you pay."),
      h("button", { type: "button", className: primaryButton, onClick: continueToPayment, disabled: busy },
        busy ? "Opening Mobile Money…" : review ? "Continue to Mobile Money · " + review.amount : "Continue to Mobile Money"),
      message && h("p", { className: "mt-2 text-[13px] text-[#F5C57B]", role: "status" }, message));
  }

  function PaymentReturn({ uid, onRequireAuth, onRefresh, onGoToAccount }) {
    const [reference] = useState(() => {
      const saved = load(returnKey);
      return orderReference.test(saved ?? "") ? saved : "";
    });
    const [result, setResult] = useState(null);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");
    const [closed, setClosed] = useState(false);
    const currentCheck = useRef(null);
    useEffect(() => {
      setResult(null);
      setMessage("");
      setBusy(false);
      return () => currentCheck.current?.abort();
    }, [uid]);
    if (!reference || closed) return null;

    async function checkPayment() {
      if (!uid) {
        onRequireAuth();
        return;
      }
      if (currentCheck.current) return;
      const controller = new AbortController();
      currentCheck.current = controller;
      setBusy(true);
      setMessage("");
      try {
        const token = await getToken();
        if (!token) {
          onRequireAuth();
          return;
        }
        const response = await request(apiBase + "/orders/" + encodeURIComponent(reference), {
          headers: { Authorization: "Bearer " + token }, signal: controller.signal,
        }, 20000);
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          onRequireAuth();
          return;
        }
        if (response.status === 404) throw new Error("Sign in with the account you used at checkout.");
        if (!response.ok) throw new Error("Payment verification is temporarily unavailable.");
        const order = await response.json();
        if (controller.signal.aborted) return;
        setResult(order.status);
        if (Object.hasOwn(statusCopy, order.status) && order.status !== "pending") {
          clearAttempt(uid, order.plan, reference);
          save(returnKey, null);
          onRefresh();
        }
      } catch (error) {
        if (!controller.signal.aborted) setMessage(error.message || "Unable to check payment.");
      } finally {
        if (currentCheck.current === controller) {
          currentCheck.current = null;
          if (!controller.signal.aborted) setBusy(false);
        }
      }
    }

    const complete = result && result !== "pending";
    return h("section", { className: "mt-5 rounded-[24px] border border-white/[0.06] bg-[#151A24] p-5", "aria-labelledby": "pesapal-payment-title" },
      h("h2", { id: "pesapal-payment-title", className: "text-[17px] font-bold text-[#F2F4F8]" }, "Mobile Money payment"),
      h("p", { className: "mt-2 text-[13px] text-[#B8C0D0]", role: "status" },
        message || statusCopy[result] || (uid ? "Check whether your payment was confirmed." : "Sign in with the account you used at checkout.")),
      !complete && h("button", { type: "button", className: secondaryButton, disabled: busy, onClick: checkPayment },
        busy ? "Checking payment…" : uid ? "Check payment" : "Sign in"),
      result === "paid" && h("button", { type: "button", className: secondaryButton, onClick: onGoToAccount }, "Go to account"),
      complete && h("button", { type: "button", className: "ml-4 text-[13px] text-[#B8C0D0]", onClick: () => setClosed(true) }, "Dismiss"));
  }

  async function reviewPayment(reference) {
    if (!orderReference.test(reference ?? "")) throw new Error("Invalid Mobile Money payment reference.");
    const token = await getToken();
    if (!token) throw new Error("Sign in to check this payment.");
    const response = await request(authBase + "/api/admin/billing/pesapal/orders/" + encodeURIComponent(reference), {
      method: "POST", headers: { Authorization: "Bearer " + token },
    }, 20000);
    if (!response.ok) throw new Error("Unable to check this Mobile Money payment.");
    return response.json();
  }

  return { Checkout, PaymentReturn, useOptions, reviewPayment };
}
