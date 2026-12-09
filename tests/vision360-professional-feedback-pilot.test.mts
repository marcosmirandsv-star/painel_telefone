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
