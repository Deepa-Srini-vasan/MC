"use client";

import { useEffect, useRef } from "react";
import { useServerForm } from "@/components/useServerForm";
import { replyChat } from "../../../chatActions";

/** Staff reply box. Enter sends, Shift+Enter makes a new line. Cleared after each sent reply. */
export function ReplyForm({ id }: { id: string }) {
  const [state, onSubmit, pending] = useServerForm(replyChat);
  const box = useRef<HTMLTextAreaElement>(null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { box.current?.focus(); }, [state]);
  return (
    <form ref={form} onSubmit={onSubmit} className="grid gap-2" key={String(state?.ok && state.at)}>
      <input type="hidden" name="id" value={id} />
      <label htmlFor="reply" className="sr-only">Your reply</label>
      <textarea
        id="reply"
        ref={box}
        name="body"
        rows={3}
        maxLength={1000}
        required
        placeholder="Type your reply… (Enter to send, Shift+Enter for a new line)"
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); form.current?.requestSubmit(); } }}
        className="input"
      />
      {state?.error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>}
      {!state?.error && state?.message && <p role="status" className="rounded-xl bg-leaf-50 px-3 py-2 text-sm text-leaf-800">{state.message}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary disabled:opacity-50" disabled={pending}>{pending ? "Sending…" : "Send"}</button>
        <button name="intent" value="close" className="btn-ghost disabled:opacity-50" disabled={pending}>Send and close chat</button>
      </div>
    </form>
  );
}
