import {classifySourceFailure} from './capture-error-policy.mjs';
import assert from 'node:assert/strict';
const cases=[[422,1,0,true,0],[401,1,0,true,0],[403,2,0,true,0],[404,1,0,true,0],[400,1,0,true,0],[429,1,120,false,120],[429,2,999,false,600],[500,2,0,false,60],[503,4,0,false,240],[503,5,0,true,0],[null,1,0,false,30],[408,3,0,false,120]];
for(const [status,attempt,retryAfter,terminal,retrySeconds] of cases){const got=classifySourceFailure(status,attempt,retryAfter);assert.equal(got.terminal,terminal);assert.equal(got.retrySeconds,retrySeconds);}
console.log(cases.length+' cases passed');
