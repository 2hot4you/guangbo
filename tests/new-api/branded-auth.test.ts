import {existsSync, readFileSync} from "node:fs";
import {resolve} from "node:path";
import {runInNewContext} from "node:vm";
import {describe, expect, it, vi} from "vitest";

const assets = resolve("deploy/new-api/auth");
const siteOrigin = "https://lightwavetech.cn";
const statusPath = "/api/status";
const loginPath = "/api/user/login";
const verifyPath = "/api/user/login/verify";
const registerPath = "/api/user/register";

function status(overrides: Record<string, unknown> = {}) {
  return Response.json({success: true, data: {
    password_login_enabled: true,
    password_login_encryption_enabled: false,
    register_enabled: true,
    password_register_enabled: true,
    email_verification: false,
    turnstile_check: false,
    user_agreement_enabled: false,
    privacy_policy_enabled: false,
    passkey_login: false,
    ...overrides,
  }});
}

function signedIn() {
  return Response.json({success: true, message: "", data: {
    access_token: "private-access-token",
    token_type: "Bearer",
    access_expires_at: Math.floor(Date.now() / 1000) + 900,
    session: {sid: "private-session-id", current: true, login_method: "password"},
    user: {id: 42, username: "private-member"},
  }});
}

function challenge(methods: {method: string; available: boolean}[]) {
  return Response.json({success: true, data: {
    require_verification: true,
    flow_token: "private-flow-token",
    expires_at: Math.floor(Date.now() / 1000) + 300,
    methods,
  }});
}

function boot(
  mode: "login" | "register",
  handleRequest: (path: string) => Response | Promise<Response>,
  {embedded = true, search = "", measuredHeight = 0, broadcast = true} = {},
) {
  const htmlPath = resolve(assets, mode, "index.html");
  const scriptPath = resolve(assets, "auth.js");
  expect(existsSync(htmlPath), `Missing ${mode} form`).toBe(true);
  expect(existsSync(scriptPath), "Missing shared form script").toBe(true);
  const html = readFileSync(htmlPath, "utf8");
  const source = readFileSync(scriptPath, "utf8");
  const page = new DOMParser().parseFromString(html, "text/html");
  document.body.replaceWith(document.adoptNode(page.body));
  const fetch = vi.fn<(path: string, options: RequestInit) => Response | Promise<Response>>(handleRequest);
  const postMessage = vi.fn();
  const replace = vi.fn();
  const storageSet = vi.fn();
  const storageRemove = vi.fn();
  const nativePublish = vi.fn();
  const lock = vi.fn((_name: string, _options: LockOptions, run: () => unknown) => run());
  const browser = {
    parent: {postMessage}, location: {replace, search},
    localStorage: {setItem: storageSet, removeItem: storageRemove}, navigator: {locks: {request: lock}},
  };
  if (!embedded) browser.parent = Object.assign(browser, {postMessage});
  const root = document.querySelector("main")!;
  vi.spyOn(root, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, 360, measuredHeight));
  const BroadcastChannel = broadcast ? class {
    constructor(private name: string) {}
    postMessage(data: unknown) { nativePublish(this.name, data); }
    close() {}
  } : undefined;

  runInNewContext(source, {window: browser, document, fetch, AbortSignal, URLSearchParams, BroadcastChannel, crypto});

  function element<T extends HTMLElement>(id: string) {
    const result = document.getElementById(id);
    if (!result) throw new Error(`Missing test element ${id}`);
    return result as T;
  }

  return {
    fetch, postMessage, replace, nativePublish, storageSet, storageRemove, lock, element,
    input(id: string, value: string) {
      const field = element<HTMLInputElement>(id);
      field.value = value;
      field.dispatchEvent(new Event("input", {bubbles: true}));
    },
    submit(id = "credentials") {
      const event = new Event("submit", {bubbles: true, cancelable: true});
      expect(element(id).dispatchEvent(event)).toBe(false);
    },
    async ready() {
      await vi.waitFor(() => expect(element("submit-credentials")).toBeEnabled());
    },
  };
}

function fillCredentials(form: ReturnType<typeof boot>) {
  form.input("username", "  private-member  ");
  form.input("password", "  secret-password  ");
}

describe("API-origin Guangbo credential forms", () => {
  it("gates login until policy loads and sends only completion to the exact site origin", async () => {
    const policy = Promise.withResolvers<Response>();
    const login = Promise.withResolvers<Response>();
    const form = boot("login", (path) => path === statusPath ? policy.promise : login.promise);
    expect(form.element("submit-credentials")).toBeDisabled();
    form.submit();
    expect(form.fetch).toHaveBeenCalledTimes(1);

    policy.resolve(status());
    await form.ready();
    fillCredentials(form);
    form.submit();
    form.submit();
    expect(form.fetch).toHaveBeenCalledTimes(2);
    expect(form.fetch).toHaveBeenLastCalledWith(loginPath, expect.objectContaining({
      method: "POST",
      credentials: "same-origin",
      mode: "same-origin",
      redirect: "error",
      cache: "no-store",
      body: JSON.stringify({username: "private-member", password: "  secret-password  "}),
    }));
    expect(form.lock).toHaveBeenCalledExactlyOnceWith("new-api:auth-refresh", expect.objectContaining({mode: "exclusive"}), expect.any(Function));
    expect(form.fetch.mock.calls[1][1].signal).toBeUndefined();
    login.resolve(signedIn());

    await vi.waitFor(() => expect(form.postMessage).toHaveBeenCalledWith({type: "guangbo:auth-form-signed-in"}, siteOrigin));
    expect(form.nativePublish).toHaveBeenCalledExactlyOnceWith("new-api:auth-session", {
      kind: "authenticated", sid: "private-session-id", source: expect.any(String), nonce: expect.any(String), timestamp: expect.any(Number),
    });
    expect(form.element<HTMLInputElement>("password").value).toBe("");
    expect(form.replace).not.toHaveBeenCalled();
    expect(form.element<HTMLFormElement>("credentials").method).toBe("post");
  });

  it("reports an initial measured size before policy has loaded", () => {
    const policy = Promise.withResolvers<Response>();
    const form = boot("login", () => policy.promise, {measuredHeight: 240.25});
    expect(form.postMessage).toHaveBeenCalledExactlyOnceWith({type: "guangbo:auth-form-size", height: 241}, siteOrigin);
  });

  it("uses the transient native storage event when BroadcastChannel is unavailable", async () => {
    const form = boot("login", (path) => path === statusPath ? status() : signedIn(), {broadcast: false});
    await form.ready();
    fillCredentials(form);
    form.submit();
    await vi.waitFor(() => expect(form.storageRemove).toHaveBeenCalledWith("new-api:auth-session:event"));
    expect(form.storageSet).toHaveBeenCalledTimes(1);
    expect(form.storageSet.mock.calls[0][0]).toBe("new-api:auth-session:event");
    expect(JSON.parse(form.storageSet.mock.calls[0][1])).toEqual({
      kind: "authenticated", sid: "private-session-id", source: expect.any(String), nonce: expect.any(String), timestamp: expect.any(Number),
    });
  });

  it.each([
    {password_login_enabled: false},
    {password_login_encryption_enabled: true},
    {turnstile_check: true},
    {user_agreement_enabled: true},
    {privacy_policy_enabled: true},
    {turnstile_check: undefined},
  ])("keeps login closed with unhandled or absent required policy %j", async (overrides) => {
    const form = boot("login", () => status(overrides));
    await vi.waitFor(() => expect(form.element("auth-error")).toBeVisible());
    expect(form.element("submit-credentials")).toBeDisabled();
    fillCredentials(form);
    form.submit();
    expect(form.fetch).toHaveBeenCalledTimes(1);
    expect(form.postMessage).not.toHaveBeenCalled();
  });

  it("offers reload when the policy request fails", async () => {
    const form = boot("login", async () => { throw new TypeError("network"); });
    await vi.waitFor(() => expect(form.element("retry")).toBeVisible());
    expect(form.element("auth-error")).toHaveFocus();
    expect(form.element("submit-credentials")).toBeDisabled();
  });

  it("waits for the native OTP challenge and submits a backup code without exposing the flow", async () => {
    const form = boot("login", (path) => {
      if (path === statusPath) return status({passkey_login: true});
      if (path === loginPath) return challenge([{method: "2fa", available: true}, {method: "passkey", available: true}]);
      return signedIn();
    });
    await form.ready();
    fillCredentials(form);
    form.submit();
    await vi.waitFor(() => expect(form.element("otp-code")).toHaveFocus());
    expect(form.element<HTMLInputElement>("password").value).toBe("");
    expect(form.postMessage).not.toHaveBeenCalled();

    form.input("otp-code", "  A123-B456  ");
    form.submit("otp-form");
    expect(form.fetch).toHaveBeenLastCalledWith(verifyPath, expect.objectContaining({
      method: "POST", body: JSON.stringify({flow_token: "private-flow-token", method: "2fa", code: "A123-B456"}),
    }));
    expect(form.lock).toHaveBeenCalledTimes(2);
    expect(form.fetch.mock.calls[2][1].signal).toBeUndefined();
    await vi.waitFor(() => expect(form.postMessage.mock.calls).toEqual([[{type: "guangbo:auth-form-signed-in"}, siteOrigin]]));
  });

  it("stays signed out if the account can only verify with a passkey", async () => {
    const form = boot("login", (path) => path === statusPath ? status() : challenge([{method: "passkey", available: true}]));
    await form.ready();
    fillCredentials(form);
    form.submit();
    await vi.waitFor(() => expect(form.element("auth-error")).toHaveFocus());
    expect(form.element("otp-form")).not.toBeVisible();
    expect(form.postMessage).not.toHaveBeenCalled();
  });

  it("returns to credentials when native verification reports an expired flow", async () => {
    const form = boot("login", (path) => {
      if (path === statusPath) return status();
      if (path === loginPath) return challenge([{method: "2fa", available: true}]);
      return Response.json({success: false, code: "AUTH_FLOW_INVALID", message: "Verification flow expired"});
    });
    await form.ready();
    fillCredentials(form);
    form.submit();
    await vi.waitFor(() => expect(form.element("otp-code")).toHaveFocus());
    form.input("otp-code", "123456");
    form.submit("otp-form");
    await vi.waitFor(() => expect(form.element("auth-error")).toHaveFocus());
    expect(form.element("otp-form")).not.toBeVisible();
    expect(form.element("submit-credentials")).toBeEnabled();
    expect(form.postMessage).not.toHaveBeenCalled();
  });

  it("requires confirmation and registers without unused email fields when verification is off", async () => {
    const form = boot("register", (path) => path === statusPath ? status() : Response.json({success: true, message: ""}), {embedded: false});
    await form.ready();
    expect(form.element("email-verification")).not.toBeVisible();
    fillCredentials(form);
    form.input("confirm-password", "different-password");
    form.submit();
    expect(form.element("auth-error")).toHaveFocus();
    expect(form.fetch).toHaveBeenCalledTimes(1);

    form.input("confirm-password", "  secret-password  ");
    form.submit();
    expect(form.fetch).toHaveBeenLastCalledWith(registerPath, expect.objectContaining({
      method: "POST", body: JSON.stringify({username: "private-member", password: "  secret-password  "}),
    }));
    await vi.waitFor(() => expect(form.replace).toHaveBeenCalledWith(`${siteOrigin}/login?registered=1`));
    expect(form.postMessage).not.toHaveBeenCalled();
  });

  it("requests an email code only at the native endpoint and uses the required registration fields", async () => {
    const form = boot("register", (path) => path === statusPath
      ? status({email_verification: true})
      : Response.json({success: true, message: ""}));
    await form.ready();
    expect(form.element("email-verification")).toBeVisible();
    fillCredentials(form);
    form.input("confirm-password", "  secret-password  ");
    form.input("email", "private+label@example.test");
    form.element<HTMLButtonElement>("send-code").click();
    expect(form.fetch).toHaveBeenLastCalledWith("/api/verification?email=private%2Blabel%40example.test", expect.objectContaining({
      method: "GET", credentials: "same-origin", redirect: "error",
    }));
    await vi.waitFor(() => expect(form.element("verification-code")).toHaveFocus());
    form.input("verification-code", "b17da9");
    form.submit();
    expect(form.fetch).toHaveBeenLastCalledWith(registerPath, expect.objectContaining({
      method: "POST", body: JSON.stringify({
        username: "private-member", password: "  secret-password  ", email: "private+label@example.test", verification_code: "b17da9",
      }),
    }));
    await vi.waitFor(() => expect(form.postMessage.mock.calls).toEqual([[{type: "guangbo:auth-form-registered"}, siteOrigin]]));
  });

  it("does not display an untrusted auth response message or announce success", async () => {
    const form = boot("login", (path) => path === statusPath
      ? status()
      : Response.json({success: false, message: "reflected-private-password"}));
    await form.ready();
    fillCredentials(form);
    form.submit();
    await vi.waitFor(() => expect(form.element("auth-error")).toHaveFocus());
    expect(form.element("auth-error").textContent).not.toContain("reflected-private-password");
    expect(form.postMessage).not.toHaveBeenCalled();
  });
});
