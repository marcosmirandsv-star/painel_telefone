import test from 'node:test'
import assert from 'node:assert/strict'
import {generateAnalystProfessionalReading} from '../src/lib/analyst-professional-provider.ts'
import type {PreparedEvidence} from '../src/lib/vision360-activation/evidence.ts'
const prepared:PreparedEvidence={ready:true,shouldCallGemini:true,gaps:[],analystName:'Analista',cutoff:'2026-12-07T18:35:03Z',messages:[{id:'1',timestamp:'2026-12-07T18:34:00Z',authorName:'Analista',authorType:'agent',visibility:'public',text:'Confira os valores.'}]}
const raw={context:{text:'Orientação.',references:['E1']},maintain:[{observation:'Solicitou conferência.',recommendation:'Confirme os valores.',references:['E1']}],improve:[],next_steps:[],factors:[],example_phrase:''}
const success=()=>Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(raw)}]}}]})
test('two explicit 503 responses switch models and persist the actual successful model',async()=>{
 const calls:string[]=[]
 const fetcher:typeof fetch=async(input,init)=>{calls.push(String(input));assert.match(String(init?.body),/solução confirmada pelo cliente/);return calls.length<3?new Response(null,{status:503}):success()}
 const result=await generateAnalystProfessionalReading(prepared,'fixture','gemini-3.5-flash-lite',fetcher,Date.now()+15000)
 assert.equal(calls.length,3);assert.equal(new Set(calls).size,3);assert.equal(result.model,'gemini-3.6-flash')
})
test('all unavailable models stop at three calls',async()=>{
 let calls=0
 await assert.rejects(generateAnalystProfessionalReading(prepared,'fixture','gemini-3.5-flash-lite',async()=>{calls++;return new Response(null,{status:503})},Date.now()+15000),/professional_provider_http_503/)
 assert.equal(calls,3)
})
test('400, quota, long retry-after, and ambiguous transport failure never switch',async()=>{
 for(const status of [400,429,503,0]){
  let calls=0
  await assert.rejects(generateAnalystProfessionalReading(prepared,'fixture','gemini-3.5-flash-lite',async()=>{calls++;if(!status)throw Error('timeout');return new Response(null,{status,headers:{'retry-after':'60'}})},Date.now()+10000))
  assert.equal(calls,1)
 }
})
test('successful first model stops immediately',async()=>{
 let calls=0
 const result=await generateAnalystProfessionalReading(prepared,'fixture','gemini-3.5-flash-lite',async()=>{calls++;return success()},Date.now()+10000)
 assert.equal(calls,1);assert.equal(result.model,'gemini-3.5-flash-lite')
})
