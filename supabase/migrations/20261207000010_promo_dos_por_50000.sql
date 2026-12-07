-- Promo 2 remeras por $50.000
alter table public.orders add column if not exists promotion_discount numeric not null default 0;

-- ============================================================
-- DOBLEVIDA — Promo automática: 2 remeras por $50.000
-- ============================================================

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
  v_total_qty integer := 0;
  v_min_unit_price numeric := null;
  v_promo_products numeric := 0;
  v_discount numeric := 0;
begin
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'CARRITO_VACIO';
  end if;
  if p_shipping_method not in ('pickup', 'local', 'national') then
    raise exception 'METODO_ENVIO_INVALIDO';
  end if;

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

    -- Mercado Pago no acepta montos en 0
    if v_product.price is null or v_product.price <= 0 then
      raise exception 'PRECIO_INVALIDO';
    end if;

    if v_product.sale_mode = 'soldout' then
      raise exception 'PRODUCTO_AGOTADO';
    end if;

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
    v_total_qty := v_total_qty + v_qty;
    v_min_unit_price := least(coalesce(v_min_unit_price,v_product.price),v_product.price);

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

  if v_subtotal <= 0 then
    raise exception 'PRECIO_INVALIDO';
  end if;

  -- Cada par cuesta $50.000; si queda una unidad impar se cobra al precio normal más bajo.
  v_promo_products := floor(v_total_qty / 2) * 50000 + case when mod(v_total_qty,2)=1 then v_min_unit_price else 0 end;
  v_discount := greatest(v_subtotal - v_promo_products, 0);

  if p_shipping_method = 'pickup' then
    v_shipping := 0;
  elsif p_shipping_method = 'local' then
    v_shipping := coalesce((v_settings->>'localPrice')::numeric, 0);
    if v_free_from > 0 and (v_subtotal-v_discount) >= v_free_from then
      v_shipping := 0;
    end if;
  elsif p_shipping_method = 'national' then
    v_shipping := coalesce((v_settings->>'nationalPrice')::numeric, 0);
    if v_free_from > 0 and (v_subtotal-v_discount) >= v_free_from then
      v_shipping := 0;
    end if;
  end if;

  v_number := next_order_number();

  insert into orders (
    public_order_number, customer_name, customer_email, customer_phone,
    customer_document, items, subtotal, promotion_discount, shipping_cost, total,
    shipping_method, shipping_address, status, payment_status
  ) values (
    v_number, coalesce(p_customer_name, ''), p_customer_email, p_customer_phone,
    p_customer_document, v_items, v_subtotal, v_discount, v_shipping, v_subtotal - v_discount + v_shipping,
    p_shipping_method, coalesce(p_shipping_address, '{}'::jsonb),
    'pending_payment', 'pending'
  ) returning id into v_order_id;

  return jsonb_build_object(
    'order_id', v_order_id,
    'public_order_number', v_number,
    'subtotal', v_subtotal,
    'promotion_discount', v_discount,
    'shipping_cost', v_shipping,
    'total', v_subtotal - v_discount + v_shipping
  );
end $$;

grant execute on function create_pending_order(jsonb, text, text, text, text, text, jsonb) to anon, authenticated;

