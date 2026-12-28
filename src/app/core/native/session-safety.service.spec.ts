import { describe,it,expect } from 'vitest';
import { SessionSafetyService } from './session-safety.service';
describe('session restart safety',()=>{
 it('blocks each non-empty workspace condition and permits only home and empty',()=>{
 const s=new SessionSafetyService();
 expect(s.canRestart(true,0,0,false)).toBe(true);
 for(const args of [[false,0,0,false],[true,1,0,false],[true,0,1,false],[true,0,0,true]] as const)
 expect(s.canRestart(args[0],args[1],args[2],args[3])).toBe(false);
 });
 it('holds nested render/save leases through asynchronous completion and releases on failure',async()=>{
 const s=new SessionSafetyService();let release!:()=>void;
 const job=s.run('render',async()=>{await s.run('save',()=>new Promise<void>(r=>release=r));});
 expect(s.canRestart(true,0,0,false)).toBe(false);expect(s.discardConfirmed()).toBe(false);
 release();await job;expect(s.canRestart(true,0,0,false)).toBe(true);
 await expect(s.run('import',async()=>{throw Error('fixture');})).rejects.toThrow('fixture');expect(s.busy()).toBe(false);
 });
 it('retains cancelled and unconfirmed results for retry, discarding only explicitly',()=>{
 const s=new SessionSafetyService();const b=new Blob(['test']);
 s.record(b,'clip.mp4','cancelled');expect(s.unsaved()).toHaveLength(1);expect(s.canRestart(true,0,0,false)).toBe(false);
 s.record(b,'clip.mp4','download-requested');expect(s.unsaved()).toHaveLength(1);
 s.record(b,'clip.mp4','saved');expect(s.unsaved()).toHaveLength(0);
 s.track(b,'clip.mp4');expect(s.discardConfirmed()).toBe(true);expect(s.canRestart(true,0,0,false)).toBe(true);
 });
 it('locks restart before activation and rejects new imports while restart pending',async()=>{
 const s=new SessionSafetyService();expect(s.lockRestart(true,0,0,false)).toBe(true);
 expect(s.lockRestart(true,0,0,false)).toBe(false);
 await expect(s.run('import',async()=>{})).rejects.toThrow('actualización');
 s.unlockRestart();expect(s.canRestart(true,0,0,false)).toBe(true);
 });
});