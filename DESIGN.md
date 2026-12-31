---
name: Life OS
description: "Rytm domu. Leśna zieleń modułów, ciepły papier i białe karty, w których miesiąc domu widać jednym spojrzeniem."
colors:
  primary: "#285446"
  primary-hover: "#1d4539"
  accent-light: "#6f9a86"
  on-accent-muted: "#d8e6df"
  shell: "#1c3a30"
  shell-ink: "#eaf2ec"
  shell-muted: "#a9bfb2"
  shell-hover: "rgb(255 255 255 / .07)"
  shell-active: "rgb(255 255 255 / .12)"
  leaf: "#b9dc8f"
  brand-mark-ink: "#1c3a30"
  brand-mark-accent: "#285446"
  canvas: "#f3f4ef"
  surface: "#ffffff"
  ink: "#1f332b"
  muted: "#55665d"
  line: "#dde3dc"
  control-line: "#7b9183"
  soft: "#e8efe8"
  track: "#e9ece6"
  cat-housing: "#1f6f6b"
  cat-housing-soft: "#dcefed"
  cat-bills: "#6656a8"
  cat-bills-soft: "#ebe8f6"
  cat-food: "#4c7a2a"
  cat-food-soft: "#e7efdc"
  cat-transport: "#3f5f8f"
  cat-transport-soft: "#e3e9f3"
  cat-other: "#87476f"
  cat-other-soft: "#f3e4ee"
  error: "#9f2d2c"
  warn: "#85570f"
  warn-soft: "#f8efdd"
  warn-line: "#e6d2ab"
  slate: "#3c4f6b"
  slate-soft: "#e8ecf3"
  person-0: "#285446"
  person-1: "#3c4f6b"
  person-2: "#8c3f5d"
  person-3: "#5d4a9a"
typography:
  headline:
    fontFamily: "Schibsted Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(1.65rem, 3vw, 2.1rem)"
    fontWeight: 760
    lineHeight: 1.1
    letterSpacing: "-0.03em"
  amount-display:
    fontFamily: "Schibsted Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(2.3rem, 5vw, 3.1rem)"
    fontWeight: 780
    lineHeight: 1.05
    letterSpacing: "-0.035em"
    fontFeature: "\"pnum\""
  figure:
    fontFamily: "Schibsted Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "1.65rem"
    fontWeight: 780
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Schibsted Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "1.13rem"
    fontWeight: 700
    letterSpacing: "-0.01em"
  title-card:
    fontFamily: "Schibsted Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Schibsted Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Schibsted Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "0.9rem"
    fontWeight: 600
  action:
    fontFamily: "Schibsted Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "0.9rem"
    fontWeight: 700
  small:
    fontFamily: "Schibsted Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
  caption:
    fontFamily: "Schibsted Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
  tab-label:
    fontFamily: "Schibsted Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 650
  wordmark:
    fontFamily: "Schibsted Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "1.1rem"
    fontWeight: 780
    letterSpacing: "-0.02em"
rounded:
  control: "8px"
  segment: "9px"
  chip: "10px"
  group: "12px"
  card: "14px"
  sheet: "18px"
  pill: "999px"
spacing:
  control-min-height: "44px"
  row: "0.65rem"
  field-stack: "0.95rem"
  grid-gap: "1rem"
  category-gap: "0.9rem"
  page-block: "clamp(1rem, 2.5vw, 1.75rem)"
  page-inline: "clamp(1rem, 3vw, 2.25rem)"
  page-max: "92rem"
  sidebar-width: "15.5rem"
components:
  app-canvas:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
  shell-sidebar:
    backgroundColor: "{colors.shell}"
    textColor: "{colors.shell-ink}"
    width: "{spacing.sidebar-width}"
    padding: "1rem 0.85rem"
  shell-module:
    textColor: "{colors.shell-muted}"
    rounded: "{rounded.chip}"
    padding: "0.4rem 0.7rem"
    height: "42px"
  shell-module-current:
    backgroundColor: "{colors.shell-active}"
    textColor: "{colors.shell-ink}"
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.surface}"
    typography: "{typography.action}"
    rounded: "{rounded.control}"
    padding: "0.5rem 0.85rem"
    height: "{spacing.control-min-height}"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.primary}"
    typography: "{typography.action}"
    rounded: "{rounded.control}"
    padding: "0.5rem 0.85rem"
    height: "{spacing.control-min-height}"
  button-secondary-hover:
    backgroundColor: "{colors.soft}"
  button-quiet:
    textColor: "{colors.primary}"
    typography: "{typography.action}"
    rounded: "{rounded.control}"
    padding: "0.5rem 0.85rem"
    height: "{spacing.control-min-height}"
  button-quiet-hover:
    backgroundColor: "{colors.soft}"
  button-danger:
    backgroundColor: "{colors.error}"
    textColor: "{colors.surface}"
    typography: "{typography.action}"
    rounded: "{rounded.control}"
    padding: "0.5rem 0.85rem"
    height: "{spacing.control-min-height}"
  field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0.55rem 0.65rem"
    height: "{spacing.control-min-height}"
    width: "100%"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "1.1rem 1.25rem"
  status-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.amount-display}"
    rounded: "{rounded.card}"
    padding: "1.35rem 1.5rem 1.25rem"
  side-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.figure}"
    rounded: "{rounded.card}"
    padding: "1rem 1.15rem"
  side-card-warn:
    backgroundColor: "{colors.warn-soft}"
    textColor: "{colors.warn}"
  month-switcher:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.group}"
    padding: "3px"
  segmented:
    backgroundColor: "{colors.track}"
    rounded: "{rounded.group}"
    padding: "3px"
  segmented-item:
    textColor: "{colors.muted}"
    rounded: "{rounded.segment}"
    padding: "0.3rem 0.65rem"
    height: "40px"
  segmented-item-current:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
  filter-pill:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0.3rem 0.8rem"
    height: "{spacing.control-min-height}"
  filter-pill-current:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.surface}"
  category-chip:
    backgroundColor: "{colors.cat-housing-soft}"
    textColor: "{colors.cat-housing}"
    rounded: "{rounded.chip}"
    size: "2.25rem"
  category-bar:
    backgroundColor: "{colors.track}"
    rounded: "{rounded.pill}"
    height: "0.5rem"
  payer-avatar:
    backgroundColor: "{colors.soft}"
    textColor: "{colors.primary}"
    rounded: "{rounded.pill}"
    size: "2.25rem"
  tabbar-mobile:
    backgroundColor: "{colors.shell}"
    textColor: "{colors.shell-muted}"
    typography: "{typography.tab-label}"
    height: "58px"
  expense-sheet:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.sheet}"
    width: "min(27rem, 100vw)"
  shopping-row:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    height: "60px"
  shopping-check:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.surface}"
    size: "1.6rem"
---

# Design System: Life OS

## Overview

**Creative North Star: "Rytm domu"**

Life OS to sterownia domu, nie formularz administracyjny. Każdy moduł siedzi w tej samej ramie: leśnozielony pasek modułów niesie markę, a po prawej leży ciepły papier z białymi kartami. Miesiąc budżetu ma dać się przeczytać jednym spojrzeniem. Najpierw widać, ile zostało, potem które kategorie są napięte, ile ma pula i jak rosną cele.

Gęstość jest dashboardowa, ale spokojna. Karty mają włosową linię i ledwie widoczny cień otoczenia. Liczby są duże, ciężkie i zawsze opisane słowami. Pięć barw kategorii prowadzi oko przez rysowane ikony, chipy i paski. Głęboka zieleń zostaje kolorem działania i bieżącego wyboru. Na telefonie ten sam świat kurczy się do jednej kolumny, z dolnym paskiem modułów w zasięgu kciuka i jednym „Dodaj” pośrodku.

Typografia to jedna rodzina, Schibsted Grotesk, hostowana lokalnie jako font zmienny. Charakter nadają jej ciężkie wagi (700–780) w tytułach i kwotach. Odrzucamy biały pasek boczny w stylu szablonu SaaS i stronę złożoną z ułożonych w stos sekcji.

**Key Characteristics:**

- Leśnozielona rama modułów, ciepły papier i białe karty z włosową linią.
- Jedna duża kwota na ekranie, wypowiedziana zdaniem („Zostało …”).
- Pięć barw kategorii na rysowanych ikonach, chipach i paskach.
- Jedna rodzina ikon konturowych: siatka 24px, kreska 1.8, zaokrąglone łączenia.
- Szuflada z prawej na desktopie i arkusz od dołu na telefonie dla szybkiego wpisu.

## Colors

Leśna zieleń i ciepły papier, z pięcioma stonowanymi barwami kategorii i ochrą zastrzeżoną dla uwagi.

### Primary

- **Głęboka zieleń** (`primary`): wypełnia przycisk główny, „Dodaj wydatek”, bieżącą pastylkę filtra, pasek stanu miesiąca, bieżący słupek trendu i płyn w słoiku celu. Rysuje też tekst przycisków drugorzędnych i dyskretnych oraz obrys fokusu.
- **Ciemniejsza zieleń akcji** (`primary-hover`): przycisk główny i „Dodaj wydatek” po najechaniu.
- **Jasna zieleń lustra** (`accent-light`): powierzchnia płynu w słoiku celu i częściowe wypełnienie paska pokrycia w „Z tego, co mam” (pełny pasek jest w `primary`).
- **Przygaszona biel na zieleni** (`on-accent-muted`): licznik w bieżącej pastylce filtra.

### Secondary

- **Zieleń lasu** (`shell`): pasek modułów na desktopie, górny pasek, dolny pasek modułów i rozwinięte „Więcej” na telefonie. To pole marki.
- **Biel na lesie** (`shell-ink`) i **Szałwia na lesie** (`shell-muted`): tekst bieżący i spoczynkowy w ramie. Najechanie (`shell-hover`) i bieżący moduł (`shell-active`) to białe przejrzystości na zieleni lasu.
- **Listek** (`leaf`): ikona bieżącego modułu, „Dodaj” w ramie (jedyne wypełnione pole na zieleni lasu), kafel znaku Life OS, awatar gospodarstwa i zaznaczenie tekstu. Znak rysuje dach w zieleni lasu (`brand-mark-ink`) i puls w głębokiej zieleni (`brand-mark-accent`).

### Tertiary

Barwy kategorii budżetu. Każda ma pełną barwę i jej jasny podkład (`-soft`).

- **Morska zieleń** (`cat-housing`): Mieszkanie.
- **Fiolet** (`cat-bills`): Rachunki. Rachunki dostały fiolet, bo ochra należy do ostrzeżeń.
- **Oliwka** (`cat-food`): Żywność.
- **Łupkowy błękit** (`cat-transport`): Transport.
- **Śliwka** (`cat-other`): Pozostałe.

### Neutral

- **Ciepły papier** (`canvas`): tło obszaru roboczego i szkło słoika celu.
- **Biel kart** (`surface`): karty, pola, przełącznik miesiąca, szuflada i arkusz wpisu.
- **Leśny grafit** (`ink`): tekst podstawowy, duże kwoty, znacznik „dziś” i kontur słoika.
- **Zgaszona szarozieleń** (`muted`): daty, podpisy skal, nagłówki dni w księdze i nieaktywne zakładki.
- **Włosowa linia** (`line`): obrys kart, separatory wierszy i rączka arkusza. **Obrys pól** (`control-line`): pola, przycisk drugorzędny i najechanie na karty-linki.
- **Jasna zieleń wyboru** (`soft`): najechanie na akcje, licznik bieżącej zakładki i domyślny awatar płacącego.
- **Tor** (`track`): tło pasków postępu, nieaktywne słupki trendu i tor przełącznika sekcji.
- **Barwy osób** (`person-0` … `person-3`): zieleń, łupek, wiśnia i indygo. Każdy domownik dostaje jedną barwę według kolejności domowników (nazwa, potem identyfikator), a byli domownicy szarą. Plakietka ma białe inicjały (pierwsza litera imienia i nazwiska), więc dwie osoby o tym samym imieniu różnią się kolorem.

### Stany

- **Przygaszona czerwień** (`error`): błędy formularzy, kwota „Ponad limit o …”, nadwyżka na pasku kategorii i produkt po terminie („po terminie 2 dni”).
- **Ochra uwagi** (`warn`, `warn-soft`, `warn-line`): kategoria blisko limitu (od 85%), karta „Planowany niedobór”, kropka przy zakładce Plan, nagłówek „Zaległe” i daty zaległych zadań, termin zapasów w ciągu 3 dni („jutro”, „za 2 dni”), ramka konfliktu przy zapisie partii oraz w formularzu wydatku plakietka „z paragonu — sprawdź” przy polach odczytanych z paragonu i ramka „Sprawdź przed zapisem” z uwagami odczytu.

### Motyw ciemny

Ten sam dom po zmroku: tło to las w nocy, ciepły i zielonkawy, nigdy czerń. To nie są odwrócone kolory. Motyw idzie za systemem, a na ekranie Konto można wybrać „Jasny” albo „Ciemny”. Opis powyżej i wartości w nagłówku tego pliku dotyczą jasnego. Ciemny ma te same role i własne wartości:

| Token | Jasny | Ciemny | Rola |
| --- | --- | --- | --- |
| `canvas` | `#f3f4ef` | `#171e17` | Tło strony i zagłębienia w kartach (formularz edycji w wierszu) |
| `surface` | `#ffffff` | `#1f2920` | Karty i pola |
| `raised` | `#ffffff` | `#273229` | To, co leży nad treścią: arkusze, przyklejone paski zapisu, lista filtrów |
| `segment` | `#ffffff` | `#48594d` | Bieżący segment na torze |
| `soft`, `row-hover` | `#e8efe8`, `#f3f4ef` | `#293e31`, `#273329` | Zaznaczenie i najechanie |
| `track`, `step-idle` | `#e9ece6`, `#d3dad2` | `#333e35`, `#59685d` | Tor paska i czekający krok |
| `line`, `control-line` | `#dde3dc`, `#7b9183` | `#38423a`, `#819587` | Włosowa linia, obrys pól |
| `ink`, `muted` | `#1f332b`, `#55665d` | `#e7e9df`, `#aab7aa` | Tekst |
| `accent`, `accent-hover`, `on-accent` | `#285446`, `#1d4539`, `#ffffff` | `#93c9ab`, `#a6dabd`, `#0d1f16` | Zieleń działania i tekst na niej |
| `accent-light`, `on-accent-muted` | `#6f9a86`, `#d8e6df` | `#6e937e`, `#283e32` | Częściowe wypełnienie, licznik na zieleni |
| `error`, `error-hover`, `on-error` | `#9f2d2c`, `#84211f`, `#ffffff` | `#f5968f`, `#fdb1aa`, `#2a0f0d` | Błędy i „Tak, usuń” |
| `warn`, `warn-soft`, `warn-line` | `#85570f`, `#f8efdd`, `#e6d2ab` | `#e6b96b`, `#3b2e18`, `#6a542f` | Ochra uwagi |
| `shell`, `shell-ink`, `shell-muted`, `leaf`, `on-leaf` | `#1c3a30`, `#eaf2ec`, `#a9bfb2`, `#b9dc8f`, `#1f332b` | `#11291f`, `#e1ebe3`, `#a5b8ab`, `#b0cf84`, `#14241c` | Rama i listek |
| `slate`, `slate-soft` | `#3c4f6b`, `#e8ecf3` | `#aabcd4`, `#2d3845` | Zadania w kalendarzu, zmiana ceny |
| `cat-housing`, `cat-housing-soft` | `#1f6f6b`, `#dcefed` | `#80cac5`, `#1b3d3b` | Mieszkanie |
| `cat-bills`, `cat-bills-soft` | `#6656a8`, `#ebe8f6` | `#b9adec`, `#38324e` | Rachunki |
| `cat-food`, `cat-food-soft` | `#4c7a2a`, `#e7efdc` | `#a6cc80`, `#2f3b22` | Żywność |
| `cat-transport`, `cat-transport-soft` | `#3f5f8f`, `#e3e9f3` | `#97bae7`, `#28384c` | Transport |
| `cat-other`, `cat-other-soft` | `#87476f`, `#f3e4ee` | `#e1a0cb`, `#482c3f` | Pozostałe |
| `person-0`, `person-1`, `person-2`, `person-3`, `on-person` | `#285446`, `#3c4f6b`, `#8c3f5d`, `#5d4a9a`, `#ffffff` | `#93c9ab`, `#a0badb`, `#ea9eb5`, `#b9adec`, `#101a14` | Osoby i inicjały na plakietce |
| `scrim` | `rgb(20 32 27 / .45)` | `rgb(5 9 6 / .62)` | Przyciemnienie pod arkuszem |

- **Głębia to jasność.** Kolejność od dołu: `canvas`, `surface`, `raised`. Cień karty w ciemnym znika, a pod arkuszami tylko zmiękcza krawędź. W jasnym `surface` i `raised` są tą samą bielą, dlatego zawsze wybieraj token po roli, nie po wyglądzie.
- **Zieleń działania jaśnieje, a tekst na niej ciemnieje** (`on-accent`). Nigdy nie pisz `#fff` na zieleni. Tak samo działają `on-error`, `on-person` i `on-leaf`.
- **Barwy kategorii** są jaśniejsze i spokojniejsze, a ich podkłady (`-soft`) to głębokie odcienie tej samej barwy.
- **Rama** jest zielona w obu motywach, w ciemnym głębsza. Przeglądarka i ramka zainstalowanej aplikacji dostają jej kolor (`theme-color`). Znak Life OS, ikony aplikacji i manifest są jedne dla obu motywów.
- **Wydruk** jest zawsze jasny.

**Zasada jednego miejsca.** Każdy kolor pochodzi z bloku tokenów w `globals.css`, zapisany jako `light-dark(dzień, noc)`. Nowy kolor dostaje od razu obie wartości i wiersz w tej tabeli. Wyjątki są dwa: `src/app/_brand/colors.ts` (ikony, manifest i `theme-color` nie widzą zmiennych) i białe tło zmniejszanego zdjęcia w `src/app/_images/draw.ts`. Pilnuje tego `tests/unit/theme-colors.test.ts`.

**Zasada kontrastu.** W obu motywach tekst ma co najmniej 4,5:1, a duży tekst, ikony, obrysy pól i obrys fokusu 3:1. Dotyczy to też `placeholder`, najechania i stanu niedostępnego. Nie wyciszaj tekstu przezroczystością: użyj `muted`. Mierzy to na ekranach `tests/e2e/theme.spec.ts`.

### Named Rules

**Zasada jednej zieleni działania.** Głęboka zieleń oznacza działanie, bieżący wybór albo postęp całości. Barwa kategorii nigdy nie wypełnia przycisku ani tekstu akcji.

**Zasada zastrzeżonej ochry.** Ochra oznacza tylko stan wymagający uwagi i zawsze idzie w parze ze słowem („blisko limitu”, „Planowany niedobór”, „Zaległe”). Żadna kategoria nie dostaje ochry.

**Zasada barwy na swoim miejscu.** Barwa kategorii pojawia się tylko na jej chipie, ikonie i pasku. Zawsze stoi obok nazwy kategorii, nigdy sama.

## Typography

**Display Font:** Schibsted Grotesk (z Segoe UI i system-ui jako zapasowymi)
**Body Font:** Schibsted Grotesk

**Character:** Jedna grotesk o wyraźnym, trochę gazetowym rysunku. Hierarchię budują ciężar (400 / 600–700 / 760–780) i ciasne światło w dużych stopniach, nie druga rodzina.

### Hierarchy

- **Kwota główna** (`amount-display`): kwota w zdaniu „Zostało …” na karcie stanu miesiąca. W stanie przekroczenia ma kolor `error`.
- **Tytuł ekranu** (`headline`): „Budżet”, „Zadania”. Panel logowania używa stałego `2rem`, a nad tytułem ma znak aplikacji z nazwą „Life OS”, jak w ramie.
- **Liczba karty** (`figure`): główna kwota karty bocznej, np. środki puli „na zakupy”. Karty planu i sumy w Celach używają mniejszego kroku tej samej wagi (`1.25–1.35rem`).
- **Tytuł sekcji** (`title`) i **tytuł karty** (`title-card`): nagłówki sekcji i nagłówki wewnątrz kart.
- **Tekst** (`body`): treść, pola i nazwy w wierszach.
- **Etykieta** (`label`) i **akcja** (`action`): etykiety pól nad polem i teksty przycisków.
- **Drobny** (`small`): podpisy, daty, stany kategorii. W Budżecie to najmniejszy stopień treści, także dla skal pasków („276,40 zł z 1300,00 zł”), podpowiedzi kart i pól planu. **Podpis** (`caption`): drobne dopiski w innych modułach.
- **Treść w Kuchni** (Przepisy, Zakupy, Zapasy, Ceny) ma co najmniej `.875rem`, także terminy, nazwy działów i podpowiedzi. Mniejsze są tylko plakietki.
- **Zakładka** (`tab-label`): podpisy dolnego paska na telefonie, liczniki i plakietki „wkrótce”.

### Named Rules

**Zasada cyfr według roli.** Kwoty, które mają się wyrównać w pionie (księga, trend, wiersze kart), składa komponent kwoty: cyfry tabelaryczne i proporcjonalny przecinek dziesiętny. Pojedyncze kwoty w zdaniach i nagłówkach używają cyfr proporcjonalnych. Tabelaryczny przecinek ma szerokość cyfry i rozbija „3702,34”.

**Zasada jednej dużej kwoty.** Na ekranie jest jedna kwota w stopniu `amount-display`. Pozostałe liczby schodzą o stopień niżej.

## Layout

- **Rama.** Od `60rem` siatka ma pasek modułów o szerokości `15.5rem` (przyklejony, na pełną wysokość) i obszar roboczy. Poniżej `60rem` jest przyklejony górny pasek w zieleni lasu z samym znakiem i stały dolny pasek: Pulpit, Kalendarz, Dodaj, Zadania, Zakupy, Więcej. Na desktopie „Dodaj” stoi w pasku modułów pod gospodarstwem. „Więcej” rozwija od dołu panel ze wszystkimi modułami, gospodarstwem i kontem. Na obu szerokościach pierwsza grupa zawiera Pulpit, Kalendarz, Zadania i Budżet. Po większym odstępie podpis „Kuchnia” poprzedza Jadłospis, Zakupy, Zapasy i Przepisy. Znak prowadzi do Pulpitu wybranego gospodarstwa. „Więcej” po rozwinięciu zmienia się w „Zamknij”. Panel stoi na dolnym pasku i przewija się wewnętrznie. Przyciemnione tło nad paskiem przechwytuje dotknięcia. Fokus na zieleni lasu używa koloru `leaf`.
- **Obszar roboczy** ma maksymalnie `92rem`, płynne marginesy (`page-block`, `page-inline`) i odstęp `1rem` między kartami.
- **Nagłówek budżetu:** tytuł, przełącznik miesiąca i „Dodaj wydatek” na prawym końcu zawsze stoją w pierwszym wierszu. Przełącznik sekcji (Przegląd / Wydatki / Opłaty / Cele / Plan) od `78rem` mieści się między nimi, a na węższym ekranie stoi pod tytułem, od lewej. Między `60rem` a `100rem` nagłówek chowa nazwę gospodarstwa i ikony zakładek. Za długa nazwa gospodarstwa kończy się wielokropkiem.
- **Przegląd** od `52rem` ma dwie kolumny (`1.7fr` / min. `17rem`). Lewa to karta stanu miesiąca i kategorie, prawa to pula, plan, cele i trend. Prawa kolumna przykleja się przy wysokości okna od `50rem`. Pierwszy widok na 1280×900 mieści się bez przewijania.
- **Wydatki** od `64rem` mają księgę (`1.6fr`) i przyklejony trend obok.
- **Opłaty** od `100rem` mają dwie równe kolumny: „Stałe opłaty” (do zapłaty) i „Wszystkie opłaty”. Węziej karty stoją jedna pod drugą na całą szerokość.
- **Telefon** (do `51.99rem`): widoczna jest jedna sekcja naraz. Przełącznik sekcji stoi pod przełącznikiem miesiąca, oba na całą szerokość. Podsumowanie planu przykleja się nad paskiem.
- **Zadania** mają nagłówek w jednym wierszu (tytuł z nazwą gospodarstwa, przełącznik Wszystkie / Prywatne / Wspólne i „Dodaj zadanie” na prawym końcu), a pod nim jedną kartę listy (do `60rem` szerokości). Od `84rem` okna karta ma całą szerokość i dwie kolumny z włosową linią: po lewej Zaległe, Dziś, Jutro i Ten tydzień, po prawej Później, Bez terminu i Ukończone, w tej samej kolejności czytania. Gdy po prawej nic by nie stało, zostaje jedna kolumna. Zarządzanie gospodarstwem nie mieszka na Zadaniach, tylko na osobnym ekranie Gospodarstwo. Poniżej `52rem` przełącznik zajmuje całą szerokość. Poniżej `60rem` zamiast „Dodaj zadanie” jest „Dodaj” w dolnym pasku.
- **Pulpit** (`/`) ma nagłówek z powitaniem, datą i gospodarstwem oraz polem „Dodaj cokolwiek” (do `34rem`) na prawym końcu. Pod nim karty stoją na siatce 12 kolumn z wierszami `2rem` i odstępem `1rem`, każda w miejscu i rozmiarze wybranym na koncie. O układzie decyduje szerokość samej siatki, nie okna: od `54rem` jest 12 kolumn, od `40rem` dwie kolumny wyliczone z układu użytkownika, poniżej jedna kolumna z kartami o naturalnej wysokości. Poniżej `52rem` okna pole dodawania stoi pod powitaniem na całą szerokość.
- **Gospodarstwo** (`/gospodarstwo`) leży poza modułami, więc pasek nie podświetla żadnego. Lewa kolumna (`1fr`) to karty Domownicy i Zaproś domownika, prawa (`16–22rem`) to karta Nowe gospodarstwo. Poniżej `52rem` karty układają się w jedną kolumnę.
- **Konto** (`/konto`) też leży poza modułami: karty w jednej kolumnie do `44rem`, a od okna `72rem` w dwóch równych (razem do `80rem`): Dane, Wygląd, Hasło i Urządzenia po lewej, Powiadomienia i Eksport danych po prawej. Kolejność czytania jest w obu układach ta sama. W pasku podświetla się blok konta.
- **Przepisy** (`/przepisy`) mają w pierwszym wierszu, na każdej szerokości, tytuł z nazwą gospodarstwa, a na prawym końcu „Importuj z książki”, „Dodaj z linku” i (od `60rem`) „Dodaj przepis”. Gdzie całe napisy by się nie zmieściły (telefon oraz `60–68rem`), widać „Z książki” i „Z linku”, a czytnik dalej słyszy całość. W drugim wierszu stoją przełącznik widoku i wyszukiwarka (do `36rem`), na telefonie jedno pod drugim. Niżej jest siatka kart przepisów od `19rem` (do `72rem` szerokości). Karta ma z lewej miniaturę `4.5rem`, a bez zdjęcia spokojny kafel (`soft`) z garnkiem w `muted`. Na stronie przepisu (do `88rem`) zdjęcie stoi nad tytułem, a od `52rem` po lewej, nad składnikami, z tytułem nad krokami; bez zdjęcia tytuł stoi przy lewej krawędzi, a po prawej jest niskie przerywane pole „Dodaj zdjęcie”, całe do dotknięcia. W edytorze zdjęcie ma stałe proporcje 4:3: na telefonie na całą szerokość karty, od `52rem` obok pól (do `21rem`). Puste pole ma ten sam kształt. Szczegóły przepisu od `52rem` mają dwie kolumny (2:3): przyklejone składniki (min. `19rem`) i kroki obok. Poniżej `52rem` składniki idą pierwsze, kroki pod nimi. Poniżej `60rem` zamiast „Dodaj przepis” jest „Dodaj” w dolnym pasku. Edytor przepisu to osobna strona (do `60rem`), nie szuflada, bo przepis jest dłuższy niż szybki wpis.
- **Zakupy, Zapasy, Przegląd zapasów i Ceny** wykorzystują całą szerokość obszaru roboczego. Poniżej `68rem` okna to jedna kolumna do `52rem`. Od `68rem` obok listy stoi kolumna boczna (`19rem`, od `76rem` `21rem`), a od `96rem` sama lista ma dwie kolumny. Lista z jednym działem albo miejscem zostaje przy `44rem`. Kolumna boczna ma swoje miejsce od pierwszej pozycji: póki jest pusta, stoi tam wyciszone zdanie („Kupione pozycje będą tutaj.”, „Żaden termin nie kończy się w ciągu 7 dni.”). Wiersz nigdy nie rozciąga się na cały ekran, żeby ilość była blisko nazwy. Działy zostają w całości i w kolejności: najpierw cała lewa kolumna, potem prawa, tak samo dla czytnika i klawiatury. Podział liczą wiersze (`src/app/_shopping/two-columns.ts`), razem z kupionymi i zużytymi, więc odhaczenie, − i +, opustoszały dział ani otwarta edycja nie przesuwają innych wierszy do drugiej kolumny pod kursorem.
- **Jadłospis** (`/jadlospis`) używa więcej szerokości niż inne strony (do `132rem`), z węższymi marginesami bocznymi (`clamp(1rem, 2vw, 1.75rem)`). Nagłówek: tytuł z nazwą gospodarstwa, przełącznik tygodnia (strzałki i zakres dat na torze jak przełącznik miesiąca), „Ten tydzień” (drugorzędny, wyciszony na bieżącym tygodniu), „Do listy zakupów”, import i „Dodaj danie” na prawym końcu. Układ zależy od szerokości obszaru roboczego (zapytanie kontenera, nie okna):
  - od `68rem` (okno około 1390px) siatka tygodnia i obok niej panel przepisów (`19–23rem`, płynnie). Panel można zwinąć ikoną w jego nagłówku; tydzień bierze wtedy całą szerokość, a w nagłówku strony pojawia się „Przepisy”. Wybór pamięta ciasteczko, więc serwer od razu rysuje właściwy układ,
  - od `44rem` do `68rem` (okno od około 1024px) siatka ma całą szerokość, a nagłówek dwa wiersze. „Przepisy” po lewej w drugim wierszu wysuwa panel (`21rem`, `raised`, cień) nad tydzień, pod swoim przyciskiem. Podczas przeciągania panel znika, żeby odsłonić dni,
  - poniżej `44rem` dni stoją jeden pod drugim, bez panelu. Akcja „Dodaj” przy nagłówku dnia otwiera arkusz z ustawioną datą, a puste miejsca docelowe pojawiają się podczas przeciągania.

  Siatka sięga dołu okna (najwyżej `60rem`): zapas wysokości dzielą między siebie same wiersze dań. Panel ma wysokość siatki, najwyżej okna, niezależnie od liczby przepisów, a przewija się jego lista.
- **Rytm.** Wiersze list mają `0.65rem` w pionie, pola formularza `0.95rem` odstępu, a wiersze kategorii `0.9rem`.

## Elevation & Depth

Układ jest hybrydowy. Karty spoczywają na papierze z włosową linią i cieniem otoczenia tak lekkim, że czyta się jako miękka krawędź. Mocniejszy cień dostaje tylko to, co unosi się nad treścią: szuflada, arkusz, menu na telefonie i dolny pasek. Ciemne tło pod szufladą wycisza resztę strony.

### Shadow Vocabulary

- **Karta** (`box-shadow: 0 1px 2px rgb(31 51 43 / .04), 0 4px 14px rgb(31 51 43 / .04)`): każda karta (`--shadow-card`).
- **Bieżąca zakładka** (`box-shadow: 0 1px 3px rgb(31 51 43 / .12)`): wybrany segment przełącznika sekcji.
- **Szuflada** (`box-shadow: -12px 0 40px rgb(20 32 27 / .2)`) i **arkusz** (`box-shadow: 0 -12px 32px rgb(20 32 27 / .18)`): wpis wydatku. Tło pod nimi: `scrim`.
- **Menu ramy** (`box-shadow: 0 14px 30px rgb(20 32 27 / .3)`): rozwinięte menu na telefonie.
- **Dolny pasek** (`box-shadow: 0 -4px 16px rgb(20 32 27 / .12)`).

### Named Rules

**Zasada cienia tylko dla unoszących się.** Karta ma jeden wspólny cień otoczenia. Głębszy cień przysługuje wyłącznie warstwom nad treścią (szuflada, arkusz, menu, dolny pasek). Cienie mają tokeny `--shadow-*`. W motywie ciemnym warstwy rozróżnia jasność powierzchni (patrz „Motyw ciemny”).

## Shapes

Kształty są miękkie i stopniowane według skali elementu. Kontrolki mają `control`. Grupy kontrolek (przełącznik miesiąca, tor sekcji, przełącznik gospodarstwa) mają `group`, a ich elementy wewnętrzne `segment`. Chipy kategorii, pozycje ramy i awatar gospodarstwa mają `chip`. Karty mają `card`, szuflada i arkusz `sheet` od strony treści. Pastylki filtrów, paski postępu, awatary płacących i plakietki są w pełni zaokrąglone (`pill`). Słupki trendu mają zaokrąglony tylko wierzch.

## Components

### Buttons

Pewne, ciężkie w tekście i proste w formie.

- **Shape:** łagodny róg (`control`), wysokość co najmniej `44px`.
- **Primary:** głęboka zieleń z białym tekstem, waga 700. Po najechaniu ciemnieje.
- **Secondary:** biały środek, obrys pól, zielony tekst. Po najechaniu jasna zieleń wyboru.
- **Quiet:** zielony tekst na przezroczystym tle, np. „Wyloguj” i „Anuluj”.
- **Danger:** przygaszona czerwień z białym tekstem. Tylko ostatni krok nieodwracalnej akcji („Tak, usuń”), nigdy pierwszy przycisk.
- **Focus:** obrys `2px` w głębokiej zieleni z odsunięciem `3px`. Niedostępny przycisk podczas zapisu jest lekko przygaszony (`.8`, żeby tekst dalej dało się czytać), a etykieta mówi, co trwa („Zapisywanie…”).

### Chips

- **Chip kategorii:** kwadrat `2.25rem` (`1.75rem` w małym wariancie) z rogiem `chip`, jasnym podkładem kategorii i ikoną w pełnej barwie. Barwa pochodzi z atrybutu kategorii, nie z klasy komponentu.
- **Pastylki filtrów** (Wszystkie / osoba / Wspólna pula): biała pastylka z licznikiem. Bieżąca ma zielone wypełnienie.

### Cards / Containers

- **Corner Style:** `card`.
- **Background:** biel kart. Karta planu w stanie niedoboru ma ochrę uwagi.
- **Shadow Strategy:** cień karty (patrz Elevation & Depth).
- **Border:** włosowa linia `1px`. Karta-link po najechaniu dostaje obrys pól.
- **Internal Padding:** `1.1rem 1.25rem`, karta stanu `1.35rem 1.5rem`, karty boczne `1rem 1.15rem`. Na telefonie `1rem`.
- **Nagłówek karty:** tytuł karty po lewej, a po prawej podsumowanie albo link „Szczegóły ›” w zieleni.

### Inputs / Fields

- **Style:** pełna szerokość, biel, obrys pól, róg `control`, etykieta nad polem. Podpowiedź w polu (`placeholder`) ma kolor `muted`. Wyjątkiem jest duże „0,00” w polu kwoty: ma `control-line`, żeby nie wyglądało na wpisane.
- **Focus:** zielony obrys `2px` z odsunięciem `3px`.
- **Error:** czerwony obrys pola i komunikat pod polem z rolą alertu.
- **Kwota we wpisie:** pole `64px` z liczbą `2rem` / 750 i „zł” przypiętym do prawej.

### Navigation

- **Pasek modułów:** znak Life OS, przełącznik gospodarstwa, moduły z ikonami i konto na dole. Blok konta to link do ekranu Konto (awatar, mały podpis „Konto” i imię), a obok niego jest ciche „Wyloguj”: w pasku bocznym sama ikona z nazwą dla czytnika i w podpowiedzi, w „Więcej” ikona i słowo. Imię nigdy nie jest ucinane, długie się zawija. Podpisy w ramie mają 14 px; 12 px zostaje dla dolnego paska, skrótów klawiszy i plakietek. Rozwinięty przełącznik ma pod listą gospodarstw, za włosową linią, „Ustawienia gospodarstwa” i „Nowe gospodarstwo”. Konto bez gospodarstwa ma w tym miejscu „Utwórz gospodarstwo”: kafel z plusem w kolorze listka w przerywanej ramce. Bieżący moduł ma jaśniejsze tło i ikonę w kolorze listka. Wszystkie moduły (Pulpit, Zadania, Budżet, Przepisy, Jadłospis, Zakupy, Zapasy) są linkami i zachowują wybrane gospodarstwo (`?dom=`).
- **Przełącznik sekcji (desktop):** segmenty na torze. Bieżący segment jest biały z cieniem zakładki i zieloną ikoną. Wydatki mają licznik, Plan ma ochrową kropkę przy niedoborze. „Dodaj wydatek” to osobny przycisk główny (`44px`) poza torem.
- **Przełącznik sekcji (telefon):** ten sam tor bez ikon, segmenty `48px` na całą szerokość, pięć w jednym rzędzie także przy 320 px. Poniżej `24rem` licznik wydatków znika, a poniżej `22.5rem` podpisy mają `.8125rem`.
- **„Dodaj” w ramie:** działanie, nie miejsce. W dolnym pasku stoi pośrodku: plus na kaflu w kolorze listka i podpis. Na desktopie to przycisk w kolorze listka z podpisem skrótu. Na ekranie z własnym paskiem zapisu przenosi się do górnego paska. Poniżej `22.5rem` „Szukaj” jest tam samą lupą, żeby nazwa „Life OS” została w jednej linii. Pasek boczny i górny otwierają zawsze „Dodaj cokolwiek”.
- **„Dodaj” na telefonie to jedyny przycisk dodawania.** Poniżej `60rem` nie ma pływających przycisków ani „Dodaj…” w nagłówkach Zadań, Budżetu i Przepisów. „Dodaj” w dolnym pasku otwiera formularz modułu na ekranie: zadanie, wydatek (z każdej zakładki) albo nowy przepis. Gdzie indziej, i gdy dodać się nie da (przyszły miesiąc, brak gospodarstwa), otwiera „Dodaj cokolwiek”. Podpis zostaje ten sam, a nazwa dla czytnika mówi, co się otworzy („Dodaj wydatek, wróć do szkicu”). Pod nagłówkiem formularza stoi wyciszone „Kilka rzeczy naraz? Dodaj cokolwiek”; od `60rem` go nie ma. Po zamknięciu fokus wraca na pasek. Bez JavaScriptu przyciski zostają w nagłówkach.
- **Dolny pasek (telefon):** sześć pól w zieleni lasu, ikona `24px` i podpis. Bieżące pole ma ikonę w kolorze listka, jasny podpis i kreskę listka przy górnej krawędzi. Gdy bieżący ekran jest tylko w „Więcej”, tak samo zaznaczone jest „Więcej”. Podpis rośnie z tekstem użytkownika tylko do szerokości pola (`min(.75rem, 3.25vw)`). Bez liczników.
- **Zasada jednego paska:** u dołu jest najwyżej jeden pasek na całą szerokość. Ekran z własnym paskiem zapisu pokazuje go zamiast nawigacji. Arkusz zakrywa pasek. Komunikaty, które pływają (np. stan zapisu listy zakupów), stoją `1rem` nad paskiem, a ostatni wiersz treści zawsze przewija się ponad nie.
- **Przełącznik miesiąca:** strzałki poprzedni / następny (`44px`) i nazwa miesiąca („grudzień 2026”) ze strzałką w dół. Nazwa rozwija własną listę: rok ze strzałkami i dwanaście miesięcy w trzech kolumnach, pola po `44px`. Otwarty miesiąc jest wypełniony zielenią działania, bieżący ma obrys. Na telefonie lista ma szerokość przełącznika. Escape i dotknięcie obok ją zamykają, a po wyborze fokus wraca na nazwę miesiąca. To linki w `<details>`, bo `type="month"` w Safari na komputerze i w Firefoksie jest zwykłym polem „2026-12”.

### Karta stanu miesiąca

Kwota główna ma podpis „Do limitu miesiąca” lub „Ponad limit o”. Pod nią osobny wiersz „Dostępne we wspólnej puli” pokazuje środki na zakupy. Następnie liczba dni i kwota na dzień, pasek wydatków netto ze znacznikiem „dziś” oraz skala. „Edytuj plan” stoi w linii z lewą krawędzią treści karty i nie rusza się, gdy otwiera się szuflada wydatku.

### Wiersz kategorii

Chip kategorii, nazwa i stan słowami („zostało …”, „blisko limitu”, „limit wykorzystany”, „ponad limit o …”), pasek w barwie kategorii i skala „wydano z limitu”. Blisko limitu pasek i stan przechodzą w ochrę. Przy przekroczeniu pasek dzieli się na część w limicie i czerwoną nadwyżkę.

### Wiersz księgi

Wpisy są pogrupowane po dniach z sumą dnia. Wiersz ma chip kategorii z małym awatarem płacącego w rogu, opis, kwotę i strzałkę rozwinięcia (obrót 160 ms). Wspólna pula ma odwrócony awatar (grafit z białą ikoną domu). Rozwinięcie zawiera zwrot i anulowanie. Anulowana kwota jest przekreślona i przygaszona. Płacący jest plakietką osoby (inicjały na barwie osoby) w rogu chipa kategorii. Ta sama plakietka stoi w filtrze „Kto zapłacił”, który rozróżnia osoby po identyfikatorze, nie po imieniu.

### Stałe opłaty

Zakładka „Opłaty” jest osobną sekcją, bo ma dwie listy i własny przycisk główny, a Kalendarz i Pulpit prowadzą prosto do wiersza. W Przeglądzie stoi tylko karta z sumą.

- **Suma:** „W tym miesiącu zostało do zapłaty” i kwota w skali `figure`. „ok.” przed kwotą oznacza szacunki. Zaległości z wcześniejszych miesięcy pod spodem, w ochrze.
- **Wiersz terminu:** chip kategorii, nazwa, wyciszony termin i płatnik, kwota wagą 650 po prawej (poniżej `24rem` pod nazwą, żeby długa nazwa miała całą szerokość). „po terminie” w ochrze, słowem. Pod spodem „Zapłacone” (główny) i „Więcej” (cichy); od `52rem` w tym samym wierszu po prawej.
- **Wiersz opłaty** („Wszystkie opłaty”): chip, nazwa, rytm i kwota, pod spodem następny termin i historia. „Zmień” i „Zakończ” (ciche) od `52rem` stoją w pierwszym wierszu za kwotą, węziej na dole.
- **Po zapłaceniu** wiersz zostaje na miejscu: ptaszek na `soft` zamiast chipa, tekst wyciszony, a pod nim pas `soft` z potwierdzeniem i „Cofnij”. Fokus przechodzi na potwierdzenie. Lista nie przeskakuje pod palcem.
- **Arkusze** to ta sama szuflada co wpis wydatku. „Więcej” ma do trzech części pod włosowymi liniami: „Zapłać inaczej”, „Wydatek jest już w Budżecie”, „Bez płacenia”. Źródło płatności to jedna lista (pula, osoby, cele), więc działa bez JavaScriptu.

### Cele i słoiki

Cel to słoik SVG: szkło w kolorze papieru, płyn w głębokiej zieleni, lustro w jasnej zieleni, kontur w grafiku i kreski progów 25/50/75%. Słoik raz podnosi poziom przy wejściu (900 ms, `cubic-bezier(.16, 1, .3, 1)`), bez ruchu przy `prefers-reduced-motion`. Na przeglądzie trzy małe słoiki stoją w rzędzie z procentem i nazwą.

### Dodaj cokolwiek

Ta sama szuflada i arkusz co w Jadłospisie (natywny `<dialog>`, do `32rem`), na telefonie stoi na klawiaturze ekranowej. Trzy widoki, każdy z tytułem, który dostaje fokus: „Dodaj”, „Sprawdź 5 wpisów”, „Zapisano 5 wpisów”.

- **Pisanie:** jedno pole, „Dalej” na całą szerokość, dwa zdania pomocy i ciche linki do pełnych formularzy.
- **Karta wpisu:** nie ramka w ramce, tylko wiersze rozdzielone włosową linią. Góra: rodzaj jako cichy wybór z ikoną modułu i kosz. Potem nazwa (przy wydatku także kwota, przy zakupach ilość i jednostka w tym samym wierszu). Przy zadaniu i wydarzeniu pod nazwą zawsze widać przełącznik Prywatne / Wspólne. Niżej jedno zdanie z resztą („Jutro, 17:00”), które rozwija pola w dwóch kolumnach. Karta jest rozwinięta od razu, gdy czegoś brakuje albo coś jest zgadnięte.
- **Niepewne pole** ma tę samą ochrową plakietkę „sprawdź” co pola z paragonu. Znika po zmianie pola.
- **Błąd** stoi przy swojej karcie, a fokus przechodzi do pola, którego dotyczy.
- **Zapis** to jeden przycisk główny z liczbą wpisów, przyklejony u dołu arkusza. „Zmień tekst” obok jest ciche i znika, gdy część mogła się już zapisać.
- **Czekanie na AI** pokazuje wpisany tekst i „Pokaż od razu, bez AI”.

### Szukaj

„Szukaj” w ramie to przycisk: na telefonie lupa z podpisem na prawym końcu górnego paska, na desktopie wiersz z obrysem i klawiszem `/` pod „Dodaj”. Nie jest wypełniony listkiem, bo listek należy do „Dodaj”. Na telefonie otwiera cały ekran z polem u góry, żeby klawiatura nie zasłaniała wyników. Od `52rem` to okno `42rem` u góry ekranu, o rogu `sheet`, wysokie jak wyniki.

Wyniki stoją w grupach z nagłówkiem `title-card`, liczbą i „Pokaż wszystkie”. Wiersz ma ikonę modułu na `soft`, tytuł, opcjonalną linię z dopasowaniem i przygaszone szczegóły, a kwotę po prawej. Dopasowanie zaznacza tło `leaf` pod tekstem `ink`. Zrobione rzeczy mają tytuł w `muted` i słowo („zrobione wczoraj”, „kupione”), bez przekreślenia. Rzecz, do której wynik doprowadził, dostaje na 4 sekundy obrys `primary` i tło `soft`.

### Pulpit

Jedno spojrzenie na dzień domu, nie ściana kart. Nagłówek mówi zdaniem: „Dzień dobry, Iga” (od 18:00 „Dobry wieczór”, liczone w Warszawie), pod nim „Poniedziałek, 7 grudnia · Mieszkanie na Woli”. Obok, a na telefonie pod spodem, stoi pole „Dodaj cokolwiek”: jedna linia, która rośnie z tekstem, i „Dalej”. Gdy karty czekają na sprawdzenie, w miejscu pola jest przycisk „Dokończ dodawanie: 3 wpisy czekają na sprawdzenie”.

- **Karty wypełniają prostokąt.** Układ automatyczny (domyślny, po starym zapisie i z przycisku) nigdy nie zostawia dziur ani nierównego dołu. Dziury może zrobić tylko użytkownik, ustawiając karty ręcznie.
- **Rozmiar niesie treść.** Lista pokazuje tyle całych wierszy, ile się mieści, a „i jeszcze 4” stoi przy dolnej krawędzi karty. Wykres i słoiki celów rosną (w wąskiej karcie cele stoją jeden pod drugim, żeby nazwy się nie łamały), a Miesiąc dokłada pasek limitu, potem zdanie o końcu miesiąca i kwoty. Krótka odpowiedź („Lista jest pusta.”) stoi pośrodku. Szybki wpis zakupów trzyma się dołu. Każda karta ma własny najmniejszy i największy rozmiar.
- **Nic nie ginie.** Przy powiększonym tekście siatka przechodzi na mniej kolumn, a karta, w której dalej brakuje miejsca, przewija się w środku. Rozwinięte zadanie powiększa swój rząd zamiast przewijać kartę.
- **Na dziś:** karta zadań zaległych i dzisiejszych z linkiem „Wszystkie zadania ›”. Wiersze są takie jak w Zadaniach. Można ją przesunąć i rozciągnąć, ale nie ukryć.
- **Karty domyślne** to zwięzłe podsumowanie miesiąca, stałe opłaty i lista zakupów. Podsumowanie podaje pozostały limit i dostępne środki w puli. Odnośnik prowadzi do przeglądu albo do utworzenia planu. W „Dostosuj” można włączyć szczegółową pulę, wykorzystanie limitów, cele, trend, saldo planu, najbliższe zadania, kończące się zapasy, dzisiejszy jadłospis i najbliższe 7 dni kalendarza.
- **Stałe opłaty:** karta boczna z linkiem „Wszystkie ›” (do Budżetu, `?widok=oplaty`). Zdanie z sumą do zapłaty i wiersze z zakładki Opłaty: zaległe i na najbliższe 14 dni. Przycisk stoi pod kwotą, obok nazwy, żeby zmieściło się więcej opłat. Stała kwota ma „Zapłacone”, zmienna drugorzędne „Wpisz kwotę”. Opłacone dziś zostają na miejscu z potwierdzeniem.
- **Lista zakupów:** karta boczna „Lista zakupów” z linkiem „Cała lista ›” (do `/zakupy`). Pod nagłówkiem wyciszone „3 pozycje do kupienia”, potem nieodhaczone pozycje w kolejności działów jak na liście: nazwa i ilość wagą 750 po prawej, rozdzielone włosową linią. Przy dłuższej liście wyciszone „i jeszcze 4”. Pusta lista mówi tylko „Lista jest pusta.”, odhaczona w całości „Wszystko kupione.”. Na dole ten sam szybki wpis co w Zakupach, węższy: pole `48px` i sam plus 48×48. Pozycje na Pulpicie się nie odhacza; od tego jest lista.
- **Termin się kończy (zapasy):** karta boczna „Termin się kończy” z linkiem „Wszystkie zapasy ›” (do `/zapasy`), w „Dostosuj” jako „Zapasy: termin się kończy”. Produkty po terminie albo z terminem do 7 dni, najbliższy pierwszy, w wierszach jak karta „Termin się kończy” w Zapasach, ale tylko do czytania: kropka tonu, nazwa, ilość partii o najbliższym terminie wagą 750 po prawej, a termin słowem zawsze pod nazwą (karta jest wąska), w tych samych tonach (czerwień błędu po terminie, ochra do 3 dni, wyciszone do tygodnia z pustym kółkiem). Wiersze rozdziela włosowa linia. Przy dłuższej liście wyciszone „i jeszcze 2”. Gdy nic się nie kończy: „Nic nie kończy się w tym tygodniu.”.
- **Dziś w jadłospisie:** karta boczna z linkiem „Cały tydzień ›” (do `/jadlospis`), domyślnie wyłączona. Dzisiejsze dania pogrupowane po posiłkach w kolejności siatki; nad grupą etykieta posiłku małymi wersalikami, wyciszona. Wiersz: miniatura `2.75rem` albo kafel z garnkiem, tytuł wagą 700 (danie z przepisu jest linkiem z delikatnym podkreśleniem jak na karcie dania), pod nim wyciszone „2 porcje” i pastylka „na liście”, gdy danie jest już na liście zakupów. Wiersze rozdziela włosowa linia. Pusty dzień: „Na dziś nic nie zaplanowano.”. Z prawej strony dania stoi link „Ugotowane” (cel `44px`): na telefonie ikona z napisem, a na siatce kart sama ikona garnka, żeby tytuł miał miejsce. Ugotowane danie ma zamiast niego pastylkę „ugotowane”.
- **Najbliższe 7 dni:** karta „Najbliższe 7 dni” z linkiem „Cały kalendarz ›” (do agendy kalendarza, `/kalendarz?widok=agenda`), domyślnie wyłączona. Dziś i sześć kolejnych dni, ale tylko najważniejsze rodzaje: wydarzenia, zadania i terminy z Zapasów (bez jadłospisu i wydatków). Tylko dni z wpisami, w kolejności dat; nad dniem wyciszona etykieta „Dziś”, „Jutro”, a dalej „Czwartek, 10 grudnia”. Wiersze to wpisy agendy kalendarza (ten sam komponent): kafelek ikony w barwie rodzaju, tytuł, drugi wiersz z godzinami wydarzenia, kłódką i „Prywatne” przy prywatnym, zrobione zadanie przekreślone i wyciszone, termin w tonie Zapasów. Wpisy idą w kolejności dni (dzień nigdy nie zostaje bez wierszy), przy większej liczbie wyciszone „i jeszcze 3”. Pusty tydzień: „Najbliższy tydzień jest wolny.”. Działa bez gospodarstwa (prywatne wydarzenia i zadania), więc w „Dostosuj” nie ma dopisku o gospodarstwie.
- **Bez gospodarstwa:** jedna cicha karta „Budżet, wspólna pula i cele pojawią się tu…” z linkiem „Utwórz gospodarstwo ›” zamiast kart budżetu.
- **Dostosuj:** cichy przycisk z ikoną suwaków obok tytułu. Włącza układanie na samym Pulpicie:
  - **Karty** są przygaszone i nieklikalne, w przerywanym obrysie. W prawym górnym rogu mają pastylkę z uchwytem i „×”, w prawym dolnym uchwyt rozmiaru (wszystkie 44×44). Mysz chwyta kartę w dowolnym miejscu, palec za uchwyt od razu, a za resztę karty po przytrzymaniu.
  - **Przeciągana karta** idzie za wskaźnikiem z cieniem `--shadow-drag` i obrysem zieleni działania. Miejsce, w które trafi, pokazuje przerywane pole `soft`, a pozostałe karty zsuwają się na nowe miejsca w 180 ms (bez ruchu przy `prefers-reduced-motion`).
  - **Nad siatką** są „Układ Pulpitu” z „Ułóż automatycznie” i „Przywróć domyślne” oraz półka „Dodaj kartę” z ukrytymi kartami. Dodana karta do czasu zapisu pokazuje swój opis.
  - **Na dole** przyklejony pasek jak w przeglądzie tygodnia: „Anuluj” i „Gotowe”. Nic nie zapisuje się wcześniej.
  - **Tablet i telefon** pokazują zamiast siatki listę nazw (wiersz `56px`, uchwyt, „×”): kolejność i ukrywanie, bez rozmiarów. Półka stoi pod listą.
  - **Klawiatura:** spacja lub Enter na uchwycie podnosi, strzałki przesuwają albo zmieniają rozmiar, spacja lub Enter zostawia, Escape cofa. Czytnik słyszy „Cele: kolumna 5 z 12, rząd 3.”, „Cele: szerokość 6 z 12, wysokość 5.” albo „Cele: pozycja 2 z 8.”.
  - **Bez JavaScriptu** ten sam przycisk otwiera zwykły formularz z polami wyboru, a karty same znajdują miejsce.
- **Wszystko ukryte:** zostają nagłówek z polem dodawania i „Na dziś”, a nad nimi cicha karta „Wszystkie karty są ukryte. Zostaje to, co na dziś.” z linkiem „Dostosuj Pulpit ›”, który włącza układanie.

### Przegląd tygodnia

Najspokojniejszy ekran aplikacji: jeden krok naraz, dużo papieru, jedno działanie główne przy kciuku.

- **Szerokość:** każdy krok ma do `72rem` i stoi przy lewej krawędzi jak inne moduły, więc tytuł i „Dalej” nie przeskakują. Od `76rem` okna Miniony tydzień i Zakupy mają listę po lewej, a krótkie karty (Zrobione i Wydatki domu albo Lista zakupów) obok, w kolumnie `22rem`. Poniżej wszystko stoi w jednej kolumnie.
- **Postęp:** „Przegląd tygodnia · krok 2 z 5” i pięć kresek na torze. Bieżąca jest grubsza i w zieleni działania, przejrzana w jasnej zieleni. Kreski to linki o wysokości `44px`. Krok zrobiony przez kogoś ma pas `soft`: „Ten krok już ktoś przeszedł: Ola, dziś o 18:12”.
- **Dolny pasek kroku:** „wstecz” jako ikona, ciche „Pomiń” i główny przycisk, który mówi, co zrobi („Dalej”, „Zaplanuj 9 dań”, „Dodaj 12 pozycji”, „Gotowe”). Nad nimi jedno zdanie o ostatniej zmianie albo błąd. Na telefonie zastępuje nawigację, od `60rem` jest przyklejoną kartą z działaniem po prawej.
- **Kafelki dni:** siedem w rzędzie także przy 320 px, skrót, numer i do pięciu kropek. Ochrowe kropki to pełny dzień (czytnik słyszy „pełny dzień”). Wybrany dzień ma wypełnienie zieleni działania. Zadanie po decyzji zostaje na miejscu, żeby lista nie skakała pod palcem.
- **Dzień:** biała karta. Pusty dzień jest samym obrysem na papierze z „wolne”, przeładowany ma ochrową pastylkę „pełny dzień”.
- **Propozycja dania** leży na papierze wewnątrz karty dnia, z powodem pod nazwą. Zaplanowane danie jest zwykłym wierszem z ptaszkiem „W planie”.
- **Zakończenie:** „Tydzień ułożony” z ptaszkiem, który rysuje się raz (520 ms). Bez konfetti, punktów i porównywania domowników.
- **Ruch:** treść kroku wjeżdża o `.5rem` w 260 ms. Przy `prefers-reduced-motion` bez ruchu.

### Kalendarz

Jeden ekran, trzy widoki tych samych danych z modułów. Nagłówek jak w Jadłospisie: tytuł „Kalendarz” z nazwą gospodarstwa, przełącznik okresu w ramce `month-nav` („grudzień 2026”, „7–13 grudnia 2026” albo „Najbliższe 14 dni”), drugorzędne „Dziś” (wyciszone, gdy okres jest bieżący), tor widoków Miesiąc / Tydzień / Agenda jak filtr Zadań, rozwijane „Filtry” obok widoków i główny przycisk „Dodaj wydarzenie” z plusem. Tytuł i główny przycisk (przy prawej krawędzi) stoją w pierwszym wierszu, a przełączniki pod nimi (przy 320 px przycisk schodzi pod tytuł). Od `78rem` szerokości treści wszystko mieści się w jednym wierszu. Przycisk otwiera formularz wydarzenia w panelu dnia: otwartego dnia albo dziś. Progi układu liczą się od szerokości treści (`@container calendar`), nie okna, bo pasek boczny zabiera część ekranu. Tekst wpisów ma co najmniej `.875rem`.

- **Barwy rodzajów:** jedna para barwa/tło na rodzaj (`--kind`, `--kind-soft` z `[data-kind]`), wzięta z istniejących tokenów: Wydarzenia `cat-other` (śliwka), Zadania `slate`, Opłaty `cat-housing` (morski), Jadłospis `cat-food`, Terminy `warn` (ochra), Wydatki `cat-bills` (fiolet). Para rysuje wpis w komórce, kropkę i kafelek ikony wpisu. W filtrach barwa pojawia się na ikonie aktywnego rodzaju. Ikony z rodziny konturowej: okrąg z ptaszkiem, dwie strzałki w kole z kreską (Opłaty, ta sama ikona co zakładka w Budżecie), garnek z Przepisów, klepsydra, portfel z Budżetu, kartka kalendarza.
- **Filtry** rozwijają listę wierszy z ikonami. Zielona kropka oznacza widoczny rodzaj. Liczba na kontrolce pokazuje, ile rodzajów ukryto. Nazwa dla czytnika mówi, co zrobi link, na przykład „Ukryj zadania”. Co najmniej jeden rodzaj pozostaje widoczny.
- **Miesiąc:** biała karta z wierszem skrótów dni (PON…ND, małe wersaliki, wyciszone) i siatką 6×7 z włosowymi liniami między komórkami (przerwa `1px` na tle `line`, róg `10px`). Komórka ma numer dnia w kółku `1.75rem` (dziś: wypełnione zieloną akcji, białe cyfry), do trzech chipów (`.875rem`, waga 600, tło `--kind-soft`, kropka `.5rem` w barwie rodzaju, tekst ucięty wielokropkiem) i wyciszone „+N więcej”, gdy wpisów jest więcej. Dni spoza miesiąca leżą na papierze z wyciszonym numerem. Zrobione zadanie jest przekreślone i wyciszone, termin ma ton jak w Zapasach (czerwień błędu po terminie, ochra do 3 dni), wydatki mówią sumą („Wydatki 184,50 zł”). Wydarzenia stoją w komórce pierwsze: najpierw z godziną jako „14:30 Dentysta” według godziny, potem całodniowe samym tytułem; prywatne mają na końcu chipa małą kłódkę `12px` w kolorze wyciszonym. Cała komórka jest linkiem do panelu dnia (rozciągnięty numer dnia), z nazwą „Wtorek, 8 grudnia: 3 wpisy” i obrysem fokusu na całej komórce.
- **Miesiąc w wąskiej komórce:** poniżej `72rem` treści chip nie ma kropki ani ikon, a tytuł łamie się do dwóch linii (z godziną do trzech). Wydatki to sama kwota („184,50 zł”).
- **Miesiąc na telefonie:** poniżej `40rem` treści chipy znikają, komórka ma `3.6rem` wysokości, a pod numerem stoją kropki `.4rem`, po jednej na obecny rodzaj. Bez przewijania w bok od 360 px.
- **Tydzień:** siedem białych kart obok siebie od `82rem` treści, od `42rem` cztery i pod nimi trzy, niżej jedna pod drugą. W kolumnach ikona wpisu ma `1.35rem` i stoi w linii z tytułem, a tytuł zajmuje do trzech linii. Nagłówek dnia: skrót dnia małymi wersalikami i numer wagą 760 (dziś w zieleni akcji, karta z obrysem `accent-light`). Wpisy są pełne.
- **Wpis:** link `44px` z kafelkiem ikony `1.85rem` (tło `--kind-soft`, ikona w barwie rodzaju), tytułem wagą 650 i wyciszonym drugim wierszem: osoba albo „Wspólne” / „Prywatne” przy zadaniu, „Obiad · 2 porcje” przy daniu, „2 · termin jutro” albo „2 · po terminie 2 dni” przy terminie (w tonie Zapasów), „3 wydatki” przy sumie dnia, „14:30–15:15 · Gabinet przy Kwiatowej” przy wydarzeniu (całodniowe bez godziny). Prywatne wydarzenie dopisuje „· Prywatne” poprzedzone konturową kłódką `13px`. Prowadzi tam, skąd wpis pochodzi; wydarzenie otwiera swój formularz w panelu dnia (`?wydarzenie=<id>`) pod tym samym widokiem i filtrem.
- **Zapowiedź** przyszłego terminu zadania cyklicznego: kafelek ikony i kafelek w miesiącu bez tła, z przerywaną ramką, tytuł wyciszony wagą 500, w drugim wierszu „Zapowiedź · Wspólne”. Prowadzi do otwartego zadania na liście, które podświetla się na `soft`.
- **Agenda:** jedna biała karta, dni rozdzielone włosową linią. Nagłówek dnia „Wtorek, 8 grudnia” wagą 700 z zieloną pastylką „dziś”; kolejne puste dni składają się w jedną wyciszoną linię „9–11 grudnia · Brak wpisów”. Domyślny widok na telefonie.
- **Panel dnia:** szuflada z prawej i arkusz od dołu na telefonie, ta sama co w Jadłospisie (natywny `<dialog>`). Tytuł „Wtorek, 8 grudnia”, podtytuł „dziś · 3 wpisy”, sekcje według rodzaju z małym kafelkiem ikony przy nagłówku, pod nimi drugorzędne „Dodaj wydarzenie”, a pod włosową linią „Dodaj zadanie na ten dzień”: nazwa, potem widoczność (w gospodarstwie zaznaczone „Wspólne”) i „Dodaj”. Pola daty nie ma, bo dzień jest już wybrany. Panel ma własny adres (`?panel=`), więc bez JavaScriptu jest zwykłą otwartą szufladą z linkiem „Zamknij”, a po zamknięciu fokus wraca na dzień.
- **Formularz wydarzenia:** zastępuje listę w panelu dnia; tytuł panelu „Nowe wydarzenie” albo tytuł wydarzenia, podtytuł dzień (przy edycji też godziny i „Wspólne” / „Prywatne”), nad formularzem cichy link wstecz z nazwą dnia. Pola jedno pod drugim z etykietą nad polem: Tytuł (fokus po otwarciu), Dzień (wpisany), grupa „Godzina” z polem wyboru „Cały dzień” i pod nim dwoma polami obok siebie „Od” i „Do (opcjonalnie)”, które znikają przy zaznaczonym „Cały dzień”, Miejsce i Notatka (opcjonalnie, wyciszony dopisek), Widoczność jako tor Wspólne / Prywatne jak w szybkim zadaniu. Bez gospodarstwa, dla domownika edytującego cudze wspólne wydarzenie i dla wydarzenia bez gospodarstwa toru nie ma, jest wyciszone zdanie („Prywatne: widzisz je tylko Ty.” / „Wspólne: widzą je wszyscy domownicy.”). Błąd pola stoi pod polem (czerwony obrys, tekst powiązany z polem), a fokus przechodzi na pierwsze błędne pole. „Dodaj wydarzenie” / „Zapisz zmiany” to przycisk główny; po zapisie panel wraca do listy dnia, na którym jest wydarzenie. Przy edycji pod włosową linią „Usuń wydarzenie” jak przy przepisie: potwierdzenie w panelu z „Tak, usuń” (danger) i „Anuluj”. Bez JavaScriptu zamiast pola „Cały dzień” stoi zdanie „Zostaw obie godziny puste, jeśli wydarzenie trwa cały dzień.”, a po zapisie formularz pokazuje komunikat „Dodano wydarzenie.”.
- **Powtarzanie:** pod „Godzina” pole wyboru „Powtarzaj” (Nie powtarzaj / Codziennie / Co tydzień / Co miesiąc / Co rok). Po wyborze pod nim jasna ramka (`canvas`, róg `12px`) ze szczegółami: „Co [1] tydzień”, dni tygodnia jako okrągłe pigułki 44 px („pn”…„nd”, zaznaczone w zieleni działania, czytnik słyszy pełną nazwę), „Którego dnia” dla miesiąca, „Koniec” (Nigdy / Do dnia z datą / Po [10] razach) i pogrubione podsumowanie („Co 2 tygodnie: pn, śr · do 30 cze 2027”). Pola pokazuje CSS (`:has`), więc działa to też bez JavaScriptu. Wpis i kafelek wystąpienia mają po tytule wyciszoną ikonkę dwóch strzałek (12–13 px, dla czytnika „powtarza się”); w panelu wystąpienia nad formularzem stoi ta ikonka z podsumowaniem i, gdy zmieniono tylko je, pastylka „Zmienione tylko to wydarzenie”. Przed „Zapisz zmiany” grupa „Zapisz zmiany w” (Tylko to wydarzenie / To i następne / Wszystkie wydarzenia); z JavaScriptem opcje, których zmiana nie dopuszcza, są wygaszone. To samo pytanie stoi w potwierdzeniu usunięcia.
- **Na Pulpicie:** opcjonalna karta „Najbliższe 7 dni” (opis w sekcji Pulpit) pokazuje wydarzenia, zadania i terminy z tygodnia w wierszach agendy.
- **Subskrypcja w innym kalendarzu** (`/kalendarz/subskrypcja`):
  - Pod kalendarzem link wagą 700 w zieleni z wyciszonym dopiskiem „Google, Apple, Outlook”.
  - Ekran ma cichy link wstecz „Kalendarz”, tytuł i kolumnę kart do `44rem`.
  - Karta „Twój prywatny link”:
    - przycisk główny „Utwórz link”,
    - po utworzeniu: pole z adresem `https://` pismem o stałej szerokości, pod nim pogrubione „Zapisz adres, np. w menedżerze haseł. Później go nie zobaczysz.”, „Kopiuj adres” (główny, tylko z JavaScriptem). Bez skrótu `webcal://`,
    - potem stan „Link jest włączony od …”, przy pominiętych wydarzeniach ochrowa notka „Kanał zawiera tylko część wydarzeń”,
    - drugorzędne „Utwórz nowy link” i ciche „Wyłącz link”. Oba to rozwinięcia jak „Usuń wydarzenie”: ramka z opisem skutków, „Tak, utwórz nowy link” / „Tak, wyłącz link” (danger) i „Anuluj”. Działa też bez JavaScriptu.
  - Ochrowa notka ostrzeżenia.
  - Karta „Co zobaczysz” i karta „Jak dodać” z podtytułami Google / Apple / Outlook.
- **Bez gospodarstwa:** nad kalendarzem ochrowa notka „Bez gospodarstwa kalendarz pokazuje tylko Twoje prywatne zadania i wydarzenia.” z linkiem „Utwórz gospodarstwo”.

### Zadania

Jedna biała karta z sekcjami agendy w stałej kolejności: Zaległe, Dziś, Jutro, Ten tydzień (do niedzieli bieżącego tygodnia), Później, Bez terminu i Ukończone. Puste sekcje znikają. Nagłówek sekcji to tytuł karty z liczbą słownie („2 zadania”), a „Zaległe” ma ochrę. Dzień liczy się zawsze w kalendarzu Warszawy.

- **Wiersz zadania:** okrągły przełącznik (pole `44px`, kółko `1.375rem` w obrysie pól, po ukończeniu zielone z białym ptaszkiem), tytuł, linia daty i znaczników pod spodem, plakietka osoby i strzałka rozwinięcia. Ukończony tytuł jest przekreślony i przygaszony.
- **Data słowem:** „wczoraj”, „jutro”, nazwa dnia tygodnia na najbliższe dni, dalej „16 grudnia” (rok tylko, gdy inny niż bieżący). W sekcjach Dziś i Jutro data się nie powtarza. Zaległa data ma ochrę i wagę 650.
- **Wspólne:** w widoku „Wszystkie” zadanie gospodarstwa ma plakietkę „Wspólne” (włosowa linia, róg `8px`). Osoba przypisana to plakietka osoby z barwą domownika. Były domownik ma szarą plakietkę i dopisek „nie jest już domownikiem”.
- **Szczegóły w wierszu:** linia pod tytułem to kolejno dzień i godzina („jutro, 17:30”), postęp podpunktów z ikonką („2/5”), ikonka notatki, powtarzanie, „Kolej: Olek” i „Wspólne”. Godzina, która dziś minęła, ma ochrę bez pogrubienia; zadanie zostaje w „Dziś”.
- **Przełożenie** stoi w rozwinięciu pierwsze, bo to najczęstsza zmiana: „Przełóż na” (bez dnia „Zaplanuj na”), drugorzędne „Dziś”, „Jutro” i rozwijane „Wybierz dzień” z siedmioma kafelkami dni jak w Przeglądzie tygodnia i polem „Inny dzień”. Jedno dotknięcie zapisuje. Dzień zadania ma wypełnienie zieleni działania. Zadanie przechodzi rozwinięte do swojej sekcji, a co się stało, mówi przez 6 s karta nad dolnym paskiem (na komputerze w prawym dolnym rogu).
- **Rozwinięcie:** najpierw przełożenie i treść, potem edycja. Dalej od góry: reguła powtarzania i kolejność osób, notatka, podpunkty, a pod nimi rząd „Edytuj zadanie” i „Pomiń tym razem” (drugorzędne) oraz „Usuń zadanie” (ciche, kolor błędu). W karcie węższej niż `30rem` (telefon, wąska karta Pulpitu) rozwinięcie zajmuje całą szerokość, także miejsce pod kółkiem.
- **Podpunkty:** wiersz `44px`, cały do dotknięcia, z kwadratem `1.25rem` (róg `6px`; kółko należy do zadania). Odhaczony jest przekreślony i wyciszony. Pod listą pole „Dodaj podpunkt” i „Dodaj”. „Zmień podpunkty” zamienia listę na pola nazw ze strzałkami i krzyżykiem `44×44`, a „Gotowe” wraca. Widać zawsze jedną z tych list.
- **Edycja** jest zwinięta pod „Edytuj zadanie”: nazwa, dzień i godzina obok siebie, osoba, notatka, zwinięte „Powtarzanie”, „Zapisz zmiany”. Zapis zwija formularz. Usunięcie otwiera w miejscu ramkę na papierze z pytaniem, „Tak, usuń” i „Anuluj”. Bez okien przeglądarki.
- **Na zmianę:** po wybraniu w polu „Osoba” pokazuje się włosowa ramka „Kto po kim”: pola wyboru z imionami, dopiski „teraz” i „następnie”, strzałki jak w „Dostosuj”.
- **Konflikt notatki:** nad polem ochrowa ramka z notatką drugiej osoby. Własny tekst zostaje w polu.
- **Powtarzanie:** w linii daty wyciszona ikonka dwóch strzałek (14 px) z opisem „co 2 tygodnie” albo „14 dni po wykonaniu”. W formularzach dodawania i edycji zwinięty wiersz „Powtarzanie · nie powtarza się” w włosowej ramce (róg `12px`). Po rozwinięciu trzy opcje z przykładem: Nie powtarzaj, Według kalendarza (pola jak w wydarzeniu), Po wykonaniu („[14] [dni] po wykonaniu” na `canvas`). W rozwinięciu zadania stoi pełna reguła i „Ostatnio wykonane: wczoraj · Olek”. Usunięcie pyta „Tylko to” albo „Całe powtarzanie”.
- **Ukończone** są zwinięte na dole karty, z liczbą wszystkich w nagłówku. W środku najnowsze 30, od ostatnio ukończonego. Pod listą „Pokazano 30 z 65” i drugorzędny „Pokaż starsze”, jak „Pokaż więcej” w Przepisach.
- **Dodaj zadanie** używa tej samej szuflady i arkusza co wpis wydatku. Zaraz pod nazwą stoi przełącznik Prywatne / Wspólne (ten sam tor co w panelu dnia), z zaznaczonym „Wspólne”, a w widoku „Prywatne” z „Prywatne”. Osoba pojawia się tylko dla zadania wspólnego. Godzina stoi obok dnia, a „Notatka i podpunkty” są zwinięte jak „Powtarzanie”, więc krótki wpis pozostaje krótki.
- **Kawałki dla Pulpitu:** karta „Na dziś” (zaległe i dzisiejsze, link „Wszystkie zadania ›”). Szybki wpis z panelu dnia Kalendarza to nazwa, przełącznik Prywatne / Wspólne na torze i „Dodaj”.

### Przepisy

Wspólna książka kucharska gospodarstwa. Lista pomaga wybrać, szczegóły mają się dobrze czytać z telefonu opartego o cukiernicę, edytor ma wybaczać wklejony tekst.

- **Karta przepisu:** biała karta-link z tytułem (`1.05rem`, 700), linią „4 porcje · 30 min · 3 składniki” w kolorze wyciszonym i strzałką. Najechanie zmienia obrys na obrys pól, jak karty planu. Przepis z książki ma pod tą linią, w tym samym kolorze, „Kuchnia domowa, s. 42” albo „…, s. 12 pliku”, gdy numer to strona pliku PDF (zawija się w dowolnym miejscu).
- **Wyszukiwarka:** pole z lupą i „Szukaj” (drugorzędny). Działa jako zwykły formularz GET (`?q=`), więc także bez JavaScriptu. Szuka w nazwach i składnikach, bez wielkości liter i polskich znaków. Nad wynikami zdanie „Wyniki dla „oliw”: 1 · Pokaż wszystkie”.
- **Puste stany:** cicha karta z tytułem i jednym zdaniem. Brak przepisów kończy się „Dodaj pierwszy przepis” (główny), brak wyników „Pokaż wszystkie przepisy” (drugorzędny). Bez gospodarstwa karta z ikoną modułu mówi „Przepisy są wspólne dla gospodarstwa” i prowadzi do „Utwórz gospodarstwo”.
- **Szczegóły:** strona do czytania z blatu, z odległości wyciągniętej ręki, więc ma największy tekst w aplikacji: tytuł `1.9–3rem`, nagłówki kart `1.35rem`. „‹ Przepisy” nad tytułem, pod nim meta z ikonami (porcje, czas, domena źródła otwierana w nowej karcie) i akcje „Edytuj” (drugorzędny) oraz „Usuń” (cichy w kolorze błędu). Usunięcie otwiera w miejscu białą ramkę z pytaniem, „Tak, usuń” i „Anuluj”, jak w Zadaniach.
- **Składniki:** wiersze z włosową linią, tekst `1.1875rem` (w podglądzie w Jadłospisie `1.08rem`). Ilość ma własną, wspólną dla listy kolumnę (podsiatka) i wagę 750. Ilości czytają się jak w kuchni: „1½ łyż.”, „300 g”, „1,5 l”. „Zwykle w domu” to szara pastylka przy nazwie, a cały wiersz jest wtedy wyciszony. Uwagi stoją pod nazwą mniejszym, wyciszonym tekstem. Niżej, `1rem` (w podglądzie `.875rem`), cichy stan w domu dla ustawionych porcji: „w domu 2 opak. po 500 g”, „w domu 1 kg, ok. 6¼ szkl.”, „brak w zapasach” wyciszone, a „masz 200 g z 500 g” w ochrze (`warn`). Gdy nie wiadomo, ile mieści opakowanie, pod zdaniem stoi link „Podaj wielkość opakowania” (44 px, zieleń akcji) do produktu w Zapasach. Bez żadnych zapasów tej linii nie ma, a przy „zwykle w domu” nie ma „brak w zapasach”.
- **Licznik porcji:** tor z dwoma białymi przyciskami 44×44 (−/+) i liczbą słownie („6 porcji”) pośrodku. Zmiana przelicza ilości od razu, niczego nie zapisuje. Po zmianie pod nagłówkiem pojawia się „Przepis podaje ilości na 4 porcje. Przywróć”.
- **Dodaj do listy zakupów:** drugorzędny przycisk z ikoną koszyka między „Edytuj” a „Usuń”. Otwiera tę samą szufladę co „Dodaj zadanie” (szerszą: `31rem`, na telefonie arkusz od dołu), z tytułem „Na listę zakupów”. Na górze „Ilości na” z tym samym licznikiem porcji, startującym od porcji ustawionych na stronie. Każdy składnik to wiersz: pole wyboru 44×44 („Kup: dyni” dla czytników), pole nazwy na liście (domyślnie zapamiętana nazwa, inaczej nazwa z przepisu), a obok przeliczona ilość wagą 750. Składnik „zwykle w domu” startuje odznaczony, z szarą pastylką, a ten, którego w domu wystarczy, z wyciszonym „w domu 1 kg” pod nazwą. Przy „masz 200 g z 500 g” ilość obok nazwy to brakująca część. Gdy wszystko jest w domu, nad przyciskiem stoi „Wszystko jest w domu. Zaznacz, co mimo to chcesz kupić.”. Odznaczony wiersz ma przekreśloną nazwę na papierze. Pod nazwą pojawia się „zapamiętaj nazwę”, gdy nazwa różni się od przepisowej. Zmiana nazwy zaznacza je sama, chyba że domownik już je przełączył. Na dole „Dodaj 5 pozycji do listy” (główny), a po zapisie komunikat „Dodano … z przepisu „…”. Przejdź do listy”.
- **Ugotowane:** główny przycisk z ikoną garnka z ptaszkiem, pierwszy w akcjach przepisu; link, który otwiera arkusz w adresie. Pod tytułem przepisu w metadanych stoi cicho „ostatnio ugotowane 28 grudnia” (link w kolorze metadanych, podkreślenie `line`). Arkusz to natywny `<dialog>` jak w Jadłospisie: licznik porcji, jedno zdanie, potem wiersze jak na liście zakupów. Z prawej pole ilości (`5.25rem`, liczba do prawej) i jednostka, pod nazwą wyciszone „300 g z 2 opak. po 500 g, zostanie 1,4 opak.”, po jednej linii na partię, a „brakło 50 g” kolorem `warn` wagą 650. Odznaczony wiersz ma wyciszoną nazwę i pole na papierze. Składnik, którego nie ma, nie ma pola wyboru. „Opakowanie ma” pojawia się w wierszu, którego dotyczy. Przycisk mówi, co zrobi: „Ugotowane, odejmij 5 składników” albo „Oznacz jako ugotowane”. Po zapisie ten sam arkusz ma tytuł „Ugotowane 31 grudnia”, listę „Zeszło z zapasów” i „Cofnij ugotowanie” (drugorzędny) ze zdaniem, co wróci.
- **Przełącznik widoku:** „Wszystkie” / „Z tego, co mam” to ten sam tor segmentów co w Zadaniach (`task-scope`), pod tytułem, przed wyszukiwarką; na telefonie pełna szerokość. Stan w adresie (`?widok=z-zapasow`).
- **Karta „Z tego, co mam”:** biała karta (siatka od `21rem`), nie link: tytuł jest linkiem (`1.05rem`, 700), pod nim wyciszone porcje i czas. Dalej „Masz w domu 5 z 7 składników” wagą 700 i cienki pasek (`.4rem`, tor `track`): częściowe wypełnienie `accent-light`, komplet `primary`. „Zużyje:”, „Brakuje:”, „Za mało:” („mąki (masz 200 g z 500 g)”) i „Sprawdź:” („ryżu (2 opak., nie wiadomo, ile w środku)”) to wyciszone etykiety wagą 650. Produkty w „Zużyje” mają kropkę tonu i kolory z Zapasów: czerwień błędu po terminie, ochra do 3 dni (waga 650), do tygodnia zwykły tekst z pustym kółkiem. Słowo terminu („— jutro”) nie łamie się, a nazwy produktów i tytuły zawijają się w dowolnym miejscu, więc karta mieści się w 390 px. Na dole „Otwórz przepis” i „Dodaj braki do listy zakupów” (drugorzędne, z ikoną koszyka). Po 20 kartach cichy wiersz „Pokazano 20 z 57” i „Pokaż więcej” (`?ile=`).
- **Arkusz braków:** jeden na stronę, otwierany linkiem (`?braki=<przepis>`), więc karty nie niosą formularzy. To ta sama szuflada co „Dodaj do listy zakupów”, z zaznaczonym wszystkim, czego nie ma na pewno dość. „Zamknij” i tło są linkami do widoku bez `braki`, więc działają bez JavaScriptu, a komunikat po dodaniu zostaje w otwartym arkuszu. Bez JavaScriptu pola wyboru i nazw są nieaktywne: dodaje się to, co widać.
- **Kroki:** każda niepusta linia instrukcji to osobny krok z numerem w jasnozielonym kółku (`2.4rem`) i tekstem `1.3125rem` (na telefonie `1.1875rem`, w podglądzie `1.08rem`) o interlinii 1.6, oddzielony włosową linią. Numeracja wpisana przez autora („1.”, „-”) jest pomijana. Tekst jest zawsze zwykłym tekstem, bez HTML.
- **Importuj z książki:** drugorzędny link z ikoną otwartej książki w nagłówku listy, przed „Dodaj przepis” (na telefonie zostaje w nagłówku). Pojawia się tylko z JavaScriptem i przy skonfigurowanym dostawcy AI; bez JavaScriptu w tym miejscu stoi wyciszone zdanie „Import z książki wymaga JavaScriptu.”. Po imporcie lista ma `?ksiazka=` i nad kartami wyciszone „Przepisy z książki „…”: 2 · Pokaż wszystkie”.
- **Import z książki** (`/przepisy/import`): „‹ Przepisy” i tytuł „Import z książki”, potem jedna kolumna kart (`40rem` dla kroków, `60rem` dla podglądu). Każdy krok zaczyna się nagłówkiem z fokusem (`tabIndex={-1}`, bez obrysu). Postęp czytania pliku i porcji ogłasza ukryty region `role="status"` (raz na porcję, przy pliku co ok. 10% stron), nie każdy tik.
  - *Wybór pliku:* wyciszone zdanie o prywatności (plik zostaje na urządzeniu), pole pliku jak w imporcie jadłospisu, grupa „Zakres stron (opcjonalnie…)” z dwoma polami liczbowymi obok siebie (do `20rem`), błędy w czerwonej ramce importu. Przerwany import to ramka na papierze nad polem pliku: „Przerwany import „…”: 18 przepisów, wznowi się od porcji 7 z 42.”, zdanie, że trzeba wybrać ten sam plik, „Pokaż znalezione przepisy” (drugorzędny) i „Zacznij od nowa” (cichy).
  - *Czytanie pliku i odczyt porcji:* pasek postępu (`.5rem`, tor `track`, wypełnienie `primary`, `role="progressbar"`) i pod nim wagą 650 „Strona 37 z 300” albo „Porcja 7 z 42 · znaleziono 18 przepisów”. Oczekiwanie, limit dobowy i wstrzymanie to bursztynowa ramka (`warn-soft`, obrys `warn-line`, róg `12px`); limit ma pogrubione „Limit na dziś wykorzystany — wróć jutro, import wznowi się od porcji N.”. Limit mówi „wróć za 2 godz.”, a dopiero przy dłuższym czekaniu „wróć jutro”. Akcje: „Wstrzymaj” (drugorzędny; porcje w toku się kończą), „Wznów” (główny) albo „Spróbuj teraz” (drugorzędny przy limicie), „Przejdź do podglądu” (cichy w trakcie, drugorzędny po końcu; gdy porcje jeszcze trwają, w ich miejscu bursztynowe „Kończę 1 trwającą porcję, potem otworzę podgląd…”), „Ponów 2 porcje”. Nieodczytane porcje są w czerwonej ramce z listą stron.
  - *Gotowa do odczytu:* pole „Tytuł książki” z podpowiedzią „Przy przepisach będzie „…, s. 12””, krótka lista faktów (strony, porcje, brak numerów stron z książki), bursztynowa ramka, gdy porcji jest więcej niż dzienny limit. „Odczytaj przepisy” / „Wznów od porcji N” (główny) i „Wybierz inny plik”.
  - *Podgląd:* nagłówek „Podgląd” z wyciszonym „18 przepisów · 3 już w książce przepisów · zaznaczone: 15”, karta z tytułem książki (i zwijanymi „Uwagami z odczytu”), potem karta listy: filtr po tytule i „Zaznacz wszystkie” / „Odznacz wszystkie” (dla widocznych), wiersze z polem wyboru w kolumnie `44px` (cała komórka 44×44 to cel dotyku) i tytułem jako pole bez ramki (waga 700; obrys pól dopiero po najechaniu i fokusie), żeby poprawka tytułu nie wymagała osobnego trybu. Pod tytułem pastylka „nowy” (bursztyn) albo „już w książce przepisów” (zieleń `soft`), „s. 45” albo „s. 12 pliku”, porcje, czas i liczba składników; ostrzeżenia odczytu w ochrze; „Składniki i kroki” rozwija linie składników tak, jak w książce, i numerowane kroki. Odznaczony tytuł jest przekreślony i wyciszony. Treść „Składniki i kroki” powstaje dopiero po rozwinięciu. Zapis bez odpowiedzi blokuje pola podglądu, a główny przycisk mówi „Ponów zapis”. Gdy serwer znajdzie tytuły, które gospodarstwo już ma, te wiersze dostają pastylkę „już w książce przepisów” i zdanie „W książce przepisów jako „…”. Zaznaczony zapisze się jako osobny przepis.”, a ich lista stoi w czerwonej ramce nad zapisem. Na dole „Dodaj 15 przepisów” (główny), na telefonie przyklejony do dołu ekranu jak zapis w edytorze przepisu.
  - *Po zapisie:* karta jak po imporcie jadłospisu: „Import zakończony”, zielone „Dodano 15 przepisów z książki „…”.” i „Pokaż przepisy z tej książki” (główny) oraz „Importuj kolejną książkę”. Gdy coś zostało (porcje do odczytu albo ponowienia, niezapisane przepisy), tytuł brzmi „Zapisano przepisy”, wyciszone zdanie mówi, co zostało, a zamiast „Importuj kolejną książkę” są „Wróć do odczytu”, „Wróć do podglądu” (drugorzędne) i „Zakończ import” (cichy).
- **Edytor:** trzy karty jedna pod drugą: podstawy (nazwa, porcje i czas obok siebie, źródło), składniki i przygotowanie. Na desktopie składnik to jeden wiersz z nagłówkami kolumn (ilość, jednostka, nazwa, uwagi, „W domu”, strzałki i usuń 44×44). Poniżej `48rem` składnik to jedna linia `48px` („400 ml mleko kokosowe”, pod nią wyciszone uwagi i „zwykle w domu”) ze strzałką. Dotknięcie rozwija pola: ilość i jednostka, nazwa, uwagi, a na dole „zwykle w domu” i narzędzia. Może być otwartych kilka wierszy, żeby żaden nie uciekał spod palca. Nowy składnik i wiersz z błędną ilością otwierają się same. „Wklej składniki” to rozwijany obszar nad listą składników (otwarty, gdy lista jest pusta): tekst rozpoznany przyciskiem „Rozpoznaj i dodaj” dopisuje wiersze, które można poprawić przed zapisem. Bez JavaScriptu zamiast wierszy jest jedno pole tekstowe, po jednym składniku w linii. Na telefonie „Zapisz” i „Anuluj” są przyklejone do dołu ekranu na białym pasku.

### Jadłospis

Tydzień posiłków gospodarstwa, układany myszą przy biurku i poprawiany kciukiem w kuchni. Każda zmiana działa od razu (optymistycznie); gdy serwer jej nie przyjmie, plan wraca do poprzedniego stanu, a nad siatką staje czerwony komunikat. Posiłki to Śniadanie, Obiad, Kolacja i Przekąska; nazwy żyją w interfejsie.

- **Siatka (szeroko):** jedna biała karta, siedem równych kolumn dni na podsiatce. Nazwa posiłku stoi poziomo na pasku przez cały tydzień (tło `canvas`, `.8125rem` wagą 700, wyciszona), nad wierszem swoich dań, więc nie zabiera szerokości dniom. Wiersz dań ma co najmniej `5rem`. Nagłówek dnia: skrót dnia i numer dnia `1.25rem` wagą 760. Dzisiejsza kolumna ma tło `soft` w 55% i zieloną kreskę `3px` u góry, a w nagłówku pastylkę „dziś” (zieleń, biały tekst). Kolumny rozdziela włosowa linia. Pusta komórka jest pusta: cała jest przyciskiem „+”, który widać po najechaniu, a na dotyku zawsze.
- **Dni (wąsko):** każdy dzień to biała karta z nagłówkiem „Wtorek, 8 grudnia” (data wyciszona) i pastylką „dziś”; dzisiejsza karta ma obrys `accent-light`. Każdy dzień ma jedną akcję „Dodaj” przy nagłówku. Karta pokazuje zaplanowane posiłki z etykietami. Puste komórki odsłania dopiero w trakcie przeciągania. Ekran bieżącego tygodnia otwiera się przewinięty do dzisiejszego dnia.
- **Karta dania:** biała, obrys włosowy, róg `10px` (w siatce `8px`), kursor „chwyć”. Tytuł wagą 700; danie z przepisu jest linkiem do przepisu z delikatnym podkreśleniem, danie bez przepisu (albo z usuniętym przepisem) zwykłym tekstem. Pod tytułem wyciszone „4 porcje” i, gdy danie trafiło już na listę zakupów, pastylka „na liście” (`soft`, zieleń, waga 700). Notatka do dwóch linii, wyciszona. Menu „⋯” (44×44, w siatce pod myszą 32×32 na końcu linii porcji) otwiera arkusz dania. W siatce zdjęcie stoi nad tytułem w kadrze 5:3 (do `6.5rem`), a danie bez zdjęcia to sam tekst, bez pustego kafla; w układzie dni każde danie ma miniaturę albo kafel `3.5rem`. Tytuł w siatce ma `.9375rem` obok panelu i `.8125–.84rem` w węższej, dostaje całą szerokość kolumny i łamie się między słowami. Kliknięcie dania z przepisem (tytułu albo reszty karty) otwiera podgląd przepisu; nowa karta i strona bez JavaScriptu prowadzą do pełnej strony.
- **Przeciąganie:** mysz chwyta całą kartę (po `6px` ruchu, więc kliknięcie w link nadal działa), palec po przytrzymaniu `250ms` (zwykły ruch przewija stronę), klawiatura przez uchwyt „Przeciągnij: …”, który pojawia się dopiero po fokusie jako zielony kafel przy lewej krawędzi karty. Strzałki przeskakują między komórkami, spacja podnosi i upuszcza, Escape anuluje. Podniesiona karta zostaje na miejscu przygaszona (35%), za wskaźnikiem płynie jej kopia: biała, obrys `accent-light`, cień arkusza, obrót `-1.5deg`. Komórka pod spodem ma tło `soft` i przerywany obrys `accent-light`; miejsce upuszczenia między daniami pokazuje zielona kreska `3px`. Czytnik ekranu słyszy po polsku „Podniesiono: Zupa krem z dyni.”, „Zupa krem z dyni: wtorek, obiad.”, „Upuszczono…”. Po upuszczeniu z klawiatury fokus zostaje na uchwycie przeniesionego dania.
- **Panel przepisów (szeroko):** karta „Przepisy” z linkiem „Wszystkie ›” i ikoną zwijania, wyszukiwarką (filtruje od razu, bez polskich znaków) i jednym zdaniem podpowiedzi. Lista to wiersze bez ramek, z tłem `soft` po najechaniu: kropkowany uchwyt, miniatura `3rem`, tytuł do dwóch linii (`.9375rem`, 650), pod nim „4 porcje · 35 min” i „+” 44×44 („Dodaj do…: Zupa” dla czytników, ta sama droga co na telefonie). Pierwsze jest „Bez przepisu…” z ołówkiem, dalej przepisy alfabetycznie. Upuszczenie „Bez przepisu…” otwiera arkusz z polem nazwy i wybranym już miejscem. Wysunięty nad tydzień panel zamykają ikona, „Przepisy” i Escape.
- **Podgląd przepisu:** szeroka szuflada (`43rem`), na telefonie arkusz. Od góry: tytuł, „Wtorek, obiad · 2 porcje”, zdjęcie (16:9, do `16rem`), akcje „Otwórz przepis”, „Zmień porcje”, „Przenieś” (drugorzędne; przed nimi jest miejsce na jedną główną), notatka dania, składniki „na 2 porcje” przeliczone na porcje z planu, ze stanem w domu jak na stronie przepisu, i kroki. Zmiana porcji wraca do podglądu z nowymi ilościami. Tytuł, zdjęcie i akcje są od razu, a przepis wczytuje się na żądanie: „Wczytuję przepis…” ze spokojnymi paskami (`track`, bez ruchu). Błąd mówi, co się stało: brak połączenia z „Spróbuj ponownie”, przepis usunięty, wygasła sesja z linkiem do logowania.
- **Arkusze:** natywny `<dialog>` (fokus zostaje w środku, Escape i kliknięcie w tło zamykają), szuflada z prawej (`28rem`, podgląd przepisu `43rem`), na telefonie arkusz od dołu z uchwytem, te same cienie i tło co wpis wydatku. Nagłówek: „‹ Wróć” (w kolejnych krokach), tytuł, „Zamknij”, pod nim wyciszony podtytuł (danie albo miejsce).
- **Dodaj danie:** wyszukiwarka, „Bez przepisu…” (ołówek, podpowiedź „Wpisz nazwę, np. „Pizza na mieście””) i przepisy jako wiersze `56px` ze strzałką. Drugi krok „Dodaj do…”: dla dania bez przepisu pole „Nazwa dania”, wybór dnia jako siedem kafli (skrót dnia i numer, dziś z kropką), wybór posiłku jako cztery kafle dwa na dwa, licznik porcji jak na przepisie i „Dodaj do jadłospisu” (główny). Wybrany kafel jest zielony z białym tekstem. Otwarty z „+” w komórce startuje z tą komórką.
- **Menu dania:** tytuł dania, podtytuł „Wtorek, obiad · 4 porcje”, potem wiersze `52px` z ikoną: „Przenieś…”, „Wyżej” i „Niżej” (gdy w posiłku jest więcej dań; na krańcach wygaszone, arkusz zostaje otwarty i ogłasza „Przesunięto niżej: pozycja 2 z 2.”), „Porcje” i „Notatka” z bieżącą wartością po prawej, „Zmień nazwę” (tylko bez przepisu), „Otwórz przepis” i „Usuń” w kolorze błędu. Każda pozycja przechodzi do własnego kroku z „‹ Wróć”: wybór dnia i posiłku („Przenieś: środa, kolacja”, wygaszony dla tego samego miejsca), licznik porcji, pole notatki (do 200 znaków z licznikiem), pole nazwy. Usunięcie to ramka na papierze z pytaniem, „Tak, usuń” (czerwony) i „Anuluj”. Bez okien przeglądarki.
- **Ugotowane danie:** pełna pastylka „ugotowane” (`accent` z tekstem `on-accent`) w miejscu „na liście”. Menu dania zaczyna się od „Ugotowane”, a w podglądzie to jedyna główna akcja, przed „Otwórz przepis”. Po ugotowaniu oba mówią „Ugotowane: zobacz lub cofnij” (w podglądzie drugorzędna). Arkusz zastępuje menu, a po zamknięciu fokus wraca na „⋯” dania.
- **Fokus:** po zamknięciu arkusza fokus wraca do „⋯” dania, także gdy danie zmieniło dzień; zamknięty podgląd oddaje go tytułowi dania. Kolejny krok w arkuszu dostaje fokus na tytule. Nowe danie dostaje fokus, gdy serwer nada mu identyfikator. Po usunięciu fokus przechodzi na następne danie w posiłku albo na „+” komórki.
- **Do listy zakupów:** drugorzędny przycisk z ikoną koszyka w nagłówku, za „Ten tydzień” (także na telefonie). Otwiera tę samą szufladę / arkusz od dołu co „Dodaj do listy zakupów” w przepisie (`<details>`, działa bez JavaScriptu), tytuł „Tydzień na listę” i „Zamknij”. Na górze ramka na papierze z rogiem `12px` i dwoma polami wyboru po `44px`: „Uwzględnij zapasy” (włączone) i „Uwzględnij już dodane” (wyłączone, z wyciszoną liczbą dodanych dań). Wiersz produktu: pole wyboru 44×44, nazwa zakupowa wagą 650 (z pastylką „zwykle w domu”, gdy dotyczy), pod nią ilość i jednostka obok siebie (po pół szerokości, `44px`; ilość to brakująca ilość zaokrąglona w górę do tego, co się kupuje; gdy nieznana albo zapasy pokrywają całość, potrzebna; bez ilości puste), a pod polami wyciszone `0.8125rem`: „potrzeba 1000 g · w zapasach 500 g” albo „… w zapasach 2 opak., nie wiadomo, czy wystarczy” (tylko gdy zapasy mają ten produkt) i „z: Zupa krem z dyni, Curry z dynią”. Odznaczony wiersz ma przekreśloną nazwę i przygaszone pola. Pod listą wyciszone „Zaznaczone: N” i główny „Dodaj 2 pozycje do listy” („Zaznacz składniki”, gdy nic). Po dodaniu: „Dodano 2 pozycje do listy zakupów. Przejdź do listy”, a dania dostają pastylkę „na liście”. Odmowa ponownego dodania tygodnia to czerwone zdanie nad licznikiem. Puste stany jednym wyciszonym zdaniem: tydzień bez dań z przepisów, wszystko już na liście (z podpowiedzią o „Uwzględnij już dodane”). Po wysłaniu bez JavaScriptu odpowiedź stoi w nagłówku pod tytułem, bo strona wraca z zamkniętym arkuszem.
- **Odświeżanie:** jak w Zakupach, co około 15 sekund. Przeciąganie i otwarty arkusz wstrzymują odświeżenie (`data-pause-refresh`). W trakcie zapisu siatka ma `aria-busy`.
- **Bez gospodarstwa:** cicha karta z ikoną kalendarza „Jadłospis jest wspólny dla gospodarstwa” i „Utwórz gospodarstwo”.
- **Importuj:** drugorzędny link ze strzałką do tacki w nagłówku, za „Do listy zakupów” (na telefonie w tym samym rzędzie). Prowadzi na osobną stronę `/jadlospis/import` z „‹ Jadłospis” i tytułem „Import jadłospisu”. Strona to jedna kolumna kart (`max-width` `40rem` dla formularzy, `60rem` dla podglądu), każdy krok to zwykły formularz, więc działa bez JavaScriptu.
- **Import, krok 1:** biała karta z jednym wyciszonym zdaniem o formacie, polem pliku (przycisk wyboru jak drugorzędny), separatorem „ALBO” (małe wersaliki między włosowymi liniami) i polem „Wklej JSON” czcionką o stałej szerokości. Błędy pliku stoją nad „Pokaż podgląd” w czerwonej ramce (tło błędu w 6%, róg `12px`): pogrubione zdanie i lista komunikatów z miejscem w pliku. Wklejony tekst zostaje w polu po błędzie. Plik ponad 256 KB jest odrzucany jeszcze przed wysłaniem.
- **Import, krok 2 (podgląd):** nagłówek „Podgląd” z wyciszonym podsumowaniem „7 dni · 12 dań · 3 nowe przepisy”, potem tygodnie (zakres dat jak w przełączniku) z dniami jako białe karty w siatce `auto-fill` (min. `13.5rem`; na telefonie jedna kolumna). W karcie dnia posiłki w kolejności siatki z etykietą małymi wersalikami, a dania jako małe ramki: tytuł wagą 700, pod nim pastylka i porcje, niżej notatka. Pastylki: „nowy przepis” (bursztyn `warn-soft`), „z książki przepisów” (`soft`, zieleń), „bez przepisu” (`track`, wyciszona). Pod siatką karta „Nowe przepisy”: zdanie o skutku odznaczenia i wiersze `52px` z polem wyboru, tytułem i „8 składników · 4 porcje”; odznaczony tytuł jest przekreślony i wyciszony. Przepisy z pliku, które gospodarstwo już ma, są wymienione bez pola wyboru („Jest już w książce przepisów…”). Gdy w dniach są już dania, karta „W tych dniach są już dania” z listą dni i liczb (bursztyn) i dwoma wyborami `44px`: „Dopisz do istniejących dań” (domyślnie) i „Zastąp dania w tych dniach”. Na końcu „Zatwierdź import” (główny) i „Wróć” (drugorzędny, wraca do pustego kroku 1). Na telefonie przyciski dzielą szerokość.
- **Import, krok 3:** karta z zielonym znacznikiem, „Import zakończony”, zielonym komunikatem serwera i linkami „Otwórz tydzień 14–20 grudnia 2026” (główny, po jednym na tydzień) oraz „Importuj kolejny plik”. Powtórnie wysłane zatwierdzenie kończy się tą samą kartą z „Ten import był już zapisany.” i linkiem do jadłospisu.
- **Ikona modułu:** kartka kalendarza z dwoma uchwytami i czterema kreskami wpisów, z tej samej rodziny konturowej.

### Zakupy

Jedna wspólna lista gospodarstwa, używana w sklepie z telefonem w jednej ręce. Na telefonie to jedna kolumna na cały ekran. Na szerokim ekranie działy stoją w dwóch kolumnach, a obok pasek „bez wydatku”, suma i „Kupione” (opis w sekcji Layout).

- **Szybki wpis:** na górze pole `52px` z tekstem `1.08rem`, placeholder „np. mleko 2 l”, obok główny przycisk z plusem („Dodaj”; na telefonie sam plus 52×52). Enter dodaje pozycję i zostawia fokus w polu, więc można dopisywać dalej. Bez JavaScriptu to zwykły formularz. Wklejenie kilku linii zamienia pole w obszar tekstu z podpowiedzią „Każda linia to osobna pozycja” i linkiem „Wróć do jednego pola”.
- **Działy:** jedna biała karta, pozycje w działach w kolejności sklepu: warzywa i owoce, pieczywo, nabiał, mięso i ryby, produkty suche, mrożonki, napoje, chemia i dom, inne. Nagłówek działu to małe wersaliki w kolorze wyciszonym z liczbą pozycji. Puste działy znikają.
- **Wiersz:** cały wiersz (co najmniej `60px`) jest jednym przyciskiem, który odhacza pozycję: kwadrat `1.6rem` z rogiem `8px` w obrysie pól, po odhaczeniu zielony z białym ptaszkiem. Nazwa ma `1.08rem`. Pod nią, jeśli pozycja przyszła z przepisu, wyciszona linia „z przepisu: Zupa krem z dyni”. Po prawej ilość wagą 750 („1,5 kg”, „1½”). Na końcu ołówek 44×44 otwiera edycję. Odhaczenie działa od razu, także bez sieci, i przenosi pozycję do „Kupione”.
- **Edycja:** pod wierszem, na papierze z rogiem `12px`: nazwa na całą szerokość, ilość i jednostka obok siebie, dział, potem „Zapisz” (główny) i „Anuluj”. Pod spodem cichy „Usuń z listy” w kolorze błędu, bez potwierdzenia, bo pozycję łatwo dopisać ponownie. Otwarty jest najwyżej jeden wiersz, a ołówek zmienia się w strzałkę w górę.
- **Kupione:** zwinięta sekcja „Kupione (N)” w osobnej karcie pod listą, razem z szacowaną sumą; na szerokim ekranie obok listy. Pozycje są w niej przekreślone i wyciszone, najnowsze na górze. Dotknięcie przywraca pozycję. Pod nimi drugorzędny przycisk „Wyczyść kupione”, który otwiera w miejscu ramkę na papierze z pytaniem, „Tak, wyczyść” (czerwony) i „Anuluj”.
- **Do zapasów:** gdy w „Kupione” są pozycje, których jeszcze nie ma w zapasach, przed „Wyczyść kupione” stoi drugorzędny „Przenieś do zapasów” z ikoną pudełka ze strzałką w dół (oba w jednym rzędzie, na wąskim telefonie jeden pod drugim). Otwiera tę samą szufladę / arkusz od dołu co „Dodaj do listy zakupów” (tytuł „Do zapasów”, „Zamknij”), pod tytułem wyciszone zdanie „Popraw ilość, jeśli kupiono inaczej. Termin jest opcjonalny.”. Wiersz pozycji: pole wyboru 44×44 (domyślnie zaznaczone), nazwa wagą 650 i wyciszone źródło ilości („na liście 2 l”, „z paragonu 2 szt.” albo obie: „na liście 1 l · z paragonu 2 szt.”; dopisek zawija się pod nazwę), a pod nią cztery pola dwa na dwa (`44px`, etykiety małe i wyciszone; przy opakowaniach i sztukach między nimi „Opakowanie ma” z ostatnią znaną wielkością): „Ilość” (z paragonu, inaczej z listy, 1 gdy pozycja nie miała ilości), „Jednostka”, „Termin (opcjonalnie)” jako natywna data i „Miejsce” zgadnięte z nazwy. Odznaczony wiersz ma przekreśloną nazwę i przygaszone pola. Główny przycisk mówi, ile pozycji przeniesie („Przenieś 2 pozycje”). Po zapisie arkusz się zamyka, a pod „Kupione”, poza zwijaną sekcją, zielone „Przeniesiono 2 pozycje do zapasów. **Zobacz zapasy**” zostaje do wyczyszczenia kupionych (gdy arkusz znika, bo nic nie zostało, fokus przechodzi na ten komunikat; błąd z serwera stoi w tym samym miejscu, więc widać go też bez JavaScriptu). Przeniesiona pozycja ma pod nazwą pastylkę „w zapasach” (`soft`, zieleń, `.75rem`, waga 700) i nie wraca do arkusza; gdy wszystko przeniesiono, przycisk znika. Bez JavaScriptu arkusz i formularz działają, przenosząc wartości domyślne.
- **Propozycja wydatku:** po wyczyszczeniu nad listą pojawia się spokojna karta z chipem Żywności: „Zapisz wydatek za zakupy?” i jedno zdanie, że bez zapisu budżet się nie zmieni. Fokus przechodzi na jej tytuł. „Dodaj wydatek” otwiera zwykły wpis wydatku z opisem „Zakupy spożywcze”, kategorią Żywność i dzisiejszą datą. Kwotę wpisuje domownik albo „Ze zdjęcia” (ten sam przycisk, plakietki i ramka uwag co w Budżecie): paragon wypełnia kwotę, datę i opis (sprzedawca), a kategoria zostaje Żywność; inna kategoria z paragonu to tylko uwaga „Paragon wygląda na kategorię X — sprawdź.”. „Nie teraz” (cichy) zamyka kartę. Gdy w propozycji jest szkic, ten sam przycisk mówi „Odrzuć szkic” i usuwa go razem z kartą. Po odczycie z kompletem pól fokus trafia na nagłówek arkusza „Nowy wydatek” (`tabIndex={-1}`), a nie na zapis, więc na telefonie widać początek formularza i „Ze zdjęcia”. Aplikacja nigdy nie zapisuje wydatku sama.
- **Puste stany:** pusta lista to cicha karta „Lista jest pusta” z linkiem „Wybierz przepis”. Gdy wszystko kupione, karta mówi „Wszystko kupione. Nowe pozycje pojawią się tutaj.” nad sekcją „Kupione”. Bez gospodarstwa karta z ikoną koszyka mówi „Lista zakupów jest wspólna dla gospodarstwa” i prowadzi do „Utwórz gospodarstwo”.
- **Odświeżanie:** otwarta lista co około 15 sekund pobiera stan z serwera (`router.refresh()`), ale tylko gdy karta przeglądarki jest widoczna, żadne pole tekstowe nie ma fokusu, żaden wiersz nie jest w edycji (`data-pause-refresh`) i nie jest otwarty arkusz. Po powrocie do karty odświeża się od razu. Otwarte sekcje, edycja i propozycja wydatku przetrwają odświeżenie. Dzięki temu dwie osoby w jednym sklepie widzą nawzajem swoje odhaczenia.
- **Bez połączenia:** pastylka przypięta do dołu ekranu (`44px`, `warn-soft`, obrys `warn-line`, waga 650, cień jak szuflada w wersji lekkiej): „Bez połączenia · 3 zmiany czekają”. Leży nad listą, więc żaden wiersz się nie przesuwa, a strona ma pod listą zapas miejsca. Inne powody: „Serwer nie odpowiada”, „Sesja wygasła” z linkiem „Zaloguj się”. Bez czekających zmian mówi, z kiedy są dane: „Bez połączenia · lista z 14:32”, z innego dnia „lista z 27 grudnia, 14:32”. Po wysłaniu przez 3 sekundy zielone „Zapisano” (`soft`). Zwykłe odhaczenie z siecią nic nie pokazuje. Zmiany, których nie zapisano, wypisuje nad pastylką biała karta „Nie wszystko się zapisało” (róg `12px`, do `30rem`) z jednym zdaniem na pozycję i drugorzędnym „Rozumiem”. Oba miejsca to `role="status"`. W arkuszach i potwierdzeniu czyszczenia powód stoi nad wyłączonym przyciskiem zapisu.
- **Czeka na wysłanie:** pozycja dopisana bez sieci stoi w swoim dziale jak każda inna. Pod nazwą ma wyciszony znak z zegarem „czeka na wysłanie” (`.875rem`), który pojawia się po sekundzie, żeby zwykłe dopisanie z siecią nie mrugało. Ołówek otwiera na papierze jedno zdanie i cichy przycisk w kolorze błędu: „Usuń z listy”, a przy sumie z pozycją z listy „Cofnij dopisanie” nad zwykłą edycją.
- **Lista otwarta bez sieci:** ta sama lista, ale z ramy zostaje sam zielony pasek ze znakiem Life OS, bo moduły potrzebują serwera. Pod tytułem „Dom · lista z 14:32”. Paska wydatku nie ma. Gdy sieć wróci w trakcie pisania, pastylka mówi „Połączenie wróciło” z „Odśwież listę”.
- **Na Pulpicie:** opcjonalna karta „Lista zakupów” (opis w sekcji Pulpit) pokazuje skrót listy i ten sam szybki wpis.

- **Zwykła cena:** pod nazwą pozycji do kupienia wyciszone „zwykle ok. 7,99 zł” (`.875rem`), a nad „Kupione” jedna linia „Szacowana suma: **ok. 85 zł** · bez cen: 4 pozycje”. Bez wykrzykników i kolorów: to podpowiedź.
- **Ceny** (`/zakupy/ceny`, drugorzędny przycisk „Ceny” w nagłówku): jedna karta, produkty od `68rem` w dwóch, a od `96rem` w trzech kolumnach, czytane wierszami. Strona produktu ma od `68rem` dwie kolumny: podsumowanie, sklepy i wykres, a obok zakupy i „Nazwa i łączenie”. Wiersz produktu jest linkiem: nazwa i cena wagą 750, pod spodem dzień ze sklepem i cena za kg, niżej zakres i najtańszy sklep. „Podrożało” i „potaniało” to pastylka w łupku (`slate-soft`), nie w ochrze ani czerwieni, bo to nie jest stan do naprawienia.
- **Wykres cen:** punkty w czasie na wspólnej osi. Sklep poznaje się po kształcie (koło, pusty kwadrat, trójkąt, pusty romb), nie po barwie: wszystkie są w głębokiej zieleni, a zakupy w jednym sklepie łączy cienka linia. Trzy najczęstsze sklepy mają własny kształt, reszta to „Inne sklepy”. Rysuje go serwer, bez JavaScriptu. Czytnik go pomija, bo te same dane ma tabela „Zakupy” pod nim.

### Zapasy

To, co jest w domu, czytane przy otwartej lodówce. Ten sam układ co Zakupy: szybki wpis na górze, wiersze `60px` na białej karcie, na szerokim ekranie miejsca w dwóch kolumnach i „Termin się kończy” obok.

- **Szybki wpis:** pole jak w Zakupach (placeholder „np. ryż 2 opak. po 500 g”, plus 52×52 na telefonie), a pod nim dwa pola obok siebie (po pół szerokości, `44px`): „Termin (opcjonalnie)” jako natywna data i „Miejsce” z opcją „dobierz samo”. Po udanym dodaniu termin i miejsce wracają do pustych, żeby data nie przeszła na kolejny produkt. Wklejone linie dzielą jeden termin i miejsce. Bez JavaScriptu to zwykły formularz.
- **Termin się kończy:** osobna karta nad listą, tylko gdy coś się kończy. Tytuł karty z liczbą („4 produkty”). Wiersz to kropka tonu, nazwa, ilość partii o najbliższym terminie (waga 750) i termin słowem: „po terminie 2 dni” w czerwieni błędu, „dziś”, „jutro”, „za 3 dni” w ochrze (waga 650), „za 5 dni” do tygodnia wyciszone z pustym kółkiem. Na telefonie termin schodzi pod nazwę, od `36rem` stoi w kolumnie po prawej. Dotknięcie wiersza rozwija produkt na liście i przewija do niego. Obok wiersza link „Przepisy z tym produktem”: między `52rem` a `68rem` słowami (`.875rem`, waga 650), na telefonie i w kolumnie bocznej jako garnek 44×44 z tą samą nazwą dla czytnika. Na telefonie widać trzy najpilniejsze produkty, a resztę odsłania „Pokaż wszystkie (5)” przy tytule, żeby zapasy zaczynały się na pierwszym ekranie; bez JavaScriptu widać wszystkie. Link prowadzi do „Z tego, co mam” z `?produkt=`.
- **Miejsca:** jedna biała karta z sekcjami Lodówka, Zamrażarka, Szafka, Inne (nagłówki jak działy w Zakupach, małe wersaliki z liczbą). Puste miejsca znikają. Produkt stoi w miejscu partii o najbliższym terminie.
- **Wiersz produktu:** nazwa `1.08rem`, pod nią wskazówka terminu (blisko: słowem w tonie, daleko: „do 22 grudnia”, bez terminu nic), po prawej suma wagą 750 („2 opak. po 500 g”, a pod nią wyciszone „razem 1 kg”, gdy wiadomo, ile mieszczą opakowania; różne wielkości to samo „3 opak.”) i dwa przyciski 48×48 z rogiem `12px` na włosowej linii: minus i plus z rodziny ikon („Zmniejsz: mleko”, „Zwiększ: mleko” dla czytników). Zmiana działa od razu (optymistycznie). Minus przy zerze jest wygaszony. Poniżej `24rem` przyciski mają 44×44.
- **Partie:** dotknięcie nazwy rozwija pod wierszem „2 partie, najpierw te z najbliższym terminem” (przy jednej partii tego zdania nie ma) i listę na papierze z rogiem `12px`: ilość wagą 750, „do 10 grudnia, za 2 dni · Lodówka” i ołówek 44×44. Edycja to biała ramka w papierze: ilość z jednostką, „Opakowanie ma (opcjonalnie)” na całą szerokość (ilość i jednostka obok siebie, tylko dla opakowań, sztuk i bez jednostki; pod pustym polem cichy przycisk „Ostatnio 500 g”), miejsce, termin („puste = bez terminu”), „Zapisz” i „Anuluj”, a pod nią cichy „Usuń partię” w kolorze błędu z potwierdzeniem w miejscu („Tak, usuń” czerwony, „Anuluj”).
- **Konflikt:** gdy ktoś zmienił partię w międzyczasie, nad przyciskami pojawia się ochrowa ramka (`warn-soft`, obrys `warn-line`): pogrubione zdanie z serwera, „Teraz zapisane: 1 l · do 10 grudnia · Lodówka” i cichy „Wczytaj zapisane wartości”. Pola zachowują to, co wpisał domownik. Ponowne „Zapisz” nadpisuje nową wersję.
- **Z listy zakupów:** kupione pozycje trafiają tu tylko przez „Przenieś do zapasów” na liście (opis w sekcji Zakupy), do miejsca wybranego w arkuszu.
- **Skończyło się:** zwinięta sekcja „Skończyło się (N)” na dole karty, jak „Kupione”. Nazwa wyciszona, obok drugorzędny „Dodaj do listy zakupów” z ikoną koszyka i cichy „Usuń” w kolorze błędu. Usunięcie otwiera ramkę z pytaniem w miejscu. Po dodaniu do listy pod wierszem: „Dodano „mleko” do listy zakupów. Przejdź do listy”. Na telefonie przyciski schodzą pod nazwę.
- **Puste stany:** pusta spiżarnia to cicha karta „Zapasy są puste” i zdanie „Dodaj pierwsze produkty, np. „jajka 10”.”. Bez gospodarstwa karta z ikoną słoika mówi „Zapasy są wspólne dla gospodarstwa” i prowadzi do „Utwórz gospodarstwo”.
- **Odświeżanie:** jak w Zakupach. Otwarta edycja partii i potwierdzenie usunięcia wstrzymują odświeżenie (`data-pause-refresh`), więc wersja partii w formularzu się nie zmienia pod palcami.
- **Ikona modułu:** słoik z wieczkiem i dwiema opaskami, z tej samej rodziny konturowej.
- **Wejście do przeglądu:** drugorzędny przycisk „Przegląd zapasów” z ikoną podkładki z ptaszkiem po prawej stronie nagłówka (na telefonie obok tytułu, gdy się mieści).

#### Przegląd zapasów

Cotygodniowe sprawdzenie przy lodówce (`/zapasy/przeglad`). Jeden formularz, jeden zapis. Ten sam układ co Zapasy (na szerokim ekranie obok listy stoją „Dopisz brakujące” i zapis, przyklejone do góry), bez automatycznego odświeżania, żeby wersje partii nie zmieniały się pod palcami.

- **Nagłówek:** „Przegląd zapasów”, nazwa gospodarstwa i cichy „Wróć do zapasów” ze strzałką. Pod nim wyciszone zdanie, co tu się robi.
- **Wiersz partii:** jedna partia na wiersz `60px` w białej karcie, sekcje miejsc jak w Zapasach, a na końcu „Skończyło się” (produkty z zerem, żeby dało się je uzupełnić). Po lewej nazwa `1.08rem` i wskazówka terminu w tonie; produkt z kilkoma partiami ma przy każdej „bez terminu” albo termin, a miejsce tylko wtedy, gdy różni się od miejsca produktu. Po prawej pole ilości `5rem` × `44px` (na telefonie `4.25rem`; wyrównanie do prawej, cyfry proporcjonalne, waga 650, `inputmode=decimal`), obok niego we własnej kolumnie wyciszona jednostka i cichy „Wyzeruj”, wygaszony przy zerze. Czytniki słyszą „Ilość: mleko” i „Wyzeruj: mleko”, a przy kilku partiach także termin.
- **Zmienione:** pole zmienionej partii dostaje obrys i tło `accent` / `soft`, a pod nazwą pojawia się pastylka „zmienione” (`soft`, zieleń, `.75rem`, waga 700). Pastylka stoi w kolumnie nazwy, więc nie poszerza wiersza.
- **Dopisz brakujące:** osobna biała karta z etykietą, polem wielowierszowym (placeholder „np. jajka 10 / ryż 2 opak. po 500 g”) i podpowiedzią „Każda linia to osobny produkt”.
- **Pasek zapisu:** od `68rem` zwykła karta obok listy, pod „Dopisz brakujące”. Od `52rem` do `68rem` przyklejona do dołu biała karta z cieniem (`sticky`, `1rem` od dołu): po lewej „Zmienione: 2, do dopisania: 1” (liczby wagą 750, przy zmianach w zieleni) i komunikat serwera, po prawej „Zapisz przegląd” `48px`. Poniżej `52rem` to pasek przybity do dołu ekranu na całą szerokość z włosową linią u góry i `safe-area-inset-bottom`; strona ma od dołu zapas, żeby pole dopisywania nie chowało się pod paskiem.
- **Konflikt:** pod wierszem ochrowa ramka (`warn-soft`, obrys `warn-line`), pole ilości dostaje obrys w ochrze: „Ktoś zmienił w międzyczasie: teraz 2, Ty chciałeś 3.” i dwa przyciski: drugorzędny „Zostaw ich wartość” (pole wraca do zapisanej wartości) i cichy „Zapisz moją” (wartość zostaje i zapisze się przy następnym „Zapisz przegląd”). Pierwszy konflikt przewija się do środka ekranu. Gdy ktoś wpisał w międzyczasie dokładnie tę samą ilość, nie ma czego rozstrzygać: wiersz po cichu przyjmuje zapisaną wersję. Partia usunięta w międzyczasie znika z listy, a nad kartą stoi ochrowa ramka „Ta partia została usunięta: mleko.” (bez JavaScriptu: „Jedna z partii została w międzyczasie usunięta.”).
- **Bez JavaScriptu:** zwykłe pola i zapis działają. „Wyzeruj” jest wygaszony, licznika nie ma, a przy konflikcie zamiast przycisków jest zdanie „W polu jest teraz zapisana wartość. Wpisz swoją i zapisz ponownie.”
- **Wyjście:** z niezapisanymi zmianami (zmienione pola albo tekst do dopisania) przeglądarka pyta przed opuszczeniem strony (`beforeunload`).

### Gospodarstwo

Tytuł ekranu to nazwa gospodarstwa, pod nim „Domownicy i zaproszenia”.

- **Domownicy:** wiersz z plakietką osoby (barwa jak w zadaniach i budżecie), imieniem, dopiskami „· Ty” i „· właściciel” oraz e-mailem. Właściciel ma przy domownikach „Usuń domownika”. Pozostali widzą listę bez akcji i zdanie, że zapraszać i usuwać może właściciel.
- **Zaproś domownika** (tylko właściciel): pole e-mail i „Wyślij zaproszenie”, pod nimi oczekujące zaproszenia z „Anuluj zaproszenie”.
- **Nowe gospodarstwo:** nazwa i „Utwórz gospodarstwo”. Na nowym koncie to jedyna karta pod tytułem „Twoje gospodarstwo” i zarazem pierwszy krok. Po utworzeniu aplikacja wraca do Zadań w nowym gospodarstwie.
- **Bez prawa do założenia gospodarstwa:** ta sama karta nazywa się „Jak dołączyć do gospodarstwa” i zamiast formularza ma trzy krótkie akapity: poproś o zaproszenie na adres konta (adres pogrubiony), poproś administratora o własne, prywatne zadania i kalendarz działają (z linkami). W ramie i pustych stanach modułów link „Utwórz gospodarstwo” ma wtedy nazwę „Jak dołączyć do gospodarstwa”. Osoba, która ma już gospodarstwo, widzi w karcie jedno zdanie, a przełącznik nie ma „Nowe gospodarstwo”.
- **Kto może zakładać gospodarstwa** (Zaproszenia do aplikacji, tylko administrator): druga karta pod zaproszeniami. Pole e-mail z drugorzędnym „Pozwól zakładać gospodarstwa”, pod nim odpowiedź, która dostaje fokus, i lista osób z cichym „Odbierz prawo”.

### Konto

Tytuł „Konto”, pod nim „Twoje dane, wygląd, hasło, urządzenia i powiadomienia”. Karta „Powiadomienia” zaczyna się od stanu tego urządzenia z jednym głównym przyciskiem, a pod włosową linią ma ustawienia całego konta: pola wyboru z krótkim opisem pod nazwą i jeden „Zapisz ustawienia”.

- **Dane:** adres e-mail jako tekst, pod nim pole imienia i drugorzędne „Zapisz imię”.
- **Wygląd:** jedno zdanie i trzy segmenty na torze: „Jak w systemie”, „Jasny”, „Ciemny”. Dotknięcie zmienia motyw od razu, bez przycisku i potwierdzenia. „Zapisz wygląd” widać tylko bez JavaScriptu.
- **Hasło:** zwinięte do drugorzędnego „Zmień hasło”. Po rozwinięciu trzy pola, zaznaczone „Wyloguj pozostałe urządzenia” i główny przycisk „Zapisz nowe hasło”. Po udanej zmianie formularz się zwija, a fokus przechodzi na odpowiedź nad nim. Gdy osoba ma link kalendarza, pod spodem jest niezaznaczone „Wyłącz też link kalendarza” z jednym zdaniem wyjaśnienia. To samo pole stoi nad „Wyloguj pozostałe” w Urządzeniach. Błąd stoi nad przyciskiem, a fokus wraca do pola, którego dotyczy.
- **Urządzenia:** wiersz z nazwą („iPhone · Safari”), datą logowania i ostatniej aktywności. Bieżące stoi pierwsze z dopiskiem „· To urządzenie” i nie ma przycisku. Od razu widać trzy: bieżące i dwa ostatnio używane; resztę rozwija ciche „Pokaż wszystkie (6)”. Pozostałe mają ciche „Wyloguj”, a pod listą jest drugorzędne „Wyloguj pozostałe”. Fokus przechodzi na odpowiedź, bo wiersz z przyciskiem znika.
- **Eksport danych:** krótki opis, co jest w pliku, i drugorzędne „Pobierz moje dane”.

### Strony błędów

Ekran jak logowanie: biała karta (do `25rem`) na środku papieru, bez ramy aplikacji, bo rama wymaga danych, które mogły się nie wczytać. Znak aplikacji z nazwą „Life OS”, tytuł `1.65rem`, jedno zdanie o tym, co się stało, i przyciski obok siebie. Bez ilustracji, kodów HTTP i szczegółów technicznych.

- **Nie ma takiej strony** (404): główny „Wróć do Pulpitu”. Ten sam tekst dla złego adresu, usuniętej rzeczy i braku dostępu, żeby nie zdradzać, co istnieje.
- **Bez połączenia:** jedno zdanie i, gdy jest zapisana lista zakupów, główny „Otwórz listę zakupów” (w zdaniu nazwa gospodarstwa i godzina danych), a obok drugorzędny „Spróbuj ponownie”. Bez zapisanej listy „Spróbuj ponownie” jest główny. Karta znika sama, gdy sieć wróci.
- **Coś poszło nie tak** (błąd): główny „Spróbuj ponownie”, drugorzędny „Wróć do Pulpitu”, pod nimi wyciszony „Kod błędu: …”, jeśli serwer go nadał.

### Wpis wydatku

Na desktopie szuflada z prawej (`min(27rem, 100vw)`, wjazd 280 ms), na telefonie arkusz od dołu z rączką (do `100dvh − 2.5rem`, wjazd od dołu). Nagłówek arkusza jest przyklejony. Natywny dialog blokuje fokus i przewijanie strony pod spodem, zamyka się przez Escape i oddaje fokus przyciskowi otwierającemu. Bez JavaScriptu formularz rozwija się w miejscu. Przy wyborze wspólnej puli pojawia się kwota dostępna na zakupy.

## Do's and Don'ts

### Do:

- **Do** trzymaj każdy moduł w ramie: zielony pasek od `60rem`, górny pasek z menu poniżej.
- **Do** mów kwotą i słowem jednocześnie: „Zostało …”, „blisko limitu · zostało …”, „ponad limit o …”.
- **Do** rysuj ikony z jednej rodziny konturowej (24px, kreska 1.8, zaokrąglone końce i łączenia) w `currentColor`.
- **Do** nadawaj barwę kategorii przez jej tokeny (`cat-*`, `cat-*-soft`) na chipie, ikonie i pasku.
- **Do** utrzymuj co najmniej `44px` dla przycisków, pól i pastylek filtrów oraz zielony obrys fokusu.
- **Do** wyłączaj ruch (szuflada, arkusz, słoik, strzałka) przy `prefers-reduced-motion`.

### Don't:

- **Don't** dawaj ochry żadnej kategorii ani dekoracji. Należy do stanów uwagi.
- **Don't** wypełniaj przycisków ani linków barwą kategorii.
- **Don't** stawiaj drugiej kwoty w stopniu `amount-display` na tym samym ekranie.
- **Don't** wracaj do białego paska bocznego ani do strony z sekcjami ułożonymi w stos.
- **Don't** dodawaj głębszych cieni kartom spoczywającym na papierze.
- **Don't** wpisuj koloru poza blokiem tokenów i nie dodawaj tokenu bez wartości na noc.
- **Don't** zastępuj ikon znakami tekstowymi ani emoji.
