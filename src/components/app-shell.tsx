"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useResource } from "@/lib/client/use-resource";
import type { AiStatus } from "@/lib/types";
import { cx } from "./ui";

const ICONS = {
  dashboard: "M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z",
  create: "M12 5v14M5 12h14",
  history: "M12 8v5l3 2M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3 9M3 4v5h5",
  analytics: "M5 20V10M12 20V4M19 20v-7",
  revision: "M5 5a2 2 0 0 1 2-2h12v16H7a2 2 0 0 0-2 2zM9 8h6M9 12h4",
  settings: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
};

const NAV: [href: string, label: string, icon: keyof typeof ICONS][] = [
  ["/", "Dashboard", "dashboard"],
  ["/create", "Create Examination", "create"],
  ["/history", "Examination History", "history"],
  ["/analytics", "Performance Analytics", "analytics"],
  ["/revision", "Revision", "revision"],
  ["/settings", "Profile and Settings", "settings"],
];

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2 font-semibold text-slate-900">
      <span aria-hidden className="grid size-8 place-items-center rounded-lg bg-indigo-600 text-sm font-bold text-white">EP</span>
      ExamPilot AI
    </Link>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const { data: ai } = useResource<AiStatus>("/api/status");
  useEffect(() => setOpen(false), [pathname]);

  const demoNotice = ai?.mode === "demo" && (
    <div className="no-print border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
      <strong>Demo mode.</strong> Sample questions and keyword scoring only, not AI. <Link href="/settings#ai" className="underline">Add an API key</Link>
    </div>
  );

  // An examination in progress gets the whole screen, without navigation.
  if (pathname.startsWith("/exam/")) {
    return (
      <>
        {demoNotice}
        <main>{children}</main>
      </>
    );
  }

  const links = (
    <ul className="space-y-1">
      {NAV.map(([href, label, icon]) => {
        const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
        return (
          <li key={href}>
            <Link href={href} aria-current={active ? "page" : undefined} onClick={() => setOpen(false)} className={cx("flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium", active ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100")}>
              <svg aria-hidden viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d={ICONS[icon]} />
              </svg>
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="min-h-screen lg:flex">
      <aside className="no-print sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-slate-200 bg-white p-4 lg:flex">
        <div className="mb-6 px-1">
          <Brand />
        </div>
        <nav aria-label="Main">{links}</nav>
        <p className="mt-auto px-1 text-xs text-slate-500">
          {ai ? (ai.mode === "live" ? `Examiner: ${ai.model}` : "Examiner: demo mode") : ""}
        </p>
      </aside>

      <div className="no-print sticky top-0 z-20 border-b border-slate-200 bg-white lg:hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <Brand />
          <button type="button" aria-expanded={open} aria-controls="mobile-nav" onClick={() => setOpen(!open)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium">
            {open ? "Close" : "Menu"}
          </button>
        </div>
        {open && (
          <nav id="mobile-nav" aria-label="Main" className="border-t border-slate-100 p-3">
            {links}
          </nav>
        )}
      </div>

      <div className="min-w-0 flex-1">
        {demoNotice}
        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
