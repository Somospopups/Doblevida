-- Reparación idempotente del circuito de transferencias.
alter table public.orders
  add column if not exists payment_method text not null default 'mercado_pago',
  add column if not exists transfer_receipt_path text,
  add column if not exists transfer_receipt_submitted_at timestamptz,
  add column if not exists transfer_reviewed_at timestamptz,
  add column if not exists transfer_reviewed_by uuid,
  add column if not exists transfer_review_note text;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('transfer-receipts','transfer-receipts',false,5242880,array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict(id) do update set public=false,file_size_limit=5242880,allowed_mime_types=excluded.allowed_mime_types;

create table if not exists public.order_email_log(
  order_id bigint not null references public.orders(id) on delete cascade,
  event text not null,
  sent_at timestamptz not null default now(),
  primary key(order_id,event)
);
alter table public.order_email_log enable row level security;
