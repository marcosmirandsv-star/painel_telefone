import test from 'node:test'
import assert from 'node:assert/strict'
import {describeDailyVolume,nextDailyIndex,periodDates} from '../src/lib/daily-volume.ts'

test('a régua distingue zero confirmado de dia sem cobertura',()=>{
 assert.equal(describeDailyVolume({date:'2026-11-29',covered:false,attendances:0}),'Sem cobertura diária confirmada')
 assert.equal(describeDailyVolume({date:'2026-11-28',covered:true,attendances:0}),'0 atendimentos')
 assert.equal(describeDailyVolume({date:'2026-11-28',covered:true,attendances:1}),'1 atendimento')
})

test('a régua enumera integralmente janelas curtas e longas sem perder dias sem registro',()=>{
 for(const length of [7,14,30,31,90]){
  const start='2026-01-01',end=new Date(Date.parse(start+'T00:00:00Z')+(length-1)*86400000).toISOString().slice(0,10)
  const dates=periodDates(start,end)
  assert.equal(dates.length,length)
  assert.equal(dates[0],start)
  assert.equal(dates.at(-1),end)
  assert.equal(new Set(dates).size,length)
 }
})

test('fevereiro, bissexto e virada de ano preservam datas civis',()=>{
 assert.deepEqual(periodDates('2024-02-28','2024-03-01'),['2024-02-28','2024-02-29','2024-03-01'])
 assert.deepEqual(periodDates('2026-02-28','2026-03-01'),['2026-02-28','2026-03-01'])
 assert.deepEqual(periodDates('2026-12-31','2027-01-02'),['2026-12-31','2027-01-01','2027-01-02'])
 assert.deepEqual(periodDates('2026-02-30','2026-03-01'),[])
})

test('setas respeitam limites do período',()=>{
 assert.equal(nextDailyIndex(0,'ArrowRight',90),1)
 assert.equal(nextDailyIndex(89,'ArrowLeft',90),88)
 assert.equal(nextDailyIndex(0,'ArrowLeft',90),null)
 assert.equal(nextDailyIndex(89,'ArrowRight',90),null)
 assert.equal(nextDailyIndex(10,'Enter',90),null)
})
