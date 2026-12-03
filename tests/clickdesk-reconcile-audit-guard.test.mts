import test from 'node:test'
import assert from 'node:assert/strict'
import { RECONCILE_AUDIT_IDS } from '../src/lib/clickdesk-reconcile-audit-scope.ts'
import { validateAuditAdmission, auditReadPath, createBoundedAuditReader } from '../src/lib/clickdesk-reconcile-audit-guard.ts'
const id = RECONCILE_AUDIT_IDS[0]
test('exactly fifteen distinct authorized IDs',()=>{assert.equal(RECONCILE_AUDIT_IDS.length,15);assert.equal(new Set(RECONCILE_AUDIT_IDS).size,15)})
test('admission fails closed',()=>{
 const input={ticketId:id,enabled:true,expiresAt:'2026-12-04T03:00:00Z'}
 const now=Date.parse('2026-12-04T02:00:00Z')
 assert.equal(validateAuditAdmission(input,now),true)
 for(const bad of [{...input,enabled:false},{...input,ticketId:'1'},{...input,expiresAt:'invalid'}])assert.equal(validateAuditAdmission(bad,now),false)
 assert.equal(validateAuditAdmission(input,Date.parse(input.expiresAt)),false)
})
test('only exact ticket read paths allowed',()=>{
 for(const suffix of ['', '/transcript','/messages?page=1&per_page=200','/events?page=50&per_page=200'])assert.equal(auditReadPath(id,'/tickets/'+id+suffix),true)
 for(const path of ['/tickets/1','/tickets/'+id+'/../1','/tickets/'+id+'/messages?page=51&per_page=200','/tickets/'+id+'/messages?page=1&per_page=200&other=1'])assert.equal(auditReadPath(id,path),false)
})
test('request cap and source failure stop further reads',async()=>{
 let count=0
 const read=createBoundedAuditReader(id,async()=>++count,3)
 for(let i=0;i<3;i++)await read('/tickets/'+id)
 await assert.rejects(read('/tickets/'+id))
 assert.equal(count,3)
 const failed=createBoundedAuditReader(id,async()=>{throw Error('source')})
 await assert.rejects(failed('/tickets/'+id))
 await assert.rejects(failed('/tickets/'+id),/audit_read_blocked/)
})
test('HTTP 429 stops the ticket reader without a retry',async()=>{
 let attempts=0
 const read=createBoundedAuditReader(id,async()=>{attempts++;throw Error('source_rate_limited')})
 await assert.rejects(read('/tickets/'+id),/source_rate_limited/)
 await assert.rejects(read('/tickets/'+id),/audit_read_blocked/)
 assert.equal(attempts,1)
})
test('a single ticket never exceeds the full 24-request reservation',async()=>{
 let calls=0
 const read=createBoundedAuditReader(id,async()=>++calls)
 for(let i=0;i<24;i++)assert.equal(await read('/tickets/'+id),i+1)
 await assert.rejects(read('/tickets/'+id),/audit_read_blocked/)
 assert.equal(calls,24)
})
