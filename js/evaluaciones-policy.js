export const QUESTION_COLUMNS=['pregunta','categoria','alternativa_a','alternativa_b','alternativa_c','alternativa_d','correcta','fuente','activa'];
export const normalizedQuestion=value=>String(value??'').trim().replace(/\s+/gu,' ').toLocaleLowerCase('es');
export function validateQuestion(row){
 const errors=[];
 if(typeof row.prompt!=='string'||row.prompt.trim().length<5||row.prompt.length>1000)errors.push('Pregunta: entre 5 y 1000 caracteres.');
 if(typeof row.category!=='string'||!row.category.trim()||row.category.length>100)errors.push('Categoría requerida (máximo 100).');
 if(!Array.isArray(row.choices)||row.choices.length!==4||row.choices.some(v=>typeof v!=='string'||!v.trim()||v.length>500)||new Set(row.choices.map(normalizedQuestion)).size!==4)errors.push('Se requieren cuatro alternativas diferentes, de hasta 500 caracteres.');
 if(!Number.isInteger(row.correct)||row.correct<0||row.correct>3)errors.push('Selecciona una única alternativa correcta.');
 if(typeof row.source!=='string'||!row.source.trim()||row.source.length>1000)errors.push('Fuente requerida (máximo 1000).');
 if(typeof row.active!=='boolean')errors.push('Estado inválido.');
 return errors;
}
export function importQuestions(matrix,existing=[]){
 if(!Array.isArray(matrix)||matrix.length<2||matrix.length>1001)throw Error('El Excel debe contener entre 1 y 1000 preguntas.');
 const headers=matrix[0].map(normalizedQuestion);
 if(headers.length!==QUESTION_COLUMNS.length||headers.some((h,i)=>h!==QUESTION_COLUMNS[i]))throw Error('Usa las columnas y el orden de la plantilla.');
 const seen=new Set(existing.map(q=>normalizedQuestion(q.prompt)));
 return matrix.slice(1).map((cells,index)=>{
  const [prompt,category,a,b,c,d,answer,source,active]=cells.map(v=>String(v??'').trim());
  const row={prompt,category,choices:[a,b,c,d],correct:['A','B','C','D'].indexOf((answer||'').toUpperCase()),source,active:!['NO','FALSE','0'].includes((active||'SI').toUpperCase())};
  const errors=validateQuestion(row),key=normalizedQuestion(prompt);
  if(active&&!['SI','SÍ','TRUE','1','NO','FALSE','0'].includes(active.toUpperCase()))errors.push('Activa debe ser SI o NO.');
  const duplicate=seen.has(key);
  if(duplicate)errors.push('Pregunta duplicada en el banco o el archivo.');
  if(!errors.length)seen.add(key);return {line:index+2,row,errors,duplicate};
 });
}
export function remainingSeconds(attempt,serverNow,receivedAt,now){
 return Math.max(0,Math.ceil((Date.parse(attempt.expires_at)-Date.parse(serverNow)-(now-receivedAt))/1000));
}
export function summarizeResults(rows,key){
 const groups=new Map();
 for(const row of rows){if(row.finished_at==null||row.counts_for_average===false)continue;const id=key(row);const g=groups.get(id)||{name:id,total:0,count:0,passed:0};g.total+=row.score;g.count++;g.passed+=Number(row.score>=row.passing);groups.set(id,g);}
 return [...groups.values()].map(g=>({...g,average:g.total/g.count})).sort((a,b)=>b.average-a.average||b.count-a.count||a.name.localeCompare(b.name,'es'));
}
export function finishConfirmation(items){const answered=items.filter(q=>q.answer!==null&&q.answer!==undefined).length;return '¿Finalizar definitivamente el examen? Respondidas: '+answered+'. Pendientes: '+(items.length-answered)+'. Las pendientes valen cero. Después no podrás cambiar respuestas.';}
export const evaluationStatusLabel=status=>({PENDING:'Pendiente',IN_PROGRESS:'En curso',PASSED:'Aprobado',FAILED:'Desaprobado',AUTO_EXEMPT:'Exención automática',MANUAL_EXEMPT:'Exención manual',ADDITIONAL_PENDING:'Examen adicional pendiente'})[status]||'Estado no disponible';
export const evaluationKindLabel=row=>row.kind==='additional'?'Adicional':'Diaria';
export const averageLabel=row=>row.finished_at==null?'Pendiente':row.counts_for_average===false?'Histórica (no cuenta)':'Vigente para el promedio';
