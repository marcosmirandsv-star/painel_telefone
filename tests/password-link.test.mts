import test from 'node:test'
import assert from 'node:assert/strict'
import {passwordLinkKind} from '../src/lib/password-link.ts'

test('links de recuperação e convite preservam a intenção na rota Chat',()=>{
 assert.equal(passwordLinkKind('https://painel-telefone.vercel.app/chat#access_token=opaque&type=recovery'),'recovery')
 assert.equal(passwordLinkKind('https://painel-telefone.vercel.app/chat?type=recovery'),'recovery')
 assert.equal(passwordLinkKind('https://painel-telefone.vercel.app/chat?convite=1'),'invite')
 assert.equal(passwordLinkKind('https://painel-telefone.vercel.app/chat'),null)
})
