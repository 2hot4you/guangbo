import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {describe, expect, it, vi} from "vitest";

const source = () => readFileSync("deploy/new-api/console-appearance.js", "utf8");
const expectedStorage = {
  "newapi:theme:v1:mode": "system",
  "newapi:theme:v1:preset": "underground",
  "newapi:theme:v1:font": "sans",
  "newapi:theme:v1:radius": "xl",
  "newapi:theme:v1:scale": "sm",
  "newapi:theme:v1:content-layout": "full",
};
const expectedCookies = {
  layout_variant: "sidebar",
  layout_collapsible: "icon",
  sidebar_state: "false",
  dir: "ltr",
};

function evaluate(origin: string, storageUnavailable = false) {
  const storage = new Map([
    ["newapi:theme:v1:mode", "dark"],
    ["newapi:theme:v1:content-layout", "centered"],
    ["newapi:auth-session:event", "existing-event"],
  ]);
  const cookies: string[] = [];
  const browser = {
    location: {origin},
    get localStorage() {
      if (storageUnavailable) throw new Error("Storage blocked");
      return {setItem: vi.fn((key: string, value: string) => storage.set(key, value))};
    },
  };
  const document = {set cookie(value: string) {cookies.push(value);}};
  runInNewContext(source(), {window: browser, document});
  return {storage: Object.fromEntries(storage), cookies};
}

describe("New API console appearance", () => {
  it("updates only the specified preferences before the app starts", () => {
    const {storage, cookies} = evaluate("https://api.lightwavetech.cn");
    expect(storage).toEqual({...expectedStorage, "newapi:auth-session:event": "existing-event"});
    expect(Object.fromEntries(cookies.map((cookie) => cookie.split(";")[0].split("=")))).toEqual(expectedCookies);
    for (const cookie of cookies) {
      expect(cookie).toMatch(/; Path=\/;/);
      expect(cookie).toMatch(/; Secure/);
      expect(cookie).not.toMatch(/\bDomain=/i);
    }
  });

  it("ignores other origins and tolerates blocked browser storage", () => {
    const outside = evaluate("https://lightwavetech.cn");
    expect(outside.storage["newapi:theme:v1:mode"]).toBe("dark");
    expect(outside.cookies).toEqual([]);
    expect(evaluate("https://api.lightwavetech.cn", true).cookies).toHaveLength(4);
  });
});
