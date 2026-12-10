import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
const source=readFileSync(new URL('../src/app/api/clickdesk/vision360-worker/route.ts',import.meta.url),'utf8')
const compiled=ts.transpileModule(source.replace(/^import[^\r\n]*\r?\n/gm,'').replace(/export /g,''),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText
const plain=(x:unknown)=>JSON.parse(JSON.stringify(x))
const id='9999999',hash='a'.repeat(64),at='2026-11-20T18:00:00Z',cutoff='2026-11-20T18:00:43.000Z',closed='2026-11-20T18:00:35.000Z',last='2026-11-20T18:00:30Z'
const candidate={ticket_id:id,analyst_id:'person',team_id:'team',occurred_date:'2026-11-20',satisfaction_label:'negative',analyst_name:'Analista',rated_at:at,source_hash:hash,last_public_message_id:'message',last_public_at:last,evidence_version:'ledger-v1',original_label:'Ruim'}
const work={...candidate,status:'pending',attempts:0,lease_token:null,lease_until:null}
function harness({auth=true,production=true,gaps=[] as string[],empty=false,changed=false,neutral=false,candidates=1,elapsed=0,failed=false,delayed=false,earlier=false,wrongRatingDate=false,dispatchToken=false,tokenValid=true,main=true,exerciseSnapshot=false,warmSnapshot=false}={}){
 const calls:Array<{name:string;args:unknown}>=[],updates:Array<{table:string;payload:unknown;filters:Record<string,unknown>}>=[],claimed:string[]=[]
 let selected=0,clock=Date.now(),selectedId=id,consumed=false,sourceCalls=0,snapshotLoads=0
 class Clock extends Date{static now(){return clock}}
 const dates=delayed?{occurred_date:'2026-11-18',last_public_at:'2026-11-18T18:00:30Z'}:{}
 const selectedCandidate={...candidate,...dates}
 const selectedWork={...work,...dates}
 const tables:Record<string,unknown>={clickdesk_360_work_queue:selectedWork,clickdesk_final_ticket_ledger:{...selectedCandidate,area:'Fiscal',rating_timestamp_warning:false},clickdesk_event_ratings:{...candidate,occurred_date:earlier?'2026-11-17':wrongRatingDate?'2026-11-21':candidate.occurred_date,sentiment:'negative',source_hash:changed?'b'.repeat(64):hash},chat_analysts:{name:'Analista',active:true,team_id:'team'},clickdesk_final_ticket_pending:null,clickdesk_qualitative_analyses:null}
 const snapshotRow={exact_rated_at:cutoff,closed_at:closed,source_version:'source-v1'}
 if(warmSnapshot)tables.clickdesk_360_verified_conversations=snapshotRow
 const admin={
  async rpc(name:string,args:unknown){calls.push({name,args:plain(args)})
   if(name==='consume_vision360_dispatch_token'){const ok=tokenValid&&!consumed;consumed=true;return {data:ok,error:null}}
   if(name==='next_vision360_automatic_candidate'){if(empty||selected>=candidates)return {data:[],error:null};selectedId=String(Number(id)+selected++);return {data:[{...selectedCandidate,ticket_id:selectedId,original_label:neutral?'Neutro':'Ruim'}],error:null}}
   if(name==='save_vision360_verified_conversation'){tables.clickdesk_360_verified_conversations=snapshotRow;return {data:true,error:null}}
   if(name==='claim_vision360_automatic_work')return {data:[{...selectedWork,ticket_id:selectedId,status:'processing',attempts:1,lease_token:'lease'}],error:null}
   return {data:true,error:null}
  },
  from(table:string){const filters:Record<string,unknown>={},chain={select(){return chain},eq(k:string,v:unknown){filters[k]=v;return chain},is(k:string,v:unknown){filters[k]=v;return chain},gt(){return chain},update(payload:unknown){updates.push({table,payload:plain(payload),filters});if(table==='clickdesk_360_work_queue')tables[table]={...selectedWork,...(payload as object)};return chain},async single(){return {data:tables[table],error:null}},async maybeSingle(){return {data:tables[table],error:null}},then(resolve:(v:unknown)=>unknown){return Promise.resolve({error:null}).then(resolve)}};return chain}
 }
 const runner=async(options:any)=>{const result=await options.store.claim(options.ids[0]);if(result){claimed.push(result.ticket_id);const ctx=await options.store.context(result);assert.equal(ctx.ledgerMatches,true);assert.equal(ctx.exact.cutoff,cutoff);if(exerciseSnapshot){await options.store.loadVerifiedEvidence(result,ctx);await options.store.loadVerifiedEvidence(result,ctx)}clock+=elapsed}return {results:[{ticket_id:options.ids[0],status:result?(failed?'failed':'done'):'not_pending'}],csat_changed:false}}
 const runtime=runInNewContext(compiled+'\n({GET,POST})',{URL,Request,Response,Date:Clock,AbortSignal,DOMException,console,process:{env:{VERCEL_ENV:production?'production':'preview',VERCEL_GIT_COMMIT_REF:main?'main':'preview',NEXT_PUBLIC_SUPABASE_URL:'https://qmetbydkepfdgfqkdkai.supabase.co',CLICKDESK_API_KEY:'fake',CLICKDESK_ACCOUNT_ID:'fake'}},isCxCron:()=>auth,adminClient:()=>admin,record:(v:unknown)=>v&&typeof v==='object'&&!Array.isArray(v)?v:{},fetch:async()=>{sourceCalls++;return Response.json({id,updated_at:'source-v1',closed_at:closed,satisfaction:{rated_at:cutoff}})},readEvidence:async()=>({gaps,prepared:{ready:true,cutoff}}),encodeVerifiedSnapshot:()=>({transcript_text:'[]',transcript_hash:hash,coverage:{}}),decodeVerifiedSnapshot:()=>{snapshotLoads++;return {gaps:[],prepared:{ready:true,cutoff}}},transientProfessionalFailure:()=>false,professionalRetryDelay:()=>300000,runActivation:runner})
 const get=()=>runtime.GET(new Request('https://example.test/api/clickdesk/vision360-worker?ticket_id=untrusted',dispatchToken?{headers:{'X-Vision360-Dispatch':'c'.repeat(64)}}:undefined))
 const post=(ticket_id:string)=>runtime.POST(new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticket_id})}))
 return {get,post,calls,updates,claimed,sourceCalls:()=>sourceCalls,snapshotLoads:()=>snapshotLoads}
}
test('automatic GET is cron-only and production-only; manual POST retains pilot scope',async()=>{
 const a=harness({auth:false}),b=harness({production:false}),c=harness()
 assert.equal((await a.get()).status,401);assert.equal((await b.get()).status,403);assert.equal((await c.post(id)).status,400)
 assert.equal(a.calls.length+b.calls.length+c.calls.length,0)
})
test('one selected official vote uses existing exact-proof worker; URL ticket ignored',async()=>{
 const h=harness(),r=await h.get()
 assert.equal(r.status,200);assert.deepEqual(h.claimed,[id])
 assert.deepEqual(h.calls[0],{name:'next_vision360_automatic_candidate',args:{p_ticket:null}})
 assert.deepEqual(h.calls[1],{name:'claim_vision360_automatic_work',args:{p_ticket:id,p_rating_hash:hash,p_exact_rated_at:cutoff,p_closed_at:closed,p_last_message_id:'message',p_last_public_at:new Date(last).toISOString(),p_ledger_version:'ledger-v1',p_source_version:'source-v1'}})
 assert.equal(h.updates.length,0)
})
test('unverified transcript or changed rating is deferred without admission or model call',async()=>{
 for(const config of [{gaps:['source_messages_not_corroborated']},{changed:true}]){
  const h=harness(config);assert.equal((await h.get()).status,200);assert.equal(h.claimed.length,0)
  assert.equal(h.calls.length,2);assert.equal(h.updates.length,1)
  assert.equal((h.updates[0].payload as Record<string,unknown>).error_code,'automatic_preflight_gap')
  assert.deepEqual(h.updates[0].filters,{ticket_id:id,status:'pending',attempts:0,lease_token:null,lease_until:null})
 }
})
test('no candidate is idle; neutral never enters the positive/negative routine',async()=>{
 const a=harness({empty:true}),b=harness({neutral:true})
 assert.deepEqual(await (await a.get()).json(),{status:'idle'})
 assert.equal((await b.get()).status,503)
 assert.equal(a.claimed.length+b.claimed.length,0)
})

test('one cron dispatch processes at most six distinct eligible candidates sequentially',async()=>{
 const h=harness({candidates:8}),r=await h.get();assert.equal(r.status,200)
 assert.deepEqual(h.claimed,['9999999','10000000','10000001','10000002','10000003','10000004'])
 assert.equal(h.calls.filter(x=>x.name==='claim_vision360_automatic_work').length,6)
})
test('do not start a second ticket beyond start window or after technical failure',async()=>{
 for(const config of [{candidates:4,elapsed:120001},{candidates:4,failed:true}]){
  const h=harness(config);await h.get();assert.deepEqual(h.claimed,[id]);assert.equal(h.calls.length,2)
 }
})

test('later official rating admits the original attendance identity without changing its date',async()=>{
 const h=harness({delayed:true});assert.equal((await h.get()).status,200);assert.deepEqual(h.claimed,[id]);assert.equal(h.updates.length,0)
 assert.equal((h.calls[1].args as Record<string,unknown>).p_last_public_at,'2026-11-18T18:00:30.000Z')
})
test('earlier rating or inconsistent rating date still blocks admission',async()=>{
 for(const config of [{delayed:true,earlier:true},{delayed:true,wrongRatingDate:true}]){const h=harness(config);await h.get();assert.equal(h.claimed.length,0);assert.equal(h.updates.length,1)}
})

test('use idle runtime after the former 60 second window, preserving 155 seconds for the next attempt',async()=>{
 const h=harness({candidates:8,elapsed:61000});await h.get();assert.deepEqual(h.claimed,[id,'10000000'])
 const boundary=harness({candidates:8,elapsed:120000});await boundary.get();assert.deepEqual(boundary.claimed,[id,'10000000'])
})

test('single-use recovery authorization is production main only and cannot authorize POST',async()=>{
 const h=harness({auth:false,dispatchToken:true});assert.equal((await h.get()).status,200);assert.deepEqual(h.claimed,[id]);assert.equal(h.calls[0].name,'consume_vision360_dispatch_token');assert.equal((await h.get()).status,401);assert.equal((await h.post(id)).status,401);assert.equal(h.claimed.length,1)
 for(const config of [{production:false},{main:false},{tokenValid:false}]){const x=harness({auth:false,dispatchToken:true,...config});assert.equal((await x.get()).status,config.tokenValid===false?401:403);assert.equal(x.claimed.length,0)}
})
test('recovery signals uncertain or failed work to the scheduler as a technical stop',async()=>{
 const h=harness({auth:false,dispatchToken:true,failed:true,candidates:4});assert.equal((await h.get()).status,503);assert.equal(h.claimed.length,1)
})

test('cold regular work persists the verified conversation once; warm work never calls ClickDesk',async()=>{
 const cold=harness({exerciseSnapshot:true});assert.equal((await cold.get()).status,200);assert.equal(cold.sourceCalls(),1);assert.equal(cold.calls.filter(x=>x.name==='save_vision360_verified_conversation').length,1);assert.equal(cold.snapshotLoads(),2)
 const warm=harness({exerciseSnapshot:true,warmSnapshot:true});assert.equal((await warm.get()).status,200);assert.equal(warm.sourceCalls(),0);assert.equal(warm.calls.filter(x=>x.name==='save_vision360_verified_conversation').length,0);assert.equal(warm.snapshotLoads(),3)
})
