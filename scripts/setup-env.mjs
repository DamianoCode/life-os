import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const template = await readFile(new URL("../.env.example", import.meta.url), "utf8");
const env = template.replace(/^BETTER_AUTH_SECRET=$/m, `BETTER_AUTH_SECRET=${randomBytes(32).toString("base64url")}`);

try {
  await writeFile(new URL("../.env", import.meta.url), env, { flag: "wx", mode: 0o600 });
  console.log("Utworzono .env.");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log("Plik .env już istnieje.");
}
