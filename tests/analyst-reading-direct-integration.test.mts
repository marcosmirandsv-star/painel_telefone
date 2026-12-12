import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import {runAnalystOnDemand,onDemandRating,retryableProviderError} from '../src/lib/analyst-on-demand.ts'

const source=readFileSync(new URL('../src/app/api/clickdesk/analyst-reading/route.ts',import.meta.url),'utf8')
const compiled=ts.transpileModule(source.replace(/^import[^\r\n]*\r?\n/gm,'').replace(/export /g,''),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText
function setup(own=true,pendingReason='',historicalCycle=false,neutral=false){
 const analyst='person',hash='a'.repeat(64),vote={ticket_id:'1157713',analyst_id:analyst,team_id:'team',source_hash:hash,original_label:neutral?'Neutro':'Ótimo',sentiment:neutral?'negative':'positive',rated_at:'2026-12-11T14:20:00.000Z'}
 let state='new',calls=0,proofs=0,stored:unknown=null;const diagnostics:unknown[]=[]
 const admin={from(name:string){const filters:Record<string,unknown>={};const chain={select(){return chain},eq(k:string,v:unknown){filters[k]=v;return chain},order(){return chain},limit(){return chain},async upsert(){proofs++;return {error:null}},async maybeSingle(){let data:unknown=null
  if(name==='clickdesk_official_period_votes')data=filters.analyst_id===analyst?vote:null
  if(name==='clickdesk_event_ratings')data=vote
  if(name==='clickdesk_final_ticket_pending'&&pendingReason)data={ticket_id:'1157713',reason:pendingReason}
  if(name==='chat_analysts')data={name:'João Pedro Vianey'}
  if(name==='clickdesk_analyst_readings'&&state==='done')data={status:'completed',result:stored}
  return {data,error:null}},then(resolve:(v:unknown)=>void){return Promise.resolve({data:name==='chat_analysts'?[{id:analyst,name:'João Pedro Vianey',team_id:'team',active:true}]:[],error:null}).then(resolve)}};return chain},
  async rpc(name:string,args:Record<string,unknown>){if(name==='claim_analyst_reading')return {data:state==='done'?{status:'available',analysis:stored}:{status:'claimed',token:'lease'},error:null};if(name==='finish_analyst_reading'){if(args.p_error)state='failed';else{state='done';stored=args.p_result}return {data:true,error:null}}throw Error(name)}}
 class ApiError extends Error{constructor(public status:number,message:string){super(message)}}
 const runtime=runInNewContext(compiled+'\n({POST})',{ApiError,URL,Date,Set,Response,AbortSignal,console:{info:(_event:string,data:unknown)=>diagnostics.push(data)},fetch:async()=>Response.json({}),isChatProductionEnabled:()=>true,
  authorizeClickDeskSessionClient:async()=>({isManagement:false,chatAnalystId:own?analyst:'other',admin}),productionReadAdmin:()=>admin,
  handle:async(fn:()=>Promise<Response>)=>{try{return await fn()}catch(error){return Response.json({error:(error as Error).message},{status:(error as ApiError).status||503})}},json:Response.json,
  verifyAnalystDirectSource:async()=>({ok:true,historicalCycle,owner:{message_id:'m1'},structuredSource:()=>({transcript:'verified',referenceComparison:{all_reference_messages_equivalent:true},messages:[]}),proof:{sourceVersion:'v1',lastMessageAt:'2026-12-11T14:19:00Z',cutoff:'2026-12-11T14:20:50Z',closedAt:'2026-12-11T14:20:30Z'}}),
  loadNeutralAuditSource:async()=>({transcript:'verified',referenceComparison:{all_reference_messages_equivalent:true},messages:[]}),hashTranscript:()=>hash,
  preparePilotEvidence:()=>({ready:true}),requestNeutralAuditModel:()=>{throw Error('transport should be invoked only by professional generator')},generateProfessionalReading:async(_prepared:unknown,key:string,model:string,_fetch:unknown,_deadline:number,transport:unknown)=>{assert.equal(key,'neutral-key');assert.equal(model,'neutral-model');assert.equal(typeof transport,'function');calls++;if(calls===1)throw Error('professional_provider_http_503');return {context:{text:'parecer'},maintain:[],improve:[],next_steps:[]}},
  onDemandRating,runAnalystOnDemand,retryableProviderError,process:{env:{GOOGLE_API_KEY:'neutral-key',GEMINI_MODEL:'neutral-model',GEMINI_API_KEY:'different-key',CX360_MODEL:'different-model'}},
 }) as {POST:(request:Request)=>Promise<Response>}
 return {post:()=>runtime.POST(new Request('https://example.test/api',{method:'POST',body:JSON.stringify({ticket_id:'1157713',start:'2026-12-01',end:'2026-12-31'})})),stats:()=>({calls,proofs}),diagnostics}
}
test('sem ledger: comprova fonte, enfrenta 503, recupera e reutiliza parecer',async()=>{
 const h=setup();assert.equal((await h.post()).status,503)
 const second=await h.post();assert.equal(second.status,200);assert.equal((await second.json()).status,'available')
 const third=await h.post();assert.equal((await third.json()).status,'available');assert.equal(h.stats().calls,2);assert.equal(h.stats().proofs,3)
})
test('outro analista é recusado antes de verificar fonte ou chamar modelo',async()=>{const h=setup(false);assert.equal((await h.post()).status,404);assert.deepEqual(h.stats(),{calls:0,proofs:0})})
test('exceção só admite ciclo histórico comprovado para pendência específica e não neutra',async()=>{
 const good=setup(true,'rated_attribution_unverified',true);assert.equal((await good.post()).status,503);assert.equal(good.stats().calls,1)
 for(const h of [setup(true,'rated_attribution_unverified',false),setup(true,'history_incomplete',true),setup(true,'rated_attribution_unverified',true,true)]){assert.equal((await h.post()).status,409);assert.equal(h.stats().calls,0);assert.equal(h.stats().proofs,0)}
})
test('registra etapa de bloqueio sem conteúdo da conversa',async()=>{
 const h=setup(true,'rated_attribution_unverified',false);assert.equal((await h.post()).status,409)
 assert.match(JSON.stringify(h.diagnostics),/source_evidence/);assert.doesNotMatch(JSON.stringify(h.diagnostics),/mensagem do cliente|João Pedro/)
})
