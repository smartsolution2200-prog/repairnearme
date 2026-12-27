// Copies the accessories from the owner's shop itsmartsolutions.dk/tilbeh-r into the webshop.
// Prints SQL; safe to run again (updates prices, switches off items that are gone):
//   docker run --rm -i node:22-alpine node --input-type=module - < import-accessories.mjs \
//     | docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1
// Only items the shop itself sells online are copied: switched on, not sold out, with a price up to
// 5,000 kr. The price is kept as a manual price; one that an admin has changed on the site stays.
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
const add = (id, name, cat, price, image, inStock) => {
  const p = Number(price);
  if (price === null || price === "" || !(p > 0 && p <= 5000)) return;
  if (!inStock) return;
  items.push({ id: `own-${id}`, sku: `ACC-${id}`, name: name.slice(0, 300), cat: `acc-${cat}`, ore: Math.round(p * 100), image: image?.startsWith("https://") ? image : null });
};

const c = JSON.parse(html.match(/<script[^>]*its-catalogue-data[^>]*>([\s\S]*?)<\/script>/)[1]);
for (const [id, name, cat, price, av, on, img, srcset] of c.rows) {
  if (!on) continue;
  const [stem, size] = img.split("|");
  // srcset 0 = the page itself uses the 500 px picture; otherwise only the 250 px one is certain.
  const image = img.startsWith("!") ? img.slice(1) : `${c.img}${stem}-${size ?? (srcset === 0 ? "500x500.jpg" : "250x250.jpg")}`;
  add(id, name, c.cats[cat], own[id] ?? price, image, c.av[av] !== "out-of-stock");
}
// The shop's own cards above the catalogue.
for (const [, attrs, body] of html.matchAll(/<a ([^>]*class="its-product"[^>]*)>([\s\S]*?)<\/a>/g)) {
  const attr = (k) => attrs.match(new RegExp(`data-${k}="([^"]*)"`))?.[1] ?? "";
  if (attr("enabled") === "false") continue;
  const name = text(body.match(/<h3>([\s\S]*?)<\/h3>/)?.[1] ?? "");
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const src = body.match(/<img src="([^"]*)"/)?.[1];
  if (name) add(`S-${slug.slice(0, 33)}`, name, attr("category"), own[slug] ?? attr("price"), src ? text(src) : null, attr("availability") !== "out-of-stock");
}
const list = [...new Map(items.map((i) => [i.id, i])).values()];
if (!file && list.length < 1000) throw new Error(`only ${list.length} items found: the page has changed, nothing imported`);

console.log(`begin;
create temp table acc on commit drop as
  select * from jsonb_to_recordset('${JSON.stringify(list).replace(/'/g, "''")}'::jsonb)
    as x(id text, sku text, name text, cat text, ore integer, image text);
insert into public.parts_categories (id, parent_id, name, depth, position, selected) values
  ('tilbehor', null, 'Tilbehør', 0, -1, true),
  ('acc-cases', 'tilbehor', 'Covers', 1, 0, false),
  ('acc-protection', 'tilbehor', 'Skærmbeskyttelse', 1, 1, false),
  ('acc-charging', 'tilbehor', 'Opladere', 1, 2, false),
  ('acc-power', 'tilbehor', 'Powerbanks', 1, 3, false),
  ('acc-cables', 'tilbehor', 'Kabler og adaptere', 1, 4, false),
  ('acc-audio', 'tilbehor', 'Lyd', 1, 5, false),
  ('acc-car', 'tilbehor', 'Biltilbehør', 1, 6, false),
  ('acc-computer', 'tilbehor', 'Computer', 1, 7, false),
  ('acc-holders', 'tilbehor', 'Holdere', 1, 8, false),
  ('acc-watches', 'tilbehor', 'Ure', 1, 9, false),
  ('acc-gadgets', 'tilbehor', 'Gadgets', 1, 10, false),
  ('acc-travel', 'tilbehor', 'Rejse', 1, 11, false)
on conflict (id) do nothing;
-- cost_cents must be set for an item to show; the real cost is unknown, so it is worked back from the price.
insert into public.parts_products (supplier_id, sku, name, category_ids, image_url, cost_cents, in_stock, quantity, active)
select a.id, a.sku, a.name, array['tilbehor', a.cat], a.image,
       greatest(1, round(a.ore / (s.eur_dkk * (10000 + s.markup_bp) / 10000 * (10000 + s.vat_bp) / 10000)))::integer, true, null, true
  from acc a cross join public.parts_shop_settings s where s.id
on conflict (supplier_id) do update set category_ids = excluded.category_ids, active = true, in_stock = true, synced_at = now();
insert into public.parts_product_overrides (product_id, price_ore)
select p.id, a.ore from acc a join public.parts_products p on p.supplier_id = a.id
on conflict (product_id) do update set price_ore = excluded.price_ore
  where parts_product_overrides.updated_by is null;
update public.parts_products p set active = false
 where p.supplier_id like 'own-%' and p.active and not exists (select 1 from acc a where a.id = p.supplier_id);
update public.parts_categories k set image_url = (
    select p.image_url from public.parts_products p where p.active and p.image_url is not null and p.category_ids @> array[k.id] and p.supplier_id like 'own-%' order by p.name limit 1)
 where k.parent_id = 'tilbehor' and k.image_url is null;
select count(*) as accessories, min(o.price_ore) / 100 as from_kr, max(o.price_ore) / 100 as to_kr
  from public.parts_products p join public.parts_product_overrides o on o.product_id = p.id where p.supplier_id like 'own-%' and p.active;
commit;`);
