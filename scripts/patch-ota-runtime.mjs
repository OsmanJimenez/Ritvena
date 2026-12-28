import {spawnSync} from 'node:child_process';
if(process.env.PHOTOLAYRA_OTA_ENABLED==='true') {
 const r=spawnSync(process.execPath,['.ota-runtime/generated/scripts/patch-capgo-local.mjs'],{stdio:'inherit',env:process.env});
 if(r.status!==0)throw Error('Pinned Capgo local policy patch failed');
}
