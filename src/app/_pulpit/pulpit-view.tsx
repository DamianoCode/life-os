import Link from "next/link";
import type { ReactNode } from "react";
import { todayInWarsaw } from "@/lib/warsaw-date";
import type { PulpitLayout } from "@/modules/pulpit/cards";
import { reviewHref } from "@/modules/week-review/href";
import { CaptureField } from "../_capture/capture-field";
import { ReviewInvitation } from "../_review/review-invitation";
import { TaskAgenda } from "../_tasks/task-agenda";
import { StrokeIcon } from "../icons";
import { CustomizeForm } from "./customize-form";
import { CustomizeLink, PulpitEditing } from "./editing";
import { PulpitBoard } from "./pulpit-board";
import { PulpitHeader } from "./pulpit-header";
import { agendaCardId, type PulpitCardId } from "./widget-catalog";
import { NoHouseholdNote, pulpitWidgetById, type Household } from "./widgets";

/**
 * The Pulpit: greeting, the "Dodaj cokolwiek" field and the cards in the account's own arrangement. Loads everything it
 * shows, so the route only resolves the session, the household and the layout.
 */
export async function PulpitView({ userId, userName, household, households, layout, customize = false }: {
  userId: string;
  userName: string;
  household?: Household;
  households: readonly Household[];
  layout: PulpitLayout;
  /** Start arranging right away (`?dostosuj=1`). */
  customize?: boolean;
}) {
  const today = todayInWarsaw();
  const contents: Partial<Record<PulpitCardId, ReactNode>> = { [agendaCardId]: <TaskAgenda userId={userId} household={household} /> };
  for (const { id } of layout) {
    const widget = id !== agendaCardId && pulpitWidgetById.get(id);
    if (widget && (household || !widget.requiresHousehold)) {
      contents[id] = <widget.Component userId={userId} household={household} today={today} />;
    }
  }
  const customizeHref = household ? `/?dom=${encodeURIComponent(household.id)}&dostosuj=1` : "/?dostosuj=1";

  return (
    <PulpitEditing initially={customize}>
      <div className="pulpit">
        <PulpitHeader userName={userName} today={today} household={household}
          tools={(
            <CustomizeLink id="pulpit-customize" className="quiet pulpit-customize" href={customizeHref}>
              <StrokeIcon size={18}><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></StrokeIcon>Dostosuj
            </CustomizeLink>
          )}>
          {/* The same household as the sheet's: the field and the sheet share one draft. */}
          <CaptureField userId={userId} householdId={(household ?? households[0])?.id} />
        </PulpitHeader>
        <ReviewInvitation userId={userId} householdId={household?.id} today={today} />
        {customize && <CustomizeForm layout={layout} householdId={household?.id} />}
        {layout.length === 1 && (
          <p className="panel side-card pulpit-note pulpit-empty">
            <span>Wszystkie karty są ukryte. Zostaje to, co na dziś.</span>
            <CustomizeLink className="panel-more" href={customizeHref}>Dostosuj Pulpit ›</CustomizeLink>
          </p>
        )}
        {/* One note for all cards of the household instead of a column of identical ones. */}
        {layout.some(({ id }) => !(id in contents)) && <NoHouseholdNote />}
        <PulpitBoard layout={layout} contents={contents} hasHousehold={Boolean(household)} />
        <p className="pulpit-review"><Link className="section-link" href={reviewHref({ householdId: household?.id })}>Przegląd tygodnia</Link></p>
      </div>
    </PulpitEditing>
  );
}
