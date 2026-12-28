import { AlertTriangle, Ban, Check, Search } from "lucide-react";
import { SafetyStatus } from "../types/formulation";

interface SafetyBadgeProps {
  status: SafetyStatus;
  size?: "sm" | "md";
}

export function SafetyBadge({ status, size = "md" }: SafetyBadgeProps) {
  const configs = {
    PASS: {
      label: "PASS",
      classes: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
      Icon: Check,
    },
    WARNING: {
      label: "WARNING",
      classes: "bg-amber-500/10 text-amber-400 border-amber-500/30",
      Icon: AlertTriangle,
    },
    BLOCKED: {
      label: "BLOCKED",
      classes: "bg-rose-500/10 text-rose-400 border-rose-500/30",
      Icon: Ban,
    },
    NEEDS_ASSESSMENT: {
      label: "NEEDS ASSESSMENT",
      classes: "bg-sky-500/10 text-sky-300 border-sky-500/35",
      Icon: Search,
    },
  }[status];

  const sizeClasses = size === "sm" ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-1 text-xs";
  const iconSize = size === "sm" ? "h-3 w-3" : "h-3.5 w-3.5";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-semibold tracking-wide ${sizeClasses} ${configs.classes}`}
    >
      <configs.Icon className={`${iconSize} shrink-0`} aria-hidden="true" />
      <span>{configs.label}</span>
    </span>
  );
}
