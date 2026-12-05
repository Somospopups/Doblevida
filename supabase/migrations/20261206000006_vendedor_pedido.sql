-- Registra, una sola vez, quién realizó la venta elegida por el cliente.
alter table public.orders
  add column if not exists salesperson text,
  add column if not exists salesperson_selected_at timestamptz;

do $$ begin
  alter table public.orders
    add constraint orders_salesperson_valid
    check (salesperson is null or salesperson in ('Juanma','Javi','Colo','Seba'));
exception when duplicate_object then null;
end $$;

create index if not exists orders_salesperson_approved_idx
  on public.orders (salesperson, payment_status)
  where salesperson is not null;
