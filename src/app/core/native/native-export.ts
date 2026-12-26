import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

interface NativeExportPlugin {
  saveAs(options: {path: string; filename: string; mime: string}): Promise<{saved: boolean}>;
}
const bridge = registerPlugin<NativeExportPlugin>('RitvenaExport');
const CHUNK_SIZE = 768 * 1024;

export const nativeExports = () => Capacitor.isNativePlatform();
function base64(blob: Blob): Promise<string> {
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const result = String(reader.result);
      const comma = result.indexOf(',');
      if (comma < 0) reject(Error('No se pudo preparar el archivo.'));
      else resolve(result.slice(comma + 1));
    };
    reader.readAsDataURL(blob);
  });
}
export function safeExportName(filename: string): string {
  const cleaned = filename.replace(/[\/\\\u0000-\u001f\u007f]/g,'_').trim().slice(0,180);
  return cleaned === '.' || cleaned === '..' || !cleaned ? 'ritvena-export' : cleaned;
}
async function stage(blob: Blob, filename: string): Promise<{path:string; folder:string; name:string; uri:string}> {
  if (!blob.size) throw Error('El archivo está vacío.');
  const name = safeExportName(filename);
  const folder = 'ritvena-export/' + crypto.randomUUID();
  const path = folder + '/' + name;
  try {
    for (let offset = 0; offset < blob.size; offset += CHUNK_SIZE) {
      const data = await base64(blob.slice(offset, Math.min(offset + CHUNK_SIZE,blob.size)));
      if (!offset) await Filesystem.writeFile({path,data,directory:Directory.Cache,recursive:true});
      else await Filesystem.appendFile({path,data,directory:Directory.Cache});
    }
    const {uri} = await Filesystem.getUri({path,directory:Directory.Cache});
    return {path,folder,name,uri};
  } catch(err) {
    await Filesystem.rmdir({path:folder,directory:Directory.Cache,recursive:true}).catch(()=>undefined);
    throw err;
  }
}
export async function nativeSave(blob: Blob, filename: string): Promise<boolean> {
  const staged = await stage(blob,filename);
  try {
    return (await bridge.saveAs({path:staged.path,filename:staged.name,mime:blob.type.split(';')[0] || 'application/octet-stream'})).saved;
  } finally {
    await Filesystem.rmdir({path:staged.folder,directory:Directory.Cache,recursive:true}).catch(()=>undefined);
  }
}
export async function nativeShare(blob: Blob, filename: string): Promise<boolean> {
  const staged = await stage(blob,filename);
  // The receiving app can open the content URI asynchronously. Cleanup old cached exports next launch.
  await Share.share({files:[staged.uri], title:staged.name, dialogTitle:'Compartir archivo'});
  return true;
}
