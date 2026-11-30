// GoTrue 2.198.0: mínimo en puntos de código Unicode; máximo técnico en bytes UTF-8.
export const PASSWORD_MIN_CHARACTERS=10;
export const PASSWORD_MAX_UTF8_BYTES=72;
export const PASSWORD_POLICY_MESSAGE='Usa al menos 10 caracteres, sin combinación obligatoria. El límite técnico es de 72 bytes UTF-8.';
export function passwordMeetsPolicy(value){
  return typeof value==='string'&&Array.from(value).length>=PASSWORD_MIN_CHARACTERS
    &&new TextEncoder().encode(value).length<=PASSWORD_MAX_UTF8_BYTES;
}
export function passwordAdvice(value){
  if(!passwordMeetsPolicy(value))return '';
  if(Array.from(value).length<10||/^[0-9]+$/.test(value)||new Set(Array.from(value)).size<=2)
    return 'Advertencia: esta contraseña puede ser fácil de adivinar. Puedes continuar; se recomienda una contraseña más larga y menos predecible.';
  return '';
}
