"use client";

import { useEffect, useState } from "react";

/**
 * Tracks browser network reachability (navigator.onLine + online/offline events).
 * This is distinct from the WebSocket connectionState: the socket can be
 * "reconnecting" because the server is down, OR because the *device* is offline.
 * Distinguishing them lets us show the right recovery copy (per docs/UX_SPEC.md).
 */
export function useOnlineStatus() {
  const [online, setOnline] = useState(true);

  useEffect(() => {
    if (typeof navigator !== "undefined" && "onLine" in navigator) {
      setOnline(navigator.onLine);
    }
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  return online;
}
