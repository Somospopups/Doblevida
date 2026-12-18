import {createClient} from 'npm:@supabase/supabase-js@2';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
Deno.serve(async req=>{
  if(req.method==='OPTIONS')return new Response('ok',{headers:cors});
  if(req.method!=='POST')return json({error:'METHOD_NOT_ALLOWED'},405);
  try{
    const auth=req.headers.get('Authorization')||'';
    const url=Deno.env.get('SUPABASE_URL')!,anon=Deno.env.get('SUPABASE_ANON_KEY')!,service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,token=Deno.env.get('MP_ACCESS_TOKEN');
    if(!token)return json({error:'MP_NOT_CONFIGURED'},500);
    const authClient=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false}});
    const {data:userData}=await authClient.auth.getUser();
    if(!userData?.user)return json({error:'UNAUTHORIZED'},401);
    const body=await req.json().catch(()=>({})),orderId=Number(body?.order_id);
    if(!Number.isFinite(orderId)||orderId<1)return json({error:'ORDER_INVALID'},400);
    const sb=createClient(url,service,{auth:{persistSession:false}});
    const {data:order,error}=await sb.from('orders').select('id,total,payment_method,payment_status,status,mercado_pago_preference_id,mercado_pago_payment_id').eq('id',orderId).single();
    if(error||!order)return json({error:'ORDER_NOT_FOUND'},404);
    if(order.payment_method==='bank_transfer')return json({error:'NOT_MERCADO_PAGO'},400);
    let payment:any=null,mpOrder:any=null;
    const ref=String(order.mercado_pago_preference_id||'');
    if(ref.startsWith('ORD')){
      const r=await fetch(`https://api.mercadopago.com/v1/orders/${encodeURIComponent(ref)}`,{headers:{Authorization:`Bearer ${token}`}});
      if(r.ok){mpOrder=await r.json();const tx=mpOrder?.transactions?.payments||[];payment=tx.find((x:any)=>['approved','processed'].includes(String(x.status)))||tx[0]||null;}
    }
    if(!payment&&order.mercado_pago_payment_id&&!String(order.mercado_pago_payment_id).startsWith('ORD')){
      const r=await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(order.mercado_pago_payment_id)}`,{headers:{Authorization:`Bearer ${token}`}});if(r.ok)payment=await r.json();
    }
    if(!payment){
      const r=await fetch(`https://api.mercadopago.com/v1/payments/search?external_reference=${orderId}&sort=date_created&criteria=desc&limit=20`,{headers:{Authorization:`Bearer ${token}`}});
      if(r.ok){const search=await r.json();payment=(search?.results||[]).find((x:any)=>x.status==='approved')||search?.results?.[0]||null;}
    }
    const now=new Date().toISOString();
    let status='not_found',amount=0,paymentId:null,approved=false;
    if(mpOrder){
      const tx=mpOrder?.transactions?.payments?.[0];status=mpOrder.status==='processed'&&['accredited','partially_refunded'].includes(mpOrder.status_detail)?'approved':String(mpOrder.status||'unknown');amount=Number(mpOrder.total_paid_amount||tx?.paid_amount||0);paymentId=tx?.id?String(tx.id):null;approved=status==='approved';
    }else if(payment){status=String(payment.status||'unknown');amount=Number(payment.transaction_amount||payment.total_paid_amount||0);paymentId=payment.id?String(payment.id):null;approved=status==='approved';}
    const expected=Number(order.total||0),amountMatches=Math.abs(amount-expected)<=0.05,verified=approved&&amountMatches&&!!paymentId;
    const update:any={mercado_pago_verified_at:now,mercado_pago_verified_amount:amount,mercado_pago_verified_status:verified?'approved':approved&&!amountMatches?'amount_mismatch':status};
    if(verified){update.payment_status='approved';if(order.status==='pending_payment'||order.status==='cancelled')update.status='paid';update.mercado_pago_payment_id=paymentId;}
    else if(order.payment_status==='approved'){update.payment_status='pending';if(['paid','preparing','ready_for_pickup','shipped','delivered'].includes(order.status))update.status='pending_payment';}
    const {error:updateError}=await sb.from('orders').update(update).eq('id',orderId);if(updateError)return json({error:'UPDATE_FAILED'},500);
    return json({ok:true,verified,status:update.mercado_pago_verified_status,payment_id:paymentId,amount,expected,amount_matches:amountMatches,verified_at:now});
  }catch(e){console.error(e);return json({error:'INTERNAL_ERROR'},500)}
});
