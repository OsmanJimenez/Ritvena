/** Bootstrap shared OTA generator only when explicitly enabled (or cached unit tests). */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
const enabled=process.env.PHOTOLAYRA_OTA_ENABLED==='true'||process.env.PHOTOLAYRA_OTA_FIXTURE==='true';
const mode=process.argv[2]??'';
if(!['','--unit'].includes(mode)||process.argv.length>3)throw Error('invalid OTA materialization arguments');
if(!enabled&&mode!=='--unit'){console.log('OTA disabled; no network or source generation');process.exit(0);}
const root=process.cwd();
const pin=JSON.parse(fs.readFileSync(path.join(root,'ota-runtime-pin.json'),'utf8'));
if(Object.keys(pin).sort().join(',')!=='commit,sha256'||!/^[0-9a-f]{40}$/.test(pin.commit)||!/^[0-9a-f]{64}$/.test(pin.sha256))throw Error('OTA toolkit pin not configured');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const cache=path.join(root,'.ota-runtime','generator');
for(const d of [path.join(root,'.ota-runtime'),cache])if(fs.existsSync(d)&&fs.lstatSync(d).isSymbolicLink())throw Error('OTA cache symlink');
fs.mkdirSync(cache,{recursive:true,mode:0o700});
const file=path.join(cache,pin.sha256+'.mjs');
let b;
if(fs.existsSync(file)){
 if(!fs.lstatSync(file).isFile())throw Error('OTA generator cache not regular file');
 b=fs.readFileSync(file);
}else{
 if(!enabled)throw Error('offline OTA generator cache missing');
 const url='https://raw.githubusercontent.com/OsmanJimenez/PhotoLayra/'+pin.commit+'/scripts/materialize-ota-runtime.mjs';
 const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error('OTA generator unavailable');
 const chunks=[];let total=0;
 for await(const chunk of r.body){total+=chunk.length;if(total>256*1024)throw Error('OTA generator too large');chunks.push(chunk);}
 b=Buffer.concat(chunks);if(sha(b)!==pin.sha256)throw Error('OTA generator integrity mismatch');
 fs.writeFileSync(file,b,{mode:0o600,flag:'wx'});
}
if(sha(b)!==pin.sha256)throw Error('OTA generator cache integrity mismatch');
const result=spawnSync(process.execPath,[file,...(mode?[mode]:[])],{cwd:root,stdio:'inherit',env:process.env});
if(result.status!==0)throw Error('Pinned OTA generation failed');
