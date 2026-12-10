import {test} from 'node:test'
import assert from 'node:assert/strict'
import {conversationFromDetail,conversationFromTranscript} from '../src/lib/analyst-conversation.ts'
const m=(id:number,type:string,body:string,at='2026-12-02T13:00:00Z')=>({id,author:'Pessoa',author_type:type,visibility:'public',body,created_at:at,attachments:[]})
test('structured reading retains repeated text, stable chronology, source roles and paragraph breaks',()=>{
 const detail={id:100,messages:[m(2,'agent','<p>Primeira linha</p><p>Segunda linha</p>','2026-12-02T13:01:00Z'),m(1,'contact','Dúvida'),m(3,'ai','Dúvida'),{...m(4,'system','Transferência'),visibility:'internal',attachments:[{}]}]}
 const rows=conversationFromDetail(detail,'100')!
 assert.deepEqual(rows.map(m=>m.id),['1','3','4','2'])
 assert.deepEqual(rows.map(m=>m.kind),['customer','assistant','system','analyst'])
 assert.equal(rows[0].text,rows[1].text);assert.equal(rows[2].internal,true);assert.equal(rows[2].attachmentCount,1)
 assert.match(rows[3].text,/Primeira linha\n+Segunda linha/)
 assert.match(rows[0].time,/10:00:00/)
})
test('unknown shape, different ticket, duplicate IDs and malformed timestamps fail closed',()=>{
 const row=m(1,'agent','Texto')
 assert.equal(conversationFromDetail({id:101,messages:[row]},'100'),null)
 assert.equal(conversationFromDetail({id:100,messages:[row,row]},'100'),null)
 assert.equal(conversationFromDetail({id:100,messages:[{...row,created_at:'unknown'}]},'100'),null)
})
test('formatted fallback retains boundaries without guessing roles or masking timestamps',()=>{
 const rows=conversationFromTranscript({transcript:'[02/12/2026 13:00] João: Olá\n[02/12/2026 13:01] Sistema [nota interna]: Encaminhado\n[02/12/2026 13:02] João: Olá'})!
 assert.equal(rows.length,3);assert.equal(rows[0].kind,'unknown');assert.equal(rows[1].internal,true)
 assert.equal(rows[2].text,rows[0].text);assert.equal(rows[0].time,'02/12/2026 13:00')
 assert.equal(conversationFromTranscript({text:'Sem fronteiras'}),null)
})
test('privacy masking and unknown markup rendered as literal text, no generated attachments',()=>{
 const rows=conversationFromDetail({id:100,messages:[m(1,'agent','<p>contato@example.com</p><script>texto</script>')]},'100')!
 assert.match(rows[0].text,/\[email\]/);assert.match(rows[0].text,/<script>texto<\/script>/)
 assert.equal(rows[0].attachmentCount,0)
})

test('live structured fallback masks access credentials split into consecutive replies',()=>{
 const detail={id:100,messages:[m(1,'agent','Envie os dados de acesso do TeamViewer.'),m(2,'contact','123456789'),m(3,'contact','Fixture7Z'),m(4,'agent','Estou vendo sua tela.'),m(5,'contact','Obrigada, deu certo.')]}
 const rows=conversationFromDetail(detail,'100')!
 assert.doesNotMatch(JSON.stringify(rows),/Fixture7Z|123456789/)
 assert.equal(rows[4].text,'Obrigada, deu certo.')
 assert.equal(rows.length,5)
})
test('formatted fallback masks an opaque access reply even if role is unknown',()=>{
 const rows=conversationFromTranscript('[02/12/2026 13:00] Analista: Envie os dados de acesso.\n[02/12/2026 13:01] Cliente: Fixture7Z')!
 assert.doesNotMatch(JSON.stringify(rows),/Fixture7Z/)
 assert.equal(rows.length,2)
})
