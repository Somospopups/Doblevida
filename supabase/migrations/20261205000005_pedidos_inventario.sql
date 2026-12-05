-- ============================================================
-- DOBLEVIDA - Funciones transaccionales de pedidos e inventario
-- Idempotente. La logica de precios SIEMPRE vive en el servidor.
-- ============================================================

-- ------------------------------------------------------------
-- Numeracion publica de pedidos (DV-00001)
-- ------------------------------------------------------------
create or replace function next_order_number()
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  return 'DV-' || lpad(nextval('order_number_seq')::text, 5, '0');
end $$;

-- ------------------------------------------------------------
-- Crear pedido pendiente de pago con validacion de stock.
-- p_items: [{"product_id":1,"size":"M","quantity":2}, ...]
-- Devuelve: {order_id, public_order_number, subtotal, shipping_cost, total}
-- ------------------------------------------------------------
create or replace function create_pending_order(
  p_items jsonb,
  p_shipping_method text default 'pickup',
  p_customer_name text default '',
  p_customer_email text default null,
  p_customer_phone text default null,
  p_customer_document text default null,
  p_shipping_address jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_product record;
  v_inv record;
  v_qty integer;
  v_subtotal numeric := 0;
  v_shipping numeric := 0;
  v_free_from numeric := 0;
  v_settings jsonb;
  v_order_id bigint;
  v_number text;
  v_items jsonb := '[]'::jsonb;
  v_product_id bigint;
  v_size text;
begin
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'CARRITO_VACIO';
  end if;
  if p_shipping_method not in ('pickup', 'local', 'national') then
    raise exception 'METODO_ENVIO_INVALIDO';
  end if;

  -- precios y configuracion SOLO desde la base
  select coalesce(value, '{}'::jsonb) into v_settings from store_settings where key = 'shipping';
  v_free_from := coalesce((v_settings->>'freeFrom')::numeric, 0);

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_product_id := (v_item->>'product_id')::bigint;
    v_size := upper(trim(v_item->>'size'));
    v_qty := (v_item->>'quantity')::integer;

    if v_product_id is null or v_size is null or v_qty is null or v_qty < 1 then
      raise exception 'ITEM_INVALIDO';
    end if;
    if v_size not in ('S','M','L','XL','2XL','3XL') then
      raise exception 'TALLE_INVALIDO';
    end if;
    if v_qty > 50 then
      raise exception 'CANTIDAD_INVALIDA';
    end if;

    select id, name, slug, price, image_url, sale_mode, active
      into v_product
      from products
     where id = v_product_id;

    if not found or v_product.active = false then
      raise exception 'PRODUCTO_NO_DISPONIBLE';
    end if;

    if v_product.sale_mode = 'soldout' then
      raise exception 'PRODUCTO_AGOTADO';
    end if;

    -- validar stock SOLO en modo stock, con bloqueo de fila
    if v_product.sale_mode = 'stock' then
      select * into v_inv
        from inventory
       where product_id = v_product_id and size = v_size
         for update;

      if not found or (v_inv.stock - v_inv.reserved) < v_qty then
        raise exception 'STOCK_INSUFICIENTE';
      end if;
    end if;

    v_subtotal := v_subtotal + (v_product.price * v_qty);

    v_items := v_items || jsonb_build_object(
      'product_id', v_product.id,
      'name', v_product.name,
      'slug', v_product.slug,
      'image_url', v_product.image_url,
      'price', v_product.price,
      'size', v_size,
      'quantity', v_qty,
      'sale_mode', v_product.sale_mode
    );
  end loop;

  -- envio calculado en servidor
  if p_shipping_method = 'pickup' then
    v_shipping := 0;
  elsif p_shipping_method = 'local' then
    v_shipping := coalesce((v_settings->>'localPrice')::numeric, 0);
    if v_free_from > 0 and v_subtotal >= v_free_from then
      v_shipping := 0;
    end if;
  elsif p_shipping_method = 'national' then
    v_shipping := coalesce((v_settings->>'nationalPrice')::numeric, 0);
    if v_free_from > 0 and v_subtotal >= v_free_from then
      v_shipping := 0;
    end if;
  end if;

  v_number := next_order_number();

  insert into orders (
    public_order_number, customer_name, customer_email, customer_phone,
    customer_document, items, subtotal, shipping_cost, total,
    shipping_method, shipping_address, status, payment_status
  ) values (
    v_number, coalesce(p_customer_name, ''), p_customer_email, p_customer_phone,
    p_customer_document, v_items, v_subtotal, v_shipping, v_subtotal + v_shipping,
    p_shipping_method, coalesce(p_shipping_address, '{}'::jsonb),
    'pending_payment', 'pending'
  ) returning id into v_order_id;

  return jsonb_build_object(
    'order_id', v_order_id,
    'public_order_number', v_number,
    'subtotal', v_subtotal,
    'shipping_cost', v_shipping,
    'total', v_subtotal + v_shipping
  );
end $$;

-- ------------------------------------------------------------
-- Aprobar pago: descontar stock (solo modo stock), idempotente.
-- Nunca deja stock negativo. En preventa no toca inventario.
-- ------------------------------------------------------------
create or replace function approve_order_stock(
  p_order_id bigint,
  p_payment_id text default null,
  p_preference_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order record;
  v_item jsonb;
  v_inv record;
  v_qty integer;
  v_product_id bigint;
  v_size text;
  v_already boolean := false;
begin
  select * into v_order from orders where id = p_order_id for update;
  if not found then
    raise exception 'PEDIDO_NO_ENCONTRADO';
  end if;

  -- idempotencia: si ya estaba aprobado, no descuenta dos veces
  if v_order.payment_status = 'approved' then
    return jsonb_build_object('result', 'already_processed', 'order_id', v_order.id);
  end if;

  for v_item in select * from jsonb_array_elements(v_order.items) loop
    if (v_item->>'sale_mode') = 'stock' then
      v_product_id := (v_item->>'product_id')::bigint;
      v_size := v_item->>'size';
      v_qty := (v_item->>'quantity')::integer;

      select * into v_inv
        from inventory
       where product_id = v_product_id and size = v_size
         for update;

      if not found then
        raise exception 'INVENTARIO_FALTANTE';
      end if;

      -- nunca stock negativo
      if (v_inv.stock - v_inv.reserved) < v_qty then
        raise exception 'STOCK_INSUFICIENTE_AL_PAGAR';
      end if;

      update inventory
         set stock = stock - v_qty
       where product_id = v_product_id and size = v_size;

      insert into inventory_movements (product_id, size, quantity, movement_type, order_id, note)
      values (v_product_id, v_size, -v_qty, 'sale', v_order.id, 'Pago aprobado');
    end if;
  end loop;

  update orders
     set status = 'paid',
         payment_status = 'approved',
         mercado_pago_payment_id = coalesce(p_payment_id, mercado_pago_payment_id),
         mercado_pago_preference_id = coalesce(p_preference_id, mercado_pago_preference_id)
   where id = p_order_id;

  return jsonb_build_object('result', 'approved', 'order_id', p_order_id);
end $$;

-- ------------------------------------------------------------
-- Reembolso / cancelacion: devolver stock (solo lo descontado), idempotente.
-- ------------------------------------------------------------
create or replace function restore_order_stock(
  p_order_id bigint,
  p_reason text default 'refund'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order record;
  v_item jsonb;
  v_qty integer;
  v_product_id bigint;
  v_size text;
  v_moved text;
begin
  if p_reason not in ('refund', 'cancellation') then
    raise exception 'RAZON_INVALIDA';
  end if;

  select * into v_order from orders where id = p_order_id for update;
  if not found then
    raise exception 'PEDIDO_NO_ENCONTRADO';
  end if;

  -- idempotencia: si ya se devolvio el stock, no repetir
  if exists (
    select 1 from inventory_movements
     where order_id = p_order_id
       and movement_type = case when p_reason = 'refund' then 'refund' else 'cancellation' end
  ) then
    return jsonb_build_object('result', 'already_processed', 'order_id', v_order.id);
  end if;

  for v_item in select * from jsonb_array_elements(v_order.items) loop
    if (v_item->>'sale_mode') = 'stock' then
      v_product_id := (v_item->>'product_id')::bigint;
      v_size := v_item->>'size';
      v_qty := (v_item->>'quantity')::integer;

      -- solo devuelve lo que se desconto (existe movimiento sale para este pedido)
      if exists (
        select 1 from inventory_movements
         where order_id = p_order_id and product_id = v_product_id
           and size = v_size and movement_type = 'sale'
      ) then
        update inventory
           set stock = stock + v_qty
         where product_id = v_product_id and size = v_size;

        v_moved := case when p_reason = 'refund' then 'refund' else 'cancellation' end;

        insert into inventory_movements (product_id, size, quantity, movement_type, order_id, note)
        values (v_product_id, v_size, v_qty, v_moved::text, p_order_id,
                case when p_reason = 'refund' then 'Reembolso' else 'Cancelacion' end);
      end if;
    end if;
  end loop;

  update orders
     set status = case when p_reason = 'refund' then 'refunded' else 'cancelled' end,
         payment_status = case when p_reason = 'refund' then 'refunded' else 'cancelled' end
   where id = p_order_id;

  return jsonb_build_object('result', 'restored', 'order_id', p_order_id);
end $$;

-- ------------------------------------------------------------
-- Ajuste manual de stock desde el panel (con historial)
-- ------------------------------------------------------------
create or replace function adjust_inventory(
  p_product_id bigint,
  p_size text,
  p_new_stock integer,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old integer;
  v_diff integer;
begin
  if p_size not in ('S','M','L','XL','2XL','3XL') then
    raise exception 'TALLE_INVALIDO';
  end if;
  if p_new_stock < 0 then
    raise exception 'STOCK_NEGATIVO';
  end if;

  select stock into v_old from inventory
   where product_id = p_product_id and size = p_size for update;

  if not found then
    insert into inventory (product_id, size, stock) values (p_product_id, p_size, p_new_stock);
    v_diff := p_new_stock;
    v_old := 0;
  else
    update inventory set stock = p_new_stock where product_id = p_product_id and size = p_size;
    v_diff := p_new_stock - v_old;
  end if;

  if v_diff <> 0 then
    insert into inventory_movements (product_id, size, quantity, movement_type, note)
    values (p_product_id, p_size, v_diff, 'manual_adjustment', coalesce(p_note, 'Ajuste manual'));
  end if;

  return jsonb_build_object('product_id', p_product_id, 'size', p_size, 'old', v_old, 'new', p_new_stock);
end $$;

grant execute on function create_pending_order(jsonb, text, text, text, text, text, jsonb) to anon, authenticated;
grant execute on function approve_order_stock(bigint, text, text) to service_role;
grant execute on function restore_order_stock(bigint, text) to authenticated;
grant execute on function adjust_inventory(bigint, text, integer, text) to authenticated;
grant execute on function next_order_number() to anon, authenticated;
