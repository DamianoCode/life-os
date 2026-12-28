/** The steps in their order; the ids are also the address (`?krok=`) and what the database keeps. */
export const reviewSteps = ["miniony", "tydzien", "jadlospis", "zakupy", "podsumowanie"] as const;
export type ReviewStep = (typeof reviewSteps)[number];
export const stepStatuses = ["done", "skipped"] as const;
export type StepStatus = (typeof stepStatuses)[number];
