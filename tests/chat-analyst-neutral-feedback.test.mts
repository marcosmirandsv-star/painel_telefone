import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'

const source=readFileSync(new URL('../src/app/api/clickdesk/my-neutral-feedback/route.ts',import.meta.url),'utf8')
const compiled=ts.transpileModule(source.replace(/^import[^\r\n]*\r?\n/gm,'').replace(/export /g,''),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText
const own='analyst-1',hash='a'.repeat(64),ticket='1141414'
function harness({management=false,foreign=false,stale=false,decision=true,verified=true,report=true,excluded=true,decisionKind='exclude_system'}={}){
 let privileged=0, writes=0
 const queries:Array<{table:string;filters:Record<string,unknown>}>= []
 const make=(table:string)=>{
  const filters:Record<string,unknown>={}
  queries.push({table,filters})
  const chain={
   select(){return chain},eq(k:string,v:unknown){filters[k]=v;return chain},lte(k:string,v:unknown){filters[k]=v;return chain},order(){return chain},limit(){return chain},
   insert(){writes++;throw Error('write forbidden')},
   async maybeSingle(){
    const identity={ticket_id:ticket,analyst_id:own,source_hash:hash,original_label:'Neutro'}
    const data=table==='clickdesk_official_period_votes'?(foreign?{...identity,analyst_id:'other'}:identity):
      table==='clickdesk_event_ratings'?(stale?{...identity,source_hash:'b'.repeat(64)}:identity):
      table==='clickdesk_neutral_management_decisions'?(decision?{created_at:'2026-12-07T19:00:00Z',decision:decisionKind,reason:'Justificativa real da gestão'}:null):
      table==='clickdesk_neutral_reviews'?{...identity,status:verified?'verified':'pending',exclusion_eligible:excluded}:
      table==='clickdesk_neutral_audit_reports'?(report?{finished_at:'2026-12-07T18:00:00Z',report:{context:'Contexto do ticket',classification:{primary_cause:'Sistema'},final_opinion:'Conclusão preservada',evidence:[{quote:'Trecho literal',interpretation:'Leitura'}],competencies:'Clareza observada',actions:[{owner:'analista',action:'Acolher a dificuldade'},{owner:'gestão',action:'Informação interna'}],manager_reason:'confidencial',responsibilities:{manager:'interno',analyst:'Sem contribuição relevante'}}}:null):null
    return {data,error:null}
   }
  };return chain
 }
 class ApiError extends Error{constructor(public status:number,message:string){super(message)}}
 const GET=runInNewContext(compiled+'\nGET',{URL,Date,Response,ApiError,isChatProductionEnabled:()=>true,
  authorizeClickDeskSessionClient:async()=>({isManagement:management,chatAnalystId:own,admin:{from:make}}),
  productionReadAdmin:()=>{privileged++;return {from:make}},
  handle:async(fn:()=>Promise<Response>)=>{try{return await fn()}catch(error){return Response.json({erro:(error as Error).message},{status:(error as ApiError).status||503})}},json:Response.json}) as (r:Request)=>Promise<Response>
 return {run:(extra='')=>GET(new Request('https://example.test/?start=2026-12-01&end=2026-12-07&ticket_id='+ticket+extra)),stats:()=>({privileged,writes,queries})}
}

test('only individual current owner can see the limited saved feedback projection',async()=>{
 const h=harness(),r=await h.run()
 assert.equal(r.status,200)
 assert.deepEqual(await r.json(),{available:true,analysis:{context:'Contexto do ticket',primary_cause:'Sistema',analyst_responsibility:'Sem contribuição relevante',competencies:'Clareza observada',actions:['Acolher a dificuldade'],evidence:[{quote:'Trecho literal',interpretation:'Leitura'}],final_opinion:'Conclusão preservada'},management:{decision:'exclude_system',reason:'Justificativa real da gestão',decided_at:'2026-12-07T19:00:00Z'},excluded:true})
 assert.equal(h.stats().writes,0)
 const queries=h.stats().queries
 assert.equal(queries[0].filters.analyst_id,own)
 assert.equal(queries[0].filters.period_start,'2026-12-01')
 assert.equal(queries[0].filters.period_end,'2026-12-07')
 assert.equal(queries.find(q=>q.table==='clickdesk_neutral_audit_reports')?.filters.finished_at,'2026-12-07T19:00:00Z')
})
test('reject foreign owner, management, and arbitrary extra parameters before privileged read',async()=>{
 for(const options of [{foreign:true},{management:true}]){
  const h=harness(options),r=await h.run();assert.ok([403,404].includes(r.status));assert.equal(h.stats().privileged,0)
 }
 const h=harness();assert.equal((await h.run('&analyst_id=other')).status,400);assert.equal(h.stats().privileged,0)
})
test('do not share stale, undecided, unverified or inconsistent decisions',async()=>{
 for(const options of [{stale:true},{decision:false},{verified:false},{excluded:false}]){
  const h=harness(options),r=await h.run();assert.equal(r.status,200);assert.deepEqual(await r.json(),{available:false});assert.equal(h.stats().writes,0)
 }
})

test('manual decision remains visible without inventing a report; retained decision remains distinct',async()=>{
 const manual=await harness({report:false}).run();assert.deepEqual(await manual.json(),{available:true,analysis:null,management:{decision:'exclude_system',reason:'Justificativa real da gestão',decided_at:'2026-12-07T19:00:00Z'},excluded:true})
 const retained=await harness({decisionKind:'retain',excluded:false}).run();const data=await retained.json();assert.equal(data.available,true);assert.equal(data.excluded,false);assert.equal(data.management.decision,'retain')
})
