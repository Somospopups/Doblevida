// DOBLEVIDA — Crea una preferencia Mercado Pago Checkout Pro.
// Precios y stock se recalculan SIEMPRE en el servidor. Nunca se confía en el navegador.
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);

  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
    const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const MP_ACCESS_TOKEN = Deno.env.get('MP_ACCESS_TOKEN');
    const SITE_URL = (Deno.env.get('SITE_URL') || 'https://somospopups.github.io/Doblevida/').replace(/\/+$/, '');

    if (!MP_ACCESS_TOKEN) return json({ error: 'MP_NOT_CONFIGURED' }, 500);

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false }
    });

    let body;
    try {
      body = await req.json();
    } catch {
      return json({ error: 'INVALID_JSON' }, 400);
    }

    const items = Array.isArray(body?.items) ? body.items : null;
    const shippingMethod = ['pickup', 'local', 'national'].includes(body?.shipping_method)
      ? body.shipping_method
      : 'pickup';
    const customer = body?.customer || {};
    const shippingAddress = body?.shipping_address || {};

    const customerName = String(customer.name || '').trim().slice(0, 120);
    const customerEmail = String(customer.email || '').trim().toLowerCase().slice(0, 160);
    const customerPhone = String(customer.phone || '').trim().slice(0, 40);
    const customerDocument = customer.document ? String(customer.document).trim().slice(0, 40) : null;

    if (!customerName || !customerEmail || !customerPhone) {
      return json({ error: 'FALTAN_DATOS_COMPRADOR' }, 400);
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(customerEmail)) {
      return json({ error: 'EMAIL_INVALIDO' }, 400);
    }
    if (!Array.isArray(items) || items.length === 0 || items.length > 20) {
      return json({ error: 'CARRITO_INVALIDO' }, 400);
    }

    const cleanItems = items.map((it) => ({
      product_id: Number(it?.product_id),
      size: String(it?.size || '').toUpperCase().trim(),
      quantity: Number(it?.quantity)
    }));

    // Crea el pedido validando stock y calculando totales en la base
    const { data: orderData, error: orderError } = await supabase.rpc('create_pending_order', {
      p_items: cleanItems,
      p_shipping_method: shippingMethod,
      p_customer_name: customerName,
      p_customer_email: customerEmail,
      p_customer_phone: customerPhone,
      p_customer_document: customerDocument,
      p_shipping_address: shippingAddress
    });

    if (orderError) {
      const msg = orderError.message || '';
      if (msg.includes('STOCK_INSUFICIENTE')) return json({ error: 'STOCK_INSUFICIENTE' }, 409);
      if (msg.includes('PRODUCTO_AGOTADO')) return json({ error: 'PRODUCTO_AGOTADO' }, 409);
      if (msg.includes('PRODUCTO_NO_DISPONIBLE')) return json({ error: 'PRODUCTO_NO_DISPONIBLE' }, 409);
      if (msg.includes('CARRITO_VACIO')) return json({ error: 'CARRITO_VACIO' }, 400);
      if (msg.includes('PRECIO_INVALIDO')) return json({ error: 'PRECIO_INVALIDO' }, 400);
      console.error('create_pending_order:', orderError.message);
      return json({ error: 'ERROR_CREANDO_PEDIDO' }, 500);
    }

    const orderId = orderData.order_id;
    const externalReference = String(orderId);

    // Si algo falla más adelante, el pedido no queda colgado como pendiente
    const cancelOrder = async () => {
      await supabase
        .from('orders')
        .update({ status: 'cancelled', payment_status: 'cancelled' })
        .eq('id', orderId)
        .eq('status', 'pending_payment');
    };

    // Lee el pedido recién creado para armar los items con precios de la base
    const { data: orderRow, error: fetchError } = await supabase
      .from('orders')
      .select('items, subtotal, shipping_cost, total, public_order_number')
      .eq('id', orderId)
      .single();

    if (fetchError || !orderRow) {
      console.error('fetch order:', fetchError?.message);
      await cancelOrder();
      return json({ error: 'ERROR_PEDIDO' }, 500);
    }

    const mpItems = (orderRow.items || []).map((row) => ({
      id: `${row.product_id}-${row.size}`,
      title: String(row.name || 'Merch Doblevida').slice(0, 200),
      description: `Talle ${row.size}`.slice(0, 200),
      picture_url: row.image_url ? absoluteUrl(row.image_url, SITE_URL) : undefined,
      quantity: Number(row.quantity),
      unit_price: Number(row.price),
      currency_id: 'ARS'
    }));

    const functionsBase = `${SUPABASE_URL}/functions/v1`;

    const preference = {
      items: mpItems,
      payer: {
        name: customerName.slice(0, 60),
        email: customerEmail
      },
      back_urls: {
        success: `${SITE_URL}/pago-exito.html?ref=${externalReference}`,
        pending: `${SITE_URL}/pago-pendiente.html?ref=${externalReference}`,
        failure: `${SITE_URL}/pago-rechazado.html?ref=${externalReference}`
      },
      auto_return: 'approved',
      external_reference: externalReference,
      notification_url: `${functionsBase}/mp-webhook`,
      statement_descriptor: 'DOBLEVIDA',
      payment_methods: {
        excluded_payment_types: [],
        installments: 12
      },
      metadata: {
        order_id: String(orderId),
        public_order_number: orderRow.public_order_number
      }
    };

    const mpRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${MP_ACCESS_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(preference)
    });

    if (!mpRes.ok) {
      const errText = await mpRes.text();
      console.error('Mercado Pago preference error:', mpRes.status, errText);
      await cancelOrder();
      return json({ error: 'ERROR_MERCADO_PAGO' }, 502);
    }

    const pref = await mpRes.json();

    await supabase
      .from('orders')
      .update({ mercado_pago_preference_id: pref.id })
      .eq('id', orderId);

    return json({
      init_point: pref.init_point,
      sandbox_init_point: pref.sandbox_init_point,
      order_id: orderId,
      public_order_number: orderRow.public_order_number,
      total: orderRow.total
    });
  } catch (e) {
    console.error('create-preference fatal:', e?.message || e);
    return json({ error: 'ERROR_INTERNO' }, 500);
  }
});

function absoluteUrl(path, siteUrl) {
  if (/^https?:\/\//i.test(path)) return path;
  return `${siteUrl}/${String(path).replace(/^\/+/, '')}`;
}
