"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

export type SettingsLink = { href: string; label: string };

/**
 * Tabs of the settings area: personal pages, then workspace pages, as one row without group headings
 * (owner's wish 2026-11-25). Wraps on wide screens, scrolls sideways on phones.
 */
export function SettingsNav({ label, links }: { label: string; links: SettingsLink[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="border-b border-border bg-content px-4 md:px-6">
      <ul className="mx-auto flex max-w-5xl gap-1 overflow-x-auto md:flex-wrap md:overflow-visible">
        {links.map((l) => {
          const active = pathname === l.href || pathname.startsWith(`${l.href}/`);
          return (
            <li key={l.href} className="shrink-0">
              <Link
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={cn("-mb-px block border-b-2 px-2 py-2.5 text-sm whitespace-nowrap", active ? "border-accent font-semibold text-accent-strong" : "border-transparent text-secondary hover:text-text")}
              >
                {l.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
