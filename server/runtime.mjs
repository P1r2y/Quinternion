import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const setting = name => process.env['QUINTERNION_' + name];
export const capacity = Number(setting('MAX_MEMBERS') || 64);
if (!Number.isInteger(capacity) || capacity < 4 || capacity > 128)
  throw Error('QUINTERNION_MAX_MEMBERS must be between 4 and 128');
export const container = setting('CONTAINER') === '1';

// Code updates run in a versioned folder. Site preferences stay with the launcher.
export function language() {
  const path=resolve('language.txt');
  const choice=setting('LANGUAGE') || (existsSync(path)?readFileSync(path,'utf8').trim():'en');
  return choice==='zh-CN'?'zh-CN':'en';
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
