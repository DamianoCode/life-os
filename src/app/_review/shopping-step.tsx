"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { FormMessage } from "@/app/forms";
import type { WeekShoppingSource } from "@/modules/meal-plan/shopping-source";
import { addReviewShoppingAction, addToListAction } from "@/modules/week-review/actions";
import { countLabel, useWeekShopping, WeekShoppingRows } from "../_meal-plan/week-shopping-rows";
import { newId } from "../_shopping/create-sync";
import { useOnlineAction } from "../_shopping/use-online-action";
import { StrokeIcon } from "../icons";
import { reviewOffline, StepBar, type StepContext } from "./review-bar";

const formId = "review-shopping";

/** What the week's dishes still need, with the pantry taken off, and one field for everything else. */
export function ShoppingStep({ context, householdId, source, entryTitles, requestKey, children }: {
  context: StepContext; householdId: string; source: WeekShoppingSource; entryTitles: Readonly<Record<string, string>>;
  /** A fresh key for the quick add of this page. */
  requestKey: string;
  /** What is on the list already. */
  children: ReactNode;
}) {
  const week = useWeekShopping(source);
  const [state, add, pending] = useOnlineAction(addReviewShoppingAction, {}, () => ({ error: reviewOffline }));
  const toBuy = week.items.filter(({ selected }) => selected);
  const atHome = week.items.filter(({ selected }) => !selected);
  const planUrl = `/jadlospis?dom=${encodeURIComponent(householdId)}&tydzien=${source.week}`;
  return (
    <>
      <section className="panel review-shopping" aria-labelledby="review-shopping-heading">
        <div className="panel-heading"><h2 id="review-shopping-heading">Do kupienia na ten tydzień</h2></div>
        {week.items.length === 0 ? (
          <p className="review-quiet">
            {week.allCooked ? "Wszystkie dania z przepisów w tym tygodniu są już ugotowane."
              : week.addedCount > 0 ? "Składniki zaplanowanych dań są już na liście zakupów."
              : <>W tym tygodniu nie ma dań z przepisów. <Link href={planUrl}>Otwórz jadłospis</Link></>}
          </p>
        ) : (
          <form id={formId} action={add} className="field-stack">
            <input type="hidden" name="householdId" value={householdId} />
            <input type="hidden" name="week" value={source.week} />
            <input type="hidden" name="monday" value={context.week} />
            <input type="hidden" name="step" value={context.step} />
            <input type="hidden" name="next" value={context.next} />
            {week.entryIds.map((id) => <input key={id} type="hidden" name="entry" value={id} />)}
            {toBuy.length > 0 ? <WeekShoppingRows week={week} compact rows={toBuy} entryTitles={entryTitles} label="Do kupienia" />
              : <p className="review-quiet">Wszystko na zaplanowane dania jest w domu.</p>}
            {atHome.length > 0 && (
              <details className="review-rest">
                <summary className="quiet">Jest w domu: {atHome.length}</summary>
                <WeekShoppingRows week={week} compact rows={atHome} entryTitles={entryTitles} label="Jest w domu" />
              </details>
            )}
          </form>
        )}
      </section>
      <section className="panel review-list" aria-labelledby="review-list-heading">
        <div className="panel-heading">
          <h2 id="review-list-heading">Lista zakupów</h2>
          <Link className="panel-more" href={`/zakupy?dom=${encodeURIComponent(householdId)}`}>Cała lista ›</Link>
        </div>
        {children}
        <QuickAdd householdId={householdId} requestKey={requestKey} />
      </section>
      <StepBar context={context} message={state} skipAs={week.items.length === 0 ? "done" : "skipped"}
        primary={week.chosen.length === 0 ? undefined : { form: formId, label: `Dodaj ${countLabel(week.chosen.length)}`, pendingLabel: "Dodawanie…", pending }} />
    </>
  );
}

/** Like the list's own quick add, with a key: tapped again after a lost answer, it adds nothing twice. */
function QuickAdd({ householdId, requestKey }: { householdId: string; requestKey: string }) {
  const [state, action, pending] = useOnlineAction(addToListAction, {}, () => ({ error: reviewOffline }));
  const [key, setKey] = useState(requestKey);
  const [text, setText] = useState("");
  if (state.key === key) {
    setKey(newId());
    setText("");
  }
  return (
    <form action={action} className="shopping-quick-add" aria-label="Dopisz do listy zakupów">
      <input type="hidden" name="householdId" value={householdId} />
      <input type="hidden" name="requestKey" value={key} />
      <div className="shopping-quick-add-row">
        <input name="text" required maxLength={2000} autoComplete="off" placeholder="np. mleko 2 l" aria-label="Dopisz do listy" value={text}
          onChange={(event) => setText(event.target.value)} />
        <button className="primary" disabled={pending} aria-label="Dopisz">
          <StrokeIcon size={20}><path d="M12 5v14M5 12h14" /></StrokeIcon><span className="shopping-quick-add-label">Dopisz</span>
        </button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
