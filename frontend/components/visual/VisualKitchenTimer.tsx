"use client";

import React, { useEffect, useState } from "react";
import { Clock, Pause, Play, RotateCcw } from "lucide-react";
import { HeadingTooltip } from "../HeadingTooltip";

export interface BowlTimer {
  remaining: number;
  deadline: number | null;
}

interface VisualKitchenTimerProps {
  initialMinutes: number;
  timer?: BowlTimer;
  onTimerChange?: (timer: BowlTimer) => void;
}

export function VisualKitchenTimer({ initialMinutes, timer, onTimerChange }: VisualKitchenTimerProps) {
  const initial = { remaining: initialMinutes * 60, deadline: null };
  const [localTimer, setLocalTimer] = useState<BowlTimer>(initial);
  const current = timer ?? (onTimerChange ? initial : localTimer);
  const update = onTimerChange ?? setLocalTimer;
  const [now, setNow] = useState(() => Date.now());

  // A deadline survives tab changes and browser throttling without losing elapsed time.
  const secondsLeft = current.deadline === null
    ? current.remaining
    : Math.max(0, Math.ceil((current.deadline - now) / 1000));
  const isRunning = current.deadline !== null && secondsLeft > 0;

  useEffect(() => {
    if (!isRunning) return;
    const tick = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(tick);
  }, [isRunning]);

  const toggleRun = () => {
    const time = Date.now();
    setNow(time);
    if (isRunning && current.deadline !== null) {
      update({ remaining: Math.max(0, Math.ceil((current.deadline - time) / 1000)), deadline: null });
    } else {
      const remaining = secondsLeft || initial.remaining;
      update({ remaining, deadline: time + remaining * 1000 });
    }
  };

  const resetTimer = () => update(initial);

  const minutes = Math.floor(secondsLeft / 60);
  const seconds = secondsLeft % 60;
  const formattedTime = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;

  const totalSeconds = initialMinutes * 60;
  const progressPercent = totalSeconds > 0 ? ((totalSeconds - secondsLeft) / totalSeconds) * 100 : 0;

  return (
    <div className="flex flex-col items-center rounded-2xl border border-neutral-800 bg-gradient-to-b from-neutral-900 to-neutral-950 p-4 shadow-xl text-center w-full">
      <div className="flex items-center gap-2 mb-2">
        <Clock className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
        <div>
          <HeadingTooltip
            as="h3"
            description="Press Start when colour is on the hair."
            className="text-sm font-black text-white"
          >
            Timer
          </HeadingTooltip>
        </div>
      </div>

      {/* Circular Clock Display */}
      <div className="relative flex items-center justify-center h-36 w-36 my-1">
        {/* SVG Progress Ring */}
        <svg className="h-full w-full -rotate-90" viewBox="0 0 100 100">
          <circle
            cx="50"
            cy="50"
            r="42"
            fill="transparent"
            stroke="#262626"
            strokeWidth="8"
          />
          <circle
            cx="50"
            cy="50"
            r="42"
            fill="transparent"
            stroke={isRunning ? "#f59e0b" : "#10b981"}
            strokeWidth="8"
            strokeDasharray="264"
            strokeDashoffset={264 - (264 * progressPercent) / 100}
            strokeLinecap="round"
            className="transition-all duration-500"
          />
        </svg>

        {/* Time Text Inside */}
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-4xl font-black font-mono tracking-tight text-white">
            {formattedTime}
          </span>
          <span className="text-xs font-bold text-amber-400 mt-1 uppercase tracking-wider">
            {isRunning ? "Running" : secondsLeft === 0 ? "Done! Wash now" : "Ready"}
          </span>
        </div>
      </div>

      {/* Giant Start / Pause Buttons */}
      <div className="grid grid-cols-2 gap-2.5 w-full max-w-xs mt-3">
        <button
          type="button"
          onClick={toggleRun}
          className={`py-2.5 px-4 rounded-xl font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-xl transition-all active:scale-95 cursor-pointer ${
            isRunning
              ? "bg-rose-500 hover:bg-rose-400 text-white"
              : "bg-amber-500 hover:bg-amber-400 text-neutral-950"
          }`}
        >
          {isRunning ? (
            <Pause className="h-3.5 w-3.5 fill-current shrink-0" aria-hidden="true" />
          ) : (
            <Play className="h-3.5 w-3.5 fill-current shrink-0" aria-hidden="true" />
          )}
          <span>{isRunning ? "PAUSE" : "START"}</span>
        </button>

        <button
          type="button"
          onClick={resetTimer}
          className="py-2.5 px-4 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> RESET
        </button>
      </div>
    </div>
  );
}
