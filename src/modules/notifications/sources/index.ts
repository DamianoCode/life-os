import type { NoticeKind } from "../kinds";
import { billReminders } from "./bills";
import { dailyDigest } from "./digest";
import { eventReminders } from "./events";
import { weekReviewInvitation } from "./review";
import type { NoticeSource } from "./source";
import { assignedTasks, taskReminders } from "./tasks";

/** Every reason to notify. To add one: its entry in `kinds.ts`, a `NoticeSource` that reads as the person, and a line here. */
export const noticeSources: readonly (NoticeSource & { kind: NoticeKind })[] = [
  dailyDigest, taskReminders, eventReminders, billReminders, assignedTasks, weekReviewInvitation,
].map((source) => source as NoticeSource & { kind: NoticeKind });
