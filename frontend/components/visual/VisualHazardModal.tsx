"use client";

import React from "react";
import Link from "next/link";
import { OctagonAlert } from "lucide-react";

export function VisualHazardModal({ reasons }: { reasons: string[] }) {
  return (
    <div className="rounded-3xl border-2 border-rose-500 bg-rose-950/30 p-6 sm:p-10 text-center space-y-6 shadow-2xl backdrop-blur-md">
      {/* Flashing Stop Sign */}
      <div className="flex justify-center">
        <div className="flex h-24 w-24 items-center justify-center rounded-3xl bg-rose-600 text-white shadow-[0_0_50px_rgba(225,29,72,0.6)] animate-pulse">
          <OctagonAlert className="h-12 w-12" aria-hidden="true" />
        </div>
      </div>

      <div className="space-y-2">
        <span className="inline-block rounded-full bg-rose-500/20 border border-rose-500/40 px-4 py-1 text-xs font-black uppercase tracking-widest text-rose-300">
          HARD SAFETY STOP • SERVICE CONTRAINDICATED
        </span>
        <h2 className="text-2xl sm:text-4xl font-black text-white">
          DO NOT APPLY CHEMICAL COLOUR
        </h2>
        {reasons.map((reason, index) => (
          <p key={index} className="text-sm sm:text-base text-rose-200 max-w-xl mx-auto font-medium">
            {reason}
          </p>
        ))}
      </div>

      {/* Safe Actions */}
      <div className="pt-2 flex flex-col sm:flex-row justify-center gap-3">
        <Link
          href="/starting-hair"
          className="py-3.5 px-6 rounded-2xl bg-neutral-800 hover:bg-neutral-700 text-white font-black text-sm transition-all"
        >
          ← Review Hair Assessment
        </Link>
        <Link
          href="/"
          className="py-3.5 px-6 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-black text-sm shadow-xl transition-all"
        >
          Cancel & Return to Dashboard
        </Link>
      </div>
    </div>
  );
}
