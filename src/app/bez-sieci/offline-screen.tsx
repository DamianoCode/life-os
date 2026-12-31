"use client";

import { useEffect, useState } from "react";
import { Mark } from "../_brand/mark";
import { reloadPage, returnToServer } from "../_offline/return-to-server";
import { readSavedList, type SavedList } from "../_offline/saved-list";
import { AutoRefresh } from "../_shopping/auto-refresh";
import { openedOffline } from "../_shopping/connection";
import { ShoppingList } from "../_shopping/shopping-list";
import { readAtLabel } from "../_shopping/sync-text";
import { Wordmark } from "../_brand/wordmark";

const listHref = ({ householdId }: SavedList) => `/zakupy?dom=${encodeURIComponent(householdId)}`;

/** The saved list on its own address, "Bez połączenia" with a link to it everywhere else. */
export function OfflineScreen() {
  const [opened, setOpened] = useState<{ saved: SavedList | null; onList: boolean } | null>(null);

  useEffect(() => {
    openedOffline();
    void readSavedList().then((saved) => {
      const { pathname, searchParams } = new URL(window.location.href);
      const household = searchParams.get("dom");
      const onList = pathname === "/zakupy" && saved !== null && (!household || household === saved.householdId);
      setOpened({ saved, onList });
    });
  }, []);

  if (opened?.saved && opened.onList) return <OfflineList saved={opened.saved} />;
  return <NoConnection saved={opened?.saved ?? null} ready={opened !== null} />;
}

function NoConnection({ saved, ready }: { saved: SavedList | null; ready: boolean }) {
  return (
    <main className="login-screen offline-screen" data-ready={ready || undefined}>
      <AutoRefresh refresh={returnToServer} />
      <section className="login-panel error-panel">
        <p><Wordmark /></p>
        <h1>Bez połączenia</h1>
        <p>{saved
          ? `Ta strona potrzebuje sieci. Na tym urządzeniu jest zapisana lista zakupów (${saved.householdName}, ${readAtLabel(saved.readAt)}).`
          : "Ta strona potrzebuje sieci. Otworzy się sama, gdy połączenie wróci."}</p>
        <p className="error-actions">
          {saved && <a className="primary" href={listHref(saved)}>Otwórz listę zakupów</a>}
          <a className={saved ? "secondary" : "primary"} href="" onClick={(event) => {
            event.preventDefault();
            reloadPage();
          }}>Spróbuj ponownie</a>
        </p>
      </section>
    </main>
  );
}

function OfflineList({ saved }: { saved: SavedList }) {
  const { userId, householdId, householdName, readAt, items } = saved;
  return (
    <div className="offline-list">
      <header className="shell-topbar">
        {/* A full load on purpose, here and in "Otwórz listę zakupów": the worker answers, or the server does again. */}
        <a className="shell-brand" href="/"><Mark /><span>Life OS</span></a>
      </header>
      <main className="page shopping-page">
        <header className="shopping-header">
          <div className="page-title">
            <h1>Zakupy</h1>
            <p>{householdName} · {readAtLabel(readAt)}</p>
          </div>
        </header>
        <div className="shopping-layout">
          <ShoppingList userId={userId} householdId={householdId} householdName={householdName} items={items} readAt={readAt}
            recipesHref={`/przepisy?dom=${encodeURIComponent(householdId)}`} transferKey="" expense={null} savedOffline openedOffline />
        </div>
      </main>
    </div>
  );
}
