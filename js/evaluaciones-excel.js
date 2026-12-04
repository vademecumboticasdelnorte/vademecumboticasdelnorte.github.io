// OOXML local: no CDN, fórmulas, macros, enlaces externos ni datos persistentes.
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const escape=value=>String(value??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]));
const crcTable=Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=(n&1)?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
function crc(bytes){let n=0xffffffff;for(const b of bytes)n=crcTable[(n^b)&255]^(n>>>8);return (n^0xffffffff)>>>0;}
function column(n){let s='';for(n++;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;}
function zip(files){
 const blocks=[],central=[];let offset=0,centralSize=0;
 for(const [name,text] of Object.entries(files)){
  const data=enc.encode(text),path=enc.encode(name),hash=crc(data),head=new Uint8Array(30+path.length),v=new DataView(head.buffer);
  v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint32(14,hash,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,path.length,true);head.set(path,30);
  const c=new Uint8Array(46+path.length),cv=new DataView(c.buffer);cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint32(16,hash,true);cv.setUint32(20,data.length,true);cv.setUint32(24,data.length,true);cv.setUint16(28,path.length,true);cv.setUint32(42,offset,true);c.set(path,46);
  blocks.push(head,data);central.push(c);offset+=head.length+data.length;centralSize+=c.length;
 }
 const end=new Uint8Array(22),ev=new DataView(end.buffer);ev.setUint32(0,0x06054b50,true);ev.setUint16(8,central.length,true);ev.setUint16(10,central.length,true);ev.setUint32(12,centralSize,true);ev.setUint32(16,offset,true);
 return new Blob([...blocks,...central,end],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
export function makeWorkbook(rows){
 if(rows.length>20000)throw Error('Reduce el rango de exportación (máximo 20000 filas).');
 const sheet='<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+rows.map((r,i)=>'<row r="'+(i+1)+'">'+r.map((v,j)=>'<c r="'+column(j)+(i+1)+'" t="inlineStr"><is><t xml:space="preserve">'+escape(v)+'</t></is></c>').join('')+'</row>').join('')+'</sheetData></worksheet>';
 return zip({'[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
 '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
 'xl/workbook.xml':'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Evaluaciones" sheetId="1" r:id="rId1"/></sheets></workbook>',
 'xl/_rels/workbook.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
 'xl/worksheets/sheet1.xml':sheet});
}
function xml(bytes){const source=dec.decode(bytes);if(/<!DOCTYPE|<!ENTITY/i.test(source))throw Error('XML no permitido.');const doc=new DOMParser().parseFromString(source,'application/xml');if(doc.querySelector('parsererror'))throw Error('XML inválido.');return doc;}
const spreadsheetNS=['http://schemas.openxmlformats.org/spreadsheetml/2006/main','http://purl.oclc.org/ooxml/spreadsheetml/main'];
const relationshipNS=['http://schemas.openxmlformats.org/officeDocument/2006/relationships','http://purl.oclc.org/ooxml/officeDocument/relationships'];
const elements=(node,name)=>[...node.getElementsByTagNameNS((node.ownerDocument||node).documentElement.namespaceURI,name)];
function spreadsheet(bytes,root){const doc=xml(bytes);if(doc.documentElement.localName!==root||!spreadsheetNS.includes(doc.documentElement.namespaceURI))throw Error('Componente XML de Excel no válido.');return doc;}
function textRuns(node){return elements(node,'t').filter(t=>{for(let p=t.parentElement;p&&p!==node;p=p.parentElement)if(p.localName==='rPh'&&p.namespaceURI===t.namespaceURI)return false;return true;}).map(t=>t.textContent).join('');}
function partPath(target){if(typeof target!=='string'||!target||target.includes('..')||/[\\?#:]/.test(target))throw Error('Referencia fuera del libro.');return target.startsWith('/')?target.slice(1):'xl/'+target.replace(/^\.\//,'');}
export async function readWorkbook(file){
 if(!/\.xlsx$/i.test(file.name)||file.size>2*1024*1024)throw Error('Usa un archivo .xlsx de hasta 2 MB, sin macros.');
 const bytes=new Uint8Array(await file.arrayBuffer()),v=new DataView(bytes.buffer);let end=-1;
 if(bytes.length<22)throw Error('El archivo XLSX está vacío o incompleto.');
 for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(v.getUint32(i,true)===0x06054b50){end=i;break;}
 if(end<0)throw Error('Excel ZIP inválido.');
 const count=v.getUint16(end+10,true);let at=v.getUint32(end+16,true),total=0;const entries=new Map();
 if(count>200)throw Error('Archivo con demasiados componentes.');
 for(let i=0;i<count;i++){
  if(at+46>bytes.length||v.getUint32(at,true)!==0x02014b50)throw Error('Directorio ZIP inválido.');
  const flags=v.getUint16(at+8,true),method=v.getUint16(at+10,true),expectedCRC=v.getUint32(at+16,true),size=v.getUint32(at+20,true),unpacked=v.getUint32(at+24,true),len=v.getUint16(at+28,true),extra=v.getUint16(at+30,true),comment=v.getUint16(at+32,true),offset=v.getUint32(at+42,true),name=dec.decode(bytes.slice(at+46,at+46+len));
  total+=unpacked;if(total>10*1024*1024||unpacked>5*1024*1024||flags&1||![0,8].includes(method)||name.includes('..')||entries.has(name)||/vbaProject|externalLinks/i.test(name))throw Error('Excel no seguro o demasiado grande.');
  if(at+46+len+extra+comment>bytes.length||offset+30>bytes.length||v.getUint32(offset,true)!==0x04034b50)throw Error('Entrada ZIP inválida.');
  const start=offset+30+v.getUint16(offset+26,true)+v.getUint16(offset+28,true);
  if(start+size>bytes.length)throw Error('Archivo truncado.');
  let data=bytes.slice(start,start+size);
  if(method===8){const reader=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(),parts=[];let expanded=0;try{while(true){const r=await reader.read();if(r.done)break;expanded+=r.value.length;if(expanded>unpacked||expanded>5*1024*1024){await reader.cancel();throw Error('Descompresión excedida.');}parts.push(r.value);}}finally{reader.releaseLock();}data=new Uint8Array(expanded);let p=0;for(const part of parts){data.set(part,p);p+=part.length;}}
  if(data.length!==unpacked||crc(data)!==expectedCRC)throw Error('Integridad de Excel incorrecta.');
  entries.set(name,data);at+=46+len+extra+comment;
 }
 const workbook=entries.get('xl/workbook.xml'),rels=entries.get('xl/_rels/workbook.xml.rels');if(!workbook||!rels)throw Error('Libro Excel incompleto.');
 const book=spreadsheet(workbook,'workbook'),relationships=xml(rels);
 if(relationships.documentElement.localName!=='Relationships'||relationships.documentElement.namespaceURI!=='http://schemas.openxmlformats.org/package/2006/relationships')throw Error('Relaciones del libro no válidas.');
 const sheets=elements(book,'sheet');if(sheets.length!==1)throw Error('Usa una sola hoja de preguntas.');
 const sheet=sheets[0],id=relationshipNS.map(ns=>sheet.getAttributeNS(ns,'id')).find(Boolean);
 const links=elements(relationships,'Relationship'),matches=links.filter(r=>r.getAttribute('Id')===id);
 const relationship=matches[0];
 if(!id||matches.length!==1||relationship.getAttribute('TargetMode')==='External'||!relationshipNS.some(ns=>relationship.getAttribute('Type')===ns+'/worksheet'))throw Error('Hoja no válida.');
 const path=partPath(relationship.getAttribute('Target'));
 if(!entries.has(path))throw Error('Hoja fuera del libro.');
 const sharedLinks=links.filter(r=>relationshipNS.some(ns=>r.getAttribute('Type')===ns+'/sharedStrings'));
 if(sharedLinks.length>1||sharedLinks.some(r=>r.getAttribute('TargetMode')==='External'))throw Error('Referencia de cadenas compartidas no válida.');
 const sharedPath=sharedLinks.length?partPath(sharedLinks[0].getAttribute('Target')):'xl/sharedStrings.xml';
 if(sharedLinks.length&&!entries.has(sharedPath))throw Error('Faltan las cadenas compartidas del libro.');
 const shared=entries.has(sharedPath)?elements(spreadsheet(entries.get(sharedPath),'sst'),'si').map(textRuns):[];
 const rows=elements(spreadsheet(entries.get(path),'worksheet'),'row');if(rows.length>1001)throw Error('Máximo 1000 preguntas.');
 return rows.map(row=>{
  const result=[];for(const cell of elements(row,'c')){if(elements(cell,'f').length)throw Error('No se permiten fórmulas. Pega valores.');
   const ref=/^([A-Z]{1,3})[1-9][0-9]*$/.exec(cell.getAttribute('r')||'');if(!ref)throw Error('Celda inválida.');let index=0;for(const c of ref[1])index=index*26+c.charCodeAt(0)-64;index--;
   const type=cell.getAttribute('t'),value=elements(cell,'v')[0]?.textContent||'';
   if(type==='s'&&(!/^\d+$/.test(value)||Number(value)>=shared.length))throw Error('Referencia de texto inválida en Excel.');
   const content=type==='s'?shared[Number(value)]:type==='inlineStr'?(elements(cell,'is')[0]?textRuns(elements(cell,'is')[0]):''):value;
   if(index>8){if(content.trim())throw Error('Solo se permiten las nueve columnas de la plantilla.');continue;}
   result[index]=content;
  }return Array.from({length:9},(_,i)=>result[i]||'');
 }).filter(row=>row.some(v=>v.trim()));
}
export function downloadWorkbook(rows,name){const url=URL.createObjectURL(makeWorkbook(rows)),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
