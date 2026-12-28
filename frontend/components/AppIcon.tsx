"use client";

import {
  AlertTriangle,
  Beaker,
  Brush,
  Clock,
  Coffee,
  Droplets,
  Flame,
  FlaskConical,
  Gem,
  Leaf,
  Palette,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Sun,
  Wine,
  Zap,
  type LucideProps,
} from "lucide-react";

export type AppIconName =
  | "droplets"
  | "shield"
  | "alert-triangle"
  | "beaker"
  | "zap"
  | "palette"
  | "clock"
  | "brush"
  | "gem"
  | "sparkles"
  | "coffee"
  | "snowflake"
  | "sun"
  | "flame"
  | "wine"
  | "leaf"
  | "flask";

const ICON_MAP: Record<AppIconName, React.ComponentType<LucideProps>> = {
  droplets: Droplets,
  shield: ShieldCheck,
  "alert-triangle": AlertTriangle,
  beaker: Beaker,
  zap: Zap,
  palette: Palette,
  clock: Clock,
  brush: Brush,
  gem: Gem,
  sparkles: Sparkles,
  coffee: Coffee,
  snowflake: Snowflake,
  sun: Sun,
  flame: Flame,
  wine: Wine,
  leaf: Leaf,
  flask: FlaskConical,
};

interface AppIconProps extends LucideProps {
  name: AppIconName | string;
}

export function AppIcon({ name, className = "h-4 w-4", ...props }: AppIconProps) {
  const Icon = ICON_MAP[name as AppIconName] ?? FlaskConical;
  return <Icon className={className} aria-hidden="true" {...props} />;
}
