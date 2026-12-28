import { noteParts } from "@/modules/tasks/details";

/** A note as typed: plain text with its line breaks. Only `https://` addresses become links, opened without access to this page. */
export function TaskNote({ note }: { note: string }) {
  return (
    <p className="task-note">
      {noteParts(note).map(({ text, href }, index) => href
        ? <a key={index} href={href} target="_blank" rel="noopener noreferrer nofollow">{text}</a>
        : <span key={index}>{text}</span>)}
    </p>
  );
}
