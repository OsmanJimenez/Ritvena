import { Injectable, inject, signal, afterNextRender } from '@angular/core';
import { Router } from '@angular/router';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { SessionSafetyService } from './session-safety.service';
import { WorkspaceStateService } from '../../infrastructure/storage/workspace-state.service';
import { ThemeService } from '../theme/theme.service';
import { mayUnlockAfterActivationFailure, recoverActivationFailure, otaWebVersion, activationMatchesCurrent, type ActivationState } from './ota-lifecycle';
type Offer={available:true;version:string;revision:number;bytes:number;token:string};
interface OtaNative {
  status():Promise<ActivationState & {revision:number}>;
  check():Promise<Offer|{available:false;reason?:string}>;
  downloadAndSchedule(o:{revision:number;token:string}):Promise<{scheduled:boolean;revision:number}>;
  activate():Promise<{activated:boolean;revision:number}>;
}
const bridge=registerPlugin<OtaNative>('PhotoLayraOta');
const capgo=registerPlugin<{notifyAppReady():Promise<unknown>;reload():Promise<void>;current():Promise<{bundle?:{id?:string;version?:string}}>}>('CapacitorUpdater');
@Injectable({providedIn:'root'})
export class OtaService {
  readonly enabled=signal(false);readonly pending=signal(false);readonly offer=signal<Offer|null>(null);
  readonly message=signal('');readonly working=signal(false);readonly endDialog=signal(false);
  readonly webVersion=signal<string|null>(null);
  private readonly router=inject(Router);private readonly workspace=inject(WorkspaceStateService);
  readonly safety=inject(SessionSafetyService);private readonly theme=inject(ThemeService);
  constructor(){
    if(this.nativeOta()){this.safety.holdRestart();this.message.set('Verificando el estado de actualización…');}
    afterNextRender(()=>void this.ready());
  }
  private nativeOta():boolean{return Capacitor.isNativePlatform()&&Capacitor.isPluginAvailable('PhotoLayraOta')&&Capacitor.isPluginAvailable('CapacitorUpdater');}
  private async ready():Promise<void>{
    if(!this.nativeOta())return;
    try{
      let status=await bridge.status();
      for(let i=0;status.reason==='OTA_STATE_UNAVAILABLE'&&i<3;i++){await new Promise(r=>setTimeout(r,250));status=await bridge.status();}
      if(!mayUnlockAfterActivationFailure(true,status)){
        const current=await capgo.current();
        if(!activationMatchesCurrent(status,current.bundle)){
          this.enabled.set(status.enabled===true);this.pending.set(status.pending===true);
          this.message.set('Hay un reinicio pendiente o no se pudo verificar su estado. Cierra y vuelve a abrir Ritvena sin editar.');return;
        }
        // The selected new bundle must acknowledge readiness before native clears next.
        // Keep all editing locked throughout health and acknowledgement.
      }
      // Wait boundedly for router and theme initialization, never acknowledge
      // a marker-only rollback bundle or a controlled service worker.
      const healthy=()=>!document.hidden&&this.router.url==='/'&&location.origin==='https://localhost'&&
        !!document.querySelector('rv-root h1')&&document.documentElement.dataset['atrTheme']===this.theme.mode()&&
        !navigator.serviceWorker?.controller&&!this.workspace.videoAssets().length&&
        !this.workspace.audioAssets().length&&!this.workspace.isProcessing()&&!this.safety.unsaved().length;
      const end=performance.now()+6500;
      while(!healthy()&&performance.now()<end)await new Promise(r=>setTimeout(r,100));
      if(!healthy()){this.message.set('No se pudo verificar una sesión segura. Cierra y vuelve a abrir Ritvena sin editar.');return;}
      const saved=localStorage.getItem('ritvena-theme-mode');
      if(saved&&['dark','light','system'].includes(saved)&&saved!==this.theme.mode()){this.message.set('No se pudo verificar el tema local. Cierra y vuelve a abrir Ritvena sin editar.');return;}
      await capgo.notifyAppReady();
      let after=await bridge.status();
      for(let i=0;!mayUnlockAfterActivationFailure(true,after)&&i<8;i++){
        await new Promise(r=>setTimeout(r,250));after=await bridge.status();
      }
      this.pending.set(after.pending===true);this.enabled.set(after.enabled===true);
      if(!mayUnlockAfterActivationFailure(true,after)){
        this.message.set('Hay un reinicio pendiente. Cierra y vuelve a abrir Ritvena sin editar.');return;
      }
      this.safety.unlockRestart();this.message.set('');
      try{this.webVersion.set(otaWebVersion((await capgo.current()).bundle));}catch{this.webVersion.set(null);}
    }catch{
      if(this.safety.restarting())this.message.set('No se pudo verificar el reinicio pendiente. Cierra y vuelve a abrir Ritvena sin editar.');
      // Watchdog will roll back an unhealthy staged bundle.
    }
  }
  private args():[boolean,number,number,boolean]{return [this.router.url==='/',this.workspace.videoAssets().length,this.workspace.audioAssets().length,this.workspace.isProcessing()];}
  canRestart():boolean{return this.enabled()&&!this.working()&&!this.endDialog()&&this.safety.canRestart(...this.args());}
  async check():Promise<void>{
    if(!this.canRestart()){this.message.set('Finaliza la sesión de edición antes de buscar actualizaciones.');return;}
    this.working.set(true);this.offer.set(null);
    try{const r=await bridge.check();if(r.available)this.offer.set(r);else this.message.set('No hay una actualización firmada compatible disponible.');}
    catch{this.message.set('No se pudo buscar una actualización. Puedes seguir editando sin conexión.');}
    finally{this.working.set(false);}
  }
  async download():Promise<void>{
    const offer=this.offer();if(!offer||!this.canRestart())return;
    this.working.set(true);this.offer.set(null);
    try{const r=await bridge.downloadAndSchedule({revision:offer.revision,token:offer.token});this.pending.set(r.scheduled);this.message.set(r.scheduled?'Actualización preparada. Reinicia cuando hayas terminado.':'No se preparó la actualización.');}
    catch{this.message.set('No se pudo verificar la actualización.');}
    finally{this.working.set(false);}
  }
  requestEndSession():void{
    if(this.working()||this.safety.busy()||this.workspace.isProcessing()){this.message.set('Espera a que finalice la operación actual.');return;}
    this.endDialog.set(true);
  }
  async confirmEndSession():Promise<void>{
    if(!this.endDialog()||this.working()||this.workspace.isProcessing()||!this.safety.discardConfirmed())return;
    this.endDialog.set(false);this.workspace.clearAll();
    await this.router.navigateByUrl('/',{replaceUrl:true});this.message.set('Sesión finalizada.');
  }
  async restart():Promise<void>{
    if(!this.pending()||!this.canRestart()||!this.safety.lockRestart(...this.args()))return;
    this.working.set(true);let attempted=false;
    try{
      this.message.set('Reiniciando Ritvena…');
      attempted=true;
      const r=await bridge.activate();if(!r.activated)throw Error('not activated');
      await capgo.reload();
      // Keep the lock until this WebView actually reloads.
    }catch{
      const outcome=await recoverActivationFailure(attempted,()=>bridge.status());
      if(outcome.state?.enabled===true)this.pending.set(outcome.state.pending===true);
      this.working.set(false);
      if(outcome.unlock){
        this.safety.unlockRestart();this.message.set('No se pudo reiniciar. Puedes seguir editando.');
      }else{
        this.safety.holdRestart();this.message.set('Hay un reinicio pendiente. Cierra y vuelve a abrir Ritvena sin editar.');
      }
    }
  }
}