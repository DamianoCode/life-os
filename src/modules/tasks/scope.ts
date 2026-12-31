export type TaskScope = "personal" | "household";

/** Who sees a new task until the person chooses: the household, or only them without one and in the "Prywatne" view. */
export const newTaskScope = ({ household, privateView = false }: { household: boolean; privateView?: boolean }): TaskScope =>
  household && !privateView ? "household" : "personal";
