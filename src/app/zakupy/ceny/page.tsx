import Link from "next/link";
import { todayInWarsaw } from "@/lib/warsaw-date";
import { receiptFormOptions } from "@/modules/budget/receipt/config";
import { itemNameKey } from "@/modules/kitchen/merge";
import { pricesHref } from "@/modules/kitchen/prices/href";
import { listProductPrices, type ProductSummary } from "@/modules/kitchen/prices/service";
import { recentMonths } from "@/modules/kitchen/prices/stats";
import { KitchenAccessError } from "@/modules/kitchen/access";
import { dayText, priceTexts, rangeText, trendLabel, unknownShop } from "../../_prices/price-text";
import { BackLink, recipeSession } from "../../_recipes/recipe-page";
import { AppShell } from "../../app-shell";
import { StrokeIcon } from "../../icons";

export const metadata = { title: "Ceny" };
export const viewport = { viewportFit: "cover" };

const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;
const pageSize = 50;

function shownCount(value: string | undefined) {
  const asked = Number.parseInt(value ?? "", 10);
  return Number.isFinite(asked) && asked > pageSize ? Math.min(5000, Math.ceil(asked / pageSize) * pageSize) : pageSize;
}

function ProductRow({ product }: { product: ProductSummary }) {
  const { last, base, range, cheapest, trend } = product;
  const price = priceTexts(last, base);
  const more = [base && range && rangeText(range, base), cheapest && `najtaniej: ${cheapest.shop}`].filter(Boolean).join(" · ");
  return (
    <li>
      <Link href={`/zakupy/ceny/${product.id}`} className="price-row" prefetch={false}>
        <span className="price-row-name">{product.name}</span>
        <span className="price-row-price">{price.main}</span>
        <span className="price-row-note">{dayText(last.day)} · {last.shop ?? unknownShop}</span>
        <span className="price-row-second">{price.second}</span>
        {(more || trend) && (
          <span className="price-row-more">
            {trend && <span className="price-trend">{trendLabel(trend)}</span>}{trend && more && " "}{more}
          </span>
        )}
      </Link>
    </li>
  );
}

export default async function PricesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const [dom, search, shownText] = [first(params.dom), (first(params.q) ?? "").trim().slice(0, 120), first(params.ile)];
  const { user, households } = await recipeSession();
  const household = dom ? households.find(({ id }) => id === dom) : households[0];
  const products = household ? await listProductPrices(user.id, household.id, todayInWarsaw()).catch((error: unknown) => {
    if (error instanceof KitchenAccessError) return null;
    throw error;
  }) : null;
  const words = itemNameKey(search).split(" ").filter(Boolean);
  const found = (products ?? []).filter(({ name, otherNames }) => {
    const text = itemNameKey([name, ...otherNames].join(" "));
    return words.every((word) => text.includes(word));
  });
  const shown = shownCount(shownText);
  const listHref = household ? `/zakupy?dom=${encodeURIComponent(household.id)}` : "/zakupy";
  const more = new URLSearchParams({ dom: household?.id ?? "", ...(search && { q: search }), ile: String(shown + pageSize) });

  return (
    <AppShell module="zakupy" userId={user.id} userName={user.name} households={households} household={household} householdHref={(item) => pricesHref(item?.id)}>
      <main className="page prices-page">
        <header className="prices-header">
          <BackLink href={listHref}>Zakupy</BackLink>
          <div className="page-title"><h1>Ceny</h1>{household && <p>{household.name}</p>}</div>
        </header>
        {!household || !products ? (
          <div className="panel recipe-empty">
            <h2>{dom ? "To gospodarstwo jest niedostępne" : "Ceny są wspólne dla gospodarstwa"}</h2>
            <p>Utwórz gospodarstwo albo dołącz do istniejącego, a ceny z paragonów zobaczą wszyscy domownicy.</p>
            <Link className="primary recipe-empty-action" href="/gospodarstwo">Utwórz gospodarstwo</Link>
          </div>
        ) : products.length === 0 ? (
          <div className="panel recipe-empty">
            <h2>Nie ma jeszcze cen</h2>
            {receiptFormOptions()
              ? <p>Ceny biorą się z paragonów. Na liście zakupów wybierz „Mam paragon” i zapisz wydatek, a ceny pozycji pojawią się tutaj.</p>
              : <p>Ceny biorą się z paragonów czytanych na liście zakupów. Odczyt paragonów jest wyłączony na tym serwerze.</p>}
            <Link className="secondary recipe-empty-action" href={listHref}>Otwórz listę zakupów</Link>
          </div>
        ) : (
          <>
            <form className="recipe-search" role="search" action="/zakupy/ceny" method="get">
              <input type="hidden" name="dom" value={household.id} />
              <label htmlFor="price-search" className="sr-only">Szukaj produktu</label>
              <span className="recipe-search-field">
                <StrokeIcon size={18}><path d="M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20" /></StrokeIcon>
                <input id="price-search" type="search" name="q" defaultValue={search} maxLength={120} placeholder="np. masło" autoComplete="off" />
              </span>
              <button className="secondary">Szukaj</button>
            </form>
            {search && (
              <p className="recipe-search-summary">Wyniki dla „{search}”: {found.length} · <Link href={pricesHref(household.id)}>Pokaż wszystkie</Link></p>
            )}
            {found.length > 0 ? (
              <div className="panel prices-panel">
                <ul className="price-list" aria-label="Produkty">{found.slice(0, shown).map((product) => <ProductRow key={product.id} product={product} />)}</ul>
              </div>
            ) : (
              <div className="panel recipe-empty">
                <h2>Nic nie pasuje do „{search}”</h2>
                <p>Spróbuj krótszego słowa. Są tu tylko produkty z zapisanych paragonów.</p>
              </div>
            )}
            {found.length > shown && (
              <p className="pantry-match-more">
                <span>Pokazano {shown} z {found.length}</span>
                <Link className="secondary" href={`/zakupy/ceny?${more}`} scroll={false}>Pokaż więcej</Link>
              </p>
            )}
            <p className="expense-hint">Zakres i najtańszy sklep są z ostatnich {recentMonths} miesięcy. Porównujemy tylko ceny za kilogram, litr albo sztukę, po rabacie na produkt.</p>
          </>
        )}
      </main>
    </AppShell>
  );
}
