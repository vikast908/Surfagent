"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ServerMessage } from "@/lib/protocol";

export type ConnectionState = "connecting" | "connected" | "reconnecting" | "disconnected" | "unpaired";

const PAIRING_REQUIRED = 4001;
const MAX_RETRIES = 12;
const PING_MS = 15000;
const PONG_DEADLINE_MS = 10000;
// Stopping waits for the current browser action, which can take up to a minute.
const REQUEST_TIMEOUT_MS = 75000;
const PAIR_TIMEOUT_MS = 10000;

type Waiter = { resolve: (runId?: string) => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> };

const serverHost = () => `${window.location.hostname}:${process.env.NEXT_PUBLIC_WS_PORT || "8080"}`;

async function pairWith(code: string) {
  const server = `${window.location.protocol}//${serverHost()}`;
  const signal = AbortSignal.timeout(PAIR_TIMEOUT_MS);
  const res = await fetch(`${server}/session`, {
    method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }), signal,
  }).catch(() => null);
  if (!res) {
    // The browser hides a refused origin behind a network error, so check whether the server is up.
    const running = !signal.aborted && await fetch(`${server}/health`, { mode: "no-cors", signal }).then(() => true, () => false);
    throw new Error(running
      ? `The agent server doesn't accept connections from ${window.location.origin}. Open the link in the terminal, or add this address to ALLOWED_ORIGINS and restart SurfAgent.`
      : "The agent server isn't responding. Check that it is running, then open the newest link in the terminal.");
  }
  if (res.status >= 500) throw new Error("The agent server had a problem connecting this browser. Try the same link again, or restart SurfAgent.");
  if (!res.ok) throw new Error("That code isn't valid any more. Use the newest link in the terminal.");
}

// The code in the opened link works once, so it is read once and removed from the address bar.
function takeLinkCode() {
  const code = new URLSearchParams(window.location.hash.slice(1)).get("pair");
  if (code) window.history.replaceState(null, "", window.location.pathname + window.location.search);
  return code;
}

// Kept outside the hook because React runs effects twice in development.
let linkPairing: Promise<string> | null = null;
function pairFromLink() {
  const code = takeLinkCode();
  if (code) linkPairing = pairWith(code).then(() => "", (err: Error) => err.message);
  return linkPairing ?? Promise.resolve("");
}

export function useWebSocket(onMessage: (message: ServerMessage) => void) {
  const [connectionState, setConnectionState] = useState<ConnectionState>("connecting");
  const [pairError, setPairError] = useState("");
  const socketRef = useRef<WebSocket | null>(null);
  // An open socket may still be refused. The snapshot is what proves this browser is paired.
  const confirmedRef = useRef(false);
  const waitersRef = useRef(new Map<string, Waiter>());
  const retryTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const retriesRef = useRef(0);
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  const connect = useCallback(() => {
    clearTimeout(retryTimerRef.current);
    const previous = socketRef.current;
    confirmedRef.current = false;
    const ws = new WebSocket(`${window.location.protocol === "https:" ? "wss" : "ws"}://${serverHost()}`);
    socketRef.current = ws;
    previous?.close();
    let pingTimer: ReturnType<typeof setTimeout>;
    let pongTimer: ReturnType<typeof setTimeout>;

    const ended = (code?: number) => {
      clearTimeout(pingTimer);
      clearTimeout(pongTimer);
      if (socketRef.current !== ws) return;
      socketRef.current = null;
      confirmedRef.current = false;
      waitersRef.current.forEach((waiter) => {
        clearTimeout(waiter.timer);
        waiter.reject(new Error("The connection dropped before this was confirmed."));
      });
      waitersRef.current.clear();
      if (code === PAIRING_REQUIRED) return setConnectionState("unpaired");
      if (++retriesRef.current > MAX_RETRIES) return setConnectionState("disconnected");
      setConnectionState("reconnecting");
      retryTimerRef.current = setTimeout(connect, Math.min(1000 * 2 ** (retriesRef.current - 1), 10000));
    };
    const schedulePing = () => {
      pingTimer = setTimeout(() => {
        ws.send(JSON.stringify({ type: "ping" }));
        // A half-open socket never fires "close" by itself.
        pongTimer = setTimeout(() => { ended(); ws.close(); }, PONG_DEADLINE_MS);
      }, PING_MS);
    };

    ws.onopen = schedulePing;
    ws.onmessage = (event) => {
      if (socketRef.current !== ws) return;
      const message = JSON.parse(event.data) as ServerMessage;
      if (message.type === "pong") {
        clearTimeout(pongTimer);
        return schedulePing();
      }
      if (message.type === "snapshot") {
        retriesRef.current = 0;
        confirmedRef.current = true;
        setPairError("");
        setConnectionState("connected");
      }
      if (message.type === "ack" || message.type === "rejected") {
        const waiter = message.requestId ? waitersRef.current.get(message.requestId) : undefined;
        if (!waiter) return;
        waitersRef.current.delete(message.requestId!);
        clearTimeout(waiter.timer);
        if (message.type === "ack") waiter.resolve(message.runId);
        else waiter.reject(new Error(message.message));
        return;
      }
      onMessageRef.current(message);
    };
    ws.onclose = (event) => ended(event.code);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const waiters = waitersRef.current;
    pairFromLink().then((error) => {
      if (cancelled) return;
      setPairError(error);
      connect();
    });
    return () => {
      cancelled = true;
      clearTimeout(retryTimerRef.current);
      waiters.forEach((waiter) => clearTimeout(waiter.timer));
      waiters.clear();
      const ws = socketRef.current;
      socketRef.current = null;
      ws?.close();
    };
  }, [connect]);

  // Resolves when the server accepts the command and rejects with a readable reason otherwise.
  const request = useCallback((type: string, payload: Record<string, unknown> = {}) => new Promise<string | undefined>((resolve, reject) => {
    const ws = socketRef.current;
    if (ws?.readyState !== WebSocket.OPEN) return reject(new Error("You're not connected to the agent server, so nothing was sent."));
    const requestId = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
    const timer = setTimeout(() => {
      waitersRef.current.delete(requestId);
      reject(new Error("The agent server didn't confirm this in time."));
    }, REQUEST_TIMEOUT_MS);
    waitersRef.current.set(requestId, { resolve, reject, timer });
    ws.send(JSON.stringify({ type, requestId, ...payload }));
  }), []);

  const reconnect = useCallback(() => {
    retriesRef.current = 0;
    setConnectionState("connecting");
    connect();
  }, [connect]);

  const pair = useCallback(async (code: string) => {
    setPairError("");
    try {
      await pairWith(code);
      reconnect();
    } catch (err) {
      // An earlier session can connect while the pasted link is still being checked.
      setPairError(confirmedRef.current ? "That link didn't work, but this browser is still connected." : (err as Error).message);
    }
  }, [reconnect]);

  // A link pasted into a tab that is already open only changes the hash.
  useEffect(() => {
    const onHashChange = () => {
      const code = takeLinkCode();
      // A closing socket stays confirmed until its close event arrives.
      const connected = confirmedRef.current && socketRef.current?.readyState === WebSocket.OPEN;
      if (code && !connected) void pair(code);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [pair]);

  const dismissPairError = useCallback(() => setPairError(""), []);

  return { connectionState, request, reconnect, pair, pairError, dismissPairError };
}
