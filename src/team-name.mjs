export function cleanTeamName(value){
 if(typeof value!=='string')return value;
 let name=value.replace(/\u00c3\u2021/g,'Ç').normalize('NFC').trim();
 if(/[ÃÂ]/u.test(name)&&[...name].every(c=>c.codePointAt(0)<=255)){
  try{const repaired=new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from([...name],c=>c.codePointAt(0)));if(repaired&&!/[\u0000-\u001f\u007f-\u009f]/u.test(repaired))name=repaired.normalize('NFC')}catch{}
 }
 return name;
}
