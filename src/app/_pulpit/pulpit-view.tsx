import { randomUUID } from "node:crypto";
import Link from "next/link";
import type { ReactNode } from "react";
import { todayInWarsaw } from "@/lib/warsaw-date";
import { receiptExtractionEnabled } from "@/modules/budget/receipt/config";
import { getBudgetSnapshot } from "@/modules/budget/snapshot";
import { getTaskSnapshot } from "@/modules/tasks/snapshot";
import { AddTaskSheet } from "../_tasks/add-task-sheet";
import { TaskAgenda } from "../_tasks/task-agenda";
import { ExpenseForm } from "../budzet/expense-form";
import { PulpitConfig } from "./pulpit-config";
import { PulpitHeader } from "./pulpit-header";
import { NoHouseholdNote, pulpitWidgetById, resolveWidgets, type Household } from "./widgets";

/** How many widgets stand beside "Na dziś"; the rest go into a grid under it. */
const sideSlots = 2;

/**
 * The Pulpit: greeting, quick actions, "Na dziś" and the chosen widgets. Loads everything it shows,
 * so the route only resolves the session and the household.
 */
export async function PulpitView({ userId, userName, household, households, widgetIds, configOpen = false }: {
  userId: string;
  userName: string;
  household?: Household;
  households: readonly Household[];
  /** Saved widget list of any shape; defaults apply until settings exist. */
  widgetIds?: unknown;
  /** Open "Dostosuj" on load, e.g. from the empty Pulpit's link without JavaScript. */
  configOpen?: boolean;
}) {
  const today = todayInWarsaw();
  const month = today.slice(0, 7);
  const [people, snapshot] = await Promise.all([
    getTaskSnapshot(userId, household?.id).then(({ people }) => people),
    household ? getBudgetSnapshot(userId, household.id, month, month) : Promise.resolve(null),
  ]);

  const items: { key: string; node: ReactNode }[] = [];
  let noted = false;
  const layout = resolveWidgets(widgetIds);
  for (const id of layout) {
    const widget = pulpitWidgetById.get(id);
    if (!widget) continue;
    if (widget.requiresHousehold && !household) {
      // One note for all budget widgets instead of a column of identical ones.
      if (!noted) items.push({ key: "no-household", node: <NoHouseholdNote /> });
      noted = true;
      continue;
    }
    const { Component } = widget;
    items.push({ key: id, node: <Component userId={userId} household={household} today={today} /> });
  }
  const side = items.slice(0, sideSlots);
  const rest = items.slice(sideSlots);

  return (
    <div className="pulpit">
      <PulpitHeader userName={userName} today={today} household={household}
        tools={<PulpitConfig layout={layout} hasHousehold={households.length > 0} defaultOpen={configOpen} />}>
        <AddTaskSheet key={household?.id ?? "personal"} household={household} people={people} />
        {household && snapshot && (
          <ExpenseForm key={`${userId}:${household.id}:${month}`} householdId={household.id} month={month} today={today}
            requestKey={randomUUID()} payers={snapshot.overview.payers} currentUserId={userId} goals={snapshot.budget.savings}
            availableMinor={snapshot.overview.availableMinor} receiptEnabled={receiptExtractionEnabled()} />
        )}
      </PulpitHeader>
      {layout.length === 0 && (
        <p className="panel side-card pulpit-note pulpit-empty">
          <span>Wszystkie karty są ukryte. Zostaje to, co na dziś.</span>
          <Link className="panel-more" href={household ? `/?dom=${encodeURIComponent(household.id)}&dostosuj=1` : "/?dostosuj=1"}>Dostosuj Pulpit ›</Link>
        </p>
      )}
      {/* Wide screens: "Na dziś" with the remaining widgets under it, the first widgets beside it. Phones: one column in that order. */}
      <div className="pulpit-layout">
        <div className="pulpit-agenda"><TaskAgenda userId={userId} household={household} /></div>
        {side.length > 0 && <div className="pulpit-side">{side.map(({ key, node }) => <div key={key} className="pulpit-widget" data-widget={key}>{node}</div>)}</div>}
        {rest.length > 0 && (
          <div className="pulpit-grid">{rest.map(({ key, node }) => <div key={key} className="pulpit-widget" data-widget={key}>{node}</div>)}</div>
        )}
      </div>
    </div>
  );
}
