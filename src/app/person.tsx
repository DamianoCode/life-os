/** How a household member is shown: initials on a colour that stays the same for that person in every list. */
export type Person = { userId: string; name: string };

export const personColors = 4;

export function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0].charAt(0);
  const last = words.length > 1 ? words[words.length - 1].charAt(0) : "";
  return (first + last).toLocaleUpperCase("pl-PL");
}

/** Colour slot by position among the household's people (members first, then former payers), stable across pages. */
export function personColor(people: readonly Person[], userId: string | null) {
  const index = userId ? people.findIndex((person) => person.userId === userId) : -1;
  return index < 0 ? "none" : String(index % personColors);
}

export function PersonBadge({ people, userId, name, size = "md" }: {
  people: readonly Person[];
  userId: string | null;
  name: string;
  size?: "sm" | "md";
}) {
  return (
    <span className={`person-badge person-badge-${size}`} data-person={personColor(people, userId)} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
