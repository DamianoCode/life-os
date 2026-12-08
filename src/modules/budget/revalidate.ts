import { revalidatePath } from "next/cache";

export function revalidateBudget() {
  revalidatePath("/budzet");
  revalidatePath("/kalendarz");
  revalidatePath("/");
}
