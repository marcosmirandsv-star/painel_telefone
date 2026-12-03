import test from 'node:test'
import assert from 'node:assert/strict'
import { auditDepartmentJourney, auditOwnerJourney } from '../src/lib/clickdesk-reconcile-journey.ts'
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
test('department changes require a complete consistent chain before closure',()=>{
 const first={id:'d1',field:'department',old:null,new:'Fiscal',created_at:'2026-10-05T18:10:55Z'}
 const second={id:'d2',field:'department',old:'Fiscal',new:'ERP',created_at:'2026-10-05T18:11:35Z'}
 const valid=auditDepartmentJourney([first,second],end,true)
 assert.equal(valid.verified,true)
 assert.equal(valid.transitionCount,1)
 assert.equal(auditDepartmentJourney([first,{...second,old:'Outros'}],end,true).verified,false)
 assert.equal(auditDepartmentJourney([first,second],end,false).verified,false)
})
