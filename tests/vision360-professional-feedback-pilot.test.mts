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

import {encodeVerifiedSnapshot,decodeVerifiedSnapshot,transientProfessionalFailure,professionalRetryDelay} from '../src/lib/vision360-activation/verified-snapshot.ts'
test('snapshot keeps public verified text only and rejects tampering, expiry and changed source',()=>{
 const exact={cutoff:'2026-11-17T19:32:06Z',closedAt:'2026-11-12T20:30:21Z',sourceVersion:'2026-11-12T20:30:21Z',lastMessageId:'2',lastMessageAt:'2026-11-12T20:01:00Z',ratingHash:'a'.repeat(64),originalLabel:'Ótimo',sentiment:'positive'}
 const context:Context={analystName:'Analista',ratedAt:'2026-11-17T19:32:00Z',area:'Fiscal',ledgerMatches:true,exact}
 const coverage={version:exact.sourceVersion,rating_hash:exact.ratingHash,exact_rating_at:exact.cutoff,exact_closed_at:exact.closedAt,mode:'snapshot_verified',text_only:true,partial:true,exhaustive:false,attachments_analyzed:false,message_count:4,event_count:1,limitation:'fixture'}
 const snapshot=encodeVerifiedSnapshot({prepared,gaps:[],coverage},context)
 const row={...snapshot,source_hash:exact.ratingHash,source_version:exact.sourceVersion,ledger_version:'v1',exact_rated_at:exact.cutoff,closed_at:exact.closedAt,last_public_at:exact.lastMessageAt,last_message_id:'2',expires_at:new Date(Date.now()+60000).toISOString()}
 const result=decodeVerifiedSnapshot(row,context,'v1')
 assert.equal(result.prepared.messages.length,3);assert.equal(result.prepared.messages[0].authorName,'Cliente');assert.doesNotMatch(row.transcript_text,/Nota interna/)
 for(const invalid of [{...row,transcript_text:row.transcript_text+' '},{...row,expires_at:'2000-01-01T00:00:00Z'},{...row,source_hash:'b'.repeat(64)},{...row,ledger_version:'v2'}])assert.throws(()=>decodeVerifiedSnapshot(invalid,context,'v1'),/professional_snapshot_invalid/)
 assert.equal(transientProfessionalFailure('professional_provider_http_503'),true);assert.equal(transientProfessionalFailure('professional_reference_invalid'),false);assert.equal(professionalRetryDelay('professional_provider_http_429',1),1800000);assert.equal(professionalRetryDelay('professional_provider_http_503',2),900000)
})
test('professional worker consumes a stored snapshot without any ClickDesk request, even when source credentials are absent',async()=>{
 const exact={cutoff:prepared.cutoff!,closedAt:'2026-11-12T20:30:21Z',sourceVersion:'2026-11-12T20:30:21Z',lastMessageId:'2',lastMessageAt:'2026-11-12T20:01:00Z',ratingHash:'a'.repeat(64),originalLabel:'Ótimo',sentiment:'positive'}
 const ctx:Context={analystName:'Analista',ratedAt:'2026-11-17T19:32:00Z',area:'Fiscal',ledgerMatches:true,ratingLabel:'positive',exact}
 const coverage={version:exact.sourceVersion,rating_hash:exact.ratingHash,exact_rating_at:exact.cutoff,exact_closed_at:exact.closedAt,mode:'snapshot_verified',text_only:true,partial:true,exhaustive:false,attachments_analyzed:false,message_count:4,event_count:1,limitation:'fixture'}
 const snapshot=encodeVerifiedSnapshot({prepared,gaps:[],coverage},ctx)
 const row={...snapshot,source_hash:exact.ratingHash,source_version:exact.sourceVersion,ledger_version:'v1',exact_rated_at:exact.cutoff,closed_at:exact.closedAt,last_public_at:exact.lastMessageAt,last_message_id:'2',expires_at:new Date(Date.now()+60000).toISOString()}
 const work:Work={ticket_id:'demo',analyst_id:'person',team_id:'team',occurred_date:'2026-11-12',satisfaction_label:'positive',attempts:2,lease_token:'lease'}
 let calls=0,sourceCalls=0,reads=0;const saved:unknown[]=[],failures:string[]=[]
 const store:Store={claim:async()=>work,context:async()=>ctx,loadVerifiedEvidence:async()=>{reads++;return decodeVerifiedSnapshot(row,ctx,'v1')},finish:async(_w,a)=>{saved.push(a);return true},fail:async(_w,code)=>{failures.push(code)}}
 const fetchImpl=(async(input:URL|RequestInfo)=>{if(!String(input).includes('googleapis')){sourceCalls++;throw Error('unexpected_source')}calls++;return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(raw)}]}}]})}) as typeof fetch
 const result=await runActivation({ids:['demo'],allowlist:['demo'],store,env:{GEMINI_API_KEY:'fixture',GEMINI_MODEL:'gemini-3.5-flash-lite'},fetchImpl,textOnly:true,professionalOnly:true})
 assert.equal(record(result.results[0]).status,'done',JSON.stringify(result));assert.equal(calls,1);assert.equal(sourceCalls,0);assert.equal(reads,2);assert.equal(saved.length,1);assert.equal(failures.length,0)
})

import {maskAccessExchange} from '../src/lib/vision360-activation/access-redaction.ts'
test('split remote-access responses stay masked across multiple customer messages and replay is idempotent',()=>{
 const messages=[
  {role:'agent',text:'[Dados de acesso omitidos]'},
  {role:'contact',text:'[Resposta a possível solicitação de acesso omitida]'},
  {role:'contact',text:'[identificador omitido]'},
  {role:'contact',text:'Fixture7Z'},
  {role:'agent',text:'Estou vendo a sua tela.'},
  {role:'contact',text:'Obrigada, deu certo.'},
  ...Array.from({length:13},()=>({role:'agent',text:'Orientação fiscal.'})),
  {role:'contact',text:'1234'}
 ]
 const masked=maskAccessExchange(messages,m=>m.role==='contact')
 assert.equal(masked[3].text,'[Resposta a possível solicitação de acesso omitida]')
 assert.equal(masked[5].text,messages[5].text)
 assert.equal(masked.at(-1)?.text,'1234')
 assert.deepEqual(maskAccessExchange(masked,m=>m.role==='contact'),masked)
 assert.equal(masked.length,messages.length)
})
test('professional prompt explicitly checks chronology, technical specificity, unobserved channels and completed actions',()=>{
 const prompt=professionalPrompt(prepared)
 for(const clause of ['informação que só apareceu depois','relato genérico de erro','uma ação que o analista já realizou','não invente nem valide instruções fiscais','deixe improve vazio'])assert.ok(prompt.toLocaleLowerCase('pt-BR').includes(clause.toLocaleLowerCase('pt-BR')),clause)
})

import {createHash} from 'node:crypto'
test('legacy snapshot with intact hash but exposed split credential is refused rather than silently rehashed',()=>{
 const exact={cutoff:prepared.cutoff!,closedAt:'2026-11-12T20:30:21Z',sourceVersion:'2026-11-12T20:30:21Z',lastMessageId:'2',lastMessageAt:'2026-11-12T20:01:00Z',ratingHash:'a'.repeat(64),originalLabel:'Ótimo',sentiment:'positive'}
 const ctx:Context={analystName:'Analista',ratedAt:'2026-11-17T19:32:00Z',area:'Fiscal',ledgerMatches:true,exact}
 const coverage={version:exact.sourceVersion,rating_hash:exact.ratingHash,exact_rating_at:exact.cutoff,exact_closed_at:exact.closedAt,mode:'snapshot_verified',text_only:true,partial:true,exhaustive:false,attachments_analyzed:false,message_count:4,event_count:1,limitation:'fixture'}
 const messages=prepared.messages.filter(m=>m.visibility==='public').concat([
 {id:'5',timestamp:'2026-11-12T20:04:00Z',authorName:'Analista',authorType:'agent',visibility:'public',text:'[Dados de acesso omitidos]'},
 {id:'6',timestamp:'2026-11-12T20:05:00Z',authorName:'Cliente',authorType:'contact',visibility:'public',text:'[Resposta a possível solicitação de acesso omitida]'},
 {id:'7',timestamp:'2026-11-12T20:06:00Z',authorName:'Cliente',authorType:'contact',visibility:'public',text:'Fixture7Z'}])
 const transcript_text=JSON.stringify(messages),transcript_hash=createHash('sha256').update(transcript_text).digest('hex')
 const row={transcript_text,transcript_hash,coverage,source_hash:exact.ratingHash,source_version:exact.sourceVersion,ledger_version:'v1',exact_rated_at:exact.cutoff,closed_at:exact.closedAt,last_public_at:exact.lastMessageAt,last_message_id:'2',expires_at:new Date(Date.now()+60000).toISOString()}
 assert.throws(()=>decodeVerifiedSnapshot(row,ctx,'v1'),/professional_snapshot_privacy_review/)
 const snapshot=encodeVerifiedSnapshot({prepared:{...prepared,messages},gaps:[],coverage},ctx)
 assert.doesNotMatch(snapshot.transcript_text,/Fixture7Z/)
 assert.equal(decodeVerifiedSnapshot({...row,...snapshot},ctx,'v1').prepared.messages.length,messages.length)
})
