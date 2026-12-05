-- ============================================================
-- DOBLEVIDA - Permisos para el API (PostgREST)
-- Idempotente.
-- ============================================================

grant usage on schema public to anon, authenticated;

grant select on public.products to anon, authenticated;
grant select on public.inventory to authenticated;
grant select on public.orders to authenticated;
grant select on public.store_settings to anon, authenticated;
grant select on public.inventory_movements to authenticated;

grant insert, update, delete on public.products to authenticated;
grant insert, update, delete on public.inventory to authenticated;
grant insert, update, delete on public.orders to authenticated;
grant insert, update, delete on public.store_settings to authenticated;
grant insert, update, delete on public.inventory_movements to authenticated;

grant select on public.public_stock_availability to anon, authenticated;

grant execute on all functions in schema public to anon, authenticated;
