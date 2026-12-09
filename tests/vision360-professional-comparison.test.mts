import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compareProfessionalReadings,normalizeQualitativeAnalysis} from '../src/lib/clickdesk-qualitative.ts'
const evidence=(message_id:string,quote='Texto observado e verificável.')=>({message_id,quote,scope:'analyst_behavior'})
const common=evidence('m1'),extra=evidence('m2'),other=evidence('m3')
const reading=(kind:string,refs:unknown[],coaching=false)=>({_evidence_redacted:true,exclusion_eligible:false,primary_cause:{category:'unclear'},human_influence:{classification:'unclear'},controllability:{classification:'unclear'},analyst_takeaway:{kind,summary:'Orientação '+kind},coaching_signal:{available:coaching},development_evidence:refs,evidence_refs:refs})
const source=(a:unknown,b:unknown)=>({_analysis_version:3,_two_independent_readings:true,_readings_agreed:false,_evidence_redacted:true,exclusion_eligible:false,_source_coverage:{mode:'snapshot_verified',text_only:true,partial:true,exhaustive:false},_independent_readings:[a,b],analyst_takeaway:{kind:'none',summary:'Inconclusivo'},primary_cause:{category:'unclear'},human_influence:{classification:'unclear'}})
test('recover common direction with different evidence lists without overriding strict audit or cause',()=>{
 const raw=source(reading('maintain',[common,extra]),reading('maintain',[common,other],true))
 const before=JSON.stringify(raw),out=normalizeQualitativeAnalysis(raw,'negative')
 assert.deepEqual(out.professional_comparison,{kind:'maintain',summaries:['Orientação maintain','Orientação maintain'],shared_evidence_count:1,coaching_disagreement:true})
 assert.equal(out.analyst_takeaway.kind,'none');assert.equal(out.primary_cause.category,'unclear');assert.equal(out.human_influence.classification,'unclear')
 assert.equal(JSON.stringify(raw),before);assert.equal(raw._readings_agreed,false)
})
test('same category without shared verbatim evidence is not recoverable',()=>{
 assert.equal(compareProfessionalReadings(source(reading('develop',[common]),reading('develop',[other]))),undefined)
 assert.equal(compareProfessionalReadings(source(reading('develop',[common]),reading('maintain',[common]))),undefined)
 assert.equal(compareProfessionalReadings(source(reading('develop',[common]),reading('develop',[evidence('m1','Trecho diferente e verificável.')]))),undefined)
})
test('only verified redacted source and independently catalogued own evidence qualify',()=>{
 const raw=source(reading('maintain',[common]),reading('maintain',[common]))
 assert.equal(compareProfessionalReadings({...raw,_source_coverage:{mode:'unverified'}}),undefined)
 assert.equal(compareProfessionalReadings({...raw,_evidence_redacted:false}),undefined)
 assert.equal(compareProfessionalReadings(source(reading('maintain',[common]),{...reading('maintain',[common]),evidence_refs:[]})),undefined)
 assert.equal(compareProfessionalReadings({...raw,_readings_agreed:true}),undefined)
})
