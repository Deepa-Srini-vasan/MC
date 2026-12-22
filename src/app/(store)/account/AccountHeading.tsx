import type { ReactNode } from "react";
import { AccountIcon, type AccountIconName } from "@/lib/content/accountIcons";

/** The one heading style for every My account section: icon, title, optional line under it, optional action on the right. */
export function AccountHeading({ icon, title, sub, action }: { icon: AccountIconName; title: string; sub?: string; action?: ReactNode }) {
  return (
    <header className="acct-head">
      <div className="grid min-w-0 gap-1">
        <h1 className="flex items-center gap-3 text-3xl font-bold leading-tight">
          <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white shadow-sm empty:hidden"><AccountIcon name={icon} className="h-8 w-8" /></span>
          <span className="min-w-0">{title}</span>
        </h1>
        {sub && <p className="text-ink-soft">{sub}</p>}
      </div>
      {action}
    </header>
  );
}
