"use client";

import { FormMessage } from "@/app/forms";
import { dismissReviewAction } from "@/modules/week-review/actions";
import { connectionError, useOnlineAction } from "../_shopping/use-online-action";

export function DismissReview({ week }: { week: string }) {
  const [state, action, pending] = useOnlineAction(dismissReviewAction, {}, () => ({ error: connectionError }));
  return (
    <form action={action}>
      <input type="hidden" name="week" value={week} />
      <button className="quiet" disabled={pending}>Nie w tym tygodniu</button>
      <FormMessage state={state} />
    </form>
  );
}
