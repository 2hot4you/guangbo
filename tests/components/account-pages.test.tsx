import {act, cleanup, fireEvent, render, screen} from "@testing-library/react";
import {afterEach, describe, expect, it, vi} from "vitest";
import LoginPage, {metadata as loginMetadata} from "@/app/(auth)/login/page";
import RegisterPage, {metadata as registerMetadata} from "@/app/(auth)/register/page";
import sitemap from "@/app/sitemap";
import {readAuthFrameMessage} from "@/components/account/account-frame";

const apiOrigin = "https://api.lightwavetech.cn";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("branded account pages", () => {
  it("embeds the login form with only the required sandbox permissions", async () => {
    render(await LoginPage({searchParams: Promise.resolve({})}));
    expect(screen.getByRole("heading", {level: 1, name: "登录光波互联"})).toBeVisible();
    const frame = screen.getByTitle("登录表单");
    expect(frame).toHaveAttribute("src", `${apiOrigin}/guangbo-auth/login/`);
    expect(frame).toHaveAttribute("sandbox", "allow-scripts allow-same-origin allow-forms");
    expect(frame).toHaveAttribute("referrerpolicy", "origin");
    expect(screen.getByRole("link", {name: "立即注册"})).toHaveAttribute("href", "/register");
  });

  it("embeds the registration form and links back to login", () => {
    render(<RegisterPage />);
    expect(screen.getByRole("heading", {level: 1, name: "注册光波互联账号"})).toBeVisible();
    expect(screen.getByTitle("注册表单")).toHaveAttribute("src", `${apiOrigin}/guangbo-auth/register/`);
    expect(screen.getByRole("link", {name: "去登录"})).toHaveAttribute("href", "/login");
  });

  it("shows the registration success notice and passes only the allowed query flag", async () => {
    render(await LoginPage({searchParams: Promise.resolve({registered: "1", username: "example-user"})}));
    expect(screen.getByText("注册成功，请登录。", {exact: true})).toBeVisible();
    expect(screen.getByTitle("登录表单")).toHaveAttribute("src", `${apiOrigin}/guangbo-auth/login/?registered=1`);
  });

  it("ignores a repeated registration flag", async () => {
    render(await LoginPage({searchParams: Promise.resolve({registered: ["1", "2"]})}));
    expect(screen.queryByText("注册成功，请登录。")).not.toBeInTheDocument();
    expect(screen.getByTitle("登录表单")).toHaveAttribute("src", `${apiOrigin}/guangbo-auth/login/`);
  });

  it("keeps both account pages out of indexing", async () => {
    expect(loginMetadata.robots).toMatchObject({index: false});
    expect(registerMetadata.robots).toMatchObject({index: false});
    const paths = (await sitemap()).map((entry) => new URL(entry.url).pathname);
    expect(paths).not.toContain("/login");
    expect(paths).not.toContain("/register");
  });

  it("allows the standalone form when a valid size does not arrive after load", () => {
    vi.useFakeTimers();
    render(<RegisterPage />);
    const frame = screen.getByTitle("注册表单");
    fireEvent.load(frame);
    expect(screen.getByRole("status")).toHaveTextContent("正在加载表单");
    act(() => vi.runOnlyPendingTimers());
    expect(screen.getByRole("status")).toHaveTextContent("暂时无法加载表单");
    expect(screen.getByRole("link", {name: "直接打开注册表单"})).toHaveAttribute("href", `${apiOrigin}/guangbo-auth/register/`);
    fireEvent(window, new MessageEvent("message", {origin: apiOrigin, source: (frame as HTMLIFrameElement).contentWindow, data: {type: "guangbo:auth-form-size", height: 428}}));
    expect(frame).toBeVisible();
    expect(frame).toHaveStyle({height: "428px"});
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

describe("account frame messages", () => {
  const size = {type: "guangbo:auth-form-size", height: 440};

  it("ignores messages from any other origin or window", () => {
    expect(readAuthFrameMessage({origin: "https://lightwavetech.cn", source: window, data: size}, window, "login")).toBeNull();
    expect(readAuthFrameMessage({origin: apiOrigin, source: null, data: size}, window, "login")).toBeNull();
  });

  it("accepts and bounds only positive finite numeric dimensions", () => {
    function read(height: unknown) {
      return readAuthFrameMessage({origin: apiOrigin, source: window, data: {...size, height}}, window, "login");
    }

    expect(read(440)).toEqual({height: 440});
    expect(read(99_000)).toEqual({height: 1200});
    expect(read(5)).toEqual({height: 240});
    expect(read(Infinity)).toBeNull();
    expect(read("440")).toBeNull();
    expect(read(-1)).toBeNull();
  });

  it("only accepts the matching success message for the page and uses fixed destinations", () => {
    const login = {type: "guangbo:auth-form-signed-in"};
    const registration = {type: "guangbo:auth-form-registered"};
    function read(data: unknown, mode: "login" | "register") {
      return readAuthFrameMessage({origin: apiOrigin, source: window, data}, window, mode);
    }

    expect(read(login, "login")).toEqual({redirectTo: "/"});
    expect(read(registration, "register")).toEqual({redirectTo: "/login?registered=1"});
    expect(read(login, "register")).toBeNull();
    expect(read(registration, "login")).toBeNull();
    expect(read({...login, redirectTo: "https://example.com/"}, "login")).toBeNull();
  });
});
