// DOBLEVIDA — tienda pública. Lee productos de Supabase con fallback al catálogo estático.
const FALLBACK_PRODUCTS = [
  {id:1,name:'A LA MIERDA EL RESTO — Remera blanca',price:28000,img:'assets/oficial-a-la-mierda-el-resto.webp',tag:'OFICIAL',sale_mode:'preorder',active:true,position:1},
  {id:4,name:'MINIVAN — Remera negra',price:28000,img:'assets/oficial-minivan.webp',tag:'OFICIAL',sale_mode:'preorder',active:true,position:2},
  {id:5,name:'PESADILLAS — Remera negra',price:28000,img:'assets/oficial-pesadillas.webp',tag:'OFICIAL',sale_mode:'preorder',active:true,position:3},
  {id:7,name:'RESPIRAR — Remera negra',price:28000,img:'assets/oficial-respirar.webp',tag:'OFICIAL',sale_mode:'preorder',active:true,position:4},
  {id:8,name:'DONDE TODO — Remera blanca',price:28000,img:'assets/oficial-donde-todo.webp',tag:'OFICIAL',sale_mode:'preorder',active:true,position:5},
  {id:6,name:'REFLEJO — Remera negra',price:28000,img:'assets/oficial-reflejo.webp',tag:'OFICIAL',sale_mode:'preorder',active:true,position:6},
  {id:2,name:'ICON DARK — Remera negra',price:28000,img:'assets/oficial-icon-dark.webp',tag:'OFICIAL',sale_mode:'preorder',active:true,position:7},
  {id:3,name:'ICON WHITE — Remera blanca',price:28000,img:'assets/oficial-icon-white.webp',tag:'OFICIAL',sale_mode:'preorder',active:true,position:8}
];

let products = FALLBACK_PRODUCTS.slice();
let stockMap = {}; // product_id -> {size: available}
let storeShipping = {pickup:true,local:false,national:false,localPrice:0,nationalPrice:0,freeFrom:0,message:'Coordinaremos la entrega después de tu compra.'};
let saleCycle={closed:false,minimum:10,message:'La producción de esta preventa ya fue cerrada. Podés realizar una nueva consulta, que quedará en espera hasta la apertura de la próxima tanda.'};
let storeData = {transferAlias:'doblevida.merch',transferHolder:'Juan Manuel Córdoba',transferBank:'Banco Macro',transferAccountType:'Caja de ahorro',transferCbu:'2850320040095531034408'};
let usingSupabase = false;

// Estado del carrito (siempre derivado del catálogo vivo)
let cart = {};
let cartSizes = {}, cartVariants = {};
let lastCartProductId=localStorage.getItem('dv-last-cart-product')||'';
let cartReminderDismissed=false;
try { cart=JSON.parse(localStorage.getItem('doblevida-cart-v3')||'{}')||{}; } catch (_) { cart={}; }
try { cartSizes=JSON.parse(localStorage.getItem('doblevida-cart-sizes-v1')||'{}')||{}; } catch (_) { cartSizes={}; }
try { cartVariants=JSON.parse(localStorage.getItem('doblevida-cart-variants-v1')||'{}')||{}; } catch (_) { cartVariants={}; }
Object.keys(cart).forEach(id=>{ if(!(Number(cart[id])>0)) delete cart[id]; else cart[id]=Number(cart[id]); });
Object.entries(cart).forEach(([id,q])=>{if(!Array.isArray(cartVariants[id]))cartVariants[id]=Array.from({length:q},()=>cartSizes[id]||'S');while(cartVariants[id].length<q)cartVariants[id].push(cartSizes[id]||'S');cartVariants[id]=cartVariants[id].slice(0,q);});

const $ = s => document.querySelector(s);
const analyticsVisitor=(()=>{let id=localStorage.getItem('dv-visitor-id');if(!id){id=crypto.randomUUID().replace(/-/g,'');localStorage.setItem('dv-visitor-id',id)}return id})();
function trackEvent(event_name,product_id=null,metadata={}){try{const client=supabaseClient();if(!client)return;client.from('analytics_events').insert({event_name,visitor_id:analyticsVisitor,product_id,metadata:{...metadata,device:innerWidth<760?'mobile':'desktop'}}).then(({error})=>{if(error)console.warn('monitor:',error.code);});}catch(_){}}
const $$ = s => [...document.querySelectorAll(s)];
const money = n => '$' + Number(n||0).toLocaleString('es-AR');
const SIZES = ['S','M','L','XL','2XL','3XL'];
const validIds = () => new Set(products.map(p => String(p.id)));

function supabaseClient(){
  if(!window.supabase || !window.DV_CONFIG) return null;
  try { return window.supabase.createClient(window.DV_CONFIG.supabaseUrl, window.DV_CONFIG.supabaseAnonKey); }
  catch(_) { return null; }
}

async function loadCatalog(){
  const client = supabaseClient();
  if(!client) return;
  try {
    const {data, error} = await client
      .from('products')
      .select('id,name,slug,description,price,image_url,active,position,sale_mode')
      .eq('active', true)
      .order('position', {ascending:true});
    if(error || !data || !data.length) return;

    products = data.map(p => ({
      id: p.id,
      name: p.name,
      price: Number(p.price),
      img: p.image_url || 'assets/doblevida-logo-black.png',
      tag: 'OFICIAL',
      sale_mode: p.sale_mode || 'preorder',
      active: p.active !== false,
      position: p.position || 0,
      description: p.description || ''
    }));

    const {data: stock} = await client
      .from('public_stock_availability')
      .select('product_id,size,available');
    stockMap = {};
    (stock||[]).forEach(r => {
      (stockMap[r.product_id] = stockMap[r.product_id] || {});
      stockMap[r.product_id][r.size] = Number(r.available);
    });

    const {data: settings} = await client
      .from('store_settings')
      .select('key,value');
    const ship = (settings||[]).find(s => s.key === 'shipping');
    if(ship && ship.value) storeShipping = {...storeShipping, ...ship.value};
    const publicData=(settings||[]).find(s=>s.key==='store_data');
    if(publicData&&publicData.value) storeData={...storeData,...publicData.value};
    const cycle=(settings||[]).find(s=>s.key==='sale_cycle');if(cycle?.value)saleCycle={...saleCycle,...cycle.value};applySaleCycle();
    const bankFields={transferAlias:'doblevida.merch',transferHolder:'Juan Manuel Córdoba',transferVerifyHolder:'Juan Manuel Córdoba',transferBank:'Banco Macro',transferAccountType:'Caja de ahorro',transferCbu:'2850320040095531034408'};
    Object.entries(bankFields).forEach(([id,fallback])=>{const el=$('#'+id);if(!el)return;const key=id==='transferVerifyHolder'?'transferHolder':id;el.textContent=storeData[key]||fallback;});

    usingSupabase = true;
    renderProducts();
    renderCart();
  } catch(_) {
    usingSupabase = false;
    products = FALLBACK_PRODUCTS.slice();
    renderProducts();
    renderCart();
  }
}

const grid=$('#productGrid'), drawer=$('#drawer'), overlay=$('#overlay'), modal=$('#productModal');
const SIZE_MEASURES={S:[52,70],M:[54,72],L:[56,75],XL:[58,77],'2XL':[64,82],'3XL':[70,93]};
function updateSizeMeasures(size){const values=SIZE_MEASURES[size]||SIZE_MEASURES.S;$('#guideWidth').textContent=values[0]+' CM';$('#guideLength').textContent=values[1]+' CM';}
let selectedProduct = null;

function saleLabel(p){
  if(p.sale_mode==='soldout') return 'AGOTADO';
  if(p.sale_mode==='preorder') return 'PREVENTA';
  return 'EN STOCK';
}
function canBuy(p){
  return p.sale_mode !== 'soldout' && p.active !== false;
}
function availableFor(p, size){
  if(p.sale_mode!=='stock') return Infinity;
  const s = (stockMap[p.id]||{})[size];
  return typeof s === 'number' ? s : Infinity;
}

function renderProducts(list=products){
  grid.innerHTML=list.map(p=>`<article class="card is-visible ${p.name.includes('blanca') ? 'white-shirt' : ''} ${canBuy(p)?'':'sold-out'}" data-id="${p.id}" role="button" tabindex="0" aria-label="Ver ${p.name}">
    <span class="sale-badge ${p.sale_mode}">${saleLabel(p)}</span>
    <button class="product-image" type="button" data-action="details" aria-label="Ver ${p.name}"><img src="${p.img}" alt="${p.name}"></button>
    <div class="card-info"><div class="card-title">${p.name}</div><div class="price"><b>${money(p.price)}</b></div><button class="buy-button" type="button" data-action="buy" ${canBuy(p)?'':'disabled'}>${canBuy(p)?'COMPRAR':'AGOTADO'}</button></div>
  </article>`).join('');
}

function promoCalculation(){
  const units=[];cartEntries().forEach(([id,q])=>{const product=products.find(p=>p.id==id);for(let i=0;i<q;i++)units.push(Number(product?.price||0));});
  const subtotal=units.reduce((sum,price)=>sum+price,0),pairs=Math.floor(units.length/2),odd=units.length%2?Math.min(...units):0;
  const promotional=pairs*50000+odd,discount=Math.max(0,subtotal-promotional);
  return {quantity:units.length,pairs,subtotal,discount,total:subtotal-discount};
}
function persist(){localStorage.setItem('doblevida-cart-v3',JSON.stringify(cart));localStorage.setItem('doblevida-cart-sizes-v1',JSON.stringify(cartSizes));localStorage.setItem('doblevida-cart-variants-v1',JSON.stringify(cartVariants));renderCart();animateCartState();setTimeout(updateCartReminder,30);}
function renderCart(){
  const entries=Object.entries(cart).filter(([id,q])=>validIds().has(id)&&q>0);
  drawer.classList.toggle('cart-many',entries.length>3);
  $('#cartCount').textContent=entries.reduce((n,[,q])=>n+q,0);
  $('#cartItems').innerHTML=entries.map(([id,q])=>{
    const p=products.find(x=>x.id==id); if(!p) return '';
    const variants=cartVariants[id]||Array.from({length:q},()=>cartSizes[id]||'S');
    const summary=[...new Set(variants)].map(size=>`${size}${variants.filter(x=>x===size).length>1?' ×'+variants.filter(x=>x===size).length:''}`).join(' · ');
    const addSizes=SIZES.map(size=>`<button class="${size===(cartSizes[id]||'S')?'selected':''}" type="button" data-cart="size-add" data-id="${id}" data-size="${size}">${size}</button>`).join('');
    const removeSizes=[...new Set(variants)].map(size=>`<button type="button" data-cart="size-remove" data-id="${id}" data-size="${size}">${size}${variants.filter(x=>x===size).length>1?' ×'+variants.filter(x=>x===size).length:''}</button>`).join('');
    const modeTag = p.sale_mode==='preorder' ? '<small class="cart-mode">PREVENTA</small>' : p.sale_mode==='soldout' ? '<small class="cart-mode">AGOTADO</small>' : '';
    return `<div class="cart-row"><img src="${p.img}" alt=""><div class="cart-product-data"><h4>${p.name}</h4><span>${money(p.price)}</span>${modeTag}<small>Talles: ${summary}</small><div class="qty"><button type="button" data-cart="minus" data-id="${id}" aria-label="Quitar una unidad">−</button><b>${q}</b><button type="button" data-cart="plus" data-id="${id}" aria-label="Agregar una unidad y elegir talle">+</button></div><div class="cart-size-picker add-picker"><span>ELEGÍ EL TALLE A AGREGAR</span><div>${addSizes}</div></div><div class="cart-size-picker remove-picker"><span>¿QUÉ TALLE QUERÉS QUITAR?</span><div>${removeSizes}</div></div></div><button class="trash-button" type="button" data-cart="remove" data-id="${id}" aria-label="Eliminar ${p.name}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/></svg></button></div>`;
  }).join('')+(saleCycle.closed&&entries.length?'<div class="sale-closed-note">PREVENTA FINALIZADA · ESTA SELECCIÓN SE ENVIARÁ COMO CONSULTA PARA LA PRÓXIMA TANDA.</div>':'');
  const total=entries.reduce((n,[id,q])=>{const p=products.find(x=>x.id==id);return n+(p?p.price*q:0);},0);
  $('#subtotal').textContent=money(total);const promo=promoCalculation();$('#cartPromo').classList.toggle('hidden',!promo.discount);$('#cartPromoDiscount').textContent='−'+money(promo.discount);$('#cartPromoHint').textContent=promo.quantity%2===1?'AGREGÁ UNA REMERA MÁS Y PAGÁ 2 POR $50.000':promo.pairs?'PROMO 2 × $50.000 APLICADA ✓':'';$('#cartEmpty').style.display=entries.length?'none':'block'; $('#cartBottom').style.display=entries.length?'block':'none';
}
function buttonConfirm(button,label='AGREGADO ✓'){if(!button)return;const original=button.dataset.originalText||button.textContent;button.dataset.originalText=original;button.textContent=label;button.classList.remove('action-confirm');void button.offsetWidth;button.classList.add('action-confirm');button.disabled=true;setTimeout(()=>{button.textContent=original;button.classList.remove('action-confirm');button.disabled=false;},900);}
function animateCartState(){const count=$('#cartCount'),checkout=$('#checkout'),subtotal=$('#subtotal');[count,checkout,subtotal].forEach(el=>{if(!el)return;el.classList.remove('cart-change');void el.offsetWidth;el.classList.add('cart-change');setTimeout(()=>el.classList.remove('cart-change'),500);});}
function add(id,size){
  const p=products.find(x=>x.id==id); if(!p||!canBuy(p))return;
  const chosen=size||cartSizes[id]||'S';
  const next=(cart[id]||0)+1;
  if(p.sale_mode==='stock'){
    const max=availableFor(p,chosen);
    if(next>max){
      const toast=$('#toast'); toast.textContent='No hay más stock de '+p.name.split(' — ')[0]+' en talle '+chosen;
      toast.classList.add('show'); setTimeout(()=>toast.classList.remove('show'),2200);
      return;
    }
  }
  cart[id]=next; cartSizes[id]=chosen;(cartVariants[id]||(cartVariants[id]=[])).push(chosen);setLastCartProduct(id);persist();trackEvent('add_to_cart',Number(id));
}
function hideCartReminder(animated=false){const box=$('#cartReminder');if(!box)return;if(animated&&box.classList.contains('show')){box.classList.add('closing');setTimeout(()=>{box.classList.remove('show','closing');box.setAttribute('aria-hidden','true');},380);}else{box.classList.remove('show','closing');box.setAttribute('aria-hidden','true');}}
function setLastCartProduct(id){lastCartProductId=String(id);localStorage.setItem('dv-last-cart-product',lastCartProductId);cartReminderDismissed=false;}
function updateCartReminder(){
  const box=$('#cartReminder');if(!box)return;
  const entries=cartEntries(),units=entries.reduce((sum,[,q])=>sum+Number(q),0);
  const blocked=drawer.classList.contains('open')||modal.classList.contains('open')||$('#checkoutModal').classList.contains('open')||$('#nav').classList.contains('open')||$('#cancelCheckoutConfirm').classList.contains('open');
  if(!entries.length||blocked||cartReminderDismissed){hideCartReminder(false);return;}
  let id=lastCartProductId&&cart[lastCartProductId]?lastCartProductId:entries[entries.length-1][0];
  const product=products.find(p=>String(p.id)===String(id))||products.find(p=>String(p.id)===entries[0][0]);
  if(!product){box.classList.remove('show');return;}
  $('#cartReminderImage').src=product.img;$('#cartReminderImage').alt=product.name;box.classList.toggle('white-product',/blanca|white/i.test(product.name||''));
  $('#cartReminderText').textContent=`${units} ${units===1?'unidad guardada':'unidades y sus talles siguen guardados'}.`;
  const extra=Math.max(0,entries.length-1),badge=$('#cartReminderExtra');badge.textContent='+'+extra;badge.classList.toggle('hidden',extra<1);
  box.classList.remove('closing');box.classList.add('show');box.setAttribute('aria-hidden','false');
}
function openCart(){cartReminderDismissed=false;hideCartReminder(false);$('#nav').classList.remove('open');drawer.classList.add('open');overlay.classList.add('open');document.body.style.overflow='hidden';}

function closeLayers(){drawer.classList.remove('open');modal.classList.remove('open','design-mode');$('#checkoutModal').classList.remove('open');overlay.classList.remove('open');$('#nav').classList.remove('open');document.body.style.overflow='';setTimeout(updateCartReminder,180);}
function openProduct(id){
  trackEvent('product_view',Number(id));
  const p=products.find(x=>x.id===id); if(!p)return; selectedProduct=p;
  $('#modalProductImage').src=p.img; $('#modalProductImage').alt=p.name; $('#modalTitle').textContent=p.name.split(' — ')[0];
  $('#modalPrice').textContent=money(p.price);
  const eyebrow=$('#modalEyebrow');
  if(p.sale_mode==='preorder') eyebrow.textContent='';
  else if(p.sale_mode==='soldout') eyebrow.textContent='AGOTADO';
  else eyebrow.textContent='MERCH OFICIAL';
  eyebrow.classList.toggle('hidden',!eyebrow.textContent);
  modal.classList.toggle('white-product',p.name.includes('blanca'));
  const sizePicker=$('.modal-sizes');
  sizePicker.querySelectorAll('button').forEach((b,i)=>b.classList.toggle('selected',i===0));
  sizePicker.style.setProperty('--size-index',0);
  updateSizeMeasures('S');
  const buyBtn=$('#modalBuy'), addBtn=$('#modalAdd');
  if(!canBuy(p)){
    buyBtn.textContent='AGOTADO'; buyBtn.disabled=true;
    addBtn.textContent='AGOTADO'; addBtn.disabled=true;
  } else {
    buyBtn.textContent=p.sale_mode==='preorder'?'COMPRAR EN PREVENTA':'COMPRAR'; buyBtn.disabled=false;
    addBtn.textContent='AGREGAR AL CARRITO'; addBtn.disabled=false;
  }
  hideZoom();
  $('#inlineSizeGuide').classList.remove('open');$('#inlineSizeGuide').setAttribute('aria-hidden','true');$('#modalPreview').classList.remove('showing-size-guide');$('#openSizeGuide').textContent='¿CÓMO MEDIR?';
  modal.classList.add('open'); overlay.classList.add('open'); document.body.style.overflow='hidden';
}

function activateCard(e){
  const card=e.target.closest('.card');
  if(!card)return;
  const id=Number(card.dataset.id);
  const p=products.find(x=>x.id===id);
  if(e.target.closest('[data-action="buy"]')){
    e.preventDefault();e.stopPropagation();
    const b=e.target.closest('[data-action="buy"]');
    if(!p||!canBuy(p))return;
    buttonConfirm(b);add(id);setTimeout(openCart,320);return;
  }
  openProduct(id);
}
grid.addEventListener('click',activateCard);
grid.addEventListener('keydown',e=>{
  if((e.key==='Enter'||e.key===' ')&&e.target.closest('.card')){e.preventDefault();activateCard(e);}
});
$('#cartBtn').addEventListener('click',openCart); $('#cartReminderOpen').addEventListener('click',openCart); $('#cartReminderImageButton').addEventListener('click',openCart); $('#cartReminderClose').addEventListener('click',e=>{e.stopPropagation();cartReminderDismissed=true;hideCartReminder(true);}); $('#closeCart').addEventListener('click',requestCartClose); $('#modalClose').addEventListener('click',closeLayers); overlay.addEventListener('click',closeLayers);
$('#modalAdd').addEventListener('click',e=>{
  if(!selectedProduct)return;
  add(selectedProduct.id,$('.modal-sizes .selected')?.textContent||'S');
  buttonConfirm(e.currentTarget);
  setTimeout(()=>{modal.classList.remove('open');openCart();},280);
});
$('#modalBuy').addEventListener('click',e=>{
  if(!selectedProduct)return;
  const directCheckout=selectedProduct.sale_mode==='preorder';
  buttonConfirm(e.currentTarget,'LISTO ✓');
  add(selectedProduct.id,$('.modal-sizes .selected')?.textContent||'S');
  setTimeout(()=>{
    modal.classList.remove('open');
    if(directCheckout) openCheckout();
    else openCart();
  },280);
});
$('#cartItems').addEventListener('click',e=>{const b=e.target.closest('[data-cart]');if(!b)return;const id=b.dataset.id,act=b.dataset.cart,row=b.closest('.cart-row');const toggle=picker=>{document.querySelectorAll('.cart-size-picker.open').forEach(x=>{if(x!==picker)x.classList.remove('open')});picker.classList.toggle('open');};const refresh=()=>{persist();const next=document.querySelector(`.cart-row [data-id="${id}"]`)?.closest('.cart-row');if(next){next.classList.add('item-updated');setTimeout(()=>next.classList.remove('item-updated'),380);}};if(act==='plus'){toggle(row.querySelector('.add-picker'));return;}if(act==='size-add'){const size=b.dataset.size;const p=products.find(x=>x.id==id);if(p&&p.sale_mode==='stock'){const next=(cart[id]||0)+1;if(next>availableFor(p,size)){const toast=$('#toast');toast.textContent='Sin stock en talle '+size;toast.classList.add('show');setTimeout(()=>toast.classList.remove('show'),1800);return;}}cartSizes[id]=size;cart[id]=(cart[id]||0)+1;(cartVariants[id]||(cartVariants[id]=[])).push(size);setLastCartProduct(id);refresh();return;}if(act==='minus'){if((cart[id]||0)>1){toggle(row.querySelector('.remove-picker'));return;}row.classList.add('item-removing');setTimeout(()=>{delete cart[id];delete cartSizes[id];delete cartVariants[id];persist();},280);return;}if(act==='size-remove'){row.classList.add('item-removing');setTimeout(()=>{const list=cartVariants[id]||[],index=list.indexOf(b.dataset.size);if(index>=0)list.splice(index,1);cart[id]=Math.max(0,(cart[id]||0)-1);if(!cart[id]){delete cart[id];delete cartSizes[id];delete cartVariants[id];}else{cartSizes[id]=list[list.length-1]||'S';}refresh();},250);return;}if(act==='remove'){row.classList.add('item-removing');setTimeout(()=>{delete cart[id];delete cartSizes[id];delete cartVariants[id];persist();},280);}});
$('.modal-sizes').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const buttons=[...e.currentTarget.querySelectorAll('button')];buttons.forEach(x=>x.classList.remove('selected'));b.classList.add('selected');e.currentTarget.style.setProperty('--size-index',buttons.indexOf(b));updateSizeMeasures(b.textContent.trim());const guideButton=$('#openSizeGuide');guideButton.classList.remove('size-hint-pulse');void guideButton.offsetWidth;guideButton.classList.add('size-hint-pulse');setTimeout(()=>guideButton.classList.remove('size-hint-pulse'),900);});
$('#openSizeGuide').addEventListener('click',e=>{const guide=$('#inlineSizeGuide'),button=e.currentTarget,show=!guide.classList.contains('open');button.classList.add('label-changing');setTimeout(()=>{button.textContent=show?'VOLVER A LA REMERA':'¿CÓMO MEDIR?';button.classList.remove('label-changing');},140);guide.classList.toggle('open',show);guide.setAttribute('aria-hidden',String(!show));$('#modalPreview').classList.toggle('showing-size-guide',show);});
$('#menuBtn').addEventListener('click',()=>{const nav=$('#nav'),willOpen=!nav.classList.contains('open');drawer.classList.remove('open');nav.classList.toggle('open',willOpen);overlay.classList.toggle('open',willOpen);document.body.style.overflow=willOpen?'hidden':'';});

// ---------- PREVENTA FINALIZADA ----------
function applySaleCycle(){
  const banner=$('#saleClosedBanner');if(!banner)return;
  banner.classList.toggle('hidden',!saleCycle.closed);$('#saleClosedMessage').textContent=saleCycle.message;
  const checkout=$('#checkout');if(checkout)checkout.textContent=saleCycle.closed?'CONSULTAR PRÓXIMA TANDA':'INICIAR COMPRA';
  document.body.classList.toggle('sale-cycle-closed',!!saleCycle.closed);renderCart();
}
function openClosedContact(){const box=$('#closedContactPopup');box.classList.add('open');box.setAttribute('aria-hidden','false');document.body.style.overflow='hidden';}
function closeClosedContact(){const box=$('#closedContactPopup');box.classList.remove('open');box.setAttribute('aria-hidden','true');if(!drawer.classList.contains('open')&&!modal.classList.contains('open'))document.body.style.overflow='';}
function interestItems(){const out=[];cartEntries().forEach(([id,q])=>{const p=products.find(x=>x.id==id),variants=cartVariants[id]||Array.from({length:q},()=>cartSizes[id]||'S'),counts={};variants.slice(0,q).forEach(size=>counts[size]=(counts[size]||0)+1);Object.entries(counts).forEach(([size,quantity])=>out.push({product_id:Number(id),name:p?.name||'Remera Doblevida',size,quantity}));});return out;}
async function chooseClosedCoordinator(name){
  const buttons=[...document.querySelectorAll('[data-closed-contact]')];buttons.forEach(b=>b.disabled=true);
  const items=interestItems(),client=supabaseClient();
  try{if(client){const {error}=await client.functions.invoke('register-preorder-interest',{body:{coordinator:name,items,visitor_id:analyticsVisitor}});if(error)throw error;}}
  catch(_){buttons.forEach(b=>b.disabled=false);const toast=$('#toast');toast.textContent='No pudimos registrar la consulta. Intentá nuevamente.';toast.classList.add('show');setTimeout(()=>toast.classList.remove('show'),2200);return;}
  const detail=items.length?' Me interesa: '+items.map(x=>`${x.name.split(' — ')[0]}, talle ${x.size} × ${x.quantity}`).join('; ')+'.':'';
  const text=encodeURIComponent(`Hola ${name}, quiero comprar merchandising de Doblevida. Vi que la preventa anterior ya finalizó y quería consultar por la próxima tanda.${detail}`);
  closeClosedContact();buttons.forEach(b=>b.disabled=false);location.href=`https://wa.me/${transferPhones[name]}?text=${text}`;
}
$('#saleClosedContact').addEventListener('click',openClosedContact);$('#closedContactClose').addEventListener('click',closeClosedContact);$('#closedContactPopup').addEventListener('click',e=>{if(e.target===e.currentTarget)closeClosedContact();});document.querySelectorAll('[data-closed-contact]').forEach(b=>b.addEventListener('click',()=>chooseClosedCoordinator(b.dataset.closedContact)));

// ---------- CHECKOUT ----------
let checkoutShippingMethod='pickup';
let checkoutPaymentMethod='';
let pendingTransfer=null;
const MP_FEE_RATE=0.0629*1.21;

function cartEntries(){
  return Object.entries(cart).filter(([id,q])=>validIds().has(id)&&q>0);
}
function cartSubtotal(){
  return cartEntries().reduce((n,[id,q])=>{const p=products.find(x=>x.id==id);return n+(p?p.price*q:0);},0);
}
function shippingCostFor(method){
  if(method==='pickup') return 0;
  const sub=promoCalculation().total;
  const freeFrom=Number(storeShipping.freeFrom)||0;
  if(freeFrom>0 && sub>=freeFrom) return 0;
  if(method==='local') return Number(storeShipping.localPrice)||0;
  if(method==='national') return Number(storeShipping.nationalPrice)||0;
  return 0;
}
function renderShippingOptions(){
  const wrap=$('#shippingOptions');
  const opts=[];
  if(storeShipping.pickup!==false) opts.push({v:'pickup',l:'Retiro coordinado',p:0});
  if(storeShipping.local) opts.push({v:'local',l:'Envío local',p:shippingCostFor('local')});
  if(storeShipping.national) opts.push({v:'national',l:'Envío nacional',p:shippingCostFor('national')});
  if(!opts.length) opts.push({v:'pickup',l:'Retiro coordinado',p:0});
  if(!opts.find(o=>o.v===checkoutShippingMethod)) checkoutShippingMethod=opts[0].v;
  wrap.innerHTML=opts.map(o=>`<label class="shipping-option"><input type="radio" name="shipping" value="${o.v}" ${o.v===checkoutShippingMethod?'checked':''}><span class="ship-radio" aria-hidden="true"></span><span class="ship-label">${o.l}<small>${o.v==='pickup'?'Coordinamos día y lugar por WhatsApp':o.v==='local'?'Córdoba ciudad':'A todo el país'}</small></span><span class="ship-price${o.p>0?'':' free'}">${o.p>0?money(o.p):'GRATIS'}</span></label>`).join('');
  wrap.querySelectorAll('input[name=shipping]').forEach(r=>r.onchange=()=>{checkoutShippingMethod=r.value;updateCheckoutTotals();$('#addressWrap').classList.toggle('hidden',checkoutShippingMethod==='pickup');});
}
function updateCheckoutTotals(){
  const promo=promoCalculation(),sub=promo.subtotal;
  const ship=shippingCostFor(checkoutShippingMethod);
  const base=promo.total+ship;
  const mpFee=checkoutPaymentMethod==='mp'?Math.round(base*MP_FEE_RATE):0;
  $('#checkoutSubtotal').textContent=money(sub);
  $('#checkoutPromo').classList.toggle('hidden',!promo.discount);
  $('#checkoutPromoDiscount').textContent='−'+money(promo.discount);
  $('#checkoutShipping').textContent=ship>0?money(ship):'GRATIS';
  $('#checkoutMpFee').classList.toggle('hidden',checkoutPaymentMethod!=='mp');
  $('#checkoutMpFeeAmount').textContent=money(mpFee);
  $('#checkoutTotal').textContent=money(base+mpFee);
}
function openCheckout(){
  if(saleCycle.closed){closeLayers();openClosedContact();return;}
  const entries=cartEntries();
  if(!entries.length) return;
  for(const [id] of entries){
    const p=products.find(x=>x.id==id);
    if(!p||!canBuy(p)){
      const toast=$('#toast'); toast.textContent='Hay un producto agotado en tu carrito';
      toast.classList.add('show'); setTimeout(()=>toast.classList.remove('show'),2200);
      return;
    }
  }
  drawer.classList.remove('open');
  checkoutPaymentMethod=''; pendingTransfer=null;
  $('#transferDetails').classList.add('hidden');$('#transferSeller').classList.add('hidden');$('#transferReceipt').value='';$('#transferUploadStatus').textContent='';$('#submitTransferReceipt').disabled=false;document.querySelector('.transfer-upload').classList.remove('completed');
  renderShippingOptions();
  document.querySelectorAll('.payment-method-card').forEach(b=>{b.classList.remove('selected');b.setAttribute('aria-pressed','false');});
  $('#checkoutPay').querySelector('strong').innerHTML='PAGAR CON<br>MERCADO PAGO';
  updateCheckoutTotals();
  $('#checkoutError').classList.add('hidden');
  $('#addressWrap').classList.toggle('hidden',checkoutShippingMethod==='pickup');
  $('#checkoutModal').classList.add('open');
  overlay.classList.add('open');
  document.body.style.overflow='hidden';
}
$('#checkout').addEventListener('click',openCheckout);
let cancelPopupContext='checkout';
function openCheckoutCancelConfirm(context='checkout'){
  const confirm=$('#cancelCheckoutConfirm');
  if(!confirm||confirm.classList.contains('open'))return;
  cancelPopupContext=context;
  $('#cancelCheckoutTitle').textContent=context==='cart'?'¿VACIAR EL CARRITO?':'¿CANCELAR ESTA COMPRA?';
  $('#cancelCheckoutMessage').textContent=context==='cart'?'Si lo cerrás, podés vaciar los productos y talles guardados para comenzar nuevamente.':'Si salís ahora, podés vaciar el carrito para empezar nuevamente sin productos anteriores.';
  $('#confirmClearCart').textContent=context==='cart'?'VACIAR CARRITO Y CERRAR':'CANCELAR Y VACIAR CARRITO';
  $('#continueCheckout').textContent=context==='cart'?'SEGUIR VIENDO PRODUCTOS':'SEGUIR CON LA COMPRA';
  confirm.classList.add('open');confirm.setAttribute('aria-hidden','false');
  setTimeout(()=>$('#continueCheckout')?.focus(),60);
}
function closeCheckoutCancelConfirm(){const confirm=$('#cancelCheckoutConfirm');confirm.classList.remove('open');confirm.setAttribute('aria-hidden','true');}
function clearCheckoutAndClose(){
  const wasCart=cancelPopupContext==='cart';
  cart={};cartSizes={};cartVariants={};persist();
  const form=$('#checkoutForm');if(form)form.reset();
  checkoutShippingMethod='pickup';checkoutPaymentMethod='';pendingTransfer=null;
  $('#checkoutError')?.classList.add('hidden');
  closeCheckoutCancelConfirm();closeLayers();
  const toast=$('#toast');toast.textContent=wasCart?'El carrito quedó vacío.':'Compra cancelada. El carrito quedó vacío.';toast.classList.add('show');setTimeout(()=>toast.classList.remove('show'),2200);
}
function requestCheckoutClose(){if($('#checkoutModal').classList.contains('open'))openCheckoutCancelConfirm('checkout');}
function requestCartClose(){if(!drawer.classList.contains('open'))return;if(cartEntries().length)openCheckoutCancelConfirm('cart');else closeLayers();}
$('#checkoutClose').addEventListener('click',requestCheckoutClose);
$('#checkoutModal').addEventListener('click',e=>{if(e.target===e.currentTarget)requestCheckoutClose();});
$('#continueCheckout').addEventListener('click',()=>{const fromCart=cancelPopupContext==='cart';closeCheckoutCancelConfirm();if(fromCart){closeLayers();document.querySelector('#productos')?.scrollIntoView({behavior:'smooth',block:'start'});}});
$('#confirmClearCart').addEventListener('click',clearCheckoutAndClose);
$('#cancelCheckoutConfirm').addEventListener('click',e=>{if(e.target===e.currentTarget)closeCheckoutCancelConfirm();});
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;if($('#cancelCheckoutConfirm').classList.contains('open'))closeCheckoutCancelConfirm();else if($('#checkoutModal').classList.contains('open'))requestCheckoutClose();else if(drawer.classList.contains('open'))closeLayers();});

function validateCheckoutCustomer(){
  const form=$('#checkoutForm'),err=$('#checkoutError');
  err.classList.add('hidden');
  const name=(form.name.value||'').trim(),email=(form.email.value||'').trim(),phone=(form.phone.value||'').trim();
  if(!name||!email||!phone){err.textContent='Completá nombre, correo y teléfono.';err.classList.remove('hidden');return false;}
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){err.textContent='Ingresá un correo válido.';err.classList.remove('hidden');return false;}
  return true;
}
function selectPaymentMethod(method){
  checkoutPaymentMethod=method;
  document.querySelectorAll('.payment-method-card').forEach(button=>{
    const selected=(method==='transfer'&&button.id==='checkoutTransfer')||(method==='mp'&&button.id==='checkoutPay');
    button.classList.toggle('selected',selected);button.setAttribute('aria-pressed',String(selected));
  });
  if(method!=='transfer')$('#transferDetails').classList.add('hidden');
  updateCheckoutTotals();
}
$('#checkoutTransfer').addEventListener('click',()=>{
  if(!validateCheckoutCustomer())return;
  selectPaymentMethod('transfer');
  const box=$('#transferDetails');
  const values={transferAlias:storeData.transferAlias||'doblevida.merch',transferHolder:storeData.transferHolder||'Juan Manuel Córdoba',transferVerifyHolder:storeData.transferHolder||'Juan Manuel Córdoba',transferBank:storeData.transferBank||'Banco Macro',transferAccountType:storeData.transferAccountType||'Caja de ahorro',transferCbu:storeData.transferCbu||'2850320040095531034408'};
  Object.entries(values).forEach(([id,value])=>{$('#'+id).textContent=value});
  box.classList.remove('hidden');
  box.scrollIntoView({behavior:'smooth',block:'nearest'});
});
async function copyBankValue(value){
  try{
    if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(value);return true;}
  }catch(_){}
  const area=document.createElement('textarea');
  area.value=value;area.setAttribute('readonly','');area.style.position='fixed';area.style.opacity='0';area.style.pointerEvents='none';
  document.body.appendChild(area);area.select();area.setSelectionRange(0,value.length);
  let copied=false;try{copied=document.execCommand('copy');}catch(_){}area.remove();return copied;
}
document.querySelectorAll('.copy-bank-data').forEach(button=>button.addEventListener('click',async e=>{
  const btn=e.currentTarget,target=$('#'+btn.dataset.copyTarget),row=btn.closest('.transfer-copy-row');
  const copied=await copyBankValue(target.textContent.trim());
  btn.textContent=copied?'COPIADO ✓':'SELECCIONADO';
  btn.classList.remove('copied');row.classList.remove('copy-success');void btn.offsetWidth;
  btn.classList.add('copied');row.classList.add('copy-success');
  if(copied&&navigator.vibrate)navigator.vibrate(35);
  if(!copied){const range=document.createRange();range.selectNodeContents(target);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);}
  clearTimeout(btn._copyTimer);btn._copyTimer=setTimeout(()=>{btn.textContent='COPIAR';btn.classList.remove('copied');row.classList.remove('copy-success');},1700);
}));

$('#submitTransferReceipt').addEventListener('click',async()=>{
  if(!validateCheckoutCustomer())return;
  const file=$('#transferReceipt').files[0],status=$('#transferUploadStatus'),button=$('#submitTransferReceipt');
  if(!file){status.textContent='Seleccioná el comprobante.';return;}
  if(file.size>5*1024*1024){status.textContent='El archivo supera los 5 MB.';return;}
  if(!['image/jpeg','image/png','image/webp','application/pdf'].includes(file.type)){status.textContent='Usá JPG, PNG, WEBP o PDF.';return;}
  button.disabled=true;button.textContent='REGISTRANDO…';status.textContent='Creando el pedido de forma segura…';
  try{
    const form=$('#checkoutForm'),byKey={};
    cartEntries().forEach(([id,q])=>{const variants=cartVariants[id]||Array.from({length:q},()=>cartSizes[id]||'S');variants.slice(0,q).forEach(size=>{const key=id+'-'+size;if(!byKey[key])byKey[key]={product_id:Number(id),size,quantity:0};byKey[key].quantity++;});});
    const client=supabaseClient();if(!client)throw new Error('SIN_SUPABASE');
    if(!pendingTransfer){
      const {data,error}=await client.functions.invoke('create-transfer-order',{body:{items:Object.values(byKey),shipping_method:checkoutShippingMethod,customer:{name:form.name.value.trim(),email:form.email.value.trim(),phone:form.phone.value.trim(),document:form.document.value.trim()},shipping_address:form.address.value.trim()?{line1:form.address.value.trim()}:{},receipt_type:file.type}});
      if(error||!data?.order_id){let detail=data?.error||error?.message||'ERROR_PEDIDO';try{if(error?.context){const response=error.context.clone?error.context.clone():error.context;const errorBody=await response.json();detail=[errorBody?.error,errorBody?.stage,errorBody?.detail].filter(Boolean).join(' · ')||detail;}}catch(_){}throw new Error(detail);}
      pendingTransfer=data;
    }
    $('#transferOrderNumber').textContent=`PEDIDO ${pendingTransfer.public_order_number} · TOTAL ${money(pendingTransfer.total)}`;status.textContent='Subiendo comprobante…';
    const buffer=new Uint8Array(await file.arrayBuffer());let binary='';const chunk=32768;for(let i=0;i<buffer.length;i+=chunk)binary+=String.fromCharCode(...buffer.subarray(i,i+chunk));const encoded=btoa(binary);
    const {data:uploadData,error:uploadError}=await client.functions.invoke('upload-transfer-receipt',{body:{ref:pendingTransfer.order_id,path:pendingTransfer.path,type:file.type,data:encoded}});if(uploadError||!uploadData?.ok){let detail=uploadData?.error||uploadError?.message||'UPLOAD_FAILED';try{if(uploadError?.context){const response=uploadError.context.clone?uploadError.context.clone():uploadError.context;const errorBody=await response.json();detail=errorBody?.error||detail;}}catch(_){}throw new Error(detail);}
    status.textContent='COMPROBANTE REGISTRADO ✓';button.textContent='COMPROBANTE ENVIADO ✓';document.querySelector('.transfer-upload').classList.add('completed');$('#transferSeller').classList.remove('hidden');
    cart={};cartSizes={};cartVariants={};persist();
  }catch(ex){console.error(ex);const detail=String(ex?.message||'');status.textContent=detail.includes('STOCK')?'No hay disponibilidad para uno de los productos.':(detail.includes('ARCHIVO')||detail.includes('FILE_'))?'No pudimos validar el archivo seleccionado.':detail.includes('UPLOAD')?'El pedido fue creado, pero no pudimos subir el archivo. Tocá nuevamente para reintentar.':detail.includes('TRANSFER_')||detail.includes('CREATE_ORDER')||detail.includes('MARK_TRANSFER')?'No pudimos completar el registro ('+detail+').':'No pudimos registrar el comprobante. Intentá nuevamente.';button.disabled=false;button.textContent='REGISTRAR PEDIDO Y COMPROBANTE';}
});
const transferPhones={Juanma:'5493517714662',Javi:'5493518095748',Colo:'5493513289924',Seba:'5493516520788'};
document.querySelectorAll('[data-transfer-seller]').forEach(button=>button.addEventListener('click',async()=>{
  if(!pendingTransfer)return;const salesperson=button.dataset.transferSeller;document.querySelectorAll('[data-transfer-seller]').forEach(b=>b.disabled=true);button.classList.add('chosen');
  try{const client=supabaseClient();let result=await client.functions.invoke('assign-salesperson',{body:{ref:pendingTransfer.order_id,salesperson}});if(result.error){await new Promise(resolve=>setTimeout(resolve,350));result=await client.functions.invoke('assign-salesperson',{body:{ref:pendingTransfer.order_id,salesperson}});}if(result.error)throw result.error;$('#transferUploadStatus').textContent=`¡MUCHAS GRACIAS! ${salesperson} quedó registrado. Te llevamos a la conversación…`;const text=encodeURIComponent(`Hola ${salesperson}, quiero coordinar la entrega del pedido ${pendingTransfer.public_order_number}. El comprobante quedó enviado para revisión.`);setTimeout(()=>{location.href=`https://wa.me/${transferPhones[salesperson]}?text=${text}`;},850);}catch(_){document.querySelectorAll('[data-transfer-seller]').forEach(b=>b.disabled=false);button.classList.remove('chosen');$('#transferUploadStatus').textContent='No pudimos confirmar la elección. Tocá nuevamente.';}
}));

$('#checkoutPay').addEventListener('click',()=>{
  if(!validateCheckoutCustomer())return;
  // Un solo toque: selecciona Mercado Pago, actualiza el total e inicia el pago.
  selectPaymentMethod('mp');
  $('#checkoutForm').requestSubmit();
});

$('#checkoutForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const form=e.target;
  const err=$('#checkoutError');
  const payBtn=$('#checkoutPay');
  err.classList.add('hidden');

  const name=(form.name.value||'').trim();
  const email=(form.email.value||'').trim();
  const phone=(form.phone.value||'').trim();
  const document=(form.document.value||'').trim();
  const address=(form.address.value||'').trim();

  if(!validateCheckoutCustomer()) return;
  if(checkoutPaymentMethod!=='mp') return;

  const items=cartEntries().map(([id,q])=>{
    const variants=cartVariants[id]||Array.from({length:q},()=>cartSizes[id]||'S');
    return null; // se arma abajo por variante
  });

  // arma un item por variante de talle (cada unidad con su talle)
  const byKey={};
  cartEntries().forEach(([id,q])=>{
    const p=products.find(x=>x.id==id);
    const variants=cartVariants[id]||Array.from({length:q},()=>cartSizes[id]||'S');
    variants.slice(0,q).forEach(size=>{
      const key=id+'-'+size;
      if(!byKey[key]) byKey[key]={product_id:Number(id),size,quantity:0,sale_mode:p?p.sale_mode:'stock'};
      byKey[key].quantity++;
    });
  });
  const payloadItems=Object.values(byKey).map(x=>({product_id:x.product_id,size:x.size,quantity:x.quantity}));

  trackEvent('checkout_start',null,{payment:'mercado_pago'});
  payBtn.disabled=true;
  payBtn.querySelector('strong').innerHTML='PROCESANDO…';

  try {
    const client=supabaseClient();
    if(!client) throw new Error('SIN_SUPABASE');
    const {data, error}=await client.functions.invoke('create-preference',{
      body:{
        items:payloadItems,
        shipping_method:checkoutShippingMethod,
        customer:{name,email,phone,document},
        shipping_address: address?{line1:address}: {}
      }
    });
    if(error){
      const msg=(error.message||'')+(data&&data.error?':'+data.error:'');
      throw new Error(msg);
    }
    if(!data||!data.init_point) throw new Error('SIN_INIT_POINT');
    trackEvent('mp_redirect',null,{payment:'mercado_pago'});
    window.location.href=data.init_point;
  } catch(ex){
    console.error('checkout:',ex);trackEvent('checkout_error',null,{payment:'mercado_pago',code:String(ex.message||'error').slice(0,80)});
    let msg='Mercado Pago no pudo iniciar el cobro. No se realizó ningún cargo. Intentá nuevamente.';
    const s=String(ex.message||'');
    if(s.includes('STOCK_INSUFICIENTE')) msg='No hay stock suficiente para uno de los productos.';
    else if(s.includes('PRODUCTO_AGOTADO')) msg='Hay un producto agotado en tu carrito.';
    else if(s.includes('FALTAN_DATOS')) msg='Completá todos los datos obligatorios.';
    else if(s.includes('PRECIO_INVALIDO')) msg='Hay un producto sin precio válido en tu carrito. Avisá a la tienda.';
    else if(s.includes('MP_NOT_CONFIGURED')) msg='El pago está siendo configurado. Probá más tarde.';
    err.textContent=msg; err.classList.remove('hidden');
    payBtn.disabled=false;
    payBtn.querySelector('strong').innerHTML='PAGAR CON<br>MERCADO PAGO';
  }
});

renderProducts();
renderCart();
setTimeout(updateCartReminder,500);
loadCatalog().then(()=>{
  // revalida ids del carrito contra el catálogo vivo
  const live=new Set(products.map(p=>String(p.id)));
  Object.keys(cart).forEach(id=>{ if(!live.has(id)){delete cart[id];delete cartSizes[id];delete cartVariants[id];} });
  persist();
});

// Aparición progresiva al hacer scroll, con fallback visible si no hay soporte.
function initScrollReveal(){
  const items=[...document.querySelectorAll('.section-head,.card,.music-footer')];
  if(!('IntersectionObserver' in window)||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  document.documentElement.classList.add('reveal-ready');
  items.forEach((el,i)=>el.style.setProperty('--reveal-delay',`${Math.min(i%4,3)*70}ms`));
  const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{
    if(entry.isIntersecting){entry.target.classList.add('is-visible');observer.unobserve(entry.target);}
  }),{threshold:.12,rootMargin:'0px 0px -5% 0px'});
  items.forEach(el=>observer.observe(el));
}
initScrollReveal();
function playIntro(){
  const loader=$('#introLoader');
  if(!loader)return;
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){loader.remove();return;}
  setTimeout(()=>loader.classList.add('intro-fade'),2050);
  setTimeout(()=>loader.remove(),2700);
}
if(document.readyState==='complete')playIntro();else window.addEventListener('load',playIntro,{once:true});

// Lupa de la ficha: amplía el estampado siguiendo el cursor o el dedo.
const zoomPreview=$('#modalPreview'), zoomImg=$('#modalProductImage'), zoomLens=$('#zoomLens');
const ZOOM=2.4;
const touchDevice=window.matchMedia('(hover: none)').matches;
$('#zoomHint').textContent=touchDevice?'Mantené presionado: la lupa queda fija a la derecha':'Pasá el cursor para ver el estampado';
function imageBox(){
  const r=zoomImg.getBoundingClientRect(), nw=zoomImg.naturalWidth||1, nh=zoomImg.naturalHeight||1;
  const s=Math.min(r.width/nw,r.height/nh), w=nw*s, h=nh*s;
  return {left:r.left+(r.width-w)/2, top:r.top+(r.height-h)/2, width:w, height:h};
}
function hideZoom(){zoomPreview.classList.remove('zooming');}
function moveZoom(e){
  if(!zoomImg.complete||!zoomImg.naturalWidth)return;
  const b=imageBox(), x=e.clientX-b.left, y=e.clientY-b.top;
  if(x<0||y<0||x>b.width||y>b.height){hideZoom();return;}
  const pr=zoomPreview.getBoundingClientRect(), lensW=zoomLens.offsetWidth, lensH=zoomLens.offsetHeight, half=lensW/2;
  const isTouch=e.pointerType!=='mouse';
  zoomLens.classList.toggle('touch-lens',isTouch);
  if(isTouch){
    // En celular la lupa queda anclada al borde izquierdo, sin depender del dedo.
    zoomLens.style.transform='none';
  }else{
    const lensLeft=e.clientX-pr.left-half, lensTop=e.clientY-pr.top-lensH/2;
    zoomLens.style.transform=`translate(${lensLeft}px,${lensTop}px)`;
  }
  zoomLens.style.backgroundImage=`url("${zoomImg.currentSrc||zoomImg.src}")`;
  zoomLens.style.backgroundSize=`${b.width*ZOOM}px ${b.height*ZOOM}px`;
  zoomLens.style.backgroundPosition=`${half-x*ZOOM}px ${lensH/2-y*ZOOM}px`;
  zoomPreview.classList.add('zooming');
}
zoomPreview.addEventListener('pointermove',e=>{if(e.pointerType==='mouse'||zoomPreview.dataset.touching)moveZoom(e);});
zoomPreview.addEventListener('pointerdown',e=>{if(e.pointerType!=='mouse'){zoomPreview.dataset.touching='1';zoomPreview.setPointerCapture(e.pointerId);moveZoom(e);}});
['pointerup','pointercancel'].forEach(t=>zoomPreview.addEventListener(t,e=>{if(e.pointerType!=='mouse'){delete zoomPreview.dataset.touching;hideZoom();}}));
zoomPreview.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')hideZoom();});
window.addEventListener('resize',hideZoom);

// Acceso administrativo oculto: en celular se abre manteniendo presionado
// el sello POPUPS. Un toque normal conserva el enlace al portfolio.
const mobilePopupsTrigger=document.querySelector('.mobile-menu-popups .popups-seal');
if(mobilePopupsTrigger){
  let adminHoldTimer=null;
  let adminHoldActivated=false;
  const cancelAdminHold=()=>{
    clearTimeout(adminHoldTimer);
    adminHoldTimer=null;
    mobilePopupsTrigger.classList.remove('is-holding');
  };
  mobilePopupsTrigger.addEventListener('pointerdown',e=>{
    if(e.pointerType==='mouse'||!window.matchMedia('(max-width:850px)').matches)return;
    adminHoldActivated=false;
    mobilePopupsTrigger.classList.add('is-holding');
    adminHoldTimer=setTimeout(()=>{
      adminHoldActivated=true;
      window.location.href='admin.html';
    },750);
  });
  ['pointerup','pointercancel','pointerleave'].forEach(type=>mobilePopupsTrigger.addEventListener(type,cancelAdminHold));
  mobilePopupsTrigger.addEventListener('click',e=>{
    if(adminHoldActivated){e.preventDefault();e.stopPropagation();adminHoldActivated=false;}
  },true);
  mobilePopupsTrigger.addEventListener('contextmenu',e=>{
    if(window.matchMedia('(max-width:850px)').matches)e.preventDefault();
  });
}

window.addEventListener('load',()=>trackEvent('page_view'),{once:true});
