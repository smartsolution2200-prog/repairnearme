-- The shop's own accessories (supplier_id 'own-…') are packed by the shop, never sent directly by
-- MobileSentrix. Runs after parts_order_items_direct_default (triggers fire in name order).
create function private.parts_order_item_own_goods()
returns trigger language plpgsql set search_path to '' as $$
begin
  new.direct := false;
  return new;
end;
$$;
create trigger parts_order_items_own_goods before insert or update of direct on public.parts_order_items
  for each row when (new.supplier_id like 'own-%') execute function private.parts_order_item_own_goods();
