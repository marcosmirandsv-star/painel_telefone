import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import {proveExactRating} from '../src/lib/vision360-activation/exact-time.mjs'
import {finalHumanTicket,object,text} from '../src/lib/clickdesk-final-owner.ts'
const source=readFileSync(new URL('../src/app/api/clickdesk/reconcile/route.ts',import.meta.url),'utf8')
const compiled=ts.transpileModule(source.replace(/^import[^\r\n]*\r?\n/gm,'').replace(/export /g,''),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText
const id='9999999',hash='a'.repeat(64),rated='2026-12-01T12:00:45Z',closed='2026-12-01T12:00:30Z',at='2026-12-01T12:00:20Z'
const candidate={ticket_id:id,analyst_id:'analyst',team_id:'team',occurred_date:'2026-12-01',rated_at:'2026-12-01T12:00:00Z',sentiment:'negative',original_label:'Ruim',source_hash:hash}
const msg={id:'m1',author:{name:'Analista',type:'agent'},author_type:'agent',visibility:'public',created_at:at,body:'Orientação técnica suficiente'}
function harness({internal=true,production=true,ai=false,wrongOwner=false,changed=false,limited=false,busy=false}={}){
 const calls:Array<{name:string;args:unknown}>=[],saved:Record<string,unknown>[]=[],releases:unknown[]=[]
 const event={id:'e1',field:'status',old:'open',new:'closed',actor_type:ai?'ai':'user',actor:{name:ai?'Assistente':'Analista'},created_at:closed}
 const rating={rating:2,label:'Ruim',sentiment:'negative',rated_at:rated,history:[{rating:2,sentiment:'negative',rated_at:rated}]}
 const ticket={id,status:'closed',closed_at:closed,updated_at:'2026-12-01T12:01:00Z',messages:[msg],satisfaction:rating}
 const admin={async rpc(name:string,args:unknown){calls.push({name,args})
  if(name==='claim_clickdesk_reconciliation_cycle')return {data:busy?null:'lease',error:null}
  if(name==='current_rated_reconcile_candidates')return {data:[{...candidate,analyst_id:wrongOwner?'other':'analyst'}],error:null}
  if(name==='save_current_rated_reconcile'){saved.push(args as Record<string,unknown>);return {data:true,error:null}}
  throw Error(name)
 },from(table:string){if(table==='chat_analysts')return {select:async()=>({data:[{id:'analyst',name:'Analista',team_id:'team',active:true}],error:null})}
  assert.equal(table,'clickdesk_reconciliation_cycle')
  const chain={update(p:unknown){releases.push(p);return chain},eq(){return chain},then(resolve:(v:unknown)=>unknown){return Promise.resolve({error:null}).then(resolve)}};return chain
 }}
 class ApiError extends Error{constructor(public status:number,message:string){super(message)}}
 const runtime=runInNewContext(compiled+'\n({POST})',{Request,Response,Date,AbortSignal,console:{info(){}},randomUUID:()=>id,
 process:{env:{VERCEL_ENV:production?'production':'preview',VERCEL_GIT_COMMIT_REF:'main',NEXT_PUBLIC_SUPABASE_URL:'https://qmetbydkepfdgfqkdkai.supabase.co',CLICKDESK_API_KEY:'test',CLICKDESK_ACCOUNT_ID:'test'}},
 isChatProductionEnabled:()=>true,isCxCron:()=>internal,ApiError,handle:async(fn:()=>Promise<Response>)=>{try{return await fn()}catch(e){return Response.json({error:(e as Error).message},{status:(e as ApiError).status||500})}},json:(body:unknown)=>Response.json(body),productionReadAdmin:()=>admin,
 finalHumanTicket,object,text,proveExactRating,readTicketHistory:async()=>({messages:[msg],events:[event],ticket,complete:true}),
 fetch:async()=>limited?new Response(null,{status:429}):Response.json({...ticket,updated_at:changed?'2026-12-01T12:02:00Z':ticket.updated_at})})
 const post=(body:unknown={rated_only:true,dry_run:false,limit:12})=>runtime.POST(new Request('https://example.test',{method:'POST',body:JSON.stringify(body)}))
 return {post,calls,saved,releases}
}
test('current rated reconciliation only accepts authenticated production cron and bounded scope',async()=>{
 for(const config of [{internal:false},{production:false}]){const h=harness(config);assert.equal((await h.post()).status,403);assert.equal(h.calls.length,0)}
 const h=harness();assert.equal((await h.post({rated_only:true,dry_run:false,limit:13})).status,400)
 assert.equal((await h.post({rated_only:true,dry_run:false,limit:1,ticket_id:id})).status,400)
})
test('verified closure and exact official vote are persisted once through existing ledger path',async()=>{
 const h=harness(),body=await (await h.post()).json();assert.equal(body.confirmed,1);assert.equal(h.saved.length,1)
 assert.equal(h.saved[0].p_rating_hash,hash)
 const row=h.saved[0].p_row as Record<string,unknown>;assert.equal(row.exact_rated_at,new Date(rated).toISOString());assert.equal(row.exact_closed_at,new Date(closed).toISOString());assert.equal(row.message_id,'m1');assert.equal(h.releases.length,1)
})
test('AI closure, wrong owner or changed detail are deferred rather than credited',async()=>{
 for(const config of [{ai:true},{wrongOwner:true},{changed:true}]){const h=harness(config),body=await (await h.post()).json();assert.equal(body.confirmed,0);assert.equal(body.deferred,1);assert.equal((h.saved[0].p_row as Record<string,unknown>).confirmed,false)}
})
test('rate limit stops without persisting attribution, occupied lease skips all reads',async()=>{
 const h=harness({limited:true});const body=await (await h.post()).json();assert.equal(body.stop,'clickdesk_http_429');assert.equal(h.saved.length,0);assert.equal(h.releases.length,1)
 const b=harness({busy:true});assert.equal((await (await b.post()).json()).status,'busy');assert.equal(b.calls.length,1)
})
