import Link from "next/link";
import { reviewHref } from "@/modules/week-review/href";
import { readInvitation, WeekReviewAccessError } from "@/modules/week-review/service";
import { daysOf, invitedWeek } from "@/modules/week-review/week";
import { DismissReview } from "./dismiss-review";
import { shortWeekLabel } from "./review-text";

/** On the Pulpit from Saturday to Monday, until the review is finished or put off. */
export async function ReviewInvitation({ userId, householdId, today }: { userId: string; householdId?: string; today: string }) {
  const week = invitedWeek(today);
  const invitation = week && await readInvitation({ userId, householdId, week }).catch((error: unknown) => {
    if (error instanceof WeekReviewAccessError) return null;
    throw error;
  });
  if (!week || !invitation) return null;
  return (
    <section className="panel review-invitation" aria-labelledby="review-invitation-heading">
      <div>
        <h2 id="review-invitation-heading">{invitation.started ? "Dokończ przegląd tygodnia" : "Kwadrans na przegląd tygodnia"}</h2>
        <p>{shortWeekLabel(daysOf(week))}. {householdId ? "Zadania, obiady i zakupy w jednym przejściu." : "Zadania i wydarzenia w jednym przejściu."}</p>
      </div>
      <div className="review-invitation-actions">
        <Link className="primary" href={reviewHref({ householdId, week })}>{invitation.started ? "Dokończ" : "Zacznij"}</Link>
        <DismissReview week={week} />
      </div>
    </section>
  );
}
