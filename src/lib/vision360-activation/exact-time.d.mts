export type ExactProof={ok:true;cutoff:string;closedAt:string;closureEventAt:string;lastMessageAt:string;sourceVersion:string;ratingHash:string;score:number}|{ok:false;reason:string};
export function proveExactRating(input:unknown):ExactProof;
