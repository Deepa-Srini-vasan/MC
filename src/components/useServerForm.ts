"use client";

import { startTransition, useActionState, type FormEvent } from "react";

/**
 * Like useActionState, but submits through onSubmit so the form is NOT cleared afterwards.
 * (React resets forms whose `action` prop is a function, even when the server returns an
 * error, which throws away everything the person typed.) Also sends the clicked button's
 * name/value, which plain server-action forms leave out.
 *
 * Usage: const [state, onSubmit, pending] = useServerForm(myAction);  <form onSubmit={onSubmit}>
 * To clear a form after success (e.g. "add another"), give it key={state?.ok}.
 */
export function useServerForm<S>(action: (prev: S, fd: FormData) => Promise<S>) {
  const [state, dispatch, pending] = useActionState<S, FormData>(action, undefined as Awaited<S>);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
    const fd = new FormData(e.currentTarget, submitter);
    startTransition(() => dispatch(fd));
  };
  return [state, onSubmit, pending] as const;
}
