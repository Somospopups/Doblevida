import {createClient} from 'npm:@supabase/supabase-js@2';
import {sendOrderEmail} from '../_shared/order-email.ts';
const H={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'};
const out=(b:any,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{...H,'Content-Type':'application/json'}});
Deno.serve(async req=>{
  if(req.method==='OPTIONS')return new Response('ok',{headers:H});
  if(req.method!=='POST')return out({error:'METHOD_NOT_ALLOWED'},405);
  try{
    const body=await req.json();
    const id=Number(body?.ref),path=String(body?.path||''),type=String(body?.type||''),base64=String(body?.data||'');
    if(!id||!path.startsWith(id+'/')||!base64)return out({error:'INVALID_DATA'},400);
    if(!['image/jpeg','image/png','image/webp','application/pdf'].includes(type))return out({error:'FILE_TYPE'},400);
    let binary:string;try{binary=atob(base64);}catch{return out({error:'INVALID_BASE64'},400);}
    if(binary.length<=0||binary.length>5*1024*1024)return out({error:'FILE_SIZE'},400);
    const bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    const sb=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
    const {data:o,error:oe}=await sb.from('orders').select('id,transfer_receipt_path,transfer_receipt_submitted_at').eq('id',id).eq('payment_method','bank_transfer').single();
    if(oe||!o||o.transfer_receipt_path!==path)return out({error:'ORDER_NOT_FOUND'},404);
    if(o.transfer_receipt_submitted_at)return out({ok:true,already:true});
    const {data:bucket}=await sb.storage.getBucket('transfer-receipts');
    if(!bucket){const {error:createBucketError}=await sb.storage.createBucket('transfer-receipts',{public:false,fileSizeLimit:5242880,allowedMimeTypes:['image/jpeg','image/png','image/webp','application/pdf']});if(createBucketError&&!String(createBucketError.message).toLowerCase().includes('already'))return out({error:'BUCKET_CREATE_FAILED',detail:createBucketError.message},500);}
    const {error:up}=await sb.storage.from('transfer-receipts').upload(path,bytes,{contentType:type,upsert:true});
    if(up){console.error('receipt upload',up);return out({error:'UPLOAD_FAILED',detail:up.message},500);}
    const {error:update}=await sb.from('orders').update({transfer_receipt_submitted_at:new Date().toISOString()}).eq('id',id);if(update)return out({error:'ORDER_UPDATE_FAILED',detail:update.message},500);
    await sendOrderEmail(sb,id,'receipt_received');
    return out({ok:true});
  }catch(e){console.error('upload-transfer-receipt',e);return out({error:'ERROR_INTERNO',detail:String(e?.message||e)},500);}
});
