import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'

const source=readFileSync(new URL('../src/lib/analyst-direct-source-server.ts',import.meta.url),'utf8')
const compiled=ts.transpileModule(source.replace(/^import[^\r\n]*\r?\n/gm,'').replace(/export /g,''),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText
test('reabertura posterior � exclu�da da conversa analisada',async()=>{
 const messages=[{id:'earlier',createdAt:'2026-12-07T18:00:00Z',text:'ciclo anterior'},{id:'before',createdAt:'2026-12-07T18:34:30Z',text:'mensagem do analista avaliado'},{id:'after',createdAt:'2026-12-07T18:36:00Z',text:'mensagem posterior de outro analista'}]
 const runtime=runInNewContext(compiled+'\n({verifyAnalystDirectSource})',{
  process:{env:{CLICKDESK_API_KEY:'mock',CLICKDESK_ACCOUNT_ID:'mock'}},AbortSignal,
  readTicketHistory:async()=>({ticket:{id:'1146458'},messages:[],events:[],complete:true}),
  fetch:async()=>Response.json({id:'1146458'}),object:(x:unknown)=>x&&typeof x==='object'?x:{},text:String,
  proveAnalystDirectEvidence:()=>({ok:true,historicalCycle:true,cycleStart:'2026-12-07T18:20:00Z',proof:{cutoff:'2026-12-07T18:35:00Z'}}),
  verifiedAnalystStructuredSource:()=>({messages,transcript:JSON.stringify(messages),referenceComparison:{all_reference_messages_equivalent:true}}),
 }) as {verifyAnalystDirectSource:(r:unknown,p:unknown[])=>Promise<{structuredSource:()=>{transcript:string;messages:unknown[]}}>}
 const result=await runtime.verifyAnalystDirectSource({ticket_id:'1146458'},[]),history=result.structuredSource()
 assert.equal(history.messages.length,1);assert.match(history.transcript,/analista avaliado/);assert.doesNotMatch(history.transcript,/outro analista|ciclo anterior/)
})

