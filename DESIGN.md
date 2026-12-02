---
name: Life OS
description: "Rytm domu. Głęboka zieleń na ciepłej bieli w spokojnym, praktycznym i czytelnym interfejsie."
colors:
  primary: "#285446"
  primary-hover: "#1d4539"
  canvas: "#fafaf7"
  surface: "#ffffff"
  ink: "#263b33"
  muted: "#52635a"
  line: "#d7dfd7"
  control-line: "#788f81"
  soft: "#eaf0e9"
  error: "#9f2d2c"
typography:
  headline:
    fontFamily: "Segoe UI, system-ui, sans-serif"
    fontWeight: 650
    lineHeight: 1.12
    letterSpacing: "-0.05em"
  title:
    fontSize: "1.13rem"
    fontWeight: 650
    lineHeight: 1.5
  body:
    fontFamily: "Segoe UI, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontSize: "0.9rem"
    fontWeight: 600
  action:
    fontSize: "0.9rem"
    fontWeight: 650
  wordmark:
    fontSize: "1.15rem"
    fontWeight: 720
    letterSpacing: "-0.03em"
rounded:
  control: "6px"
  panel: "12px"
spacing:
  row: "0.65rem"
  field-stack: "0.95rem"
  panel-inset: "1.2rem"
  section-gap: "2rem"
  mobile-column-gap: "1.75rem"
  control-min-height: "44px"
components:
  app-canvas:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.surface}"
    typography: "{typography.action}"
    rounded: "{rounded.control}"
    padding: "0.5rem 0.85rem"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.primary}"
    typography: "{typography.action}"
    rounded: "{rounded.control}"
    padding: "0.5rem 0.85rem"
  button-quiet:
    textColor: "{colors.primary}"
    typography: "{typography.action}"
    rounded: "{rounded.control}"
    padding: "0.5rem 0.85rem"
  button-secondary-hover:
    backgroundColor: "{colors.soft}"
  button-quiet-hover:
    backgroundColor: "{colors.soft}"
  field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0.55rem 0.65rem"
    width: "100%"
  scope-link:
    textColor: "{colors.muted}"
    rounded: "{rounded.control}"
    padding: "0.25rem 0.75rem"
  scope-link-current:
    textColor: "{colors.primary}"
    backgroundColor: "{colors.soft}"
  form-panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.panel}"
    padding: "{spacing.panel-inset}"
  task-row:
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    padding: "0.65rem 0"
  budget-table:
    textColor: "{colors.ink}"
    width: "100%"
---

# Design System: Life OS

## Overview

**Creative North Star: "Rytm domu"**

Life OS jest spokojny, praktyczny i czytelny. Głęboka zieleń na ciepłej bieli prowadzi do działań i pokazuje bieżący widok. Tekst i układ pomagają szybko odczytać nazwy zadań, ich stan i kwoty.

Białe panele skupiają uwagę na formularzach i podsumowaniach. Listy i tabele korzystają z płaskiego tła oraz cienkich separatorów. Na węższych ekranach sekcje układają się w jedną kolumnę.

**Key Characteristics**

- Jasne tło, jeden zielony akcent i przygaszona czerwień sygnalizująca problem.
- Proste, dyskretne i łatwe w obsłudze przyciski, pola i panele.
- Wiersze zadań i wydatków oddzielone pojedynczą linią.

Źródło wartości i reguł układu. `@src/app/globals.css`

## Colors

### Primary

- **Głęboka zieleń** (`primary`) wypełnia przyciski główne. Pojawia się też w znaku tekstowym Life OS, linkach, tekście przycisków drugorzędnych i obrysie fokusu.
- **Ciemniejsza zieleń akcji** (`primary-hover`) wypełnia przycisk główny po najechaniu.

### Neutral

- **Ciepła biel** (`canvas`) to tło ekranu. **Biel paneli** (`surface`) wypełnia formularze i pola oraz pełni rolę koloru tekstu na przycisku głównym.
- **Zielonkawy grafit** (`ink`) służy tekstowi podstawowemu. **Zgaszona szarozieleń** (`muted`) oznacza informacje drugiego planu, m.in. daty, liczniki i puste stany.
- **Jasna linia** (`line`) rozdziela wiersze i obrysowuje panele. **Obrys pól** (`control-line`) jest wyraźniejszy i pojawia się też na przyciskach drugorzędnych.
- **Jasna zieleń wyboru** (`soft`) wypełnia bieżący widok nawigacji oraz linki zakresu i przyciski o niższym priorytecie po najechaniu.

### Stany

- **Przygaszona czerwień** (`error`) sygnalizuje błąd formularza i kwotę przekroczenia limitu. Dodatnia różnica ma też znak plus i pogrubienie. Komunikaty o powodzeniu używają głębokiej zieleni.

## Typography

Wspólny stos fontów to Segoe UI z systemowymi zamiennikami. Znak tekstowy Life OS używa tej samej rodziny. Stopień i grubość pisma rozróżniają tytuły, etykiety, akcje i tekst podstawowy.

- **Tytuł ekranu** używa wagi 650 i ciasnego odstępu między literami. Na ekranach zadań i budżetu skalowanie wynika z `clamp(2.15rem, 5vw, 3.25rem)`. Panel logowania i zaproszenia używa stałego `2rem`.
- **Tytuł sekcji** (`title`) wyróżnia grupę listy, formularz lub zestawienie. Legenda w planie budżetu ma ten sam stopień i grubość.
- **Tekst i pola** używają rozmiaru podstawowego. Podpisy dat, liczniki, komunikaty i pomocnicze informacje zajmują około `0.86–0.875rem`.
- **Kwoty** w tabeli, podsumowaniu, polach planu i historii wydatków używają cyfr tabelarycznych. Tabela i pola kwot wyrównują liczby do prawej.

## Layout

- Górny pasek i obszar roboczy używają tego samego limitu szerokości (`70rem`) i płynnych marginesów wewnętrznych (`clamp(1.15rem, 4vw, 2.5rem)`). Znak Life OS jest po lewej, a konto i wylogowanie po prawej.
- Powyżej `42rem` siatka ma płynną kolumnę główną i boczną kolumnę o szerokości `16–20rem`. Odstęp między nimi wynosi `clamp(2rem, 5vw, 4rem)`. Ekran zadań używa jej do listy i formularza, a edycja budżetu do pól planu i podsumowania.
- Przy szerokości do `42rem` siatka przechodzi w jedną kolumnę, a listy zadań poprzedzają formularz. Na wszystkich szerokościach podsumowanie miesiąca w budżecie jest tuż pod wyborem okresu, przed porównaniem i historią. Formularz zakupu otwiera akcja „Dodaj wydatek”. Tabela ma własny obszar przewijania w poziomie.
- Logowanie i zaproszenie mają wyśrodkowany panel o maksymalnej szerokości `25rem`. Na telefonie panel mieści się w szerokości ekranu z odstępem `1.15rem` po bokach.

## Elevation & Depth

Układ jest płaski, z delikatnym podziałem na powierzchnie. Białe panele odcinają się od ciepłego tła obrysem o grubości `1px`. W listach i tabelach cienkie linie utrzymują rytm wierszy. Zieleń bieżącej nawigacji odróżnia stan wybrany.

## Shapes

Kontrolki i linki wyboru mają niewielkie zaokrąglenie (`control`). Większe zaokrąglenie (`panel`) należy do panelu logowania, panelu zaproszenia, formularzy i podsumowania budżetu. Pola i przyciski mają co najmniej `44px` wysokości.

## Components

### Przyciski

Przycisk główny jest zielony z białym tekstem. Przycisk drugorzędny ma biały środek i wyraźniejszy obrys. Wariant dyskretny ma zielony tekst na przezroczystym tle i służy między innymi do ukończenia zadania oraz wylogowania. Zielony obrys fokusu ma grubość `2px` i odsunięcie `3px`. Niedostępny przycisk podczas zapisu jest przygaszony, a część formularzy dodatkowo zmienia etykietę na opis trwającej operacji. `@src/app/forms.tsx`

### Pola i komunikaty

Pola i listy wyboru zajmują całą szerokość formularza. Mają białe wypełnienie, wyraźny obrys i stałą etykietę nad polem. Pola kwot w planie mają etykietę obok wartości. Wybór dnia i miesiąca korzysta z natywnych kontrolek przeglądarki. Błędy są oznaczane jako alert, a komunikaty o powodzeniu jako status. `@src/app/forms.tsx` · `@src/app/budzet/budget-form.tsx`

### Nawigacja zakresu

Przełączniki widoków są linkami zawijanymi do kolejnego wiersza w razie potrzeby. Bieżący link ma jasne zielone tło, obrys i tęższy tekst. Stan aktualnej strony sygnalizuje też `aria-current="page"`. Przejście między zadaniami a budżetem ma postać podkreślonego linku. `@src/app/page.tsx` · `@src/app/budzet/page.tsx`

### Panele i wiersze

Białe, obrysowane panele grupują dodawanie zadania, dodawanie wydatku i podsumowanie zapisanego planu. W widoku zadań tytuł i opcjonalna data są po lewej, a akcja jest po prawej. Ukończenie zmienia tytuł na przygaszony i przekreślony, a akcję na „Przywróć”. `@src/app/page.tsx` · `@src/app/budzet/page.tsx`

### Porównanie wydatków i planu

Tabela używa lewego wyrównania kategorii, prawego wyrównania liczb i osobnego wiersza sumy. Historia poniżej grupuje opis i metadane po lewej, a kwotę po prawej. W przypadku braku planu tabela nadal pokazuje wydaną kwotę. Limit i różnica mają znak „—”. `@src/app/budzet/expense-overview.tsx`

## Do's and Don'ts

- Zachowuj trzy poziomy przycisków. Wypełnienie w głębokiej zieleni sygnalizuje główną akcję formularza.
- Zachowuj białe panele dla formularzy i podsumowań. Wiersze list i tabel oddzielaj cienką linią.
- Utrzymuj minimalną wysokość podstawowych kontrolek i wyraźny obrys przy fokusie klawiaturą.
- Łącz wyróżnienie kolorem z treścią. Przekroczenie limitu ma znak plus, ukończone zadanie ma przekreślenie i akcję przywrócenia, a komunikat formularza opisuje wynik słowami.
