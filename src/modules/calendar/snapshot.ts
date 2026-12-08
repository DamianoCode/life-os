import { cache } from "react";
import { listCalendarItems } from "./service";

export const getCalendarSnapshot = cache(listCalendarItems);
