import Link from "next/link";
import type { ReactNode } from "react";
import { ActionForm, type ActionResult } from "./products/ActionForm";

const BTN = "btn-ghost h-8 whitespace-nowrap !px-3 text-xs";

/**
 * The buttons at the end of a list row: View, Edit and Delete (each only when given), plus any
 * extra buttons. Delete asks first and shows the reason inline when the record can't be deleted.
 * Put it in a cell with className="row-actions" so it stays visible when the table scrolls.
 */
export function RowActions({ view, edit, toggle, del, children, label }: {
  view?: string;
  edit?: string;
  /** Switch off / Switch on. `on` is the record's current state; `confirm` is asked only when switching off. */
  toggle?: { action: (prev: ActionResult, fd: FormData) => Promise<ActionResult>; id: string; on: boolean; confirm?: string; offLabel?: string; onLabel?: string };
  del?: { action: (prev: ActionResult, fd: FormData) => Promise<ActionResult>; id: string; confirm: string; name?: string };
  children?: ReactNode;
  /** What the row is, for screen readers: "order NFZ-100055". */
  label: string;
}) {
  return (
    <div className="ml-auto flex w-max max-w-[22rem] flex-wrap items-center justify-end gap-1.5">
      {view && <Link href={view} className={BTN} aria-label={`View ${label}`}>View</Link>}
      {children}
      {edit && <Link href={edit} className={BTN} aria-label={`Edit ${label}`}>Edit</Link>}
      {toggle && (
        <ActionForm action={toggle.action} confirm={toggle.on ? toggle.confirm : undefined} className="contents" messageClassName="order-last basis-full whitespace-normal text-left text-xs">
          <input type="hidden" name="id" value={toggle.id} />
          <button className={`${BTN} ${toggle.on ? "" : "!border-leaf-300 !bg-leaf-100 text-leaf-800"}`} aria-label={`${toggle.on ? (toggle.offLabel ?? "Switch off") : (toggle.onLabel ?? "Switch on")} ${label}`}>
            {toggle.on ? (toggle.offLabel ?? "Switch off") : (toggle.onLabel ?? "Switch on")}
          </button>
        </ActionForm>
      )}
      {del && (
        <ActionForm action={del.action} confirm={del.confirm} className="contents" messageClassName="order-last basis-full whitespace-normal text-left text-xs">
          <input type="hidden" name="id" value={del.id} />
          <button className={`${BTN} text-red-700 hover:border-red-400`} aria-label={`Delete ${label}`}>{del.name ?? "Delete"}</button>
        </ActionForm>
      )}
    </div>
  );
}
