alter table public.orders
  add column if not exists payment_method text not null default 'mercado_pago',
  add column if not exists transfer_receipt_path text,
  add column if not exists transfer_receipt_submitted_at timestamptz,
  add column if not exists transfer_reviewed_at timestamptz,
  add column if not exists transfer_reviewed_by uuid,
  add column if not exists transfer_review_note text;

do $$ begin
  if not exists(select 1 from pg_constraint where conname='orders_payment_method_check') then
    alter table public.orders add constraint orders_payment_method_check check(payment_method in ('mercado_pago','bank_transfer'));
  end if;
end $$;
create index if not exists orders_transfer_pending_idx on public.orders(payment_method,payment_status,created_at desc);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('transfer-receipts','transfer-receipts',false,5242880,array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict(id) do update set public=false,file_size_limit=5242880,allowed_mime_types=excluded.allowed_mime_types;
