import { spawn } from 'node:child_process';
import path from 'node:path';

const database = path.resolve('tmp/plaid-sandbox/budget-app.json');
const server = spawn(process.execPath, ['server/index.js'], {
  env: { ...process.env, PORT: '4100', DB_PATH: database, PLAID_ENV: 'sandbox', PLAID_SANDBOX_ISOLATED: 'true', COOKIE_SECURE: 'false' },
  stdio: 'inherit',
});
console.log('Sandbox CashMap: http://localhost:4100 (separate test data)');
server.on('exit', (code) => { process.exitCode = code || 0; });
