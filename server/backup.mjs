import { library } from './library.mjs';
import { storage } from './runtime.mjs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

// A backup does not need to know the sync code.
const {database,directory}=storage();
if(!existsSync(database)&&!existsSync(join(directory,'library.json'))&&!existsSync(join(directory,'management.sqlite3'))){
  throw Error('No books found. For Docker use docker compose exec -T sync node backup.mjs');
}
const books=library(null);
try {
  await books.backupAll();
  console.log('Snapshots saved under',storage().directory);
} finally { books.close(); }
