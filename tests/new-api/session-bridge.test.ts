import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {runInNewContext} from "node:vm";
import {afterEach, describe, expect, it, vi} from "vitest";

const parentOrigin = "https://lightwavetech.cn";
const resultType = "guangbo:new-api-result";
const changedType = "guangbo:new-api-changed";
const refreshPath = "/api/user/auth/refresh";
const logoutPath = "/api/user/auth/logout";
const selfPath = "/api/user/self";
const statusPath = "/api/status";
const syncChannel = "new-api:auth-session";
const storageKey = "new-api:auth-session:event";
const account = {id: 42, username: "member", group: "research", balance: "¥14.00"};
const confirmedSID = "9ebd5d4e-5d84-41da-ade0-a696fb689ca8";
const accessToken = "private-access-token";

function upstreamUser(quota = 1_000_000) {
  return {
    id: 42,
    username: "member",
    group: "research",
    quota,
    email: "private@example.com",
    used_quota: 2_000_000,
    permissions: {admin: true},
  };
}

function upstreamSession(sid = confirmedSID) {
  return Response.json({
    success: true,
    message: "",
    data: {
      access_token: accessToken,
      token_type: "Bearer",
      access_expires_at: Math.floor(Date.now() / 1_000) + 900,
      session: {
        sid,
        current: true,
        login_method: "password",
        ip: "192.0.2.1",
        user_agent: "test browser",
        created_at: 1,
        last_active_at: 2,
        expires_at: 3,
      },
      user: upstreamUser(),
    },
  });
}

function upstreamStatus(settings: Record<string, unknown> = {}) {
  return Response.json({
    success: true,
    data: {quota_display_type: "CNY", quota_per_unit: 500_000, usd_exchange_rate: 7, ...settings},
  });
}

function boot(fetchResponse: (path: string, init: RequestInit) => Promise<Response> | Response, options: {
  cookie?: string;
  channel?: boolean;
  locks?: boolean;
  stallLock?: boolean;
  topLevel?: boolean;
} = {}) {
  const directory = resolve("deploy/new-api/bridge");
  const html = readFileSync(resolve(directory, "index.html"), "utf8");
  const page = new DOMParser().parseFromString(html, "text/html");
  const script = page.querySelector("script[type=module][src]")?.getAttribute("src") ?? "";
  expect(script).toMatch(/^\.\/[^/]+\.js$/);

  const postMessage = vi.fn();
  const parent = {postMessage};
  const browser = new EventTarget();
  const requests = vi.fn(async (path: string, init: RequestInit) => fetchResponse(path, init));
  const syncEvents = new EventTarget();
  const publish = vi.fn();
  const persist = vi.fn();
  const forget = vi.fn();
  const lock = vi.fn(async (_name: string, {signal}: LockOptions, callback: () => Promise<unknown>) => {
    if (!options.stallLock) return callback();
    return new Promise((_resolve, reject) => {
      signal?.addEventListener("abort", () => reject(signal.reason), {once: true});
    });
  });

  class AuthBroadcastChannel {
    constructor(name: string) {
      expect(name).toBe(syncChannel);
    }

    addEventListener = syncEvents.addEventListener.bind(syncEvents);
    postMessage = publish;
  }

  const frameDocument = {cookie: options.cookie ?? "new_api_has_session=1"};
  Object.assign(browser, {
    parent: options.topLevel ? browser : parent,
    localStorage: {setItem: persist, removeItem: forget},
  });
  runInNewContext(readFileSync(resolve(directory, script), "utf8"), {
    window: browser,
    document: frameDocument,
    navigator: {locks: options.locks === false ? undefined : {request: lock}},
    BroadcastChannel: options.channel === false ? undefined : AuthBroadcastChannel,
    fetch: requests,
    crypto,
    Date,
    AbortController,
    setTimeout,
    clearTimeout,
  });

  function dispatch(target: EventTarget, name: string, fields: Record<string, unknown>) {
    target.dispatchEvent(Object.assign(new Event(name), fields));
  }

  return {
    postMessage, requests, lock, publish, persist, forget, frameDocument,
    request(id: string, action = "snapshot", {origin = parentOrigin, source = parent, accountId = 42} = {}) {
      const data = {type: "guangbo:new-api-request", id, action, ...(action === "logout" ? {accountId} : {})};
      dispatch(browser, "message", {origin, source, data});
    },
    nativeEvent(kind: string, sid: string, viaStorage = false) {
      const data = {kind, sid, timestamp: Date.now(), source: "dashboard", nonce: "event-1"};
      if (viaStorage) {
        dispatch(browser, "storage", {key: storageKey, newValue: JSON.stringify(data)});
      } else {
        dispatch(syncEvents, "message", {data});
      }
    },
  };
}

async function expectResult(
  frame: ReturnType<typeof boot>,
  id: string,
  status: string,
  details?: typeof account,
) {
  await vi.waitFor(() => {
    expect(frame.postMessage).toHaveBeenCalledWith(
      {type: resultType, id, status, ...(details ? {account: details} : {})},
      parentOrigin,
    );
  });
}

function successfulFetch(path: string) {
  if (path === refreshPath) return upstreamSession();
  if (path === selfPath) return Response.json({success: true, data: upstreamUser()});
  if (path === statusPath) return upstreamStatus();
  if (path === logoutPath) return Response.json({success: true, message: ""});
  throw new Error("Unexpected API path");
}

afterEach(() => {
  vi.useRealTimers();
});

describe("API-origin session bridge", () => {
  it("ignores other origins and the wrong source before returning only the public account fields", async () => {
    const frame = boot(successfulFetch);
    frame.request("other-origin", "snapshot", {origin: "https://www.lightwavetech.cn"});
    frame.request("wrong-source", "snapshot", {source: {postMessage: vi.fn()}});
    frame.request("wrong-action", "refresh");
    expect(frame.requests).not.toHaveBeenCalled();
    expect(frame.postMessage).not.toHaveBeenCalled();

    frame.request("snapshot");
    await expectResult(frame, "snapshot", "authenticated", account);
    expect(frame.postMessage).toHaveBeenCalledTimes(1);
    expect(frame.requests).toHaveBeenCalledWith(refreshPath, expect.objectContaining({
      method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
    }));
    expect(frame.lock).toHaveBeenCalledWith("new-api:auth-refresh", expect.any(Object), expect.any(Function));
  });

  it("skips anonymous bootstrap requests without a session hint", async () => {
    const frame = boot(successfulFetch, {cookie: "not_new_api_has_session=1"});

    frame.request("cold");
    await expectResult(frame, "cold", "anonymous");
    frame.request("repeat");
    await expectResult(frame, "repeat", "anonymous");
    expect(frame.requests).not.toHaveBeenCalled();

    frame.frameDocument.cookie = "another=value; new_api_has_session=1";
    frame.request("after-login");
    await expectResult(frame, "after-login", "authenticated", account);
  });

  it("accepts a native refresh 401 when the hint was stale", async () => {
    const frame = boot(() => new Response(null, {status: 401}));
    frame.request("stale-hint");
    await expectResult(frame, "stale-hint", "anonymous");
  });

  it("updates the balance on repeated snapshots without another refresh rotation", async () => {
    const frame = boot((path) => path === selfPath
      ? Response.json({success: true, data: upstreamUser(2_000_000)})
      : successfulFetch(path));
    frame.request("snapshot");
    await expectResult(frame, "snapshot", "authenticated", account);
    frame.request("focus");
    await expectResult(frame, "focus", "authenticated", {...account, balance: "¥28.00"});
    expect(frame.requests.mock.calls.map(([path]) => path)).toEqual([refreshPath, statusPath, selfPath, statusPath]);
    expect(frame.requests).toHaveBeenCalledWith(selfPath, expect.objectContaining({
      method: "GET", cache: "no-store", headers: {Authorization: `Bearer ${accessToken}`},
    }));
  });

  it("revalidates the refresh cookie after the profile endpoint returns 401", async () => {
    const frame = boot((path) => path === selfPath ? new Response(null, {status: 401}) : successfulFetch(path));
    frame.request("snapshot");
    await expectResult(frame, "snapshot", "authenticated", account);
    frame.request("expired");
    await expectResult(frame, "expired", "authenticated", account);
    expect(frame.requests.mock.calls.map(([path]) => path)).toEqual([refreshPath, statusPath, selfPath, refreshPath, statusPath]);
    expect(frame.requests.mock.calls[3][1].headers).toEqual({"X-Auth-Session": confirmedSID});
  });

  it("reports a temporarily unavailable profile without rotating the cookie", async () => {
    const frame = boot((path) => path === selfPath ? new Response(null, {status: 503}) : successfulFetch(path));
    frame.request("snapshot");
    await expectResult(frame, "snapshot", "authenticated", account);
    frame.request("profile-service-failed");
    await expectResult(frame, "profile-service-failed", "unavailable");
    expect(frame.requests.mock.calls.map(([path]) => path)).toEqual([refreshPath, statusPath, selfPath]);
  });

  it.each([403, 409, 429, 500])("treats HTTP %i as unavailable instead of anonymous", async (status) => {
    const frame = boot(() => Response.json({success: false}, {status}));
    frame.request("failed");
    await expectResult(frame, "failed", "unavailable");
  });

  it("rejects an incomplete refresh bundle", async () => {
    const frame = boot(() => Response.json({success: true, data: {user: {id: 42}}}));
    frame.request("malformed");
    await expectResult(frame, "malformed", "unavailable");
  });

  it.each([
    [{quota_display_type: "USD"}, "$2.00"],
    [{quota_display_type: "CUSTOM", custom_currency_symbol: "€", custom_currency_exchange_rate: 0.9}, "€1.80"],
    [{quota_display_type: "TOKENS"}, "1,000,000 tokens"],
    [{quota_display_type: "CNY", usd_exchange_rate: null}, "1,000,000 额度"],
  ])("uses the server's balance display configuration %j", async (settings, balance) => {
    const frame = boot((path) => path === refreshPath ? upstreamSession() : upstreamStatus(settings));
    frame.request("balance");
    await expectResult(frame, "balance", "authenticated", {...account, balance});
  });

  it("labels the balance as raw quota when status is unavailable", async () => {
    const frame = boot((path) => path === refreshPath ? upstreamSession() : new Response(null, {status: 503}));
    frame.request("balance");
    await expectResult(frame, "balance", "authenticated", {...account, balance: "1,000,000 额度"});
  });

  it("shares one refresh across overlapping snapshot requests and ignores duplicate IDs", async () => {
    let respond!: (response: Response) => void;
    const response = new Promise<Response>((resolveResponse) => { respond = resolveResponse; });
    const frame = boot((path) => path === refreshPath ? response : successfulFetch(path));

    frame.request("first");
    frame.request("first");
    frame.request("second");
    respond(upstreamSession());
    await expectResult(frame, "first", "authenticated", account);
    await expectResult(frame, "second", "authenticated", account);
    expect(frame.postMessage).toHaveBeenCalledTimes(2);
    expect(frame.requests.mock.calls.filter(([path]) => path === refreshPath)).toHaveLength(1);
  });

  it("accepts a bounded native refresh-race recovery without Web Locks", async () => {
    let attempts = 0;
    const frame = boot((path) => {
      if (path === refreshPath && attempts++ === 0) {
        return Response.json({success: false, code: "AUTH_REFRESH_RACE"}, {status: 409});
      }
      return successfulFetch(path);
    }, {locks: false});
    frame.request("race");
    await expectResult(frame, "race", "authenticated", account);
    expect(attempts).toBe(2);
  });

  it("requires a confirmed account before sending a logout request", async () => {
    const frame = boot(successfulFetch);
    frame.request("unbound", "logout");
    await expectResult(frame, "unbound", "unavailable");
    expect(frame.requests).not.toHaveBeenCalled();
  });

  it("rejects logout for a different displayed account", async () => {
    const frame = boot(successfulFetch);
    frame.request("snapshot");
    await expectResult(frame, "snapshot", "authenticated", account);
    frame.request("different-account", "logout", {accountId: 41});
    await expectResult(frame, "different-account", "unavailable");
    expect(frame.requests.mock.calls.map(([path]) => path)).toEqual([refreshPath, statusPath]);
  });

  it("logs out the exact last confirmed API session and notifies native tabs", async () => {
    const frame = boot(successfulFetch);
    frame.request("snapshot");
    await expectResult(frame, "snapshot", "authenticated", account);
    frame.request("sign-out", "logout");
    await expectResult(frame, "sign-out", "anonymous");

    expect(frame.requests).toHaveBeenCalledWith(logoutPath, expect.objectContaining({
      method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: {"X-Auth-Session": confirmedSID, Authorization: `Bearer ${accessToken}`},
    }));
    expect(frame.lock.mock.calls.map(([name]) => name)).toEqual(["new-api:auth-refresh", "new-api:auth-refresh"]);
    expect(frame.publish).toHaveBeenCalledWith(expect.objectContaining({kind: "signed_out", sid: confirmedSID}));
    expect(frame.postMessage).toHaveBeenCalledTimes(2);
  });

  it("does not retry a stale logout against the replacement session", async () => {
    const frame = boot((path) => path === logoutPath
      ? Response.json({success: false, code: "AUTH_SESSION_MISMATCH"}, {status: 409})
      : successfulFetch(path));
    frame.request("snapshot");
    await expectResult(frame, "snapshot", "authenticated", account);
    frame.request("stale-sign-out", "logout");
    await expectResult(frame, "stale-sign-out", "unavailable");
    expect(frame.requests.mock.calls.map(([path]) => path)).toEqual([refreshPath, statusPath, logoutPath]);
    expect(frame.publish).not.toHaveBeenCalled();
  });

  it("does not treat a rejected logout as a signed-out session", async () => {
    const frame = boot((path) => path === logoutPath ? new Response(null, {status: 401}) : successfulFetch(path));
    frame.request("snapshot");
    await expectResult(frame, "snapshot", "authenticated", account);
    frame.request("rejected-sign-out", "logout");
    await expectResult(frame, "rejected-sign-out", "unavailable");
    expect(frame.publish).not.toHaveBeenCalled();
  });

  it("suppresses an in-flight identity when native tabs switch sessions", async () => {
    let respond!: (response: Response) => void;
    const response = new Promise<Response>((resolveResponse) => { respond = resolveResponse; });
    let calls = 0;
    const frame = boot((path) => path === refreshPath && calls++ === 0 ? response : successfulFetch(path));
    frame.nativeEvent("authenticated", "before-parent-handshake");
    expect(frame.postMessage).not.toHaveBeenCalled();

    frame.request("old");
    await vi.waitFor(() => expect(frame.requests).toHaveBeenCalledTimes(1));
    frame.nativeEvent("authenticated", "replaced-session");
    expect(frame.postMessage).toHaveBeenCalledWith({type: changedType}, parentOrigin);
    respond(upstreamSession());
    await expectResult(frame, "old", "unavailable");

    frame.request("new");
    await expectResult(frame, "new", "authenticated", account);
  });

  it("receives and publishes native auth changes via storage without BroadcastChannel", async () => {
    const frame = boot(successfulFetch, {channel: false});
    frame.request("snapshot");
    await expectResult(frame, "snapshot", "authenticated", account);
    frame.nativeEvent("authenticated", "another-session", true);
    expect(frame.postMessage).toHaveBeenCalledWith({type: changedType}, parentOrigin);

    frame.request("next-snapshot");
    await expectResult(frame, "next-snapshot", "authenticated", account);
    frame.request("sign-out", "logout");
    await expectResult(frame, "sign-out", "anonymous");
    expect(frame.persist).toHaveBeenCalledWith(storageKey, expect.any(String));
    expect(JSON.parse(frame.persist.mock.calls[0][1])).toEqual(expect.objectContaining({
      kind: "signed_out", sid: confirmedSID,
    }));
    expect(frame.forget).toHaveBeenCalledWith(storageKey);
  });

  it("times out waiting for the native lock without sending an auth request", async () => {
    vi.useFakeTimers();
    const frame = boot(successfulFetch, {stallLock: true});
    frame.request("stalled");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(frame.postMessage).toHaveBeenCalledWith({
      type: resultType, id: "stalled", status: "unavailable",
    }, parentOrigin);
    expect(frame.requests).not.toHaveBeenCalled();
  });

  it("allows an already-sent refresh to deliver the rotated cookie after the lock deadline", async () => {
    vi.useFakeTimers();
    const frame = boot((path, {signal}) => {
      if (path !== refreshPath) return successfulFetch(path);
      return new Promise<Response>((resolve, reject) => {
        signal?.addEventListener("abort", () => reject(signal.reason), {once: true});
        setTimeout(() => resolve(upstreamSession()), 5_000);
      });
    });
    frame.request("slow-refresh");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(frame.postMessage).toHaveBeenCalledWith({
      type: resultType, id: "slow-refresh", status: "authenticated", account,
    }, parentOrigin);
  });
});
