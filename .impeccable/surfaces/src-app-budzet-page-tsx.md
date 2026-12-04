---
version: 1
slug: "src-app-budzet-page-tsx"
primary_target: "src/app/budzet/page.tsx"
related_targets: ["src/app/page.tsx"]
---

# Surface: Budżet (/budzet) + app shell

Mode: Operate. Audience: two partners running one household, phone daily, desktop for monthly review and planning. Task: see where the month stands, log a purchase fast, understand categories, pool and goals, edit the plan. Constraints: Polish, PLN, existing domain behaviour and tests; app grows into Pulpit, Zadania, Budżet, Przepisy.

## Direction contract

THESIS: The budget is a household control room, not a long form: one month, one glance. Refuses the stacked-sections admin page and the white-sidebar SaaS template.

OWN-WORLD: Deep forest-green shell (sidebar) as the brand field; warm paper canvas; white cards with hairline borders; five category hues (housing teal, bills violet, food olive, transport slate, other plum; ochre stays reserved for the near-limit warning, so bills moved to violet) carried by drawn icons, bars and dots; Schibsted Grotesk with tabular figures; jars for goals.

STORY: Visitor learns what is left and how fast it is going, which categories strain, how much the pool can spend and how goals grow; acts with Dodaj wydatek (drawer/sheet), switches month, opens Wydatki, Cele, Plan.

FIRST VIEWPORT: Desktop 1280: green sidebar left (modules, household); page header with Budżet, ‹ month ›, segmented Przegląd/Wydatki/Cele/Plan, primary Dodaj wydatek top right. Grid: left 2/3 status card (big remaining amount, bar) then category rows; right 1/3 pool card, goals jars, 6-month trend. No scroll at 1280x900. Phone: section bottom bar with center +.

FORM: dense dashboard grid inside a module shell, position 1 of 1 (user-chosen sidebar shell). seed: none (pinned) "Boczny pasek modułów" + "Szkielet + Budżet" + "Zieleń zostaje, charakter mocniej" ("opcja pierwsza, ale nie chcę AI slopa - nie wykorzystuj domyślnych czcionek").

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
