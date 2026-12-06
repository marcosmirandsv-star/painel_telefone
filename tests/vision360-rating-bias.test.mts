import test from 'node:test'
import assert from 'node:assert/strict'
import {buildQualitativePrompt} from '../src/lib/vision360-activation/prompt.ts'

test('a nota original não influencia o prompt inicial da Visão 360º',()=>{
 const base={transcript:'Cliente: Preciso de orientação. Analista: Vamos verificar.',area:'Chat',occurredDate:'2026-11-16'}
 const positive=buildQualitativePrompt({...base,satisfaction:'positive'})
 const negative=buildQualitativePrompt({...base,satisfaction:'negative'})
 assert.equal(positive,negative)
 assert.match(positive,/Nota do cliente omitida/)
})

