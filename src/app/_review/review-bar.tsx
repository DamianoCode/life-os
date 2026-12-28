"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { completeStepAction } from "@/modules/week-review/actions";
import type { ReviewStep, StepStatus } from "@/modules/week-review/vocabulary";
import { connectionError, useOnlineAction } from "../_shopping/use-online-action";
import { StrokeIcon } from "../icons";

/** Which review, which step and where it leads: everything a step's forms send along. */
export type StepContext = { householdId?: string; /** Monday. */ week: string; step: ReviewStep; next: ReviewStep; backHref: string | null };

/** Said by every form of the review when the server does not answer: what was saved is on the server, nothing is lost. */
export const reviewOffline = `${connectionError} To, co już zrobione, jest zapisane.`;

export function ScopeFields({ context }: { context: StepContext }) {
  return (
    <>
      {context.householdId && <input type="hidden" name="dom" value={context.householdId} />}
      <input type="hidden" name="week" value={context.week} />
      <input type="hidden" name="step" value={context.step} />
      <input type="hidden" name="next" value={context.next} />
    </>
  );
}

type Message = { error?: string; notice?: string };

/** The bar at the thumb: back, skip and the one main action, with what just happened above them. */
export function StepBar({ context, primary, skipAs = "skipped", message = {} }: {
  context: StepContext;
  /** The step's own form in place of "Dalej" (its `id`), e.g. planning all the dishes; then "Pomiń" stands beside it. */
  primary?: { form: string; label: string; pendingLabel: string; pending: boolean; disabled?: boolean };
  /** What "Pomiń" records: a step with something already saved in it counts as done. */
  skipAs?: StepStatus;
  message?: Message;
}) {
  const [state, action, pending] = useOnlineAction(completeStepAction, {}, () => ({ error: reviewOffline }));
  const said = state.error ? state : message;
  return (
    <BarFrame message={said}>
      {context.backHref && (
        <Link className="secondary review-back" href={context.backHref} aria-label="Wróć do poprzedniego kroku">
          <StrokeIcon size={20}><path d="m14.5 6-6 6 6 6" /></StrokeIcon>
        </Link>
      )}
      <form action={action} className="review-next" data-alone={!primary || undefined}>
        <ScopeFields context={context} />
        <button className="quiet" name="status" value={skipAs} disabled={pending}>Pomiń</button>
        {!primary && <button className="primary" name="status" value="done" disabled={pending}>{pending ? "Chwila…" : "Dalej"}</button>}
      </form>
      {primary && (
        <button className="primary" form={primary.form} disabled={primary.pending || primary.disabled}>
          {primary.pending ? primary.pendingLabel : primary.label}
        </button>
      )}
    </BarFrame>
  );
}

export function BarFrame({ message = {}, children }: { message?: Message; children: ReactNode }) {
  return (
    <div className="review-bar">
      <p className="review-bar-message" role={message.error ? "alert" : "status"} data-error={message.error ? true : undefined}>
        {message.error ?? message.notice ?? ""}
      </p>
      <div className="review-bar-actions">{children}</div>
    </div>
  );
}
