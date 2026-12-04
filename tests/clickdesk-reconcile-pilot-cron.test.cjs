const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const ts = require('typescript')
const source = fs.readFileSync('src/app/api/clickdesk/reconcile-audit-pilot-cron/route.ts','utf8')
const code = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
const slot = '2026-12-04T01:25:00Z'
function setup({authenticated=true,now=slot,env=true,failClose=false,throwExecutor=false}={}){
 let executions=0,closed=0,body=null
 const ctx={exports:{},Request,Response,URL,console:{error:()=>{}},process:{env:env?{VERCEL_ENV:'production',NEXT_PUBLIC_SUPABASE_URL:'https://qmetbydkepfdgfqkdkai.supabase.co',CRON_SECRET:'fixture'}:{}},Date:class extends Date{static now(){return Date.parse(now)}}}
 ctx.require=(id)=>{
  if(id==='@/lib/cx360-diagnostics-server')return {isCxCron:()=>authenticated}
  if(id==='@/lib/clickdesk-final-owner-server')return {productionReadAdmin:()=>({from:()=>({update:()=>({eq:()=>({select:()=>({single:async()=>{closed++;return failClose?{error:{}}:{data:{enabled:false}}}})})})})})}
  if(id==='../reconcile-audit-sample/route')return {POST:async req=>{executions++;body=await req.json();assert.equal(req.headers.get('Authorization'),'Bearer fixture');if(throwExecutor)throw Error('fixture');return Response.json({status:'done'})}}
  throw Error(id)
 }
 vm.runInNewContext(code,ctx)
 return {get:ctx.exports.GET,counts:()=>({executions,closed,body})}
}
const request=()=>new Request('https://example.test/api/clickdesk/reconcile-audit-pilot-cron')
test('cron denies unauthenticated, preview, early and expired requests without execution',async()=>{
 for(const setting of [{authenticated:false},{env:false},{now:'2026-12-04T01:19:59Z'},{now:'2026-12-04T01:40:00Z'}]){
  const x=setup(setting),r=await x.get(request())
  assert.equal(r.ok,false);assert.deepEqual(x.counts(),{executions:0,closed:0,body:null})
 }
})
test('authenticated window dispatches one fixed ticket and closes the gate',async()=>{
 const x=setup(),r=await x.get(request())
 assert.equal(r.status,200)
 const c=x.counts();assert.equal(c.executions,1);assert.equal(c.closed,1);assert.equal(c.body.ticket_id,'1081635')
})
test('failed close returns 503, and thrown executor still closes gate',async()=>{
 const x=setup({failClose:true}),r=await x.get(request())
 assert.equal(r.status,503);assert.equal(x.counts().closed,1)
 const thrown=setup({throwExecutor:true}),response=await thrown.get(request())
 assert.equal(response.status,503);assert.equal(thrown.counts().closed,1)
})
