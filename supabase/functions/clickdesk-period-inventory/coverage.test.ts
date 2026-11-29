export function contiguousCoverage(parts:{created_from:string,created_to:string}[],cutoff:string):boolean{
 if(!parts.length)return false
 const sorted=[...parts].sort((a,b)=>a.created_from.localeCompare(b.created_from))
 for(let i=0;i<sorted.length;i++){
 const p=sorted[i],start=Date.parse(p.created_from),end=Date.parse(p.created_to)
 if(!Number.isFinite(start)||!Number.isFinite(end)||start>end)return false
 if(i&&start!==Date.parse(sorted[i-1].created_to)+86400000)return false
 }
 return sorted[sorted.length-1].created_to===cutoff
}

import {strict as assert} from 'node:assert';
const p=(created_from,created_to)=>({created_from,created_to});
const cases=[
 ['continuous',[p('2026-11-01','2026-11-15'),p('2026-11-16','2026-11-29')],true],
 ['gap',[p('2026-11-01','2026-11-15'),p('2026-11-17','2026-11-29')],false],
 ['overlap',[p('2026-11-01','2026-11-16'),p('2026-11-16','2026-11-29')],false],
 ['missing tail',[p('2026-11-01','2026-11-22')],false],
 ['empty',[],false],
 ['invalid interval',[p('2026-11-30','2026-11-29')],false],
 ['unordered',[p('2026-11-16','2026-11-29'),p('2026-11-01','2026-11-15')],true]
];
for(const [name,parts,expected] of cases)assert.equal(contiguousCoverage(parts,'2026-11-29'),expected,name);
