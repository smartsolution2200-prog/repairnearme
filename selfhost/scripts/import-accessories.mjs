// Copies the accessories from the owner's shop itsmartsolutions.dk/tilbeh-r into the webshop.
// Prints SQL; safe to run again (updates prices, switches off items that are gone):
//   docker run --rm -i node:22-alpine node --input-type=module - < import-accessories.mjs \
//     | docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1
// Only items the shop itself sells online are copied: switched on, with a price up to 5,000 kr.
import { readFileSync } from "node:fs";

const PAGE = "https://itsmartsolutions.dk/tilbeh-r";
const get = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.text();
};
const file = process.argv[2];
const html = file ? readFileSync(file, "utf8") : await get(PAGE);
const priceJs = file ? "" : await get("https://itsmartsolutions.dk/shop-prices.js.php");
const own = JSON.parse(priceJs.match(/ITS_PRICE_OVERRIDES=(\{.*?\});/)?.[1] ?? "{}");

const text = (s) => s.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, "&").trim();
const items = [];
const add = (id, sku, name, cat, price, image, inStock) => {
  const p = Number(price);
  if (price === null || price === "" || !(p > 0 && p <= 5000)) return;
  items.push({ id: `acc-${id}`.slice(0, 40), sku, name: name.slice(0, 300), cat: `acc-${cat}`, ore: Math.round(p * 100), image: image?.startsWith("https://") ? image : null, stock: inStock });
};

const c = JSON.parse(html.match(/<script[^>]*its-catalogue-data[^>]*>([\s\S]*?)<\/script>/)[1]);
for (const [id, name, cat, price, av, on, img, srcset] of c.rows) {
  if (!on) continue;
  const [stem, size] = img.split("|");
  // srcset 0 = the page itself uses the 500 px picture; otherwise only the 250 px one is certain.
  const image = img.startsWith("!") ? img.slice(1) : `${c.img}${stem}-${size ?? (srcset === 0 ? "500x500.jpg" : "250x250.jpg")}`;
  add(id, `EMC-${id}`, name, c.cats[cat], own[id] ?? price, image, c.av[av] !== "out-of-stock");
}
// The shop's own cards above the catalogue.
for (const [, attrs, body] of html.matchAll(/<a ([^>]*class="its-product"[^>]*)>([\s\S]*?)<\/a>/g)) {
  const attr = (k) => attrs.match(new RegExp(`data-${k}="([^"]*)"`))?.[1] ?? "";
  if (attr("enabled") === "false") continue;
  const name = text(body.match(/<h3>([\s\S]*?)<\/h3>/)?.[1] ?? "");
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const src = body.match(/<img src="([^"]*)"/)?.[1];
  if (name) add(`its-${slug}`, `ITS-${slug}`.slice(0, 100), name, attr("category"), own[slug] ?? attr("price"), src ? text(src) : null, attr("availability") !== "out-of-stock");
}
const list = [...new Map(items.map((i) => [i.id, i])).values()];
if (!file && list.length < 1000) throw new Error(`only ${list.length} items found: the page has changed, nothing imported`);

console.log(`begin;
create temp table acc on commit drop as
  select * from jsonb_to_recordset('${JSON.stringify(list).replace(/'/g, "''")}'::jsonb)
    as x(id text, sku text, name text, cat text, ore integer, image text, stock boolean);
-- cost_cents must be set for an item to show; the real cost is unknown, so it is the price ex VAT.
insert into public.parts_products (supplier_id, sku, name, category_ids, image_url, cost_cents, fixed_price_ore, in_stock, quantity, active)
select a.id, a.sku, a.name, array[a.cat], a.image,
       greatest(1, floor(a.ore / 1.25 / coalesce((select eur_dkk from public.parts_shop_settings where id), 7.47)))::integer,
       a.ore, a.stock, null, true
  from acc a
on conflict (supplier_id) do update set sku = excluded.sku, name = excluded.name, category_ids = excluded.category_ids,
  image_url = excluded.image_url, cost_cents = excluded.cost_cents, fixed_price_ore = excluded.fixed_price_ore,
  in_stock = excluded.in_stock, active = true, synced_at = now();
update public.parts_products p set active = false
 where p.supplier_id like 'acc-%' and p.active and not exists (select 1 from acc a where a.id = p.supplier_id);
update public.parts_categories k set image_url = coalesce(
    (select p.image_url from public.parts_products p where p.active and p.image_url is not null and p.category_ids = array[k.id] order by p.fixed_price_ore desc, p.id limit 1), k.image_url)
 where k.id like 'acc-%';
select count(*) as accessories, min(fixed_price_ore) / 100 as from_kr, max(fixed_price_ore) / 100 as to_kr
  from public.parts_products where supplier_id like 'acc-%' and active;
commit;`);
