import {createClient} from 'npm:@supabase/supabase-js@2';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
Deno.serve(async req=>{
  if(req.method==='OPTIONS')return new Response('ok',{headers:cors});
  if(req.method!=='POST')return json({error:'METHOD_NOT_ALLOWED'},405);
  try{
    const body=await req.json(),coordinator=String(body?.coordinator||''),allowed=['Juanma','Javi','Colo','Seba'];
    if(!allowed.includes(coordinator))return json({error:'COORDINATOR_INVALID'},400);
    const raw=Array.isArray(body?.items)?body.items.slice(0,20):[];
    const items=raw.map((x:any)=>({product_id:Number(x.product_id)||null,name:String(x.name||'Producto').slice(0,120),size:String(x.size||'').slice(0,10),quantity:Math.max(1,Math.min(10,Number(x.quantity)||1))}));
    const units=Math.min(50,items.reduce((n:number,x:any)=>n+x.quantity,0));
    const visitor_id=String(body?.visitor_id||'').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,80)||null;
    const sb=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
    const {data:setting}=await sb.from('store_settings').select('value').eq('key','sale_cycle').maybeSingle();
    if(!setting?.value?.closed)return json({error:'SALE_IS_OPEN'},409);
    const {error}=await sb.from('preorder_interests').insert({coordinator,items,units,visitor_id});if(error)return json({error:'STORE_FAILED'},500);
    return json({ok:true,units});
  }catch{return json({error:'INVALID_REQUEST'},400)}
});
