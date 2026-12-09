// DOBLEVIDA — Crea una preferencia Mercado Pago Checkout Pro.
// Precios y stock se recalculan SIEMPRE en el servidor. Nunca se confía en el navegador.
import { createClient } from 'npm:@supabase/supabase-js@2';
import {sendOrderEmail} from '../_shared/order-email.ts';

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
      .select('items, subtotal, promotion_discount, shipping_cost, total, public_order_number')
      .eq('id', orderId)
      .single();

    if (fetchError || !orderRow) {
      console.error('fetch order:', fetchError?.message);
      await cancelOrder();
      return json({ error: 'ERROR_PEDIDO' }, 500);
    }

    // Cargo informado al comprador por utilizar Mercado Pago:
    // comisión 6,29% + IVA 21%, calculada siempre sobre el total base del servidor.
    const baseTotal = Number(orderRow.total);
    const mercadoPagoFeeRate = 0.0629 * 1.21;
    const mercadoPagoFee = Number((baseTotal * mercadoPagoFeeRate).toFixed(2));
    const mercadoPagoTotal = Number((baseTotal + mercadoPagoFee).toFixed(2));

    const promotionDiscount = Number(orderRow.promotion_discount || 0);
    const merchandiseTotal = Number(orderRow.subtotal) - promotionDiscount;
    const mpItems = promotionDiscount > 0 ? [{
      title: 'Remeras Doblevida — Promo 2 por $50.000',
      description: `Descuento promocional: $${promotionDiscount.toFixed(2)}`,
      quantity: 1,
      unit_measure: 'unit',
      unit_price: merchandiseTotal.toFixed(2),
      total_amount: merchandiseTotal.toFixed(2)
    }] : (orderRow.items || []).map((row) => ({
      title: String(row.name || 'Merch Doblevida').slice(0, 200),
      description: `Talle ${row.size}`.slice(0, 200),
      quantity: Number(row.quantity),
      unit_measure: 'unit',
      unit_price: Number(row.price).toFixed(2),
      total_amount: (Number(row.price) * Number(row.quantity)).toFixed(2)
    }));

    // El envío va como ítem aparte para que la suma coincida con total_amount
    if (Number(orderRow.shipping_cost) > 0) {
      mpItems.push({
        title: 'Envío',
        description: 'Costo de envío',
        quantity: 1,
        unit_measure: 'unit',
        unit_price: Number(orderRow.shipping_cost).toFixed(2),
        total_amount: Number(orderRow.shipping_cost).toFixed(2)
      });
    }

    mpItems.push({
      title: 'Cargo de servicio Mercado Pago',
      description: '6,29% + IVA por procesamiento del pago',
      quantity: 1,
      unit_measure: 'unit',
      unit_price: mercadoPagoFee.toFixed(2),
      total_amount: mercadoPagoFee.toFixed(2)
    });

    // El total guardado debe coincidir con el cobrado y con confirm-payment.
    const { error: totalUpdateError } = await supabase
      .from('orders')
      .update({ total: mercadoPagoTotal })
      .eq('id', orderId);
    if (totalUpdateError) {
      console.error('update Mercado Pago fee:', totalUpdateError.message);
      await cancelOrder();
      return json({ error: 'ERROR_ACTUALIZANDO_TOTAL' }, 500);
    }

    // Orders API (Checkout Pro moderno): permite excluir account_money,
    // cosa que la API de preferencias clásica no deja hacer.
    const orderPayload = {
      type: 'online',
      processing_mode: 'manual',
      total_amount: mercadoPagoTotal.toFixed(2),
      external_reference: externalReference,
      payer: { email: customerEmail },
      items: mpItems,
      config: {
        // notification_url no existe en Orders API: el webhook se configura
        // desde el panel de MP. La confirmación al volver la hace confirm-payment.
        payment_method: {
          not_allowed_types: ['account_money'],
          max_installments: 12
        },
        online: {
          success_url: `${SITE_URL}/pago-exito.html?ref=${externalReference}`,
          failure_url: `${SITE_URL}/pago-rechazado.html?ref=${externalReference}`,
          pending_url: `${SITE_URL}/pago-pendiente.html?ref=${externalReference}`,
          auto_return: 'approved'
        }
      }
    };

    const mpRes = await fetch('https://api.mercadopago.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${MP_ACCESS_TOKEN}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': crypto.randomUUID()
      },
      body: JSON.stringify(orderPayload)
    });

    let checkoutUrl = null;
    let mercadoPagoReference = null;

    if (mpRes.ok) {
      const mpOrder = await mpRes.json();
      checkoutUrl = mpOrder.checkout_url;
      mercadoPagoReference = mpOrder.id;
    } else {
      // Respaldo inmediato: si Orders API rechaza una configuración o cambia su
      // validación, usamos Checkout Pro Preferences para no bloquear las ventas.
      const orderErrorText = await mpRes.text();
      console.error('Mercado Pago Orders error; trying Preferences fallback:', mpRes.status, orderErrorText);
      const preferencePayload = {
        items: mpItems.map(({ title, description, quantity, unit_price }) => ({
          title, description, quantity, unit_price: Number(unit_price), currency_id: 'ARS'
        })),
        payer: { email: customerEmail },
        external_reference: externalReference,
        back_urls: {
          success: `${SITE_URL}/pago-exito.html?ref=${externalReference}`,
          failure: `${SITE_URL}/pago-rechazado.html?ref=${externalReference}`,
          pending: `${SITE_URL}/pago-pendiente.html?ref=${externalReference}`
        },
        auto_return: 'approved',
        notification_url: `${SUPABASE_URL}/functions/v1/mp-webhook`,
        statement_descriptor: 'DOBLEVIDA'
      };
      const preferenceRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
        method: 'POST',
        headers: { Authorization: `Bearer ${MP_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(preferencePayload)
      });
      if (!preferenceRes.ok) {
        const preferenceErrorText = await preferenceRes.text();
        console.error('Mercado Pago Preferences fallback error:', preferenceRes.status, preferenceErrorText);
        await cancelOrder();
        let mpCode = 'unknown';
        try { const parsed = JSON.parse(preferenceErrorText); mpCode = String(parsed?.error || parsed?.cause?.[0]?.code || parsed?.message || 'unknown').slice(0, 80); } catch {}
        return json({ error: 'ERROR_MERCADO_PAGO', mp_status: preferenceRes.status, mp_code: mpCode }, 502);
      }
      const preference = await preferenceRes.json();
      checkoutUrl = preference.init_point;
      mercadoPagoReference = preference.id;
    }

    if (!checkoutUrl || !mercadoPagoReference) {
      await cancelOrder();
      return json({ error: 'ERROR_MERCADO_PAGO' }, 502);
    }

    await supabase.from('orders').update({ mercado_pago_preference_id: mercadoPagoReference }).eq('id', orderId);
    await sendOrderEmail(supabase, orderId, 'created_mp');

    return json({
      init_point: checkoutUrl,
      sandbox_init_point: checkoutUrl,
      order_id: orderId,
      public_order_number: orderRow.public_order_number,
      total: mercadoPagoTotal,
      mercado_pago_fee: mercadoPagoFee
    });
  } catch (e) {
    console.error('create-preference fatal:', e?.message || e);
    return json({ error: 'ERROR_INTERNO' }, 500);
  }
});
