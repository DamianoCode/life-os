"use client";

import {
  DndContext, PointerSensor, TouchSensor, useDraggable, useSensor, useSensors, type DragMoveEvent, type DragStartEvent, type PointerSensorProps,
  type SensorProps,
} from "@dnd-kit/core";
import {
  useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition,
  type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject, type TouchEvent as ReactTouchEvent,
} from "react";
import { flushSync } from "react-dom";
import { saveDashboardLayoutAction } from "@/modules/pulpit/actions";
import {
  automaticLayout, defaultLayout, followPlaces, hideCard, reorderCard, sameLayout, showCard, tabletLayout, type PulpitLayout,
} from "@/modules/pulpit/cards";
import { moveCard, resizeCard, stepCard, type Direction } from "@/modules/pulpit/grid";
import { connectionError } from "../_shopping/use-online-action";
import { StrokeIcon } from "../icons";
import { useEditing } from "./editing";
import { CardSizesContext, type CardSizes } from "./fit-rows";
import { agendaCardId, cardLabel, cardSize, pulpitWidgetCatalog, type PulpitCardId, type PulpitWidgetInfo } from "./widget-catalog";

type Placed = PulpitLayout[number];
/** What is being changed: the place of a card or its size. */
type Grip = { id: PulpitCardId; kind: "move" | "size" };
type Point = { x: number; y: number };

const infoById = new Map<PulpitCardId, PulpitWidgetInfo>(pulpitWidgetCatalog.map((info) => [info.id, info]));
const byOrder = [...pulpitWidgetCatalog].sort((a, b) => a.order - b.order);

const target = (event: Event) => event.target instanceof Element ? event.target : null;
const onGrip = (event: Event) => Boolean(target(event)?.closest("[data-grip]"));

/**
 * dnd-kit tells where a drag ended from its last render. Someone letting go quickly was ahead of it, and the card stayed
 * behind the pointer or did not move at all. So every step is rendered at once.
 */
const prompt = <Props extends SensorProps<object>>(props: Props): Props => ({
  ...props,
  onStart: (coordinates) => flushSync(() => props.onStart(coordinates)),
  onMove: (coordinates) => flushSync(() => props.onMove(coordinates)),
});

/** Mouse and pen anywhere on a card, a finger only on the grips: those do not scroll the page, so the drag starts at once. */
class GripSensor extends PointerSensor {
  constructor(props: PointerSensorProps) { super(prompt(props)); }
  static activators = [{
    eventName: "onPointerDown" as const,
    handler: ({ nativeEvent: event }: ReactPointerEvent) => event.isPrimary && event.button === 0
      && (onGrip(event) || (event.pointerType !== "touch" && !target(event)?.closest("button"))),
  }];
}

/** A finger on the rest of the card: press and hold, so a swipe still scrolls. */
class HoldSensor extends TouchSensor {
  constructor(props: ConstructorParameters<typeof TouchSensor>[0]) { super(prompt(props)); }
  static activators = [{
    eventName: "onTouchStart" as const,
    handler: ({ nativeEvent: event }: ReactTouchEvent) => event.touches.length === 1 && !target(event)?.closest("button"),
  }];
}

const arrows: Record<string, Direction> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };

const instructions = "Spacja albo Enter podnosi kartę, strzałki zmieniają jej miejsce lub rozmiar, spacja albo Enter kończy, Escape cofa.";

/** Slides every card that changed its place from where it was. Not the one under the pointer. */
function useSlide(board: RefObject<HTMLDivElement | null>, held: PulpitCardId | undefined, enabled: boolean) {
  const places = useRef(new Map<Element, Point>());
  useLayoutEffect(() => {
    const before = places.current;
    places.current = new Map();
    if (!enabled) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const card of board.current?.querySelectorAll<HTMLElement>("[data-widget]") ?? []) {
      const now = { x: card.offsetLeft, y: card.offsetTop };
      places.current.set(card, now);
      const old = before.get(card);
      if (still || !old || card.dataset.widget === held || (old.x === now.x && old.y === now.y)) continue;
      card.animate([{ transform: `translate(${old.x - now.x}px, ${old.y - now.y}px)` }, { transform: "none" }], { duration: 180, easing: "cubic-bezier(.16, 1, .3, 1)" });
    }
  });
}

/**
 * The cards of the Pulpit in the account's arrangement, and the editor of that arrangement in the same place.
 *
 * The server renders it whole: places are CSS variables and lists already know how many rows fit, so nothing is measured
 * and nothing jumps. On a wide screen the editor works on the grid itself. On tablets and phones, where the columns are
 * derived, it is a list: the order and which cards are shown.
 */
export function PulpitBoard({ layout, contents, hasHousehold }: {
  layout: PulpitLayout;
  /** Cards rendered on the server. One missing needs a household that is not there. */
  contents: Partial<Record<PulpitCardId, ReactNode>>;
  hasHousehold: boolean;
}) {
  const { editing, setEditing } = useEditing();
  const [draft, setDraft] = useState(layout);
  /** The arrangement as it would be after letting go. */
  const [preview, setPreview] = useState<PulpitLayout | null>(null);
  const [held, setHeld] = useState<Grip & { keys: boolean } | null>(null);
  /** How far the pointer has carried the card, in pixels. */
  const [carried, setCarried] = useState<Point>({ x: 0, y: 0 });
  const [said, setSaid] = useState("");
  const [error, setError] = useState("");
  const [saving, startSaving] = useTransition();
  /** An element to focus once it is there. */
  const [focusId, setFocusId] = useState("");
  const boardRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  /** Pixels per column and row (per row of the list) while a pointer drags. */
  const pitch = useRef<Point & { list: boolean }>({ x: 1, y: 1, list: false });

  const visible = useMemo(() => {
    const ids = layout.map(({ id }) => id).filter((id) => id in contents);
    return ids.length === layout.length ? layout : automaticLayout(ids);
  }, [layout, contents]);
  const tablet = useMemo(() => new Map(tabletLayout(visible).map((card) => [card.id, card])), [visible]);
  const shown = editing ? draft : visible;
  const places = new Map((editing && preview ? preview : shown).map((card, index) => [card.id, { card, index }]));
  const hidden = byOrder.filter(({ id }) => !draft.some((card) => card.id === id));

  const wasEditing = useRef(false);
  useEffect(() => {
    if (editing === wasEditing.current) return;
    wasEditing.current = editing;
    if (editing) {
      setDraft(layout);
      setError("");
      setSaid("");
      panelRef.current?.focus();
    } else document.getElementById("pulpit-customize")?.focus({ preventScroll: true });
  }, [editing, layout]);

  useEffect(() => {
    if (!focusId) return;
    setFocusId("");
    const element = document.getElementById(focusId);
    element?.focus({ preventScroll: true });
    element?.closest("[data-widget]")?.scrollIntoView({ block: "nearest" });
  }, [focusId]);

  useSlide(boardRef, held?.keys ? undefined : held?.id, editing);

  const isList = () => getComputedStyle(boardRef.current!).gridTemplateColumns.split(" ").length === 1;

  function describe(id: PulpitCardId, cards: PulpitLayout, kind: Grip["kind"], list: boolean) {
    const index = cards.findIndex((card) => card.id === id);
    const { x, y, w, h } = cards[index];
    if (list) return `${cardLabel(id)}: pozycja ${index + 1} z ${cards.length}.`;
    return kind === "size" ? `${cardLabel(id)}: szerokość ${w} z 12, wysokość ${h}.` : `${cardLabel(id)}: kolumna ${x + 1} z 12, rząd ${y + 1}.`;
  }

  /** Ends a change: with the arrangement to keep, or without one to go back. */
  function letGo(grip: Grip, kept?: PulpitLayout) {
    const list = isList();
    if (kept && !sameLayout(kept, draft)) setDraft(list ? kept : followPlaces(draft, kept));
    setSaid(kept ? `Upuszczono. ${describe(grip.id, kept, grip.kind, list)}` : `Cofnięto. ${cardLabel(grip.id)} jest tam, gdzie była.`);
    setPreview(null);
    setHeld(null);
    setCarried({ x: 0, y: 0 });
    // The list may have a new order, and an element that moves in the page loses the focus.
    if (kept && held?.keys) setFocusId(`pulpit-${grip.kind}-${grip.id}`);
  }

  function onKey(event: KeyboardEvent, grip: Grip) {
    const holding = held?.keys && held.id === grip.id && held.kind === grip.kind;
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      if (event.repeat) return;
      if (holding) return letGo(grip, preview ?? draft);
      setHeld({ ...grip, keys: true });
      setSaid(`Podniesiono. ${describe(grip.id, draft, grip.kind, isList())}`);
      return;
    }
    if (!holding) return;
    if (event.key === "Escape") {
      event.preventDefault();
      return letGo(grip);
    }
    const direction = arrows[event.key];
    if (!direction) return;
    event.preventDefault();
    const list = isList();
    const cards = preview ?? draft;
    const { card, index } = places.get(grip.id)!;
    const across = direction === "left" ? -1 : direction === "right" ? 1 : 0;
    const down = direction === "up" ? -1 : direction === "down" ? 1 : 0;
    // From the draft, so that growing and shrinking back puts the others where they were.
    const next = list ? reorderCard(cards, grip.id, index + down)
      : grip.kind === "size" ? resizeCard(draft, grip.id, { w: card.w + across, h: card.h + down }, cardSize(grip.id))
      : stepCard(cards, grip.id, direction);
    if (sameLayout(next, cards)) return setSaid(`${cardLabel(grip.id)}: dalej się nie da.`);
    setPreview(next);
    setSaid(describe(grip.id, next, grip.kind, list));
    requestAnimationFrame(() => document.getElementById(`pulpit-card-${grip.id}`)?.scrollIntoView({ block: "nearest" }));
  }

  function onDragStart({ active }: DragStartEvent) {
    const board = boardRef.current!;
    const list = isList();
    const style = getComputedStyle(board);
    const gap = Number.parseFloat(style.rowGap);
    const row = list ? board.querySelector<HTMLElement>("[data-widget]")!.offsetHeight : Number.parseFloat(style.gridAutoRows);
    pitch.current = { x: (board.clientWidth + gap) / 12, y: row + gap, list };
    setHeld({ ...active.data.current as Grip, keys: false });
    setSaid("");
  }

  /** The arrangement after carrying a card, or its corner, by so many pixels. */
  function carry({ id, kind }: Grip, delta: Point) {
    const { x, y, list } = pitch.current;
    const cells = { x: Math.round(delta.x / x), y: Math.round(delta.y / y) };
    const index = draft.findIndex((card) => card.id === id);
    const card = draft[index];
    return list ? reorderCard(draft, id, Math.min(draft.length - 1, Math.max(0, index + cells.y)))
      : kind === "size" ? resizeCard(draft, id, { w: card.w + cells.x, h: card.h + cells.y }, cardSize(id))
      : moveCard(draft, id, { x: card.x + cells.x, y: card.y + cells.y });
  }

  function onDragMove({ active, delta }: DragMoveEvent) {
    const next = carry(active.data.current as Grip, delta);
    setCarried({ x: delta.x, y: delta.y });
    setPreview((current) => current && sameLayout(current, next) ? current : next);
  }

  function show(id: PulpitCardId) {
    setDraft(showCard(draft, id));
    setSaid(`Dodano: ${cardLabel(id)}.`);
    setFocusId(`pulpit-move-${id}`);
  }

  function hide(id: PulpitCardId) {
    setDraft(hideCard(draft, id));
    setSaid(`Ukryto: ${cardLabel(id)}.`);
    setFocusId(`pulpit-show-${id}`);
  }

  function save() {
    if (sameLayout(draft, layout)) return setEditing(false);
    setError("");
    startSaving(async () => {
      const form = new FormData();
      form.set("layout", JSON.stringify(draft));
      const result = await saveDashboardLayoutAction({}, form).catch(() => ({ error: connectionError }));
      // Together with the new page, so the old arrangement does not flash in between.
      startSaving(() => {
        if (result.error) setError(result.error);
        else setEditing(false);
      });
    });
  }

  const sensors = useSensors(
    useSensor(GripSensor, { activationConstraint: { distance: 4 } }),
    useSensor(HoldSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  /** Where the held card is drawn: with the pointer, while the grid already shows where it would land. */
  function offset(card: Placed, index: number): CSSProperties | undefined {
    if (!held || held.keys || held.kind === "size" || held.id !== card.id) return undefined;
    const start = draft.findIndex(({ id }) => id === card.id);
    const { x, y, list } = pitch.current;
    return { translate: list ? `0 ${carried.y - (index - start) * y}px`
      : `${carried.x - (card.x - draft[start].x) * x}px ${carried.y - (card.y - draft[start].y) * y}px` };
  }

  return (
    <div className="pulpit-frame"><div className="pulpit-stage">
      {editing && (
        <section ref={panelRef} className="panel pulpit-panel" tabIndex={-1} aria-labelledby="pulpit-panel-heading">
          <div>
            <h2 id="pulpit-panel-heading">Układ Pulpitu</h2>
            <p className="pulpit-only-wide">Przeciągnij kartę na nowe miejsce albo rozciągnij ją za prawy dolny róg.</p>
            <p className="pulpit-only-list">Przeciągnij karty w kolejności, w jakiej chcesz je widzieć. Rozmiary ustawisz na szerokim ekranie.</p>
          </div>
          <div className="pulpit-panel-tools">
            <button type="button" className="secondary pulpit-only-wide" disabled={saving} onClick={() => {
              setDraft(automaticLayout(draft.map(({ id }) => id)));
              setSaid("Ułożono karty automatycznie.");
            }}>Ułóż automatycznie</button>
            <button type="button" className="quiet" disabled={saving} onClick={() => {
              setDraft(defaultLayout());
              setSaid("Przywrócono domyślne karty. Zapisze je „Gotowe”.");
            }}>Przywróć domyślne</button>
          </div>
        </section>
      )}
      {editing && hidden.length > 0 && (
        <section className="panel pulpit-shelf" aria-labelledby="pulpit-shelf-heading">
          <h2 id="pulpit-shelf-heading">Dodaj kartę</h2>
          <ul>
            {hidden.map(({ id, label, description }) => (
              <li key={id}>
                <button type="button" id={`pulpit-show-${id}`} className="secondary" title={description} disabled={saving} onClick={() => show(id)}>
                  <StrokeIcon size={16}><path d="M12 5v14M5 12h14" /></StrokeIcon>{label}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {/* Nothing to drop onto: the place follows from how far the card was carried. The page shifts only when asked to. */}
      <DndContext id="pulpit" sensors={sensors} autoScroll={{ layoutShiftCompensation: false }}
        accessibility={{ announcements: silent, screenReaderInstructions: { draggable: "" } }}
        onDragStart={onDragStart} onDragMove={onDragMove}
        onDragEnd={({ active, delta }) => { const grip = active.data.current as Grip; letGo(grip, carry(grip, delta)); }}
        onDragCancel={({ active }) => letGo(active.data.current as Grip)}>
        <div ref={boardRef} className="pulpit-board" data-editing={editing || undefined} data-held={held?.kind}>
          {shown.map(({ id }) => {
            const { card, index } = places.get(id) ?? { card: shown.find((item) => item.id === id)!, index: 0 };
            const small = tablet.get(id) ?? { x: 0, y: 0, w: 1, h: card.h };
            return (
              <Card key={id} card={card} index={index} tablet={small} board={boardRef} editing={editing} disabled={saving}
                held={held?.id === id ? held : null} offset={offset(card, index)} onKey={onKey} onHide={hide}
                onBlur={(grip) => { if (held?.keys && held.id === grip.id && held.kind === grip.kind) letGo(grip, preview ?? draft); }}>
                {contents[id] ?? <Placeholder id={id} hasHousehold={hasHousehold} />}
              </Card>
            );
          })}
        </div>
      </DndContext>
      {editing && (
        <div className="review-bar pulpit-bar">
          {error && <p role="alert" className="review-bar-message" data-error="">{error}</p>}
          <div className="review-bar-actions">
            <button type="button" className="quiet" disabled={saving} onClick={() => setEditing(false)}>Anuluj</button>
            <button type="button" className="primary" disabled={saving} onClick={save}>{saving ? "Zapisywanie…" : "Gotowe"}</button>
          </div>
        </div>
      )}
      <p id="pulpit-instructions" hidden>{instructions}</p>
      <p className="sr-only" aria-live="assertive">{said}</p>
    </div></div>
  );
}

/** The board speaks for itself: dnd-kit does not know the grid. */
const silent = { onDragStart: () => undefined, onDragOver: () => undefined, onDragEnd: () => undefined, onDragCancel: () => undefined };

function Card({ card, index, tablet, board, editing, disabled, held, offset, onKey, onBlur, onHide, children }: {
  card: Placed;
  index: number;
  tablet: Omit<Placed, "id">;
  board: RefObject<HTMLDivElement | null>;
  editing: boolean;
  disabled: boolean;
  held: Grip & { keys: boolean } | null;
  offset?: CSSProperties;
  onKey: (event: KeyboardEvent, grip: Grip) => void;
  onBlur: (grip: Grip) => void;
  onHide: (id: PulpitCardId) => void;
  children: ReactNode;
}) {
  const { id, x, y, w, h } = card;
  const label = cardLabel(id);
  const off = !editing || disabled;
  const move = useDraggable({ id: `move:${id}`, data: { id, kind: "move" } satisfies Grip, disabled: off });
  const size = useDraggable({ id: `size:${id}`, data: { id, kind: "size" } satisfies Grip, disabled: off });
  // dnd-kit subtracts from the drag whatever its element moves by meanwhile. A held card moves from cell to cell, so the
  // board, which stays put, stands in for it.
  const { setNodeRef: setMoveNode } = move;
  const { setNodeRef: setSizeNode } = size;
  useEffect(() => {
    setMoveNode(board.current);
    setSizeNode(board.current);
  }, [board, setMoveNode, setSizeNode]);
  const sizes = useMemo<CardSizes>(() => ({ wide: { w, h }, tablet: { w: tablet.w, h: tablet.h } }), [w, h, tablet.w, tablet.h]);
  const style = {
    "--x": x + 1, "--y": y + 1, "--w": w, "--h": h, "--i": index,
    "--tx": tablet.x + 1, "--ty": tablet.y + 1, "--tw": tablet.w, "--th": tablet.h,
  } as CSSProperties;
  const grip = (kind: Grip["kind"]) => ({
    type: "button" as const, id: `pulpit-${kind}-${id}`, "data-grip": "", disabled, "aria-describedby": "pulpit-instructions",
    "aria-pressed": Boolean(held?.keys && held.kind === kind),
    onKeyDown: (event: KeyboardEvent) => onKey(event, { id, kind }), onBlur: () => onBlur({ id, kind }),
  });
  return (
    <div id={`pulpit-card-${id}`} className="pulpit-card" data-widget={id} data-held={held?.kind} style={style}>
      {/* The place it would land in, while the card itself is with the pointer. */}
      {offset && <div className="pulpit-slot" />}
      <div className="pulpit-card-face" style={offset} {...(editing ? move.listeners : undefined)}>
        <CardSizesContext value={sizes}>
          <div className="pulpit-card-content" inert={editing}>{children}</div>
        </CardSizesContext>
        {editing && (
          <div className="pulpit-card-tools" role="group" aria-label={label}>
            <button {...grip("move")} className="pulpit-grip" aria-label={`Przesuń: ${label}`}>
              <svg className="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="currentColor">
                <circle cx="9" cy="6.5" r="1.5" /><circle cx="15" cy="6.5" r="1.5" /><circle cx="9" cy="12" r="1.5" />
                <circle cx="15" cy="12" r="1.5" /><circle cx="9" cy="17.5" r="1.5" /><circle cx="15" cy="17.5" r="1.5" />
              </svg>
            </button>
            <span className="pulpit-card-label">{label}</span>
            {id !== agendaCardId && (
              <button type="button" className="pulpit-hide" disabled={disabled} aria-label={`Ukryj: ${label}`} title="Ukryj" onClick={() => onHide(id)}>
                <StrokeIcon size={18}><path d="M6 6l12 12M18 6 6 18" /></StrokeIcon>
              </button>
            )}
          </div>
        )}
        {editing && (
          <button {...grip("size")} {...size.listeners} className="pulpit-resize pulpit-only-wide" aria-label={`Zmień rozmiar: ${label}`}>
            <StrokeIcon size={18}><path d="M19 9v10H9" /></StrokeIcon>
          </button>
        )}
      </div>
    </div>
  );
}

/** A card added a moment ago: its content comes from the server after saving. */
function Placeholder({ id, hasHousehold }: { id: PulpitCardId; hasHousehold: boolean }) {
  const info = infoById.get(id);
  return (
    <div className="panel side-card pulpit-placeholder">
      <strong>{cardLabel(id)}</strong>
      <p>{info?.description}</p>
      {info?.requiresHousehold && !hasHousehold && <p>Pokaże się, gdy będziesz mieć gospodarstwo.</p>}
    </div>
  );
}
