import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const setting = name => process.env['QUINTERNION_' + name];
export const container = setting('CONTAINER') === '1';

// The installer owns this preference. Code updates run in a versioned folder,
// while language.txt stays beside the original launcher.
export function language() {
  const path=resolve('language.txt');
  const choice=setting('LANGUAGE') || (existsSync(path)?readFileSync(path,'utf8').trim():'auto');
  return choice==='en'||choice==='zh-CN'?choice:'auto';
}

export function connectionCode() {
  const code = setting('TOKEN');
  if (code) return code.trim();
  return readFileSync(setting('TOKEN_FILE') || './access.key', 'utf8').trim();
}

export function storage() {
  const directory = resolve(setting('DATA') || (container ? '/var/lib/quinternion' : './data'));
  return { directory, database: join(directory, 'quinternion.sqlite3') };
}
