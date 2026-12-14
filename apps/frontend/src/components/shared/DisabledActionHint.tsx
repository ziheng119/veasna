"use client";

import { ReactNode, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TOOLTIP_CLASS } from "./AppTooltips";

// How long a tapped greyed-out button shows its reason on a touch screen.
const TOUCH_HINT_MS = 3500;

/** A wrapper receives hover/focus events that disabled buttons cannot receive. */
export default function DisabledActionHint({ disabled, message, children }: {
  disabled: boolean;
  message: string;
  children: ReactNode;
}) {
  const id = useId();
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = (x: number, y: number) => setPosition({
    x: Math.max(8, Math.min(x + 14, window.innerWidth - 248)),
    y: Math.max(8, Math.min(y + 14, window.innerHeight - 80)),
  });
  const hide = () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = null;
    setPosition(null);
  };
  useEffect(() => () => { if (hideTimer.current) clearTimeout(hideTimer.current); }, []);

  return (
    <span
      className="inline-flex"
      tabIndex={disabled ? 0 : undefined}
      aria-label={disabled ? message : undefined}
      aria-describedby={disabled && position ? id : undefined}
      onPointerMove={event => {
        if (disabled && event.pointerType !== "touch") show(event.clientX, event.clientY);
      }}
      // Touch has no hover: tapping the greyed-out button shows why, for a few seconds.
      onPointerUp={event => {
        if (!disabled || event.pointerType !== "touch") return;
        show(event.clientX, event.clientY);
        if (hideTimer.current) clearTimeout(hideTimer.current);
        hideTimer.current = setTimeout(hide, TOUCH_HINT_MS);
      }}
      // A lifted finger also "leaves", so only a mouse or pen leaving hides the reason at once.
      onPointerLeave={event => { if (event.pointerType !== "touch") hide(); }}
      onFocus={event => {
        if (!disabled) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        show(bounds.left, bounds.bottom);
      }}
      onBlur={hide}
      onKeyDown={event => { if (event.key === "Escape") hide(); }}
    >
      {children}
      {disabled && position && createPortal(
        <span
          id={id}
          role="tooltip"
          className={TOOLTIP_CLASS}
          style={{ left: position.x, top: position.y }}
        >
          {message}
        </span>,
        document.body,
      )}
    </span>
  );
}
