import {test} from 'node:test'
import assert from 'node:assert/strict'
import {verifiedAnalystStructuredSource} from '../src/lib/analyst-structured-source.ts'
const message={id:1,author:'João',author_type:'agent',visibility:'public',body:'<strong>Texto</strong><em>preservado</em>',created_at:'2026-12-11T14:20:00Z',attachments:[]}
const snapshot={id:'123',messages:[message]}
test('preserva HTML e verifica conteúdo de três leituras estruturadas',()=>{const result=verifiedAnalystStructuredSource(snapshot,structuredClone(snapshot),[structuredClone(message)],'123');assert.equal(result.messages[0].text,message.body)})
test('rejeita alteração do corpo mesmo com ID idêntico',()=>{assert.throws(()=>verifiedAnalystStructuredSource(snapshot,{...snapshot,messages:[{...message,body:'alterado'}]},[message],'123'))})
test('rejeita mensagem ausente ou identidade incorreta',()=>{assert.throws(()=>verifiedAnalystStructuredSource(snapshot,snapshot,[],'123'));assert.throws(()=>verifiedAnalystStructuredSource(snapshot,snapshot,[message],'124'))})
