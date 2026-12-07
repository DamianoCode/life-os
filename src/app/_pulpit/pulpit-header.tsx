import type { ReactNode } from "react";
import { firstName, formatPulpitDay, greeting } from "./greeting";

/** "Dzień dobry, Iga" with the day and household underneath; quick actions sit on the right. */
export function PulpitHeader({ userName, today, household, now, tools, children }: {
  userName: string;
  /** Household calendar day, ISO `YYYY-MM-DD`. */
  today: string;
  household?: { id: string; name: string };
  /** The instant the greeting is for; defaults to the time of rendering. */
  now?: Date;
  /** Quiet page tools beside the title ("Dostosuj"); they stay at the top on phones. */
  tools?: ReactNode;
  /** Quick actions. */
  children?: ReactNode;
}) {
  const name = firstName(userName);
  return (
    <header className="pulpit-header">
      <div className="page-title">
        <h1>{greeting(now)}{name && <>, {name}</>}</h1>
        <p><time dateTime={today}>{formatPulpitDay(today)}</time>{household && <> · {household.name}</>}</p>
      </div>
      {tools && <div className="pulpit-tools">{tools}</div>}
      {children && <div className="pulpit-actions">{children}</div>}
    </header>
  );
}
