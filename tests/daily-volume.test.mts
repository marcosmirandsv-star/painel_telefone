import test from 'node:test'
import assert from 'node:assert/strict'
import {describeDailyVolume} from '../src/lib/daily-volume.ts'

test('a régua distingue zero confirmado de dia sem cobertura',()=>{
 assert.equal(describeDailyVolume({date:'2026-11-29',covered:false,attendances:0}),'Sem cobertura diária confirmada')
 assert.equal(describeDailyVolume({date:'2026-11-28',covered:true,attendances:0}),'0 atendimentos')
 assert.equal(describeDailyVolume({date:'2026-11-28',covered:true,attendances:1}),'1 atendimento')
})
