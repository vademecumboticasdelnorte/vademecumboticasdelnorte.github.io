// Permisos efectivos recibidos del servidor; nunca sustituye la autorización SQL.
export const ARTICLE_PERMISSIONS=Object.freeze(['product.create','product.update','product.deactivate','product.photo.upload','product.photo.replace','product.photo.unlink','laboratory.create']);
export const canReadPhoto=can=>can('catalog.read')||can('product.read');
export const canManagePhoto=can=>['product.photo.upload','product.photo.replace','product.photo.unlink'].some(can);
export const photoScope=(product,can)=>product.activo&&canReadPhoto(can)?'catalog':'manage';
export const formSignature=form=>JSON.stringify([...new FormData(form)].filter(([name])=>!name.startsWith('_')));
export const changedForm=(form,initial)=>formSignature(form)!==initial;
