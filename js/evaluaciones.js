import {evaluationsRequest,usersErrorText} from './usuarios-api.js';
import {permissionContextFor} from './permisos-local.js';
import {QUESTION_COLUMNS,validateQuestion,importQuestions,remainingSeconds,summarizeResults,finishConfirmation,evaluationStatusLabel,evaluationKindLabel,averageLabel} from './evaluaciones-policy.js';
import {downloadWorkbook,readWorkbook} from './evaluaciones-excel.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let owner=null,role=null,epoch=0,route='',notify=()=>{},attempt=null,items=[],position=0,serverNow='',receivedAt=0;
let timer=null,pending=null,busy=false,questions=[],settings=null,reports=null,imported=[],refreshAfter=0,activeTab='reports';
const roots=()=>[document.querySelector('#evaluacion'),document.querySelector('#mis-evaluaciones'),document.querySelector('#examenes')];
const finalFeatures=()=>permissionContextFor(owner)?.evaluations?.feature_version>=2;
function message(text){const node=document.getElementById(route)?.querySelector('#exam-status');if(node)node.textContent=text;}
function errorText(error){if(error?.code==='40001'||error?.status===409)return 'Cambió la información en otro dispositivo. Consulta el estado antes de repetir.';return error?.message&&!error?.code?error.message:usersErrorText(error);}
export function evaluationRequired(profile){return profile?.rol==='tecnico'&&permissionContextFor(profile.id)?.evaluations?.required===true;}
export function syncEvaluations(profile,view,onChanged){
 notify=onChanged;
 if(owner!==profile?.id||role!==profile?.rol||(profile&&!permissionContextFor(profile.id))){epoch++;owner=profile?.id??null;role=profile?.rol??null;attempt=null;items=[];questions=[];settings=null;reports=null;imported=[];position=0;pending=null;busy=false;route='';clearInterval(timer);timer=null;for(const root of roots())root?.replaceChildren();}
 const installed=Boolean(profile&&permissionContextFor(profile.id)?.evaluations?.installed);
 document.querySelector('[data-nav="mis-evaluaciones"]').hidden=!installed||role!=='tecnico';
 document.querySelector('[data-nav="examenes"]').hidden=!installed||role!=='administrador';
 if(!installed||!['evaluacion','mis-evaluaciones','examenes'].includes(view)){
  route='';if(profile&&['evaluacion','mis-evaluaciones','examenes'].includes(view)){const root=document.getElementById(view);if(root)statusPanel(root,permissionContextFor(profile.id)?'Módulo pendiente de la migración local autorizada. No se ha activado el requisito de evaluación.':'Esperando validación de permisos. No se muestran datos de evaluaciones.');}return;
 }
 if(view==='examenes'&&role!=='administrador'||view!=='examenes'&&role!=='tecnico')return;
 if(route===view)return;route=view;
 if(view==='evaluacion')void loadExam();
 else if(view==='mis-evaluaciones')void loadHistory();
 else void loadAdmin();
}
async function call(action,body={}){const current=epoch;const result=await evaluationsRequest(action,body);if(current!==epoch)throw Error('Sesión cambiada; respuesta descartada.');return result;}
function statusPanel(root,text){root.innerHTML='<div class="panel"><p role="status" id="exam-status">'+esc(text)+'</p></div>';}
async function loadExam(){
 const root=document.querySelector('#evaluacion');statusPanel(root,'Consultando evaluación de hoy…');
 try{
  const state=await call('state');if(route!=='evaluacion')return;
  if(state.attempt_id){await fetchAttempt(state.attempt_id);return;}
  root.innerHTML='<p class="eyebrow">'+(state.kind==='additional'?'EVALUACIÓN ADICIONAL':'EVALUACIÓN DIARIA')+'</p><h1>Antes de consultar el catálogo</h1><div class="panel"><p>'+(!state.required?'No tienes una evaluación pendiente.':`Diez preguntas · ${Math.round(state.seconds/60*10)/10} minutos · nota aprobatoria ${state.passing}/20. Puedes revisar tus respuestas mientras el examen esté en curso.`)+'</p><p>La fecha y el cronómetro los determina el servidor (America/Lima). '+(state.feature_version>=2?'Puedes finalizar antes con confirmación. Las preguntas pendientes valen cero. La nota es definitiva al finalizar; si se agota el tiempo, el servidor finaliza automáticamente.':'La finalización es automática al agotarse el tiempo.')+'</p>'+(state.required?'<button id="exam-start">Iniciar examen</button>':'<a class="text-link" href="#catalogo">Ir al catálogo</a>')+'<p id="exam-status" role="status"></p></div>';
  root.querySelector('#exam-start')?.addEventListener('click',async event=>{
   if(busy)return;busy=true;event.target.disabled=true;message('Preparando tu único examen de hoy…');
   try{const result=await call('start');if(result.attempt){acceptAttempt(result);renderExam();}else{message('No hay examen pendiente.');notify();}}
   catch(e){message(errorText(e)+' Consulta el estado antes de repetir.');}finally{busy=false;}
  });
 }catch(e){message(errorText(e)+' El catálogo no se habilita mediante una omisión del navegador.');}
}
function acceptAttempt(data){if(!data?.attempt?.id||!Array.isArray(data.questions)||data.questions.length!==10)throw Error('Respuesta de examen inválida.');attempt=data.attempt;items=data.questions;serverNow=data.server_now;receivedAt=performance.now();}
async function fetchAttempt(id){
 if(pending)return pending;
 const task=(async()=>{const data=await call('attempt',{attempt_id:id});acceptAttempt(data);if(route==='evaluacion')renderExam();})();pending=task;
 try{await task;}finally{if(pending===task)pending=null;}
}
function renderExam(){
 if(!attempt||route!=='evaluacion')return;
 const root=document.querySelector('#evaluacion');clearInterval(timer);timer=null;
 if(attempt.finished_at){
  const passed=attempt.score>=attempt.passing;
  root.innerHTML='<h1>Evaluación finalizada</h1><div class="panel"><p class="exam-score">'+attempt.score+'/20</p><h2>'+ (passed?'Aprobado':'Desaprobado')+'</h2><p>Correctas: '+attempt.correct+' · Incorrectas: '+attempt.incorrect+' · Sin responder: '+attempt.unanswered+'</p><p>'+evaluationKindLabel(attempt)+' · Duración máxima: '+attempt.seconds+' segundos. Nota definitiva.</p><a class="text-link" href="#catalogo">Acceder al Vademécum</a> · <a href="#mis-evaluaciones">Mis evaluaciones</a><p id="exam-status" role="status"></p></div>';
  items=[];notify();return;
 }
 const q=items[position],remaining=remainingSeconds(attempt,serverNow,receivedAt,performance.now());
 root.innerHTML='<div class="heading-row"><h1>Evaluación diaria</h1><strong id="exam-clock" class="exam-clock" role="timer" aria-label="Tiempo restante"></strong></div><div class="panel"><p>Pregunta '+(position+1)+' de 10 · '+items.filter(i=>i.answer!==null).length+' respondidas</p><fieldset class="exam-options" '+(remaining===0?'disabled':'')+'><legend>'+esc(q.prompt)+'</legend>'+q.choices.map((choice,i)=>'<label><input type="radio" name="exam-answer" value="'+i+'" '+(q.answer===i?'checked':'')+'> '+esc(choice)+'</label>').join('')+'</fieldset><div class="exam-toolbar"><button id="exam-prev" '+(position===0?'disabled':'')+'>Anterior</button><button id="exam-next" '+(position===9?'disabled':'')+'>Siguiente</button><button id="exam-clear" '+(remaining===0?'disabled':'')+'>Dejar sin responder</button></div><p id="exam-status" role="status">Las respuestas se guardan en el servidor. No cierres mientras se indica «Guardando».</p><p class="muted">El examen finaliza automáticamente. No hay botón de finalización anticipada.</p></div>';
 root.querySelector('#exam-prev').onclick=()=>{if(!busy){position--;renderExam();}};
 root.querySelector('#exam-next').onclick=()=>{if(!busy){position++;renderExam();}};
 root.querySelectorAll('[name="exam-answer"]').forEach(input=>input.onchange=()=>saveAnswer(Number(input.value)));
 if(finalFeatures()){
  const finish=root.querySelector('#exam-clear');finish.id='exam-finish';finish.textContent='Finalizar examen';finish.onclick=()=>void finishExam();
  root.querySelector('.muted').textContent='Puedes finalizar con confirmación. Las preguntas pendientes valen cero; el servidor también finaliza al agotarse el tiempo.';
 }else root.querySelector('#exam-clear').onclick=()=>saveAnswer(null);
 timer=setInterval(tick,250);tick();
}
async function finishExam(){
 if(busy||pending||!attempt||attempt.finished_at)return;
 if(!confirm(finishConfirmation(items)))return;
 const current=epoch,id=attempt.id;busy=true;
 document.querySelector('#evaluacion .exam-options')?.setAttribute('disabled','');
 document.querySelector('#exam-finish')?.setAttribute('disabled','');message('Finalizando y calculando la nota en el servidor…');
 try{const result=await call('finish',{attempt_id:id});acceptAttempt(result);if(route==='evaluacion')renderExam();}
 catch(e){if(current===epoch){message(errorText(e)+' Consultando el estado antes de repetir…');try{await fetchAttempt(id);}catch{message('No se pudo confirmar la finalización. Recupera la conexión antes de repetir.');}}}
 finally{if(current===epoch)busy=false;}
}
async function saveAnswer(answer){
 if(busy||!attempt||remainingSeconds(attempt,serverNow,receivedAt,performance.now())<=0)return;
 busy=true;const q=items[position],current=epoch;message('Guardando respuesta…');document.querySelector('.exam-options').disabled=true;
 try{const result=await call('answer',{attempt_id:attempt.id,position:q.position,answer,expected_revision:q.revision});acceptAttempt(result);renderExam();message('Respuesta guardada.');}
 catch(e){if(current===epoch){message(errorText(e)+' Consultando la respuesta realmente guardada…');try{await fetchAttempt(attempt.id);}catch{message('No se pudo confirmar. Recupera la conexión; no se guardan respuestas fuera del servidor.');}}}
 finally{if(current===epoch)busy=false;}
}
function tick(){
 if(!attempt||attempt.finished_at||route!=='evaluacion'){clearInterval(timer);timer=null;return;}
 const remaining=remainingSeconds(attempt,serverNow,receivedAt,performance.now()),clock=document.querySelector('#exam-clock');
 if(clock)clock.textContent=Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0');
 if(remaining===0){const field=document.querySelector('.exam-options');if(field)field.disabled=true;document.querySelector('#exam-clear')?.setAttribute('disabled','');
  if(!busy&&!pending&&performance.now()>refreshAfter){refreshAfter=performance.now()+5000;message('Tiempo agotado. Confirmando el resultado del servidor…');void fetchAttempt(attempt.id).catch(()=>message('Resultado pendiente de conexión. El servidor conserva el vencimiento y finalizará el examen aunque cierres esta ventana.'));}
 }
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&route==='evaluacion'&&attempt&&!attempt.finished_at&&!busy)void fetchAttempt(attempt.id).catch(e=>message(errorText(e)));});
window.addEventListener('vbn-authorization-denied',()=>{epoch++;owner=null;attempt=null;items=[];questions=[];reports=null;settings=null;imported=[];clearInterval(timer);for(const root of roots())root?.replaceChildren();});
async function loadHistory(){
 const root=document.querySelector('#mis-evaluaciones');statusPanel(root,'Consultando tus evaluaciones…');
 try{const data=await call('history');if(route!=='mis-evaluaciones')return;root.innerHTML='<h1>Mis evaluaciones</h1><div class="panel"><p>Promedio: <strong>'+ (data.average==null?'Sin evaluaciones':Number(data.average).toFixed(2)+'/20')+'</strong></p>'+resultTable(data.results,false)+'</div>';}
 catch(e){if(route==='mis-evaluaciones')message(errorText(e));}
}
function resultTable(rows,admin){return '<div class="table-scroll"><table><thead><tr><th>Fecha (Lima)</th>'+(admin?'<th>Técnico</th><th>Sucursal</th>':'')+'<th>Evaluación</th><th>Nota</th><th>Vigencia</th><th>Resultado</th><th>Correctas / incorrectas / sin respuesta</th>'+(admin?'<th>Detalle</th>':'')+'</tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(r.day)+'</td>'+(admin?'<td>'+esc(r.usuario)+'</td><td>'+esc(r.branch||'Sin sucursal')+'</td>':'')+'<td>'+evaluationKindLabel(r)+' #'+(r.ordinal??1)+'</td><td>'+ (r.score??'—')+'</td><td>'+averageLabel(r)+'</td><td>'+(r.finished_at===null?'En curso':(r.score>=(r.passing??14)?'Aprobado':'Desaprobado'))+'</td><td>'+[r.correct,r.incorrect,r.unanswered].map(v=>v??'—').join(' / ')+'</td>'+(admin?'<td><button data-exam-detail="'+esc(r.id)+'">Ver</button></td>':'')+'</tr>').join('')+'</tbody></table></div>';}
async function loadAdmin(){
 const root=document.querySelector('#examenes');root.innerHTML='<h1>Exámenes</h1><div class="exam-toolbar"><button data-exam-tab="reports">Resultados</button><button data-exam-tab="questions">Banco de preguntas</button><button data-exam-tab="settings">Configuración</button></div><div id="exam-admin-body" class="panel"></div>';
 root.querySelectorAll('[data-exam-tab]').forEach(b=>b.onclick=()=>{activeTab=b.dataset.examTab;void renderAdminTab();});await renderAdminTab();
}
async function renderAdminTab(){
 const box=document.querySelector('#exam-admin-body');if(!box)return;statusPanel(box,'Consultando…');const tab=activeTab;
 try{
  if(tab==='questions'){questions=await call('questions');if(route==='examenes'&&tab===activeTab)renderBank();}
  else if(tab==='settings'){settings=await call('settings');if(route==='examenes'&&tab===activeTab)renderSettings();}
  else renderReports();
 }catch(e){if(route==='examenes'&&tab===activeTab)message(errorText(e));}
}
function renderBank(){
 const box=document.querySelector('#exam-admin-body');
 const categories=[...new Set(questions.map(q=>q.category))].sort((a,b)=>a.localeCompare(b,'es'));
 box.innerHTML='<h2>Banco de preguntas</h2><div class="exam-toolbar"><input id="exam-bank-search" type="search" placeholder="Buscar pregunta o categoría" aria-label="Buscar pregunta">'
  +'<select id="exam-bank-category" aria-label="Categoría"><option value="">Todas las categorías</option>'+categories.map(c=>'<option>'+esc(c)+'</option>').join('')+'</select>'
  +'<select id="exam-bank-state" aria-label="Estado"><option value="">Todos los estados</option><option value="active">Activas</option><option value="inactive">Inactivas</option></select>'
  +'<button id="exam-new">Nueva pregunta</button><button id="exam-template">Descargar plantilla Excel</button><label class="exam-file">Importar Excel<input type="file" id="exam-import" accept=".xlsx"></label></div>'
  +'<p id="exam-status" role="status"></p><div id="exam-bank-list"></div><div id="exam-editor"></div><div id="exam-import-preview"></div>';
 const render=()=>{const query=normalized(box.querySelector('#exam-bank-search').value),filter=box.querySelector('#exam-bank-state').value,category=box.querySelector('#exam-bank-category').value,list=questions.filter(q=>(!category||q.category===category)&&(!query||normalized(q.prompt+' '+q.category).includes(query))&&(!filter||q.active===(filter==='active')));
  box.querySelector('#exam-bank-list').innerHTML='<p>'+list.length+' preguntas · '+questions.filter(q=>q.active).length+' activas</p><div class="table-scroll"><table><thead><tr><th>Pregunta</th><th>Categoría</th><th>Estado</th><th>Acción</th></tr></thead><tbody>'+list.map(q=>'<tr><td>'+esc(q.prompt)+'</td><td>'+esc(q.category)+'</td><td>'+(q.active?'Activa':'Inactiva')+'</td><td><button data-question="'+esc(q.id)+'">Editar</button></td></tr>').join('')+'</tbody></table></div>';
  box.querySelectorAll('[data-question]').forEach(b=>b.onclick=()=>editQuestion(questions.find(q=>q.id===b.dataset.question)));
 };box.querySelector('#exam-bank-search').oninput=render;box.querySelector('#exam-bank-state').onchange=render;box.querySelector('#exam-bank-category').onchange=render;render();
 box.querySelector('#exam-new').onclick=()=>editQuestion();
 box.querySelector('#exam-template').onclick=()=>downloadWorkbook([QUESTION_COLUMNS],'plantilla-preguntas.xlsx');
 box.querySelector('#exam-import').onchange=async event=>{
  const input=event.target,file=input.files[0],importEpoch=epoch;
  if(!file||busy)return;
  const current=()=>importEpoch===epoch&&route==='examenes'&&activeTab==='questions'&&input.isConnected;
  busy=true;input.disabled=true;imported=[];
  box.querySelector('#exam-import-preview').replaceChildren();
  box.querySelector('#exam-import-preview').setAttribute('aria-busy','true');
  message('Procesando Excel: leyendo y validando las nueve columnas…');
  try{
   const matrix=await readWorkbook(file);if(!current())return;
   imported=importQuestions(matrix,questions);
   const duplicates=imported.filter(r=>r.duplicate).length,rejected=imported.filter(r=>r.errors.length&&!r.duplicate).length;
   const errors=imported.filter(r=>r.errors.length),valid=imported.length-errors.length;
   box.querySelector('#exam-import-preview').innerHTML='<h3>Vista previa: '+imported.length+' preguntas</h3><p>'+valid+' válidas · '+duplicates+' duplicadas · '+rejected+' rechazadas. Importadas: 0. '+(errors.length?'Corrige las filas indicadas; no se guardará ninguna mientras haya errores.':'Revisa las preguntas y confirma para guardarlas.')+'</p><ul>'+imported.map(r=>'<li>Fila '+r.line+': '+esc(r.row.prompt)+' — '+esc(r.errors.join(' ')||'Válida')+'</li>').join('')+'</ul><button id="exam-import-confirm" '+(errors.length?'disabled':'')+'>Confirmar importación</button>';
   message('Excel procesado: '+valid+' válidas, '+duplicates+' duplicadas y '+rejected+' rechazadas.');
   box.querySelector('#exam-import-confirm').onclick=async e=>{
    if(busy||!current()||!confirm('¿Importar las '+valid+' preguntas válidas?'))return;
    busy=true;e.target.disabled=true;input.disabled=true;message('Guardando '+valid+' preguntas…');let saved=false;
    try{
     const result=await call('import',{rows:imported.map(r=>r.row)});saved=true;imported=[];
     if(!current())return;
     questions=await call('questions');if(!current())return;
     renderBank();message('Importadas: '+result.saved+' · Duplicadas: 0 · Rechazadas: 0. Banco actualizado.');
    }catch(error){if(current())message(saved?'Importación guardada, pero no se pudo actualizar el banco. Vuelve a abrir Banco de preguntas; no repitas la importación.':errorText(error)+' No se confirmó la importación. Comprueba el banco antes de repetir.');}
    finally{if(importEpoch===epoch)busy=false;if(input.isConnected)input.disabled=false;}
   };
  }catch(e){if(current())message('No se pudo procesar el Excel: '+errorText(e)+' Importadas: 0.');}
  finally{if(importEpoch===epoch)busy=false;if(input.isConnected){input.disabled=false;input.value='';box.querySelector('#exam-import-preview')?.setAttribute('aria-busy','false');}}
 };
}
const normalized=value=>String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function editQuestion(q){
 const box=document.querySelector('#exam-editor');box.innerHTML='<h3>'+(q?'Editar pregunta':'Nueva pregunta')+'</h3><form id="exam-question-form" class="exam-form" novalidate><label>Pregunta<textarea name="prompt" maxlength="1000" required>'+esc(q?.prompt||'')+'</textarea></label><label>Categoría<input name="category" maxlength="100" value="'+esc(q?.category||'')+'" required></label>'+[0,1,2,3].map(i=>'<label>Alternativa '+String.fromCharCode(65+i)+'<input name="choice'+i+'" maxlength="500" value="'+esc(q?.choices[i]||'')+'" required></label>').join('')+'<label>Correcta<select name="correct">'+[0,1,2,3].map(i=>'<option value="'+i+'" '+(q?.correct===i?'selected':'')+'>'+String.fromCharCode(65+i)+'</option>').join('')+'</select></label><label>Fuente<textarea name="source" maxlength="1000" required>'+esc(q?.source||'')+'</textarea></label><label><input name="active" type="checkbox" '+(q?.active!==false?'checked':'')+'> Activa</label><p>Las modificaciones no alteran los exámenes ya iniciados.</p><button>Guardar pregunta</button><button type="button" id="exam-editor-cancel">Cancelar</button></form>';
 box.querySelector('#exam-editor-cancel').onclick=()=>box.replaceChildren();
 box.querySelector('form').onsubmit=async event=>{event.preventDefault();if(busy)return;const form=event.target,row={prompt:form.elements.prompt.value.trim(),category:form.elements.category.value.trim(),choices:[0,1,2,3].map(i=>form.elements['choice'+i].value.trim()),correct:Number(form.elements.correct.value),source:form.elements.source.value.trim(),active:form.elements.active.checked,...(q?{id:q.id,expected_revision:q.revision}:{})};const errors=validateQuestion(row);if(errors.length){message(errors.join(' '));return;}busy=true;form.querySelector('button').disabled=true;try{await call('question_save',row);await renderAdminTab();message('Pregunta guardada.');}catch(e){message(errorText(e)+' Comprueba el banco antes de repetir.');}finally{busy=false;}};
}
function renderSettings(){
 const box=document.querySelector('#exam-admin-body');box.innerHTML='<h2>Configuración</h2><p>Los cambios solo se aplican a exámenes nuevos. Si hay menos de diez preguntas activas, el servidor registra una exención diaria sin nota.</p><form id="exam-settings" class="exam-form"><label><input type="checkbox" name="enabled" '+(settings.enabled?'checked':'')+'> Evaluaciones habilitadas</label><label>Duración en segundos<input name="seconds" type="number" min="30" max="3600" value="'+settings.seconds+'" required></label><label>Nota aprobatoria<input name="passing" type="number" min="0" max="20" value="'+settings.passing+'" required></label><fieldset><legend>Días (Lima)</legend>'+['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'].map((d,i)=>'<label><input type="checkbox" name="day" value="'+(i+1)+'" '+(settings.weekdays.includes(i+1)?'checked':'')+'> '+d+'</label>').join('')+'</fieldset><button>Guardar configuración</button></form><hr><h3>Exención de emergencia por hoy</h3><p>Solo administrador. No elimina el intento ni cambia notas; requiere motivo y queda auditada.</p><form id="exam-emergency" class="exam-form"><label>Técnico<select name="user_id" required><option value="">Selecciona un técnico activo</option>'+(settings.technicians||[]).map(t=>'<option value="'+esc(t.id)+'">'+esc(t.usuario)+' · '+esc(t.name)+'</option>').join('')+'</select></label><label>Motivo<textarea name="reason" minlength="10" maxlength="500" required></textarea></label><button>Registrar exención</button></form><p id="exam-status" role="status"></p>';
 box.querySelector('#exam-settings').onsubmit=async e=>{e.preventDefault();if(busy)return;const form=e.target,days=[...form.querySelectorAll('[name="day"]:checked')].map(d=>Number(d.value));if(!days.length){message('Selecciona al menos un día; usa suspensión para deshabilitar todos.');return;}if(!confirm('¿Aplicar la configuración solo a exámenes nuevos?'))return;busy=true;form.querySelector('button').disabled=true;try{await call('settings_save',{enabled:form.elements.enabled.checked,seconds:Number(form.elements.seconds.value),passing:Number(form.elements.passing.value),weekdays:days,expected_revision:settings.revision});await renderAdminTab();message('Configuración guardada.');}catch(error){message(errorText(error));}finally{busy=false;}};
 box.querySelector('#exam-emergency').onsubmit=async e=>{e.preventDefault();if(busy||!confirm('¿Autorizar acceso excepcional hoy y registrar el motivo?'))return;busy=true;const form=e.target;form.querySelector('button').disabled=true;try{await call('emergency',{user_id:form.elements.user_id.value.trim(),reason:form.elements.reason.value.trim()});message('Exención registrada y auditada.');}catch(error){message(errorText(error));}finally{busy=false;form.querySelector('button').disabled=false;}};
 if(settings.feature_version>=2)renderIndividualControls(box);
}
function renderIndividualControls(box){
 const old=box.querySelector('#exam-emergency');old.previousElementSibling.textContent='Solo administrador. Selecciona un técnico y consulta su estado de hoy. Cada acción exige un motivo y queda auditada; no elimina evaluaciones ni notas.';
 old.previousElementSibling.previousElementSibling.textContent='Gestión individual de evaluaciones';
 old.outerHTML='<form id="exam-individual" class="exam-form" novalidate><label>Técnico<select name="user_id"><option value="">Selecciona un técnico activo</option>'+(settings.technicians||[]).map(t=>'<option value="'+esc(t.id)+'">'+esc(t.usuario)+' · '+esc(t.name)+'</option>').join('')+'</select></label><p id="exam-individual-state" role="status">Selecciona un técnico.</p><button type="button" id="exam-individual-refresh">Consultar estado</button><label>Motivo<textarea name="reason" minlength="10" maxlength="500" required></textarea></label><div class="exam-toolbar"><button data-individual-action="enable" disabled>Habilitar examen de hoy</button><button data-individual-action="exempt" disabled>Exonerar del examen por hoy</button><button data-individual-action="additional" disabled>Habilitar examen adicional</button></div></form>';
 const form=box.querySelector('#exam-individual'),stateNode=form.querySelector('#exam-individual-state');let selection=0,currentState=null;
 const buttons=()=>[...form.querySelectorAll('[data-individual-action]')];
 function show(data){currentState=data;stateNode.textContent=evaluationStatusLabel(data.status)+'. Preguntas activas diferentes del último examen: '+data.available_different+'.';buttons().forEach(b=>{b.disabled=b.dataset.individualAction==='additional'&&(!['PASSED','FAILED','MANUAL_EXEMPT'].includes(data.status)||data.available_different<10);});}
 async function load(){const target=form.elements.user_id.value,seq=++selection;currentState=null;buttons().forEach(b=>b.disabled=true);if(!target){stateNode.textContent='Selecciona un técnico.';return;}stateNode.textContent='Consultando estado de hoy…';try{const data=await call('individual_state',{user_id:target});if(seq===selection&&form.isConnected)show(data);}catch(e){if(seq===selection&&form.isConnected)stateNode.textContent=errorText(e);}}
 form.elements.user_id.onchange=()=>void load();form.querySelector('#exam-individual-refresh').onclick=()=>void load();
 form.onsubmit=async e=>{e.preventDefault();const action=e.submitter?.dataset.individualAction,reason=form.elements.reason.value.trim();if(busy||!currentState||!action)return;if(reason.length<10||reason.length>500){message('Escribe un motivo de 10 a 500 caracteres.');return;}
  if(!confirm('¿'+e.submitter.textContent+'? La acción quedará auditada y conservará las evaluaciones anteriores.'))return;
  const target=form.elements.user_id.value,seq=++selection,body={user_id:target,action,reason,expected_revision:currentState.revision,expected_attempt_id:currentState.attempt_id};busy=true;buttons().forEach(b=>b.disabled=true);form.elements.user_id.disabled=true;message('Guardando la gestión individual…');
  try{const data=await call('individual_save',body);if(seq===selection&&form.isConnected){show(data);form.elements.reason.value='';message('Gestión guardada y auditada. Estado: '+evaluationStatusLabel(data.status)+'.');}}
  catch(error){if(form.isConnected){currentState=null;stateNode.textContent='Consulta nuevamente el estado antes de repetir.';message(errorText(error));}}
  finally{busy=false;if(form.isConnected)form.elements.user_id.disabled=false;}
 };
}
function limaDate(){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
function renderReports(){
 const box=document.querySelector('#exam-admin-body'),today=limaDate();box.innerHTML='<h2>Resultados y ranking</h2><form id="exam-report-filter" class="exam-form"><label>Desde<input type="date" name="from" value="'+today+'" required></label><label>Hasta<input type="date" name="to" value="'+today+'" required></label><label>Técnico<select name="user_id"><option value="">Todos</option></select></label><label>Sucursal<select name="branch_id"><option value="">Todas</option></select></label><label>Resultado<select name="result"><option value="">Todos</option><option value="passed">Aprobados</option><option value="failed">Desaprobados</option><option value="pending">En curso</option></select></label><button>Consultar</button><button type="button" id="exam-export" disabled>Exportar Excel</button></form><p id="exam-status" role="status"></p><div id="exam-report-results"></div><div id="exam-detail"></div>';
 box.querySelector('form').onsubmit=e=>{e.preventDefault();void queryReports();};box.querySelector('#exam-export').onclick=()=>downloadWorkbook([['Fecha Lima','Usuario','Sucursal','Evaluación','Número','Nota','Vigencia para promedio','Resultado','Correctas','Incorrectas','Sin responder'],...reports.results.map(r=>[r.day,r.usuario,r.branch,evaluationKindLabel(r),r.ordinal??1,r.score??'',averageLabel(r),r.finished_at?(r.score>=r.passing?'Aprobado':'Desaprobado'):'En curso',r.correct??'',r.incorrect??'',r.unanswered??''])],'resultados-evaluaciones.xlsx');void queryReports();
}
async function queryReports(){
 if(busy)return;busy=true;const current=epoch,form=document.querySelector('#exam-report-filter');form.querySelector('button').disabled=true;message('Consultando resultados…');
 try{
  const data=await call('reports',Object.fromEntries(new FormData(form)));if(route!=='examenes'||activeTab!=='reports')return;reports=data;
  const selected=form.elements.user_id.value,branch=form.elements.branch_id.value;
  form.elements.user_id.innerHTML='<option value="">Todos</option>'+data.technicians.map(t=>'<option value="'+esc(t.id)+'">'+esc(t.usuario)+' · '+esc(t.name)+'</option>').join('');form.elements.user_id.value=selected;
  const branches=data.branches?data.branches.map(b=>[b.id,b.name]):[...new Map(data.technicians.filter(t=>t.branch_id).map(t=>[t.branch_id,t.branch])).entries()];form.elements.branch_id.innerHTML='<option value="">Todas</option>'+branches.map(([id,name])=>'<option value="'+esc(id)+'">'+esc(name)+'</option>').join('');form.elements.branch_id.value=branch;
  const ranks=summarizeResults(data.results,r=>r.usuario),branchRanks=summarizeResults(data.results,r=>r.branch||'Sin sucursal'),done=data.results.filter(r=>r.finished_at),seen=new Set(data.recorded_user_ids),missing=data.technicians.filter(t=>t.is_current_technician!==false&&!seen.has(t.id)&&(!selected||selected===t.id)&&(!branch||branch===t.branch_id));
  const ranking=list=>'<ol>'+list.map(r=>'<li>'+esc(r.name)+': '+r.average.toFixed(2)+'/20 ('+r.count+' evaluaciones)</li>').join('')+'</ol>';
  document.querySelector('#exam-report-results').innerHTML='<p>Promedio general histórico del técnico/sucursal seleccionados, sin filtro de fechas ni resultado: '+(data.overall?.average==null?'Sin evaluaciones':Number(data.overall.average).toFixed(2)+'/20')+'</p><p>Solo la última evaluación finalizada de cada técnico por día cuenta para promedios y rankings, aunque la nota sea menor. Las anteriores se conservan como históricas. Las exenciones no son notas.</p><p>Finalizadas: '+done.length+' · Aprobadas: '+done.filter(r=>r.score>=r.passing).length+' · Desaprobadas: '+done.filter(r=>r.score<r.passing).length+'</p><p>Sin evaluación en el rango consultado: '+missing.length+'. Ausencia no equivale a cero ni acredita asistencia laboral. La nómina refleja técnicos registrados actualmente, no turnos ni asistencia histórica.</p><ul>'+missing.map(t=>'<li>'+esc(t.usuario)+' · '+esc(t.branch||'Sin sucursal')+'</li>').join('')+'</ul><p>Exenciones registradas: '+data.bypasses.length+' (sin nota).</p>'+resultTable(data.results,true)+'<h3>Ranking de técnicos (última nota por día)</h3>'+ranking(ranks)+'<h3>Ranking de sucursales (última nota por técnico y día)</h3>'+ranking(branchRanks)+'<h3>Promedios por período</h3><p>Solo del rango seleccionado; amplía las fechas para consultar el período general.</p><h4>Semanal (lunes a domingo)</h4>'+ranking(summarizeResults(data.results,r=>{const d=new Date(r.day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);return d.toISOString().slice(0,10);}))+'<h4>Mensual</h4>'+ranking(summarizeResults(data.results,r=>r.day.slice(0,7)))+'<h4>General del rango</h4>'+ranking(summarizeResults(data.results,()=> 'Todos'));
  document.querySelectorAll('[data-exam-detail]').forEach(b=>b.onclick=async()=>{try{const d=await call('detail',{attempt_id:b.dataset.examDetail});if(route!=='examenes'||activeTab!=='reports')return;document.querySelector('#exam-detail').innerHTML='<h3>Detalle administrativo</h3>'+d.questions.map(q=>'<div class="panel"><strong>'+q.position+'. '+esc(q.prompt)+'</strong><ol type="A">'+q.choices.map((c,i)=>'<li>'+esc(c)+(i===q.correct_position?' — Correcta':'')+(i===q.answer?' — Seleccionada':'')+'</li>').join('')+'</ol><p>Fuente histórica: '+esc(q.source)+'</p></div>').join('');}catch(e){message(errorText(e));}});
  form.querySelector('#exam-export').disabled=false;message('Resultados consultados. El historial individual se obtiene seleccionando un técnico.');
 }catch(e){message(errorText(e));}finally{if(current===epoch){busy=false;form.querySelector('button').disabled=false;}}
}
