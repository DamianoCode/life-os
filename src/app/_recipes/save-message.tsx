import Link from "next/link";
import type { FormState } from "@/modules/kitchen/actions";

/** The answer to a save, with the way out it offers: the recipe saved before, or signing in without leaving this page. */
export function SaveMessage({ state: { error, notice, link } }: { state: FormState }) {
  if (!error && !notice) return null;
  return (
    <p role={error ? "alert" : "status"} className={error ? "form-error" : "form-notice"}>
      {error ?? notice}
      {link && <>{" "}{link.newTab
        ? <a href={link.href} target="_blank" rel="noopener">{link.label}<span className="sr-only"> (otworzy się w nowej karcie)</span></a>
        : <Link href={link.href}>{link.label}</Link>}</>}
    </p>
  );
}
