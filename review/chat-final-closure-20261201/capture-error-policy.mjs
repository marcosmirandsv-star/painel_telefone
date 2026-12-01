// Pure policy for capture and investigation. No upstream body, URL, headers or secrets retained.
export function classifySourceFailure(status,attempt,retryAfterSeconds){
 const n=Number.isInteger(status)?status:null;
 const a=Number.isInteger(attempt)&&attempt>=1&&attempt<=5?attempt:5;
 let code=n!==null&&n>=100&&n<=599?'source_http_'+n:'source_transport_failure';
 let retryable=n===null||n===408||n===425||n===429||(n>=500&&n<=599);
 const requested=Number(retryAfterSeconds);
 if(retryable&&Number.isFinite(requested)&&requested>600){retryable=false;code+='_retry_after_exceeds_window';}
 const seconds=Math.max(30*Math.pow(2,a-1),Number.isFinite(requested)&&requested>0?Math.ceil(requested):0);
 return {code,retryable,terminal:!retryable||a>=5,retrySeconds:!retryable||a>=5?0:seconds,category:n===422?'request_rejected':n===401||n===403?'authorization':n===429?'rate_limited':retryable?'transient':'unexpected_http'};
}
export function routeClass(taskKey){
 if(taskKey==='group')return 'group';
 if(/^owner:[0-9]+$/.test(taskKey))return 'owner';
 if(/^ratings:[0-9]+:[0-9]+$/.test(taskKey))return 'ratings';
 return 'unknown';
}
