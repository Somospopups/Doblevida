const products = [
  {id:1,name:'A LA MIERDA EL RESTO — Remera blanca',price:26000,img:'assets/oficial-a-la-mierda-el-resto.webp',tag:'OFICIAL'},
  {id:4,name:'MINIVAN — Remera negra',price:26000,img:'assets/oficial-minivan.webp',tag:'OFICIAL'},
  {id:5,name:'PESADILLAS — Remera negra',price:26000,img:'assets/oficial-pesadillas.webp',tag:'OFICIAL'},
  {id:7,name:'RESPIRAR — Remera negra',price:26000,img:'assets/oficial-respirar.webp',tag:'OFICIAL'},
  {id:8,name:'DONDE TODO — Remera blanca',price:26000,img:'assets/oficial-donde-todo.webp',tag:'OFICIAL'},
  {id:6,name:'REFLEJO — Remera negra',price:26000,img:'assets/oficial-reflejo.webp',tag:'OFICIAL'},
  {id:2,name:'ICON DARK — Remera negra',price:26000,img:'assets/oficial-icon-dark.webp',tag:'OFICIAL'},
  {id:3,name:'ICON WHITE — Remera blanca',price:26000,img:'assets/oficial-icon-white.webp',tag:'OFICIAL'}
];

const $ = s => document.querySelector(s);
const money = n => '$' + n.toLocaleString('es-AR');
const validIds = new Set(products.map(p => String(p.id)));
let cart = {};
try {
  const saved = JSON.parse(localStorage.getItem('doblevida-cart-v3') || '{}');
  Object.entries(saved).forEach(([id,q]) => { if(validIds.has(id) && Number(q)>0) cart[id]=Number(q); });
} catch (_) {}
let cartSizes = {}, cartVariants = {};
try { cartSizes=JSON.parse(localStorage.getItem('doblevida-cart-sizes-v1')||'{}'); } catch (_) {}
try { cartVariants=JSON.parse(localStorage.getItem('doblevida-cart-variants-v1')||'{}'); } catch (_) {}
Object.entries(cart).forEach(([id,q])=>{if(!Array.isArray(cartVariants[id]))cartVariants[id]=Array.from({length:q},()=>cartSizes[id]||'S');while(cartVariants[id].length<q)cartVariants[id].push(cartSizes[id]||'S');cartVariants[id]=cartVariants[id].slice(0,q);});
let selectedProduct = null;

const grid=$('#productGrid'), drawer=$('#drawer'), overlay=$('#overlay'), modal=$('#productModal');

function renderProducts(list=products){
  grid.innerHTML=list.map(p=>`<article class="card ${p.name.includes('blanca') ? 'white-shirt' : ''}" data-id="${p.id}" role="button" tabindex="0" aria-label="Ver ${p.name}">
    <button class="product-image" type="button" data-action="details" aria-label="Ver ${p.name}"><img src="${p.img}" alt="${p.name}"></button>
    <div class="card-info"><div class="card-title">${p.name}</div><div class="price"><b>${money(p.price)}</b></div><button class="buy-button" type="button" data-action="buy">COMPRAR</button></div>
  </article>`).join('');
}
function persist(){localStorage.setItem('doblevida-cart-v3',JSON.stringify(cart));localStorage.setItem('doblevida-cart-sizes-v1',JSON.stringify(cartSizes));localStorage.setItem('doblevida-cart-variants-v1',JSON.stringify(cartVariants));renderCart();animateCartState();}
function renderCart(){
  const entries=Object.entries(cart).filter(([id,q])=>validIds.has(id)&&q>0);
  drawer.classList.toggle('cart-many',entries.length>3);
  $('#cartCount').textContent=entries.reduce((n,[,q])=>n+q,0);
  $('#cartItems').innerHTML=entries.map(([id,q])=>{
    const p=products.find(x=>x.id==id), variants=cartVariants[id]||Array.from({length:q},()=>cartSizes[id]||'S');
    const summary=[...new Set(variants)].map(size=>`${size}${variants.filter(x=>x===size).length>1?' ×'+variants.filter(x=>x===size).length:''}`).join(' · ');
    const addSizes=['S','M','L','XL','2XL','3XL'].map(size=>`<button class="${size===(cartSizes[id]||'S')?'selected':''}" type="button" data-cart="size-add" data-id="${id}" data-size="${size}">${size}</button>`).join('');
    const removeSizes=[...new Set(variants)].map(size=>`<button type="button" data-cart="size-remove" data-id="${id}" data-size="${size}">${size}${variants.filter(x=>x===size).length>1?' ×'+variants.filter(x=>x===size).length:''}</button>`).join('');
    return `<div class="cart-row"><img src="${p.img}" alt=""><div class="cart-product-data"><h4>${p.name}</h4><span>${money(p.price)}</span><small>Talles: ${summary}</small><div class="qty"><button type="button" data-cart="minus" data-id="${id}" aria-label="Quitar una unidad">−</button><b>${q}</b><button type="button" data-cart="plus" data-id="${id}" aria-label="Agregar una unidad y elegir talle">+</button></div><div class="cart-size-picker add-picker"><span>ELEGÍ EL TALLE A AGREGAR</span><div>${addSizes}</div></div><div class="cart-size-picker remove-picker"><span>¿QUÉ TALLE QUERÉS QUITAR?</span><div>${removeSizes}</div></div></div><button class="trash-button" type="button" data-cart="remove" data-id="${id}" aria-label="Eliminar ${p.name}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/></svg></button></div>`;
  }).join('');
  const total=entries.reduce((n,[id,q])=>n+products.find(p=>p.id==id).price*q,0);
  $('#subtotal').textContent=money(total); $('#cartEmpty').style.display=entries.length?'none':'block'; $('#cartBottom').style.display=entries.length?'block':'none';
}
function buttonConfirm(button,label='AGREGADO ✓'){if(!button)return;const original=button.dataset.originalText||button.textContent;button.dataset.originalText=original;button.textContent=label;button.classList.remove('action-confirm');void button.offsetWidth;button.classList.add('action-confirm');button.disabled=true;setTimeout(()=>{button.textContent=original;button.classList.remove('action-confirm');button.disabled=false;},900);}
function animateCartState(){const count=$('#cartCount'),checkout=$('#checkout'),subtotal=$('#subtotal');[count,checkout,subtotal].forEach(el=>{if(!el)return;el.classList.remove('cart-change');void el.offsetWidth;el.classList.add('cart-change');setTimeout(()=>el.classList.remove('cart-change'),500);});}
function add(id,size){const chosen=size||cartSizes[id]||'S';cart[id]=(cart[id]||0)+1;cartSizes[id]=chosen;(cartVariants[id]||(cartVariants[id]=[])).push(chosen);persist();}
function openCart(){$('#nav').classList.remove('open');drawer.classList.add('open');overlay.classList.add('open');document.body.style.overflow='hidden';}
function closeLayers(){drawer.classList.remove('open');modal.classList.remove('open','design-mode');overlay.classList.remove('open');$('#nav').classList.remove('open');document.body.style.overflow='';}
function openProduct(id){
  const p=products.find(x=>x.id===id); if(!p)return; selectedProduct=p;
  $('#modalProductImage').src=p.img; $('#modalProductImage').alt=p.name; $('#modalTitle').textContent=p.name.split(' — ')[0];
  modal.classList.toggle('white-product',p.name.includes('blanca'));
  const sizePicker=$('.modal-sizes');
  sizePicker.querySelectorAll('button').forEach((b,i)=>b.classList.toggle('selected',i===0));
  sizePicker.style.setProperty('--size-index',0);
  hideZoom();
  modal.classList.add('open'); overlay.classList.add('open'); document.body.style.overflow='hidden';
}

function activateCard(e){
  const card=e.target.closest('.card');
  if(!card)return;
  const id=Number(card.dataset.id);
  if(e.target.closest('[data-action="buy"]')){e.preventDefault();e.stopPropagation();const b=e.target.closest('[data-action="buy"]');buttonConfirm(b);add(id);setTimeout(openCart,320);return;}
  // Toda la tarjeta abre la misma ficha, no solamente una zona de la imagen.
  openProduct(id);
}
grid.addEventListener('click',activateCard);
grid.addEventListener('keydown',e=>{
  if((e.key==='Enter'||e.key===' ')&&e.target.closest('.card')){e.preventDefault();activateCard(e);}
});
$('#cartBtn').addEventListener('click',openCart); $('#closeCart').addEventListener('click',closeLayers); $('#modalClose').addEventListener('click',closeLayers); overlay.addEventListener('click',closeLayers);
$('#modalAdd').addEventListener('click',e=>{if(selectedProduct){add(selectedProduct.id,$('.modal-sizes .selected')?.textContent||'S');buttonConfirm(e.currentTarget);}});
$('#modalBuy').addEventListener('click',e=>{if(selectedProduct){buttonConfirm(e.currentTarget,'LISTO ✓');add(selectedProduct.id,$('.modal-sizes .selected')?.textContent||'S');setTimeout(()=>{modal.classList.remove('open');openCart();},280);}});
$('#cartItems').addEventListener('click',e=>{const b=e.target.closest('[data-cart]');if(!b)return;const id=b.dataset.id,act=b.dataset.cart,row=b.closest('.cart-row');const toggle=picker=>{document.querySelectorAll('.cart-size-picker.open').forEach(x=>{if(x!==picker)x.classList.remove('open')});picker.classList.toggle('open');};const refresh=()=>{persist();const next=document.querySelector(`.cart-row [data-id="${id}"]`)?.closest('.cart-row');if(next){next.classList.add('item-updated');setTimeout(()=>next.classList.remove('item-updated'),380);}};if(act==='plus'){toggle(row.querySelector('.add-picker'));return;}if(act==='size-add'){const size=b.dataset.size;cartSizes[id]=size;cart[id]=(cart[id]||0)+1;(cartVariants[id]||(cartVariants[id]=[])).push(size);refresh();return;}if(act==='minus'){if((cart[id]||0)>1){toggle(row.querySelector('.remove-picker'));return;}row.classList.add('item-removing');setTimeout(()=>{delete cart[id];delete cartSizes[id];delete cartVariants[id];persist();},280);return;}if(act==='size-remove'){row.classList.add('item-removing');setTimeout(()=>{const list=cartVariants[id]||[],index=list.indexOf(b.dataset.size);if(index>=0)list.splice(index,1);cart[id]=Math.max(0,(cart[id]||0)-1);if(!cart[id]){delete cart[id];delete cartSizes[id];delete cartVariants[id];}else{cartSizes[id]=list[list.length-1]||'S';}refresh();},250);return;}if(act==='remove'){row.classList.add('item-removing');setTimeout(()=>{delete cart[id];delete cartSizes[id];delete cartVariants[id];persist();},280);}});
$('.modal-sizes').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const buttons=[...e.currentTarget.querySelectorAll('button')];buttons.forEach(x=>x.classList.remove('selected'));b.classList.add('selected');e.currentTarget.style.setProperty('--size-index',buttons.indexOf(b));});
$('#menuBtn').addEventListener('click',()=>{const nav=$('#nav'),willOpen=!nav.classList.contains('open');drawer.classList.remove('open');nav.classList.toggle('open',willOpen);overlay.classList.toggle('open',willOpen);document.body.style.overflow=willOpen?'hidden':'';});
$('#checkout').addEventListener('click',()=>alert('El pago con Mercado Pago se conectará en la próxima etapa.'));
renderProducts();
renderCart();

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
// Failsafe: no invisible layer may intercept storefront clicks.
document.querySelectorAll('.intro-loader').forEach(el => el.remove());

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
  let lensLeft=e.clientX-pr.left-half, lensTop=e.clientY-pr.top-lensH/2;
  if(e.pointerType!=='mouse'){
    // En táctil la lupa queda fija arriba a la derecha; solo se mueve el detalle ampliado.
    lensLeft=pr.width-lensW-14;
    lensTop=14;
  }
  zoomLens.style.transform=`translate(${lensLeft}px,${lensTop}px)`;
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
