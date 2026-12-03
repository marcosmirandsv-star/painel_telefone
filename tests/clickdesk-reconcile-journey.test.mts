import test from 'node:test'
import assert from 'node:assert/strict'
import { auditOwnerJourney } from '../src/lib/clickdesk-reconcile-journey.ts'
const end='2026-10-05T18:21:43Z'
const rows=[
 {id:'23724',field:'owner',old:null,new:'Polliana Santana',created_at:'2026-10-05T18:10:55Z'},
 {id:'23736',field:'owner',old:'Polliana Santana',new:'Diego Machado',created_at:'2026-10-05T18:11:35Z'}
]
test('1053524 historical owner sequence adapted to runtime fields',()=>{
 const r=auditOwnerJourney(rows,end,true)
 assert.equal(r.verified,true)
 assert.equal(r.transferCount,1)
 assert.deepEqual(r.eventIds,['23724','23736'])
})
test('incomplete history never verifies',()=>assert.equal(auditOwnerJourney(rows,end,false).verified,false))
test('contradictory owner chain never verifies',()=>assert.equal(auditOwnerJourney([rows[0],{...rows[1],old:'Other'}],end,true).verified,false))
test('same timestamp is ambiguous',()=>assert.equal(auditOwnerJourney([rows[0],{...rows[1],created_at:rows[0].created_at}],end,true).verified,false))
