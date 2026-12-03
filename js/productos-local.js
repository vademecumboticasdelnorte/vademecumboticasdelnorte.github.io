import {localCatalogRequest,usersErrorText,UsersApiError} from './usuarios-api.js';
import {canPermission,refreshPermissionContext,hydrateProtectedPhotos,permissionContextReady} from './permisos-local.js';
import {searchCatalog} from './catalogo.js';
import {ARTICLE_PERMISSIONS,canReadPhoto,canManagePhoto,photoScope,formSignature,changedForm} from './articulos-policy.js';
export let catalogManagementReady=false;
export let productManagementState='idle',productManagementError='';
let getProfile,root,dialog,owner=null,epoch=0,products=[],labs=[],tab='products',busy=false,previews=[],previewEpoch=0;
let pendingLoad=null,pendingOwner=null;
const permissions=ARTICLE_PERMISSIONS;
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const admin=()=>getProfile?.()?.rol==='administrador'&&permissionContextReady(getProfile?.()?.id)&&canPermission('users.manage')&&canPermission('permissions.manage');
export const canAccessProductManagement=()=>Boolean(getProfile?.())&&permissionContextReady(getProfile?.()?.id)&&(admin()||permissions.some(code=>canPermission(code)));
const hasManagementPermission=()=>catalogManagementReady&&canAccessProductManagement();
export const canManageProducts=()=>productManagementState==='ready'&&hasManagementPermission();
const photoManager=()=>canManagePhoto(canPermission);
const labCreator=()=>admin()||canPermission('laboratory.create');
const status=text=>{const target=root?.querySelector('#catalog-management-status');if(target)target.textContent=text;};
const request=(action,body)=>localCatalogRequest('/api/catalogo/acciones/'+action,{method:'POST',body});
const changed=(detail={})=>window.dispatchEvent(new CustomEvent('vbn-catalog-changed',{detail:{...detail,userId:owner}}));
const stillAllowed=id=>id===owner&&id===getProfile?.()?.id&&canManageProducts();
function cleanup(){previewEpoch++;for(const draft of previews)if(draft.url)URL.revokeObjectURL(draft.url);previews=[];}
let initialForm=null,uncertain=false;
function dirty(){const form=dialog.querySelector('form');return uncertain||Boolean(form&&initialForm!==null&&changedForm(form,initialForm))||Boolean(dialog.querySelector('#catalog-inline-lab-name')?.value)||previews.some(p=>p.status==='preview'||p.status==='unknown');}
function close(force=false){if(!busy&&(force||!dirty()||confirm(uncertain?'La operación sigue sin confirmar. Conserva su identificador antes de cerrar. ¿Cerrar?':'Hay cambios sin guardar. ¿Descartarlos y cerrar?'))){dialog.close();dialog.replaceChildren();cleanup();initialForm=null;uncertain=false;}}
function markForm(){const form=dialog.querySelector('form');initialForm=form?formSignature(form):null;}
function open(title,html){
 if(busy||!canManageProducts())return false;
 if(dialog.open&&dirty()&&!confirm('Hay cambios sin guardar. ¿Descartarlos?'))return false;
 initialForm=null;uncertain=false;
 cleanup();dialog.innerHTML='<div class="users-modal-heading"><h2>'+esc(title)+'</h2><button type="button" class="users-secondary" data-product-close>Cerrar</button></div>'+html;
 dialog.querySelectorAll('[data-product-close]').forEach(button=>button.onclick=()=>close());
 if(!dialog.open)dialog.showModal();return true;
}
export function initializeProductManagement(profileGetter){
 getProfile=profileGetter;root=document.querySelector('#administracion');
 dialog=document.createElement('dialog');dialog.className='users-dialog catalog-dialog';document.body.append(dialog);
 dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
 dialog.addEventListener('close',()=>{if(!dialog.open&&!busy){dialog.replaceChildren();cleanup();}});
}
export function resetProductManagement(){
 epoch++;owner=null;pendingLoad=null;pendingOwner=null;products=[];labs=[];tab='products';
 catalogManagementReady=false;productManagementState='idle';productManagementError='';
 if(dialog?.open)dialog.close();dialog?.replaceChildren();cleanup();initialForm=null;uncertain=false;busy=false;
 root?.replaceChildren();
}
export function applyProductManagementChange(detail){
 if(owner!==getProfile?.()?.id||productManagementState!=='ready')return;
 for(const product of [...(detail.products||[]),...(detail.product?[detail.product]:[])]){
  if(!product||typeof product.codigo!=='string')continue;
  const index=products.findIndex(p=>p.codigo===product.codigo);
  if(product.activo===false&&!admin()){if(index>=0)products.splice(index,1);continue;}
  if(index<0)products.push(product);else products[index]=product;
 }
 if(detail.laboratory){const i=labs.findIndex(l=>l.id===detail.laboratory.id);if(i<0)labs.push(detail.laboratory);else labs[i]=detail.laboratory;labs.sort((a,b)=>a.nombre.localeCompare(b.nombre,'es'));}
 render();
}
export async function refreshProductManagement({permissionsValidated=false,force=false}={}){
 const id=getProfile?.()?.id??null;
 if(id&&pendingLoad&&pendingOwner===id)return pendingLoad;
 if(!force&&id===owner&&productManagementState==='ready'&&permissionContextReady(id))return;
 const task=loadProductManagement(permissionsValidated);
 pendingLoad=task;pendingOwner=id;
 try{return await task;}finally{if(pendingLoad===task){pendingLoad=null;pendingOwner=null;}}
}
async function loadProductManagement(permissionsValidated){
 const id=getProfile?.()?.id??null,current=++epoch;
 if(owner!==id){owner=id;products=[];labs=[];root.replaceChildren();if(dialog.open){dialog.close();dialog.replaceChildren();cleanup();}}
 if(!id){catalogManagementReady=false;productManagementState='idle';productManagementError='';return;}
 productManagementState='loading';productManagementError='';
 try{
  if(!permissionsValidated||!permissionContextReady(id))await refreshPermissionContext(id);
  if(current!==epoch||getProfile?.()?.id!==id)return;
  if(!canAccessProductManagement()){productManagementState='denied';return;}
  const [mode,data,branches]=await Promise.all([localCatalogRequest('/api/catalogo/estado',{publicRequest:true}),localCatalogRequest('/api/catalogo/gestion'),localCatalogRequest('/api/laboratorios')]);
  if(current!==epoch||getProfile?.()?.id!==id)return;
  catalogManagementReady=mode.enabled===true;
  if(!catalogManagementReady){productManagementState='disabled';return;}
  if(current!==epoch||getProfile?.()?.id!==id)return;
  if(!hasManagementPermission()){productManagementState='denied';if(dialog.open){dialog.close();dialog.replaceChildren();cleanup();}return;}
  if(current!==epoch||getProfile?.()?.id!==id)return;
  if(!hasManagementPermission()){productManagementState='denied';return;}
  if(!Array.isArray(data.products)||!Array.isArray(branches))throw Error('INVALID_CATALOG');
  products=data.products;labs=branches;productManagementState='ready';
  ensureLayout();render();
  const editing=dialog.querySelector('#catalog-product-form');
  if(editing&&!canPermission(editing.dataset.permission)){dialog.close();dialog.replaceChildren();cleanup();}
  else if(previews.length&&!busy)renderPreviews();
 }catch(error){if(current===epoch){productManagementState='error';productManagementError=usersErrorText(error);status(productManagementError);}}
}
function ensureLayout(){
 if(root.querySelector('#catalog-management-status'))return;
 root.innerHTML='<div class="heading-row"><div><p class="eyebrow">GESTIÓN DEL CATÁLOGO</p><h1 id="admin-title">Artículos</h1><p class="subtitle">Administra productos y fotografías según tus permisos.</p></div><button id="catalog-new">Agregar producto</button></div>'+
 '<div class="catalog-tabs" role="group" aria-label="Apartados de gestión"><button data-tab="products">Productos</button><button data-tab="photos">Fotografías</button></div>'+
 '<div class="catalog-stats" id="catalog-stats"></div><div class="panel"><div class="catalog-toolbar">'+
 '<label>Buscar<input id="catalog-manage-search" type="search" placeholder="Código, nombre, concentración o laboratorio"></label>'+
 '<label>Laboratorio<select id="catalog-manage-lab"><option value="">Todos</option></select></label>'+
 '<label>Estado<select id="catalog-manage-active"><option value="">Todos</option><option value="true">Activos</option><option value="false">Desactivados</option></select></label>'+
 '<label>Fotografía<select id="catalog-manage-photo"><option value="">Todas</option><option value="with">Con fotografía</option><option value="without">Sin fotografía</option></select></label></div>'+
 '<div class="catalog-toolbar"><button type="button" id="catalog-add-lab">Agregar laboratorio</button><button type="button" id="catalog-manage-refresh" class="users-secondary">Actualizar</button></div>'+
 '<p id="catalog-management-status" role="status" aria-live="polite"></p><div class="table-scroll"><table><thead><tr><th>Fotografía</th><th>Código</th><th>Producto</th><th>Laboratorio</th><th>Estado</th><th>Acciones</th></tr></thead><tbody id="admin-products"></tbody></table></div></div>';
 root.querySelectorAll('[data-tab]').forEach(button=>button.onclick=()=>{tab=button.dataset.tab;render();});
 for(const id of ['catalog-manage-search','catalog-manage-lab','catalog-manage-active','catalog-manage-photo'])root.querySelector('#'+id).addEventListener(id.endsWith('search')?'input':'change',render);
 root.querySelector('#catalog-new').onclick=()=>editor();
 root.querySelector('#catalog-add-lab').onclick=addLab;
 root.querySelector('#catalog-manage-refresh').onclick=()=>{void refreshProductManagement({force:true});};
 root.querySelector('#admin-products').onclick=event=>{
  const button=event.target.closest('button[data-catalog-action]'),product=products.find(p=>p.codigo===button?.dataset.code);
  if(!product||!canManageProducts())return;
  if(button.dataset.catalogAction==='edit')editor(product);
  else if(button.dataset.catalogAction==='photo')pickPhotos(product);
  else if(button.dataset.catalogAction==='unlink')void unlinkPhoto(product);
  else void state(product,button.dataset.catalogAction);
 };
}
function render(){
 if(!canManageProducts())return;
 const labFilter=root.querySelector('#catalog-manage-lab'),selected=labFilter.value;
 labFilter.innerHTML='<option value="">Todos</option>'+labs.map(l=>'<option value="'+esc(l.id)+'">'+esc(l.nombre)+'</option>').join('');labFilter.value=selected;
 root.querySelector('#catalog-new').hidden=!canPermission('product.create');
 root.querySelector('#catalog-add-lab').hidden=!labCreator();
 root.querySelector('[data-tab="photos"]').hidden=!photoManager();
 if(tab==='photos'&&!photoManager())tab='products';
 root.querySelectorAll('[data-tab]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.tab===tab)));
 const withPhoto=products.filter(p=>p.foto).length;
 root.querySelector('#catalog-stats').textContent=products.length+' productos · '+withPhoto+' con fotografía · '+(products.length-withPhoto)+' fotografías pendientes';
 const query=root.querySelector('#catalog-manage-search').value,active=root.querySelector('#catalog-manage-active').value,photo=root.querySelector('#catalog-manage-photo').value;
 const list=searchCatalog(products,query).filter(p=>(!selected||p.laboratorio_id===selected)&&(!active||String(p.activo)===active)&&(!photo||(photo==='with')===Boolean(p.foto)));
 root.querySelector('#admin-products').innerHTML=list.map(p=>{
  const button=(action,label)=>'<button type="button" class="users-secondary" data-catalog-action="'+action+'" data-code="'+esc(p.codigo)+'">'+label+'</button>';
  const actions=[];
  if(p.activo&&canPermission('product.read'))actions.push('<a class="users-secondary catalog-detail-link" href="#ficha/'+esc(p.codigo)+'">Ver ficha</a>');
  if(tab==='products'){
   if(canPermission('product.update'))actions.push(button('edit','Editar'));
   if(p.activo&&canPermission('product.deactivate'))actions.push(button('deactivate','Desactivar'));
   if(!p.activo&&admin())actions.push(button('reactivate','Reactivar'));
  }
  if(p.activo&&(p.foto?canPermission('product.photo.replace')||canPermission('product.photo.unlink'):canPermission('product.photo.upload')))actions.push(button('photo',p.foto?'Administrar foto':'Cargar foto'));
  const preview=p.foto&&(canReadPhoto(canPermission)||photoManager())?'<img class="product-photo catalog-thumb" data-protected-code="'+esc(p.codigo)+'" data-photo-scope="'+photoScope(p,canPermission)+'" src="img/producto-sin-fotografia.svg" alt="Fotografía '+esc(p.codigo)+'" loading="lazy"><div class="placeholder" hidden>Fotografía no disponible</div>':'<img class="catalog-thumb" src="img/producto-sin-fotografia.svg" alt="Sin fotografía">';
  return '<tr><td><div class="catalog-thumb-wrap">'+preview+'</div></td><td>'+esc(p.codigo)+'</td><td>'+esc(p.producto||'Sin nombre original')+(p.estado_cruce==='Revisar nombre'?'<br><span class="tag">REVISAR NOMBRE · ORIGINAL CONSERVADO</span>':'')+'</td><td>'+esc(p.laboratorio)+'</td><td>'+(p.activo?'Activo':'Desactivado')+'<br><small>'+(p.foto?'Con foto':'Sin foto')+'</small></td><td><div class="catalog-actions">'+actions.join('')+'</div></td></tr>';
 }).join('')||'<tr><td colspan="6">No hay productos con estos filtros.</td></tr>';
 hydrateProtectedPhotos();
}
function editor(product){
 if(!canManageProducts()||!canPermission(product?'product.update':'product.create'))return;
 const field=(key,label,max,required=false)=>'<label>'+label+'<input name="'+key+'" maxlength="'+max+'" value="'+esc(product?.[key])+'" '+(required?'required':'')+'></label>';
 if(!open(product?'Editar producto '+product.codigo:'Agregar producto','<form id="catalog-product-form" class="catalog-form">'+
 '<label>Código de ocho dígitos<input name="codigo" pattern="[0-9]{8}" inputmode="numeric" minlength="8" maxlength="8" value="'+esc(product?.codigo)+'" '+(product?'readonly':'required')+'></label>'+
 field('producto','Nombre del producto',500,true)+field('principio_activo','Principio activo',1000)+field('grupo','Grupo',160)+
 '<label>Laboratorio<select name="laboratorio_id" required><option value="">Selecciona</option>'+labs.map(l=>'<option value="'+esc(l.id)+'" '+(product?.laboratorio_id===l.id?'selected':'')+'>'+esc(l.nombre)+'</option>').join('')+'</select></label>'+
 (labCreator()?'<div class="catalog-inline-lab"><button type="button" id="catalog-inline-lab-open" class="users-secondary">Agregar laboratorio sin salir</button><div id="catalog-inline-lab" hidden><label>Nombre del nuevo laboratorio<input id="catalog-inline-lab-name" maxlength="160"></label><button type="button" id="catalog-inline-lab-save">Guardar laboratorio</button><p role="status"></p></div></div>':'')+
 '<p class="muted">El código no podrá cambiarse. Los datos originales y el estado de revisión se conservan.</p><p id="catalog-dialog-status" role="alert"></p><button type="submit">Guardar producto</button></form>'))return;
 const form=dialog.querySelector('form'),id=owner,requestId=crypto.randomUUID();
 form.dataset.permission=product?'product.update':'product.create';
 markForm();
 if(labCreator()){
  const box=form.querySelector('#catalog-inline-lab'),input=form.querySelector('#catalog-inline-lab-name'),save=form.querySelector('#catalog-inline-lab-save');
  form.querySelector('#catalog-inline-lab-open').onclick=()=>{box.hidden=!box.hidden;if(!box.hidden)input.focus();};
  let labRequestId=crypto.randomUUID();
  save.onclick=async()=>{
   if(busy||uncertain||!stillAllowed(id)||!labCreator())return;
   if(!input.value.trim()){box.querySelector('[role="status"]').textContent='Escribe el nombre del laboratorio.';return;}
   busy=true;save.disabled=true;input.disabled=true;
   const done=result=>{if(!stillAllowed(id)||!labCreator())return;if(!result?.id||typeof result.nombre!=='string')throw new UsersApiError('RESULT_NOT_CONFIRMED');
    if(!labs.some(l=>l.id===result.id))labs.push(result);labs.sort((a,b)=>a.nombre.localeCompare(b.nombre,'es'));
    const option=new Option(result.nombre,result.id);form.elements.laboratorio_id.add(option);form.elements.laboratorio_id.value=result.id;
    box.querySelector('[role="status"]').textContent='Laboratorio guardado y seleccionado. Los datos del producto se conservan.';input.value='';input.disabled=false;save.disabled=false;form.querySelector('[type="submit"]').disabled=false;labRequestId=crypto.randomUUID();changed({laboratory:result});};
   try{done(await request('lab_create',{request_id:labRequestId,nombre:input.value}));}
   catch(error){box.querySelector('[role="status"]').textContent=usersErrorText(error);if(error.code==='RESULT_NOT_CONFIRMED'){offerCheck(box,labRequestId,done);form.querySelector('[type="submit"]').disabled=true;}else{save.disabled=false;input.disabled=false;}}
   finally{busy=false;}
  };
 }
 form.onsubmit=async event=>{
  event.preventDefault();if(busy||uncertain||!stillAllowed(id)||!canPermission(form.dataset.permission))return;busy=true;
  const button=form.querySelector('[type="submit"]');button.disabled=true;
  const fields=Object.fromEntries(new FormData(form));const body={...fields,request_id:requestId,...(product?{expected_revision:product.revision}:{})};
  const done=result=>{if(!stillAllowed(id))return;if(result?.codigo!==fields.codigo)throw new UsersApiError('RESULT_NOT_CONFIRMED');busy=false;close(true);status('Producto '+fields.codigo+' guardado correctamente.');changed({product:result});};
  try{done(await request(product?'edit':'create',body));}
  catch(error){if(stillAllowed(id))form.querySelector('#catalog-dialog-status').textContent=usersErrorText(error)+' Operación: '+requestId;if(error.code==='RESULT_NOT_CONFIRMED')offerCheck(form,requestId,done);else if(error.code!=='CATALOG_CONFLICT')button.disabled=false;}
  finally{busy=false;}
 };
}
async function state(product,action){
 if(!['deactivate','reactivate'].includes(action)||!canManageProducts()||(action==='reactivate'?!admin():!canPermission('product.deactivate')))return;
 if(!confirm((action==='deactivate'?'Desactivar ':'Reactivar ')+product.codigo+' — '+(product.producto||'Sin nombre')+'?'))return;
 await executeState(product,action);
}
function offerCheck(container,requestId,done){
 uncertain=true;
 const id=owner,locked=[...container.querySelectorAll('input,select,button[type="submit"]')].map(control=>[control,control.disabled]);
 locked.forEach(([control])=>{control.disabled=true;});
 const p=document.createElement('p');p.className='catalog-operation';p.textContent='Resultado sin confirmar. Operación: '+requestId+' ';
 const button=document.createElement('button');button.type='button';button.textContent='Comprobar resultado';p.append(button);container.append(p);
 button.onclick=async()=>{if(busy||!stillAllowed(id))return;button.disabled=true;
  try{const result=await request('operation',{request_id:requestId});if(!stillAllowed(id))return;
   if(result.complete===true&&result.result){locked.forEach(([control,disabled])=>{control.disabled=disabled;});try{await done(result.result);uncertain=false;p.remove();}catch(error){uncertain=true;locked.forEach(([control])=>{control.disabled=true;});throw error;}}
   else p.firstChild.textContent='La operación sigue pendiente. No vuelvas a enviarla. '+requestId+' ';
  }catch(error){p.firstChild.textContent=usersErrorText(error)+' Operación: '+requestId+' ';}
  finally{button.disabled=false;}
 };
}
async function executeState(product,action){
 if(busy)return;busy=true;const id=owner,requestId=crypto.randomUUID();
 const done=result=>{if(!stillAllowed(id))return;if(result?.codigo!==product.codigo)throw new UsersApiError('RESULT_NOT_CONFIRMED');status(action==='photo_unlink'?'Fotografía desvinculada. El archivo original se conserva.':'Estado guardado correctamente.');changed({product:result});};
 try{done(await request(action,{request_id:requestId,codigo:product.codigo,expected_revision:product.revision}));}
 catch(error){status(usersErrorText(error));if(error.code==='RESULT_NOT_CONFIRMED'){
  busy=false;if(open('Comprobar operación','<p>No repitas la operación sobre '+esc(product.codigo)+' — '+esc(product.producto)+'.</p>'))offerCheck(dialog,requestId,result=>{close(true);done(result);});
 }}finally{busy=false;}
}
async function unlinkPhoto(product){
 if(!canManageProducts()||!canPermission('product.photo.unlink')||!product.activo||!product.foto)return;
 if(!confirm('Desvincular la fotografía de '+product.codigo+' — '+product.producto+'? El archivo no se eliminará.'))return;
 close(true);await executeState(product,'photo_unlink');
}
function addLab(){
 if(!labCreator()||!canManageProducts())return;
 if(!open('Agregar laboratorio','<form><label>Nombre exacto<input name="nombre" maxlength="160" required></label><p role="alert"></p><button type="submit">Guardar laboratorio</button></form>'))return;
 const form=dialog.querySelector('form'),requestId=crypto.randomUUID(),id=owner;
 markForm();
 form.onsubmit=async event=>{event.preventDefault();if(busy||uncertain||!stillAllowed(id)||!labCreator())return;busy=true;const button=form.querySelector('button');button.disabled=true;
 const done=result=>{if(!stillAllowed(id))return;if(!result?.id||typeof result.nombre!=='string')throw new UsersApiError('RESULT_NOT_CONFIRMED');busy=false;close(true);status('Laboratorio '+result.nombre+' guardado.');changed({laboratory:result});};
 try{done(await request('lab_create',{request_id:requestId,nombre:form.elements.nombre.value}));}
 catch(error){form.querySelector('[role="alert"]').textContent=usersErrorText(error);if(error.code==='RESULT_NOT_CONFIRMED')offerCheck(form,requestId,done);else button.disabled=false;}finally{busy=false;}};
}
function pickPhotos(product){
 if(!product||!product.activo||!canManageProducts()||!photoManager())return;
 const upload=canPermission(product.foto?'product.photo.replace':'product.photo.upload');
 if(!open('Fotografía del producto','<section class="catalog-photo-context"><dl><dt>Código interno</dt><dd>'+esc(product.codigo)+'</dd><dt>Producto</dt><dd>'+esc(product.producto||'Sin nombre original')+'</dd><dt>Laboratorio</dt><dd>'+esc(product.laboratorio)+'</dd></dl><h3>Fotografía actual</h3><div class="catalog-current-photo">'+
 (product.foto?'<img class="product-photo" data-protected-code="'+esc(product.codigo)+'" data-photo-scope="'+photoScope(product,canPermission)+'" src="img/producto-sin-fotografia.svg" alt="Fotografía actual"><div class="placeholder" hidden>Fotografía no disponible</div>':'<img src="img/producto-sin-fotografia.svg" alt="Sin fotografía">')+'</div>'+
 (upload?'<label class="catalog-photo-picker">'+(product.foto?'Seleccionar fotografía de reemplazo':'Seleccionar fotografía')+'<input id="catalog-photo-file" type="file" accept=".jpg,.jpeg,.jfif,.png,.webp"></label>':'')+
 (product.foto&&canPermission('product.photo.unlink')?'<button type="button" id="catalog-unlink-photo" class="users-secondary">Desvincular fotografía</button>':'')+
 '<p class="muted">Una fotografía por producto. Nombre: '+esc(product.codigo)+'.jpg, .jpeg, .jfif, .png o .webp. Hasta 5 MB y 20 megapíxeles.</p></section><div id="catalog-photo-draft"></div>'))return;
 const input=dialog.querySelector('#catalog-photo-file');
 if(input)input.onchange=()=>{if(!busy&&!uncertain)void previewFiles([...input.files],product);};
 const unlink=dialog.querySelector('#catalog-unlink-photo');if(unlink)unlink.onclick=()=>{if(previews.some(p=>p.status==='preview')&&!confirm('Se descartará la fotografía nueva sin guardar. ¿Continuar?'))return;void unlinkPhoto(product);};
 hydrateProtectedPhotos();
}
async function previewFiles(files,selected){
 if(!canManageProducts()||!photoManager()||!selected||!files.length)return;
 if(files.length!==1){status('Selecciona una sola fotografía para este producto.');return;}
 cleanup();
 const id=owner,current=previewEpoch,duplicates=new Map();
 for(const file of files){const code=/^([0-9]{8})\.(jpg|jpeg|jfif|png|webp)$/i.exec(file.name)?.[1];if(code)duplicates.set(code,(duplicates.get(code)||0)+1);}
 for(const file of files){
  const draft={file,name:file.name,requestId:crypto.randomUUID(),status:'preview',confirmed:false};
  try{
   const code=/^([0-9]{8})\.(jpg|jpeg|jfif|png|webp)$/i.exec(file.name)?.[1];
   if(!code)throw Error('Nombre inválido: usa el código exacto de ocho dígitos.');
   if(duplicates.get(code)!==1)throw Error('Código duplicado dentro del lote.');
   const product=products.find(p=>p.codigo===code);
   if(!product||selected&&selected.codigo!==code)throw Error('Código inexistente o distinto del producto seleccionado.');
   if(!product.activo)throw Error('Producto desactivado.');
   if(!canPermission(product.foto?'product.photo.replace':'product.photo.upload'))throw Error('No tienes el permiso necesario.');
   if(!file.size||file.size>5000000)throw Error('Supera 5 MB o está vacío.');
   const head=new Uint8Array(await file.slice(0,12).arrayBuffer());
   const mime=head[0]===255&&head[1]===216?'image/jpeg':head[0]===137&&head[1]===80?'image/png':String.fromCharCode(...head.slice(0,4))==='RIFF'?'image/webp':null;
   if(!mime)throw Error('Formato no admitido.');
   const extension=file.name.split('.').at(-1).toLowerCase();
   if(mime==='image/jpeg'?!['jpg','jpeg','jfif'].includes(extension):extension!==mime.split('/')[1])throw Error('El contenido no coincide con la extensión del archivo.');
   const bitmap=await createImageBitmap(file);const pixels=bitmap.width*bitmap.height;bitmap.close();
   if(pixels>20000000)throw Error('Supera 20 megapíxeles para nuevas fotografías.');
   draft.product=product;draft.blob=new Blob([file],{type:mime});draft.url=URL.createObjectURL(draft.blob);
   draft.confirmed=!product.foto;
  }catch(error){draft.status='invalid';draft.message=error.message;}
  if(current!==previewEpoch||!stillAllowed(id)||!dialog.open){if(draft.url)URL.revokeObjectURL(draft.url);return;}
  previews.push(draft);
 }
 renderPreviews();
}
function renderPreviews(){
 for(const draft of previews)if(draft.status==='preview'&&draft.product&&!canPermission(draft.product.foto?'product.photo.replace':'product.photo.upload')){draft.status='failed';draft.message='El permiso cambió; esta fotografía no se cargará.';}
 const area=dialog.querySelector('#catalog-photo-draft');if(!area)return;area.innerHTML='<h3>Vista previa de la fotografía nueva</h3>'+
 '<div class="table-scroll"><table class="catalog-preview"><thead><tr><th>Vista previa</th><th>Archivo / código</th><th>Confirmación</th><th>Resultado</th></tr></thead><tbody>'+
 previews.map((p,i)=>'<tr><td>'+(p.url?'<img class="catalog-thumb" src="'+p.url+'" alt="Vista previa" loading="lazy">':'—')+'</td><td>'+esc(p.name)+'<br>'+esc(p.product?.codigo)+'</td><td>'+(p.status==='preview'&&p.product?.foto?'<label><input type="checkbox" data-replace="'+i+'" '+(p.confirmed?'checked':'')+'> Confirmo reemplazar la foto existente</label>':'')+'</td><td>'+esc(p.message||(p.status==='preview'?'Lista para guardar':p.status==='saved'?'Guardada':'No válida'))+(p.status==='unknown'?'<br><code>'+esc(p.requestId)+'</code><button type="button" data-check="'+i+'">Comprobar resultado</button>':'')+'</td></tr>').join('')+'</tbody></table></div><p role="status" id="catalog-upload-summary"></p><button type="button" id="catalog-upload-save">Guardar fotografía</button>';
 area.querySelectorAll('[data-replace]').forEach(input=>input.onchange=()=>{previews[Number(input.dataset.replace)].confirmed=input.checked;updateSave();});
 area.querySelectorAll('[data-check]').forEach(button=>button.onclick=async()=>{if(busy)return;button.disabled=true;const draft=previews[Number(button.dataset.check)];try{const result=await request('operation',{request_id:draft.requestId});if(result.complete===true){if(result.result?.codigo!==draft.product.codigo||!result.result?.foto)throw Error('INVALID_UPLOAD');draft.status='saved';close(true);status('Fotografía guardada; resultado confirmado.');changed({product:result.result});return;}draft.message='Sigue pendiente. No repitas la carga.';renderPreviews();}catch(error){draft.message=usersErrorText(error);renderPreviews();}});
 area.querySelector('#catalog-upload-save').onclick=()=>{void savePhotos();};updateSave();
}
function updateSave(){
 const ready=previews.filter(p=>p.status==='preview'),pending=ready.filter(p=>!p.confirmed).length;
 dialog.querySelector('#catalog-upload-summary').textContent=ready.length+' listas · '+pending+' reemplazos pendientes de confirmación · '+previews.filter(p=>p.status==='saved').length+' guardadas';
 dialog.querySelector('#catalog-upload-save').disabled=busy||!ready.length||pending>0;
}
async function savePhotos(){
 if(busy||!canManageProducts()||!photoManager())return;
 const list=previews.filter(p=>p.status==='preview');if(!list.length||list.some(p=>!p.confirmed))return;
 const replacements=list.filter(p=>p.product.foto).length;
 if(replacements&&!confirm('Se reemplazará la fotografía de '+list[0].product.codigo+' — '+list[0].product.producto+'. ¿Confirmas?'))return;
 busy=true;updateSave();const id=owner;let saved=0;const savedProducts=[];
 for(const draft of list){
  if(!stillAllowed(id))break;
  if(!canPermission(draft.product.foto?'product.photo.replace':'product.photo.upload')){draft.status='failed';draft.message='No tienes el permiso necesario.';break;}
 dialog.querySelector('#catalog-upload-summary').textContent='Guardando '+draft.name+'. No cierres esta ventana.';
  try{
   const result=await localCatalogRequest('/api/fotos/'+draft.product.codigo,{method:'POST',body:draft.blob,timeout:60000,headers:{'Content-Type':draft.blob.type,'x-vbn-filename':draft.name,'x-vbn-request':draft.requestId,'x-vbn-revision':String(draft.product.revision),'x-vbn-replace':String(draft.confirmed)}});
   if(result?.codigo!==draft.product.codigo||!result?.foto)throw new UsersApiError('RESULT_NOT_CONFIRMED');
   draft.status='saved';draft.message='Guardada correctamente.';saved++;savedProducts.push(result);
  }catch(error){draft.status=error.code==='RESULT_NOT_CONFIRMED'?'unknown':'failed';draft.message=usersErrorText(error);if(['PERMISSION_DENIED','UNAUTHENTICATED','CATALOG_NOT_READY'].includes(error.code))break;}
 }
 busy=false;if(saved&&stillAllowed(id)){close(true);status('Fotografía guardada correctamente.');changed({products:savedProducts});}
 else if(stillAllowed(id)&&dialog.open)renderPreviews();else cleanup();
}
