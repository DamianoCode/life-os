"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { RowLimitError } from "../../db/row-limit";
import { auth } from "../../lib/auth";
import { parseCookForm } from "./cooking-form";
import { recipeCookingHref } from "./href";
import { cook, CookingAccessError, undoCooking, type CookResult } from "./service";
import { cookingIdSchema } from "./validation";

export type CookingState = { error?: string; notice?: string };

async function currentUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  return session.user.id;
}

function revalidateKitchen() {
  for (const path of ["/zapasy", "/zapasy/przeglad", "/jadlospis", "/przepisy", "/przeglad", "/kalendarz", "/"]) revalidatePath(path);
  revalidatePath("/przepisy/[id]", "page");
}

export async function cookAction(_: CookingState, form: FormData): Promise<CookingState> {
  const userId = await currentUserId();
  const input = parseCookForm(form);
  if (!input.success) return { error: "Sprawdź ilości przy zaznaczonych składnikach i jednostki opakowań. Nic nie zeszło z zapasów." };
  const { source } = input.data;

  let result: CookResult;
  try {
    result = await cook(userId, input.data);
  } catch (error) {
    if (error instanceof CookingAccessError) return { error: "To danie jest już niedostępne. Nic nie zeszło z zapasów." };
    if (error instanceof RowLimitError) return { error: error.message };
    throw error;
  }
  if (result.status === "unclear") {
    return { error: `Podaj, ile zeszło, albo odznacz: ${result.names.join(", ")}. Nic nie zeszło z zapasów.` };
  }
  revalidateKitchen();
  if (result.status === "stale") {
    return {
      error: result.what === "recipe" ? "Ktoś zmienił w międzyczasie ten przepis. Nic nie zeszło z zapasów. Sprawdź składniki i zapisz jeszcze raz."
        : "Ktoś zmienił w międzyczasie zapasy. Nic nie zeszło. Sprawdź nowe ilości i zapisz jeszcze raz.",
    };
  }
  // The planned dish shows its cooking at the same address; a recipe has many, so its address names this one.
  if ("recipeId" in source) redirect(recipeCookingHref(source.recipeId, result.id), "replace");
  return result.status === "cooked" ? { notice: "Ktoś już oznaczył to danie jako ugotowane. Drugi raz nic nie zeszło z zapasów." } : {};
}

export async function undoCookingAction(_: CookingState, form: FormData): Promise<CookingState> {
  const userId = await currentUserId();
  const id = cookingIdSchema.safeParse(form.get("id"));
  if (!id.success) return { error: "Tego ugotowania nie ma już w historii." };
  try {
    const undone = await undoCooking(userId, id.data);
    revalidateKitchen();
    return { notice: undone ? "Cofnięto. Składniki wróciły do zapasów." : "To ugotowanie było już cofnięte." };
  } catch (error) {
    if (error instanceof CookingAccessError) return { error: "Tego ugotowania nie ma już w historii." };
    if (error instanceof RowLimitError) return { error: error.message };
    if (error instanceof ZodError) return { error: "Nie cofnięto: łączna ilość produktu w zapasach byłaby za duża." };
    throw error;
  }
}
