"use client";

import {useEffect, useRef, useState} from "react";
import styles from "./account-page.module.css";

const API_ORIGIN = "https://api.lightwavetech.cn";
const MIN_FRAME_HEIGHT = 240;
const MAX_FRAME_HEIGHT = 1200;
const LOAD_TIMEOUT = 10_000;

export type AccountMode = "login" | "register";

export function readAuthFrameMessage(
  {data, origin, source}: Pick<MessageEvent<unknown>, "data" | "origin" | "source">,
  frameWindow: Window | null,
  mode: AccountMode,
): {height: number} | {redirectTo: "/" | "/login?registered=1"} | null {
  if (!frameWindow || source !== frameWindow || origin !== API_ORIGIN ||
      typeof data !== "object" || data === null || Array.isArray(data)) return null;

  const {type, height} = data as Record<string, unknown>;
  const fieldCount = Object.keys(data).length;
  if (type === "guangbo:auth-form-size" && fieldCount === 2 &&
      typeof height === "number" && Number.isFinite(height) && height > 0) {
    return {height: Math.max(MIN_FRAME_HEIGHT, Math.min(MAX_FRAME_HEIGHT, Math.ceil(height)))};
  }
  if (fieldCount !== 1) return null;
  if (mode === "login" && type === "guangbo:auth-form-signed-in") return {redirectTo: "/"};
  if (mode === "register" && type === "guangbo:auth-form-registered") return {redirectTo: "/login?registered=1"};
  return null;
}

export function AccountFrame({mode, registered}: {mode: AccountMode; registered: boolean}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const label = mode === "login" ? "登录表单" : "注册表单";
  const query = mode === "login" && registered ? "?registered=1" : "";
  const src = `${API_ORIGIN}/guangbo-auth/${mode}/${query}`;

  useEffect(() => {
    const iframe = frame.current;
    if (!iframe) return;

    const timeout = window.setTimeout(() => setTimedOut(true), LOAD_TIMEOUT);

    const onMessage = (event: MessageEvent<unknown>) => {
      const message = readAuthFrameMessage(event, iframe.contentWindow, mode);
      if (!message) return;
      if ("redirectTo" in message) {
        window.location.replace(message.redirectTo);
        return;
      }

      window.clearTimeout(timeout);
      setHeight(message.height);
    };

    // Listen before starting the navigation, including on a cached load after hydration.
    window.addEventListener("message", onMessage);
    if (iframe.getAttribute("src") !== src) iframe.src = src;

    return () => {
      window.removeEventListener("message", onMessage);
      window.clearTimeout(timeout);
    };
  }, [mode, src]);

  return (
    <div className={styles.frameContainer}>
      {height === null && (
        <div className={styles.frameFallback}>
          <p role="status">{timedOut ? "暂时无法加载表单。" : "正在加载表单…"}</p>
          <a href={src} referrerPolicy="origin">直接打开{label}</a>
        </div>
      )}
      <iframe
        className={styles.frame}
        data-ready={height !== null}
        ref={frame}
        referrerPolicy="origin"
        sandbox="allow-scripts allow-same-origin allow-forms"
        style={{height: height ?? MIN_FRAME_HEIGHT}}
        title={label}
      />
    </div>
  );
}
