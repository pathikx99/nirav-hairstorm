"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Beaker, FlaskConical, Home, Palette, Scissors, UserRound } from "lucide-react";
import { useApp } from "../context/AppContext";

export function Navbar() {
  const pathname = usePathname();
  const { mode, setMode } = useApp();

  const navLinks = [
    { href: "/", label: "Home", Icon: Home },
    { href: "/starting-hair", label: "1. Hair Check", Icon: UserRound },
    { href: "/target-colour", label: "2. Choose Look", Icon: Palette },
    { href: "/formulation", label: "3. Mix & Apply", Icon: Beaker },
  ];

  const handleToggleMode = () => {
    const next = mode === "STYLIST" ? "CHEMIST" : "STYLIST";
    setMode(next);
  };

  return (
    <header className="sticky top-0 z-50 border-b border-neutral-800 bg-neutral-950/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-3 py-2 sm:py-2.5 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3 sm:gap-6">
          <Link href="/" className="flex items-center gap-2 group">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-amber-600 via-amber-500 to-amber-400 font-black text-neutral-950 shadow-md shadow-amber-500/20 text-sm">
              NH
            </span>
            <div>
              <span className="text-base sm:text-lg font-black tracking-tight text-white group-hover:text-amber-400 transition-colors">
                Nirav Hairstorm
              </span>
              <span className="hidden md:inline-block ml-2 rounded-full bg-amber-500/20 border border-amber-500/30 px-2 py-0.2 text-[10px] font-bold text-amber-300">
                Salon Edition
              </span>
            </div>
          </Link>

          {/* Navigation Links with Icons */}
          <nav className="hidden sm:flex items-center gap-1" aria-label="Main Navigation">
            {navLinks.map((link) => {
              const isActive = pathname === link.href;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all ${
                    isActive
                      ? "bg-amber-500 text-neutral-950 shadow-md shadow-amber-500/20"
                      : "text-neutral-200 hover:bg-neutral-800 hover:text-white"
                  }`}
                  aria-current={isActive ? "page" : undefined}
                >
                  <link.Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{link.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Stylist vs Chemist Toggle */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={handleToggleMode}
            aria-label={`Switch to ${mode === "STYLIST" ? "Chemist" : "Stylist"} mode (currently ${mode === "STYLIST" ? "Stylist" : "Chemist"})`}
            className={`min-h-[36px] rounded-xl border px-2.5 sm:px-3 py-1.5 text-xs font-black transition-all shadow-sm active:scale-95 flex items-center gap-1.5 cursor-pointer ${
              mode === "STYLIST"
                ? "border-amber-500 bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/70"
                : "border-sky-500 bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/70"
            }`}
            title={`Currently ${mode === "STYLIST" ? "Stylist (Visual)" : "Chemist (Technical)"} — click to switch`}
          >
            {mode === "STYLIST" ? (
              <Scissors className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{mode === "STYLIST" ? "Stylist" : "Chemist"}</span>
          </button>
        </div>
      </div>

      {/* Mobile Step Bar */}
      <nav aria-label="Mobile Navigation" className="sm:hidden flex items-center justify-around border-t border-neutral-900 bg-neutral-950 px-1.5 py-1">
        {navLinks.map((link) => {
          const isActive = pathname === link.href;
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={isActive ? "page" : undefined}
              className={`min-h-[38px] flex flex-col items-center justify-center gap-0.5 px-3 py-0.5 rounded-xl text-[10px] leading-tight font-bold transition-all ${
                isActive
                  ? "bg-amber-500 text-neutral-950 font-black shadow-md"
                  : "text-neutral-300 hover:text-white"
              }`}
            >
              <link.Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{link.label.split(". ")[1] || link.label}</span>
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
