import { z } from "zod";
import { pulpitWidgetIds } from "../../app/_pulpit/widget-catalog";

export const dashboardLayoutSchema = z.array(z.enum(pulpitWidgetIds))
  .max(pulpitWidgetIds.length)
  .refine((ids) => new Set(ids).size === ids.length, "Nieprawidłowy układ Pulpitu.");
