"use client";

import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";

type HeadingTag = "h1" | "h2" | "h3" | "h4" | "h5" | "label";

export interface HeadingTooltipProps {
  as?: HeadingTag;
  description: React.ReactNode;
  className?: string;
  /** Delay in milliseconds before showing the tooltip on pointer hover. */
  delayMs?: number;
  /** Set true when rendered inside an interactive element (e.g. Link or button) to avoid nested tab stops. */
  inInteractiveParent?: boolean;
  /** Optional htmlFor when `as="label"`. */
  htmlFor?: string;
  children: React.ReactNode;
}

const DEFAULT_HOVER_DELAY_MS = 500;
const FOCUS_DELAY_MS = 150;
const CLOSE_GRACE_MS = 150;
const VIEWPORT_PADDING_PX = 12;
const TOOLTIP_OFFSET_PX = 8;

export function HeadingTooltip({
  as: Tag = "h2",
  description,
  className = "",
  delayMs = DEFAULT_HOVER_DELAY_MS,
  inInteractiveParent = false,
  htmlFor,
  children,
}: HeadingTooltipProps) {
  const descId = useId();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleOpen = useCallback(
    (waitMs: number) => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      if (open || openTimerRef.current !== null) return;
      openTimerRef.current = window.setTimeout(() => {
        openTimerRef.current = null;
        setOpen(true);
      }, waitMs);
    },
    [open]
  );

  const scheduleClose = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) return;
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setOpen(false);
    }, CLOSE_GRACE_MS);
  }, []);

  const dismissImmediately = useCallback(() => {
    clearTimers();
    setOpen(false);
  }, [clearTimers]);

  const positionTooltip = useCallback(() => {
    const triggerEl = triggerRef.current;
    const tipEl = tooltipRef.current;
    if (!triggerEl || !tipEl) return;

    const triggerRect = triggerEl.getBoundingClientRect();
    const tipRect = tipEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let top = triggerRect.bottom + TOOLTIP_OFFSET_PX;
    if (top + tipRect.height > vh - VIEWPORT_PADDING_PX) {
      const aboveTop = triggerRect.top - tipRect.height - TOOLTIP_OFFSET_PX;
      if (aboveTop >= VIEWPORT_PADDING_PX) {
        top = aboveTop;
      } else {
        top = Math.max(VIEWPORT_PADDING_PX, vh - tipRect.height - VIEWPORT_PADDING_PX);
      }
    }

    let left = triggerRect.left;
    if (left + tipRect.width > vw - VIEWPORT_PADDING_PX) {
      left = vw - tipRect.width - VIEWPORT_PADDING_PX;
    }
    if (left < VIEWPORT_PADDING_PX) {
      left = VIEWPORT_PADDING_PX;
    }

    tipEl.style.top = `${Math.round(top)}px`;
    tipEl.style.left = `${Math.round(left)}px`;
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    positionTooltip();
  }, [open, description, positionTooltip]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        dismissImmediately();
      }
    };
    const handleReposition = () => positionTooltip();

    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleReposition, true);
    window.addEventListener("resize", handleReposition);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleReposition, true);
      window.removeEventListener("resize", handleReposition);
    };
  }, [open, dismissImmediately, positionTooltip]);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  const setRef = useCallback((node: HTMLElement | null) => {
    triggerRef.current = node;
  }, []);

  const hasDescription =
    description !== null &&
    description !== undefined &&
    description !== false &&
    String(description).trim() !== "";

  if (!hasDescription) {
    return (
      <Tag className={className} {...(Tag === "label" && htmlFor ? { htmlFor } : {})}>
        {children}
      </Tag>
    );
  }

  return (
    <>
      <Tag
        ref={setRef as React.Ref<never>}
        {...(Tag === "label" && htmlFor ? { htmlFor } : {})}
        tabIndex={inInteractiveParent ? undefined : 0}
        aria-describedby={descId}
        onMouseEnter={() => scheduleOpen(delayMs)}
        onMouseLeave={scheduleClose}
        onFocus={() => {
          if (!inInteractiveParent) scheduleOpen(FOCUS_DELAY_MS);
        }}
        onBlur={() => {
          if (!inInteractiveParent) scheduleClose();
        }}
        className={`group/nh-tip cursor-help focus-visible:outline-2 focus-visible:outline-amber-400 focus-visible:outline-offset-2 focus-visible:rounded-sm ${className}`}
      >
        {children}
        <Info
          aria-hidden="true"
          className="ml-1.5 inline-block align-middle h-[0.75em] w-[0.75em] min-h-3 min-w-3 text-neutral-500/80 transition-colors group-hover/nh-tip:text-amber-400 group-focus-visible/nh-tip:text-amber-400 shrink-0"
        />
      </Tag>

      {!open && (
        <span id={descId} className="sr-only">
          {description}
        </span>
      )}

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={tooltipRef}
            id={descId}
            role="tooltip"
            onMouseEnter={() => {
              if (closeTimerRef.current !== null) {
                window.clearTimeout(closeTimerRef.current);
                closeTimerRef.current = null;
              }
            }}
            onMouseLeave={scheduleClose}
            style={{ top: 0, left: 0 }}
            className="nh-heading-tooltip fixed z-[9999] max-w-[min(22rem,calc(100vw-1.5rem))] rounded-xl border border-amber-500/45 bg-neutral-950 px-3.5 py-2.5 text-xs font-normal normal-case tracking-normal leading-relaxed text-neutral-100 shadow-2xl shadow-black/80"
          >
            {description}
          </div>,
          document.body
        )}
    </>
  );
}
