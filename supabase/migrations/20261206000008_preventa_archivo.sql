-- Preventa temporal y archivo permanente de pedidos.
alter table public.orders add column if not exists archived_at timestamptz;
create index if not exists orders_archived_at_idx on public.orders (archived_at, created_at desc);
update public.inventory set stock=0, reserved=0, updated_at=now();
update public.products set sale_mode='preorder', updated_at=now();
