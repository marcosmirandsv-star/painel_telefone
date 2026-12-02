import {test} from 'node:test'
import assert from 'node:assert/strict'
import {assembleCapture} from './capture-assembly.ts'
import {initialCaptureTasks} from './capture-plan.ts'
import {CaptureSourceError,captureFailure} from './capture-http-error-v2.mjs'
const registry=[{clickdesk_owner_id:23,source_owner_name:'Carlos Lemos',source_owner_key:'carlos lemos'},{clickdesk_owner_id:24,source_owner_name:'Christian Matozinho',source_owner_key:'christian matozinho'}]
const rating=(id:number,owner:string)=>({ticket_id:id,number:String(id),owner,rated_at:'02/11/2026 10:00:00',sentiment:'positive',label:'Ótimo'})
const fixture=()=>({
 group:{summary:{resolved:20},unowned:{resolved:3},people:[],agents:[{id:23,name:'Carlos Henrique',resolved:7,replies:20,csat_total:2},{id:24,name:'Christian Matozinho',resolved:9,replies:30,csat_total:1},{id:12,name:'Ana Julia',resolved:1,csat_total:0}]},
 'ratings:3:1':{last_page:1,total:2,data:[rating(100,'Carlos Henrique'),rating(101,'Christian Matozinho')]},
 'ratings:12:1':{last_page:1,total:1,data:[rating(102,'Carlos Henrique')]}
})
test('plan fetches both departments without owner filter; retains historical owners',()=>{
 const tasks=initialCaptureTasks('2026-11-01','2026-11-30',[23,24])
 assert.equal(tasks.length,3)
 assert.equal(tasks.some(t=>t.path.includes('owner_ids')),false)
 const params=new URLSearchParams(tasks[0].path.split('?')[1])
 assert.deepEqual(params.getAll('department_ids[]'),['3','12'])
})
test('resolved across departments and ratings preserved despite absent active people list',()=>{
 const output=assembleCapture(registry,'2026-11-01','2026-11-30',fixture())
 assert.deepEqual(output.records.map(r=>[r.source_owner_key,r.attendances,r.resolved,r.positive_reviews,r.attendance_basis]),[['carlos lemos',7,7,2,'resolved'],['christian matozinho',9,9,1,'resolved']])
 assert.equal(output.votes.length,3)
})
test('incomplete rating pagination blocks publication',()=>{
 const parts=fixture();parts['ratings:3:1'].total=3
 assert.throws(()=>assembleCapture(registry,'2026-11-01','2026-11-30',parts),/incomplete/)
})
test('source resolved mismatch blocks publication',()=>{
 const parts=fixture();parts.group.summary.resolved=999
 assert.throws(()=>assembleCapture(registry,'2026-11-01','2026-11-30',parts),/not_reconciled/)
})
test('duplicate source agent blocks publication',()=>{
 const parts=fixture();parts.group.agents.push(parts.group.agents[0])
 assert.throws(()=>assembleCapture(registry,'2026-11-01','2026-11-30',parts),/agent_ids/)
})
test('missing source resolved is never converted to zero',()=>{
 const parts=fixture();delete (parts.group.agents[0] as any).resolved
 assert.throws(()=>assembleCapture(registry,'2026-11-01','2026-11-30',parts),/invalid_resolved/)
})
test('rating count mismatch blocks publication',()=>{
 const parts=fixture();parts.group.agents[0].csat_total=3
 assert.throws(()=>assembleCapture(registry,'2026-11-01','2026-11-30',parts),/CSAT/)
})
test('422 terminal; 429 retry with server wait',()=>{
 assert.equal(captureFailure(new CaptureSourceError(422),1).terminal,true)
 assert.deepEqual(captureFailure(new CaptureSourceError(429,60),1),{status:429,retryAfterSeconds:60,terminal:false})
})

