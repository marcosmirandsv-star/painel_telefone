import test from 'node:test'
import assert from 'node:assert/strict'
import {withModelFallback} from '../src/lib/vision360-activation/model-fallback.ts'
import {openaiStructuredReading} from '../src/lib/vision360-activation/openai-provider.ts'
test('503 switches once to alternate and records actual successful model',async()=>{
 const calls:string[]=[]
 const result=await withModelFallback('gemini-3.5-flash-lite',async model=>{calls.push(model);if(calls.length===1)throw Error('503');return 'verified'},e=>e instanceof Error&&e.message==='503')
 assert.deepEqual(calls,['gemini-3.5-flash-lite','gemini-3.8-flash'])
 assert.equal(result.model,'gemini-3.8-flash');assert.equal(result.value,'verified')
 assert.deepEqual(result.attempts.map(x=>x.status),['failed','succeeded'])
})
test('successful primary does not call alternatives',async()=>{
 const result=await withModelFallback('gemini-3.5-flash-lite',async()=>true,()=>true)
 assert.equal(result.attempts.length,1)
})
test('invalid evidence, auth, quota and malformed requests cannot be hidden by fallback',async()=>{
 for(const code of ['evidence_reference_invalid','401','403','429','400']){
  let calls=0
  await assert.rejects(withModelFallback('gemini-3.5-flash-lite',async()=>{calls++;throw Error(code)},()=>false))
  assert.equal(calls,1)
 }
})
test('all unavailable models stop at finite deduplicated list',async()=>{
 let calls=0
 await assert.rejects(withModelFallback('gemini-3.6-flash',async()=>{calls++;throw Error('503')},()=>true),/503/)
 assert.equal(calls,3)
})
test('fallback repeats a full independent pair instead of combining models',async()=>{
 const reads:string[]=[]
 let pass=0
 const result=await withModelFallback('gemini-3.5-flash-lite',async model=>{
  reads.push(model+':1');pass++
  reads.push(model+':2')
  if(pass===1)throw Error('503')
  return [model,model]
 },()=>true)
 assert.deepEqual(result.value,['gemini-3.8-flash','gemini-3.8-flash'])
 assert.equal(reads.length,4)
})
test('second provider runs only after availability failures exhaust Gemini models',async()=>{
 const calls:string[]=[]
 const result=await withModelFallback('gemini-3.5-flash-lite',async model=>{calls.push(model);throw Error('503')},()=>true,{model:'gpt-pilot',run:async model=>{calls.push('openai/'+model);return 'complete'}})
 assert.deepEqual(calls,['gemini-3.5-flash-lite','gemini-3.8-flash','gemini-3.6-flash','openai/gpt-pilot'])
 assert.equal(result.model,'openai/gpt-pilot')
})
test('invalid evidence cannot trigger the second provider',async()=>{
 let secondaryCalls=0
 await assert.rejects(withModelFallback('gemini-3.5-flash-lite',async()=>{throw Error('evidence_gap')},()=>false,{model:'gpt-pilot',run:async()=>{secondaryCalls++;return true}}),/evidence_gap/)
 assert.equal(secondaryCalls,0)
})
test('OpenAI request is bounded, stateless and requires a complete structured reading',async()=>{
 let request:Record<string,unknown>={}
 const fetchImpl=(async(_url:unknown,init:RequestInit)=>{request=JSON.parse(String(init.body));return Response.json({status:'completed',output:[{content:[{type:'output_text',text:'{"result":"ok"}'}]}]})}) as typeof fetch
 const result=await openaiStructuredReading({key:'test-key',model:'gpt-pilot',prompt:'synthetic',schema:{type:'object',properties:{result:{type:'string'}},required:['result'],additionalProperties:false},fetchImpl,timeoutMs:1000})
 assert.deepEqual(result,{result:'ok'})
 assert.equal(request.store,false)
 assert.equal(request.max_output_tokens,5000)
 assert.equal((request.text as {format:{strict:boolean}}).format.strict,true)
})

