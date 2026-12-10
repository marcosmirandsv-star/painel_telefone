import {test} from 'node:test'
import assert from 'node:assert/strict'
import {validateProfessionalFeedback,professionalFeedbackSchema,professionalPrompt} from '../src/lib/vision360-activation/professional-feedback.ts'
import {normalizeQualitativeAnalysis} from '../src/lib/clickdesk-qualitative.ts'
import type {PreparedEvidence} from '../src/lib/vision360-activation/evidence.ts'
const prepared:PreparedEvidence={ready:true,shouldCallGemini:true,gaps:[],analystName:'Analista',cutoff:'2026-11-17T19:32:06Z',messages:[
{id:'1',timestamp:'2026-11-12T20:00:00Z',authorName:'Cliente',authorType:'contact',visibility:'public',text:'Preciso de ajuda para escolher a opção correta.'},
{id:'2',timestamp:'2026-11-12T20:01:00Z',authorName:'Analista',authorType:'agent',visibility:'public',text:'Acesse o menu Fiscal e escolha Notas de Serviços.'},
{id:'3',timestamp:'2026-11-12T20:02:00Z',authorName:'Analista',authorType:'agent',visibility:'internal',text:'Nota interna não deve ser exibida no parecer.'},
{id:'4',timestamp:'2026-11-12T20:03:00Z',authorName:'Outro',authorType:'agent',visibility:'public',text:'Outro atendente confirmou o encaminhamento.'}]}
const practice={observation:'Orientou o caminho de menu.',recommendation:'Confirme qual opção aparece e avance uma etapa por vez.',references:['E2']}
const raw={context:{text:'Cliente pediu orientação fiscal.',references:['E1','E2']},maintain:[practice],improve:[practice],next_steps:[practice],factors:[{text:'Dúvida explícita sobre qual opção escolher.',references:['E1']}],example_phrase:'Qual das opções aparece na sua tela?'}
test('professional report keeps specific maintain and improve independently of the causal audit',()=>{
 const result=validateProfessionalFeedback(raw,prepared)
 assert.equal(result.maintain.length,1);assert.equal(result.improve.length,1)
 assert.equal(result.maintain[0].evidence[0].message_id,'2')
 const a=normalizeQualitativeAnalysis({professional_feedback:result})
 assert.equal(a.professional_feedback?.improve[0].recommendation,practice.recommendation)
 assert.deepEqual(normalizeQualitativeAnalysis(a).professional_feedback,a.professional_feedback)
 assert.equal(a.primary_cause.category,'unclear')
})
test('only public own evidence supports professional practice; reject other or invented reference',()=>{
 for(const references of [['E1'],['E3'],['E999'],['E2','E2']])assert.throws(()=>validateProfessionalFeedback({...raw,improve:[{...practice,references}]},prepared),/professional_reference_invalid/)
 assert.doesNotMatch(professionalPrompt(prepared),/Nota interna não deve/)
 assert.ok(professionalFeedbackSchema(prepared))
})
test('do not force criticism where evidence is insufficient',()=>{
 const result=validateProfessionalFeedback({...raw,improve:[]},prepared)
 assert.deepEqual(result.improve,[])
 assert.throws(()=>validateProfessionalFeedback({...raw,maintain:[],improve:[],next_steps:[]},prepared),/professional_no_guidance/)
})

import {runActivation,record,type Context,type Work,type Store} from '../src/lib/vision360-activation/runner.ts'
test('regular positive and negative work use one professional reading with exact proof; neutral stays outside',async()=>{
 const at='2026-11-16T19:20:28.000Z',end='2026-11-16T19:20:31.000Z',rated='2026-11-16T19:20:59.000Z',version='2026-11-16T19:20:34.000Z'
 const message={id:'1',created_at:at,author:{name:'Analista',id:42,type:'agent'},author_type:'agent',visibility:'public',public:true,body:'Acesse o menu Fiscal e escolha Notas de Serviços.',attachments:[]}
 const event={id:'close',field:'status',created_at:end,old:'open',new:'closed',actor_type:'user',actor:{name:'Analista'}}
 for(const sentiment of ['positive','negative','neutral'] as const){
  const label=sentiment==='positive'?'Ótimo':sentiment==='negative'?'Péssimo':'Neutro',rating=sentiment==='positive'?5:sentiment==='negative'?1:3
  const detail={id:'demo',status:'closed',updated_at:version,closed_at:end,messages:[message],satisfaction:{rating,label,sentiment,rated_at:rated,history:[{rating,sentiment,rated_at:rated}]}}
  const context:Context={analystName:'Analista',ratedAt:'2026-11-16T19:20:00.000Z',area:'Fiscal',ledgerMatches:true,ratingLabel:sentiment,exact:{lastMessageId:'1',lastMessageAt:at,ratingHash:'a'.repeat(64),originalLabel:label,sentiment,cutoff:rated,closedAt:end,sourceVersion:version}}
  const work:Work={ticket_id:'demo',analyst_id:'person',team_id:'team',occurred_date:'2026-11-16',satisfaction_label:sentiment,attempts:1,lease_token:'lease'}
  let calls=0;const saved:unknown[]=[],failed:string[]=[]
  const store:Store={claim:async()=>work,context:async()=>context,finish:async(_w,a)=>{saved.push(a);return true},fail:async(_w,c)=>{failed.push(c)}}
  const response={context:{text:'Orientação fiscal.',references:['E1']},maintain:[{...practice,references:['E1']}],improve:[{...practice,references:['E1']}],next_steps:[],factors:[],example_phrase:'Qual das opções aparece?'}
  const fetchImpl=(async(input:URL|RequestInfo)=>{const u=String(input);if(u.includes('googleapis')){calls++;return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(response)}]}}]})}return Response.json(u.endsWith('/messages')?{messages:[message]}:u.endsWith('/events')?{events:[event]}:detail)}) as typeof fetch
  const result=await runActivation({ids:['demo'],allowlist:['demo'],store,env:{CLICKDESK_API_KEY:'fixture',CLICKDESK_ACCOUNT_ID:'fixture',GEMINI_API_KEY:'fixture',GEMINI_MODEL:'gemini-3.5-flash-lite'},fetchImpl,textOnly:true,professionalOnly:true})
  if(sentiment==='neutral'){assert.equal(calls,0);assert.equal(saved.length,0);continue}
  assert.equal(record(result.results[0]).status,'done',JSON.stringify(result))
  assert.equal(calls,1);assert.equal(saved.length,1);assert.equal(failed.length,0)
  const a=record(saved[0]);assert.equal(a._two_independent_readings,false);assert.equal(a.exclusion_eligible,false);assert.equal(a._analysis_scope,'development_only');assert.equal(record(a.primary_cause).category,'unclear');assert.equal(record(a.professional_feedback).rating_hash,'a'.repeat(64));assert.ok(normalizeQualitativeAnalysis(a).professional_feedback);assert.equal(result.csat_changed,false)
 }
})
