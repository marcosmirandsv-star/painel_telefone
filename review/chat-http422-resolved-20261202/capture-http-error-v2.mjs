// No raw source body, credentials, or customer records in logs.
export class CaptureSourceError extends Error {
  constructor(status, retryAfterSeconds=null) {
    super('capture_source_http');
    this.name='CaptureSourceError';
    this.status=status;
    this.retryAfterSeconds=retryAfterSeconds;
  }
}
export function retryAfterSeconds(value, now=Date.now()) {
  if(typeof value!=='string'||!value.trim())return null;
  const trimmed=value.trim();
  if(/^\d+$/.test(trimmed))return Math.min(2147483647,Number(trimmed));
  const date=Date.parse(trimmed);
  if(!Number.isFinite(date))return null;
  return Math.min(2147483647,Math.max(0,Math.ceil((date-now)/1000)));
}
export function captureFailure(error,attempt) {
  if(!Number.isInteger(attempt)||attempt<1||attempt>5)throw Error('invalid_claim_attempt');
  const status=error instanceof CaptureSourceError && Number.isInteger(error.status)&&error.status>=100&&error.status<=599?error.status:null;
  const requested=error instanceof CaptureSourceError && Number.isInteger(error.retryAfterSeconds)&&error.retryAfterSeconds>=0?error.retryAfterSeconds:null;
  const retryable=status===null||[408,425,429].includes(status)||status>=500&&status<=599;
  return {status,retryAfterSeconds:requested,terminal:!retryable||attempt>=5||(requested??0)>600};
}

