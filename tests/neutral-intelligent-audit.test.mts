import assert from 'node:assert/strict'
import test from 'node:test'
import {auditPrompt,validateAudit,buildAuditRequest,hashTranscript} from '../src/lib/neutral-intelligent-audit.ts'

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

test('Gemini request retains the complete transcript including final message, whitespace and accents',()=>{
 const full='[03/12/2026 12:00] Sistema: '+ 'orientação à cliente\n'.repeat(3500)+'\n[04/12/2026 12:00] Analista: Resposta final.\n'
 const input={transcript:full,analyst:'Analista',ratedAt:'2026-12-04T15:00:00Z'}
 const request=buildAuditRequest(input)
 assert.ok(request.proof.transcript_characters>30000)
 assert.equal(request.proof.transcript_hash,hashTranscript(full))
 assert.equal(request.proof.outbound_transcript_hash,hashTranscript(full))
 assert.equal(JSON.parse(request.body).contents[0].parts[0].text,auditPrompt(input))
 assert.equal(request.proof.exact_match,true)
})
