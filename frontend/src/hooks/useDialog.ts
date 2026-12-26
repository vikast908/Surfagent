"use client";

import { useEffect, useRef } from "react";

const FOCUSABLE =
  'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

export const isDialogOpen = () => document.querySelector('[aria-modal="true"]') !== null;

/**
 * Focus ownership for a modal: focuses the [data-autofocus] control once on open,
 * keeps Tab inside, closes on Escape, and returns focus to the opener.
 */
export function useDialog<T extends HTMLElement>(onCancel: () => void) {
  const ref = useRef<T>(null);
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const opener = document.activeElement as HTMLElement | null;
    const focusables = () => Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
    (node.querySelector<HTMLElement>("[data-autofocus]") || focusables()[0])?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        cancelRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables();
      const edge = e.shiftKey ? items[0] : items[items.length - 1];
      if (!node.contains(document.activeElement) || document.activeElement === edge) {
        e.preventDefault();
        (e.shiftKey ? items[items.length - 1] : items[0])?.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  return ref;
}
