import { baseLabels, type PriceBase } from "@/modules/kitchen/prices/package";
import type { Purchase } from "@/modules/kitchen/prices/stats";
import { inputAmount } from "@/modules/budget/plan";
import { dayText, perBase, unknownShop } from "./price-text";

/** A shop is told by its shape, not by a color. The last one stands for all the other shops. */
const shapes = [
  <circle key="0" cx="6" cy="6" r="4.6" />,
  <rect key="1" x="1.7" y="1.7" width="8.6" height="8.6" className="hollow" />,
  <path key="2" d="M6 .9 11.2 10.4H.8z" />,
  <path key="3" d="M6 .8 11.2 6 6 11.2.8 6z" className="hollow" />,
];
const Shape = ({ index }: { index: number }) => (
  <svg className="price-mark" viewBox="0 0 12 12" width="14" height="14" aria-hidden="true" focusable="false">{shapes[index]}</svg>
);
const others = "Inne sklepy";
/** More points than this only cover each other; the table has them all. */
const maxPoints = 60;

/** Round steps for the price axis, in grosze: two to five lines over the prices. */
function ticks(min: number, max: number): number[] {
  const span = Math.max(max - min, max * 0.1, 10);
  const rough = span / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= rough)!);
  const first = Math.max(0, Math.floor(min / step)) * step;
  const list = [first];
  while (list.at(-1)! < max || list.length < 2) list.push(list.at(-1)! + step);
  return list;
}

/** Which shape each shop has: the three most visited ones have their own. */
function series(purchases: readonly Purchase[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { shop } of purchases) counts.set(shop ?? unknownShop, (counts.get(shop ?? unknownShop) ?? 0) + 1);
  const shops = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pl")).map(([shop]) => shop);
  return new Map(shops.map((shop, index) => [shop, shops.length <= shapes.length ? index : Math.min(index, shapes.length - 1)]));
}

/** Comparable prices over time. Drawn on the server, without JavaScript; for a screen reader the table below says the same. */
export function PriceChart({ purchases: all, base }: { purchases: readonly Purchase[]; base: PriceBase }) {
  const purchases = all.slice(-maxPoints);
  const shapeOf = series(purchases);
  const values = purchases.map(({ priceMinor }) => Number(priceMinor));
  const lines = ticks(Math.min(...values), Math.max(...values));
  const [low, high] = [lines[0], lines.at(-1)!];
  const time = (day: string) => Date.parse(`${day}T00:00:00Z`);
  const [start, end] = [time(purchases[0].day), time(purchases.at(-1)!.day)];
  const x = (day: string) => (end === start ? 50 : ((time(day) - start) / (end - start)) * 100);
  const y = (minor: number) => 100 - ((minor - low) / (high - low)) * 100;
  const shown = [...new Set(shapeOf.values())].sort();
  const name = (shape: number) => {
    const shops = [...shapeOf].filter(([, index]) => index === shape).map(([shop]) => shop);
    return shops.length === 1 ? shops[0] : others;
  };

  return (
    <figure className="price-chart">
      <figcaption>Cena w zł za {baseLabels[base]}{all.length > purchases.length && ` · ostatnie ${maxPoints} zakupów`}</figcaption>
      <ul className="price-legend">
        {shown.map((shape) => <li key={shape}><Shape index={shape} />{name(shape)}</li>)}
      </ul>
      <div className="price-plot" aria-hidden="true">
        {lines.map((line) => <span key={line} className="price-line" style={{ top: `${y(line)}%` }}><span>{inputAmount(BigInt(line))}</span></span>)}
        <div className="price-points">
          <svg className="price-paths" viewBox="0 0 100 100" preserveAspectRatio="none">
            {shown.filter((shape) => name(shape) !== others).map((shape) => (
              <polyline key={shape} vectorEffect="non-scaling-stroke"
                points={purchases.filter(({ shop }) => shapeOf.get(shop ?? unknownShop) === shape).map((p) => `${x(p.day)},${y(Number(p.priceMinor))}`).join(" ")} />
            ))}
          </svg>
          {purchases.map(({ expenseId, day, shop, priceMinor }) => (
            <span key={expenseId} className="price-point" style={{ left: `${x(day)}%`, top: `${y(Number(priceMinor))}%` }}
              title={`${dayText(day)}, ${shop ?? unknownShop}: ${perBase(priceMinor, base)}`}>
              <Shape index={shapeOf.get(shop ?? unknownShop)!} />
            </span>
          ))}
        </div>
      </div>
      <p className="price-days" aria-hidden="true">
        <span>{dayText(purchases[0].day)}</span>{end !== start && <span>{dayText(purchases.at(-1)!.day)}</span>}
      </p>
    </figure>
  );
}
