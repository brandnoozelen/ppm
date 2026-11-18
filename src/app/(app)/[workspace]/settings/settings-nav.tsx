"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

export type SettingsLink = { href: string; label: string };

/** Tabs of the settings area, grouped (personal | workspace); scrolls sideways on phones. */
export function SettingsNav({ label, groups }: { label: string; groups: Array<{ title: string; links: SettingsLink[] }> }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="border-b border-border bg-content px-4 md:px-6">
      <div className="mx-auto flex max-w-5xl gap-6 overflow-x-auto">
        {groups.map((g) => (
          <div key={g.title} className="flex shrink-0 items-end gap-1">
            <span className="pb-2.5 pr-1 text-[11px] font-semibold tracking-wide text-muted uppercase">{g.title}</span>
            <ul className="flex gap-1">
              {g.links.map((l) => {
                const active = pathname === l.href || pathname.startsWith(`${l.href}/`);
                return (
                  <li key={l.href}>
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
          </div>
        ))}
      </div>
    </nav>
  );
}
