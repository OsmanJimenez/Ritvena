import {describe,it,expect} from 'vitest';
import {mayUnlockAfterActivationFailure,recoverActivationFailure,otaWebVersion,activationMatchesCurrent,type ActivationState} from './ota-lifecycle';
import {SessionSafetyService} from './session-safety.service';
describe('native OTA uncertain activation',()=>{
 it('only unlocks on no attempt or explicit native evidence of no scheduled activation',()=>{
   expect(mayUnlockAfterActivationFailure(false,null)).toBe(true);
   expect(mayUnlockAfterActivationFailure(true,{enabled:true,pending:false})).toBe(true);
   expect(mayUnlockAfterActivationFailure(true,{enabled:true,pending:true,activationRequested:false})).toBe(true);
   expect(mayUnlockAfterActivationFailure(true,{enabled:true,pending:true,activationRequested:true})).toBe(false);
   expect(mayUnlockAfterActivationFailure(true,{enabled:true,pending:false,activationRequested:true})).toBe(false);
   expect(mayUnlockAfterActivationFailure(true,{enabled:true,pending:true})).toBe(false);
   expect(mayUnlockAfterActivationFailure(true,{enabled:false,pending:false})).toBe(false);
   expect(mayUnlockAfterActivationFailure(true,{enabled:true,pending:false,reason:'OTA_STATE_UNAVAILABLE'})).toBe(false);
   expect(mayUnlockAfterActivationFailure(true,{enabled:true} as ActivationState)).toBe(false);
 });
 it('retains lock if native scheduling may have occurred and status cannot be read',async()=>{
   const safety=new SessionSafetyService();
   expect(safety.lockRestart(true,0,0,false)).toBe(true);
   const outcome=await recoverActivationFailure(true,async()=>{throw Error('bridge unavailable');});
   if(outcome.unlock)safety.unlockRestart();
   expect(safety.restarting()).toBe(true);
   expect(safety.canRestart(true,0,0,false)).toBe(false);
   await expect(safety.run('import',async()=>{})).rejects.toThrow('actualización');
 });
 it('permits editing only when native confirms the activation did not schedule',async()=>{
   const safety=new SessionSafetyService();safety.lockRestart(true,0,0,false);
   const status=await recoverActivationFailure(true,async()=>({enabled:true,pending:true,activationRequested:false}));
   if(status.unlock)safety.unlockRestart();
   expect(safety.canRestart(true,0,0,false)).toBe(true);
 });
 it('allows healthy selected revision acknowledgement while retaining the next lock',()=>{
   const s={enabled:true,pending:true,activationRequested:true,scheduledRevision:2};
   expect(activationMatchesCurrent(s,{id:'good',version:'0.1.2+ota.2'})).toBe(true);
   expect(activationMatchesCurrent(s,{id:'good',version:'0.1.2+ota.12'})).toBe(false);
   expect(activationMatchesCurrent(s,{id:'builtin',version:'0.1.2+ota.2'})).toBe(false);
   expect(activationMatchesCurrent({...s,scheduledRevision:undefined},{id:'good',version:'0.1.2+ota.2'})).toBe(false);
 });
 it('reports actual active web bundle, never native build version as OTA content',()=>{
   expect(otaWebVersion({id:'builtin',version:'0.1.0'})).toBe('Incluida en APK');
   expect(otaWebVersion({id:'good',version:'0.1.1+ota.1'})).toBe('0.1.1');
   expect(otaWebVersion({id:'unknown',version:'malformed'})).toBe(null);
   expect(otaWebVersion(undefined)).toBe(null);
 });
});
