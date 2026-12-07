// DOBLEVIDA — Confirma el pago al volver del checkout de Mercado Pago.
// Consulta la orden en MP (fuente de verdad) y aprueba/rechaza el pedido.
// Complementa al webhook: funciona aunque el webhook no esté configurado en MP.
import { createClient } from 'npm:@supabase/supabase-js@2';
import {sendOrderEmail} from '../_shared/order-email.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS'
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'GET') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);

  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
    const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const MP_ACCESS_TOKEN = Deno.env.get('MP_ACCESS_TOKEN');

    if (!MP_ACCESS_TOKEN) return json({ error: 'MP_NOT_CONFIGURED' }, 500);

    const url = new URL(req.url);
    const ref = url.searchParams.get('ref');
    const orderId = Number(ref);
    if (!Number.isFinite(orderId) || orderId < 1) {
      return json({ error: 'REF_INVALIDO' }, 400);
    }

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false }
    });

    const { data: order, error: orderError } = await supabase
      .from('orders')
      .select('id, public_order_number, status, payment_status, mercado_pago_preference_id')
      .eq('id', orderId)
      .single();

    if (orderError || !order) return json({ error: 'PEDIDO_INEXISTENTE' }, 404);

    // Ya aprobado: nada que hacer (idempotente)
    if (order.payment_status === 'approved') {
      return json({ ok: true, result: 'already_approved', order_id: orderId });
    }

    let mpOrder = null;

    // 1) Si guardamos el id de MP al crear el checkout, lo consultamos directo
    if (order.mercado_pago_preference_id) {
      const byId = await fetch(
        `https://api.mercadopago.com/v1/orders/${order.mercado_pago_preference_id}`,
        { headers: { Authorization: `Bearer ${MP_ACCESS_TOKEN}` } }
      );
      if (byId.ok) mpOrder = await byId.json();
    }

    // 2) Fallback: buscar por external_reference
    if (!mpOrder) {
      const mpRes = await fetch(
        `https://api.mercadopago.com/v1/orders/search?external_reference=${orderId}&limit=1`,
        { headers: { Authorization: `Bearer ${MP_ACCESS_TOKEN}` } }
      );
      if (mpRes.ok) {
        const search = await mpRes.json();
        mpOrder = search?.results?.[0] || null;
      }
    }

    if (!mpOrder) {
      return json({ ok: true, result: 'not_found_in_mp', order_id: orderId });
    }

    const st = mpOrder.status;
    const detail = mpOrder.status_detail;
    const txPay = mpOrder?.transactions?.payments?.[0];
    const paymentIdStr = String(txPay?.id || mpOrder.id);

    // ---- APROBADO ----
    if (st === 'processed' && (detail === 'accredited' || detail === 'partially_refunded')) {
      const { data: result, error } = await supabase.rpc('approve_order_stock', {
        p_order_id: orderId,
        p_payment_id: paymentIdStr,
        p_preference_id: mpOrder.id
      });
      if (error) {
        console.error('approve_order_stock:', error.message);
        if (error.message.includes('STOCK_INSUFICIENTE')) {
          return json({ ok: true, warning: 'stock_insuficiente_revisar', order_id: orderId });
        }
        return json({ error: 'APPROVE_FAILED' }, 500);
      }
      await sendOrderEmail(supabase,orderId,'payment_approved');
      return json({ ok: true, result: result?.result || 'approved', order_id: orderId });
    }

    // ---- RECHAZADO / CANCELADO ----
    if (st === 'failed' || st === 'canceled') {
      if (order.payment_status !== 'approved') {
        await supabase
          .from('orders')
          .update({
            payment_status: st === 'failed' ? 'rejected' : 'cancelled',
            status: 'cancelled',
            mercado_pago_payment_id: paymentIdStr
          })
          .eq('id', orderId)
          .eq('payment_status', 'pending');
      }
      await sendOrderEmail(supabase,orderId,'payment_rejected');
      return json({ ok: true, result: st, order_id: orderId });
    }

    // ---- REEMBOLSO ----
    if (st === 'refunded') {
      const { data: result, error } = await supabase.rpc('restore_order_stock', {
        p_order_id: orderId,
        p_reason: 'refund'
      });
      if (error) {
        console.error('restore_order_stock:', error.message);
        return json({ error: 'REFUND_FAILED' }, 500);
      }
      return json({ ok: true, result: result?.result || 'refunded', order_id: orderId });
    }

    // ---- PENDIENTE / EN PROCESO ----
    await supabase
      .from('orders')
      .update({ mercado_pago_payment_id: paymentIdStr })
      .eq('id', orderId)
      .eq('payment_status', 'pending');
    return json({ ok: true, result: st || 'pending', order_id: orderId });
  } catch (e) {
    console.error('confirm-payment fatal:', e?.message || e);
    return json({ error: 'ERROR_INTERNO' }, 500);
  }
});
