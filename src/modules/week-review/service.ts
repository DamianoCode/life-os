/** The review's own state in the database: who went through which step, who finished it, which dishes nobody wanted. */
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { cache } from "react";
import { asUser, type AppTransaction } from "../../db/database";
import { mealPlanEntries } from "../../db/meal-plan-schema";
import { pantryItems } from "../../db/pantry-schema";
import { recipes, shoppingListItems } from "../../db/kitchen-schema";
import { weekReviewDismissals, weekReviewRejections, weekReviews, weekReviewSteps } from "../../db/week-review-schema";
import { databaseError } from "../tasks/series";
import type { ProposedSlot, Rejection } from "./meals";
import type { ReviewStep, StepStatus } from "./vocabulary";

/** No (longer a) member of the household. */
export class WeekReviewAccessError extends Error {}

/** A household's review, or the person's own without one. `week` is its Monday. */
export type ReviewScope = { userId: string; householdId?: string; week: string };

export type ReviewState = {
  steps: { step: ReviewStep; status: StepStatus; userId: string; at: Date }[];
  finished: { userId: string; at: Date } | null;
  rejections: Rejection[];
};

const asReviewer = <T>(scope: ReviewScope, operation: (tx: AppTransaction) => Promise<T>): Promise<T> =>
  asUser(scope.userId, async (tx) => {
    if (scope.householdId) {
      const { rows } = await tx.execute<{ allowed: boolean }>(sql`select public.is_household_member(${scope.householdId}) as allowed`);
      if (!rows[0]?.allowed) throw new WeekReviewAccessError();
    }
    return operation(tx);
  }).catch((error: unknown) => {
    if (databaseError(error)?.code === "42501") throw new WeekReviewAccessError();
    throw error;
  });

const inScope = ({ userId, householdId, week }: ReviewScope) => and(eq(weekReviews.week, week),
  householdId ? eq(weekReviews.householdId, householdId) : eq(weekReviews.ownerUserId, userId));

/** The review's row, made by whoever changes something first; two at once get the same one. */
async function openReview(tx: AppTransaction, scope: ReviewScope): Promise<string> {
  const owner = scope.householdId ? { householdId: scope.householdId } : { ownerUserId: scope.userId };
  await tx.insert(weekReviews).values({ ...owner, week: scope.week, startedByUserId: scope.userId }).onConflictDoNothing();
  const [review] = await tx.select({ id: weekReviews.id }).from(weekReviews).where(inScope(scope));
  if (!review) throw new WeekReviewAccessError();
  return review.id;
}

/** Reading never starts a review: before the first step there is an empty state. */
export function readReview(scope: ReviewScope): Promise<ReviewState> {
  return asReviewer(scope, async (tx) => {
    const [review] = await tx.select().from(weekReviews).where(inScope(scope));
    if (!review) return { steps: [], finished: null, rejections: [] };
    const steps = await tx.select({ step: weekReviewSteps.step, status: weekReviewSteps.status, userId: weekReviewSteps.userId, at: weekReviewSteps.at })
      .from(weekReviewSteps).where(eq(weekReviewSteps.reviewId, review.id)).orderBy(asc(weekReviewSteps.at));
    const rejections = await tx.select({
      day: weekReviewRejections.day, slot: weekReviewRejections.slot, recipeId: weekReviewRejections.recipeId,
      closed: weekReviewRejections.closed, at: weekReviewRejections.createdAt,
    }).from(weekReviewRejections).where(eq(weekReviewRejections.reviewId, review.id)).orderBy(asc(weekReviewRejections.createdAt));
    return {
      steps, rejections,
      finished: review.finishedAt && review.finishedByUserId ? { userId: review.finishedByUserId, at: review.finishedAt } : null,
    };
  });
}

const signedStep = async (tx: AppTransaction, reviewId: string, userId: string, step: ReviewStep, status: StepStatus) => {
  // The first one to go through a step signs it. A skipped step can still be done, a done one is not skipped any more.
  await tx.insert(weekReviewSteps).values({ reviewId, step, status, userId }).onConflictDoUpdate({
    target: [weekReviewSteps.reviewId, weekReviewSteps.step], set: { status, userId, at: sql`now()` },
    setWhere: sql`${weekReviewSteps.status} = 'skipped' and excluded.status = 'done'`,
  });
};

export const completeStep = (scope: ReviewScope, step: ReviewStep, status: StepStatus): Promise<void> =>
  asReviewer(scope, async (tx) => signedStep(tx, await openReview(tx, scope), scope.userId, step, status));

/** "Gotowe". The first one finishes it; again, or from the other phone, changes nothing. */
export const finishReview = (scope: ReviewScope): Promise<void> => asReviewer(scope, async (tx) => {
  const id = await openReview(tx, scope);
  await signedStep(tx, id, scope.userId, "podsumowanie", "done");
  await tx.update(weekReviews).set({ finishedAt: sql`now()`, finishedByUserId: scope.userId })
    .where(and(eq(weekReviews.id, id), isNull(weekReviews.finishedAt)));
});

type Meal = { day: string; slot: ProposedSlot };

/** "Inne danie" (`closed: false`) and "Usuń": says which dish it was about, so a second tap on the same one is the same tap. */
export const rejectDish = (scope: ReviewScope & { householdId: string }, { day, slot, recipeId, closed }: Meal & { recipeId: string; closed: boolean }): Promise<void> =>
  asReviewer(scope, async (tx) => {
    const reviewId = await openReview(tx, scope);
    const [recipe] = await tx.select({ id: recipes.id }).from(recipes).where(and(eq(recipes.id, recipeId), eq(recipes.householdId, scope.householdId))).for("key share");
    // A deleted recipe is not proposed any more either way.
    if (!recipe) return;
    const insert = tx.insert(weekReviewRejections).values({ reviewId, day, slot, recipeId, closed, createdAt: sql`clock_timestamp()` });
    await (closed ? insert.onConflictDoUpdate({
      target: [weekReviewRejections.reviewId, weekReviewRejections.day, weekReviewRejections.slot, weekReviewRejections.recipeId], set: { closed: true },
    }) : insert.onConflictDoNothing());
  });

/** Proposals for this meal start over. */
export const reopenMeal = (scope: ReviewScope & { householdId: string }, { day, slot }: Meal): Promise<void> => asReviewer(scope, async (tx) => {
  const reviewId = await openReview(tx, scope);
  await tx.delete(weekReviewRejections).where(and(eq(weekReviewRejections.reviewId, reviewId), eq(weekReviewRejections.day, day), eq(weekReviewRejections.slot, slot)));
});

/** "Nie w tym tygodniu": no card and no notification for this person until the next review. */
export const dismissReview = (userId: string, week: string): Promise<void> => asUser(userId, async (tx) => {
  await tx.insert(weekReviewDismissals).values({ userId, week }).onConflictDoUpdate({
    target: weekReviewDismissals.userId, set: { week: sql`greatest(${weekReviewDismissals.week}, excluded.week)` },
  });
});

async function isDismissed(tx: AppTransaction, userId: string, week: string): Promise<boolean> {
  const [row] = await tx.select({ week: weekReviewDismissals.week }).from(weekReviewDismissals).where(eq(weekReviewDismissals.userId, userId));
  return row !== undefined && row.week >= week;
}

export type ReviewInvitation = { started: boolean };

/** Whether to invite the person to this review: not once it is finished or they said not this week. */
export const readInvitation = (scope: ReviewScope): Promise<ReviewInvitation | null> => asReviewer(scope, async (tx) => {
  if (await isDismissed(tx, scope.userId, scope.week)) return null;
  const [review] = await tx.select({ finishedAt: weekReviews.finishedAt }).from(weekReviews).where(inScope(scope));
  return review?.finishedAt ? null : { started: review !== undefined };
});

/**
 * For a notification: the household whose review of the week waits (`householdId: undefined` = the person's own, without a
 * household), or `null` when nothing does.
 */
export const findWaitingReview = (userId: string, week: string): Promise<{ householdId?: string } | null> => asUser(userId, async (tx) => {
  if (await isDismissed(tx, userId, week)) return null;
  const { rows: households } = await tx.execute<{ id: string }>(sql`select id from public.current_household_ids() as id order by id`);
  const finished = await tx.select({ householdId: weekReviews.householdId, ownerUserId: weekReviews.ownerUserId }).from(weekReviews)
    .where(and(eq(weekReviews.week, week), sql`${weekReviews.finishedAt} is not null`));
  if (households.length === 0) return finished.some(({ ownerUserId }) => ownerUserId === userId) ? null : {};
  const waiting = households.find(({ id }) => !finished.some(({ householdId }) => householdId === id));
  return waiting ? { householdId: waiting.id } : null;
}, { accessMode: "read only" });

/** What the kitchen has to work with, without reading it all. */
export const readKitchenFacts = cache((userId: string, householdId: string, from: string, to: string) => asUser(userId, async (tx) => {
  const { rows } = await tx.execute<{ recipes: boolean; dishes: boolean; list: boolean; pantry: boolean }>(sql`select
    exists(select 1 from ${recipes} where ${recipes.householdId} = ${householdId}) as recipes,
    exists(select 1 from ${mealPlanEntries} where ${mealPlanEntries.householdId} = ${householdId} and ${mealPlanEntries.day} between ${from} and ${to}) as dishes,
    exists(select 1 from ${shoppingListItems} where ${shoppingListItems.householdId} = ${householdId}) as list,
    exists(select 1 from ${pantryItems} where ${pantryItems.householdId} = ${householdId}) as pantry`);
  return rows[0];
}, { accessMode: "read only" }));
