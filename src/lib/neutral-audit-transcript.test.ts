import {test} from 'node:test'
import assert from 'node:assert/strict'
import {extractNeutralAuditTranscript,parseAuditMessages,hasMessageEvidence,readStructuredAuditMessages,reconcileStructuredAuditTranscript,buildStructuredAuditSource,compareAuditReference,buildVerifiedPlainAuditSource} from './neutral-audit-transcript'

test('preserves long conversation, repeated messages and final human reply',()=>{
 const source='[03/12/2026 13:52] Sistema: '+ 'orientação '.repeat(3500)+'\n[03/12/2026 13:53] Cliente: Ainda não resolveu\n[03/12/2026 13:54] Cliente: Ainda não resolveu\n[04/12/2026 17:58] Analista: Vou verificar o problema.'
 const transcript=extractNeutralAuditTranscript({transcript:source})
 assert.equal(transcript,source)
 assert.ok(transcript.length>30000)
 const messages=parseAuditMessages(transcript)
 assert.equal(messages.length,4)
 assert.equal(messages[1].text,messages[2].text)
 assert.equal(messages[3].author,'Analista')
})
test('rejects AI quote attributed to evaluated human',()=>{
 const messages=parseAuditMessages('[04/12/2026 17:58] Sistema: Vou verificar o problema.\n[04/12/2026 17:58] Analista: Boa tarde.')
 assert.equal(hasMessageEvidence(messages,{author:'Analista',time:'04/12/2026 17:58',quote:'Vou verificar o problema.'}),false)
 assert.equal(hasMessageEvidence(messages,{author:'Sistema',time:'04/12/2026 17:58',quote:'Vou verificar o problema.'}),true)
})
test('preserves multiline evidence and rejects unknown or ambiguous payloads',()=>{
 const source='[04/12/2026 17:58] Sistema: Primeira linha\nSegunda linha'
 assert.equal(parseAuditMessages(extractNeutralAuditTranscript(source))[0].text,'Primeira linha\nSegunda linha')
 assert.throws(()=>extractNeutralAuditTranscript({message:'unknown'}),/transcript_shape_unverified/)
 assert.throws(()=>extractNeutralAuditTranscript([source,source+' diferente']),/transcript_shape_unverified/)
})
test('accepts hour-only citation only for the matching speaker and literal text',()=>{
 const messages=parseAuditMessages('[04/12/2026 19:36] Sistema: Ainda não resolveu\n[04/12/2026 19:36] Karolyne Moreira: Vou verificar o problema.')
 assert.equal(hasMessageEvidence(messages,{author:'Karolyne Moreira',time:'19:36',quote:'Vou verificar o problema.'}),true)
 assert.equal(hasMessageEvidence(messages,{author:'Karolyne Moreira',time:'19:36',quote:'Ainda não resolveu'}),false)
})

test('rejects ambiguous repeated evidence across dates and empty quotes',()=>{
 const messages=parseAuditMessages('[03/12/2026 19:36] Analista: Vou verificar.\n[04/12/2026 19:36] Analista: Vou verificar.')
 assert.equal(hasMessageEvidence(messages,{author:'Analista',time:'19:36',quote:'Vou verificar.'}),false)
 assert.equal(hasMessageEvidence(messages,{author:'Analista',time:'04/12/2026 19:36',quote:'Vou verificar.'}),true)
 assert.equal(hasMessageEvidence(messages,{author:'Analista',time:'04/12/2026 19:36',quote:''}),false)
})

const fixture=(id:number,body:string)=>({id,body,created_at:'2026-12-04T17:58:00.000000Z',author:'Analista',author_type:'agent',visibility:'public',attachments:[]})
test('structured source preserves long and repeated messages and converts UTC',()=>{
 const messages=[fixture(1,'orientação '.repeat(3500)),fixture(2,'Repetida'),fixture(3,'Repetida'),fixture(4,'Resposta final')]
 const reference=messages.map(m=>'[04/12/2026 17:58] Analista: '+m.body).join('\n')
 const rendered=reconcileStructuredAuditTranscript({id:1137819,messages},reference,'1137819')
 const parsed=parseAuditMessages(rendered)
 assert.ok(rendered.length>30000)
 assert.equal(parsed.length,4)
 assert.equal(parsed[0].time,'04/12/2026 14:58:00')
 const structured=buildStructuredAuditSource({id:1137819,messages},reference,'1137819')
 assert.equal(structured.messages[1].text,structured.messages[2].text)
 assert.notEqual(structured.messages[1].id,structured.messages[2].id)
 assert.ok(parsed[1].text.includes('id=2;'))
 assert.ok(parsed[2].text.includes('id=3;'))
 assert.ok(parsed[3].text.includes('Resposta final'))
})
test('rejects duplicate ids, wrong ticket, missing timezone and count mismatch',()=>{
 const m=fixture(1,'Mensagem')
 assert.throws(()=>readStructuredAuditMessages({id:2,messages:[m]},'1'))
 assert.throws(()=>readStructuredAuditMessages({id:1,messages:[m,m]},'1'))
 assert.throws(()=>readStructuredAuditMessages({id:1,messages:[{...m,created_at:'2026-12-04T17:58:00'}]},'1'))
 assert.throws(()=>reconcileStructuredAuditTranscript({id:1,messages:[m,{...m,id:2}]},'[04/12/2026 17:58] Analista: Mensagem','1'),/transcript_count_mismatch/)
})

test('keeps original ids and excludes generated metadata from literal evidence',()=>{
 const m=fixture(123,'Resposta do analista.')
 const source=buildStructuredAuditSource({id:1,messages:[m]},'[04/12/2026 17:58] Analista: Resposta do analista.','1')
 assert.equal(source.messages[0].id,'123')
 assert.ok(source.transcript.includes('id=123;'))
 assert.equal(hasMessageEvidence(source.messages,{author:'Analista',time:'04/12/2026 14:58:00',quote:'Resposta do analista.'}),true)
 assert.equal(hasMessageEvidence(source.messages,{author:'Analista',time:'04/12/2026 14:58:00',quote:'visibilidade=public'}),false)
})

test('independent reference comparison detects same-count altered body and authorship',()=>{
 const messages=[fixture(1,'Primeira resposta integral.'),fixture(2,'Última resposta integral.')]
 const payload={id:1,messages}
 const good='[04/12/2026 17:58] Analista: Primeira resposta integral.\n[04/12/2026 17:58] Analista: Última resposta integral.'
 assert.equal(compareAuditReference(payload,good,'1').all_reference_messages_match,true)
 const bad=compareAuditReference(payload,good.replace('Última resposta integral.','Última resposta.').replace('Analista: Primeira','Sistema: Primeira'),'1')
 assert.equal(bad.all_reference_messages_match,false)
 assert.equal(bad.body_matches,1)
 assert.equal(bad.author_matches,1)
 assert.equal(bad.mismatches.length,2)
})
test('literal evidence accepts unique full date with minute precision against exact seconds',()=>{
 const messages=[{id:'1',time:'04/12/2026 14:58:43',author:'Analista',text:'Resposta integral.'}]
 assert.equal(hasMessageEvidence(messages,{time:'04/12/2026 14:58',author:'Analista',quote:'Resposta integral.'}),true)
 assert.equal(hasMessageEvidence([...messages,{...messages[0],id:'2'}],{time:'04/12/2026 14:58',author:'Analista',quote:'Resposta integral.'}),false)
})

test('reference comparison accepts only verified paragraph and whitespace presentation differences',()=>{
 const messages=[fixture(1,'<p>Primeira resposta.</p><p>Segunda resposta.<br>Valor 123.</p>'),fixture(2,'<p>Resposta final.</p>')]
 const payload={id:1,messages}
 const reference='[04/12/2026 17:58] Analista: Primeira resposta.\nSegunda resposta.\nValor 123.\n[04/12/2026 17:58] Analista: Resposta final.'
 const result=compareAuditReference(payload,reference,'1')
 assert.equal(result.all_reference_messages_match,false)
 assert.equal(result.all_reference_messages_equivalent,true)
 assert.equal(result.body_matches_after_presentation,2)
 assert.equal(compareAuditReference(payload,reference.replace('123','124'),'1').all_reference_messages_equivalent,false)
 assert.equal(compareAuditReference(payload,reference.replace('Segunda resposta.',''),'1').all_reference_messages_equivalent,false)
 assert.equal(compareAuditReference(payload,reference.replace('Analista: Primeira','Sistema: Primeira'),'1').all_reference_messages_equivalent,false)
 assert.equal(compareAuditReference({id:1,messages:[fixture(1,'<p class="unknown">Primeira resposta.</p>')]},'[04/12/2026 17:58] Analista: Primeira resposta.','1').all_reference_messages_equivalent,false)
 const source=buildStructuredAuditSource(payload,reference,'1')
 assert.equal(source.messages[0].text,messages[0].body)
 assert.ok(source.transcript.includes(messages[0].body))
})


test('verified plain-text capture retains full visible conversation and original identity',()=>{
 const messages=[fixture(1,'<p>Primeira resposta integral.</p><p>Valor 123.</p>'),fixture(2,'<p>Última resposta integral.</p>')]
 const payload={id:1,messages}
 const reference='[04/12/2026 17:58] Analista: Primeira resposta integral.\nValor 123.\n[04/12/2026 17:58] Analista: Última resposta integral.'
 const result=buildVerifiedPlainAuditSource(payload,reference,'1')
 assert.equal(result.presentation,'verified_plain_text')
 assert.equal(result.messages.length,2)
 assert.equal(result.messages[0].text,'Primeira resposta integral.\nValor 123.')
 assert.equal(result.messages[0].id,'1')
 assert.equal(result.messages[0].time,'04/12/2026 14:58:00')
 assert.ok(result.rawTranscript.includes('<p>'))
 assert.ok(!result.transcript.includes('<p>'))
 assert.ok(result.transcript.includes('Última resposta integral.'))
 assert.equal(buildVerifiedPlainAuditSource(payload,reference.replace('123','124'),'1').presentation,'structured')
})


test('Vanessa regression: Quill monospace span and encoded greater-than preserve visible content',()=>{
 const messages=[fixture(1,'<p>O CEP seria esse <span class="ql-font-monospace">78455-000? </span></p>'),fixture(2,'<p>Acesse a nota &gt; retirar o cliente e inserir novamente.</p>'),fixture(3,'<p>Foi possível aprovar?</p>')]
 const payload={id:1,messages}
 const reference='[04/12/2026 17:58] Analista: O CEP seria esse 78455-000?\n[04/12/2026 17:58] Analista: Acesse a nota > retirar o cliente e inserir novamente.\n[04/12/2026 17:58] Analista: Foi possível aprovar?'
 const result=buildVerifiedPlainAuditSource(payload,reference,'1')
 assert.equal(result.referenceComparison.all_reference_messages_equivalent,true)
 assert.equal(result.presentation,'verified_plain_text')
 assert.equal(result.messages.length,3)
 assert.equal(result.messages[1].text,'Acesse a nota > retirar o cliente e inserir novamente.')
 assert.equal(result.messages[1].id,'2')
 assert.equal(result.messages[1].author,'Analista')
 assert.equal(result.messages[1].time,'04/12/2026 14:58:00')
 for(const changed of [
  reference.replace('78455','78456'),
  reference.replace(' > ',' < '),
  reference.replace('retirar o cliente e ',''),
  reference.replace('Analista: Acesse','Sistema: Acesse'),
  reference.replace('17:58] Analista: Acesse','17:59] Analista: Acesse'),
  reference.replace('\n[04/12/2026 17:58] Analista: Foi possível aprovar?','')
 ]){
  assert.equal(compareAuditReference(payload,changed,'1').all_reference_messages_equivalent,false)
 }
})

test('does not strip unknown spans, attributes or decode literal plain text and nested entities',()=>{
 const verify=(body:string,plain:string)=>compareAuditReference({id:1,messages:[fixture(1,body)]},'[04/12/2026 17:58] Analista: '+plain,'1').all_reference_messages_equivalent
 assert.equal(verify('<p><span class="unknown">Texto</span></p>','Texto'),false)
 assert.equal(verify('<p><span class="ql-font-monospace" style="display:none">Texto</span></p>','Texto'),false)
 assert.equal(verify('<p><span class="ql-font-monospace">Texto</p>','Texto'),false)
 assert.equal(verify('literal &gt; texto','literal > texto'),false)
 assert.equal(verify('<p>literal &amp;gt; texto</p>','literal > texto'),false)
 assert.equal(verify('<p>literal &amp;gt; texto</p>','literal &gt; texto'),true)
 assert.equal(verify('<p>A &amp; B&nbsp;&quot;C&quot;</p>','A & B "C"'),true)
})
