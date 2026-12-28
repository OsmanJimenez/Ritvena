import { Injectable, computed, signal } from '@angular/core';
export type SessionOperation = 'import' | 'render' | 'save' | 'share';
export interface UnsavedOutput { blob: Blob; filename: string; }
export type SaveOutcome = 'saved' | 'cancelled' | 'download-requested';
@Injectable({providedIn:'root'})
export class SessionSafetyService {
  private readonly count=signal(0);
  readonly busy=computed(()=>this.count()>0 || this.restarting());
  readonly restarting=signal(false);
  readonly unsaved=signal<readonly UnsavedOutput[]>([]);
  readonly notice=signal('');
  async run<T>(_kind:SessionOperation,task:()=>Promise<T>):Promise<T>{
    if(this.restarting())throw Error('Hay una actualización en proceso.');
    this.count.update(n=>n+1);
    try{return await task();} finally{this.count.update(n=>n-1);}
  }
  track(blob:Blob,filename:string):void{
    if(!this.unsaved().some(x=>x.blob===blob&&x.filename===filename))
      this.unsaved.update(items=>[...items,{blob,filename}]);
  }
  record(blob:Blob,filename:string,outcome:SaveOutcome):void{
    if(outcome==='saved'){
      this.unsaved.update(items=>items.filter(x=>x.blob!==blob||x.filename!==filename));
      this.notice.set('Archivo guardado.');
    }else{
      this.track(blob,filename);
      this.notice.set(outcome==='cancelled'?'Guardado cancelado. El resultado sigue en esta sesión.':'Descarga solicitada; verifica el archivo antes de cerrar la sesión.');
    }
  }
  discardConfirmed():boolean{
    if(this.busy())return false;
    this.unsaved.set([]);this.notice.set('');return true;
  }
  canRestart(home:boolean,videoCount:number,audioCount:number,processing:boolean):boolean{
    return home&&!videoCount&&!audioCount&&!processing&&!this.busy()&&!this.unsaved().length;
  }
  lockRestart(home:boolean,videoCount:number,audioCount:number,processing:boolean):boolean{
    if(!this.canRestart(home,videoCount,audioCount,processing))return false;
    this.restarting.set(true);return true;
  }
  holdRestart():void{this.restarting.set(true);}
  unlockRestart():void{this.restarting.set(false);}
}