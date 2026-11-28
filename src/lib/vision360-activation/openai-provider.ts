const record=(value:unknown):Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{ }

/** The provider schema is a formatting constraint; business validation remains in the runner. */
export function openaiSchema(value:unknown):unknown{
 if(Array.isArray(value))return value.map(openaiSchema)
 if(!value||typeof value!=='object')return value
 return Object.fromEntries(Object.entries(value).filter(([key])=>key!=='minItems'&&key!=='maxItems').map(([key,item])=>[key,openaiSchema(item)]))
}

export async function openaiStructuredReading(options:{key:string;model:string;prompt:string;schema:unknown;fetchImpl:typeof fetch;timeoutMs:number}){
 const {key,model,prompt,schema,fetchImpl,timeoutMs}=options
 const response=await fetchImpl('https://api.openai.com/v1/responses',{
  method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
  signal:AbortSignal.timeout(timeoutMs),
  body:JSON.stringify({model,input:prompt,store:false,max_output_tokens:5000,text:{format:{type:'json_schema',name:'vision360_reading',strict:true,schema:openaiSchema(schema)}}}),
 })
 if(!response.ok)throw Error('openai_http_'+response.status)
 const payload=record(await response.json())
 if(payload.status!=='completed')throw Error('openai_incomplete')
 const outputs=Array.isArray(payload.output)?payload.output:[]
 const contents=outputs.flatMap(item=>{const parts=record(item).content;return Array.isArray(parts)?parts:[]}).map(record)
 if(contents.some(part=>part.type==='refusal'))throw Error('openai_refusal')
 const texts=contents.filter(part=>part.type==='output_text'&&typeof part.text==='string').map(part=>String(part.text))
 if(texts.length!==1)throw Error('openai_incomplete')
 return JSON.parse(texts[0]) as unknown
}
