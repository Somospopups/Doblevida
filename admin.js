// DOBLEVIDA — Panel administrativo conectado a Supabase.
// Auth + productos + inventario + pedidos + ajustes. Sin credenciales codificadas.
const SIZES = ['S','M','L','XL','2XL','3XL'];
const $ = s => document.querySelector(s);
const money = n => '$' + Number(n||0).toLocaleString('es-AR');

let sb = null;
let session = null;
let state = { products: [], orders: [], trashedOrders: [], archivedOrders: [], archiveFolders: [], interests: [], saleCycle: {closed:false,minimum:10,message:'La producción de esta preventa ya fue cerrada. Podés realizar una nueva consulta, que quedará en espera hasta la apertura de la próxima tanda.'}, data: {}, shipping: {}, payments: {}, movements: [] };
let orderView = 'active';
let archiveFolderFilter = 'all';
let page = 'dashboard';
let ordersFontScale=Math.max(80,Math.min(150,Number(localStorage.getItem('dv-admin-font-scale-v2')||100)));
function applyAdminFontScale(value=ordersFontScale){const scale=Number(value)/100;document.documentElement.style.setProperty('--admin-font-scale',scale);document.querySelectorAll('#app *').forEach(el=>{if(el.closest('svg')||['SCRIPT','STYLE'].includes(el.tagName))return;if(!el.dataset.baseFontSize){const size=parseFloat(getComputedStyle(el).fontSize);if(size)el.dataset.baseFontSize=String(size);}const base=Number(el.dataset.baseFontSize);if(base)el.style.fontSize=(base*scale)+'px';});}

function toast(t){const e=$('#adminToast');e.textContent=t;e.classList.add('show');setTimeout(()=>e.classList.remove('show'),1800)}
function openDialog(html){$('#dialogBody').innerHTML=html;$('#dialog').classList.remove('hidden')}
function closeDialog(){$('#dialog').classList.add('hidden');$('#dialog').classList.remove('order-detail-dialog')}
let dvPopupResolver=null;
function dvPopup({title='DOBLEVIDA',message='',type='info',confirmText='ACEPTAR',cancelText='',input=false,inputValue='',placeholder=''}){
  return new Promise(resolve=>{
    const modal=$('#dvPopup'),field=$('#dvPopupInput');dvPopupResolver=resolve;
    $('#dvPopupTitle').textContent=title;$('#dvPopupMessage').textContent=String(message||'');
    $('#dvPopupConfirm').textContent=confirmText;$('#dvPopupCancel').textContent=cancelText||'CANCELAR';
    $('#dvPopupCancel').classList.toggle('hidden',!cancelText);field.classList.toggle('hidden',!input);field.value=inputValue||'';field.placeholder=placeholder||'';
    modal.dataset.type=type;modal.classList.add('open');modal.setAttribute('aria-hidden','false');
    setTimeout(()=>input?field.focus():$('#dvPopupConfirm').focus(),40);
  });
}
function dvPopupFinish(value){const modal=$('#dvPopup');modal.classList.remove('open');modal.setAttribute('aria-hidden','true');const done=dvPopupResolver;dvPopupResolver=null;if(done)done(value);}
function dvAlert(message,title='DOBLEVIDA'){return dvPopup({title,message,type:'info',confirmText:'ACEPTAR'});}
function dvConfirm(message,title='CONFIRMAR ACCIÓN'){return dvPopup({title,message,type:'confirm',confirmText:'CONFIRMAR',cancelText:'CANCELAR'});}
function dvPrompt(message,inputValue='',title='COMPLETAR DATO'){return dvPopup({title,message,type:'prompt',confirmText:'CONTINUAR',cancelText:'CANCELAR',input:true,inputValue});}
function bindDvPopup(){
  $('#dvPopupConfirm').onclick=()=>dvPopupFinish($('#dvPopupInput').classList.contains('hidden')?true:$('#dvPopupInput').value.trim());
  $('#dvPopupCancel').onclick=()=>dvPopupFinish(false);
  $('#dvPopup').onclick=e=>{if(e.target.id==='dvPopup'&&$('#dvPopupCancel').classList.contains('hidden'))dvPopupFinish(true);};
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('#dvPopup').classList.contains('open')&&!$('#dvPopupCancel').classList.contains('hidden'))dvPopupFinish(false);});
}


function getClient(){
  if(sb) return sb;
  if(!window.supabase || !window.DV_CONFIG) return null;
  sb = window.supabase.createClient(window.DV_CONFIG.supabaseUrl, window.DV_CONFIG.supabaseAnonKey);
  return sb;
}

// ---------- AUTH ----------
async function initAuth(){
  const client = getClient();
  if(!client){ $('#loginHelp').textContent = 'No se pudo conectar con Supabase.'; return; }

  $('#loginForm').onsubmit = async e => {
    e.preventDefault();
    const btn = $('#loginBtn');
    btn.disabled = true; btn.textContent = 'INGRESANDO…';
    try {
      const { data, error } = await client.auth.signInWithPassword({
        email: $('#loginEmail').value.trim().toLowerCase(),
        password: $('#loginPassword').value
      });
      if(error) throw error;
      session = data.session;
      showApp();
    } catch(err){
      $('#loginHelp').textContent = 'Usuario o contraseña incorrectos.';
    } finally {
      btn.disabled = false; btn.textContent = 'ENTRAR';
    }
  };

  $('#forgotPassword').onclick = async e => {
    e.preventDefault();
    const email = $('#loginEmail').value.trim().toLowerCase();
    if(!email){ $('#loginHelp').textContent = 'Ingresá tu correo primero.'; return; }
    try {
      await client.auth.resetPasswordForEmail(email, { redirectTo: window.location.href.split('?')[0] });
      $('#loginHelp').textContent = 'Te enviamos un correo para restablecer la contraseña.';
    } catch(_){
      $('#loginHelp').textContent = 'No se pudo enviar el correo. Intentá de nuevo.';
    }
  };

  const { data } = await client.auth.getSession();
  if(data && data.session){ session = data.session; showApp(); }

  client.auth.onAuthStateChange((_event, s) => {
    session = s;
    if(!s && !$('#app').classList.contains('hidden')){
      $('#app').classList.add('hidden');
      $('#login').classList.remove('hidden');
    }
  });
}

async function showApp(){
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');
  await loadAll();
  openPage('dashboard');
}

$('#logout').onclick = async () => {
  const client = getClient();
  if(client) await client.auth.signOut();
  sessionStorage.removeItem('dv-admin-session');
  location.reload();
};

$('#mobileMenu').onclick = () => $('.side').classList.toggle('open');
$('#dialogClose').onclick = closeDialog;
$('#dialog').onclick = e => { if(e.target.id==='dialog') closeDialog(); };
$('#sideNav').onclick = e => { const b = e.target.closest('[data-page]'); if(!b) return; openPage(b.dataset.page); };

// ---------- DATA ----------
async function loadAll(){
  const client = getClient();
  if(!client) return;
  const [prods, ords, inv, movs, sets, folders, interests] = await Promise.all([
    client.from('products').select('*').order('position'),
    client.from('orders').select('*').order('created_at', {ascending:false}).limit(200),
    client.from('inventory').select('*'),
    client.from('inventory_movements').select('*').order('created_at', {ascending:false}).limit(100),
    client.from('store_settings').select('*'),
    client.from('order_archive_folders').select('*').order('created_at', {ascending:false}),
    client.from('preorder_interests').select('*').order('created_at',{ascending:false}).limit(500)
  ]);
  state.products = prods.data || [];
  const allOrders = ords.data || [];
  state.orders = allOrders.filter(order=>!order.deleted_at&&!order.archived_at);
  state.trashedOrders = allOrders.filter(order=>order.deleted_at&&!order.archived_at);
  state.archivedOrders = allOrders.filter(order=>order.archived_at);
  state.inventory = inv.data || [];
  state.movements = movs.data || [];
  state.archiveFolders = folders.data || [];
  state.interests = interests.data || [];
  state.data = {};
  state.shipping = {};
  state.payments = {};
  (sets.data||[]).forEach(r => {
    if(r.key==='store_data') state.data = r.value || {};
    if(r.key==='shipping') state.shipping = r.value || {};
    if(r.key==='payments') state.payments = r.value || {};
    if(r.key==='sale_cycle') state.saleCycle = {...state.saleCycle,...(r.value||{})};
  });
  if(!Object.keys(state.shipping).length){
    state.shipping = {pickup:true,local:false,national:false,localPrice:0,nationalPrice:0,freeFrom:0,message:'Coordinaremos la entrega después de tu compra.'};
  }
}

function invFor(productId, size){
  const row = state.inventory.find(i => i.product_id===productId && i.size===size);
  return row ? Number(row.stock) : 0;
}
function invReserved(productId, size){
  const row = state.inventory.find(i => i.product_id===productId && i.size===size);
  return row ? Number(row.reserved||0) : 0;
}

// ---------- NAV ----------
const titles={dashboard:'Resumen',products:'Productos',orders:'Pedidos',notifications:'Notificaciones',analytics:'Analíticas',inventory:'Inventario',data:'Datos',payments:'Cobros',shipping:'Envíos',settings:'Configuración'};
function openPage(p){page=p;$('#content').classList.toggle('orders-font-scope',p==='orders');document.querySelectorAll('[data-page]').forEach(x=>x.classList.toggle('active',x.dataset.page===p));$('#pageTitle').textContent=titles[p];$('#crumb').textContent='PANEL / '+titles[p].toUpperCase();$('.side').classList.remove('open');render()}
function render(){({dashboard,products,orders,notifications,analytics,inventory,data,payments,shipping,settings})[page]();$('#pendingBadge').textContent=state.orders.filter(o=>o.status==='pending_payment'||o.payment_status==='pending').length;requestAnimationFrame(()=>applyAdminFontScale())}
function bindCommon(){document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>openPage(b.dataset.go));document.querySelectorAll('[data-action="new-product"]').forEach(b=>b.onclick=()=>productForm())}

// ---------- DASHBOARD ----------
function salespersonChart(){
  const names=['Juanma','Javi','Colo','Seba'];
  const approved=state.orders.filter(o=>o.payment_status==='approved'&&names.includes(o.salesperson));
  const rows=names.map(name=>{
    const orders=approved.filter(o=>o.salesperson===name);
    return {name,orders:orders.length,revenue:orders.reduce((sum,o)=>sum+Number(o.total||0),0)};
  });
  const max=Math.max(1,...rows.map(row=>row.revenue));
  const totalRevenue=rows.reduce((sum,row)=>sum+row.revenue,0);
  const leader=Math.max(...rows.map(row=>row.revenue));
  return `<article class="panel salesperson-chart"><div class="panel-head"><div><span class="eyebrow">EQUIPO</span><h3>Ventas por persona</h3></div></div><div class="salesperson-chart-summary"><div><span>VENTAS</span><b>${approved.length}</b></div><div><span>TOTAL</span><b>${money(totalRevenue)}</b></div></div>${rows.map(row=>`<div class="salesperson-admin-row ${row.revenue>0&&row.revenue===leader?'leader':''}"><div><strong>${row.name}</strong><span><b>${money(row.revenue)}</b><small>${row.orders} ${row.orders===1?'venta':'ventas'}</small></span></div><i><em style="width:${Math.round(row.revenue/max*100)}%"></em></i></div>`).join('')}<p>Solo se contabilizan pedidos con pago aprobado.</p></article>`;
}
function dashboard(){
  const sales = state.orders.filter(o=>['paid','preparing','ready_for_pickup','shipped','delivered'].includes(o.status)).reduce((n,o)=>n+Number(o.total||0),0);
  const stock = state.inventory.reduce((n,i)=>n+Number(i.stock||0),0);
  const pending = state.orders.filter(o=>o.payment_status==='pending'||o.status==='pending_payment').length;
  $('#content').innerHTML=`<section class="stats"><article class="stat"><small>FACTURACIÓN</small><strong>${money(sales)}</strong><span>Pedidos pagados</span></article><article class="stat"><small>PEDIDOS</small><strong>${state.orders.length}</strong><span>${pending} pendientes</span></article><article class="stat"><small>PRODUCTOS</small><strong>${state.products.filter(p=>p.active).length}</strong><span>${state.products.length} cargados</span></article><article class="stat"><small>UNIDADES EN STOCK</small><strong>${stock}</strong><span>Todos los talles</span></article></section><section class="split"><article class="panel"><div class="panel-head"><h3>Pedidos recientes</h3><button class="secondary" data-go="orders">VER TODOS</button></div>${orderTable(state.orders.slice(0,5))}</article><div class="dashboard-side">${salespersonChart()}<article class="panel"><div class="panel-head"><h3>Acciones rápidas</h3></div><div class="quick"><button data-action="new-product">＋ Agregar producto</button><button data-go="orders">Ver pedidos pendientes</button><button data-go="products">Actualizar stock por producto</button><button data-go="payments">Configurar cobros</button></div></article></div></section>`;
  bindCommon();bindOrderTableInteractions();
}

// ---------- NOTIFICACIONES / CICLO DE VENTA ----------
function notifications(){
  const cycle=state.saleCycle,totalUnits=state.interests.reduce((n,i)=>n+Number(i.units||0),0),minimum=Math.max(1,Number(cycle.minimum)||10),remaining=Math.max(0,minimum-totalUnits);
  $('#content').innerHTML=`<section class="sale-cycle-admin ${cycle.closed?'closed':''}"><div class="sale-cycle-status"><span class="eyebrow">ESTADO DE VENTA</span><h2>${cycle.closed?'PREVENTA FINALIZADA':'VENTA ABIERTA'}</h2><p>${cycle.closed?'La tienda no cobra pedidos nuevos. Los clientes eligen con quién coordinar y realizan una consulta.':'La tienda funciona normalmente con carrito, checkout y medios de pago.'}</p></div><label class="sale-cycle-switch"><input id="saleCycleClosed" type="checkbox" ${cycle.closed?'checked':''}><span></span><b>${cycle.closed?'CERRADA':'ABIERTA'}</b></label></section><section class="sale-cycle-grid"><article class="panel"><div class="panel-head"><div><span class="eyebrow">CONFIGURACIÓN PRIVADA</span><h3>Próxima tanda</h3></div></div><form id="saleCycleForm" class="form-grid"><label>Mínimo de remeras<input name="minimum" type="number" min="1" max="500" value="${minimum}"></label><label class="wide">Mensaje público<textarea name="message" rows="4">${cycle.message||''}</textarea></label><button class="primary wide">GUARDAR CONFIGURACIÓN</button></form></article><article class="panel batch-private"><span class="eyebrow">SOLO ADMINISTRADORES</span><h3>Interés registrado</h3><strong>${totalUnits}</strong><p>unidades consultadas</p><div class="batch-progress"><i style="width:${Math.min(100,totalUnits/minimum*100)}%"></i></div><b>${remaining?`Faltan ${remaining} para llegar a ${minimum}`:`Mínimo de ${minimum} alcanzado`}</b></article></section><section class="panel" style="margin-top:14px"><div class="panel-head"><h3>Consultas recientes</h3><span class="eyebrow">${state.interests.length} REGISTROS</span></div>${state.interests.length?`<div class="table-wrap"><table class="table"><thead><tr><th>FECHA</th><th>COORDINA</th><th>PRODUCTOS</th><th>UNIDADES</th></tr></thead><tbody>${state.interests.map(i=>`<tr><td>${new Date(i.created_at).toLocaleString('es-AR')}</td><td><b>${i.coordinator}</b></td><td>${(i.items||[]).map(x=>`${x.name.split(' — ')[0]} · ${x.size} × ${x.quantity}`).join(' / ')||'Consulta general'}</td><td>${i.units||0}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">Todavía no hay consultas para la próxima tanda.</div>'}</section>`;
  $('#saleCycleClosed').onchange=async e=>{const closed=e.target.checked,title=closed?'FINALIZAR PREVENTA':'ABRIR NUEVAMENTE LA VENTA',message=closed?'Se mostrará el banner público, se desactivarán los pagos nuevos y las compras pasarán a consulta.':'Se ocultará el banner y volverán a funcionar checkout y pagos.';if(!await dvConfirm(message,title)){e.target.checked=!closed;return;}const value={...state.saleCycle,closed};const {error}=await getClient().from('store_settings').upsert({key:'sale_cycle',value,updated_at:new Date().toISOString()},{onConflict:'key'});if(error){await dvAlert(error.message);return;}await loadAll();notifications();toast(closed?'Preventa finalizada':'Venta abierta nuevamente');};
  $('#saleCycleForm').onsubmit=async e=>{e.preventDefault();const f=e.target,value={...state.saleCycle,minimum:Math.max(1,Number(f.minimum.value)||10),message:f.message.value.trim()};const {error}=await getClient().from('store_settings').upsert({key:'sale_cycle',value,updated_at:new Date().toISOString()},{onConflict:'key'});if(error){await dvAlert(error.message);return;}await loadAll();notifications();toast('Configuración guardada');};
}

// ---------- ANALÍTICAS ----------
async function analytics(){
  $('#content').innerHTML='<section class="panel"><div class="empty">Cargando Doblevida Monitor…</div></section>';
  const since=new Date(Date.now()-30*86400000).toISOString();
  const {data:events,error}=await getClient().from('analytics_events').select('event_name,visitor_id,product_id,metadata,created_at').gte('created_at',since).order('created_at',{ascending:true}).limit(10000);
  if(error){$('#content').innerHTML=`<section class="panel"><div class="empty">No se pudieron cargar las analíticas: ${error.message}</div></section>`;return;}
  const all=events||[],days=7*86400000,recent=all.filter(e=>Date.now()-new Date(e.created_at).getTime()<=days),count=n=>recent.filter(e=>e.event_name===n).length;
  const visits=count('page_view'),carts=count('add_to_cart'),starts=count('checkout_start'),redirects=count('mp_redirect'),errors=count('checkout_error');
  const unique=new Set(recent.filter(e=>e.event_name==='page_view').map(e=>e.visitor_id)).size;
  const dayNames=['DOM','LUN','MAR','MIÉ','JUE','VIE','SÁB'],dayRows=Array.from({length:7},(_,i)=>{const d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-(6-i));return {date:d,label:dayNames[d.getDay()],value:recent.filter(e=>e.event_name==='page_view'&&new Date(e.created_at)>=d&&new Date(e.created_at)<new Date(d.getTime()+86400000)).length}}),max=Math.max(1,...dayRows.map(d=>d.value));
  const productMap=new Map();recent.filter(e=>e.product_id&&['product_view','add_to_cart'].includes(e.event_name)).forEach(e=>{const x=productMap.get(e.product_id)||{views:0,carts:0};x[e.event_name==='product_view'?'views':'carts']++;productMap.set(e.product_id,x)});
  const productRows=[...productMap.entries()].map(([id,x])=>({name:state.products.find(p=>p.id===id)?.name||`Producto ${id}`,...x})).sort((a,b)=>b.views-a.views).slice(0,5);
  const lastError=[...all].reverse().find(e=>e.event_name==='checkout_error');
  $('#content').innerHTML=`<section class="monitor-health"><div><span class="eyebrow">ESTADO GENERAL</span><h2>La tienda está operativa</h2><p>Analítica propia · Sin seguimiento publicitario</p></div><div class="monitor-services"><span>● TIENDA</span><span>● BASE DE DATOS</span><span class="${errors?'warning':''}">● MERCADO PAGO</span></div></section><section class="monitor-stats"><article class="stat"><small>VISITAS · 7 DÍAS</small><strong>${visits}</strong><span>${unique} visitantes</span></article><article class="stat"><small>AGREGADOS AL CARRITO</small><strong>${carts}</strong><span>${visits?Math.round(carts/visits*100):0}% de visitas</span></article><article class="stat"><small>COMPRAS INICIADAS</small><strong>${starts}</strong><span>${carts?Math.round(starts/carts*100):0}% de carritos</span></article><article class="stat"><small>CHECKOUTS ABIERTOS</small><strong>${redirects}</strong><span>${errors} errores detectados</span></article></section><section class="monitor-grid"><article class="panel"><span class="eyebrow">TRÁFICO</span><h3>Visitas de los últimos 7 días</h3><div class="monitor-chart">${dayRows.map(d=>`<div><i style="height:${Math.max(4,d.value/max*100)}%"></i><b>${d.value}</b><small>${d.label}</small></div>`).join('')}</div></article><article class="panel"><span class="eyebrow">CONVERSIÓN</span><h3>Recorrido de compra</h3><div class="monitor-funnel"><p><span>Visitas</span><b>${visits}</b></p><p><span>Carritos</span><b>${carts}</b></p><p><span>Checkout</span><b>${starts}</b></p><p><span>Mercado Pago abierto</span><b>${redirects}</b></p></div>${lastError?`<div class="monitor-alert"><b>ÚLTIMO ERROR</b><span>${new Date(lastError.created_at).toLocaleString('es-AR')} · ${lastError.metadata?.code||'Sin código'}</span></div>`:'<div class="monitor-ok">SIN ERRORES RECIENTES REGISTRADOS</div>'}</article><article class="panel monitor-products"><span class="eyebrow">PRODUCTOS</span><h3>Mayor interés</h3>${productRows.length?productRows.map(p=>`<p><span>${p.name}</span><b>${p.views} vistas · ${p.carts} carritos</b></p>`).join(''):'<div class="empty">Los datos aparecerán con las nuevas visitas.</div>'}</article><article class="panel"><span class="eyebrow">PRIVACIDAD</span><h3>Medición responsable</h3><p class="monitor-copy">No se guardan nombres, correos, teléfonos, DNI, direcciones ni credenciales. El identificador anónimo sirve únicamente para estimar visitantes.</p><button class="secondary" id="refreshAnalytics">ACTUALIZAR DATOS</button></article></section>`;
  $('#refreshAnalytics').onclick=analytics;requestAnimationFrame(()=>applyAdminFontScale());
}

// ---------- PRODUCTS ----------
function saleBadge(m){return m==='preorder'?'PREVENTA':m==='soldout'?'AGOTADO':'EN STOCK'}
function products(){
  $('#content').innerHTML=`<div class="toolbar"><div><span class="eyebrow">${state.products.length} PRODUCTOS · STOCK INTEGRADO</span></div><button class="primary" data-action="new-product">＋ AGREGAR PRODUCTO</button></div><section class="product-grid">${state.products.map(p=>`<article class="admin-product ${p.active?'':'off'}"><div class="sale-badge ${p.sale_mode||'stock'}">${saleBadge(p.sale_mode||'stock')}</div>${p.active?'':'<div class="visibility-badge">◉ OCULTO EN LA TIENDA</div>'}<img src="${p.image_url||'assets/doblevida-logo-black.png'}"><h3>${p.name}</h3><strong>${money(p.price)}</strong>${p.sale_mode==='stock'?`<section class="card-stock"><div><span>STOCK POR TALLE</span><small>${SIZES.reduce((a,size)=>a+invFor(p.id,size),0)} unidades</small></div><div class="card-stock-grid">${SIZES.map(size=>`<label><span>${size}</span><input data-card-stock="${p.id}" data-size="${size}" type="number" min="0" value="${invFor(p.id,size)}"></label>`).join('')}</div></section>`:''}<footer><button data-edit="${p.id}">EDITAR</button><button class="mode-button ${p.sale_mode==='preorder'?'selected':''}" aria-pressed="${p.sale_mode==='preorder'}" data-mode="${p.id}" data-next="preorder">PREVENTA</button><button class="mode-button ${p.sale_mode==='soldout'?'selected':''}" aria-pressed="${p.sale_mode==='soldout'}" data-mode="${p.id}" data-next="soldout">AGOTADO</button><button class="mode-button ${p.sale_mode==='stock'?'selected':''}" aria-pressed="${p.sale_mode==='stock'}" data-mode="${p.id}" data-next="stock">STOCK</button><button data-toggle="${p.id}">${p.active?'OCULTAR':'PUBLICAR'}</button><button class="danger" data-delete="${p.id}">ELIMINAR</button></footer></article>`).join('')}</section>`;
  bindCommon();
  document.querySelectorAll('[data-card-stock]').forEach(i=>i.onchange=async()=>{
    const client=getClient();
    const {error}=await client.rpc('adjust_inventory',{p_product_id:Number(i.dataset.cardStock),p_size:i.dataset.size,p_new_stock:Math.max(0,Number(i.value)||0),p_note:'Ajuste desde tarjeta de producto'});
    if(error){toast('No se pudo actualizar: '+error.message);return;}
    await loadAll(); products(); toast('Stock '+i.dataset.size+' actualizado');
  });
  document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>productForm(Number(b.dataset.edit)));
  document.querySelectorAll('[data-toggle]').forEach(b=>b.onclick=async()=>{
    const p=state.products.find(x=>x.id==b.dataset.toggle);
    const client=getClient();
    await client.from('products').update({active:!p.active}).eq('id',p.id);
    await loadAll(); render(); toast(p.active?'Producto oculto':'Producto publicado');
  });
  document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=async()=>{
    const p=state.products.find(x=>x.id==b.dataset.mode),requested=b.dataset.next;
    const next=(p.sale_mode===requested && requested!=='stock')?'stock':requested;
    const card=b.closest('.admin-product'),stockBox=card?.querySelector('.card-stock');
    if(p.sale_mode==='stock'&&next!=='stock'&&stockBox){
      stockBox.classList.add('is-hiding');
      await new Promise(resolve=>setTimeout(resolve,260));
    }
    const client=getClient();
    const {error}=await client.from('products').update({sale_mode:next}).eq('id',p.id);
    if(error){toast('No se pudo cambiar: '+error.message);return;}
    await loadAll(); render();
    toast(next==='preorder'?'Preventa activada':next==='soldout'?'Producto marcado como agotado':requested===next?'Venta con stock activada':requested==='preorder'?'Preventa desactivada':'Agotado desactivado');
  });
  document.querySelectorAll('[data-delete]').forEach(b=>b.onclick=async()=>{
    if(!await dvConfirm('¿Eliminar este producto? Esta acción no se puede deshacer.')) return;
    const client=getClient();
    const {error}=await client.from('products').delete().eq('id',Number(b.dataset.delete));
    if(error){toast('No se pudo eliminar: '+error.message);return;}
    await loadAll(); render(); toast('Producto eliminado');
  });
}

async function productForm(id){
  const client=getClient();
  const p = id ? state.products.find(x=>x.id===id) : null;
  const base = p || {name:'',price:28000,image_url:'',description:'',active:true,sale_mode:'preorder'};
  const sizes = {};
  SIZES.forEach(s => sizes[s] = p ? invFor(p.id,s) : 0);
  openDialog(`<h2>${id?'Modificar':'Agregar'} producto</h2><form id="productForm" class="form-grid"><label>Nombre<input name="name" required value="${(base.name||'').replace(/"/g,'&quot;')}"></label><label>Precio<input name="price" type="number" min="0" required value="${base.price}"></label><label class="wide">Descripción<textarea name="description" rows="3">${base.description||''}</textarea></label><label>Imagen (subir a la nube)<input id="productImage" type="file" accept="image/webp,image/png,image/jpeg,image/avif"><input name="image_url" type="hidden" value="${base.image_url||''}"><small id="uploadHint" style="color:#666;font-size:10px">${base.image_url||'Sin imagen'}</small></label><label>Estado<select name="active"><option value="true" ${base.active?'selected':''}>Publicado</option><option value="false" ${!base.active?'selected':''}>Oculto</option></select></label><label>Modalidad de venta<select name="sale_mode"><option value="stock" ${base.sale_mode==='stock'?'selected':''}>Venta con stock</option><option value="preorder" ${base.sale_mode==='preorder'?'selected':''}>Preventa sin límite</option><option value="soldout" ${base.sale_mode==='soldout'?'selected':''}>Agotado</option></select></label><div class="wide product-form-stock ${base.sale_mode==='stock'?'':'collapsed'}"><div class="product-form-section-title"><span>INVENTARIO</span><b>Stock por talle</b><small>Las cantidades se guardan al confirmar el producto.</small></div><div class="check-row">${SIZES.map(s=>`<label>${s}<input name="size_${s}" type="number" min="0" value="${sizes[s]}"></label>`).join('')}</div></div><div class="wide preview-card"><img id="imagePreview" src="${base.image_url||'assets/doblevida-logo-black.png'}"><b id="namePreview">${base.name||'NOMBRE DEL PRODUCTO'}</b><p id="pricePreview">${money(base.price)}</p><button type="button" id="modePreview" class="preview-sale-button ${base.sale_mode}">${base.sale_mode==='preorder'?'COMPRAR EN PREVENTA':base.sale_mode==='soldout'?'AGOTADO':'COMPRAR'}</button></div><button class="primary wide">GUARDAR PRODUCTO</button></form>`);

  const f=$('#productForm');
  f.name.oninput=()=>$('#namePreview').textContent=f.name.value;
  f.price.oninput=()=>$('#pricePreview').textContent=money(f.price.value);
  f.sale_mode.onchange=()=>{
    const m=f.sale_mode.value,b=$('#modePreview'),stock=f.querySelector('.product-form-stock');
    b.className='preview-sale-button '+m;
    b.textContent=m==='preorder'?'COMPRAR EN PREVENTA':m==='soldout'?'AGOTADO':'COMPRAR';
    stock.classList.toggle('collapsed',m!=='stock');
  };

  $('#productImage').onchange=async e=>{
    const file=e.target.files[0]; if(!file) return;
    if(file.size>8*1024*1024){await dvAlert('La imagen supera 8MB.');return;}
    const hint=$('#uploadHint'); hint.textContent='Subiendo…';
    try {
      const path=`${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g,'_')}`;
      const {error}=await client.storage.from('products').upload(path,file,{upsert:false});
      if(error) throw error;
      const {data:pub}=client.storage.from('products').getPublicUrl(path);
      f.image_url.value=pub.publicUrl;
      $('#imagePreview').src=pub.publicUrl;
      hint.textContent=pub.publicUrl;
    } catch(err){
      hint.textContent='Error al subir: '+err.message;
    }
  };

  f.onsubmit=async e=>{
    e.preventDefault();
    const btn=f.querySelector('button[type=submit],button.primary');
    btn.disabled=true; btn.textContent='GUARDANDO…';
    try {
      const payload={
        name:f.name.value.trim(),
        price:Number(f.price.value),
        description:f.description.value,
        image_url:f.image_url.value||null,
        active:f.active.value==='true',
        sale_mode:f.sale_mode.value
      };
      let productId=id;
      if(id){
        const {error}=await client.from('products').update(payload).eq('id',id);
        if(error) throw error;
      } else {
        const maxPos=state.products.reduce((m,x)=>Math.max(m,x.position||0),0);
        const {data,error}=await client.from('products').insert({...payload,position:maxPos+1}).select('id').single();
        if(error) throw error;
        productId=data.id;
      }
      for(const s of SIZES){
        const val=Number(f['size_'+s].value)||0;
        await client.rpc('adjust_inventory',{p_product_id:productId,p_size:s,p_new_stock:val,p_note:id?'Edición de producto':'Alta de producto'});
      }
      await loadAll(); closeDialog(); render(); toast('Producto guardado');
    } catch(err){
      await dvAlert('Error: '+err.message);
      btn.disabled=false; btn.textContent='GUARDAR PRODUCTO';
    }
  };
}

// ---------- ORDERS ----------
function orderStatusLabel(s){
  return ({pending_payment:'Pago pendiente',paid:'Pagado',preparing:'Preparando',ready_for_pickup:'Listo para retiro',shipped:'Enviado',delivered:'Entregado',cancelled:'Cancelado',refunded:'Reembolsado'})[s]||s;
}
function payStatusLabel(s){
  return ({pending:'Pendiente',approved:'Aprobado',rejected:'Rechazado',cancelled:'Cancelado',refunded:'Reembolsado'})[s]||s;
}
function normalizeWhatsAppPhone(phone){
  let digits=String(phone||'').replace(/\D/g,'');if(digits.startsWith('0'))digits=digits.slice(1);if(digits.startsWith('549'))return digits;if(digits.startsWith('54'))return '549'+digits.slice(2);if(digits.length===10)return '549'+digits;return digits;
}
async function openOrderWhatsApp(order){
  const phone=normalizeWhatsAppPhone(order.customer_phone);if(!phone){await dvAlert('Este pedido no tiene un teléfono válido.');return;}
  const status=order.payment_status==='approved'?'aprobado':'registrado';
  const message=`Hola ${order.customer_name||''}, te contactamos de Doblevida por el pedido ${order.public_order_number||order.id}. Tu pedido está ${status}. Te enviamos el comprobante por este medio.`;
  window.open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`,'_blank','noopener');
}
async function downloadOrderReceipt(order){
  const canvas=document.createElement('canvas');canvas.width=1240;canvas.height=1754;const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,1240,1754);ctx.strokeStyle='#ccc';ctx.lineWidth=3;ctx.strokeRect(70,70,1100,1614);
  const logo=new Image();logo.src='assets/doblevida-header-horizontal.png';try{await logo.decode();ctx.drawImage(logo,120,105,280,117);}catch(_){}
  ctx.textAlign='right';ctx.fillStyle='#111';ctx.font='900 32px Arial';ctx.fillText('COMPROBANTE DE COMPRA',1110,150);ctx.font='700 22px Arial';ctx.fillStyle='#666';ctx.fillText(order.public_order_number||('#'+order.id),1110,195);
  ctx.textAlign='left';ctx.fillStyle='#111';ctx.font='900 38px Arial';ctx.fillText(order.payment_status==='approved'?'PAGO APROBADO':'PEDIDO REGISTRADO',120,320);ctx.font='700 24px Arial';ctx.fillStyle='#555';ctx.fillText(new Date(order.created_at).toLocaleString('es-AR'),120,365);
  const line=(label,value,y)=>{ctx.fillStyle='#777';ctx.font='700 20px Arial';ctx.fillText(label,120,y);ctx.fillStyle='#111';ctx.font='700 25px Arial';ctx.fillText(String(value||'—'),390,y);ctx.strokeStyle='#e2e2e2';ctx.beginPath();ctx.moveTo(120,y+24);ctx.lineTo(1120,y+24);ctx.stroke();};
  line('CLIENTE',order.customer_name,455);line('TELÉFONO',order.customer_phone,530);line('MÉTODO',order.payment_method==='bank_transfer'?'Transferencia bancaria':'Mercado Pago',605);line('ENTREGA',({pickup:'Retiro coordinado',local:'Envío local',national:'Envío nacional'})[order.shipping_method]||order.shipping_method,680);line('VENDEDOR',order.salesperson||'Sin asignar',755);
  ctx.fillStyle='#111';ctx.font='900 24px Arial';ctx.fillText('PRODUCTOS',120,845);let y=900;ctx.font='700 22px Arial';(order.items||[]).forEach(item=>{ctx.fillStyle='#111';ctx.fillText(`${item.name} · Talle ${item.size} × ${item.quantity}`,140,y);ctx.textAlign='right';ctx.fillText(money(Number(item.price)*Number(item.quantity)),1100,y);ctx.textAlign='left';y+=48;});
  y=Math.max(y+25,1100);line('SUBTOTAL',money(order.subtotal),y);if(Number(order.promotion_discount)>0){line('PROMO 2 REMERAS','−'+money(order.promotion_discount),y+75);y+=75;}line('ENVÍO',Number(order.shipping_cost)?money(order.shipping_cost):'GRATIS',y+75);ctx.fillStyle='#111';ctx.fillRect(120,y+135,1000,105);ctx.fillStyle='#fff';ctx.font='900 30px Arial';ctx.fillText('TOTAL',155,y+200);ctx.textAlign='right';ctx.font='900 38px Arial';ctx.fillText(money(order.total),1085,y+202);ctx.textAlign='center';ctx.fillStyle='#555';ctx.font='22px Arial';ctx.fillText('Gracias por elegir Doblevida.',620,1580);
  const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('NO_BLOB')),'image/png'));const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`DOBLEVIDA-COMPROBANTE-${order.public_order_number||order.id}.png`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1500);toast('Comprobante descargado');
}

async function verifyMercadoPagoOrder(id,quiet=false){
  const order=[...state.orders,...state.archivedOrders,...state.trashedOrders].find(o=>o.id===id);if(!order)return null;
  if(order.payment_method==='bank_transfer'){if(!quiet)await dvAlert('Este pedido es una transferencia bancaria y se verifica manualmente.');return null;}
  const button=document.querySelector(`[data-verify-mp="${id}"]`);if(button){button.disabled=true;button.textContent='VERIFICANDO…';}
  const {data,error}=await getClient().functions.invoke('verify-mp-payment',{body:{order_id:id}});
  if(error||!data){if(!quiet)await dvAlert('No se pudo consultar Mercado Pago. Intentá nuevamente.');if(button){button.disabled=false;button.textContent='VERIFICAR EN MERCADO PAGO';}return null;}
  await loadAll();
  if(!quiet){await dvAlert(data.verified?`PAGO VERIFICADO EN MERCADO PAGO\nTransacción: ${data.payment_id}\nImporte: ${money(data.amount)}`:data.status==='amount_mismatch'?`REQUIERE REVISIÓN\nMercado Pago informa ${money(data.amount)}, pero el pedido espera ${money(data.expected)}.`:`SIN PAGO ACREDITADO\nEstado real: ${data.status||'no encontrado'}.`);render();}
  return data;
}
async function auditMercadoPagoPayments(){
  const candidates=state.orders.filter(o=>o.payment_method!=='bank_transfer'&&(o.payment_status==='approved'||o.status==='paid'));
  if(!candidates.length){await dvAlert('No hay pagos activos de Mercado Pago marcados como pagados para auditar.');return;}
  if(!await dvConfirm(`Se verificarán ${candidates.length} pagos directamente en Mercado Pago. ¿Continuar?`))return;
  let verified=0,review=0;for(const order of candidates){const result=await verifyMercadoPagoOrder(order.id,true);if(result?.verified)verified++;else review++;}
  render();await dvAlert(`AUDITORÍA TERMINADA\nVerificados: ${verified}\nSin acreditación o para revisar: ${review}`);
}
function orderExpandedDetail(o){
  const products=(o.items||[]).map(item=>`<div><b>${item.name}</b><span>Talle ${item.size} × ${item.quantity} · ${money(Number(item.price)*Number(item.quantity))}</span></div>`).join('');
  const address=o.shipping_address?.line1?`<span><b>Dirección:</b> ${o.shipping_address.line1}</span>`:'';
  return `<div class="order-inline-detail"><section><small>CONTACTO</small><span>${o.customer_phone||'Sin teléfono'}</span><span>${o.customer_email||'Sin correo'}</span>${o.customer_document?`<span>DNI ${o.customer_document}</span>`:''}</section><section><small>PRODUCTOS</small>${products}</section><section><small>PAGO Y ENTREGA</small><span><b>Método:</b> ${o.payment_method==='bank_transfer'?'Transferencia bancaria':'Mercado Pago'}</span><span><b>Pago:</b> ${payStatusLabel(o.payment_status)}</span>${o.payment_method!=='bank_transfer'?`<span class="mp-proof ${o.mercado_pago_verified_status==='approved'?'verified':'pending'}"><b>Verificación MP:</b> ${o.mercado_pago_verified_status==='approved'?'VERIFICADO':o.mercado_pago_verified_status||'Sin verificar'}${o.mercado_pago_payment_id?`<br>Transacción ${o.mercado_pago_payment_id}`:''}${o.mercado_pago_verified_at?`<br>${new Date(o.mercado_pago_verified_at).toLocaleString('es-AR')}`:''}</span><button class="secondary verify-mp" data-verify-mp="${o.id}">VERIFICAR EN MERCADO PAGO</button>`:''}<span><b>Entrega:</b> ${({pickup:'Retiro coordinado',local:'Envío local',national:'Envío nacional'})[o.shipping_method]||o.shipping_method}</span>${address}</section><section><small>TOTALES</small><span>Subtotal ${money(o.subtotal)}</span>${Number(o.promotion_discount)>0?`<span>Promo −${money(o.promotion_discount)}</span>`:''}<span>Envío ${Number(o.shipping_cost)?money(o.shipping_cost):'GRATIS'}</span><strong>Total ${money(o.total)}</strong></section><button class="secondary manage-order" data-manage-order="${o.id}">GESTIONAR PEDIDO</button></div>`;
}
function orderTable(list,view='active'){
  if(!list.length)return `<div class="empty">${view==='trash'?'La papelera está vacía.':view==='archive'?'El archivo está vacío.':'Todavía no hay pedidos.'}</div>`;
  return `<div class="table-wrap compact-orders"><table class="table"><thead><tr><th>PRODUCTO</th><th>COMPRADOR</th><th>VENDIÓ</th><th>ESTADO</th><th>ACCIÓN</th></tr></thead><tbody>${list.map(o=>{
    const products=(o.items||[]).map(i=>`${i.name.split(' — ')[0]} · ${i.size} × ${i.quantity}`).join(' / '),protectedOrder=o.payment_status==='approved';let action='';
    if(view==='archive')action=`<span class="order-actions"><button class="order-action restore" data-unarchive-order="${o.id}" title="Restaurar"><svg viewBox="0 0 24 24"><path d="M9 7H4v-5M4 7a9 9 0 1 1-1 7"/></svg></button><button class="order-action delete" data-trash-order="${o.id}" title="Enviar a la papelera"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/></svg></button></span>`;
    else if(view==='trash')action=`<span class="order-actions"><button class="order-action restore" data-restore-order="${o.id}" title="Restaurar"><svg viewBox="0 0 24 24"><path d="M9 7H4v-5M4 7a9 9 0 1 1-1 7"/></svg></button><button class="order-action delete" data-delete-forever="${o.id}" title="Eliminar definitivamente"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/></svg></button></span>`;
    else action=`<span class="order-actions"><button class="order-action receipt" data-receipt-order="${o.id}" title="Descargar comprobante"><svg viewBox="0 0 24 24"><path d="M12 3v12m-4-4 4 4 4-4M5 19h14v2H5z"/></svg></button><button class="order-action whatsapp" data-whatsapp-order="${o.id}" title="WhatsApp" ${o.customer_phone?'':'disabled'}><svg class="whatsapp-brand" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11"/><path d="M8.1 7.3c.4-.4 1-.3 1.2.2l.8 2c.1.3 0 .6-.2.8l-.7.6c.7 1.5 1.8 2.6 3.3 3.3l.6-.7c.2-.2.5-.3.8-.2l2 .8c.5.2.6.8.2 1.2-.7.8-1.7 1.2-2.7 1-3.2-.7-5.7-3.2-6.4-6.4-.2-1 .3-2 1.1-2.6Z"/></svg></button><button class="order-action archive" data-archive-order="${o.id}" title="Archivar"><svg viewBox="0 0 24 24"><path d="M4 7h16v14H4zM3 3h18v4H3zM9 11h6"/></svg></button><button class="order-action delete" data-trash-order="${o.id}" title="Enviar a la papelera"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/></svg></button></span>`;
    return `<tr class="order-summary-row" data-expand-order="${o.id}" tabindex="0"><td data-label="Producto"><b>${products}</b><small>${o.public_order_number||('#'+o.id)}</small></td><td data-label="Comprador"><b>${o.customer_name||'—'}</b></td><td data-label="Vendió"><b>${o.salesperson||'—'}</b></td><td data-label="Estado"><span class="status ${o.status==='paid'||o.status==='delivered'?'ok':o.status==='cancelled'||o.status==='refunded'?'bad':'warn'}">${orderStatusLabel(o.status)}</span></td><td data-label="Acción">${action}</td></tr><tr class="order-detail-row" data-detail-order="${o.id}"><td colspan="5">${orderExpandedDetail(o)}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}
function bindOrderTableInteractions(){
  document.querySelectorAll('[data-expand-order]').forEach(row=>{const toggle=e=>{if(e?.target?.closest('.order-action'))return;const detail=document.querySelector(`[data-detail-order="${row.dataset.expandOrder}"]`);if(!detail)return;const open=detail.classList.toggle('open');row.classList.toggle('expanded',open);};row.onclick=toggle;row.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggle(e);}};});
  document.querySelectorAll('[data-manage-order]').forEach(btn=>btn.onclick=()=>orderDetail(Number(btn.dataset.manageOrder)));
  document.querySelectorAll('[data-verify-mp]').forEach(btn=>btn.onclick=e=>{e.stopPropagation();verifyMercadoPagoOrder(Number(btn.dataset.verifyMp));});
  document.querySelectorAll('[data-receipt-order]').forEach(btn=>btn.onclick=()=>{const order=state.orders.find(o=>o.id===Number(btn.dataset.receiptOrder));if(order)downloadOrderReceipt(order);});
  document.querySelectorAll('[data-whatsapp-order]').forEach(btn=>btn.onclick=()=>{const order=[...state.orders,...state.archivedOrders,...state.trashedOrders].find(o=>o.id===Number(btn.dataset.whatsappOrder));if(order)openOrderWhatsApp(order);});
  document.querySelectorAll('[data-trash-order]').forEach(btn=>btn.onclick=()=>moveOrderToTrash(Number(btn.dataset.trashOrder)));
  document.querySelectorAll('[data-restore-order]').forEach(btn=>btn.onclick=()=>moveOrderToTrash(Number(btn.dataset.restoreOrder),true));
  document.querySelectorAll('[data-delete-forever]').forEach(btn=>btn.onclick=()=>permanentlyDeleteOrder(Number(btn.dataset.deleteForever)));
  document.querySelectorAll('[data-archive-order]').forEach(btn=>btn.onclick=()=>archiveOrder(Number(btn.dataset.archiveOrder)));
  document.querySelectorAll('[data-unarchive-order]').forEach(btn=>btn.onclick=()=>archiveOrder(Number(btn.dataset.unarchiveOrder),true));
}
async function moveOrderToTrash(id,restore=false){
  const source=restore?state.trashedOrders:[...state.orders,...state.archivedOrders];
  const order=source.find(item=>item.id===id); if(!order)return;
  if(!restore&&!await dvConfirm(`¿Enviar ${order.public_order_number||'este pedido'} a la papelera?`))return;
  const payload=restore?{deleted_at:null}:{deleted_at:new Date().toISOString(),archived_at:null,archive_folder_id:null};
  const {error}=await getClient().from('orders').update(payload).eq('id',id);
  if(error){await dvAlert(error.message);return;} await loadAll(); render(); toast(restore?'Pedido restaurado':'Pedido enviado a la papelera');
}
async function createArchiveFolder(name){
  const clean=String(name||'').trim();if(!clean)return null;
  const {data,error}=await getClient().from('order_archive_folders').insert({name:clean}).select('*').single();
  if(error){await dvAlert(error.message);return null;}state.archiveFolders.unshift(data);return data;
}
async function chooseArchiveFolder(){
  if(!state.archiveFolders.length){const name=await dvPrompt('Nombre de la carpeta de archivo (ej.: Preventa diciembre 2026):');return name?await createArchiveFolder(name):null;}
  const options=state.archiveFolders.map((f,i)=>`${i+1}. ${f.name}`).join('\n');
  const answer=await dvPrompt(`Elegí la carpeta escribiendo su número, o escribí un nombre nuevo:\n\n${options}`);if(!answer)return null;
  const index=Number(answer)-1;if(Number.isInteger(index)&&state.archiveFolders[index])return state.archiveFolders[index];
  return await createArchiveFolder(answer);
}
async function archiveOrder(id,restore=false){
  const source=restore?state.archivedOrders:state.orders;
  const order=source.find(item=>item.id===id); if(!order)return;
  let folder=null;if(!restore){folder=await chooseArchiveFolder();if(!folder)return;if(!await dvConfirm(`¿Archivar ${order.public_order_number||'este pedido'} en “${folder.name}”?`))return;}
  const payload=restore?{archived_at:null,archive_folder_id:null,deleted_at:null}:{archived_at:new Date().toISOString(),archive_folder_id:folder.id,deleted_at:null};
  const {error}=await getClient().from('orders').update(payload).eq('id',id);
  if(error){await dvAlert(error.message);return;} await loadAll(); render(); toast(restore?'Pedido restaurado desde archivo':'Pedido archivado');
}
async function closePresale(){
  if(!state.orders.length){await dvAlert('No hay pedidos activos para archivar.');return;}
  const suggested='Preventa '+new Date().toLocaleDateString('es-AR',{month:'long',year:'numeric'});
  const name=await dvPrompt('Nombre para la preventa que vas a cerrar:',suggested);if(!name)return;
  const folder=await createArchiveFolder(name);if(!folder)return;
  if(!await dvConfirm(`Se archivarán ${state.orders.length} pedidos activos en “${folder.name}”. ¿Continuar?`))return;
  const ids=state.orders.map(o=>o.id),{error}=await getClient().from('orders').update({archived_at:new Date().toISOString(),archive_folder_id:folder.id,deleted_at:null}).in('id',ids);
  if(error){await dvAlert(error.message);return;}await loadAll();orderView='archive';archiveFolderFilter=String(folder.id);orders();toast('Preventa cerrada y archivada');
}
async function permanentlyDeleteOrder(id){
  const order=state.trashedOrders.find(o=>o.id===id);if(!order)return;
  if(!await dvConfirm(`ELIMINACIÓN DEFINITIVA\n\n¿Eliminar ${order.public_order_number||'este pedido'}? Esta acción no se puede deshacer.`))return;
  const {error}=await getClient().from('orders').delete().eq('id',id);if(error){await dvAlert(error.message);return;}await loadAll();render();toast('Pedido eliminado definitivamente');
}
async function emptyTrash(){
  if(!state.trashedOrders.length)return;
  const text=await dvPrompt(`Se eliminarán definitivamente ${state.trashedOrders.length} pedidos.\nEscribí VACIAR para confirmar:`);if(text!=='VACIAR')return;
  const {error}=await getClient().from('orders').delete().not('deleted_at','is',null);if(error){await dvAlert(error.message);return;}await loadAll();render();toast('Papelera vaciada');
}
async function exportArchivePdf(list,title){
  if(!list.length){await dvAlert('No hay pedidos para exportar.');return;}
  const esc=v=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const rows=list.flatMap(o=>(o.items||[]).map(i=>`<tr><td>${esc(o.public_order_number||o.id)}</td><td>${esc(o.customer_name)}</td><td>${esc(i.name)}</td><td>${esc(i.size)}</td><td>${Number(i.quantity||0)}</td><td>${esc(o.salesperson)}</td><td>${money(o.total)}</td></tr>`)).join('');
  const win=window.open('','_blank');if(!win){await dvAlert('Permití ventanas emergentes para exportar.');return;}
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>@page{size:A4 landscape;margin:12mm}body{font-family:Arial;color:#111}header{border-bottom:3px solid #111;padding-bottom:12px}h1{margin:0;font-size:22px}p{font-size:10px}table{width:100%;border-collapse:collapse;margin-top:18px;font-size:9px}th{background:#111;color:#fff;padding:7px;text-align:left}td{border:1px solid #bbb;padding:6px}</style></head><body><header><h1>DOBLEVIDA · ${esc(title)}</h1><p>${list.length} pedidos archivados · Generado ${new Date().toLocaleString('es-AR')}</p></header><table><thead><tr><th>PEDIDO</th><th>CLIENTE</th><th>PRODUCTO</th><th>TALLE</th><th>CANT.</th><th>VENDEDOR</th><th>TOTAL</th></tr></thead><tbody>${rows}</tbody></table><script>onload=()=>setTimeout(()=>print(),500)<\/script></body></html>`);win.document.close();
}

async function exportProductionPdf(){
  const approved=state.orders.filter(order=>order.payment_status==='approved');
  if(!approved.length){await dvAlert('No hay pedidos pagados activos para exportar.');return;}
  const sizes=['S','M','L','XL','2XL','3XL'],products=new Map();
  approved.forEach(order=>(order.items||[]).forEach(item=>{const name=String(item.name||'Producto');if(!products.has(name))products.set(name,Object.fromEntries(sizes.map(size=>[size,0])));const row=products.get(name);row[item.size]=(row[item.size]||0)+Number(item.quantity||0);}));
  const totalUnits=[...products.values()].reduce((sum,row)=>sum+sizes.reduce((n,size)=>n+Number(row[size]||0),0),0);
  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const summary=[...products.entries()].sort((a,b)=>a[0].localeCompare(b[0],'es')).map(([name,row])=>`<tr><td>${esc(name)}</td>${sizes.map(size=>`<td>${row[size]||'—'}</td>`).join('')}<td><b>${sizes.reduce((n,size)=>n+Number(row[size]||0),0)}</b></td></tr>`).join('');
  const detail=approved.flatMap(order=>(order.items||[]).map(item=>`<tr><td>${esc(order.public_order_number||order.id)}</td><td>${esc(item.name)}</td><td>${esc(item.size)}</td><td>${Number(item.quantity||0)}</td><td>${esc(order.customer_name)}</td><td>${esc(order.customer_phone)}</td><td>${esc(order.salesperson||'—')}</td><td>${esc(({pickup:'Retiro',local:'Envío local',national:'Envío nacional'})[order.shipping_method]||order.shipping_method)}</td></tr>`)).join('');
  const generated=new Date().toLocaleString('es-AR');
  const win=window.open('','_blank');if(!win){await dvAlert('El navegador bloqueó la ventana de exportación. Permití ventanas emergentes e intentá nuevamente.');return;}
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Doblevida — Producción</title><style>@page{size:A4 landscape;margin:12mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#111;margin:0}header{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #111;padding-bottom:10px;margin-bottom:18px}.production-logo{width:210px;height:60px;object-fit:contain;object-position:left center}h1{font-size:20px;margin:0}.header-copy{text-align:right}.header-copy p{margin:4px 0 0;font-size:9px}.header-copy strong{display:block;margin-top:6px;font-size:25px}h2{font-size:15px;margin:22px 0 8px}.meta{display:flex;gap:22px;font-size:11px}.meta b{font-size:16px}table{width:100%;border-collapse:collapse;font-size:9px}th{background:#111;color:#fff;padding:7px;text-align:left}td{border:1px solid #bbb;padding:6px}th:not(:first-child),td:not(:first-child){text-align:center}.detail td:nth-child(2),.detail td:nth-child(5),.detail td:nth-child(6){text-align:left}.page-break{break-before:page}footer{margin-top:14px;font-size:8px;color:#666}@media print{button{display:none}}</style></head><body><header><img class="production-logo" src="${new URL('assets/doblevida-header-horizontal.png',location.href).href}" alt="Doblevida"><div class="header-copy"><h1>LISTADO DE PRODUCCIÓN</h1><p>PEDIDOS PAGADOS ACTIVOS · GENERADO ${esc(generated)}</p><strong>${totalUnits} <small style="font-size:9px">UNIDADES</small></strong></div></header><div class="meta"><span>Pedidos: <b>${approved.length}</b></span><span>Modelos: <b>${products.size}</b></span><span>Unidades: <b>${totalUnits}</b></span></div><h2>RESUMEN POR MODELO Y TALLE</h2><table><thead><tr><th>PRODUCTO</th>${sizes.map(size=>`<th>${size}</th>`).join('')}<th>TOTAL</th></tr></thead><tbody>${summary}</tbody></table><section class="page-break"><h2>DETALLE DE PEDIDOS</h2><table class="detail"><thead><tr><th>PEDIDO</th><th>PRODUCTO</th><th>TALLE</th><th>CANT.</th><th>CLIENTE</th><th>TELÉFONO</th><th>VENDEDOR</th><th>ENTREGA</th></tr></thead><tbody>${detail}</tbody></table></section><footer>Documento generado desde la administración de Doblevida. Solo incluye pagos aprobados que permanecen activos.</footer><script>onload=()=>setTimeout(()=>print(),700)<\/script></body></html>`);win.document.close();
}

function orders(){
  const filteredArchive=archiveFolderFilter==='all'?state.archivedOrders:state.archivedOrders.filter(o=>String(o.archive_folder_id||'none')===archiveFolderFilter);
  const lists={active:state.orders,trash:state.trashedOrders,archive:filteredArchive};
  const titles={active:'GESTIÓN DE VENTAS',trash:'PAPELERA DE PEDIDOS',archive:'ARCHIVO DE PREVENTAS'};
  const folderBar=orderView==='archive'?`<div class="archive-folders"><button class="secondary ${archiveFolderFilter==='all'?'selected':''}" data-archive-folder="all">TODO EL ARCHIVO (${state.archivedOrders.length})</button>${state.archiveFolders.map(f=>`<button class="secondary ${archiveFolderFilter===String(f.id)?'selected':''}" data-archive-folder="${f.id}">${f.name} (${state.archivedOrders.filter(o=>o.archive_folder_id===f.id).length})</button>`).join('')}</div>`:'';
  const special=orderView==='active'?`<button class="secondary audit-mp" id="auditMpPayments">AUDITAR PAGOS MP</button><button class="secondary" id="closePresale">CERRAR PREVENTA</button>`:orderView==='trash'&&state.trashedOrders.length?`<button class="secondary danger" id="emptyTrash">VACIAR PAPELERA</button>`:'';
  const exportLabel=orderView==='archive'?'EXPORTAR ARCHIVO PDF':'EXPORTAR PDF';
  $('#content').innerHTML=`<div class="toolbar orders-toolbar"><span class="eyebrow">${titles[orderView]} · SOLO LOS ACTIVOS SUMAN EN LOS CONTADORES</span><div class="order-view-buttons"><button class="primary export-orders" id="exportOrdersPdf">${exportLabel}</button>${special}<button class="secondary" data-order-view="active">PEDIDOS (${state.orders.length})</button><button class="secondary" data-order-view="archive">ARCHIVO (${state.archivedOrders.length})</button><button class="secondary" data-order-view="trash">PAPELERA (${state.trashedOrders.length})</button></div></div>${folderBar}<section class="panel">${orderTable(lists[orderView],orderView)}</section>`;
  $('#exportOrdersPdf').onclick=()=>orderView==='archive'?exportArchivePdf(filteredArchive,archiveFolderFilter==='all'?'Archivo general':(state.archiveFolders.find(f=>String(f.id)===archiveFolderFilter)?.name||'Archivo')):exportProductionPdf();
  if($('#auditMpPayments'))$('#auditMpPayments').onclick=auditMercadoPagoPayments;if($('#closePresale'))$('#closePresale').onclick=closePresale;if($('#emptyTrash'))$('#emptyTrash').onclick=emptyTrash;
  document.querySelectorAll('[data-order-view]').forEach(btn=>btn.onclick=()=>{orderView=btn.dataset.orderView;orders();});
  document.querySelectorAll('[data-archive-folder]').forEach(btn=>btn.onclick=()=>{archiveFolderFilter=btn.dataset.archiveFolder;orders();});
  bindOrderTableInteractions();
  document.querySelectorAll('[data-trash-order]').forEach(btn=>btn.onclick=()=>moveOrderToTrash(Number(btn.dataset.trashOrder)));
  document.querySelectorAll('[data-restore-order]').forEach(btn=>btn.onclick=()=>moveOrderToTrash(Number(btn.dataset.restoreOrder),true));
  document.querySelectorAll('[data-delete-forever]').forEach(btn=>btn.onclick=()=>permanentlyDeleteOrder(Number(btn.dataset.deleteForever)));
  document.querySelectorAll('[data-archive-order]').forEach(btn=>btn.onclick=()=>archiveOrder(Number(btn.dataset.archiveOrder)));
  document.querySelectorAll('[data-unarchive-order]').forEach(btn=>btn.onclick=()=>archiveOrder(Number(btn.dataset.unarchiveOrder),true));
}

function orderDetail(id){
  $('#dialog').classList.add('order-detail-dialog');
  const o=[...state.orders,...state.trashedOrders,...state.archivedOrders].find(x=>x.id===id); if(!o) return;
  const items=(o.items||[]).map(i=>`<tr><td>${i.name}</td><td>${i.size}</td><td>${i.quantity}</td><td>${money(i.price)}</td><td>${money(i.price*i.quantity)}</td></tr>`).join('');
  openDialog(`<h2>${o.public_order_number||('#'+o.id)}</h2>
    <p><b>${o.customer_name||''}</b><br>${o.customer_phone||''} · ${o.customer_email||''}${o.customer_document?`<br>DNI: ${o.customer_document}`:''}</p>
    ${o.shipping_address&&o.shipping_address.line1?`<p><b>Dirección:</b> ${o.shipping_address.line1}</p>`:''}
    <table class="table"><thead><tr><th>PRODUCTO</th><th>TALLE</th><th>CTD</th><th>PRECIO</th><th>SUBTOTAL</th></tr></thead><tbody>${items}</tbody></table>
    <p>Subtotal: ${money(o.subtotal)}${Number(o.promotion_discount)>0?` · Promo: −${money(o.promotion_discount)}`:''} · Envío: ${money(o.shipping_cost)} · <b>Total: ${money(o.total)}</b></p>
    <p>Vendedor: <b>${o.salesperson||'Sin asignar'}</b></p>
    <p>Método: <b>${o.payment_method==='bank_transfer'?'Transferencia bancaria':'Mercado Pago'}</b><br>Pago: <b>${payStatusLabel(o.payment_status)}</b> · Estado: <b>${orderStatusLabel(o.status)}</b>${o.mercado_pago_payment_id?`<br>ID de transacción: <b>${o.mercado_pago_payment_id}</b>`:''}${o.mercado_pago_preference_id?`<br>ID de orden/preferencia: ${o.mercado_pago_preference_id}`:''}${o.mercado_pago_verified_at?`<br>Última verificación: ${new Date(o.mercado_pago_verified_at).toLocaleString('es-AR')} · ${o.mercado_pago_verified_status||'—'} · ${money(o.mercado_pago_verified_amount)}`:''}</p>${o.payment_method!=='bank_transfer'?`<button class="secondary verify-mp" data-verify-mp="${o.id}">VERIFICAR EN MERCADO PAGO</button>`:''}
    ${o.payment_method==='bank_transfer'?`<section class="transfer-admin"><h3>Comprobante de transferencia</h3><div id="transferReceiptAdmin">${o.transfer_receipt_submitted_at?'Cargando comprobante…':'Todavía no fue enviado.'}</div>${o.transfer_receipt_submitted_at&&o.payment_status==='pending'?`<div><button class="primary" id="approveTransfer">APROBAR TRANSFERENCIA</button><button class="secondary" id="rejectTransfer">RECHAZAR</button></div>`:''}</section>`:''}
    <div class="form-grid">
      <label>Cambiar estado<select id="orderStatus">${['pending_payment','paid','preparing','ready_for_pickup','shipped','delivered','cancelled','refunded'].map(s=>`<option value="${s}" ${o.status===s?'selected':''}>${orderStatusLabel(s)}</option>`).join('')}</select></label>
      <button class="primary wide" id="saveOrder">GUARDAR ESTADO</button>
    </div>`);
  if($('#dialogBody [data-verify-mp]'))$('#dialogBody [data-verify-mp]').onclick=()=>verifyMercadoPagoOrder(id);
  if(o.payment_method==='bank_transfer'&&o.transfer_receipt_submitted_at){
    getClient().functions.invoke('get-transfer-receipt',{body:{ref:id}}).then(({data,error})=>{const box=$('#transferReceiptAdmin');if(!box)return;box.innerHTML=!error&&data?.url?`<a class="receipt-link" href="${data.url}" target="_blank" rel="noopener">VER COMPROBANTE ↗</a>`:'No se pudo abrir el comprobante.';});
    const review=async approved=>{if(!await dvConfirm(approved?'¿Confirmás que el dinero ingresó correctamente?':'¿Rechazar este comprobante?'))return;const {error}=await getClient().functions.invoke('review-transfer',{body:{ref:id,approved}});if(error){await dvAlert(error.message);return;}await loadAll();closeDialog();render();toast(approved?'Transferencia aprobada':'Transferencia rechazada');};
    if($('#approveTransfer'))$('#approveTransfer').onclick=()=>review(true);if($('#rejectTransfer'))$('#rejectTransfer').onclick=()=>review(false);
  }
  $('#saveOrder').onclick=async()=>{
    const client=getClient();
    const newStatus=$('#orderStatus').value;
    if(newStatus==='paid'&&o.payment_method!=='bank_transfer'){closeDialog();await verifyMercadoPagoOrder(id);return;}
    const payload={status:newStatus};
    if(newStatus==='paid'&&o.payment_method==='bank_transfer') payload.payment_status='approved';
    if(newStatus==='cancelled'&&o.payment_status==='approved'){
      if(!await dvConfirm('El pago estaba aprobado. ¿Devolver stock y marcar como cancelado?')) return;
      await client.rpc('restore_order_stock',{p_order_id:id,p_reason:'cancellation'});
    } else if(newStatus==='refunded'){
      await client.rpc('restore_order_stock',{p_order_id:id,p_reason:'refund'});
    }
    const {error}=await client.from('orders').update(payload).eq('id',id);
    if(error){await dvAlert(error.message);return;}
    await loadAll(); closeDialog(); render(); toast('Pedido actualizado');
  };
}

// ---------- INVENTORY ----------
function inventory(){
  $('#content').innerHTML=`<section class="panel"><div class="panel-head"><h3>Stock por producto y talle</h3><span class="eyebrow">DISPONIBLE = STOCK − RESERVADO</span></div><div class="table-wrap"><table class="table"><thead><tr><th>PRODUCTO</th>${SIZES.map(s=>`<th>${s}</th>`).join('')}<th>TOTAL</th></tr></thead><tbody>${state.products.map(p=>`<tr><td>${p.name}</td>${SIZES.map(s=>{const st=invFor(p.id,s);return `<td><input data-stock="${p.id}" data-size="${s}" type="number" min="0" value="${st}" style="width:48px;padding:6px"></td>`;}).join('')}<td>${SIZES.reduce((a,s)=>a+invFor(p.id,s),0)}</td></tr>`).join('')}</tbody></table></div></section>
  <section class="panel" style="margin-top:18px"><div class="panel-head"><h3>Historial de movimientos</h3></div>${state.movements.length?`<div class="table-wrap"><table class="table"><thead><tr><th>FECHA</th><th>PRODUCTO</th><th>TALLE</th><th>CANT.</th><th>TIPO</th><th>NOTA</th></tr></thead><tbody>${state.movements.map(m=>{const p=state.products.find(x=>x.id===m.product_id);return `<tr><td>${new Date(m.created_at).toLocaleString('es-AR')}</td><td>${p?p.name.split(' — ')[0]:m.product_id}</td><td>${m.size}</td><td>${m.quantity}</td><td>${m.movement_type}</td><td>${m.note||''}</td></tr>`;}).join('')}</tbody></table></div>`:'<div class="empty">Sin movimientos todavía.</div>'}</section>`;
  document.querySelectorAll('[data-stock]').forEach(i=>i.onchange=async()=>{
    const client=getClient();
    const {error}=await client.rpc('adjust_inventory',{
      p_product_id:Number(i.dataset.stock),
      p_size:i.dataset.size,
      p_new_stock:Math.max(0,Number(i.value)||0),
      p_note:'Ajuste manual desde panel'
    });
    if(error){await dvAlert(error.message);return;}
    await loadAll(); toast('Stock actualizado');
  });
}

// ---------- CONFIGURACIÓN ----------
function settings(){
  $('#content').innerHTML=`<section class="panel font-settings"><div class="panel-head"><div><span class="eyebrow">ACCESIBILIDAD</span><h3>Tamaño de letra del panel</h3></div><b id="fontScaleValue">${ordersFontScale}%</b></div><p>Ajustá la tipografía de toda la administración en esta computadora: menú, resumen, productos, pedidos, formularios y configuración.</p><label for="ordersFontRange"><span>Más pequeña</span><input id="ordersFontRange" type="range" min="80" max="150" step="5" value="${ordersFontScale}"><span>Más grande</span></label><div class="font-preview"><small>VISTA PREVIA</small><strong>DV-00027 · Cliente de ejemplo</strong><span>Producto talle M × 2 · Total $50.000 · Pago aprobado</span></div><button class="secondary" id="resetOrdersFont">RESTABLECER 100%</button></section>`;
  const range=$('#ordersFontRange'),apply=value=>{ordersFontScale=Number(value);localStorage.setItem('dv-admin-font-scale-v2',String(ordersFontScale));applyAdminFontScale(ordersFontScale);$('#fontScaleValue').textContent=ordersFontScale+'%';$('.font-preview').style.fontSize=`calc(13px * ${ordersFontScale/100})`;};
  range.oninput=()=>apply(range.value);$('#resetOrdersFont').onclick=()=>{range.value=100;apply(100);toast('Tamaño restablecido');};apply(ordersFontScale);
}

// ---------- DATA ----------
function data(){
  const d=state.data;
  const brandIcons={
    instagram:'<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1"/></svg>',
    youtube:'<svg viewBox="0 0 24 24"><path d="M22 12s0-4-1-6c-.5-1-1.5-1.5-2.5-1.7C16.5 4 12 4 12 4s-4.5 0-6.5.3C4.5 4.5 3.5 5 3 6c-1 2-1 6-1 6s0 4 1 6c.5 1 1.5 1.5 2.5 1.7C7.5 20 12 20 12 20s4.5 0 6.5-.3c1-.2 2-.7 2.5-1.7 1-2 1-6 1-6Z"/><path class="solid" d="m10 9 5 3-5 3Z"/></svg>',
    spotify:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M6.5 9.2c3.9-1.2 8.2-.8 11.2 1M7.3 12.4c3.3-1 7-.6 9.6.8M8 15.4c2.7-.7 5.6-.4 7.8.7"/></svg>',
    whatsapp:'<svg viewBox="0 0 24 24"><path d="M20 11.7a8 8 0 0 1-11.8 7L4 20l1.3-4A8 8 0 1 1 20 11.7Z"/><path d="M8.3 7.8c.5 3 2.2 4.8 5.5 6l1.5-1.4 2 .9c-.5 2-1.8 2.7-3.3 2.5-4.7-.7-7.3-3.6-7.8-7.5-.1-1.2.8-2 2.1-.5Z"/></svg>',
    digital:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.5 2.6 3.5 5.2 3.5 8S14.5 17.4 12 20c-2.5-2.6-3.5-5.2-3.5-8S9.5 6.6 12 4Z"/></svg>',
    phone:'<svg viewBox="0 0 24 24"><path d="M7 3h3l1.2 4-2 1.6a15 15 0 0 0 6.2 6.2l1.6-2 4 1.2v3c0 2-1.5 4-4 4C9.3 20.3 3.7 14.7 3 7c0-2.5 2-4 4-4Z"/></svg>',
    email:'<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/></svg>',
    location:'<svg viewBox="0 0 24 24"><path d="M12 21s7-6.2 7-12A7 7 0 0 0 5 9c0 5.8 7 12 7 12Z"/><circle cx="12" cy="9" r="2.4"/></svg>',
    payment:'<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18M7 15h4"/></svg>',
    user:'<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
    bank:'<svg viewBox="0 0 24 24"><path d="m3 9 9-5 9 5M5 10v7m5-7v7m4-7v7m5-7v7M3 20h18"/></svg>',
    account:'<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9h10M7 13h7"/></svg>',
    alias:'<svg viewBox="0 0 24 24"><path d="M8 12h8M12 8l4 4-4 4"/><circle cx="12" cy="12" r="9"/></svg>',
    cbu:'<svg viewBox="0 0 24 24"><path d="M5 7h14M5 12h14M5 17h14M9 4 7 20m10-16-2 16"/></svg>',
    legal:'<svg viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6Z"/><path d="M14 3v5h5M9 12h6M9 16h6"/></svg>'
  };
  const icon=n=>`<span class="data-icon" data-icon="${n}" aria-hidden="true">${brandIcons[n]||n}</span>`;
  $('#content').innerHTML=`<form id="dataForm" class="data-settings">
    <section class="settings-card social-settings"><div class="settings-heading"><div>${icon('digital')}<span><small>PRESENCIA DIGITAL</small><h3>Redes y contacto</h3></span></div><p>Canales públicos que aparecen en la tienda.</p></div><div class="settings-grid">
      <label>${icon('instagram')}<span>Instagram<small>Perfil oficial de la banda</small></span><input name="instagram" value="${d.instagram||''}"></label>
      <label>${icon('youtube')}<span>YouTube<small>Canal de videos</small></span><input name="youtube" value="${d.youtube||''}"></label>
      <label>${icon('spotify')}<span>Spotify<small>Perfil del artista</small></span><input name="spotify" value="${d.spotify||''}"></label>
      <label>${icon('whatsapp')}<span>WhatsApp<small>Consultas y coordinación</small></span><input name="whatsapp" value="${d.whatsapp||''}"></label>
      <label>${icon('phone')}<span>Teléfono<small>Número público</small></span><input name="phone" value="${d.phone||''}"></label>
      <label>${icon('email')}<span>Correo<small>Contacto administrativo</small></span><input name="email" type="email" value="${d.email||''}"></label>
      <label class="wide">${icon('location')}<span>Ciudad<small>Ubicación de la tienda</small></span><input name="city" value="${d.city||''}"></label>
    </div></section>
    <section class="settings-card bank-settings"><div class="settings-heading"><div>${icon('payment')}<span><small>COBROS</small><h3>Transferencia bancaria</h3></span></div><p>Estos son los datos que verá el cliente al finalizar la compra.</p></div><div class="settings-grid">
      <label>${icon('user')}<span>Titular de la cuenta</span><input name="transferHolder" value="${d.transferHolder||'Juan Manuel Córdoba'}"></label>
      <label>${icon('bank')}<span>Banco</span><input name="transferBank" value="${d.transferBank||'Banco Macro'}"></label>
      <label>${icon('account')}<span>Tipo de cuenta</span><input name="transferAccountType" value="${d.transferAccountType||'Caja de ahorro'}"></label>
      <label>${icon('alias')}<span>Alias</span><input name="transferAlias" value="${d.transferAlias||'doblevida.merch'}"></label>
      <label class="wide">${icon('cbu')}<span>CBU<small>El CUIL nunca se publica.</small></span><input name="transferCbu" inputmode="numeric" value="${d.transferCbu||'2850320040095531034408'}" maxlength="22"></label>
    </div></section>
    <section class="settings-card legal-settings"><div class="settings-heading"><div>${icon('legal')}<span><small>INFORMACIÓN</small><h3>Texto legal</h3></span></div></div><textarea name="legal" rows="4" placeholder="Información legal y condiciones de la tienda">${d.legal||''}</textarea></section>
    <div class="data-save"><span>Revisá los datos antes de publicarlos.</span><button class="primary">GUARDAR CAMBIOS</button></div>
  </form>`;
  $('#dataForm').onsubmit=async e=>{e.preventDefault();const client=getClient();const value=Object.fromEntries(new FormData(e.target));const {error}=await client.from('store_settings').upsert({key:'store_data',value,updated_at:new Date().toISOString()},{onConflict:'key'});if(error){await dvAlert(error.message);return;}await loadAll();toast('Datos guardados');};
}

// ---------- PAYMENTS ----------
function payments(){
  const p=state.payments;
  $('#content').innerHTML=`<section class="panel"><div class="panel-head"><h3>Mercado Pago</h3><span class="status ${p.mode==='production'?'ok':'warn'}">${p.mode==='production'?'PRODUCCIÓN':'PRUEBA'}</span></div>
  <div class="config-box"><b>Checkout Pro — cómo completarlo</b>
  <ol style="font-size:11px;color:#555;line-height:1.8;margin:8px 0 0;padding-left:18px">
    <li>Ingresá a <a href="https://www.mercadopago.com.ar/developers/panel/credentials" target="_blank" rel="noopener">mercadopago.com.ar/developers → Credenciales</a> con la cuenta de la banda.</li>
    <li>Copiá la <b>Public Key</b> y pegala abajo en este panel. Se guarda en la nube y es segura (es pública por diseño).</li>
    <li>Copiá el <b>Access Token</b> y pasaselo al responsable técnico: él lo carga como secreto cifrado en Supabase (nunca se guarda en el código ni en el repositorio).</li>
    <li>Cuando ambas claves estén, el botón INICIAR COMPRA de la tienda pasa a redirigir a Mercado Pago.</li>
  </ol></div>
  <form id="paymentForm" class="form-grid" style="margin-top:18px"><label>Modo<select name="mode"><option value="test" ${p.mode!=='production'?'selected':''}>Prueba (sandbox)</option><option value="production" ${p.mode==='production'?'selected':''}>Producción</option></select></label><label>Public Key de Mercado Pago<input name="publicKey" value="${p.publicKey||''}" placeholder="APP_USR-... o TEST-..."></label><button class="primary wide">GUARDAR CONFIGURACIÓN</button></form>
  <p style="font-size:10px;color:#888;margin-top:12px">Estado actual del backend: <b>${p.publicKey?'Public Key cargada':'Public Key pendiente'}</b> · El Access Token se gestiona como secreto cifrado fuera de este panel.</p>
  </section>`;
  $('#paymentForm').onsubmit=async e=>{
    e.preventDefault();
    const client=getClient();
    const value=Object.fromEntries(new FormData(e.target));
    const {error}=await client.from('store_settings').upsert({key:'payments',value,updated_at:new Date().toISOString()},{onConflict:'key'});
    if(error){await dvAlert(error.message);return;}
    await loadAll(); toast('Configuración guardada');
  };
}

// ---------- SHIPPING ----------
function shipping(){
  const s=state.shipping;
  $('#content').innerHTML=`<section class="panel"><div class="panel-head"><h3>Opciones de entrega</h3></div><form id="shippingForm" class="form-grid"><label><span><input name="pickup" type="checkbox" ${s.pickup!==false?'checked':''}> Retiro coordinado</span></label><label><span><input name="local" type="checkbox" ${s.local?'checked':''}> Envío local</span></label><label>Costo local<input name="localPrice" type="number" min="0" value="${s.localPrice||0}"></label><label><span><input name="national" type="checkbox" ${s.national?'checked':''}> Envío nacional</span></label><label>Costo nacional<input name="nationalPrice" type="number" min="0" value="${s.nationalPrice||0}"></label><label>Envío gratis desde<input name="freeFrom" type="number" min="0" value="${s.freeFrom||0}"></label><label class="wide">Mensaje de entrega<textarea name="message">${s.message||''}</textarea></label><button class="primary wide">GUARDAR ENVÍOS</button></form></section>`;
  $('#shippingForm').onsubmit=async e=>{
    e.preventDefault();
    const f=e.target;
    const client=getClient();
    const value={
      pickup:f.pickup.checked, local:f.local.checked, national:f.national.checked,
      localPrice:Number(f.localPrice.value)||0, nationalPrice:Number(f.nationalPrice.value)||0,
      freeFrom:Number(f.freeFrom.value)||0, message:f.message.value
    };
    const {error}=await client.from('store_settings').upsert({key:'shipping',value,updated_at:new Date().toISOString()},{onConflict:'key'});
    if(error){await dvAlert(error.message);return;}
    await loadAll(); toast('Envíos guardados');
  };
}

bindDvPopup();
initAuth();
