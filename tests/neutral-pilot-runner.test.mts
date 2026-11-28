import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readCompleteHistory,runPilot,historyShapeSummary} from '../src/lib/neutral-pilot/pilot-runner.ts'
const message={id:'1',created_at:'2026-11-17T18:00:00Z',author:{name:'Diego Machado',type:'agent'},visibility:'public',body:'O sistema está indisponível neste momento.',attachments:[]}
const page=(rows:unknown[],current=1,last=1)=>({data:rows,meta:{current_page:current,last_page:last,total:rows.length}})
const record=(value:unknown):Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{}
test('explicit complete pagination covers detail messages and attachments',async()=>{
 const history=await readCompleteHistory('1098085',async path=>path.includes('/messages?')?page([message]):path.includes('/events?')?page([]):{id:'1098085',updated_at:'2026-11-17T20:00:00Z',messages:[message]})
 assert.equal(history.complete,true)
})
test('matching unpaginated snapshots and ticket detail can be read',async()=>{
 const history=await readCompleteHistory('1098085',async path=>path.includes('/messages?')?[message]:path.includes('/events?')?[]:{id:'1098085',updated_at:'2026-11-17T20:00:00Z',messages:[message]})
 assert.equal(history.complete,true)
 assert.equal(history.messages.length,1)
})
test('unpaginated snapshots that differ from ticket detail remain a gap',async()=>{
 const history=await readCompleteHistory('1098085',async path=>path.includes('/messages?')?[message]:path.includes('/events?')?[]:{id:'1098085',updated_at:'2026-11-17T20:00:00Z',messages:[]})
 assert.equal(history.complete,false)
 assert.ok(history.gaps.includes('detail_messages_not_covered'))
})

test('format summaries expose structure and numeric pagination only',()=>{
 const secret='private-body-and-token'
 const summary=historyShapeSummary({data:[{body:secret,author:secret}],meta:{page:'1',last_page:2,total:1,next_page:secret,token:secret},token:secret,messages:{data:[{body:secret}],meta:{page:1}}})
 const serialized=JSON.stringify(summary)
 assert.ok(!serialized.includes(secret))
 assert.equal(record(summary.root).kind,'object')
 assert.deepEqual(record(record(summary.root).arrays),{data:1})
 assert.equal(record(record(summary.meta).pagination).page,1)
 assert.equal(record(record(summary.meta).pagination).next_page,'[non_numeric]')
 assert.deepEqual(record(record(summary.messages).arrays),{data:1})
})

test('invalid metadata preserves returned rows without asserting missing attendance',async()=>{
 let provider=0
 const result=await runPilot({env,ticketIds:['1098085'],fetchImpl:(async input=>{
  const url=String(input)
  if(url.includes('googleapis')){provider++;throw Error('unexpected')}
  if(url.includes('/messages?'))return Response.json({data:[message],meta:{page:1}})
  if(url.includes('/events?'))return Response.json({data:[],meta:{page:1}})
  return Response.json({id:'1098085',updated_at:'2026-11-17T20:00:00Z',messages:[message]})
 }) as typeof fetch})
 const row=record(result.results[0]);assert.equal(provider,0);assert.equal(row.status,'gap')
 assert.equal(record(row.returned_records).messages,1)
 assert.ok(Array.isArray(row.source_format))
 assert.ok(Array.isArray(row.gaps)&&!row.gaps.includes('detail_messages_not_covered')&&!row.gaps.includes('messages_before_rating_missing'))
 assert.ok(!JSON.stringify(row).includes(message.body))
})
test('missing attachments metadata is a coverage gap',async()=>{
 const without=Object.fromEntries(Object.entries(message).filter(([key])=>key!=='attachments'))
 const history=await readCompleteHistory('1098085',async path=>path.includes('/messages?')?page([without]):path.includes('/events?')?page([]):{id:'1098085',updated_at:'2026-11-17T20:00:00Z',messages:[without]})
 assert.ok(history.gaps.includes('attachment_coverage_unknown'))
})
test('ignored page and duplicate ids cannot establish coverage',async()=>{
 const history=await readCompleteHistory('1098085',async path=>path.includes('?')?page([message],1,2):{id:'1098085',updated_at:'2026-11-17T20:00:00Z',messages:[message]})
 assert.equal(history.complete,false)
})
const env={CLICKDESK_API_KEY:'secret-source',CLICKDESK_ACCOUNT_ID:'account',GOOGLE_API_KEY:'secret-provider'}
test('allowlist blocks network before any request',async()=>{
 let calls=0;await assert.rejects(runPilot({env,ticketIds:['32'],fetchImpl:(async()=>{calls++;return new Response()}) as typeof fetch}),/allowlisted/);assert.equal(calls,0)
})
test('history gaps prevent provider calls and redact errors',async()=>{
 let provider=0
 const result=await runPilot({env,ticketIds:['1098085'],fetchImpl:(async input=>{if(String(input).includes('googleapis'))provider++;return Response.json({id:'1098085',updated_at:'2026-11-17T20:00:00Z',messages:[]})}) as typeof fetch})
 assert.equal(provider,0);assert.equal(record(result.results[0]).status,'gap');assert.ok(!JSON.stringify(result).includes('secret'))
})
test('complete history makes exactly two independent provider calls and never excludes',async()=>{
 let provider=0,detailReads=0
 const result=await runPilot({env,ticketIds:['1098085'],fetchImpl:(async input=>{
  const url=String(input)
  if(url.includes('googleapis')){provider++;return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({cause:'system',confidence:'high',explanation:'A mensagem pública descreve indisponibilidade concreta do sistema.',human_contribution:false,evidences:[{message_id:'1',quote:message.body}],cx_observations:Object.fromEntries(['empathy','courtesy','clarity','service'].map(key=>[key,{status:'adequate',message_id:'1',quote:message.body}]))})}]}}]})}
  if(!url.includes('?'))detailReads++
  return Response.json(url.includes('/messages?')?page([message]):url.includes('/events?')?page([]):{id:'1098085',updated_at:'2026-11-17T20:00:00Z',messages:[message]})
 }) as typeof fetch})
 assert.equal(provider,2);assert.equal(detailReads,2);const analysis=record(record(result.results[0]).analysis);assert.equal(analysis.cause,'system');assert.equal(analysis.exclusion_eligible,false);assert.equal(analysis.pattern,'none');assert.ok(!JSON.stringify(result).includes('secret'))
})

for(const mode of ['missing','changed'] as const){
 test('conversation version '+mode+' prevents Gemini',async()=>{
  let provider=0,detailReads=0
  const result=await runPilot({env,ticketIds:['1098085'],fetchImpl:(async input=>{
   const url=String(input)
   if(url.includes('googleapis')){provider++;throw Error('unexpected_provider_call')}
   if(url.includes('/messages?'))return Response.json(page([message]))
   if(url.includes('/events?'))return Response.json(page([]))
   detailReads++
   return Response.json({id:'1098085',messages:[message],...(mode==='missing'?{}:{updated_at:detailReads===1?'2026-11-17T20:00:00Z':'2026-11-17T20:01:00Z'})})
  }) as typeof fetch})
  assert.equal(provider,0);assert.equal(detailReads,2)
  const row=record(result.results[0]);assert.equal(row.status,'gap')
  assert.ok(Array.isArray(row.gaps)&&row.gaps.includes(mode==='missing'?'conversation_version_unknown':'conversation_changed_during_read'))
 })
}

