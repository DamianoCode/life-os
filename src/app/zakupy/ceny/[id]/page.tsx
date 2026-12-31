import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { todayInWarsaw } from "@/lib/warsaw-date";
import { formatAmount } from "@/modules/budget/plan";
import { pricesHref } from "@/modules/kitchen/prices/href";
import { baseLabels, productKey } from "@/modules/kitchen/prices/package";
import { readProduct } from "@/modules/kitchen/prices/service";
import { recentMonths, shopPrices, summarize } from "@/modules/kitchen/prices/stats";
import { PriceChart } from "../../../_prices/price-chart";
import { dayText, perBase, priceTexts, rangeText, trendLabel, unknownShop } from "../../../_prices/price-text";
import { ProductEdit, PurchaseTable } from "../../../_prices/product-edit";
import { BackLink, recipeSession } from "../../../_recipes/recipe-page";
import { AppShell } from "../../../app-shell";

export const metadata = { title: "Cena produktu" };
export const viewport = { viewportFit: "cover" };

const pageSize = 50;

export default async function ProductPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ ile?: string | string[] }>;
}) {
  const { id } = await params;
  const { user, households } = await recipeSession();
  const today = todayInWarsaw();
  const product = z.uuid().safeParse(id).success ? await readProduct(user.id, id, today) : null;
  const household = households.find((item) => item.id === product?.householdId);
  if (!product || !household) notFound();
  const { prices, name } = product;
  const { base, purchases } = prices;
  const summary = summarize(prices, today)!;
  const last = priceTexts(summary.last, base);
  const shops = shopPrices(purchases, today);
  const asked = Number.parseInt([(await searchParams).ile].flat()[0] ?? "", 10);
  const shown = Number.isFinite(asked) ? Math.max(pageSize, Math.min(asked, 5000)) : pageSize;
  const words = new Set(productKey(name).split(" ").filter((word) => word.length > 2));
  const [similar, others] = [true, false].map((same) =>
    product.others.filter((other) => productKey(other.name).split(" ").some((word) => words.has(word)) === same));
  const knownShops = [...new Set(prices.rows.flatMap(({ shop }) => shop ?? []))].sort((a, b) => a.localeCompare(b, "pl"));

  return (
    <AppShell module="zakupy" userId={user.id} userName={user.name} households={households} household={household} householdHref={(item) => pricesHref(item?.id)}>
      <main className="page prices-page">
        <header className="prices-header">
          <BackLink href={pricesHref(household.id)}>Ceny</BackLink>
          <h1>{name}</h1>
        </header>
        <div className="price-columns">
          <div>
            <section className="panel price-summary" aria-label="Podsumowanie">
              <dl>
                <div><dt>Ostatnio</dt><dd>{last.main}<span>{[last.second, summary.last.shop ?? unknownShop, dayText(summary.last.day)].filter(Boolean).join(" · ")}</span></dd></div>
                {base && summary.range && (
                  <div>
                    <dt>Zwykle</dt>
                    <dd>{perBase(summary.range.usual, base)}<span>{rangeText(summary.range, base)} w ostatnich {recentMonths} miesiącach</span></dd>
                  </div>
                )}
              </dl>
              {summary.trend && <p><span className="price-trend">{trendLabel(summary.trend)}</span> ({summary.trend.shop}, ostatni zakup wobec wcześniejszych)</p>}
              {!base && <p className="expense-hint">Paragony nie podały wielkości opakowania, więc tych cen nie porównujemy.</p>}
            </section>
            {base && shops.length > 0 && (
              <section className="panel" aria-labelledby="price-shops-title">
                <h2 id="price-shops-title">Według sklepów</h2>
                <ul className="price-shops">
                  {shops.map(({ shop, priceMinor, count }) => (
                    <li key={shop}>
                      <span>{shop}{summary.cheapest?.shop === shop && <strong> najtaniej</strong>}<small>{count === 1 ? "1 zakup" : `zwykle, zakupów: ${count}`}</small></span>
                      <span>{perBase(priceMinor, base)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {base && purchases.length >= 2 && (
              <section className="panel" aria-labelledby="price-chart-title">
                <h2 id="price-chart-title">Cena w czasie</h2>
                <PriceChart purchases={purchases} base={base} />
              </section>
            )}
          </div>
          <div>
            <section className="panel" aria-labelledby="price-history-title">
              <h2 id="price-history-title">Zakupy</h2>
              <PurchaseTable productId={product.id} householdId={household.id} baseText={base && `za ${baseLabels[base]}`} shops={knownShops}
                rows={prices.rows.toReversed().slice(0, shown).map((row) => {
                  const { main, second } = priceTexts(row, base);
                  return {
                    id: row.id, expenseId: row.expenseId, day: dayText(row.day), shop: row.shop, receiptName: row.receiptName,
                    amount: row.packs && row.packs > 1 ? `${row.packs} × ${formatAmount(row.packMinor!)}` : null, main, second,
                  };
                })} />
              {prices.rows.length > shown && (
                <p className="pantry-match-more">
                  <span>Pokazano {shown} z {prices.rows.length}</span>
                  <Link className="secondary" href={`/zakupy/ceny/${product.id}?ile=${shown + pageSize}`} scroll={false}>Pokaż więcej</Link>
                </p>
              )}
            </section>
            <details className="panel price-settings">
              <summary>Nazwa i łączenie</summary>
              <ProductEdit productId={product.id} name={name} joined={product.joined} similar={similar} others={others} />
            </details>
          </div>
        </div>
      </main>
    </AppShell>
  );
}
