/** Contextual masking of credential exchanges, including split replies.
 * Keep message IDs, chronology and all non-sensitive text. No raw values are logged.
 * A bounded window is deliberately conservative around explicit access requests.
 */
const omitted='[Dados de acesso omitidos]'
const reply='[Resposta a possível solicitação de acesso omitida]'
const marker=/^\[(?:Dados de acesso omitidos|Resposta a poss[ií]vel solicita[cç][aã]o de acesso omitida|Resposta a pedido de acesso omitida|identificador omitido|identificador|cpf|cnpj|telefone|email omitido|email)\]$/i
const request=/\b(?:teamviewer|anydesk|senha|password|dados de acesso|credenciais|c[oó]digo de acesso|c[oó]digo de verifica[cç][aã]o)\b/i
const explicit=/\b(?:senha|password|token|api.?key|login|usu[aá]rio|teamviewer|anydesk|c[oó]digo de acesso)\s*(?:[:=]|\b(?:é|e|seria)\b)\s*\S+/i
const opaque=/^(?=.{4,64}$)(?=.*\d)[A-Za-z0-9!@#$%&*_.+\-]+$/
export function maskAccessExchange<T extends {text:string}>(messages:readonly T[],isCustomer:(m:T)=>boolean,isUnknown:(m:T)=>boolean=()=>false):T[]{
 let remaining=0,awaiting=false
 return messages.map(m=>{
  const text=m.text.trim(),customer=isCustomer(m),unknown=isUnknown(m)
  if(remaining>0)remaining--
  if(explicit.test(text)||text===omitted){remaining=12;awaiting=!customer;return {...m,text:omitted}}
  if(marker.test(text)){
   if(text===reply||/resposta a pedido de acesso/i.test(text)){if(remaining===0)remaining=8;awaiting=false}
   return m
  }
  if(request.test(text)){remaining=12;awaiting=!customer;return m}
  if(remaining>0&&(customer||unknown)&&((awaiting&&customer)||opaque.test(text))){
   awaiting=false;return {...m,text:reply}
  }
  if(customer)awaiting=false
  return m
 })
}
