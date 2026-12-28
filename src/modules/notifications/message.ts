import { maxContentBytes } from "./encryption";

/** One notification, before it is put into a push message. No amounts of money, ever. */
export type Message = {
  title: string;
  body: string;
  /** Where a tap leads: a path of this app. */
  path: string;
  /** An open task: "Zrobione" completes it, as long as it is still planned for `day`. */
  task?: { id: string; day: string | null };
};

/** "Ukryj treść": nothing about what it is, and no "Zrobione" for something one cannot see. */
export const hiddenMessage = ({ path }: Message): Message => ({ title: "Life OS", body: "Masz przypomnienie.", path });

export const testMessage: Message = { title: "Life OS", body: "Powiadomienia działają na tym urządzeniu.", path: "/konto#powiadomienia" };

/** Cuts to whole characters, with an ellipsis. */
export function shorten(text: string, max: number): string {
  const characters = [...text];
  return characters.length <= max ? text : `${characters.slice(0, max - 1).join("").trimEnd()}…`;
}

/**
 * The content of a push message, in the shape of Declarative Web Push (`web_push: 8030`). iPhones from iOS 18.4 can show it even when
 * the service worker is gone or fails; everywhere else `public/sw.js` reads the same JSON. `lifeOs` is only for our worker.
 * `tag` makes a second copy of the same notification replace the first one instead of appearing next to it.
 */
export function pushContent(message: Message, { tag, userId, origin }: { tag: string; userId: string; origin: string }): string {
  const content = JSON.stringify({
    web_push: 8030,
    notification: {
      title: shorten(message.title, 200), body: shorten(message.body, 600), lang: "pl", tag,
      // Through one address that asks to sign in first when the session has ended.
      navigate: new URL(`/powiadomienia/otworz?cel=${encodeURIComponent(message.path)}`, origin).href,
    },
    lifeOs: { task: message.task ? { ...message.task, userId } : undefined },
  });
  if (Buffer.byteLength(content) > maxContentBytes) throw new RangeError("Push content is too long");
  return content;
}
