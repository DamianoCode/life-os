import Link from "next/link";
import type { ReactNode } from "react";
import { reviewHref } from "@/modules/week-review/href";
import type { ReviewStep } from "@/modules/week-review/vocabulary";
import { StrokeIcon } from "../icons";
import { stepTitles } from "./review-text";

/** The title, where one is in the review, and what somebody at home has already gone through. */
export function ReviewFrame({ title, subtitle, steps, current, signed, scope, other, children }: {
  title: string; subtitle: string; steps: readonly ReviewStep[]; current: ReviewStep;
  /** Steps gone through, with who did it and when, in words. */
  signed: ReadonlyMap<ReviewStep, string>;
  scope: { householdId?: string; week: string };
  /** The other week one can review. */
  other: { href: string; label: string };
  children: ReactNode;
}) {
  const position = steps.indexOf(current) + 1;
  const done = signed.get(current);
  return (
    <div className="review" data-step={current}>
      <header className="review-header">
        <p className="review-kicker">Przegląd tygodnia · krok {position} z {steps.length}</p>
        <nav aria-label="Kroki przeglądu">
          <ol className="review-steps">
            {steps.map((step) => (
              <li key={step}>
                <Link href={reviewHref({ ...scope, step })} aria-current={step === current ? "step" : undefined} data-done={signed.has(step) || undefined}>
                  <span className="sr-only">{stepTitles[step]}{signed.has(step) && ` (${signed.get(step)})`}</span>
                </Link>
              </li>
            ))}
          </ol>
        </nav>
        <h1>{title}</h1>
        <p className="review-subtitle">{subtitle}</p>
        {done && current !== "podsumowanie" && (
          <p className="review-signed"><StrokeIcon size={18}><path d="m5.5 12.5 4 4 9-9" /></StrokeIcon><span>Ten krok już ktoś przeszedł: {done}. Możesz coś poprawić albo iść dalej.</span></p>
        )}
      </header>
      <div className="review-content" key={current}>{children}</div>
      <p className="review-other"><Link href={other.href}>{other.label}</Link></p>
    </div>
  );
}
