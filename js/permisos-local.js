import {localCatalogRequest} from './usuarios-api.js';
export let permissionsEnabled=false;
export let permissionState='idle';
let context=null,epoch=0;
let contextEpoch=0,pendingContext=null,pendingOwner=null;
const photos=new Map(),pendingPhotos=new Map();
let observer;
export const permissionContextFor=userId=>permissionState==='ready'&&context?.user_id===userId?context:null;
export const permissionSignature=()=>context?JSON.stringify([context.user_id,context.rol,context.revision,context.permissions,context.evaluations]):'';
export async function refreshPermissionContext(expectedUserId,{loader,background=false}={}){
  if(pendingContext&&pendingOwner===expectedUserId)return pendingContext;
  const current=++contextEpoch;
  const retain=background&&permissionState==='ready'&&(!expectedUserId||context?.user_id===expectedUserId);
  if(!retain){permissionState='loading';context=null;}
  const task=(async()=>{
    try{
      let enabled=permissionsEnabled;
      if(loader)enabled=true;
      else if(!retain){
        const mode=await localCatalogRequest('/api/permisos/estado',{publicRequest:true});
        if(current!==contextEpoch)return null;
        if(typeof mode.enabled!=='boolean')throw Error('INVALID_PERMISSION_MODE');
        enabled=mode.enabled;
      }
      const next=enabled?await (loader?loader():localCatalogRequest('/api/permisos')):null;
      if(current!==contextEpoch)return null;
      if(enabled&&(!next||typeof next.user_id!=='string'||!Array.isArray(next.permissions)))throw Error('INVALID_PERMISSION_CONTEXT');
      if(enabled&&expectedUserId&&next.user_id!==expectedUserId)throw Error('PERMISSION_USER_MISMATCH');
      permissionsEnabled=enabled;context=next;permissionState='ready';return context;
    }catch(error){
      if(current!==contextEpoch)return null;
      context=null;permissionState='error';throw error;
    }
  })();
  pendingContext=task;pendingOwner=expectedUserId;
  try{return await task;}finally{if(current===contextEpoch){pendingContext=null;pendingOwner=null;}}
}
export const permissionContextReady=userId=>permissionState==='ready'&&(!permissionsEnabled||context?.user_id===userId);
export const canPermission=code=>permissionState==='ready'&&(!permissionsEnabled || context?.permissions?.some(item=>item.code===code&&item.effective===true&&item.implemented===true)===true);
export async function refreshChangedPermissions(){
  if(permissionState!=='ready'||!permissionsEnabled||!context)return false;
  const signature=permissionSignature(),owner=context.user_id;
  const latest=await refreshPermissionContext(owner,{background:true});
  return Boolean(latest&&latest.user_id===owner&&permissionSignature()!==signature);
}
export function clearPermissionMedia({keepContext=false}={}){
  epoch++;observer?.disconnect();for(const url of photos.values())URL.revokeObjectURL(url);photos.clear();pendingPhotos.clear();
  if(!keepContext){contextEpoch++;pendingContext=null;pendingOwner=null;permissionState='idle';context=null;}
}
export function invalidateProductPhoto(code){
  for(const [key,url] of photos)if(key.startsWith(code+':')){URL.revokeObjectURL(url);photos.delete(key);}
  for(const key of pendingPhotos.keys())if(key.startsWith(code+':'))pendingPhotos.delete(key);
}
export function hydrateProtectedPhotos(){
  if(!permissionsEnabled||permissionState!=='ready')return;
  const current=epoch;
  const load=async image=>{
    const code=image.dataset.protectedCode,scope=image.dataset.photoScope==='manage'?'manage':'catalog',key=code+':'+scope;
    if(!code)return;
    try{
      let url=photos.get(key);
      if(!url){
        let pending=pendingPhotos.get(key);
        if(!pending){
          pending=(async()=>{const blob=await localCatalogRequest('/api/fotos/'+code+(scope==='manage'?'?scope=manage':''),{image:true});if(current!==epoch||pendingPhotos.get(key)!==pending)return null;const objectURL=URL.createObjectURL(blob);photos.set(key,objectURL);return objectURL;})();
          pendingPhotos.set(key,pending);
        }
        try{url=await pending;}finally{if(pendingPhotos.get(key)===pending)pendingPhotos.delete(key);}
      }
      if(url&&current===epoch&&image.isConnected&&image.src!==url)image.src=url;
    }catch{if(current===epoch&&image.isConnected){image.hidden=true;const placeholder=image.parentElement.querySelector('.placeholder');if(placeholder)placeholder.hidden=false;}}
  };
  observer?.disconnect();
  if(typeof IntersectionObserver==='undefined'){document.querySelectorAll('img[data-protected-code]').forEach(image=>{void load(image);});return;}
  observer=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){observer.unobserve(entry.target);void load(entry.target);}},{rootMargin:'150px'});
  document.querySelectorAll('img[data-protected-code]').forEach(image=>observer.observe(image));
}
