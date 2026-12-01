const parentOrigin = "https://lightwavetech.cn";
const requestType = "guangbo:new-api-request";
const resultType = "guangbo:new-api-result";
const changedType = "guangbo:new-api-changed";
const authChannel = "new-api:auth-session";
const authStorageKey = "new-api:auth-session:event";
const authLock = "new-api:auth-refresh";
const refreshPath = "/api/user/auth/refresh";
const logoutPath = "/api/user/auth/logout";

const unavailable = {status: "unavailable"};
const anonymous = {status: "anonymous"};
const refreshRaceDelays = [80, 200, 500];
const numberFormat = new Intl.NumberFormat("zh-CN");

async function withDeadline(milliseconds, run) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), milliseconds);
  try {
    return await run(controller.signal);
  } finally {
    clearTimeout(timeout);
  }
}

async function withAuthLock(run) {
  if (!navigator.locks) return run();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4_000);
  try {
    return await navigator.locks.request(authLock, {mode: "exclusive", signal: controller.signal}, () => {
      clearTimeout(timeout);
      // Let a refresh response deliver its rotated cookie once the POST has started.
      return run();
    });
  } finally {
    clearTimeout(timeout);
  }
}

function request(path, method, signal, headers) {
  return fetch(path, {
    method,
    headers,
    signal,
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
  });
}

function hasSessionHint() {
  try {
    return /(?:^|;\s*)new_api_has_session=1(?:;|$)/.test(document.cookie);
  } catch {
    return true;
  }
}

function validUser(user) {
  return (
    Number.isSafeInteger(user?.id) && user.id > 0 &&
    typeof user.username === "string" && Boolean(user.username.trim()) &&
    typeof user.group === "string" && Boolean(user.group.trim()) &&
    Number.isSafeInteger(user.quota)
  );
}

function validSession(bundle) {
  return (
    validUser(bundle?.user) &&
    typeof bundle.session?.sid === "string" && bundle.session.sid.length > 0 &&
    bundle.token_type === "Bearer" &&
    typeof bundle.access_token === "string" && bundle.access_token.length > 0 &&
    Number.isSafeInteger(bundle.access_expires_at) && bundle.access_expires_at > 0
  );
}

function hasValidToken(session) {
  return session && Date.now() / 1_000 < session.expiresAt;
}

function authorization(session) {
  return {Authorization: `Bearer ${session.token}`};
}

async function readProfile(session) {
  return withDeadline(2_000, async (signal) => {
    const response = await request("/api/user/self", "GET", signal, authorization(session));
    if (response.status === 401) return anonymous;
    if (!response.ok) return unavailable;

    const payload = await response.json();
    return payload?.success === true && validUser(payload.data) && payload.data.id === session.id
      ? {status: "authenticated", user: payload.data}
      : unavailable;
  });
}

async function refresh(sid, isCurrent) {
  let races = 0;
  while (isCurrent()) {
    const headers = sid ? {"X-Auth-Session": sid} : undefined;
    const response = await request(refreshPath, "POST", undefined, headers);
    if (response.status === 401) return anonymous;
    if (!response.ok && response.status !== 409) return unavailable;

    const payload = await response.json();
    if (response.ok && payload?.success === true && validSession(payload.data)) {
      return {status: "authenticated", bundle: payload.data};
    }

    if (response.status === 409 && payload?.code === "AUTH_SESSION_MISMATCH" && sid) {
      // A snapshot may show the replacement account. A logout may only target its original SID.
      sid = undefined;
      continue;
    }

    const delay = refreshRaceDelays[races];
    if (response.status === 409 && payload?.code === "AUTH_REFRESH_RACE" && delay !== undefined) {
      races += 1;
      await new Promise((resolve) => setTimeout(resolve, delay));
      continue;
    }

    break;
  }
  return unavailable;
}

async function readCurrencySettings() {
  try {
    return await withDeadline(1_000, async (signal) => {
      const response = await request("/api/status", "GET", signal);
      if (response.ok) {
        const payload = await response.json();
        if (payload?.success === true) return payload.data;
      }
    });
  } catch {
    // Currency settings can be unavailable while the session is valid.
  }
}

function formatBalance(quota, settings) {
  const units = numberFormat.format(quota);
  const fallback = `${units} 额度`;
  const type = settings?.quota_display_type;
  if (type === "TOKENS") return `${units} tokens`;

  const quotaPerUnit = settings?.quota_per_unit;
  const symbol = type === "USD" ? "$" : type === "CNY" ? "¥" : settings?.custom_currency_symbol;
  const rate = type === "USD" ? 1 : type === "CNY"
    ? settings?.usd_exchange_rate
    : settings?.custom_currency_exchange_rate;

  if (
    !["USD", "CNY", "CUSTOM"].includes(type) ||
    !Number.isFinite(quotaPerUnit) || quotaPerUnit <= 0 ||
    !Number.isFinite(rate) || rate <= 0 ||
    typeof symbol !== "string" || !symbol.trim()
  ) return fallback;

  const amount = quota / quotaPerUnit * rate;
  if (!Number.isFinite(amount)) return fallback;
  const digits = amount !== 0 && Math.abs(amount) < 1 ? 4 : 2;
  return symbol.trim() + new Intl.NumberFormat("zh-CN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
}

function startSessionBridge() {
  let parentVerified = false;
  let session = null;
  let revision = 0;
  const commands = [];
  const receivedIds = new Set();

  function send(payload) {
    window.parent.postMessage(payload, parentOrigin);
  }

  const syncSource = crypto.randomUUID();
  let channel;
  try {
    if (typeof BroadcastChannel === "function") channel = new BroadcastChannel(authChannel);
  } catch {
    // Some browsers deny access to storage channels in embedded contexts.
  }

  function publishSignOut(sid) {
    const event = {kind: "signed_out", sid, source: syncSource, nonce: crypto.randomUUID(), timestamp: Date.now()};
    try {
      if (channel) {
        channel.postMessage(event);
        return;
      }
    } catch {
      // Fall back to the dashboard's storage event protocol.
    }

    try {
      window.localStorage.setItem(authStorageKey, JSON.stringify(event));
      window.localStorage.removeItem(authStorageKey);
    } catch {
      // Native session synchronization is best-effort.
    }
  }

  function onNativeChange(event) {
    if (
      !event || (event.kind !== "authenticated" && event.kind !== "signed_out") ||
      typeof event.sid !== "string" || !event.sid ||
      typeof event.source !== "string" || event.source === syncSource ||
      typeof event.nonce !== "string" || !Number.isFinite(event.timestamp) ||
      Math.abs(Date.now() - event.timestamp) >= 60_000
    ) return;

    if (session && (event.kind === "authenticated"
      ? event.sid === session.sid
      : event.sid !== session.sid)) return;

    revision += 1;
    session = null;
    if (parentVerified) send({type: changedType});
  }

  channel?.addEventListener("message", (event) => onNativeChange(event.data));
  window.addEventListener("storage", (event) => {
    if (event.key !== authStorageKey || !event.newValue) return;
    try {
      onNativeChange(JSON.parse(event.newValue));
    } catch {
      // Ignore malformed storage events.
    }
  });

  function confirmAnonymous() {
    session = null;
    return anonymous;
  }

  async function snapshot(isCurrent) {
    // Match New API's public bootstrap and preserve the rate-limit budget for sign-in.
    if (!session && !hasSessionHint()) return anonymous;

    let user;
    let confirmedSession = session;
    if (hasValidToken(confirmedSession)) {
      const profile = await readProfile(confirmedSession);
      if (!isCurrent() || profile.status === "unavailable") return unavailable;
      user = profile.user;
    }

    if (!user) {
      const result = await withAuthLock(() => refresh(confirmedSession?.sid, isCurrent));
      if (!isCurrent()) return unavailable;
      if (result.status === "anonymous") return confirmAnonymous();
      if (result.status !== "authenticated") return result;

      const {session: loginSession, access_token, access_expires_at} = result.bundle;
      user = result.bundle.user;
      confirmedSession = {id: user.id, sid: loginSession.sid, token: access_token, expiresAt: access_expires_at};
    }

    const settings = await readCurrencySettings();
    if (!isCurrent()) return unavailable;
    const account = {
      id: user.id,
      username: user.username,
      group: user.group,
      balance: formatBalance(user.quota, settings),
    };
    session = confirmedSession;
    return {status: "authenticated", account};
  }

  function logout(sid, isCurrent) {
    return withAuthLock(async () => {
      if (!isCurrent() || sid !== session?.sid) return unavailable;
      const headers = {...(hasValidToken(session) ? authorization(session) : {}), "X-Auth-Session": sid};

      const response = await request(logoutPath, "POST", undefined, headers);
      if (!isCurrent()) return unavailable;
      if (response.status === 409) {
        session = null;
        return unavailable;
      }
      if (!response.ok || (await response.json())?.success !== true || !isCurrent()) return unavailable;

      publishSignOut(sid);
      return confirmAnonymous();
    });
  }

  function reply(id, result) {
    send({type: resultType, id, ...result});
  }

  async function processCommands() {
    while (commands.length) {
      const command = commands[0];
      const isCurrent = () => command.revision === revision;
      let result = unavailable;
      try {
        if (isCurrent()) {
          result = await (command.action === "snapshot"
            ? snapshot(isCurrent)
            : logout(command.sid, isCurrent));
        }
      } catch {
        // Timeouts, network failures and invalid response bodies are retryable.
      }

      commands.shift();
      for (const id of command.ids) reply(id, isCurrent() ? result : unavailable);
    }
  }

  window.addEventListener("message", (event) => {
    if (event.origin !== parentOrigin || event.source !== window.parent) return;
    const {type, action, id, accountId} = event.data ?? {};
    if (
      type !== requestType || (action !== "snapshot" && action !== "logout") ||
      typeof id !== "string" || !id || id.length > 128 ||
      receivedIds.has(id) || commands.some((command) => command.ids.includes(id))
    ) return;

    parentVerified = true;
    receivedIds.add(id);
    if (receivedIds.size > 64) receivedIds.delete(receivedIds.values().next().value);

    const sid = action === "logout" ? session?.sid : undefined;
    if (action === "logout" && (!sid || accountId !== session.id)) {
      reply(id, unavailable);
      return;
    }

    const latest = commands[commands.length - 1];
    if (latest?.action === action && latest.sid === sid && latest.revision === revision) {
      if (latest.ids.length < 16) latest.ids.push(id);
      else reply(id, unavailable);
      return;
    }

    if (commands.length >= 3) {
      reply(id, unavailable);
      return;
    }

    commands.push({action, sid, revision, ids: [id]});
    if (commands.length === 1) void processCommands();
  });
}

if (window.parent !== window) startSessionBridge();
