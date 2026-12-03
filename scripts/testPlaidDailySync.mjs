import test from 'node:test';
import assert from 'node:assert/strict';
import { easternDateKey, syncDailyConnections } from '../server/plaidDailySync.js';

test('daily sync uses the Eastern calendar date, including daylight saving time', () => {
  assert.equal(easternDateKey(new Date('2026-12-03T04:59:00Z')), '2026-12-02');
  assert.equal(easternDateKey(new Date('2026-12-03T05:00:00Z')), '2026-12-03');
  assert.equal(easternDateKey(new Date('2026-07-03T04:00:00Z')), '2026-07-03');
});

test('daily sync runs once per eligible connection, records failures and allows the next day', async () => {
  const records = [{id:1,mappings:{a:1}}, {id:2,mappings:{b:2}}, {id:3,mappings:{}}, {id:4,mappings:{c:3},disconnected:true}];
  const calls = [];
  const options = { connections:records, today:'2026-12-03', getCurrent:(item)=>records.find((record)=>record.id===item.id), isRunning:()=>false,
    markAttempt:(item,day)=>{item.lastAutoSyncDay=day;}, sync:async(item)=>{calls.push(item.id); if(item.id===2) throw new Error('private error');},
    markSuccess:(item)=>{item.error=null;}, markFailure:(item)=>{item.error='failed';} };
  assert.deepEqual(await syncDailyConnections(options), { attempted:2, succeeded:1, failed:1, skipped:2 });
  assert.deepEqual(calls, [1,2]);
  assert.equal(records[1].error, 'failed');
  assert.equal((await syncDailyConnections(options)).attempted, 0);
  assert.equal((await syncDailyConnections({ ...options, today:'2026-12-04' })).attempted, 2);
});

test('concurrent visits do not sync a connection twice after another visit claimed it', async () => {
  const records = [{id:1,mappings:{a:1}}, {id:2,mappings:{b:2}}];
  const calls = []; let release; const blocked = new Promise((resolve)=>{release=resolve;});
  const options = { connections:records.map((item)=>({...item})), today:'2026-12-03', getCurrent:(item)=>records.find((record)=>record.id===item.id), isRunning:()=>false,
    markAttempt:(item,day)=>{item.lastAutoSyncDay=day;}, sync:async(item)=>{calls.push(item.id); if(item.id===1) await blocked;}, markSuccess:()=>{}, markFailure:()=>{} };
  const first = syncDailyConnections(options);
  await syncDailyConnections(options);
  release(); await first;
  assert.deepEqual(calls.sort(), [1,2]);
});
