export const APPLICATION_ROLE_CODES=Object.freeze(['tecnico','compras','supervision','auditoria','contabilidad','marketing','administrador']);
const labels=['TÉCNICO','COMPRAS','SUPERVISIÓN','AUDITORÍA','CONTABILIDAD','MARKETING','ADMINISTRADOR'];
export const isApplicationRole=role=>APPLICATION_ROLE_CODES.includes(role);
export const roleLabel=role=>labels[APPLICATION_ROLE_CODES.indexOf(role)]||'Rol no reconocido';
export function permissionChanges(current,role){
  return current.map(item=>({label:item.label,before:item.configured===true,
    after:role.code==='administrador'||!item.admin_only&&role.defaults.includes(item.code)}));
}
