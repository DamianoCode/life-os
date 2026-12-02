import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: ["./src/db/auth-schema.ts", "./src/db/task-schema.ts", "./src/db/budget-schema.ts", "./src/db/expense-schema.ts"],
  out: "./drizzle",
  strict: true,
});
