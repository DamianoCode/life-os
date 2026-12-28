import { OfflineScreen } from "./offline-screen";

export const metadata = { title: "Life OS", robots: { index: false } };
export const viewport = { viewportFit: "cover" };

/**
 * What the service worker opens without a connection, under any address (so its title names none). Saved on the device with its nonce, so it must
 * never hold anything about a person: no session, no search params, no data (docs/rozwoj.md, "Service worker").
 */
export default function OfflinePage() {
  return <OfflineScreen />;
}
