"use client";

import { useId, useState, type ReactNode } from "react";
import { categoryCodes, categoryLabels, type CategoryCode } from "@/modules/budget/plan";
import { repeatFrequencies, sameRule, type RepeatFrequency } from "@/modules/calendar/recurrence";
import { isShared, marksOf, reminderOf, simpleRepeat, type CaptureCard } from "@/modules/capture/cards";
import type { SaveField } from "@/modules/capture/protocol";
import { captureKinds, needsHousehold, type CaptureField, type CaptureKind, type CapturePerson } from "@/modules/capture/types";
import { ingredientUnits, unitLabels, type IngredientUnit } from "@/modules/kitchen/vocabulary";
import { reminderChoices } from "@/modules/notifications/reminder";
import { pantryLocations, type PackageUnit, type PantryLocation } from "@/modules/pantry/vocabulary";
import { countedInPackages } from "@/modules/kitchen/amounts";
import { everyLabel, repeatSummary } from "../_calendar/repeat-text";
import { ModuleIcon, StrokeIcon, type ModuleId } from "../icons";
import { PackageFields } from "../_pantry/package-fields";
import { pantryLocationLabels } from "../_pantry/pantry-text";
import { ScopeToggle } from "../_tasks/scope-toggle";
import { cardSummary, kindLabels, markLabels } from "./capture-text";

const kindIcons: Record<CaptureKind, ModuleId> = { task: "zadania", event: "kalendarz", shopping: "zakupy", expense: "budzet", pantry: "zapasy" };
const textLabels: Record<CaptureKind, string> = { task: "Nazwa zadania", event: "Tytuł wydarzenia", shopping: "Produkt", expense: "Za co", pantry: "Produkt" };
const textMaxLength: Record<CaptureKind, number> = { task: 160, event: 120, shopping: 120, expense: 160, pantry: 120 };

/**
 * One entry to check: its kind, its name and one line with the rest. The other fields unfold on a tap, and are open from
 * the start when one of them is a guess, is missing or was refused.
 */
export function CaptureCardView({ card, position, total, today, userId, household, people, onChange, onRemove }: {
  card: CaptureCard;
  position: number;
  total: number;
  today: string;
  userId: string;
  household?: { id: string; name: string };
  people: readonly CapturePerson[];
  onChange: (change: Partial<CaptureCard>) => void;
  onRemove: () => void;
}) {
  const id = useId();
  const { kind, problem } = card;
  const marks = marksOf(card);
  const hidden = marks.filter((field) => field !== "kind" && field !== "text" && field !== "amount");
  const [opened, setOpened] = useState(() => hidden.length > 0 || (kind === "expense" && card.source === ""));
  const refusedInside = problem?.field !== undefined && !["text", "amount"].includes(problem.field);
  const open = opened || refusedInside;
  const shared = isShared(card, household !== undefined);
  const problemId = `${id}-problem`;

  const mark = (field: CaptureField) => marks.includes(field) && <span id={`${id}-mark-${field}`} className="receipt-mark">sprawdź</span>;
  const about = (field: SaveField, marked?: CaptureField) => {
    const refused = problem?.field === field;
    return {
      "data-field": field,
      "aria-invalid": refused || undefined,
      "aria-describedby": [refused && problemId, marked && marks.includes(marked) && `${id}-mark-${marked}`].filter(Boolean).join(" ") || undefined,
    };
  };
  const field = (label: string, input: ReactNode, marked?: CaptureField, wide = false) => (
    <label className={wide ? "capture-cell capture-wide" : "capture-cell"}><span>{label}{marked && mark(marked)}</span>{input}</label>
  );

  const dayCell = field(kind === "expense" ? "Dzień zakupu" : "Dzień",
    <input type="date" value={card.day} min="2000-01-01" max={kind === "expense" ? today : "2100-12-31"} {...about("day", "day")}
      onChange={(event) => onChange({ day: event.target.value })} />, "day");
  const timeCell = field(kind === "event" ? "Od" : "Godzina",
    <input type="time" value={card.time} {...about("time", "time")} onChange={(event) => onChange({ time: event.target.value })} />, "time");

  const simple: RepeatFrequency | "" | undefined = card.repeat === null ? ""
    : repeatFrequencies.find((frequency) => sameRule(card.repeat, simpleRepeat(frequency, card.day, today)));
  const repeatCell = field("Powtarzanie", (
    <select value={simple ?? "own"} {...about("repeat", "repeat")}
      onChange={(event) => { if (event.target.value !== "own") onChange({ repeat: simpleRepeat(event.target.value as RepeatFrequency | "", card.day, today) }); }}>
      <option value="">Nie powtarza się</option>
      {simple === undefined && card.repeat && <option value="own">{repeatSummary(card.day || today, card.repeat)}</option>}
      {repeatFrequencies.map((frequency) => <option key={frequency} value={frequency}>{everyLabel(frequency, 1)}</option>)}
    </select>
  ), "repeat");
  const reminder = reminderOf(card);
  const reminderCell = reminder !== undefined && field("Przypomnienie", (
    <select value={reminder} onChange={(event) => onChange({ reminder: Number(event.target.value) })}>
      {reminderChoices.map(({ minutes, label }) => <option key={minutes} value={minutes}>{label}</option>)}
    </select>
  ));
  const quantityInput = (
    <input inputMode="decimal" value={card.quantity} maxLength={12} autoComplete="off" placeholder={kind === "shopping" ? "ilość" : undefined}
      {...about("quantity", "quantity")} onChange={(event) => onChange({ quantity: event.target.value })} />
  );
  const unitSelect = (
    <select value={card.unit} onChange={(event) => onChange({ unit: event.target.value as IngredientUnit | "" })}>
      <option value="">—</option>
      {ingredientUnits.map((unit) => <option key={unit} value={unit}>{unitLabels[unit]}</option>)}
    </select>
  );

  const details: Record<CaptureKind, ReactNode> = {
    task: (
      <>
        {dayCell}{timeCell}{reminderCell}{repeatCell}
        {shared && field("Osoba", (
          <select value={card.personId} {...about("person", "person")} onChange={(event) => onChange({ personId: event.target.value, shared: true })}>
            <option value="">Nieprzypisane</option>
            {people.map((person) => <option key={person.userId} value={person.userId}>{person.name}{person.userId === userId ? " (Ty)" : ""}</option>)}
          </select>
        ), "person")}
      </>
    ),
    event: (
      <>
        {dayCell}{timeCell}
        {field("Do (opcjonalnie)", <input type="time" value={card.endTime} {...about("endTime")} onChange={(event) => onChange({ endTime: event.target.value })} />)}
        {reminderCell}{repeatCell}
      </>
    ),
    // Everything of a shopping item fits beside its name.
    shopping: null,
    expense: (
      <>
        {field("Kto płaci", (
          <select value={card.source} {...about("source")} onChange={(event) => onChange({ source: event.target.value })}>
            <option value="">Wybierz</option>
            {people.map((person) => <option key={person.userId} value={`private:${person.userId}`}>{person.name}{person.userId === userId ? " (Ty)" : ""}, prywatnie</option>)}
            <option value="pool">Ze wspólnej puli</option>
          </select>
        ), undefined, true)}
        {field("Kategoria", (
          <select value={card.category} {...about("category", "category")} onChange={(event) => onChange({ category: event.target.value as CategoryCode })}>
            {categoryCodes.map((code) => <option key={code} value={code}>{categoryLabels[code]}</option>)}
          </select>
        ), "category")}
        {dayCell}
      </>
    ),
    pantry: (
      <>
        {field("Ilość", quantityInput, "quantity")}{field("Jednostka", unitSelect)}
        {countedInPackages(card.unit || null) && (
          <div className="capture-cell capture-wide">
            <PackageFields names={{ quantity: `${id}-package`, unit: `${id}-package-unit` }} product={card.text || undefined}
              value={{ quantity: card.packageQuantity ?? "", unit: card.packageUnit ?? "" }} refusedBy={problem?.field === "package" ? problemId : undefined}
              onChange={({ quantity, unit }) => onChange({ packageQuantity: quantity, packageUnit: unit as PackageUnit | "" })} />
          </div>
        )}
        {field("Miejsce", (
          <select value={card.location} onChange={(event) => onChange({ location: event.target.value as PantryLocation | "" })}>
            <option value="">Dobierz samo</option>
            {pantryLocations.map((place) => <option key={place} value={place}>{pantryLocationLabels[place]}</option>)}
          </select>
        ))}
        {field("Ważne do (opcjonalnie)", <input type="date" value={card.expiresOn} min="2000-01-01" max="2100-12-31" {...about("expiresOn", "expiresOn")}
          onChange={(event) => onChange({ expiresOn: event.target.value })} />, "expiresOn")}
      </>
    ),
  };

  const paid = kind === "expense" && (card.source === "pool" ? "ze wspólnej puli" : people.find(({ userId: person }) => card.source === `private:${person}`)?.name);
  const summary = [cardSummary(card, { today, people, shared }), kind === "expense" && (paid || "wybierz, kto płaci")].filter(Boolean).join(" · ");

  return (
    <li className="capture-card" data-kind={kind} data-problem={problem ? "" : undefined} data-card={card.id}>
      <fieldset>
        <legend className="sr-only">Wpis {position} z {total}: {kindLabels[kind]}</legend>
        <div className="capture-card-head">
          <span className="capture-kind">
            <ModuleIcon module={kindIcons[kind]} size={18} />
            <select aria-label="Rodzaj" value={kind} aria-describedby={marks.includes("kind") ? `${id}-mark-kind` : undefined}
              onChange={(event) => onChange({ kind: event.target.value as CaptureKind })}>
              {captureKinds.map((option) => (
                <option key={option} value={option} disabled={!household && option !== "task" && option !== "event" && option !== kind}>{kindLabels[option]}</option>
              ))}
            </select>
            <StrokeIcon size={14}><path d="m7 10 5 5 5-5" /></StrokeIcon>
          </span>
          {mark("kind")}
          <button type="button" className="quiet capture-remove" aria-label={`Usuń wpis: ${card.text || kindLabels[kind]}`} onClick={onRemove}>
            <StrokeIcon size={18}><path d="M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7M10.5 10.5v5.5M13.5 10.5v5.5" /></StrokeIcon>
          </button>
        </div>
        <div className="capture-main">
          <label className="capture-cell capture-text"><span className="sr-only">{textLabels[kind]}</span>
            <input value={card.text} maxLength={textMaxLength[kind]} autoComplete="off" placeholder={textLabels[kind]} {...about("text", "text")}
              onChange={(event) => onChange({ text: event.target.value })} />
          </label>
          {kind === "expense" && (
            <label className="capture-cell capture-amount"><span className="sr-only">Kwota w PLN</span>
              <input inputMode="decimal" value={card.amount} maxLength={15} autoComplete="off" {...about("amount", "amount")}
                onChange={(event) => onChange({ amount: event.target.value })} />
              <span aria-hidden="true">zł</span>
            </label>
          )}
          {kind === "shopping" && (
            <>
              <label className="capture-cell capture-quantity"><span className="sr-only">Ilość</span>{quantityInput}</label>
              <label className="capture-cell capture-unit"><span className="sr-only">Jednostka</span>{unitSelect}</label>
            </>
          )}
        </div>
        {(marks.includes("text") || marks.includes("amount") || (kind === "shopping" && marks.includes("quantity"))) && (
          <p className="capture-marks">{mark("text")}{mark("amount")}{kind === "shopping" && mark("quantity")}</p>
        )}
        {/* Always in view, not among the folded fields: who sees it is decided before saving, never found out after. */}
        {household && !needsHousehold(kind) && (
          <ScopeToggle name={`${id}-scope`} scope={shared ? "household" : "personal"} householdName={household.name}
            onChange={(scope) => onChange(scope === "household" ? { shared: true } : { shared: false, personId: "" })} />
        )}
        {kind !== "shopping" && <button type="button" className="capture-summary" aria-expanded={open} aria-controls={`${id}-details`} onClick={() => setOpened(!open)}>
          <span>{summary}</span>
          {!open && hidden.length > 0 && <span className="receipt-mark">sprawdź {hidden.map((name) => markLabels[name]).join(", ")}</span>}
          <StrokeIcon size={16}><path d={open ? "m7 14 5-5 5 5" : "m7 10 5 5 5-5"} /></StrokeIcon>
          <span className="sr-only">{open ? "Zwiń szczegóły" : "Popraw szczegóły"}</span>
        </button>}
        <div id={`${id}-details`} className="capture-details" hidden={!open || kind === "shopping"}>{open && details[kind]}</div>
        {problem && <p id={problemId} className="form-error capture-problem">{problem.message}</p>}
      </fieldset>
    </li>
  );
}
