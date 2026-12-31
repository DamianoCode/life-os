import { Mark } from "./mark";

/** The app's sign and name on screens outside the frame: login, invitations, errors. */
export function Wordmark() {
  return <span className="wordmark"><Mark /><span>Life OS</span></span>;
}
