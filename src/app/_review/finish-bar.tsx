"use client";

import Link from "next/link";
import { finishReviewAction } from "@/modules/week-review/actions";
import { useOnlineAction } from "../_shopping/use-online-action";
import { StrokeIcon } from "../icons";
import { BarFrame, reviewOffline, ScopeFields, type StepContext } from "./review-bar";

/** "Gotowe" on the summary, then the way back to the day. */
export function FinishBar({ context, finished, homeHref }: { context: StepContext; finished: boolean; homeHref: string }) {
  const [state, action, pending] = useOnlineAction(finishReviewAction, {}, () => ({ error: reviewOffline }));
  return (
    <BarFrame message={state}>
      {context.backHref && (
        <Link className="secondary review-back" href={context.backHref} aria-label="Wróć do poprzedniego kroku">
          <StrokeIcon size={20}><path d="m14.5 6-6 6 6 6" /></StrokeIcon>
        </Link>
      )}
      {finished ? <Link className="primary review-home" href={homeHref}>Wróć do Pulpitu</Link> : (
        <form action={action} className="review-next" data-alone>
          <ScopeFields context={context} />
          <button className="primary" disabled={pending}>{pending ? "Zapisywanie…" : "Gotowe"}</button>
        </form>
      )}
    </BarFrame>
  );
}
