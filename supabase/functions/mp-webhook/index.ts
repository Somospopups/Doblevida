// DOBLEVIDA — Webhook de Mercado Pago.
// Verifica el pago consultándolo directamente en Mercado Pago (nunca confía en el payload).
// Procesamiento idempotente vía approve_order_stock / restore_order_stock.
import { createClient } from 'npm:@supabase/supabase-js@2';
import {sendOrderEmail} from '../_shared/order-email.ts';

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });

Deno.serve(async (req) => {
  if (req.method !== 'POST' && req.method !== 'GET') return json({ ok: true });

  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
    const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const MP_ACCESS_TOKEN = Deno.env.get('MP_ACCESS_TOKEN');

    if (!MP_ACCESS_TOKEN) return json({ error: 'MP_NOT_CONFIGURED' }, 500);

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false }
    });

    // Identifica el recurso desde el body o la query (IPN y webhooks nuevos)
    let paymentId = null;
    let topic = null;

    const url = new URL(req.url);
    topic = url.searchParams.get('type') || url.searchParams.get('topic') || null;
    paymentId = url.searchParams.get('data.id') || url.searchParams.get('id') || null;

    if (req.method === 'POST') {
      const contentType = req.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const body = await req.json().catch(() => null);
        if (body?.type === 'payment' || body?.topic === 'payment') {
          topic = 'payment';
          paymentId = body?.data?.id ? String(body.data.id) : paymentId;
        } else if (body?.type === 'order') {
          // Orders API (Checkout Pro moderno) avisa type=order
          topic = 'order';
          paymentId = body?.data?.id ? String(body.data.id) : paymentId;
        } else if (body?.type === 'merchant_order') {
          topic = body.type;
          paymentId = body?.data?.id ? String(body.data.id) : paymentId;
        }
      } else if (contentType.includes('application/x-www-form-urlencoded')) {
        const form = await req.formData();
        topic = String(form.get('type') || form.get('topic') || topic || '');
        paymentId = String(form.get('data.id') || form.get('id') || paymentId || '');
      }
    }

    if (topic && topic !== 'payment' && topic !== 'order' && !paymentId) {
      return json({ ok: true, ignored: topic });
    }

    if (!paymentId) {
      return json({ ok: true, ignored: 'sin_payment_id' });
    }

    let externalReference = null;
    let mpStatus = null;
    let paymentIdStr = null;
    let preferenceId = null;

    if (topic === 'order') {
      // ---- Orders API: consulta la orden y mapea su estado ----
      const oRes = await fetch(`https://api.mercadopago.com/v1/orders/${paymentId}`, {
        headers: { Authorization: `Bearer ${MP_ACCESS_TOKEN}` }
      });
      if (!oRes.ok) {
        console.error('orders fetch:', oRes.status, await oRes.text());
        return json({ error: 'MP_QUERY_FAILED' }, 502);
      }
      const mpOrder = await oRes.json();
      externalReference = mpOrder.external_reference;
      preferenceId = mpOrder.id;

      const txPay = mpOrder?.transactions?.payments?.[0];
      paymentIdStr = String(txPay?.id || mpOrder.id);

      const st = mpOrder.status;
      const detail = mpOrder.status_detail;
      if (st === 'processed' && (detail === 'accredited' || detail === 'partially_refunded')) {
        mpStatus = 'approved';
      } else if (st === 'failed') {
        mpStatus = 'rejected';
      } else if (st === 'canceled') {
        mpStatus = 'cancelled';
      } else if (st === 'refunded') {
        mpStatus = 'refunded';
      } else {
        mpStatus = 'pending'; // created | processing | action_required
      }
    } else {
      // ---- Pagos clásicos: consulta el pago directamente en MP ----
      const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
        headers: { Authorization: `Bearer ${MP_ACCESS_TOKEN}` }
      });

      if (!mpRes.ok) {
        console.error('payments fetch:', mpRes.status, await mpRes.text());
        return json({ error: 'MP_QUERY_FAILED' }, 502);
      }

      const payment = await mpRes.json();
      externalReference = payment.external_reference;
      mpStatus = payment.status; // approved | pending | in_process | rejected | cancelled | refunded | charged_back
      paymentIdStr = String(payment.id);
      preferenceId = payment.preference_id || null;
    }

    if (!externalReference) {
      return json({ ok: true, ignored: 'sin_external_reference' });
    }

    const orderId = Number(externalReference);
    if (!Number.isFinite(orderId)) {
      return json({ ok: true, ignored: 'external_reference_invalido' });
    }

    const { data: order, error: orderError } = await supabase
      .from('orders')
      .select('id, status, payment_status, mercado_pago_payment_id')
      .eq('id', orderId)
      .single();

    if (orderError || !order) {
      console.error('order not found:', orderId, orderError?.message);
      return json({ ok: true, ignored: 'pedido_inexistente' });
    }

    // ---- PAGO APROBADO ----
    if (mpStatus === 'approved') {
      const { data: result, error } = await supabase.rpc('approve_order_stock', {
        p_order_id: orderId,
        p_payment_id: paymentIdStr,
        p_preference_id: preferenceId
      });

      if (error) {
        console.error('approve_order_stock:', error.message);
        // Si falla por stock, no se aprueba: el pedido queda pendiente para revisión manual
        if (error.message.includes('STOCK_INSUFICIENTE')) {
          await supabase
            .from('orders')
            .update({
              mercado_pago_payment_id: paymentIdStr,
              payment_status: 'pending',
              status: 'pending_payment'
            })
            .eq('id', orderId);
          return json({ ok: true, warning: 'stock_insuficiente_revisar', order_id: orderId });
        }
        return json({ error: 'APPROVE_FAILED' }, 500);
      }

      await sendOrderEmail(supabase,orderId,'payment_approved');
      return json({ ok: true, result: result?.result || 'approved', order_id: orderId });
    }

    // ---- PAGO RECHAZADO / CANCELADO ----
    if (mpStatus === 'rejected' || mpStatus === 'cancelled') {
      // Idempotente: solo cambia si todavía no estaba aprobado
      if (order.payment_status !== 'approved') {
        await supabase
          .from('orders')
          .update({
            payment_status: mpStatus === 'rejected' ? 'rejected' : 'cancelled',
            status: 'cancelled',
            mercado_pago_payment_id: paymentIdStr
          })
          .eq('id', orderId)
          .eq('payment_status', 'pending'); // no pisa un estado ya avanzado
      }
      await sendOrderEmail(supabase,orderId,'payment_rejected');
      return json({ ok: true, result: mpStatus, order_id: orderId });
    }

    // ---- PAGO PENDIENTE / EN PROCESO ----
    if (mpStatus === 'pending' || mpStatus === 'in_process' || mpStatus === 'authorized') {
      if (order.payment_status === 'pending') {
        await supabase
          .from('orders')
          .update({ mercado_pago_payment_id: paymentIdStr })
          .eq('id', orderId);
      }
      return json({ ok: true, result: mpStatus, order_id: orderId });
    }

    // ---- REEMBOLSO ----
    if (mpStatus === 'refunded' || mpStatus === 'charged_back') {
      const { data: result, error } = await supabase.rpc('restore_order_stock', {
        p_order_id: orderId,
        p_reason: 'refund'
      });
      if (error) {
        console.error('restore_order_stock:', error.message);
        return json({ error: 'REFUND_FAILED' }, 500);
      }
      await supabase
        .from('orders')
        .update({ mercado_pago_payment_id: paymentIdStr })
        .eq('id', orderId);
      return json({ ok: true, result: result?.result || 'refunded', order_id: orderId });
    }

    return json({ ok: true, result: mpStatus, order_id: orderId });
  } catch (e) {
    console.error('mp-webhook fatal:', e?.message || e);
    return json({ error: 'ERROR_INTERNO' }, 500);
  }
});
