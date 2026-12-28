import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { Navbar } from "../components/Navbar";
import { AppProvider } from "../context/AppContext";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Nirav Hairstorm — Universal Hair Colour Intelligence Platform",
  description:
    "Professional hair colour assessment, universal UHCR representation, cross-brand mapping, and deterministic constraint-based formulation engine.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} h-full antialiased dark`}>
      <body className="min-h-full flex flex-col bg-neutral-950 text-neutral-100 font-sans selection:bg-amber-500/30 selection:text-amber-200">
        <AppProvider>
          <Navbar />
          <main className="flex-1">{children}</main>
          <footer className="border-t border-neutral-800 bg-neutral-950/80 py-6 text-center text-xs text-neutral-400">
            <div className="mx-auto max-w-7xl px-4 flex flex-col sm:flex-row items-center justify-between gap-3">
              <p>
                © 2026 Nirav Hairstorm — Universal Hair Colour Representation (UHCR v1.0).
              </p>
              <p className="text-[11px] text-neutral-400">
                CIELAB Spectral Preview · Deterministic Formulation · Principle 4 Brand Safety.
              </p>
            </div>
          </footer>
        </AppProvider>
      </body>
    </html>
  );
}
