"use client";

import { useState } from "react";

/** One row of the category list: name and links on the left, actions on the right, and an
 *  Edit button that opens the edit form underneath the row. */
export function CategoryRow({ id, sub, off = false, head, actions, children }: {
  id: string;
  off?: boolean;
  sub: boolean;
  head: React.ReactNode;
  actions: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const formId = `edit-${id}`;
  return (
    <li className={`px-4 py-3 sm:px-5 ${sub ? "bg-leaf-50/40" : ""} ${open ? "bg-leaf-50/60" : ""}`}>
      <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 ${sub ? "pl-6 sm:pl-10" : ""}`}>
        <div className={`min-w-0 flex-1 basis-60 ${off ? "opacity-60" : ""}`}>{head}</div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
          {actions}
          <button
            type="button"
            className={`btn-ghost h-9 px-4 text-sm ${open ? "!bg-leaf-100" : ""}`}
            aria-expanded={open}
            aria-controls={formId}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? "Close" : "Edit"}
          </button>
        </div>
      </div>
      {open && <div id={formId} className={`mt-3 rounded-2xl border border-line bg-white p-4 ${sub ? "ml-6 sm:ml-10" : ""}`}>{children}</div>}
    </li>
  );
}
