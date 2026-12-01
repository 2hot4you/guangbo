"use client";

import {ChevronDown, CircleUserRound} from "lucide-react";
import {useEffect, useId, useRef, useState, useSyncExternalStore} from "react";

const SITE_ORIGIN = "https://lightwavetech.cn";
const API_ORIGIN = "https://api.lightwavetech.cn";
const BRIDGE_URL = `${API_ORIGIN}/guangbo-account-bridge/`;
const REQUEST_TIMEOUT = 8_000;

type Request = {action: "snapshot"} | {action: "logout"; accountId: number};
type Account = {id: number; username: string; group: string; balance: string};
type Session =
  | {status: "anonymous" | "logging-out"}
  | {status: "authenticated"; account: Account}
  | {status: "unavailable"; request: Request};

const accountButton = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-2 text-sm font-medium whitespace-nowrap";
const panel = "absolute top-full right-0 z-10 mt-2 w-64 max-w-[calc(100dvw-5rem)] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 shadow-lg";
const panelAction = "flex min-h-11 w-full items-center rounded-md px-3 text-left text-sm enabled:hover:bg-[var(--surface-secondary)] disabled:opacity-50";

function subscribeToOrigin() {
  // The document's origin is fixed for the lifetime of the component.
  return () => {};
}

function isCanonicalOrigin() {
  return window.location.origin === SITE_ORIGIN;
}

function serverOrigin() {
  return false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readAccount(value: unknown): Account | null {
  if (!isRecord(value)) return null;
  const {id, username, group, balance} = value;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0 ||
      typeof username !== "string" || !username.trim() ||
      typeof group !== "string" || !group.trim() ||
      typeof balance !== "string" || !balance.trim()) return null;

  return {id, username, group, balance};
}

export function SiteAccountMenu() {
  const canConnect = useSyncExternalStore(subscribeToOrigin, isCanonicalOrigin, serverOrigin);
  const [session, setSession] = useState<Session>({status: "anonymous"});
  const [isChecking, setIsChecking] = useState(false);
  const [openAccountId, setOpenAccountId] = useState<number | null>(null);
  const bridge = useRef<HTMLIFrameElement>(null);
  const request = useRef<(data: Request) => void>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const account = session.status === "authenticated" ? session.account : null;
  const isOpen = account !== null && account.id === openAccountId;

  useEffect(() => {
    const iframe = bridge.current;
    if (!iframe) return;
    let pending: {id: string; request: Request; timeout: number} | null = null;

    function clearPending() {
      if (pending) window.clearTimeout(pending.timeout);
      pending = null;
    }

    function showUnavailable(data: Request) {
      clearPending();
      setIsChecking(false);
      setOpenAccountId(null);
      setSession({status: "unavailable", request: data});
    }

    function send(data: Request) {
      if (pending && (pending.request.action === "logout" || data.action === "logout")) return;
      clearPending();
      if (data.action === "logout") {
        setOpenAccountId(null);
        setSession({status: "logging-out"});
      } else {
        setIsChecking(true);
      }

      const target = iframe?.contentWindow;
      if (!target) return showUnavailable(data);
      try {
        const id = window.crypto.randomUUID();
        pending = {id, request: data, timeout: window.setTimeout(() => showUnavailable(data), REQUEST_TIMEOUT)};
        target.postMessage({type: "guangbo:new-api-request", id, ...data}, API_ORIGIN);
      } catch {
        showUnavailable(data);
      }
    }

    function refresh() {
      send({action: "snapshot"});
    }

    function refreshWhenVisible() {
      if (document.visibilityState === "visible") refresh();
    }

    function onMessage(event: MessageEvent<unknown>) {
      if (event.origin !== API_ORIGIN || event.source !== iframe?.contentWindow || !isRecord(event.data)) return;
      const {type, id, status, account: profile} = event.data;
      if (type === "guangbo:new-api-changed" && Object.keys(event.data).length === 1) {
        if (pending?.request.action === "logout") return;
        setOpenAccountId(null);
        setSession({status: "anonymous"});
        refresh();
        return;
      }
      if (type !== "guangbo:new-api-result" || !pending || id !== pending.id) return;

      const {request: data} = pending;
      clearPending();
      setIsChecking(false);
      if (status === "anonymous" && profile === undefined) {
        setOpenAccountId(null);
        setSession({status: "anonymous"});
        return;
      }
      if (data.action === "snapshot" && status === "authenticated") {
        const nextAccount = readAccount(profile);
        if (nextAccount) {
          setOpenAccountId((current) => current === nextAccount.id ? current : null);
          setSession({status: "authenticated", account: nextAccount});
          return;
        }
      }
      showUnavailable(data);
    }

    request.current = send;
    window.addEventListener("message", onMessage);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    iframe.addEventListener("load", refresh);
    // Starting now also covers an iframe whose load event was blocked or already fired.
    refresh();

    return () => {
      request.current = null;
      clearPending();
      iframe.removeEventListener("load", refresh);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("message", onMessage);
    };
  }, [canConnect]);

  useEffect(() => {
    if (!isOpen) return;

    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpenAccountId(null);
    }

    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [isOpen]);

  function closeAndRestoreFocus() {
    setOpenAccountId(null);
    trigger.current?.focus();
  }

  return (
    <div
      className="relative flex shrink-0 items-center gap-1 xl:border-l xl:border-[var(--border)] xl:pl-3"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpenAccountId(null);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && isOpen) {
          event.preventDefault();
          event.stopPropagation();
          closeAndRestoreFocus();
        }
      }}
      ref={root}
    >
      {canConnect && <iframe hidden ref={bridge} sandbox="allow-scripts allow-same-origin" src={BRIDGE_URL} title="New API 账号会话" />}
      {account ? (
        <>
          <button
            aria-controls={panelId}
            aria-expanded={isOpen}
            className={`${accountButton} max-w-32 gap-1.5 bg-[var(--surface-secondary)] hover:bg-[var(--border)] sm:max-w-44`}
            onClick={() => setOpenAccountId(isOpen ? null : account.id)}
            ref={trigger}
            type="button"
          >
            <CircleUserRound aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate">{account.username}</span>
            <ChevronDown aria-hidden="true" className={`size-3.5 shrink-0 ${isOpen ? "rotate-180" : ""}`} />
          </button>
          <div className={panel} hidden={!isOpen} id={panelId}>
            <div className="border-b border-[var(--border)] px-3 py-2">
              <p className="truncate text-sm font-semibold" title={account.username}>{account.username}</p>
              <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
                <dt className="text-[var(--muted)]">余额</dt>
                <dd className="break-all text-right font-semibold tabular-nums">{account.balance}</dd>
                <dt className="text-[var(--muted)]">用户分组</dt>
                <dd className="break-all text-right">{account.group}</dd>
                <dt className="text-[var(--muted)]">用户 ID</dt>
                <dd className="text-right tabular-nums">{account.id}</dd>
              </dl>
            </div>
            <div className="mt-1">
              <a className={`${panelAction} hover:bg-[var(--surface-secondary)]`} href={`${API_ORIGIN}/profile`} onClick={closeAndRestoreFocus} rel="noopener" target="_blank">个人资料</a>
              <a className={`${panelAction} hover:bg-[var(--surface-secondary)]`} href={`${API_ORIGIN}/security`} onClick={closeAndRestoreFocus} rel="noopener" target="_blank">安全设置</a>
              <button
                className={panelAction}
                disabled={isChecking}
                onClick={() => request.current?.({action: "logout", accountId: account.id})}
                type="button"
              >
                退出登录
              </button>
            </div>
          </div>
        </>
      ) : session.status === "logging-out" ? (
        <span className="inline-flex min-h-11 items-center px-2 text-sm text-[var(--muted)]" role="status">正在退出…</span>
      ) : (
        <>
          <a className={`${accountButton} text-[var(--muted)] hover:bg-[var(--surface-secondary)] xl:min-w-15`} href={`${API_ORIGIN}/sign-in`} rel="noopener" target="_blank">登录</a>
          <a className={`${accountButton} bg-[var(--foreground)] text-white hover:bg-neutral-700 xl:min-w-16`} href={`${API_ORIGIN}/sign-up`} rel="noopener" target="_blank">注册</a>
          {session.status === "unavailable" && (
            <div className={`${panel} px-3`}>
              <p className="text-sm text-[var(--muted)]" role="status">
                {session.request.action === "logout" ? "退出失败，请重试。" : "暂时无法获取账号状态。"}
              </p>
              <button
                className={`${panelAction} mt-1 font-semibold`}
                disabled={isChecking}
                onClick={() => request.current?.(session.request)}
                type="button"
              >
                {session.request.action === "logout" ? "重试退出" : "重试账号状态"}
              </button>
              {session.request.action === "logout" && (
                <button
                  className={panelAction}
                  disabled={isChecking}
                  onClick={() => request.current?.({action: "snapshot"})}
                  type="button"
                >
                  检查账号状态
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
