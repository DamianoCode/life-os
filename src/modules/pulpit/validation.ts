import { z } from "zod";
import { agendaCardId, cardSize, pulpitCardIds, pulpitWidgetIds } from "../../app/_pulpit/widget-catalog";
import { clampSize, gridColumns, overlaps } from "./grid";

const cell = z.number().int().min(0);

/** A layout from the editor: every card once, "Na dziś" among them, in a size it has, within the grid and on its own cells. */
export const dashboardLayoutSchema = z.array(z.strictObject({ id: z.enum(pulpitCardIds), x: cell, y: cell.max(500), w: cell, h: cell }))
  .max(pulpitCardIds.length)
  .refine((cards) => new Set(cards.map(({ id }) => id)).size === cards.length && cards.some(({ id }) => id === agendaCardId))
  .refine((cards) => cards.every((card) => {
    const { w, h } = clampSize(card, cardSize(card.id));
    return w === card.w && h === card.h && card.x + card.w <= gridColumns;
  }))
  .refine((cards) => cards.every((card, index) => cards.slice(index + 1).every((other) => !overlaps(card, other))));

/** The names ticked in the form for browsers without JavaScript. */
export const chosenCardsSchema = z.array(z.enum(pulpitWidgetIds)).max(pulpitWidgetIds.length)
  .refine((ids) => new Set(ids).size === ids.length);
