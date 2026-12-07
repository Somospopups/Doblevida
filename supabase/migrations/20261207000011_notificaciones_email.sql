create table if not exists public.order_email_log(
  order_id bigint not null references public.orders(id) on delete cascade,
  event text not null,
  sent_at timestamptz not null default now(),
  primary key(order_id,event)
);
alter table public.order_email_log enable row level security;
