"use client";

import Link from "next/link";
import { useState } from "react";
import {
  planDishesAction, rejectDishAction, removePlannedDishAction, reopenMealAction,
} from "@/modules/week-review/actions";
import type { ProposedSlot } from "@/modules/week-review/meals";
import { dayLabel, slotLabels } from "../_meal-plan/plan-text";
import { plural, prepTimeLabel } from "../_recipes/recipe-text";
import { useOnlineAction } from "../_shopping/use-online-action";
import { StrokeIcon } from "../icons";
import { reviewOffline, ScopeFields, StepBar, type StepContext } from "./review-bar";

export type MealCell = {
  slot: ProposedSlot;
  planned: { id: string; title: string; recipeId: string | null }[];
  proposal: { recipeId: string; title: string; prepMinutes: number | null; reasons: string[] } | null;
  /** Somebody has turned proposals down here, so they can start over. */
  changed: boolean;
};
export type MealDay = { day: string; busyEvening: boolean; cells: MealCell[] };

const formId = "review-plan";
const dishes = (count: number) => `${count} ${plural(count, "danie", "dania", "dań")}`;
const offline = () => ({ error: reviewOffline });

/** The week's lunches and dinners: what is planned, and a proposal with its reason for what is not. */
export function MealsStep({ context, days }: { context: StepContext; days: readonly MealDay[] }) {
  const [plan, planAll, planning] = useOnlineAction(planDishesAction, {}, offline);
  const [rejected, reject, rejecting] = useOnlineAction(rejectDishAction, {}, offline);
  const [reopened, reopen, reopening] = useOnlineAction(reopenMealAction, {}, offline);
  const [removed, remove, removing] = useOnlineAction(removePlannedDishAction, {}, offline);
  const pending = planning || rejecting || reopening || removing;
  // Of four forms, the one used last has the word.
  const [last, setLast] = useState<"plan" | "reject" | "reopen" | "remove">("plan");
  const states = { plan, reject: rejected, reopen: reopened, remove: removed };
  const cells = days.flatMap(({ day, cells }) => cells.map((cell) => ({ day, ...cell })));
  const proposals = cells.flatMap(({ day, slot, proposal }) => proposal ? [{ value: `${day}|${slot}|${proposal.recipeId}` }] : []);
  const planned = cells.some((cell) => cell.planned.length > 0);

  return (
    <>
      <form id={formId} action={planAll} onSubmit={() => setLast("plan")}>
        <ScopeFields context={context} />
        {proposals.map(({ value }) => <input key={value} type="hidden" name="dish" value={value} />)}
      </form>
      <ol className="review-week review-meals" aria-busy={pending || undefined}>
        {days.map(({ day, busyEvening, cells }) => (
          <li key={day} className="panel review-day">
            <h2>{dayLabel(day)}{busyEvening && <span className="review-day-note">zajęty wieczór</span>}</h2>
            {cells.map((cell) => {
              const where = `${dayLabel(day)}, ${slotLabels[cell.slot].toLowerCase()}`;
              const cellFields = <><ScopeFields context={context} /><input type="hidden" name="day" value={day} /><input type="hidden" name="slot" value={cell.slot} /></>;
              return (
                <section key={cell.slot} className="review-meal" aria-label={where} data-state={cell.planned.length > 0 ? "planned" : cell.proposal ? "proposed" : "empty"}>
                  <h3>{slotLabels[cell.slot]}</h3>
                  {cell.planned.map((dish) => (
                    <div key={dish.id} className="review-dish">
                      <p className="review-dish-title">{dish.recipeId ? <Link href={`/przepisy/${dish.recipeId}`}>{dish.title}</Link> : dish.title}</p>
                      <span className="review-planned"><StrokeIcon size={16}><path d="m5.5 12.5 4 4 9-9.5" /></StrokeIcon>W planie</span>
                      <form action={remove} onSubmit={() => setLast("remove")}>
                        <input type="hidden" name="id" value={dish.id} />
                        <button className="quiet review-icon-button" disabled={pending} aria-label={`Usuń z jadłospisu: ${dish.title}`}><Cross /></button>
                      </form>
                    </div>
                  ))}
                  {cell.proposal && cell.planned.length === 0 && (
                    <div className="review-proposal" key={cell.proposal.recipeId}>
                      <p className="review-dish-title"><Link href={`/przepisy/${cell.proposal.recipeId}`}>{cell.proposal.title}</Link></p>
                      <p className="review-reason">
                        {cell.proposal.reasons.join(" · ")}
                        {cell.proposal.prepMinutes !== null && !busyEvening && <> · {prepTimeLabel(cell.proposal.prepMinutes)}</>}
                      </p>
                      <div className="review-proposal-actions">
                        <button className="secondary" form={formId} name="only" value={`${day}|${cell.slot}|${cell.proposal.recipeId}`} disabled={pending}
                          aria-label={`Zaplanuj: ${cell.proposal.title}`}>Zaplanuj</button>
                        <form action={reject} onSubmit={() => setLast("reject")}>
                          {cellFields}
                          <input type="hidden" name="recipeId" value={cell.proposal.recipeId} />
                          <button className="quiet" disabled={pending} aria-label={`Inne danie zamiast: ${cell.proposal.title}`}>Inne danie</button>
                          <button className="quiet review-icon-button" name="closed" value="1" disabled={pending} aria-label={`Bez propozycji: ${where}`}><Cross /></button>
                        </form>
                      </div>
                    </div>
                  )}
                  {!cell.proposal && cell.planned.length === 0 && (
                    <div className="review-dish">
                      <p className="review-dish-none">Nic nie zaplanowano</p>
                      {cell.changed && (
                        <form action={reopen} onSubmit={() => setLast("reopen")}>
                          {cellFields}
                          <button className="quiet" disabled={pending} aria-label={`Zaproponuj danie: ${where}`}>Zaproponuj</button>
                        </form>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </li>
        ))}
      </ol>
      <StepBar context={context} skipAs={planned ? "done" : "skipped"} message={states[last]}
        primary={proposals.length === 0 ? undefined : { form: formId, label: `Zaplanuj ${dishes(proposals.length)}`, pendingLabel: "Planowanie…", pending }} />
    </>
  );
}

const Cross = () => <StrokeIcon size={18}><path d="M7 7l10 10M17 7 7 17" /></StrokeIcon>;
