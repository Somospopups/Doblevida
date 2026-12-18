-- Auditoría verificable de pagos Mercado Pago.
alter table public.orders add column if not exists mercado_pago_verified_at timestamptz;
alter table public.orders add column if not exists mercado_pago_verified_amount numeric(12,2);
alter table public.orders add column if not exists mercado_pago_verified_status text;
create index if not exists orders_mp_verification_idx on public.orders(payment_method,payment_status,mercado_pago_verified_at desc);
