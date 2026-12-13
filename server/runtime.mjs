import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const setting = name => process.env['QUINTERNION_' + name];
export const container = setting('CONTAINER') === '1';

export function connectionCode() {
  const code = setting('TOKEN');
  if (code) return code.trim();
  return readFileSync(setting('TOKEN_FILE') || './access.key', 'utf8').trim();
}

export function storage() {
  const directory = resolve(setting('DATA') || (container ? '/var/lib/quinternion' : './data'));
  return { directory, database: join(directory, 'quinternion.sqlite3') };
}
