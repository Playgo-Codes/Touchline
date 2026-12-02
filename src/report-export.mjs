const enc=new TextEncoder();
export function reportRows(rows){return [['League','Home','Away','Kickoff UTC','Recorded UTC','Model','Home probability','Draw probability','Away probability','Recommended','Lifecycle','Final score','Correct'],...rows.map(({forecast:f,result:r,lifecycle})=>[f.league,f.home,f.away,f.kickoff,f.recordedAt,f.model,...f.probs,f.recommendation?.team||'',r?'settled':lifecycle||'pending',r?.score?.join('-')||'',r?String(r.correct):''])]}
const xml=v=>String(v??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const safe=v=>{const s=String(v??'');return/^[=+@\-\t\r\n]/.test(s)?"'"+s:s};
function zip(files){
 const parts=[],central=[];let offset=0,size=0;
 for(const [name,body] of Object.entries(files)){
 const n=enc.encode(name),b=enc.encode(body);let crc=0xffffffff;
 for(const byte of b){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}crc=(crc^0xffffffff)>>>0;
 const h=new Uint8Array(30+n.length),v=new DataView(h.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(12,33,true);v.setUint32(14,crc,true);v.setUint32(18,b.length,true);v.setUint32(22,b.length,true);v.setUint16(26,n.length,true);h.set(n,30);
 const c=new Uint8Array(46+n.length),w=new DataView(c.buffer);w.setUint32(0,0x02014b50,true);w.setUint16(4,20,true);w.setUint16(6,20,true);w.setUint16(14,33,true);w.setUint32(16,crc,true);w.setUint32(20,b.length,true);w.setUint32(24,b.length,true);w.setUint16(28,n.length,true);w.setUint32(42,offset,true);c.set(n,46);central.push(c);size+=c.length;parts.push(h,b);offset+=h.length+b.length;
 }
 const end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,central.length,true);v.setUint16(10,central.length,true);v.setUint32(12,size,true);v.setUint32(16,offset,true);const out=new Uint8Array(offset+size+22);let at=0;for(const p of [...parts,...central,end]){out.set(p,at);at+=p.length}return out;
}
export function ledgerXLSX(rows){
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships',pkg='http://schemas.openxmlformats.org/package/2006/relationships';
 const sheet=reportRows(rows).map((row,i)=>'<row r="'+(i+1)+'">'+row.map((v,j)=>{const ref=String.fromCharCode(65+j)+(i+1);return typeof v==='number'&&Number.isFinite(v)?'<c r="'+ref+'"><v>'+v+'</v></c>':'<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xml(safe(v))+'</t></is></c>'}).join('')+'</row>').join('');
 return zip({'[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>','_rels/.rels':'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>','xl/workbook.xml':'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="Predictions" sheetId="1" r:id="rId1"/></sheets></workbook>','xl/_rels/workbook.xml.rels':'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>','xl/worksheets/sheet1.xml':'<worksheet xmlns="'+ns+'"><sheetData>'+sheet+'</sheetData></worksheet>'});
}
export function ledgerPDF(report){
 const clean=v=>String(v??'').normalize('NFKD').replace(/[^\x20-\x7e]/g,'?').replace(/[\\()]/g,'\\$&');
 const lines=['Recorded: '+report.total+' | Settled: '+report.settled+' | Unsettled: '+report.pending,'Latest 100 records. Probabilities are original pre-match forecasts.',''];
 for(const {forecast:f,result:r,lifecycle} of report.rows){lines.push(f.home+' vs '+f.away+' | '+f.league, f.kickoff+' | '+f.probs.map(p=>(p*100).toFixed(1)+'%').join(' / '), 'Pick: '+(f.recommendation?.team||'None')+' | '+(r?'settled':lifecycle||'pending')+' | Score: '+(r?.score?.join('-')||'N/A')+' | Correct: '+(r?String(r.correct):'N/A'),'');}
 const pages=[];for(let i=0;i<lines.length;i+=44)pages.push(lines.slice(i,i+44));
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];const ids=[];
 for(const [i,page] of pages.entries()){const id=objects.length+1;ids.push(id);const stream='BT /F1 17 Tf 42 800 Td (Touchline - Prediction report) Tj /F1 10 Tf 0 -22 Td (Page '+(i+1)+' of '+pages.length+') Tj '+page.map(l=>'0 -16 Td ('+clean(l.slice(0,110))+') Tj').join(' ')+' ET';objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents '+(id+1)+' 0 R >>','<< /Length '+enc.encode(stream).length+' >>\nstream\n'+stream+'\nendstream');}
 objects[1]='<< /Type /Pages /Count '+ids.length+' /Kids ['+ids.map(id=>id+' 0 R').join(' ')+'] >>';let pdf='%PDF-1.4\n',offsets=[0];objects.forEach((o,i)=>{offsets.push(enc.encode(pdf).length);pdf+=(i+1)+' 0 obj\n'+o+'\nendobj\n'});const x=enc.encode(pdf).length;pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+x+'\n%%EOF\n';return enc.encode(pdf);
}
