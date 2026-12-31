"use client";

import {
  closestCenter, DndContext, DragOverlay, KeyboardCode, KeyboardSensor, PointerSensor, pointerWithin, TouchSensor,
  useDraggable, useDroppable, useSensor, useSensors,
  type Announcements, type CollisionDetection, type DragEndEvent, type DragMoveEvent, type DragStartEvent,
  type KeyboardCoordinateGetter, type KeyboardSensorProps,
} from "@dnd-kit/core";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useOptimistic, useRef, useState, useTransition, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import {
  addMealPlanEntryAction, deleteMealPlanEntryAction, moveMealPlanEntryAction, updateMealPlanEntryAction,
  type MealPlanFormState,
} from "@/modules/meal-plan/actions";
import { cookEntryHref } from "@/modules/cooking/href";
import { mealSlots, type MealSlot } from "@/modules/meal-plan/vocabulary";
import { prepTimeLabel, servingsLabel } from "../_recipes/recipe-text";
import { FreeDishThumb, RecipeThumb } from "../_recipes/recipe-thumb";
import { StrokeIcon } from "../icons";
import { AddSheet, EntrySheet, filterRecipes, type AddSheetState, type PlanApi } from "./plan-sheet";
import { applyPlanChange, cellEntries, entryTitle, type PlanChange, type PlanEntry, type PlanRecipe } from "./plan-state";
import { recipePanelCookieLine } from "./recipe-panel";
import { cellLabel, dayLabel, dayMonthLabel, dayNumber, shortWeekdayLabel, slotLabels, weekdayLabel } from "./plan-text";

/** What is being dragged. */
type DragItem =
  | { kind: "recipe"; recipe: PlanRecipe; label: string }
  | { kind: "free"; label: string }
  | { kind: "entry"; entry: PlanEntry; label: string };

/** Where a drop lands: an index in the cell without the dragged entry. */
type DropTarget = { day: string; slot: MealSlot; index: number };

type SheetState = { kind: "add"; add: AddSheetState } | { kind: "entry"; id: string; start: "recipe" | "menu" };

const cellId = (day: string, slot: MealSlot) => `cell:${day}:${slot}`;

/** Mouse and pen only: touch goes to the TouchSensor, which waits for a press-and-hold so a swipe still scrolls. */
class MousePointerSensor extends PointerSensor {
  static activators = [{
    eventName: "onPointerDown" as const,
    handler: ({ nativeEvent: event }: ReactPointerEvent) => event.isPrimary && event.button === 0 && event.pointerType !== "touch" &&
      !(event.target instanceof Element && event.target.closest("a, input, textarea, select, button:not([data-drag-handle])")),
  }];
}

/** The keys a keyboard drag acts on: pick up / drop, cancel, and the arrows. */
const dragKeys = new Set<string>([
  KeyboardCode.Space, KeyboardCode.Enter, KeyboardCode.Tab, KeyboardCode.Esc,
  KeyboardCode.Left, KeyboardCode.Right, KeyboardCode.Up, KeyboardCode.Down,
]);

/**
 * dnd-kit's keyboard sensor starts the drag at once (the dish shows as picked up) but listens for keys only from
 * the next task (a `setTimeout`, so the Space that picked it up is not taken for a drop). On a busy page that next
 * task comes 10–30 ms later, and an arrow pressed in between was lost: nothing moved and the page scrolled.
 * This sensor holds the drag keys pressed in that gap and hands them on, in order, once dnd-kit listens.
 */
class PromptKeyboardSensor extends KeyboardSensor {
  constructor(props: KeyboardSensorProps) {
    let finished = false;
    super({
      ...props,
      onEnd: () => { finished = true; props.onEnd(); },
      onCancel: () => { finished = true; props.onCancel(); },
    });
    const document = props.event.target instanceof Node ? props.event.target.ownerDocument : null;
    if (!document) return;
    const held: KeyboardEvent[] = [];
    const hold = (event: Event) => {
      if (event === props.event || !(event instanceof KeyboardEvent) || !dragKeys.has(event.code)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      held.push(event);
    };
    document.addEventListener("keydown", hold);
    // Scheduled after dnd-kit's own timeout (equal delays run in order), so its listener is there by now.
    setTimeout(() => {
      document.removeEventListener("keydown", hold);
      for (const { code, key, shiftKey, altKey, ctrlKey, metaKey } of held) {
        if (finished) return;
        document.dispatchEvent(new KeyboardEvent("keydown", { code, key, shiftKey, altKey, ctrlKey, metaKey, bubbles: true, cancelable: true }));
      }
    });
  }
}

/** Arrow keys jump from cell to cell (not 25px at a time): the nearest cell in that direction. */
const cellCoordinates: KeyboardCoordinateGetter = (event, { context: { collisionRect, droppableRects, droppableContainers } }) => {
  const directions: Record<string, [number, number]> = {
    [KeyboardCode.Right]: [1, 0], [KeyboardCode.Left]: [-1, 0], [KeyboardCode.Down]: [0, 1], [KeyboardCode.Up]: [0, -1],
  };
  const direction = directions[event.code];
  if (!direction || !collisionRect) return undefined;
  event.preventDefault();
  const from = { x: collisionRect.left + collisionRect.width / 2, y: collisionRect.top + collisionRect.height / 2 };
  let best: { x: number; y: number; score: number } | null = null;
  for (const container of droppableContainers.getEnabled()) {
    if (!String(container.id).startsWith("cell:")) continue;
    const rect = droppableRects.get(container.id);
    if (!rect) continue;
    const to = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    const along = (to.x - from.x) * direction[0] + (to.y - from.y) * direction[1];
    if (along <= 4) continue;
    const across = Math.abs((to.x - from.x) * direction[1]) + Math.abs((to.y - from.y) * direction[0]);
    const score = along + across * 3;
    if (!best || score < best.score) best = { x: to.x, y: to.y, score };
  }
  if (!best) return undefined;
  return { x: best.x - collisionRect.width / 2, y: best.y - collisionRect.height / 2 };
};

/** A pointer drags onto the dish under it (to place before or after it) or the cell; the keyboard onto the cell. */
const collide: CollisionDetection = (args) => {
  if (args.pointerCoordinates) {
    const hits = pointerWithin(args);
    const entry = hits.find(({ id }) => String(id).startsWith("entry:") && id !== args.active.id);
    return entry ? [entry] : hits.filter(({ id }) => String(id).startsWith("cell:")).slice(0, 1);
  }
  return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter(({ id }) => String(id).startsWith("cell:")) });
};

function pointerOf(event: DragMoveEvent): { x: number; y: number } | null {
  const start = event.activatorEvent;
  const point = start instanceof MouseEvent ? start
    : typeof TouchEvent !== "undefined" && start instanceof TouchEvent ? start.touches[0] ?? start.changedTouches[0] : null;
  return point ? { x: point.clientX + event.delta.x, y: point.clientY + event.delta.y } : null;
}

const instructions = "Aby podnieść danie, naciśnij spację lub Enter. Strzałkami wybierz dzień i posiłek, " +
  "spacją lub Enterem upuść, Escape anuluje. Na telefonie przytrzymaj danie albo użyj przycisku opcji.";

const failure = "Nie udało się zapisać zmiany. Sprawdź połączenie i spróbuj ponownie.";

/**
 * The week: seven days × four meals. Wide screens see a grid with the recipe panel beside it (narrower ones slide it
 * over the week) and drag dishes around (mouse, touch press-and-hold or keyboard); phones see the days one under another
 * and use the pickers.
 * Every change shows at once (optimistic) and rolls back with a message when the server says no.
 */
export function MealPlanBoard({ householdId, days, today, current, entries, recipes, recipesHref, heading, actions, panelFolded, cookingOpen }: {
  householdId: string;
  days: string[];
  today: string;
  /** This is the week with today in it. */
  current: boolean;
  entries: PlanEntry[];
  recipes: PlanRecipe[];
  recipesHref: string;
  /** Title and week navigation, rendered on the server. */
  heading: ReactNode;
  /** "Do listy zakupów" and the import, rendered on the server. */
  actions: ReactNode;
  /** This device keeps the recipes beside the week folded away. */
  panelFolded: boolean;
  /** The "Ugotowane" sheet is open over the week; a dish's own sheet leads there and gives way to it. */
  cookingOpen: boolean;
}) {
  const [shown, apply] = useOptimistic(entries, applyPlanChange);
  const [error, setError] = useState("");
  // Saves in flight: the week says it is busy, so nothing (a reload, a test) mistakes the optimistic view for saved.
  const [saving, startTransition] = useTransition();
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [active, setActive] = useState<DragItem | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);
  /** An element to focus once it is rendered (in the given cell, for a dish that moved). */
  const [focusTarget, setFocusTarget] = useState<{ id: string; day?: string; slot?: MealSlot } | null>(null);
  const setFocusId = (id: string, place?: { day: string; slot: MealSlot }) => setFocusTarget({ id, ...place });
  const [search, setSearch] = useState("");
  const [folded, setFolded] = useState(panelFolded);
  /** Where the recipes have no column of their own: shown over the week. Not remembered, it covers what one came for. */
  const [panelOver, setPanelOver] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const shownRef = useRef(shown);
  shownRef.current = shown;

  // Focus follows a dish that moved (its old element is gone), and a freshly added one once the server named it.
  useEffect(() => {
    if (!focusTarget) return;
    const target = document.getElementById(focusTarget.id);
    const element = target?.getClientRects().length ? target
      : focusTarget.day ? document.getElementById(`plan-add-day-${focusTarget.day}`) : null;
    const inPlace = !focusTarget.day || element?.closest(`[data-day="${focusTarget.day}"][data-slot="${focusTarget.slot}"]`)
      || element?.id === `plan-add-day-${focusTarget.day}`;
    if (element && inPlace && !document.querySelector("dialog[open]")) {
      element.focus();
      setFocusTarget(null);
    }
  }, [focusTarget, shown, sheet]);

  // `entries` change with every answer of the server, also when the same sheet was asked for again.
  useEffect(() => { if (cookingOpen) setSheet(null); }, [cookingOpen, entries]);

  // Phones: the week starts with today in view. Once per week shown (the board is keyed by week), not on refreshes.
  const scrolled = useRef(false);
  useEffect(() => {
    if (scrolled.current) return;
    scrolled.current = true;
    if (!current || today === days[0]) return;
    const board = document.querySelector(".plan-layout");
    if (!board || board.getBoundingClientRect().width >= 44 * 16) return;
    document.getElementById(`plan-day-${today}`)?.scrollIntoView({ block: "start" });
  }, [current, today, days]);

  const run = useCallback((change: PlanChange, action: (state: MealPlanFormState, form: FormData) => Promise<MealPlanFormState>,
    fields: Record<string, string>, onDone?: (state: MealPlanFormState) => void) => {
    setError("");
    startTransition(async () => {
      apply(change);
      const form = new FormData();
      for (const [key, value] of Object.entries(fields)) form.set(key, value);
      try {
        const result = await action({}, form);
        if (result.error) {
          setError(`${result.error} Zmiana nie została zapisana.`);
          setFocusTarget(null);
        } else onDone?.(result);
      } catch {
        setError(failure);
        setFocusTarget(null);
      }
    });
  }, [apply, startTransition]);

  const api: PlanApi = useMemo(() => ({
    add(dish, day, slot, index) {
      const size = cellEntries(shownRef.current, day, slot).length;
      const at = index ?? size;
      const entry: PlanEntry = {
        id: `nowe-${crypto.randomUUID()}`, day, slot, position: at, recipeId: dish.recipeId, title: dish.title,
        recipeTitle: dish.recipeId ? dish.title : null, photoId: dish.photoId, servings: dish.servings, note: null, onList: false, cooked: false, pending: true,
      };
      run({ type: "add", entry, index: at }, addMealPlanEntryAction, {
        householdId, day, slot, recipeId: dish.recipeId ?? "", title: dish.recipeId ? "" : dish.title,
        servings: String(dish.servings), position: index === undefined ? "" : String(index),
      }, (result) => { if (result.entryId) setFocusId(`plan-entry-menu-${result.entryId}`); });
    },
    move(entry, day, slot, index, focus = "menu") {
      if (focus) setFocusId(`plan-entry-${focus}-${entry.id}`, { day, slot });
      run({ type: "move", id: entry.id, day, slot, index }, moveMealPlanEntryAction,
        { id: entry.id, day, slot, position: String(index) });
    },
    update(entry, change) {
      const fields: Record<string, string> = { id: entry.id, servings: String(change.servings ?? entry.servings) };
      if (change.note !== undefined) fields.note = change.note ?? "";
      if (change.title !== undefined && !entry.recipeId) fields.title = change.title;
      run({ type: "update", id: entry.id, ...change }, updateMealPlanEntryAction, fields);
      setFocusId(`plan-entry-menu-${entry.id}`);
    },
    remove(entry) {
      // Focus goes to the next dish in the cell, else the cell's "+".
      const cell = cellEntries(shownRef.current, entry.day, entry.slot).filter(({ id }) => id !== entry.id);
      const next = cell[Math.min(entry.position, cell.length - 1)];
      setFocusId(next ? `plan-entry-menu-${next.id}` : `plan-add-${entry.day}-${entry.slot}`,
        { day: entry.day, slot: entry.slot });
      run({ type: "delete", id: entry.id }, deleteMealPlanEntryAction, { id: entry.id });
    },
  }), [householdId, run]);

  const sensors = useSensors(
    useSensor(MousePointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(PromptKeyboardSensor, { coordinateGetter: cellCoordinates }),
  );

  function dropTarget(event: DragMoveEvent): DropTarget | null {
    const { over } = event;
    if (!over) return null;
    const data = over.data.current as { day: string; slot: MealSlot; entryId?: string } | undefined;
    if (!data) return null;
    const moving = (event.active.data.current as DragItem | undefined)?.kind === "entry" ? String(event.active.id).slice(6) : null;
    const list = cellEntries(shownRef.current, data.day, data.slot).filter(({ id }) => id !== moving);
    if (!data.entryId) return { day: data.day, slot: data.slot, index: list.length };
    const at = list.findIndex(({ id }) => id === data.entryId);
    const pointer = pointerOf(event);
    const after = pointer ? pointer.y > over.rect.top + over.rect.height / 2 : true;
    return { day: data.day, slot: data.slot, index: at < 0 ? list.length : at + (after ? 1 : 0) };
  }

  function onDragMove(event: DragMoveEvent) {
    const next = dropTarget(event);
    setTarget((current) => current?.day === next?.day && current?.slot === next?.slot && current?.index === next?.index ? current : next);
  }

  function onDragEnd(event: DragEndEvent) {
    const item = event.active.data.current as DragItem | undefined;
    const place = dropTarget(event);
    const keyboard = event.activatorEvent instanceof KeyboardEvent;
    setActive(null);
    setTarget(null);
    // Picked up and put down without moving (Space, Space): nothing changes.
    if (!item || !place || (event.delta.x === 0 && event.delta.y === 0)) return;
    if (item.kind === "recipe") {
      api.add({ recipeId: item.recipe.id, title: item.recipe.title, servings: item.recipe.servings, photoId: item.recipe.photoId }, place.day, place.slot, place.index);
    } else if (item.kind === "free") {
      setSheet({ kind: "add", add: { dish: { kind: "free" }, day: place.day, slot: place.slot, index: place.index } });
    } else {
      const { entry } = item;
      if (entry.day === place.day && entry.slot === place.slot && entry.position === place.index) return;
      api.move(entry, place.day, place.slot, place.index, keyboard ? "handle" : null);
    }
  }

  const announcements: Announcements = {
    onDragStart: ({ active: start }) => `Podniesiono: ${(start.data.current as DragItem).label}.`,
    onDragOver: ({ active: moving, over }) => {
      const label = (moving.data.current as DragItem).label;
      const data = over?.data.current as { day: string; slot: MealSlot } | undefined;
      return data ? `${label}: ${cellLabel(data.day, data.slot).toLowerCase()}.` : `${label} jest poza jadłospisem.`;
    },
    onDragEnd: ({ active: moving, over }) => {
      const label = (moving.data.current as DragItem).label;
      const data = over?.data.current as { day: string; slot: MealSlot } | undefined;
      return data ? `Upuszczono: ${label}, ${cellLabel(data.day, data.slot).toLowerCase()}.` : `${label}: upuszczono poza jadłospisem, nic się nie zmieniło.`;
    },
    onDragCancel: ({ active: moving }) => `Anulowano przenoszenie: ${(moving.data.current as DragItem).label}.`,
  };

  function showPanel(show: boolean) {
    // The style sheet knows whether the panel has room beside the week (a container query).
    const over = panelRef.current && getComputedStyle(panelRef.current).getPropertyValue("--plan-panel-over").trim() === "1";
    if (over) setPanelOver(show);
    else {
      setFolded(!show);
      document.cookie = recipePanelCookieLine(!show, window.location.protocol === "https:");
    }
    setFocusId(show ? "plan-panel-close" : "plan-panel-open");
  }

  const sheetEntry = sheet?.kind === "entry" ? shown.find(({ id }) => id === sheet.id) : undefined;
  const openAdd = (add: Omit<AddSheetState, "day" | "slot"> & Partial<Pick<AddSheetState, "day" | "slot">>) =>
    setSheet({ kind: "add", add: { day: days.includes(today) ? today : days[0], slot: "obiad", ...add } });
  const found = filterRecipes(recipes, search);

  return (
    <div className="plan-layout" data-pause-refresh={active ? "" : undefined} data-dragging={active ? "" : undefined}
      data-panel-folded={folded || undefined} data-panel-over={panelOver || undefined}>
      <header className="plan-header">
        {heading}
        <button type="button" id="plan-panel-open" className="secondary plan-panel-open" aria-expanded={panelOver} aria-controls="plan-recipes"
          onClick={() => showPanel(!panelOver)}>
          <PanelIcon />Przepisy
        </button>
        {actions}
        <button type="button" className="primary plan-add-button" aria-haspopup="dialog" onClick={() => openAdd({ dish: null })}>
          <StrokeIcon size={18}><path d="M12 5v14M5 12h14" /></StrokeIcon>
          <span>Dodaj danie</span>
        </button>
      </header>
      {error && <p role="alert" className="form-error plan-error">{error}</p>}
      <DndContext id="meal-plan" sensors={sensors} collisionDetection={collide}
        accessibility={{ announcements, screenReaderInstructions: { draggable: instructions } }}
        onDragStart={(event: DragStartEvent) => { setError(""); setActive(event.active.data.current as DragItem); }}
        onDragMove={onDragMove} onDragOver={onDragMove} onDragEnd={onDragEnd}
        onDragCancel={() => { setActive(null); setTarget(null); }}>
        <div className="plan-workspace">
          <aside ref={panelRef} id="plan-recipes" className="panel plan-recipes" aria-labelledby="plan-recipes-heading"
            onKeyDown={(event) => {
              // Escape in a search with text clears the text first.
              if (event.key === "Escape" && panelOver && !active && !(event.target instanceof HTMLInputElement && event.target.value)) showPanel(false);
            }}>
            <div className="plan-recipes-heading">
              <h2 id="plan-recipes-heading">Przepisy</h2>
              <Link className="panel-more" href={recipesHref}>Wszystkie ›</Link>
              <button type="button" id="plan-panel-close" className="quiet plan-panel-close" aria-label="Zwiń przepisy" title="Zwiń przepisy"
                onClick={() => showPanel(false)}><PanelIcon /></button>
            </div>
            <label className="plan-search">
              <span className="sr-only">Szukaj w przepisach</span>
              <StrokeIcon size={18}><path d="M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20" /></StrokeIcon>
              <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Szukaj" maxLength={120} autoComplete="off" />
            </label>
            <p className="plan-recipes-hint">Przeciągnij na dzień albo wybierz plus.</p>
            {recipes.length === 0 ? (
              <p className="plan-recipes-empty">Nie ma jeszcze przepisów. <Link href={recipesHref}>Dodaj przepis</Link></p>
            ) : found.length === 0 && <p className="plan-recipes-empty">Nic nie pasuje do „{search.trim()}”.</p>}
            <ul className="plan-recipe-list" aria-label="Przepisy do zaplanowania">
              <RecipeSource item={{ kind: "free", label: "Danie bez przepisu" }} onAdd={() => openAdd({ dish: { kind: "free" } })} />
              {found.map((recipe) => (
                <RecipeSource key={recipe.id} item={{ kind: "recipe", recipe, label: recipe.title }}
                  onAdd={() => openAdd({ dish: { kind: "recipe", recipe } })} />
              ))}
            </ul>
          </aside>
          <div className="plan-week" role="group" aria-label="Tydzień" aria-busy={saving || undefined}>
            {mealSlots.map((slot, row) => (
              <span key={slot} className="plan-slot-label" style={{ "--plan-row": row * 2 + 2 } as CSSProperties} aria-hidden="true">{slotLabels[slot]}</span>
            ))}
            {days.map((day, column) => (
              <section key={day} id={`plan-day-${day}`} className="plan-day" style={{ "--plan-col": column + 1 } as CSSProperties}
                data-today={day === today || undefined} aria-labelledby={`plan-day-${day}-heading`}>
                <h2 id={`plan-day-${day}-heading`} className="plan-day-heading">
                  <span className="plan-day-long">{weekdayLabel(day)}<span className="plan-day-date">, {dayMonthLabel(day)}</span></span>
                  <span className="plan-day-short" aria-hidden="true"><small>{shortWeekdayLabel(day)}</small>{dayNumber(day)}</span>
                  {day === today && <span className="plan-today">dziś</span>}
                </h2>
                <button type="button" className="quiet plan-day-add" id={`plan-add-day-${day}`} aria-haspopup="dialog"
                  aria-label={`Dodaj danie: ${dayLabel(day)}`} onClick={() => openAdd({ dish: null, day })}>
                  <StrokeIcon size={16}><path d="M12 5v14M5 12h14" /></StrokeIcon>Dodaj
                </button>
                {mealSlots.map((slot) => (
                  <PlanCell key={slot} day={day} slot={slot} entries={cellEntries(shown, day, slot)}
                    active={active} target={target?.day === day && target.slot === slot ? target.index : null}
                    onAdd={() => openAdd({ dish: null, day, slot, fromCell: true })}
                    onOpen={(entry, start) => setSheet({ kind: "entry", id: entry.id, start })} />
                ))}
              </section>
            ))}
          </div>
        </div>
        <DragOverlay dropAnimation={null}>
          {active && (
            <div className="plan-overlay">
              <strong>{active.label}</strong>
              {active.kind !== "free" && (
                <small>{servingsLabel(active.kind === "recipe" ? active.recipe.servings : active.entry.servings)}</small>
              )}
            </div>
          )}
        </DragOverlay>
      </DndContext>
      {sheet?.kind === "add" && (
        <AddSheet state={sheet.add} recipes={recipes} days={days} today={today} recipesHref={recipesHref} api={api}
          onClose={() => setSheet(null)} />
      )}
      {sheet?.kind === "entry" && sheetEntry && (
        <EntrySheet key={sheetEntry.id} entry={sheetEntry} cookHref={cookEntryHref(householdId, sheetEntry.day, sheetEntry.id)} start={sheet.start} error={error} entries={shown} days={days} today={today} api={api}
          onClose={() => setSheet(null)} />
      )}
    </div>
  );
}

function RecipeSource({ item, onAdd }: { item: Extract<DragItem, { kind: "recipe" | "free" }>; onAdd: () => void }) {
  const id = item.kind === "recipe" ? `recipe:${item.recipe.id}` : "free";
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id, data: item, attributes: { roleDescription: "przepis do przeciągnięcia" },
  });
  return (
    <li ref={setNodeRef} className="plan-recipe" data-free={item.kind === "free" || undefined} data-dragging={isDragging || undefined} {...listeners}>
      <button type="button" ref={setActivatorNodeRef} className="plan-grip" data-drag-handle {...attributes}
        aria-label={item.kind === "recipe" ? `Przeciągnij przepis: ${item.label}` : "Przeciągnij: danie bez przepisu"}>
        <GripIcon />
      </button>
      {item.kind === "recipe" ? <RecipeThumb photoId={item.recipe.photoId} /> : <FreeDishThumb />}
      <span className="plan-recipe-text">
        <strong>{item.kind === "recipe" ? item.recipe.title : "Bez przepisu…"}</strong>
        <small>{item.kind === "free" ? "wpiszesz nazwę"
          : [servingsLabel(item.recipe.servings), item.recipe.prepMinutes !== null && prepTimeLabel(item.recipe.prepMinutes)].filter(Boolean).join(" · ")}</small>
      </span>
      <button type="button" className="quiet plan-recipe-add" aria-haspopup="dialog" onClick={onAdd}
        aria-label={item.kind === "recipe" ? `Dodaj do…: ${item.label}` : "Dodaj do…: danie bez przepisu"}>
        <StrokeIcon size={20}><path d="M12 5v14M5 12h14" /></StrokeIcon>
      </button>
    </li>
  );
}

function PlanCell({ day, slot, entries, active, target, onAdd, onOpen }: {
  day: string;
  slot: MealSlot;
  entries: PlanEntry[];
  active: DragItem | null;
  /** Where a drop would land in this cell (index without the dragged dish), `null` when not here. */
  target: number | null;
  onAdd: () => void;
  onOpen: OpenEntry;
}) {
  const { setNodeRef } = useDroppable({ id: cellId(day, slot), data: { day, slot } });
  const label = cellLabel(day, slot);
  const movingId = active?.kind === "entry" ? active.entry.id : null;
  let index = 0;
  const marker = <li className="plan-drop-marker" aria-hidden="true" />;
  return (
    <div ref={setNodeRef} className="plan-cell" style={{ "--plan-row": mealSlots.indexOf(slot) * 2 + 3 } as CSSProperties} role="group" aria-label={label} data-slot={slot} data-day={day}
      data-empty={entries.length === 0 || undefined} data-over={target !== null || undefined}>
      <span className="plan-cell-label" aria-hidden="true">{slotLabels[slot]}</span>
      {entries.length > 0 && (
        <ul className="plan-entries">
          {entries.map((entry) => {
            const before = entry.id !== movingId && target === index ? marker : null;
            if (entry.id !== movingId) index++;
            return (
              <EntryCardSlot key={entry.id} before={before} entry={entry} onOpen={onOpen} />
            );
          })}
          {target !== null && target >= index && marker}
        </ul>
      )}
      {entries.length === 0 && target !== null && <ul className="plan-entries">{marker}</ul>}
      <button type="button" id={`plan-add-${day}-${slot}`} className="plan-cell-add" aria-haspopup="dialog" onClick={onAdd}
        aria-label={`Dodaj: ${label.toLowerCase()}`}>
        <StrokeIcon size={16}><path d="M12 5v14M5 12h14" /></StrokeIcon>
        <span>{entries.length === 0 ? slotLabels[slot] : "Dodaj"}</span>
      </button>
    </div>
  );
}

function EntryCardSlot({ before, entry, onOpen }: { before: ReactNode; entry: PlanEntry; onOpen: OpenEntry }) {
  return (
    <>
      {before}
      <EntryCard entry={entry} onOpen={onOpen} />
    </>
  );
}

type OpenEntry = (entry: PlanEntry, start: "recipe" | "menu") => void;

/** A click the browser has its own plans for: a new tab, a new window, a download. */
const forBrowser = (event: ReactMouseEvent) => event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

function EntryCard({ entry, onOpen }: { entry: PlanEntry; onOpen: OpenEntry }) {
  const title = entryTitle(entry);
  const { attributes, listeners, setNodeRef: setDragRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: `entry:${entry.id}`, data: { kind: "entry", entry, label: title } satisfies DragItem, disabled: entry.pending,
    attributes: { roleDescription: "danie do przeciągnięcia" },
  });
  const { setNodeRef: setDropRef } = useDroppable({
    id: `entry:${entry.id}`, data: { day: entry.day, slot: entry.slot, entryId: entry.id }, disabled: isDragging,
  });
  const linkRef = useRef<HTMLAnchorElement>(null);
  // A dish the server has not named yet would leave its open drawer behind, so it waits like its menu does.
  const linked = entry.recipeId !== null && entry.recipeTitle !== null && !entry.pending;
  function openRecipe() {
    // The card itself takes no focus; the drawer gives it back to what had it.
    linkRef.current?.focus({ preventScroll: true });
    onOpen(entry, "recipe");
  }
  return (
    <li ref={(node) => { setDragRef(node); setDropRef(node); }} className="plan-entry" data-entry-id={entry.id}
      data-dragging={isDragging || undefined} data-pending={entry.pending || undefined} data-recipe={linked || undefined} {...listeners}
      // The rest of the card is a bigger target for the title's link; the keyboard has the link itself.
      onClick={(event) => { if (linked && !forBrowser(event) && !(event.target as Element).closest("a, button")) openRecipe(); }}>
      <button type="button" id={`plan-entry-handle-${entry.id}`} ref={setActivatorNodeRef} className="plan-grip" data-drag-handle
        {...attributes} aria-label={`Przeciągnij: ${title}`}>
        <GripIcon />
      </button>
      <RecipeThumb photoId={entry.photoId} />
      <span className="plan-entry-text">
        {linked ? <Link ref={linkRef} href={`/przepisy/${entry.recipeId}`} draggable={false} className="plan-entry-title" prefetch={false}
          onClick={(event) => { if (!forBrowser(event)) { event.preventDefault(); openRecipe(); } }}>{title}</Link>
          : <span className="plan-entry-title">{title}</span>}
        <span className="plan-entry-meta">
          <span>{servingsLabel(entry.servings)}</span>
          {entry.cooked ? <span className="plan-cooked">ugotowane</span> : entry.onList && <span className="plan-on-list">na liście</span>}
        </span>
        {entry.note && <span className="plan-entry-note">{entry.note}</span>}
      </span>
      <button type="button" id={`plan-entry-menu-${entry.id}`} className="plan-entry-menu" aria-haspopup="dialog"
        aria-label={`Opcje: ${title}`} disabled={entry.pending} onClick={() => onOpen(entry, "menu")}>
        <StrokeIcon size={22}><path d="M6 12h.01M12 12h.01M18 12h.01" /></StrokeIcon>
      </button>
    </li>
  );
}

/** A sheet with its left column marked: the recipes beside the week. */
function PanelIcon() {
  return <StrokeIcon size={18}><path d="M5.5 5h13A1.5 1.5 0 0 1 20 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5v-11A1.5 1.5 0 0 1 5.5 5zM10 5v14M6.5 9h1M6.5 12h1" /></StrokeIcon>;
}

function GripIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false" fill="currentColor">
      <circle cx="9" cy="6.5" r="1.4" /><circle cx="15" cy="6.5" r="1.4" /><circle cx="9" cy="12" r="1.4" />
      <circle cx="15" cy="12" r="1.4" /><circle cx="9" cy="17.5" r="1.4" /><circle cx="15" cy="17.5" r="1.4" />
    </svg>
  );
}
