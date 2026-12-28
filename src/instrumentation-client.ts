import { config } from "zod/v4/core";

// Zod checks once whether it may compile validators with `new Function`. The Content Security Policy forbids that and
// reports the attempt as a violation, so the browser goes straight to Zod's plain validators. Runs before any form code.
config({ jitless: true });
