-- ============================================================
-- DOBLEVIDA - Permisos service_role (Edge Functions)
-- Idempotente.
-- ============================================================

grant usage on schema public to service_role;

grant select, insert, update, delete on public.products to service_role;
grant select, insert, update, delete on public.inventory to service_role;
grant select, insert, update, delete on public.orders to service_role;
grant select, insert, update, delete on public.store_settings to service_role;
grant select, insert, update, delete on public.inventory_movements to service_role;
grant select on public.public_stock_availability to service_role;

grant execute on all functions in schema public to service_role;
