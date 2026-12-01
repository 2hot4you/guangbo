(() => {
  "use strict";

  const siteOrigin = "https://lightwavetech.cn";
  const embedded = window.parent !== window;
  const isLogin = document.body.dataset.authMode === "login";
  const find = (id) => document.getElementById(id);
  const root = find("auth");
  const credentials = find("credentials");
  const credentialFields = find("credential-fields");
  const username = find("username");
  const password = find("password");
  const confirmation = find("confirm-password");
  const email = find("email");
  const verificationCode = find("verification-code");
  const otpForm = find("otp-form");
  const otpFields = find("otp-fields");
  const otpCode = find("otp-code");
  const errorMessage = find("auth-error");
  const statusMessage = find("auth-status");
  const retry = find("retry");

  let ready = false;
  let pending = false;
  let completed = false;
  let emailRequired = false;
  let challenge = null;

  class ApiError extends Error {
    constructor(code) {
      super();
      this.code = code;
    }
  }

  const messages = {
    rateLimit: "操作太频繁，请稍后再试。",
    unavailable: "暂时无法连接账号服务，请稍后再试。",
    expired: "登录验证已过期，请重新输入密码。",
    otherMethod: "此账号需要其他验证方式，请在 API 控制台完成登录。",
  };

  async function request(path, body) {
    const options = {
      method: body ? "POST" : "GET",
      mode: "same-origin",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: {Accept: "application/json"},
    };
    if (body) {
      options.headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(body);
    } else {
      options.signal = AbortSignal.timeout(8_000);
    }

    const response = await fetch(path, options);
    if (response.status === 429) throw new ApiError("rateLimit");
    const payload = await response.json();
    if (response.ok && payload?.success === true) return payload.data;
    if (payload?.success === false && response.status < 500) {
      throw new ApiError(typeof payload.code === "string" ? payload.code : "rejected");
    }
    throw new ApiError("unavailable");
  }

  function loginRequest(path, body) {
    const locks = window.navigator?.locks;
    if (!locks) return request(path, body);

    // Wait for a competing refresh to finish writing its cookie. Once started, the login response can finish writing its own.
    return locks.request("new-api:auth-refresh", {mode: "exclusive", signal: AbortSignal.timeout(4_000)}, () => request(path, body));
  }

  function setMessage(element, message) {
    element.textContent = message;
    element.hidden = !message;
  }

  function showError(message) {
    setMessage(statusMessage, "");
    setMessage(errorMessage, message);
    errorMessage.focus();
  }

  function render() {
    const disabled = !ready || pending || completed;
    credentials.hidden = completed || Boolean(challenge);
    credentialFields.disabled = disabled || Boolean(challenge);
    if (otpForm) {
      otpForm.hidden = completed || !challenge;
      otpFields.disabled = disabled || !challenge;
    }
  }

  async function run(progress, action, onReject) {
    pending = true;
    render();
    setMessage(errorMessage, "");
    setMessage(statusMessage, progress);
    try {
      await action();
      return true;
    } catch (error) {
      if (error instanceof ApiError) {
        showError(error.code === "rateLimit" ? messages.rateLimit : onReject(error.code));
      } else {
        showError(messages.unavailable);
      }
      return false;
    } finally {
      pending = false;
      render();
    }
  }

  function publishNativeSession(sid) {
    if (typeof crypto?.randomUUID !== "function") return;
    const event = {
      kind: "authenticated",
      sid,
      source: crypto.randomUUID(),
      nonce: crypto.randomUUID(),
      timestamp: Date.now(),
    };
    try {
      if (typeof BroadcastChannel === "function") {
        const channel = new BroadcastChannel("new-api:auth-session");
        try {
          channel.postMessage(event);
          return;
        } finally {
          channel.close();
        }
      }
    } catch {
      // The native storage event is a fallback when the browser restricts channels.
    }

    try {
      const storage = window.localStorage;
      const key = "new-api:auth-session:event";
      storage.setItem(key, JSON.stringify(event));
      storage.removeItem(key);
    } catch {
      // The refresh cookie remains the source of truth when storage is unavailable.
    }
  }

  function complete(bundle) {
    if (isLogin && !(
      typeof bundle?.session?.sid === "string" && bundle.session.sid.trim() &&
      bundle.token_type === "Bearer" && typeof bundle.access_token === "string" && bundle.access_token.length > 0 &&
      Number.isSafeInteger(bundle.user?.id) && bundle.user.id > 0
    )) throw new ApiError("unavailable");

    completed = true;
    challenge = null;
    credentials.reset();
    otpForm?.reset();
    setMessage(statusMessage, isLogin ? "登录成功，正在返回官网…" : "注册成功，正在前往登录页…");
    if (isLogin) publishNativeSession(bundle.session.sid);
    if (embedded) {
      window.parent.postMessage({type: isLogin ? "guangbo:auth-form-signed-in" : "guangbo:auth-form-registered"}, siteOrigin);
    } else {
      window.location.replace(siteOrigin + (isLogin ? "/" : "/login?registered=1"));
    }
  }

  function loginRejected(code) {
    if (code === "unavailable") return messages.unavailable;
    if (code === "SECURITY_METHOD_UNAVAILABLE") return messages.otherMethod;
    return "登录失败，请检查用户名、邮箱或密码后重试。";
  }

  function restartLogin() {
    challenge = null;
    otpForm.reset();
    render();
  }

  async function submitCredentials(event) {
    event.preventDefault();
    if (!ready || pending || completed || challenge || !credentials.reportValidity()) return;
    const accountName = username.value.trim();
    if (!accountName) {
      showError(isLogin ? "请输入用户名或邮箱。" : "请输入用户名。");
      return;
    }
    const data = {username: accountName, password: password.value};

    if (isLogin) {
      await run("正在登录…", async () => {
        const result = await loginRequest("/api/user/login", data);
        password.value = "";
        if (result?.require_verification !== true) {
          complete(result);
          return;
        }
        const {methods, flow_token: token, expires_at: expiresAt} = result;
        if (!Array.isArray(methods) || !methods.some((m) => m?.method === "2fa" && m.available === true)) {
          throw new ApiError("SECURITY_METHOD_UNAVAILABLE");
        }
        if (typeof token !== "string" || !token || !Number.isSafeInteger(expiresAt)) throw new ApiError("unavailable");
        if (expiresAt * 1_000 <= Date.now()) throw new ApiError("AUTH_FLOW_INVALID");
        challenge = {token, expiresAt};
        setMessage(statusMessage, "");
      }, (code) => code === "AUTH_FLOW_INVALID" ? messages.expired : loginRejected(code));
      if (challenge) otpCode.focus();
      return;
    }

    const passwordLength = [...data.password].length;
    if (passwordLength < 8 || passwordLength > 128) {
      showError("请输入 8–128 个字符作为密码。");
      return;
    }
    if (data.password !== confirmation.value) {
      showError("两次输入的密码不一致，请重新确认。");
      return;
    }
    if (emailRequired) {
      data.email = email.value.trim();
      data.verification_code = verificationCode.value.trim();
      if (!data.verification_code) {
        showError("请输入邮箱验证码。");
        return;
      }
    }
    await run("正在注册…", async () => {
      await request("/api/user/register", data);
      complete();
    }, (code) => code === "unavailable" ? messages.unavailable : emailRequired
      ? "注册失败，请检查用户名、邮箱和验证码后重试。"
      : "注册失败，请检查用户名是否已被使用后重试。");
  }

  async function submitOtp(event) {
    event.preventDefault();
    if (!challenge || pending || completed || !otpForm.reportValidity()) return;
    if (challenge.expiresAt * 1_000 <= Date.now()) {
      restartLogin();
      showError(messages.expired);
      return;
    }
    const code = otpCode.value.trim();
    if (!code) {
      showError("请输入两步验证码或备用代码。");
      return;
    }

    await run("正在验证…", async () => {
      const result = await loginRequest("/api/user/login/verify", {flow_token: challenge.token, method: "2fa", code});
      complete(result);
    }, (error) => {
      if (error === "AUTH_FLOW_INVALID") {
        restartLogin();
        return messages.expired;
      }
      if (error === "SECURITY_VERIFICATION_LOCKED") return "尝试次数过多，请稍后重新登录。";
      if (error === "SECURITY_METHOD_UNAVAILABLE" || error === "TWOFA_NOT_ENABLED") {
        restartLogin();
        return messages.otherMethod;
      }
      return error === "unavailable" ? messages.unavailable : "验证码或备用代码有误，请检查后重试。";
    });
  }

  async function sendEmailCode() {
    if (!ready || completed || !emailRequired || pending || !email.reportValidity()) return;
    const sent = await run("正在发送验证码…", async () => {
      const query = new URLSearchParams({email: email.value.trim()});
      await request(`/api/verification?${query}`);
      setMessage(statusMessage, "验证码已发送，请查收邮件。");
    }, (code) => code === "unavailable" ? messages.unavailable : "无法发送验证码，请检查邮箱地址后重试。");
    if (sent) verificationCode.focus();
  }

  async function start() {
    const sharedFlags = ["turnstile_check", "user_agreement_enabled", "privacy_policy_enabled"];
    const modeFlags = isLogin
      ? ["password_login_enabled", "password_login_encryption_enabled"]
      : ["register_enabled", "password_register_enabled", "email_verification"];
    try {
      const policy = await request("/api/status");
      if (![...sharedFlags, ...modeFlags].every((flag) => typeof policy?.[flag] === "boolean")) {
        throw new Error("Incomplete authentication policy");
      }
      if (sharedFlags.some((flag) => policy[flag]) || (isLogin && policy.password_login_encryption_enabled)) {
        showError("当前安全设置需要在 API 控制台完成此操作。");
        return;
      }
      if (isLogin ? !policy.password_login_enabled : !policy.register_enabled || !policy.password_register_enabled) {
        showError(isLogin ? "当前未开放密码登录。" : "当前未开放密码注册。");
        return;
      }
      emailRequired = !isLogin && policy.email_verification;
      if (emailRequired) {
        find("email-verification").hidden = false;
        email.required = true;
        verificationCode.required = true;
      }
      if (isLogin && !embedded && new URLSearchParams(window.location.search).get("registered") === "1") {
        setMessage(statusMessage, "账号已注册，请登录。");
      }
      ready = true;
      render();
    } catch {
      retry.hidden = false;
      showError("暂时无法加载账号表单，请重新加载后重试。");
    } finally {
      find("startup").hidden = true;
    }
  }

  credentials.addEventListener("submit", submitCredentials);
  otpForm?.addEventListener("submit", submitOtp);
  find("restart-login")?.addEventListener("click", () => {
    if (pending || completed) return;
    restartLogin();
    setMessage(errorMessage, "");
    password.focus();
  });
  find("send-code")?.addEventListener("click", sendEmailCode);

  if (embedded) {
    document.documentElement.dataset.embedded = "";
    let lastHeight = 0;
    const reportSize = () => {
      const height = Math.ceil(root.getBoundingClientRect().height);
      if (height > 0 && height !== lastHeight) {
        lastHeight = height;
        window.parent.postMessage({type: "guangbo:auth-form-size", height}, siteOrigin);
      }
    };
    if (typeof ResizeObserver === "function") new ResizeObserver(reportSize).observe(root);
    reportSize();
  }
  void start();
})();
