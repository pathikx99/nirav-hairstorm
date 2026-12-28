"use client";

import React, { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";

interface ActionConfig {
  label: string;
  onClick?: () => void;
  href?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

interface StickyBottomBarProps {
  summary: ReactNode;
  backAction?: ActionConfig;
  nextAction: ActionConfig;
  secondaryActions?: ReactNode;
  className?: string;
}

export function StickyBottomBar({
  summary,
  backAction,
  nextAction,
  secondaryActions,
  className = "",
}: StickyBottomBarProps) {
  return (
    <aside
      aria-label="Action Dock"
      className={`relative w-full rounded-2xl border border-neutral-800 bg-neutral-950/95 px-4 sm:px-5 py-2.5 shadow-lg ${className}`}
    >
      <div className="mx-auto flex max-w-7xl flex-col sm:flex-row items-center justify-between gap-3">
        {/* Left: Live Summary Chips with safe insets */}
        <div className="flex items-center gap-2.5 overflow-x-auto w-full sm:w-auto scrollbar-none py-0.5 pl-2 sm:pl-3">
          {summary}
        </div>

        {/* Right: Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 w-full sm:w-auto min-w-0">
          {secondaryActions}

          {backAction && (
            backAction.href ? (
              <Link
                href={backAction.href}
                className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-800 bg-neutral-900/90 hover:bg-neutral-800 px-3.5 py-2.5 text-xs font-bold text-neutral-300 transition-all hover:text-white"
              >
                {backAction.icon ?? <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>{backAction.label}</span>
              </Link>
            ) : (
              <button
                type="button"
                onClick={backAction.onClick}
                className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-800 bg-neutral-900/90 hover:bg-neutral-800 px-3.5 py-2.5 text-xs font-bold text-neutral-300 transition-all hover:text-white"
              >
                {backAction.icon ?? <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>{backAction.label}</span>
              </button>
            )
          )}

          {nextAction.href ? (
            <Link
              href={nextAction.href}
              className={`inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 px-5 py-2.5 text-xs font-black text-neutral-950 shadow-lg shadow-amber-500/20 transition-all hover:scale-[1.02] active:scale-95 ${
                nextAction.disabled ? "pointer-events-none opacity-50" : ""
              }`}
            >
              <span>{nextAction.label}</span>
              {nextAction.icon ?? <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
            </Link>
          ) : (
            <button
              type="button"
              onClick={nextAction.onClick}
              disabled={nextAction.disabled}
              className={`inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 px-5 py-2.5 text-xs font-black text-neutral-950 shadow-lg shadow-amber-500/20 transition-all hover:scale-[1.02] active:scale-95 disabled:opacity-50 disabled:pointer-events-none`}
            >
              <span>{nextAction.label}</span>
              {nextAction.icon ?? <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
