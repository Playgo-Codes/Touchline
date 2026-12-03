export function timeBlockInterval(rows,{replicates=1000,minBlocks=12}={}){
 const week=7*86400000,anchor=Date.UTC(1970,0,5),groups=new Map();
 for(const r of rows){const t=Date.parse(r.kickoff);if(!Number.isFinite(t)||!Number.isFinite(r.gain))continue;const k=Math.floor((t-anchor)/week),b=groups.get(k)||{sum:0,n:0};b.sum+=r.gain;b.n++;groups.set(k,b);}
 const blocks=[...groups.entries()].sort((a,b)=>a[0]-b[0]).map(x=>x[1]);
 const n=blocks.reduce((s,b)=>s+b.n,0),mean=n?blocks.reduce((s,b)=>s+b.sum,0)/n:null;
 const base={method:'UTC calendar-week cluster bootstrap',blocks:blocks.length,sampleSize:n,mean,lower95:null,upper95:null,replicates:0};
 if(blocks.length<minBlocks||n!==rows.length)return {...base,state:'insufficient-evidence'};
 let seed=0x91e10da5;const random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296;};
 const samples=[];for(let i=0;i<replicates;i++){let sum=0,count=0;for(let j=0;j<blocks.length;j++){const b=blocks[Math.floor(random()*blocks.length)];sum+=b.sum;count+=b.n;}samples.push(sum/count);}
 samples.sort((a,b)=>a-b);return {...base,state:'exploratory',replicates,lower95:samples[Math.floor(.025*(replicates-1))],upper95:samples[Math.ceil(.975*(replicates-1))]};
}
