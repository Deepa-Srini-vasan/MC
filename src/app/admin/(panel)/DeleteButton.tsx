import { ActionForm, type ActionResult } from "./products/ActionForm";

/** A red Delete button that asks first and shows the reason inline when the record can't be deleted. */
export function DeleteButton({ action, id, confirm, label = "Delete", hint, className = "" }: {
  action: (prev: ActionResult, fd: FormData) => Promise<ActionResult>;
  id: string;
  confirm: string;
  label?: string;
  hint?: string;
  className?: string;
}) {
  return (
    <ActionForm action={action} confirm={confirm} className={`grid justify-items-start gap-1.5 ${className}`} messageClassName="max-w-md">
      <input type="hidden" name="id" value={id} />
      <button className="btn-ghost text-red-700 hover:border-red-400">{label}</button>
      {hint && <span className="max-w-md text-xs text-ink-soft">{hint}</span>}
    </ActionForm>
  );
}
