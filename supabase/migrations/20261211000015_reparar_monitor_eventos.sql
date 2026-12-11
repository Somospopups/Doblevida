-- Reparación del registro público de eventos de Doblevida Monitor.
-- Solo permite insertar eventos con estructura mínima; nunca permite leerlos públicamente.
grant insert on public.analytics_events to anon, authenticated;
grant usage, select on sequence public.analytics_events_id_seq to anon, authenticated;
drop policy if exists analytics_public_insert on public.analytics_events;
create policy analytics_public_insert on public.analytics_events
for insert to anon, authenticated
with check (
  event_name in ('page_view','product_view','add_to_cart','checkout_start','mp_redirect','checkout_error')
  and char_length(visitor_id) between 8 and 80
  and jsonb_typeof(metadata) = 'object'
);
