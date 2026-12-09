import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
const source=readFileSync(new URL('../src/app/api/clickdesk/vision360-auto/[slot]/route.ts',import.meta.url),'utf8')
const compiled=ts.transpileModule(source.replace(/^import[^\r\n]*\r?\n/gm,'').replace(/export /g,''),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText
const plain=(x:unknown)=>JSON.parse(JSON.stringify(x))
function harness({role='master',admit=true,cron=false,outcome='convergent_review',workerStatus=200,pilotComplete=false}={}){
 const calls:Array<{name:string;args:unknown}>=[],updates:Array<{payload:unknown;filters:Record<string,unknown>}>=[],workerIds:string[]=[],regularCalls:string[]=[],reconcileCalls:unknown[]=[]
 let admitted=false
 const admin={async rpc(name:string,args:unknown){
  calls.push({name,args:plain(args)})
  if(name==='vision360_auto_completed_20261202')return {data:pilotComplete,error:null}
  if(name.startsWith('admit_')){const ok=admit&&!admitted;admitted=true;return {data:ok,error:null}}
  return {data:outcome,error:null}
 },from(table:string){
  assert.equal(table,'vision360_auto_six_requests')
  const filters:Record<string,unknown>={}
  const chain={update(payload:unknown){updates.push({payload:plain(payload),filters});return chain},eq(k:string,v:unknown){filters[k]=v;return chain},select(){return chain},async single(){return {data:{ticket_id:'1097741'},error:null}}}
  return chain
 }}
 class ApiError extends Error{constructor(public status:number,message:string){super(message)}}
 class FixedDate extends Date{static now(){return Date.parse('2026-12-08T13:00:00Z')}}
 const runtime=runInNewContext(compiled+'\n({POST,GET})',{Date:FixedDate,Request,Response,process:{env:{VERCEL_ENV:'production',NEXT_PUBLIC_SUPABASE_URL:'https://qmetbydkepfdgfqkdkai.supabase.co',CRON_SECRET:'test-only'}},ApiError,adminClient:()=>admin,authorizeManager:async()=>({admin,role,userId:'master-id'}),isCxCron:()=>cron,handle:async(fn:()=>Promise<Response>)=>{try{return await fn()}catch(e){return Response.json({erro:(e as Error).message},{status:(e as ApiError).status||500})}},executeReconcile:async(req:Request)=>{reconcileCalls.push(await req.json());return Response.json({status:'done'})},executeRegular:async(req:Request)=>{regularCalls.push(req.url);return Response.json({status:'idle'})},executeWorker:async(req:Request)=>{const body=await req.json();workerIds.push(body.ticket_id);return new Response(null,{status:workerStatus})}})
 const post=(slot:string,body:unknown)=>runtime.POST(new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),{params:Promise.resolve({slot})})
 const get=(slot:string)=>runtime.GET(new Request('https://example.test'),{params:Promise.resolve({slot})})
 return {post,get,calls,updates,workerIds,regularCalls,reconcileCalls}
}
test('Master explicitly retries only the stopped 503 ticket; original request history is not overwritten',async()=>{
 const h=harness(),body={ticket_id:'1097741',action:'retry_provider_503'},r=await h.post('3',body)
 assert.equal(r.status,200)
 assert.deepEqual(h.workerIds,['1097741'])
 assert.deepEqual(h.calls[0],{name:'admit_vision360_provider_503_retry',args:{p_ticket:'1097741',p_requested_by:'master-id'}})
 assert.deepEqual(h.updates[0].filters,{ticket_id:'1097741',retry_status:'running'})
 assert.equal((h.updates[0].payload as Record<string,unknown>).retry_status,'done')
 assert.ok(!Object.hasOwn(h.updates[0].payload as object,'status'))
 assert.ok(!Object.hasOwn(h.updates[0].payload as object,'worker_http_status'))
 await h.post('3',body)
 assert.equal(h.workerIds.length,1)
})
test('deny another slot or non-Master before admission; denial never calls the worker',async()=>{
 const a=harness(),b=harness({role:'coordinator'}),c=harness({admit:false})
 assert.equal((await a.post('4',{ticket_id:'1098478',action:'retry_provider_503'})).status,400)
 assert.equal((await b.post('3',{ticket_id:'1097741',action:'retry_provider_503'})).status,403)
 assert.equal(a.calls.length+b.calls.length,0)
 await c.post('3',{ticket_id:'1097741',action:'retry_provider_503'})
 assert.equal(c.workerIds.length,0)
})
test('cron never selects explicit retry; unsuccessful outcome settles once as stopped',async()=>{
 const c=harness({cron:true,admit:false});await c.get('3')
 assert.equal(c.calls.filter(x=>x.name==='vision360_auto_completed_20261202').length,6)
 assert.equal(c.calls.at(-1)?.name,'admit_vision360_auto_six_20261202')
 assert.equal(c.regularCalls.length,0)
 const h=harness({outcome:'technical_stop'}),r=await h.post('3',{ticket_id:'1097741',action:'retry_provider_503'})
 assert.equal(r.status,503)
 assert.equal((h.updates[0].payload as Record<string,unknown>).retry_status,'stopped')
 assert.equal(h.workerIds.length,1)
})

test('completed pilot uses regular queue without new schedules or pilot execution',async()=>{
 const h=harness({cron:true,pilotComplete:true}),r=await h.get('4')
 assert.equal(r.status,200)
 assert.equal(h.calls.length,6)
 assert.ok(h.calls.every(x=>x.name==='vision360_auto_completed_20261202'))
 assert.equal(h.regularCalls.length,1)
 assert.equal(h.workerIds.length+h.updates.length,0)
})

test('expired pilot cron reuses existing reconciliation route; no pilot or analysis call',async()=>{
 const h=harness({cron:true}),r=await h.get('7');assert.equal(r.status,200)
 assert.deepEqual(plain(h.reconcileCalls),[{rated_only:true,dry_run:false,limit:12}])
 assert.equal(h.calls.length+h.workerIds.length+h.regularCalls.length,0)
})
