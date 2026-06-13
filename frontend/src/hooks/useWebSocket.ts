"use client";

import { useEffect, useRef, useState, useCallback } from "react";

type MessageHandler = (data: Record<string, unknown>) => void;
type ConnectionState = "connecting" | "connected" | "reconnecting" | "disconnected";

export function useWebSocket(url: string) {
  const wsRef = useRef<WebSocket | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>("connecting");
  const handlersRef = useRef<Map<string, MessageHandler>>(new Map());
  const reconnectTimeoutRef = useRef<NodeJS.Timeout>();
  const heartbeatRef = useRef<NodeJS.Timeout>();
  const retriesRef = useRef(0);
  const maxRetries = 50;

  const connect = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    const token = process.env.NEXT_PUBLIC_WS_AUTH_TOKEN || "surfagent_dev_token_2026";
    const authenticatedUrl = `${url}${url.includes("?") ? "&" : "?"}token=${token}`;
    const ws = new WebSocket(authenticatedUrl);

    ws.onopen = () => {
      setConnectionState("connected");
      retriesRef.current = 0;
      // Start heartbeat — ping every 30s to detect stale connections
      clearInterval(heartbeatRef.current);
      heartbeatRef.current = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "ping" }));
        }
      }, 30000);
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as Record<string, unknown>;
        if (data.type === "pong") return; // Heartbeat response, ignore
        const handler = handlersRef.current.get(data.type as string);
        if (handler) handler(data);
      } catch { /* ignore parse errors */ }
    };

    ws.onclose = () => {
      clearInterval(heartbeatRef.current);
      retriesRef.current++;
      if (retriesRef.current >= maxRetries) {
        setConnectionState("disconnected");
        return;
      }
      setConnectionState("reconnecting");
      const delay = Math.min(1000 * Math.pow(2, retriesRef.current - 1), 10000);
      reconnectTimeoutRef.current = setTimeout(connect, delay);
    };

    ws.onerror = () => ws.close();
    wsRef.current = ws;
  }, [url]);

  useEffect(() => {
    connect();
    return () => {
      clearTimeout(reconnectTimeoutRef.current);
      clearInterval(heartbeatRef.current);
      wsRef.current?.close();
    };
  }, [connect]);

  const send = useCallback((type: string, payload?: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type, ...payload }));
    }
  }, []);

  const on = useCallback((type: string, handler: MessageHandler) => {
    handlersRef.current.set(type, handler);
  }, []);

  // Manual recovery for the dead-end state after auto-retries are exhausted.
  const reconnect = useCallback(() => {
    clearTimeout(reconnectTimeoutRef.current);
    retriesRef.current = 0;
    setConnectionState("connecting");
    connect();
  }, [connect]);

  return { isConnected: connectionState === "connected", connectionState, send, on, reconnect };
}
