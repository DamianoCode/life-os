import type { SearchSource } from "../source";
import { billSource, expenseSource, goalSource } from "./budget";
import { eventSource } from "./events";
import { mealSource } from "./meals";
import { pantrySource } from "./pantry";
import { priceSource } from "./prices";
import { recipeSource } from "./recipes";
import { screenSource } from "./screens";
import { shoppingSource } from "./shopping";
import { taskSource } from "./tasks";

/** Everything the search looks through. How to add a kind: `SearchSource`. */
export const searchSources: readonly SearchSource[] = [
  taskSource, eventSource, recipeSource, mealSource, shoppingSource, priceSource, pantrySource, expenseSource, billSource, goalSource, screenSource,
];
