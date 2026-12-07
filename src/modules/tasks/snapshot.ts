import { cache } from "react";
import { listHouseholdPeople, listTasks } from "./service";

export const getTaskSnapshot = cache(async (userId: string, householdId?: string) => {
  const [rows, people] = await Promise.all([
    listTasks(userId, householdId),
    householdId ? listHouseholdPeople(userId, householdId) : Promise.resolve([]),
  ]);
  return { rows, people };
});
