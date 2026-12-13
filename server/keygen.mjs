import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
for (const name of ['access.key','admin.key']){
  try {
    writeFileSync(name, randomBytes(32).toString('hex') + '\n', {flag:'wx',mode:0o600});
    console.log('Created '+name);
  }catch(error){if(error.code!=='EEXIST')throw error;}
}
