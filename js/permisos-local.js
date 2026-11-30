import {localCatalogRequest} from './usuarios-api.js';
export let permissionsEnabled=false;
export let permissionState='idle';
let context=null,epoch=0;
let contextEpoch=0,pendingContext=null;
const photos=new Map();
let observer;
export async function refreshPermissionContext(expectedUserId){
  if(pendingContext)return pendingContext;
  const current=++contextEpoch;
  permissionState='loading';context=null;
  const task=(async()=>{
    try{
      const mode=await localCatalogRequest('/api/permisos/estado',{publicRequest:true});
      if(current!==contextEpoch)return null;
      if(typeof mode.enabled!=='boolean')throw Error('INVALID_PERMISSION_MODE');
      permissionsEnabled=mode.enabled;
      const next=permissionsEnabled?await localCatalogRequest('/api/permisos'):null;
      if(current!==contextEpoch)return null;
      if(permissionsEnabled&&(!next||typeof next.user_id!=='string'||!Array.isArray(next.permissions)))throw Error('INVALID_PERMISSION_CONTEXT');
      if(permissionsEnabled&&expectedUserId&&next.user_id!==expectedUserId)throw Error('PERMISSION_USER_MISMATCH');
      context=next;permissionState='ready';return context;
    }catch(error){
      if(current!==contextEpoch)return null;
      context=null;permissionState='error';throw error;
    }
  })();
  pendingContext=task;
  try{return await task;}finally{if(current===contextEpoch)pendingContext=null;}
}
export const permissionContextReady=userId=>permissionState==='ready'&&(!permissionsEnabled||context?.user_id===userId);
export const canPermission=code=>permissionState==='ready'&&(!permissionsEnabled || context?.permissions?.some(item=>item.code===code&&item.effective===true&&item.implemented===true)===true);
export async function refreshChangedPermissions(){
  if(permissionState!=='ready'||!permissionsEnabled||!context)return false;
  const previous=context,current=contextEpoch;
  let latest;
  try{latest=await localCatalogRequest('/api/permisos');}
  catch(error){if(current===contextEpoch&&context===previous){context=null;permissionState='error';}throw error;}
  if(context!==previous)return false;
  if(latest?.user_id!==previous.user_id||!Array.isArray(latest?.permissions)){context=null;permissionState='error';throw Error('INVALID_PERMISSION_CONTEXT');}
  const changed=JSON.stringify(previous.permissions)!==JSON.stringify(latest.permissions);
  context=latest;return changed;
}
export function clearPermissionMedia(){
  epoch++;contextEpoch++;pendingContext=null;permissionState='idle';observer?.disconnect();for(const url of photos.values())URL.revokeObjectURL(url);photos.clear();context=null;
}
export function hydrateProtectedPhotos(){
  if(!permissionsEnabled)return;
  const current=epoch;
  const load=async image=>{
    const code=image.dataset.protectedCode;
    try{
      let url=photos.get(code);
      if(!url){const blob=await localCatalogRequest('/api/fotos/'+code+(image.dataset.photoScope==='manage'?'?scope=manage':''),{image:true});if(current!==epoch)return;url=URL.createObjectURL(blob);photos.set(code,url);}
      if(current===epoch&&image.isConnected)image.src=url;
    }catch{if(image.isConnected){image.hidden=true;image.parentElement.querySelector('.placeholder').hidden=false;}}
  };
  observer?.disconnect();
  if(typeof IntersectionObserver==='undefined'){document.querySelectorAll('img[data-protected-code]').forEach(image=>{void load(image);});return;}
  observer=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){observer.unobserve(entry.target);void load(entry.target);}},{rootMargin:'150px'});
  document.querySelectorAll('img[data-protected-code]').forEach(image=>observer.observe(image));
}
