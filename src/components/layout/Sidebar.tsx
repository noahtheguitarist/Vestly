"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { User } from "lucide-react";
import { NAV_ITEMS } from "./nav-config";
import { VestlyMark, VestlyWordmark } from "@/components/brand/Logo";
import { useProfile } from "@/lib/profile-store";

export function Sidebar() {
  const pathname = usePathname();
  const { profile } = useProfile();

  return (
    <aside className="hidden md:flex md:w-60 md:flex-col md:border-r md:border-border md:bg-surface md:h-screen md:sticky md:top-0">
      <Link href="/dashboard" className="flex items-center gap-2.5 px-5 py-5">
        <VestlyMark size={32} />
        <VestlyWordmark className="text-lg" />
      </Link>

      <nav className="flex-1 px-3 space-y-0.5">
        {NAV_ITEMS.map((item) => {
          const active = pathname?.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                active
                  ? "bg-brand/10 text-brand"
                  : "text-text-secondary hover:bg-surface-raised hover:text-text-primary"
              }`}
            >
              <Icon size={18} strokeWidth={2} />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-border p-3">
        <Link
          href="/profile"
          className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
            pathname?.startsWith("/profile")
              ? "bg-brand/10 text-brand"
              : "text-text-secondary hover:bg-surface-raised hover:text-text-primary"
          }`}
        >
          <div className="h-6 w-6 rounded-full bg-border-strong flex items-center justify-center shrink-0">
            <User size={14} />
          </div>
          <span className="truncate">{profile.name || "Your profile"}</span>
        </Link>
      </div>
    </aside>
  );
}
