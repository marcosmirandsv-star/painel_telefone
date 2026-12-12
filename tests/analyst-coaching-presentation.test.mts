import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

test('parecer individual apresenta fatores, exemplo e limitações preservados',()=>{
 const source=readFileSync(new URL('../src/components/chat/AnalystReviews.tsx',import.meta.url),'utf8')
 assert.match(source,/feedback\?\.factors\?\.map/)
 assert.match(source,/feedback\?\.example_phrase/)
 assert.match(source,/feedback\?\.limitation/)
})
