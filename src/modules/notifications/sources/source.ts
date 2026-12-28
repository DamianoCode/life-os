import type { Message } from "../message";
import type { NotificationSettings } from "../settings-form";

/** Whose notifications and at which moment. Sources read everything as this person. */
export type NoticeContext = { userId: string; now: Date; settings: NotificationSettings };

export type Notice = {
  /** Names this one notification, `<kind>:…`; the same thing at another time is another notification. */
  key: string;
  /** When it should go out; the queue takes it up only from then on. */
  due: Date;
  /** After this it makes no sense any more. */
  expires: Date;
  /** `null`: there is nothing to say after all. Read right before sending. */
  message: () => Message | null | Promise<Message | null>;
};

/**
 * One reason to notify. `find` returns what is due around `now` for the person: the queue leaves out what is not due yet or
 * expired. It is asked again right before each sending, and what it no longer returns is not sent, so everything that
 * takes a notification back (done, moved, deleted, no longer a member) belongs here.
 */
export type NoticeSource = {
  kind: string;
  /** A person set the time, so it comes also in quiet hours, and it wakes the phone. */
  timed: boolean;
  find: (context: NoticeContext) => Promise<Notice[]>;
};
