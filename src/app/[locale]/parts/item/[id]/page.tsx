import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { formatKr } from "@/lib/partners/services";
import { isAccessoryCategory, localNames } from "@/lib/parts/accessories";
import { PART_TYPES, type PartType, partQuality } from "@/lib/parts/part-types";
import { factsFromName, partFits } from "@/lib/parts/product-text";
import { getProductHead } from "@/lib/parts/search-pages";
import { refreshProducts } from "@/lib/parts/server";
import { pageAddress, structuredData } from "@/lib/seo";
import { siteBaseUrl } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";
import { AddToCart, CartLink } from "../../Cart";
import { PartAdmin, partOverrides } from "../../PartAdmin";
import { type Cat, stockLabel } from "../../ui";

// One product of the webshop: picture, price, cart button, description and details.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Product = {
  id: string; sku: string | null; name: string; manufacturer: string | null; model: string | null; image_url: string | null;
  in_stock: boolean; quantity: number | null; price_ore: number; price_ex_vat_ore: number; trade: boolean; own: boolean;
  description: string | null; details: { color?: string; grade?: string; size?: string; apn?: string }; category_id: string | null;
};

export async function generateMetadata({ params }: PageProps<"/[locale]/parts/item/[id]">): Promise<Metadata> {
  const { locale: raw, id } = await params;
  const locale = toLocale(raw);
  const t = await getTranslations({ locale, namespace: "Parts" });
  const head = UUID.test(id) ? await getProductHead(id) : null;
  if (!head) return { title: t("title"), robots: { index: false } };
  return {
    title: head.name, description: t("item.metaDescription", { name: head.name }), ...pageAddress(locale, `/parts/item/${id}`),
    ...(head.image ? { openGraph: { images: [head.image] } } : {}),
  };
}

// Products are only known at request time; one placeholder lets the page shell be built.
export function generateStaticParams() {
  return [{ id: "placeholder" }];
}

export default function Page({ params }: PageProps<"/[locale]/parts/item/[id]">) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6 sm:py-12">
      <Suspense fallback={null}><Item params={params} /></Suspense>
    </div>
  );
}

async function Item({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale: raw, id } = await params;
  const locale = toLocale(raw);
  setRequestLocale(locale);
  if (!UUID.test(id)) notFound();
  const t = await getTranslations({ locale, namespace: "Parts" });
  const supabase = await createClient();
  const load = async () => ((await supabase.rpc("parts_product", { p_id: id })).data as Product[] | null)?.[0];
  let p = await load();
  if (!p) notFound();
  if (p.description === null && !p.own) {
    // Not synced since descriptions were added: ask MobileSentrix once (it is stored), but never keep the visitor waiting long.
    const done = await Promise.race([refreshProducts([id]), new Promise<false>((r) => setTimeout(() => r(false), 4000))]);
    if (done) p = (await load()) ?? p;
  }
  const trail = p.category_id ? localNames(((await supabase.rpc("parts_browse_trail", { p_id: p.category_id })).data ?? []) as Cat[], locale) : [];
  const category = trail.at(-1);
  const admin = await partOverrides([p.id]);
  const override = admin.byId.get(p.id);

  const name = p.name.toLowerCase();
  const type = (Object.keys(PART_TYPES) as PartType[]).find((k) => PART_TYPES[k].some((w) => name.includes(w)));
  const kind = p.own ? (category && isAccessoryCategory(category.id) && category.id.startsWith("acc-") ? category.id : null) : type ?? "part";
  const quality = p.own ? null : partQuality(p.name);
  const facts = factsFromName(p.name, locale);
  const fact = (key: string) => facts.find((f) => f.key === key)?.value;
  const rows: [string, string | null | undefined][] = [
    [t("sku"), p.sku],
    [t("item.category"), category?.name],
    [t("item.fits"), p.own ? fact("fits") : partFits(p.name)],
    [t("item.quality"), quality?.label ?? p.details.grade],
    [t("item.brand"), p.manufacturer],
    [t("item.color"), fact("color") ?? (/^all colou?rs$/i.test(p.details.color ?? "") ? null : p.details.color)],
    [t("item.size"), p.details.size],
    [t("item.connectors"), fact("connectors")],
    [t("item.length"), fact("length")],
    [t("item.power"), fact("power")],
    [t("item.capacity"), fact("capacity")],
    [t("item.apn"), p.details.apn],
  ];
  const lines = (p.description ?? "").split("\n").filter(Boolean);
  const buyable = p.in_stock && !override?.hidden;

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structuredData({
        "@type": "Product", name: p.name, ...(p.sku ? { sku: p.sku } : {}), ...(p.image_url ? { image: p.image_url } : {}),
        ...(lines.length || kind ? { description: lines.join(" ") || t(`item.text.${kind!}`) } : {}),
        offers: { "@type": "Offer", price: (p.price_ore / 100).toFixed(2), priceCurrency: "DKK", url: `${siteBaseUrl()}/${locale}/parts/item/${p.id}`,
          availability: `https://schema.org/${!p.in_stock ? "OutOfStock" : p.own ? "BackOrder" : "InStock"}` },
      }) }} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href={category ? { pathname: "/parts", query: { cat: category.id } } : "/parts"} className="link">← {t("item.back", { name: category?.name ?? t("title") })}</Link>
        <CartLink label={t("cart")} />
      </div>
      <div className="grid gap-8 md:grid-cols-2">
        <div className="surface grid place-items-center bg-white p-6">
          {p.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.image_url} alt={p.name} width={420} height={420} className="aspect-square w-full max-w-md object-contain" />
          ) : <div className="aspect-square w-full max-w-md rounded-lg bg-card" aria-hidden />}
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <h1 className="break-words font-display text-2xl font-semibold sm:text-3xl">{p.name}</h1>
          <p className="text-2xl font-bold">
            {formatKr(p.trade ? p.price_ex_vat_ore : p.price_ore, locale)} <span className="text-sm font-normal text-muted">{p.trade ? t("exVat") : t("item.inclVat")}</span>
          </p>
          <p className={`${p.in_stock && !p.own ? "badge-success" : "badge-neutral"} w-fit`}>{stockLabel(p, t)}</p>
          {buyable ? <AddToCart id={p.id} max={p.quantity || 20} labels={{ add: t("addToCart"), inCart: t.raw("inCart") as string, qty: t("qty"), less: t("less"), more: t("more") }} /> : null}
          {p.own && buyable ? <p className="text-sm text-muted">{t("item.toOrderNote")}</p> : null}
          <section aria-labelledby="item-about" className="flex flex-col gap-2">
            <h2 id="item-about" className="font-display text-xl font-semibold">{t("item.about")}</h2>
            {kind ? <p>{t(`item.text.${kind}`)}</p> : null}
            {lines.length ? (
              <>
                <p className="text-sm text-muted">{t("item.supplierText")}</p>
                <ul lang="en" className="flex list-disc flex-col gap-1 pl-5">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
              </>
            ) : null}
            <p className="text-sm text-muted">{t("item.check")} <Link href="/about" className="link">{t("item.contact")}</Link></p>
            {!p.own && type !== "tools" ? <p><Link href="/find-repair" className="link">{t("item.repair")}</Link></p> : null}
          </section>
          {override ? <PartAdmin o={override} locale={locale} vatBp={admin.vatBp} /> : null}
        </div>
      </div>
      <section aria-labelledby="item-details" className="surface p-5 sm:p-6">
        <h2 id="item-details" className="mb-3 font-display text-xl font-semibold">{t("item.details")}</h2>
        <dl className="grid gap-x-8 sm:grid-cols-2">
          {rows.filter(([, v]) => v).map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 border-b border-border py-2">
              <dt className="text-muted">{label}</dt>
              <dd className="min-w-0 break-words text-right font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
