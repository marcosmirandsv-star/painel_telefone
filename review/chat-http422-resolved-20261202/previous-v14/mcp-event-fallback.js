export function validEvents(v){
 return Array.isArray(v)&&v.length<1000&&v.every(e=>e&&typeof e==='object'&&Number.isSafeInteger(e.id)&&e.id>=0&&typeof e.field==='string'&&typeof e.created_at==='string'&&Number.isFinite(Date.parse(e.created_at)))&&new Set(v.map(e=>e.id)).size===v.length
}
export function decodeMcp(v){
 if(!v||v.jsonrpc!=='2.0'||v.id!==1||v.error||v.result?.isError!==false||v.result?.content?.length!==1)throw Error('mcp_invalid_envelope')
 const block=v.result.content[0]
 if(block.type!=='text'||typeof block.text!=='string')throw Error('mcp_invalid_content')
 const data=JSON.parse(block.text)
 if(data.status!==200||!validEvents(data.body))throw Error('mcp_invalid_events')
 return data.body
}
export async function recoverEvents(path,signal,rest,mcp,onSource=()=>{}){
 if(!/^\/tickets\/[0-9]+\/events$/.test(path))return rest()
 let original
 try{const data=await rest();if(validEvents(data)){onSource('rest');return data}original=Error('invalid_rest_events')}
 catch(e){if(signal.aborted||[401,403,429].includes(e?.status))throw e;original=e}
 if(signal.aborted)throw original
 try{const data=decodeMcp(await mcp());if(data.length===0)throw Error('mcp_empty_unconfirmed');onSource('mcp');return data}catch(e){if([401,403,429].includes(e?.status))throw e;throw original}
}

