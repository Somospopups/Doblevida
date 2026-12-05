-- Papelera recuperable para pedidos no aprobados.
alter table public.orders add column if not exists deleted_at timestamptz;
create index if not exists orders_deleted_at_idx on public.orders (deleted_at, created_at desc);
