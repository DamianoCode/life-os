"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

const EditingContext = createContext<{ editing: boolean; setEditing: (editing: boolean) => void }>({ editing: false, setEditing: () => {} });
export const useEditing = () => useContext(EditingContext);

/**
 * Whether the Pulpit is being arranged. The header's button and the board share it. `initially` comes from the address
 * (`?dostosuj=1`) and takes effect once JavaScript runs: without it that address shows a form instead (customize-form.tsx).
 */
export function PulpitEditing({ initially, children }: { initially: boolean; children: ReactNode }) {
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!initially) return;
    setEditing(true);
    const address = new URL(window.location.href);
    address.searchParams.delete("dostosuj");
    window.history.replaceState(null, "", address);
  }, [initially]);
  const value = useMemo(() => ({ editing, setEditing }), [editing]);
  return <EditingContext value={value}>{children}</EditingContext>;
}

/** Leads to the editor: in place with JavaScript, by address without it. */
export function CustomizeLink({ href, id, className, children }: { href: string; id?: string; className: string; children: ReactNode }) {
  const { editing, setEditing } = useEditing();
  if (editing) return null;
  return (
    <Link id={id} className={className} href={href} prefetch={false} onClick={(event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      setEditing(true);
    }}>{children}</Link>
  );
}
