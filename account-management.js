export function createAccountManagement(React, jsx, { authBase, getToken, request, formatPnl, marketName, tradeSide }) {
  const { useEffect, useState } = React;
  const button = "rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-[#E5E9F0] disabled:opacity-40";
  const field = "min-w-0 rounded-lg border border-white/10 bg-[#0E121A] px-3 py-2 text-sm text-[#F2F4F8]";
  const panel = "mt-5 rounded-[24px] border border-white/[0.06] bg-[#151A24] p-5";

  async function api(path, data, signal) {
    const token = await getToken();
    if (!token) throw new Error("Sign in to continue.");
    const response = await request(authBase + path, {
      signal, method: data ? "POST" : "GET",
      headers: { Authorization: "Bearer " + token, ...(data && { "Content-Type": "application/json" }) },
      ...(data && { body: JSON.stringify(data) }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || result.error || "The request failed.");
    return result;
  }

  function Pager({ page, more, change, busy }) {
    return jsx("nav", { "aria-label": "Pagination", className: "mt-3 flex items-center justify-between gap-3",
      children: [
        jsx("button", { className: button, disabled: page <= 1 || busy, onClick: () => change(page - 1), children: "Previous" }, "previous"),
        jsx("span", { className: "text-xs text-[#98A2B3]", children: "Page " + page }, "page"),
        jsx("button", { className: button, disabled: !more || busy, onClick: () => change(page + 1), children: "Next" }, "next"),
      ] });
  }

  function AdminUsers({ onNotice }) {
    const [page, setPage] = useState(1);
    const [input, setInput] = useState("");
    const [query, setQuery] = useState("");
    const [revision, refresh] = useState(0);
    const [directory, setDirectory] = useState({ users: [], has_more: false });
    const [busy, setBusy] = useState(true);
    const [action, setAction] = useState(null);
    const [email, setEmail] = useState("");
    const [amount, setAmount] = useState("30");
    const [unit, setUnit] = useState("days");
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState("");
    const [error, setError] = useState("");
    useEffect(() => {
      const controller = new AbortController();
      setBusy(true);
      setError("");
      api("/api/admin/users?" + new URLSearchParams({ page, q: query }), null, controller.signal)
        .then(result => {
          if (controller.signal.aborted) return;
          if (result.users.length === 0 && page > 1) setPage(page - 1);
          else setDirectory(result);
        })
        .catch(reason => { if (!controller.signal.aborted) setError(reason.message); })
        .finally(() => { if (!controller.signal.aborted) setBusy(false); });
      return () => controller.abort();
    }, [page, query, revision]);

    function begin(type, user) {
      setError(""); setMessage(""); setEmail(""); setAmount("30"); setUnit("days");
      setAction({ type, user });
    }
    async function submit(event) {
      event.preventDefault();
      if (saving || !action) return;
      setSaving(true); setError("");
      const { type, user } = action;
      try {
        const result = type === "invite"
          ? await api("/api/admin/users", { email: email.trim() })
          : await api("/api/admin/users/" + user.id, type === "grant"
            ? { action: type, amount: Number(amount), unit }
            : { action: type });
        const notice = type === "invite" ? "Invitation sent."
          : type === "grant" ? "Access granted through " + new Date(result.expires_at).toLocaleDateString() + "."
          : { suspend: "User suspended.", restore: "User access restored.", delete: "User deleted." }[type];
        setMessage(notice); onNotice?.(notice); setAction(null); refresh(value => value + 1);
      } catch (reason) { setError(reason.message); }
      finally { setSaving(false); }
    }
    async function toggle(account) {
      if (saving) return;
      setSaving(true); setError(""); setMessage("");
      try {
        await api("/api/admin/member", { loginid: account.user_id, active: !account.is_active });
        setMessage(account.is_active ? "Trading paused." : "Trading enabled.");
        refresh(value => value + 1);
      } catch (reason) { setError(reason.message); }
      finally { setSaving(false); }
    }
    const titles = { invite: "Add user", grant: "Grant access", suspend: "Suspend user", restore: "Restore user", delete: "Delete user" };
    const controls = (label, onClick, disabled = saving) => jsx("button", {
      type: "button", className: button, onClick, disabled, children: label,
    }, label);
    return jsx("section", { className: panel, children: [
      jsx("div", { className: "flex flex-wrap items-center justify-between gap-3", children: [
        jsx("h2", { className: "text-base font-semibold text-[#F2F4F8]", children: "Linked users & accounts" }, "title"),
        controls("Add user", () => begin("invite")),
      ] }, "heading"),
      jsx("form", { className: "mt-3 flex flex-wrap gap-2", onSubmit: event => {
        event.preventDefault(); setPage(1); setQuery(input.trim());
      }, children: [
        jsx("input", { className: field, type: "search", "aria-label": "Search users by email", placeholder: "Search by email",
          value: input, onChange: event => setInput(event.target.value) }, "input"),
        jsx("button", { className: button, type: "submit", children: "Search" }, "submit"),
      ] }, "search"),
      error && jsx("p", { role: "alert", className: "mt-3 text-sm text-[#FF6B74]", children: error }, "error"),
      message && jsx("p", { role: "status", className: "mt-3 text-sm text-[#20B5A5]", children: message }, "message"),
      action && jsx("form", { onSubmit: submit, className: "mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-white/10 p-3", children: [
        jsx("strong", { className: "w-full text-sm", children: action.user ? titles[action.type] + " · " + action.user.email : titles[action.type] }, "label"),
        action.type === "invite" && jsx("input", { className: field, type: "email", required: true,
          "aria-label": "Email to invite", placeholder: "Email address", value: email,
          onChange: event => setEmail(event.target.value) }, "email"),
        action.type === "grant" && jsx("input", { className: field, type: "number", min: 1, max: unit === "days" ? 3650 : 120,
          required: true, "aria-label": "Access duration", value: amount, onChange: event => setAmount(event.target.value) }, "amount"),
        action.type === "grant" && jsx("select", { className: field, "aria-label": "Duration unit", value: unit,
          onChange: event => setUnit(event.target.value), children: [jsx("option", { value: "days", children: "Days" }, "days"),
            jsx("option", { value: "months", children: "Months" }, "months")] }, "unit"),
        jsx("button", { type: "submit", className: button, disabled: saving, children: saving ? "Saving…" : titles[action.type] }, "submit"),
        controls("Cancel", () => setAction(null)),
      ] }, "action"),
      jsx("div", { className: "mt-3 divide-y divide-white/[0.06]", "aria-busy": busy, children: directory.users.map(user => jsx("article", {
        className: "py-3", children: [
          jsx("div", { className: "flex flex-wrap items-center justify-between gap-2", children: [
            jsx("div", { children: [jsx("p", { className: "break-all text-sm font-semibold", children: user.email || "No email" }, "email"),
              jsx("p", { className: "text-xs text-[#98A2B3]", children: [
                user.suspended ? "Suspended" : user.verified ? "Verified" : "Awaiting verification",
                user.lifetime ? "Lifetime access" : user.expires_at ? "Access until " + new Date(user.expires_at).toLocaleDateString() : "No timed access",
              ].join(" · ") }, "access")] }, "profile"),
            !user.admin && jsx("div", { className: "flex flex-wrap gap-2", children: [
              controls("Grant access", () => begin("grant", user), saving || user.lifetime),
              controls(user.suspended ? "Restore" : "Suspend", () => begin(user.suspended ? "restore" : "suspend", user)),
              controls("Delete", () => begin("delete", user)),
            ] }, "controls"),
          ] }, "summary"),
          ...user.accounts.map(account => jsx("div", { className: "mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0E121A] p-2", children: [
            jsx("span", { className: "text-xs text-[#CBD2DF]", children: [
              account.user_id, (account.mt5_account_type || account.account_type || "").toUpperCase(),
              account.mt5_status || "Disconnected", account.is_active ? "Trading active" : "Trading paused",
            ].join(" · ") }, "state"),
            controls(account.is_active ? "Pause trading" : "Enable trading", () => toggle(account), saving || user.suspended),
          ] }, account.user_id)),
        ],
      }, user.id)) }, "rows"),
      !directory.users.length && jsx("p", { className: "mt-3 text-sm text-[#98A2B3]", children: busy ? "Loading users…" : "No users found." }, "empty"),
      jsx(Pager, { page, more: directory.has_more, change: setPage, busy }, "pager"),
    ] });
  }

  function RecentDeals({ userId, loginId, revision, openLedger }) {
    const [page, setPage] = useState(1);
    const [data, setData] = useState({ trades: [], has_more: false });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    useEffect(() => { setPage(1); setData({ trades: [], has_more: false }); }, [userId, loginId]);
    useEffect(() => {
      if (!userId) return;
      const controller = new AbortController();
      setBusy(true); setError("");
      api("/api/trade/history?closed_only=1&paged=1&limit=6&offset=" + (page - 1) * 6, null, controller.signal)
        .then(result => { if (!controller.signal.aborted) setData(result); })
        .catch(reason => { if (!controller.signal.aborted) setError(reason.message); })
        .finally(() => { if (!controller.signal.aborted) setBusy(false); });
      return () => controller.abort();
    }, [userId, loginId, page, revision]);
    return jsx("section", { className: panel, children: [
      jsx("div", { className: "flex items-center justify-between", children: [
        jsx("h2", { className: "text-base font-semibold", children: "Recent deals" }, "title"),
        jsx("button", { className: button, onClick: openLedger, children: "Ledger" }, "ledger"),
      ] }, "heading"),
      error && jsx("p", { role: "alert", className: "mt-2 text-xs text-[#FF6B74]", children: error }, "error"),
      !data.trades.length && jsx("p", { className: "mt-2 text-sm text-[#98A2B3]",
        children: !userId ? "Sign in to view deals." : busy ? "Loading deals…" : "No closed deals yet." }, "empty"),
      jsx("div", { className: "mt-2 divide-y divide-white/[0.06]", children: data.trades.map(trade => jsx("div", {
        className: "flex items-center justify-between gap-3 py-2.5 text-sm font-mono", children: [
          jsx("span", { children: marketName(trade.symbol) + " · " + tradeSide(trade.direction) }, "symbol"),
          jsx("span", { className: trade.pnl < 0 ? "text-[#FF6B74]" : "text-[#20B5A5]", children: formatPnl(trade.pnl) }, "pnl"),
        ],
      }, trade.id)) }, "trades"),
      data.trades.length > 0 && jsx(Pager, { page, more: data.has_more, change: setPage, busy }, "pager"),
    ] });
  }
  return { AdminUsers, RecentDeals };
}
