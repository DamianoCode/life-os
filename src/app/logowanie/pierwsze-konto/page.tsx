import { notFound } from "next/navigation";
import { connection } from "next/server";
import { registrationPolicy } from "@/lib/registration";
import { StartLinkForm } from "./start-link-form";

export const metadata = { title: "Pierwsze konto · Life OS" };

export default async function StartLinkPage() {
  // Read at request time: the page exists only while the start list is set.
  await connection();
  if (registrationPolicy().allowList.size === 0) notFound();
  return <StartLinkForm />;
}
