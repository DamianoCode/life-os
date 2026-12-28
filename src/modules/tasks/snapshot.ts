import { cache } from "react";
import { listHouseholdPeople, listTasks } from "./service";

/** What there is still to do, with the people it can be assigned to. Completed tasks: `listCompletedTasks`. */
export const getOpenTaskSnapshot = cache(async (userId: string, householdId?: string) => {
  const [rows, people] = await Promise.all([
    listTasks(userId, householdId, { openOnly: true }),
    householdId ? listHouseholdPeople(userId, householdId) : Promise.resolve([]),
  ]);
  return { rows, people };
});
