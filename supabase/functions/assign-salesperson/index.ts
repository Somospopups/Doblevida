// DOBLEVIDA — Asigna una única persona vendedora a un pedido pagado.
import { createClient } from 'npm:@supabase/supabase-js@2';
import {sendOrderEmail} from '../_shared/order-email.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {...corsHeaders, 'Content-Type':'application/json'}
});
const allowed = new Set(['Juanma','Javi','Colo','Seba']);

Deno.serve(async req => {
  if(req.method==='OPTIONS') return new Response('ok',{headers:corsHeaders});
  if(req.method!=='POST') return json({error:'METHOD_NOT_ALLOWED'},405);
  try{
    const body = await req.json();
    const orderId = Number(body?.ref);
    const salesperson = String(body?.salesperson||'').trim();
    if(!Number.isInteger(orderId)||orderId<=0||!allowed.has(salesperson)) return json({error:'INVALID_DATA'},400);

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      {auth:{persistSession:false}}
    );
    const {data:order,error:readError}=await supabase
      .from('orders')
      .select('id,payment_status,status,salesperson,payment_method,transfer_receipt_submitted_at')
      .eq('id',orderId)
      .single();
    if(readError||!order) return json({error:'ORDER_NOT_FOUND'},404);
    if(order.payment_status!=='approved' && !(order.payment_method==='bank_transfer'&&order.transfer_receipt_submitted_at)) return json({error:'PAYMENT_NOT_APPROVED'},409);
    if(order.salesperson){
      return json({ok:true,salesperson:order.salesperson,locked:true});
    }

    const {data:updated,error:updateError}=await supabase
      .from('orders')
      .update({salesperson,salesperson_selected_at:new Date().toISOString()})
      .eq('id',orderId)
      .is('salesperson',null)
      .select('salesperson')
      .maybeSingle();
    if(updateError) throw updateError;
    if(!updated){
      const {data:current}=await supabase.from('orders').select('salesperson').eq('id',orderId).single();
      return json({ok:true,salesperson:current?.salesperson||null,locked:true});
    }
    await sendOrderEmail(supabase,orderId,'salesperson_assigned');
    return json({ok:true,salesperson:updated.salesperson,locked:false});
  }catch(error){
    console.error('assign-salesperson:',error?.message||error);
    return json({error:'INTERNAL_ERROR'},500);
  }
});
