import {createClient} from 'npm:@supabase/supabase-js@2';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
const allowed=new Set(['page_view','product_view','add_to_cart','checkout_start','mp_redirect','checkout_error']);
Deno.serve(async req=>{
  if(req.method==='OPTIONS')return new Response('ok',{headers:cors});
  if(req.method!=='POST')return json({error:'METHOD_NOT_ALLOWED'},405);
  try{
    const body=await req.json();
    const event_name=String(body?.event_name||'');
    const visitor_id=String(body?.visitor_id||'').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,80);
    if(!allowed.has(event_name)||visitor_id.length<8)return json({error:'INVALID_EVENT'},400);
    const product_id=Number(body?.product_id)>0?Number(body.product_id):null;
    const metadata:Record<string,unknown>={};
    if(body?.metadata?.device)metadata.device=String(body.metadata.device).slice(0,20);
    if(body?.metadata?.payment)metadata.payment=String(body.metadata.payment).slice(0,30);
    if(body?.metadata?.code)metadata.code=String(body.metadata.code).slice(0,80);
    const sb=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
    const {error}=await sb.from('analytics_events').insert({event_name,visitor_id,product_id,metadata});
    if(error){console.error(error.message);return json({error:'STORE_FAILED'},500)}
    return json({ok:true});
  }catch{return json({error:'INVALID_REQUEST'},400)}
});
