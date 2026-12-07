import {createClient} from 'npm:@supabase/supabase-js@2';
const H={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'};
const out=(b:any,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{...H,'Content-Type':'application/json'}});
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:H});
 if(req.method!=='POST')return out({error:'METHOD_NOT_ALLOWED'},405);
 let stage='START';
 try{
  stage='READ_BODY';const b=await req.json(),c=b.customer||{},items=Array.isArray(b.items)?b.items:[];
  if(!c.name||!c.email||!c.phone||!items.length)return out({error:'FALTAN_DATOS',stage},400);
  const mime=String(b.receipt_type||''),ext:any={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf'};
  if(!ext[mime])return out({error:'ARCHIVO_INVALIDO',stage},400);
  const sb=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
  const clean=items.map((i:any)=>({product_id:Number(i.product_id),size:String(i.size||'').toUpperCase(),quantity:Number(i.quantity)}));
  stage='CREATE_ORDER';
  const {data,error}=await sb.rpc('create_pending_order',{p_items:clean,p_shipping_method:['pickup','local','national'].includes(b.shipping_method)?b.shipping_method:'pickup',p_customer_name:String(c.name).trim().slice(0,120),p_customer_email:String(c.email).trim().toLowerCase().slice(0,160),p_customer_phone:String(c.phone).trim().slice(0,40),p_customer_document:c.document?String(c.document).slice(0,40):null,p_shipping_address:b.shipping_address||{}});
  if(error)return out({error:error.message.includes('STOCK')?'STOCK_INSUFICIENTE':'ERROR_CREANDO_PEDIDO',stage,detail:error.message},409);
  const id=Number(data?.order_id);if(!id)return out({error:'ORDER_ID_MISSING',stage,detail:JSON.stringify(data)},500);
  const path=`${id}/${crypto.randomUUID()}.${ext[mime]}`;
  stage='MARK_TRANSFER';
  const {error:updateError}=await sb.from('orders').update({payment_method:'bank_transfer',transfer_receipt_path:path}).eq('id',id);
  if(updateError)return out({error:'TRANSFER_UPDATE_FAILED',stage,detail:updateError.message,order_id:id},500);
  stage='DONE';
  return out({order_id:id,public_order_number:data.public_order_number,total:data.total,path});
 }catch(e){console.error('create-transfer-order',stage,e);return out({error:'ERROR_INTERNO',stage,detail:String(e?.message||e)},500);}
});
