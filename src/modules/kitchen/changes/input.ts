import { z } from "zod";
import { householdIdSchema, shoppingItemInputSchema } from "../validation";
import { changesPerRequest, type SentChange } from "./protocol";

const sent = {
  id: z.uuid(),
  resent: z.boolean().optional(),
  at: z.number().optional(),
};

const checkChangeSchema = z.object({
  ...sent,
  kind: z.literal("check"),
  itemId: z.uuid(),
  checked: z.boolean(),
  seen: z.object({
    name: z.string().min(1).max(120),
    checked: z.boolean(),
    updatedAt: z.iso.datetime(),
    expenseId: z.uuid().nullable(),
    transferred: z.boolean(),
  }),
});

const { name, quantity, unit } = shoppingItemInputSchema.shape;
const addChangeSchema = z.object({ ...sent, kind: z.literal("add"), name, quantity, unit, removed: z.literal(true).optional() });

const changeSchema = z.discriminatedUnion("kind", [checkChangeSchema, addChangeSchema]);

const requestSchema = z.object({
  householdId: householdIdSchema,
  userId: z.string().min(1).max(200),
  changes: z.array(z.looseObject({ id: z.uuid() })).min(1).max(changesPerRequest),
});

export type ParsedChange = { id: string; change: SentChange | null };

/**
 * The envelope is all or nothing, each change is checked on its own: one the server does not understand (`null`) must
 * not keep the others in the queue.
 */
export function parseChangesRequest(body: unknown): { householdId: string; userId: string; changes: ParsedChange[] } | null {
  const request = requestSchema.safeParse(body);
  if (!request.success) return null;
  const { householdId, userId, changes } = request.data;
  return {
    householdId, userId,
    changes: changes.map((entry) => ({ id: entry.id, change: changeSchema.safeParse(entry).data ?? null })),
  };
}
