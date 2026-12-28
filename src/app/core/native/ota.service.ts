import { Injectable, inject, signal, afterNextRender } from '@angular/core';
import { Router } from '@angular/router';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { SessionSafetyService } from './session-safety.service';
import { WorkspaceStateService } from '../../infrastructure/storage/workspace-state.service';
import { ThemeService } from '../theme/theme.service';
type Offer={available:true;version:string;revision:number;bytes:number;token:string};
interface OtaNative {
  status():Promise<{enabled:boolean;pending:boolean;revision:number}>;
  check():Promise<Offer|{available:false;reason?:string}>;
  downloadAndSchedule(o:{revision:number;token:string}):Promise<{scheduled:boolean;revision:number}>;
  activate():Promise<{activated:boolean;revision:number}>;
}
const bridge=registerPlugin<OtaNative>('PhotoLayraOta');
const capgo=registerPlugin<{notifyAppReady():Promise<unknown>;reload():Promise<void>}>('CapacitorUpdater');
@Injectable({providedIn:'root'})
export class OtaService {
  readonly enabled=signal(false);readonly pending=signal(false);readonly offer=signal<Offer|null>(null);
  readonly message=signal('');readonly working=signal(false);readonly endDialog=signal(false);
  private readonly router=inject(Router);private readonly workspace=inject(WorkspaceStateService);
  readonly safety=inject(SessionSafetyService);private readonly theme=inject(ThemeService);
  constructor(){afterNextRender(()=>void this.ready());}
  private async ready():Promise<void>{
    if(!Capacitor.isNativePlatform()||!Capacitor.isPluginAvailable('PhotoLayraOta')||
       !Capacitor.isPluginAvailable('CapacitorUpdater'))return;
    try{
      const status=await bridge.status();
      if(!status.enabled)return;
      // Wait boundedly for router and theme initialization, never acknowledge
      // a marker-only rollback bundle or a controlled service worker.
      const healthy=()=>!document.hidden&&this.router.url==='/'&&location.origin==='https://localhost'&&
        !!document.querySelector('rv-root h1')&&document.documentElement.dataset['atrTheme']===this.theme.mode()&&
        !navigator.serviceWorker?.controller&&this.safety.canRestart(...this.args());
      const end=performance.now()+6500;
      while(!healthy()&&performance.now()<end)await new Promise(r=>setTimeout(r,100));
      if(!healthy())return;
      const saved=localStorage.getItem('ritvena-theme-mode');
      if(saved&&['dark','light','system'].includes(saved)&&saved!==this.theme.mode())return;
      await capgo.notifyAppReady();
      this.pending.set((await bridge.status()).pending);
      this.enabled.set(true);
    }catch{/* watchdog will roll back an unhealthy staged bundle */}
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
    this.working.set(true);
    try{const r=await bridge.activate();if(!r.activated)throw Error('not activated');await capgo.reload();}
    catch{this.safety.unlockRestart();this.working.set(false);this.message.set('No se pudo reiniciar.');}
  }
}