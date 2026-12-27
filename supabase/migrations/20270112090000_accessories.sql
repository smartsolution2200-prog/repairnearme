-- Accessories from the owner's own shop itsmartsolutions.dk, sold in the
-- existing webshop. Their supplier_id starts with "acc-" and they have a fixed
-- price; MobileSentrix's sync and stock check leave them alone.
alter table public.parts_products add column fixed_price_ore integer check (fixed_price_ore between 100 and 10000000);

insert into public.parts_categories (id, parent_id, name, depth, position, selected) values
  ('acc', null, 'Tilbehør', 0, 900, true),
  ('acc-cases', 'acc', 'Covers', 1, 1, true),
  ('acc-protection', 'acc', 'Skærmbeskyttelse', 1, 2, true),
  ('acc-charging', 'acc', 'Opladere', 1, 3, true),
  ('acc-cables', 'acc', 'Kabler', 1, 4, true),
  ('acc-power', 'acc', 'Powerbanks', 1, 5, true),
  ('acc-audio', 'acc', 'Lyd', 1, 6, true),
  ('acc-car', 'acc', 'Biltilbehør', 1, 7, true),
  ('acc-holders', 'acc', 'Holdere', 1, 8, true),
  ('acc-computer', 'acc', 'Computertilbehør', 1, 9, true),
  ('acc-watches', 'acc', 'Ure', 1, 10, true),
  ('acc-gadgets', 'acc', 'Gadgets', 1, 11, true),
  ('acc-travel', 'acc', 'Rejse', 1, 12, true)
on conflict (id) do nothing;

-- The admin's manual price, else the item's fixed price, else the automatic one.
create or replace function private.parts_sell_ore(p_id uuid, p_cost_cents integer, s public.parts_shop_settings, p_trade boolean)
returns integer language sql stable set search_path to '' as $$
  select coalesce(
    (select case when p_trade and o.trade_price_ex_ore is not null
                 then round(o.trade_price_ex_ore::numeric * (10000 + s.vat_bp) / 10000)::integer
                 else o.price_ore end
       from public.parts_product_overrides o where o.product_id = p_id),
    (select p.fixed_price_ore from public.parts_products p where p.id = p_id),
    private.parts_price_ore(p_cost_cents, s, p_trade));
$$;

-- Accessories never ship from MobileSentrix, and what they cost the shop is not known here.
-- Runs after parts_order_items_direct_default (triggers fire by name).
create function private.parts_order_item_accessory() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.supplier_id like 'acc-%' then
    new.direct := false;
    new.unit_cost_cents := null;
  end if;
  return new;
end;
$$;
revoke execute on function private.parts_order_item_accessory() from public, anon, authenticated;
create trigger parts_order_items_own_accessory before insert on public.parts_order_items
  for each row execute function private.parts_order_item_accessory();

notify pgrst, 'reload schema';
