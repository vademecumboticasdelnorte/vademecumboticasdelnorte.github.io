'use strict';
import { profile, initializeAuth, authCallbackPending, authInitializing, technicalAccessAvailable,revalidateAccess } from './auth.js';
import { initializeTechnicalAccess, syncTechnicalAccess } from './acceso-tecnicos.js';
import {evaluationRequired,syncEvaluations} from './evaluaciones.js';

import { combineCatalog, searchCatalog, needsReview } from './catalogo.js';
import { initializeUsers, syncUsersAccess } from './usuarios-local.js';
import { permissionsEnabled, permissionState, permissionContextReady, refreshPermissionContext, canPermission, clearPermissionMedia, hydrateProtectedPhotos,refreshChangedPermissions,permissionSignature,invalidateProductPhoto } from './permisos-local.js';
import {localCatalogRequest,usersErrorText,clearSessionRequests,UsersApiError} from './usuarios-api.js';
import {initializeProductManagement,refreshProductManagement,canAccessProductManagement,catalogManagementReady,productManagementState,productManagementError,resetProductManagement,applyProductManagementChange} from './productos-local.js';

initializeUsers(() => !authInitializing && !authCallbackPending && profile?.rol === 'administrador'&&permissionContextReady(profile.id)&&canPermission('users.manage') ? profile.id : null);
initializeTechnicalAccess(technicalAccessAvailable);
initializeProductManagement(()=>!authInitializing&&!authCallbackPending?profile:null);

const grid = document.querySelector('#product-grid');
let products = [];
const details=new Map(),detailRequests=new Map(),detailVersions=new Map(),scrollPositions=new Map();
let activeRoute='',navigationRevision=0,lastDetailKey='';
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const displayValue = (value) => escapeHtml(value ?? 'No consignado en el archivo');
const productName = (product) => product.nombre || 'Sin nombre en el archivo';
const statusLabel = (product) => needsReview(product) ? 'REVISAR NOMBRE' : 'CATÁLOGO REAL';
const art = (product) => {
  const image = product.fotoDisponible !== false && typeof product.imagen === 'string' && /^img\/[a-zA-Z0-9_-]+\.(?:jpg|jpeg|jfif|png|webp)$/.test(product.imagen) ? product.imagen : null;
  return `<div class="product-art"><span class="demo-tag">${statusLabel(product)}</span>${image ? `<img class="product-photo" data-protected-code="${permissionsEnabled ? escapeHtml(product.codigo) : ''}" src="${permissionsEnabled ? 'img/producto-sin-fotografia.svg' : escapeHtml(image)}" alt="Fotografía del producto ${escapeHtml(product.codigo)}${product.nombre ? ` · ${escapeHtml(productName(product))}` : ''}" loading="lazy" decoding="async">` : ''}<div class="placeholder" role="img" aria-label="Imagen del producto pendiente" ${image ? 'hidden' : ''}><img class="generic-product-photo" src="img/producto-sin-fotografia.svg" alt="Producto sin fotografía disponible" loading="lazy" decoding="async"></div></div>`;
};

// Captura también errores de las imágenes insertadas al buscar o abrir fichas.
document.addEventListener('error', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLImageElement) || !target.classList.contains('product-photo')) return;
  const product = products.find((item) => item.imagen === target.getAttribute('src'));
  if (product) product.fotoDisponible = false;
  target.hidden = true;
  target.parentElement.querySelector('.placeholder').hidden = false;
}, true);

document.addEventListener('load', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLImageElement) || !target.classList.contains('product-photo')) return;
  const product = products.find((item) => item.imagen === target.getAttribute('src'));
  if (product) product.fotoDisponible = true;
}, true);

function renderCatalog() {
  if (!profile) return;
  if(permissionsEnabled&&!canPermission('catalog.read')){
    grid.innerHTML='<p class="empty-state">No tienes permiso para consultar el catálogo.</p>';
    document.querySelector('#result-count').textContent='0';return;
  }
  updateLaboratories();
  const query = document.querySelector('#search').value;
  const laboratory = document.querySelector('#laboratory-filter')?.value || '';
  const filtered = searchCatalog(products, query).filter(product => !laboratory || product.laboratorio === laboratory);
  grid.innerHTML = filtered.map((product) => `<article class="product-card"><a class="product-card-link" href="#ficha/${encodeURIComponent(product.codigo)}" aria-label="Ver ficha de ${escapeHtml(productName(product))}, código ${escapeHtml(product.codigo)}">${art(product)}<div class="card-body"><span class="product-code">${escapeHtml(product.codigo)}</span><h3>${escapeHtml(productName(product))}</h3><div class="product-meta"><p><span>Principio activo</span><strong>${displayValue(product.principioActivo)}</strong></p><p><span>Grupo</span><strong>${displayValue(product.grupo)}</strong></p><p><span>Laboratorio</span><strong>${displayValue(product.laboratorio)}</strong></p></div><div class="card-bottom"><span class="tag">${statusLabel(product)}</span><span class="text-link">Ver ficha <span aria-hidden="true">→</span></span></div></div></a></article>`).join('');
  document.querySelector('.count-badge').textContent = `${products.length} productos · ${products.filter(needsReview).length} por revisar`;
  document.querySelector('#result-count').textContent = String(filtered.length).padStart(2, '0');
  document.querySelector('#empty-state').hidden = filtered.length !== 0;
  hydrateProtectedPhotos();
}
let laboratoryOptions='';
function updateLaboratories(){
 const names=[...new Set(products.map(p=>p.laboratorio).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es'));
 const key=JSON.stringify(names),filter=document.querySelector('#laboratory-filter');
 if(filter&&key!==laboratoryOptions){const selected=filter.value;filter.innerHTML='<option value="">Todos los laboratorios</option>'+names.map(n=>`<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');if(names.includes(selected))filter.value=selected;laboratoryOptions=key;}
 const count=document.querySelector('#laboratory-count');if(count)count.textContent=names.length+' laboratorios';
}

async function renderDetail(code) {
  if (!profile) return;
  let product = products.find((item) => item.codigo === code);
  const detail = document.querySelector('#ficha');
  if(permissionsEnabled){
    const owner=profile.id,current=catalogRevision;
    if(!canPermission('product.read')){detail.innerHTML='<p class="empty-state">No tienes permiso para ver fichas de productos.</p>';return;}
    const version=detailVersions.get(code)||0,key=current+':'+code+':'+version;
    if(lastDetailKey===key)return;
    product=details.get(code)||product;
    if(!product){
      detail.innerHTML='<p class="muted">Consultando ficha…</p>';
      try{
        let pending=detailRequests.get(key);
        if(!pending){pending=localCatalogRequest('/api/productos/'+code);detailRequests.set(key,pending);}
        let data;try{data=await pending;}finally{if(detailRequests.get(key)===pending)detailRequests.delete(key);}
        if(profile?.id!==owner||catalogRevision!==current||(detailVersions.get(code)||0)!==version)return;
        if(data.product?.codigo!==code)throw Error('INVALID_PRODUCT');
        product=combineCatalog([data.product],data.photo?[data.photo]:[])[0];details.set(code,product);
      }catch(error){if(profile?.id===owner&&catalogRevision===current&&location.hash==='#ficha/'+encodeURIComponent(code))detail.textContent=usersErrorText(error);return;}
    }
    if(location.hash!=='#ficha/'+encodeURIComponent(code))return;
    lastDetailKey=key;
  }
  if (!product) {
    detail.innerHTML = '<a class="back-link" href="#catalogo">← Volver al catálogo</a><h1 id="detail-title">Producto no encontrado</h1><p class="muted">Selecciona uno de los productos del catálogo.</p>';
    return;
  }
  const fields = [['Código', product.codigo], ['Nombre', product.nombre], ['Principio activo', product.principioActivo], ['Grupo', product.grupo], ['Laboratorio', product.laboratorio], ['Estado del cruce', product.estado_cruce]];
  detail.innerHTML = `<a class="back-link" href="#catalogo">← Volver al catálogo</a><div class="detail-layout">${art(product)}<div><p class="eyebrow">FICHA DE PRODUCTO · ${statusLabel(product)}</p><h1 id="detail-title">${escapeHtml(productName(product))}</h1><p class="subtitle">${needsReview(product) ? 'Nombre marcado para revisión en el archivo original. Se conserva sin cambios.' : 'Datos originales del catálogo de Boticas del Norte.'}</p><dl class="detail-fields">${fields.map(([label, value]) => `<div><dt>${label}</dt><dd>${displayValue(value)}</dd></div>`).join('')}</dl></div></div><div class="section-grid"><section class="panel"><h2>Información farmacológica</h2><p class="muted">El archivo de origen no incluye indicaciones, dosis, contraindicaciones ni advertencias clínicas.</p><span class="tag">SIN CONTENIDO VALIDADO</span></section><section class="panel"><h2>Apoyo a la venta</h2><p class="muted">Pendiente de incorporar contenido revisado y aprobado. No se proporcionan recomendaciones ni argumentos de venta para esta vista previa.</p><span class="tag">PENDIENTE DE REVISIÓN</span></section></div>`;
  hydrateProtectedPhotos();
}

// Guardas de interfaz. Los datos reales requieren además autorización del servidor.
const routes = Object.freeze({
  acceso: {label: 'Inicio de sesión'},
  catalogo: {label: 'Catálogo'},
  ficha: {label: 'Ficha de producto'},
  administracion: {label: 'Artículos'},
  usuarios: {label: 'Usuarios'}
  ,evaluacion: {label:'Evaluación diaria'},'mis-evaluaciones':{label:'Mis evaluaciones'},examenes:{label:'Exámenes'}
});
let accessLoading=false,accessError='';

function navigate() {
  syncUsersAccess();
  document.querySelector('[data-nav="administracion"]').hidden=!canAccessProductManagement();
  // El SDK debe consumir los parámetros de autenticación antes de normalizar la ruta.
  if (authInitializing || authCallbackPending) return;
  const loading=document.querySelector('#auth-loading');
  const [requested, code] = location.hash.slice(1).split('/');
  let view = Object.hasOwn(routes, requested) ? requested : 'acceso';
  if (!profile && view !== 'acceso') view = 'acceso';
  if (view==='usuarios'&&profile?.rol!=='administrador')view='catalogo';
  if (profile && view === 'acceso') view = 'catalogo';
  if(view==='examenes'&&profile?.rol!=='administrador')view='catalogo';
  if(['evaluacion','mis-evaluaciones'].includes(view)&&profile?.rol!=='tecnico')view='catalogo';
  if(evaluationRequired(profile)&&!['evaluacion','mis-evaluaciones'].includes(view))view='evaluacion';
  syncEvaluations(profile,view,()=>{void revalidateAccess();});
  if(view==='administracion'&&!canAccessProductManagement()&&permissionContextReady(profile?.id))view='catalogo';
  if(view==='administracion'&&canAccessProductManagement()&&productManagementState==='idle')void refreshProductManagement({permissionsValidated:true}).then(navigate);
  const articlePending=view==='administracion'&&canAccessProductManagement()&&['idle','loading'].includes(productManagementState);
  const articleError=view==='administracion'&&(productManagementState==='error'||productManagementState==='disabled');
  const failed=Boolean(accessError)||permissionState==='error'||articleError;
  if(profile&&!['usuarios','evaluacion','mis-evaluaciones','examenes'].includes(view)&&(accessLoading||!permissionContextReady(profile.id)||articlePending||failed)){
    loading.hidden=false;
    loading.textContent=failed?(accessError||productManagementError||'No se pudieron validar los permisos de acceso. Recarga la página para volver a intentarlo.')
      :(view==='administracion'?'Validando permisos y cargando Artículos…':'Validando permisos y cargando el catálogo…');
    loading.setAttribute('aria-busy',String(!failed));
    document.body.classList.toggle('login-page',false);
    document.querySelectorAll('.view').forEach(section=>{section.hidden=true;});
    document.querySelector('#page-label').textContent=routes[view].label;
    document.title=`${routes[view].label} · VADEMECUM DIGITAL`;
    return; // Un permiso pendiente no cambia la ruta ni concede acceso.
  }
  loading.hidden=true;loading.removeAttribute('aria-busy');
  if (view !== requested) history.replaceState(null, '', `#${view}`);
  const nextRoute=view+(view==='ficha'?'/'+(code||''):'');
  if(nextRoute!==activeRoute){
    activeRoute=nextRoute;const stamp=++navigationRevision;
    requestAnimationFrame(()=>{if(stamp===navigationRevision)window.scrollTo(0,scrollPositions.get(nextRoute)||0);});
  }
  document.body.classList.toggle('login-page', view === 'acceso');
  document.querySelectorAll('.view').forEach((section) => { section.hidden = section.id !== view; });
  document.querySelectorAll('[data-nav]').forEach((link) => {
    const active = link.dataset.nav === (view === 'ficha' ? 'catalogo' : view);
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
  });
  const label = routes[view].label;
  document.querySelector('#page-label').textContent = label;
  document.title = `${label} · VADEMECUM DIGITAL`;
  if (view === 'administracion') renderAdminProducts();
  if (view === 'ficha') {
    let decoded = code;
    try { decoded = decodeURIComponent(code || ''); } catch { decoded = ''; }
    renderDetail(decoded);
  }
}

let catalogRevision = 0;
let catalogUserId = null;
let catalogRole = null;
let catalogPermissions='';
async function accessChanged() {
  syncTechnicalAccess();
  if (authInitializing) return;
  const userId = profile?.id ?? null;
  const role = profile?.rol ?? null;
  const signature=permissionSignature();
  if (userId === catalogUserId && role === catalogRole&&signature===catalogPermissions) {
    navigate();
    return;
  }
  catalogUserId = userId;
  catalogRole = role;
  catalogPermissions=signature;
  const current = ++catalogRevision;
  accessLoading=Boolean(profile);accessError='';
  products = [];
  clearSessionRequests();clearPermissionMedia({keepContext:Boolean(userId&&permissionContextReady(userId))});
  details.clear();detailRequests.clear();detailVersions.clear();lastDetailKey='';scrollPositions.clear();laboratoryOptions='';resetProductManagement();
  grid.replaceChildren();
  document.querySelector('#ficha').replaceChildren();
  document.querySelector('#admin-products')?.replaceChildren();
  document.querySelector('#search').value = '';
  const laboratoryFilter = document.querySelector('#laboratory-filter');
  if (laboratoryFilter) { laboratoryFilter.value = ''; laboratoryFilter.innerHTML = '<option value="">Todos los laboratorios</option>'; }
  navigate();
  if (!profile) {void refreshProductManagement();return;}
  try {
    if(!permissionContextReady(userId))await refreshPermissionContext(userId);
    catalogPermissions=permissionSignature();
    if(current!==catalogRevision||profile?.id!==userId)return;
    let loaded,photos;
    if(permissionsEnabled){
      if(canPermission('catalog.read')&&!evaluationRequired(profile)){const data=await localCatalogRequest('/api/catalogo');loaded=data.products;photos=data.photos;}
      else{loaded=[];photos=[];}
    }else{
      throw new UsersApiError('PERMISSIONS_NOT_READY');
    }
    if (current !== catalogRevision || !profile) return;
    products = combineCatalog(loaded, photos);
    const laboratories = [...new Set(products.map(product => product.laboratorio).filter(Boolean))].sort((a,b) => a.localeCompare(b,'es'));
    if (laboratoryFilter) laboratoryFilter.innerHTML = '<option value="">Todos los laboratorios</option>' + laboratories.map(name => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
    const laboratoryCount = document.querySelector('#laboratory-count');
    if (laboratoryCount) laboratoryCount.textContent = `${laboratories.length} laboratorios`;
    renderCatalog();
    renderAdminProducts();
  } catch(error) {
    if (current !== catalogRevision || !profile) return;
    accessError=usersErrorText(error);
    grid.textContent=accessError;
  } finally {
    if(current===catalogRevision){accessLoading=false;navigate();}
  }
}

function renderAdminProducts() {
  if(catalogManagementReady)return;
  const table=document.querySelector('#admin-products');if(!table)return;
  table.innerHTML = profile?.rol === 'administrador'
    ? products.map((product) => `<tr><td>${escapeHtml(product.codigo)}</td><td>${escapeHtml(productName(product))}<br><small class="muted">${statusLabel(product)}</small></td><td><span class="tag">${product.fotoDisponible === true ? 'FOTO LOCAL' : product.fotoDisponible === false ? 'PENDIENTE' : 'POR COMPROBAR'}</span></td><td><button disabled>Editar</button> <button disabled>Cargar imagen</button></td></tr>`).join('')
    : '';
}

// Un solo enlace por tarjeta: fotografía, texto y espacios comparten destino.
grid.addEventListener('click', (event) => {
  const link = event.target.closest('.product-card-link');
  if (!link || event.defaultPrevented || event.button !== 0
      || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  location.hash = link.getAttribute('href');
});
grid.addEventListener('keydown', (event) => {
  // Enter conserva el comportamiento nativo del enlace; Espacio también lo activa.
  const link = event.target.closest('.product-card-link');
  if (!link || event.key !== ' ') return;
  event.preventDefault();
  if (!event.repeat) link.click();
});
document.querySelector('#search').addEventListener('input', renderCatalog);
document.querySelector('#laboratory-filter')?.addEventListener('change', renderCatalog);
window.addEventListener('hashchange', () => {
  navigate();
});
function rememberScroll(){if(activeRoute)scrollPositions.set(activeRoute,window.scrollY);}
window.addEventListener('scroll',()=>{if(location.hash.slice(1)===activeRoute)rememberScroll();},{passive:true});
document.addEventListener('click',event=>{if(event.target.closest('a[href^="#"]'))rememberScroll();},true);
let foregroundCheck=null;
function refreshInBackground(){
 if(!profile||document.hidden||foregroundCheck)return foregroundCheck;
 foregroundCheck=revalidateAccess().finally(()=>{foregroundCheck=null;});return foregroundCheck;
}
window.addEventListener('focus',()=>{void refreshInBackground();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshInBackground();});
function clearPrivateData(){
 catalogRevision++;catalogUserId=null;catalogRole=null;catalogPermissions='';products=[];
 details.clear();detailRequests.clear();detailVersions.clear();lastDetailKey='';scrollPositions.clear();
 clearSessionRequests();clearPermissionMedia();resetProductManagement();grid.replaceChildren();document.querySelector('#ficha').replaceChildren();
 document.querySelector('#search').value='';const filter=document.querySelector('#laboratory-filter');if(filter){filter.innerHTML='<option value="">Todos los laboratorios</option>';filter.value='';}laboratoryOptions='';
}
window.addEventListener('vbn-authorization-denied',()=>{if(profile){clearPrivateData();void refreshInBackground();}});
let catalogRefresh=null;
async function refreshCatalogInBackground(){
 if(catalogRefresh||!profile)return catalogRefresh;
 const owner=profile.id,current=catalogRevision;
 catalogRefresh=(async()=>{
  const data=canPermission('catalog.read')?await localCatalogRequest('/api/catalogo'):{products:[],photos:[]};
  if(profile?.id!==owner||current!==catalogRevision)return;
  catalogRevision++;products=combineCatalog(data.products,data.photos);details.clear();lastDetailKey='';renderCatalog();
  if(productManagementState==='ready')await refreshProductManagement({permissionsValidated:true,force:true});
  navigate();
 })();
 try{await catalogRefresh;}catch(error){if(profile?.id===owner&&current===catalogRevision){clearPrivateData();accessError=usersErrorText(error);navigate();}}finally{catalogRefresh=null;}
}
window.addEventListener('vbn-catalog-changed',event=>{
 if(!profile)return;
 const detail=event.detail||{};if(detail.userId&&detail.userId!==profile.id)return;
 if(!detail.product&&!detail.products&&!detail.laboratory){void refreshCatalogInBackground();return;}
 catalogRevision++;
 for(const record of [...(detail.products||[]),...(detail.product?[detail.product]:[])]){
  if(typeof record?.codigo!=='string')continue;
  detailVersions.set(record.codigo,(detailVersions.get(record.codigo)||0)+1);details.delete(record.codigo);invalidateProductPhoto(record.codigo);
  const index=products.findIndex(p=>p.codigo===record.codigo);
  if(record.activo!==false&&canPermission('catalog.read')){
   const photo=record.foto?[{codigo:record.codigo,imagen:'img/'+record.codigo+'.'+(record.foto.extension||'jpg')}]:[];
   const product=combineCatalog([record],photo)[0];if(index<0)products.push(product);else products[index]=product;
  }else if(index>=0)products.splice(index,1);
 }
 applyProductManagementChange(detail);renderCatalog();navigate();
});
let checkingPermissions=false;
window.setInterval?.(async()=>{
  if(checkingPermissions||!permissionsEnabled||!profile||document.hidden)return;
  checkingPermissions=true;
  try{if(await refreshChangedPermissions()){catalogUserId=null;await accessChanged();}}
  catch(error){clearPrivateData();accessError=usersErrorText(error);navigate();}
  finally{checkingPermissions=false;}
},15000);
navigate();
void initializeAuth(() => { void accessChanged(); });
