export interface ActivationState {enabled:boolean;pending:boolean;activationRequested?:boolean;scheduledRevision?:number;reason?:string}
/** Only a positive native assertion can release an attempted restart lock. */
export function mayUnlockAfterActivationFailure(attempted:boolean,state:ActivationState|null):boolean{
  if(!attempted)return true;
  if(state?.enabled!==true||state.reason==='OTA_STATE_UNAVAILABLE'||state.activationRequested===true)return false;
  return state.pending===false||(state.pending===true&&state.activationRequested===false);
}
export async function recoverActivationFailure(attempted:boolean,read:()=>Promise<ActivationState>):Promise<{state:ActivationState|null;unlock:boolean}>{
  let state:ActivationState|null=null;
  try{state=await read();}catch{/* unknown native state stays locked */}
  return {state,unlock:mayUnlockAfterActivationFailure(attempted,state)};
}
export function otaWebVersion(bundle:{id?:unknown;version?:unknown}|null|undefined):string|null{
  if(bundle?.id==='builtin')return 'Incluida en APK';
  const value=bundle?.version;
  if(typeof value!=='string'||!/^\d+\.\d+\.\d+(?:\+ota\.\d+)?$/.test(value))return null;
  return value.split('+')[0];
}
/** Capgo reload waits for app-ready before clearing next: acknowledge a healthy
 * selected page while still locked only if the actual current revision matches. */
export function activationMatchesCurrent(state:ActivationState,bundle:{id?:unknown;version?:unknown}|null|undefined):boolean{
  const revision=state.scheduledRevision;
  return state.enabled===true&&state.pending===true&&state.activationRequested===true&&
    state.reason!=='OTA_STATE_UNAVAILABLE'&&typeof revision==='number'&&Number.isSafeInteger(revision)&&revision>0&&
    typeof bundle?.id==='string'&&bundle.id!=='builtin'&&bundle.id.length>0&&
    typeof bundle.version==='string'&&/^\d+\.\d+\.\d+\+ota\.\d+$/.test(bundle.version)&&
    bundle.version.endsWith('+ota.'+revision);
}
