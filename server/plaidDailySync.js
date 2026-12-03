export function easternDateKey(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone:'America/New_York', year:'numeric', month:'2-digit', day:'2-digit' }).formatToParts(now);
  const value = (type) => parts.find((part) => part.type === type).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}

// Persist the attempt before starting network work, so simultaneous workspace
// visits and server restarts cannot repeatedly trigger the same daily import.
export async function syncDailyConnections({ connections, today = easternDateKey(), getCurrent = (connection) => connection, isRunning, markAttempt, sync, markSuccess, markFailure }) {
  const result = { attempted:0, succeeded:0, failed:0, skipped:0 };
  for (const candidate of connections) {
    const connection = getCurrent(candidate);
    if (!connection || connection.disconnected || connection.lastAutoSyncDay === today || !Object.values(connection.mappings || {}).some(Boolean) || isRunning(connection)) { result.skipped += 1; continue; }
    markAttempt(connection, today);
    result.attempted += 1;
    try { await sync(connection); markSuccess(connection); result.succeeded += 1; }
    catch { markFailure(connection); result.failed += 1; }
  }
  return result;
}
