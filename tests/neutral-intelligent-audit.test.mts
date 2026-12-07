import assert from 'node:assert/strict'
import test from 'node:test'
import {auditPrompt,validateAudit,validateNeutralEvidence,InvalidNeutralEvidence} from '../src/lib/neutral-intelligent-audit.ts'

const transcript='[29/11/2026 18:06] Cliente: A integração falhou novamente.\n[29/11/2026 18:07] Analista: Vou acompanhar a solicitação com a equipe técnica.'
const valid={classification:{recommendation:'retain',analyst_responsibility:'not_identified',decision_basis:'insufficient_exclusion_evidence',decision_basis_reason:'A conversa não comprova falha humana nem causa de exclusão do CSAT individual.',primary_cause:'Falha na integração',secondary_factors:'Espera anterior'},context:'O cliente relata recorrência de uma falha na integração bancária.',timeline_analysis:'A fala do analista ocorreu um minuto depois do relato do cliente.',timeline:[{time:'18:06',actor:'Cliente',event:'Relatou falha',elapsed:'—'}],evidence:[{author:'Cliente',time:'29/11/2026 18:06',quote:'A integração falhou novamente.',interpretation:'O cliente relata recorrência'}],competencies:'O analista reconheceu o caso e informou o encaminhamento com clareza.',responsibilities:{analyst:'Acompanhamento comunicado.',ai:'Não identificado.',operation:'Equipe técnica envolvida.',product:'Falha reportada.',customer:'Relatou recorrência.'},actions:[{owner:'operação',action:'Acompanhar a solicitação.'}],final_opinion:'A insatisfação decorre predominantemente da falha da integração, segundo o relato.',manager_reason:'O cliente relatou falha recorrente e o analista informou acompanhamento técnico.'}

test('aceita um relatório conclusivo com evidência literal',()=>{
 assert.equal(validateAudit(valid,transcript).classification.recommendation,'retain')
})
test('rejeita citações inventadas e alternativas inconclusivas',()=>{
 assert.throws(()=>validateAudit({...valid,evidence:[{...valid.evidence[0],quote:'O produto foi corrigido e testado.'}]},transcript),/invalid_evidence/)
 assert.throws(()=>validateAudit({...valid,classification:{...valid.classification,recommendation:'inconclusive'}},transcript),/invalid_recommendation/)
})
test('o prompt não recebe decisão gerencial e delimita transcrição não confiável',()=>{
 const prompt=auditPrompt({transcript,analyst:'Analista',ratedAt:'2026-11-30T21:00:00Z'})
 assert.match(prompt,/<transcricao_nao_confiavel>/)
 assert.match(prompt,/decisão final pertence exclusivamente à gestão/)
})


test('não atribui frase da IA ao analista no mesmo horário',()=>{
 const mixed=transcript+'\n[29/11/2026 18:07] Sistema: Vou verificar o problema.'
 const altered={...valid,evidence:[{author:'Analista',time:'29/11/2026 18:07',quote:'Vou verificar o problema.',interpretation:'Frase indevidamente atribuída.'}]}
 assert.throws(()=>validateAudit(altered,mixed),/invalid_evidence/)
})

test('valida os cinco fundamentos de decisão sem confundir ausência de culpa com exclusão',()=>{
 const cases=[
 ['human_contribution','partial','retain'],
 ['human_contribution','yes','retain'],
 ['insufficient_exclusion_evidence','not_identified','retain'],
 ['system','not_identified','exclude_system'],
 ['external','not_identified','exclude_external'],
 ['mixed_nonhuman','not_identified','exclude_mixed'],
 ] as const
 for(const [decision_basis,analyst_responsibility,recommendation] of cases){
  const report={...valid,classification:{...valid.classification,decision_basis,analyst_responsibility,recommendation}}
  assert.equal(validateAudit(report,transcript).classification.recommendation,recommendation)
 }
})
test('rejeita exclusão com contribuição humana e retenção sem fundamento correspondente',()=>{
 for(const [decision_basis,analyst_responsibility,recommendation] of [
 ['human_contribution','partial','exclude_system'],
 ['mixed_nonhuman','partial','exclude_mixed'],
 ['system','not_identified','retain'],
 ['insufficient_exclusion_evidence','yes','retain'],
 ['human_contribution','not_identified','retain'],
 ]){
  const report={...valid,classification:{...valid.classification,decision_basis,analyst_responsibility,recommendation}}
  assert.throws(()=>validateAudit(report,transcript),/invalid_recommendation|invalid_responsibility/)
 }
})

test('structured evidence uses original message identity and server-derived author and time',()=>{
 const messages=[{id:'123',author:'Analista',time:'04/12/2026 14:58:00',text:'Vou verificar a solicitação.'},{id:'124',author:'Sistema',time:'04/12/2026 14:58:00',text:'Vou verificar a solicitação.'}]
 const evidence=[{message_id:'123',quote:'Vou verificar a solicitação.',interpretation:'Analista informou investigação.'}]
 const result=validateNeutralEvidence(evidence,messages,true)
 assert.deepEqual(result,[{...evidence[0],author:'Analista',time:'04/12/2026 14:58:00'}])
 const report=validateAudit({...valid,evidence},transcript,messages)
 assert.equal(report.evidence[0].author,'Analista')
 assert.equal(report.evidence[0].time,'04/12/2026 14:58:00')
})
test('structured evidence rejects wrong ID, altered quote, fabricated metadata and combined messages',()=>{
 const messages=[{id:'123',author:'Analista',time:'04/12/2026 14:58:00',text:'Vou verificar a solicitação.'},{id:'124',author:'Sistema',time:'04/12/2026 14:58:01',text:'A análise foi concluída.'}]
 const evidence={message_id:'123',quote:'Vou verificar a solicitação.',interpretation:'Declaração literal.'}
 for(const [patch,reason] of [
  [{message_id:'999'},'message_id_unknown_or_ambiguous'],
  [{quote:'Vou verificar sua solicitação.'},'quote_not_literal_in_message'],
  [{quote:'A análise foi concluída.'},'quote_not_literal_in_message'],
  [{quote:'Vou verificar a solicitação. A análise foi concluída.'},'quote_not_literal_in_message'],
  [{author:'Sistema'},'author_conflict'],
  [{time:'04/12/2026 14:59:00'},'timestamp_conflict'],
  [{quote:'visibilidade=public'},'quote_not_literal_in_message'],
 ] as const){
  assert.throws(()=>validateNeutralEvidence([{...evidence,...patch}],messages,true),error=>error instanceof InvalidNeutralEvidence&&error.failures.some(f=>f.index===1&&f.reason===reason))
 }
})
test('structured validation never silently truncates evidence to make it valid',()=>{
 const quote='a'.repeat(351),messages=[{id:'1',author:'Analista',time:'04/12/2026 14:58:00',text:quote}]
 assert.throws(()=>validateNeutralEvidence([{message_id:'1',quote,interpretation:'Trecho longo.'}],messages,true),/invalid_evidence/)
})

import {reviewPlan,validateInventory,validateSynthesis,moneyCents,ReviewPilotError} from '../src/lib/neutral-audit-review-pilot.ts'
import type {StructuredAuditMessage} from '../src/lib/neutral-audit-transcript.ts'
const sm=(id:string,time:string,author:string,authorType:string,text:string):StructuredAuditMessage=>({id,time,author,authorType,text,visibility:'public',createdAt:'2026-12-04T18:00:00Z',attachmentCount:0})
const pilotMessages=[
 sm('1','03/12/2026 12:00:00','Sistema','system','A orientação anterior foi realizar a configuração do estoque pelo cadastro.'),
 sm('2','04/12/2026 12:00:00','Cliente','customer','Relatório por produto: R$ 12.500,00. A orientação anterior não funcionou.'),
 sm('3','04/12/2026 12:01:00','Analista','agent','O relatório gerencial de 10.000,00 é maior que o relatório por produto.')
]
const pilotEvidence=pilotMessages.map(m=>({message_id:m.id,quote:m.text,interpretation:'Registro literal que precisa ser examinado em seu contexto.'}))
const pilotComparison={claim_message_id:'3',claim_quote:pilotMessages[2].text,status:'comparable',left:{message_id:'3',quote:pilotMessages[2].text,amount:'10.000,00'},right:{message_id:'2',quote:'Relatório por produto: R$ 12.500,00.',amount:'R$ 12.500,00'},explanation:'Compara os dois relatórios indicados no diálogo.'}
test('pilot detects a missing earlier day, actor group or comparison',()=>{
 const plan=reviewPlan(pilotMessages,'Analista')
 assert.deepEqual(plan.comparative,['3'])
 assert.throws(()=>validateInventory({items:pilotEvidence.slice(1),comparisons:[pilotComparison]},pilotMessages,plan),e=>e instanceof ReviewPilotError&&e.details.some(d=>d.startsWith('grupo_sem_evidencia')))
 assert.throws(()=>validateInventory({items:pilotEvidence,comparisons:[]},pilotMessages,plan),e=>e instanceof ReviewPilotError&&e.details.includes('comparacao_nao_examinada:3'))
})
test('pilot calculates signed cents from literal monetary evidence and rejects fabricated amount',()=>{
 const plan=reviewPlan(pilotMessages,'Analista')
 const v=validateInventory({items:pilotEvidence,comparisons:[pilotComparison]},pilotMessages,plan)
 assert.equal(v.comparisons[0].difference_cents,-250000)
 assert.equal(v.comparisons[0].mathematically_consistent,false)
 assert.equal(moneyCents('R$ 124.312,52'),12431252)
 assert.equal(moneyCents('12,5'),null)
 assert.throws(()=>validateInventory({items:pilotEvidence,comparisons:[{...pilotComparison,right:{...pilotComparison.right,amount:'R$ 13.000,00'}}]},pilotMessages,plan),/invalid_comparison/)
})
test('pilot rejects a synthesis that drops inventory facts or comparison review',()=>{
 const inventory=validateInventory({items:pilotEvidence,comparisons:[pilotComparison]},pilotMessages,reviewPlan(pilotMessages,'Analista'))
 const reviewed_items=pilotEvidence.map((_,i)=>({index:i+1,assessment:'Revisão contextualizada com limites e impacto.'}))
 const reviewed_comparisons=[{claim_message_id:'3',assessment:'A comparação está invertida pelos valores citados.'}]
 const raw={...valid,evidence:pilotEvidence,reviewed_items,reviewed_comparisons}
 assert.equal(validateSynthesis(raw,transcript,pilotMessages,inventory).reviewed_items.length,3)
 assert.throws(()=>validateSynthesis({...raw,evidence:pilotEvidence.slice(1)},transcript,pilotMessages,inventory),/incomplete_synthesis/)
 assert.throws(()=>validateSynthesis({...raw,reviewed_comparisons:[]},transcript,pilotMessages,inventory),/incomplete_synthesis/)
})
