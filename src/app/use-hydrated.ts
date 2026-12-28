import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** `true` once the page runs JavaScript; the server render and a no-JS page get `false`. */
export const useHydrated = () => useSyncExternalStore(subscribe, () => true, () => false);
