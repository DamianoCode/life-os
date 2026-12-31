import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: [
    "./src/db/auth-schema.ts",
    "./src/db/task-schema.ts",
    "./src/db/budget-schema.ts",
    "./src/db/expense-schema.ts",
    "./src/db/savings-schema.ts",
    "./src/db/bill-schema.ts",
    "./src/db/dashboard-schema.ts",
    "./src/db/kitchen-schema.ts",
    "./src/db/price-schema.ts",
    "./src/db/pantry-schema.ts",
    "./src/db/meal-plan-schema.ts",
    "./src/db/cooking-schema.ts",
    "./src/db/calendar-schema.ts",
    "./src/db/notification-schema.ts",
    "./src/db/capture-schema.ts",
    "./src/db/week-review-schema.ts",
  ],
  out: "./drizzle",
  strict: true,
});
