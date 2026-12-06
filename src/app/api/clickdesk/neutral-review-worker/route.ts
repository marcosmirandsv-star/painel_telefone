// Deprecated neutral pilot. Audits are initiated only from the management panel.
// Keep this endpoint as a tombstone for any external scheduled caller.
export const runtime='nodejs'
export async function POST(){return Response.json({error:'neutral_worker_retired'},{status:410,headers:{'Cache-Control':'no-store'}})}

