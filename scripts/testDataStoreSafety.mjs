import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { initDb } from '../server/db.js';

const directory = mkdtempSync(path.join(tmpdir(), 'cashmap-store-test-'));
try {
  const file = path.join(directory, 'data.json');
  for (const invalid of ['', '{"accounts":']) {
    writeFileSync(file, invalid);
    assert.throws(() => initDb(file), /left unchanged/);
    assert.equal(readFileSync(file, 'utf8'), invalid);
  }
  console.log('Data-store safety checks passed.');
} finally {
  rmSync(directory, { recursive: true, force: true });
}
