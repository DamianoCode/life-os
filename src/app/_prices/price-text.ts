import { formatAmount, inputAmount } from "../../modules/budget/plan";
import { baseLabels, type PriceBase } from "../../modules/kitchen/prices/package";
import type { MeasuredRow, PriceTrend } from "../../modules/kitchen/prices/stats";

const dayFormat = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const dayText = (day: string) => dayFormat.format(new Date(`${day}T00:00:00Z`));

export const unknownShop = "sklep nieznany";

export const perBase = (minor: bigint, base: PriceBase) => `${formatAmount(minor)}/${baseLabels[base]}`;

/** "od 36,00 do 42,00 zł/kg", or one price when it never changed. */
export const rangeText = ({ min, max }: { min: bigint; max: bigint }, base: PriceBase) =>
  min === max ? `zawsze ${perBase(min, base)}` : `od ${inputAmount(min)} do ${perBase(max, base)}`;

/** The price people remember: of a package, or of a kilogram for goods sold by weight. `second` compares it. */
export function priceTexts(row: MeasuredRow, base: PriceBase | null): { main: string; second: string | null } {
  const compared = base && row.baseMinor !== null ? perBase(row.baseMinor, base) : null;
  if (row.packMinor !== null) {
    // A plain piece costs the same per piece and per package.
    return { main: formatAmount(row.packMinor), second: row.plain && compared ? "za szt." : compared ?? "za opakowanie" };
  }
  if (compared) return { main: compared, second: `zapłacono ${formatAmount(row.amountMinor)}` };
  return { main: formatAmount(row.amountMinor), second: "ilość nieznana" };
}

export const trendLabel = ({ direction, percent }: PriceTrend) => `${direction === "up" ? "podrożało" : "potaniało"} o ok. ${percent}%`;
