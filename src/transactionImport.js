function normalizeImportHeader(value) {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function normalizeImportDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  const text = String(value || '').trim();
  if (!text) throw new Error('Date is required.');
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const slashMatch = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (slashMatch) {
    const [, monthText, dayText, yearText] = slashMatch;
    const year = yearText.length === 2 ? `20${yearText}` : yearText;
    return `${year}-${monthText.padStart(2, '0')}-${dayText.padStart(2, '0')}`;
  }
  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  throw new Error(`Could not read date "${text}". Use YYYY-MM-DD.`);
}

function normalizeImportDirection(value) {
  const direction = String(value || '').trim().toLowerCase();
  if (['income', 'expense', 'transfer'].includes(direction)) return direction;
  throw new Error(`Direction must be income, expense, or transfer. Received "${value}".`);
}

function normalizeImportStatus(value) {
  const status = String(value || '').trim().toLowerCase();
  if (!status) return 'actual';
  if (['projected', 'actual', 'cleared'].includes(status)) return status;
  throw new Error(`Status must be projected, actual, or cleared. Received "${value}".`);
}

function normalizeImportAmount(value) {
  if (value === '' || value === null || value === undefined) throw new Error('Amount is required.');
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) throw new Error(`Amount must be a positive number. Received "${value}".`);
  return amount;
}

export async function buildImportedTransactionsFromWorkbook(file, accounts) {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(await file.arrayBuffer(), { type:'array', cellDates:true });
  const sheetName = workbook.SheetNames.find((name) => normalizeImportHeader(name) === 'transactions') || workbook.SheetNames[0];
  if (!sheetName) throw new Error('No worksheet found in the uploaded workbook.');
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval:'', raw:false });
  if (!rows.length) throw new Error('The workbook does not contain any transaction rows to import.');
  const accountLookup = new Map(accounts.map((account) => [account.name.trim().toLowerCase(), account]));
  const imported = [];

  rows.forEach((rawRow, index) => {
    const rowNumber = index + 2;
    const row = Object.fromEntries(Object.entries(rawRow).map(([key, value]) => [normalizeImportHeader(key), value]));
    const title = String(row.title || '').trim();
    const category = String(row.category || '').trim();
    const notes = String(row.notes || '').trim();
    if (!title && !row.amount && !category && !notes) return;
    if (!title) throw new Error(`Import row ${rowNumber}: title is required.`);
    const direction = normalizeImportDirection(row.direction);
    const status = normalizeImportStatus(row.status);
    const sourceAccountName = String(row.account || row.source_account || '').trim().toLowerCase();
    if (!sourceAccountName) throw new Error(`Import row ${rowNumber}: account is required.`);
    const sourceAccount = accountLookup.get(sourceAccountName);
    if (!sourceAccount) throw new Error(`Import row ${rowNumber}: account "${row.account}" does not match an existing account name in the app.`);
    let destinationAccount = null;
    const destinationName = String(row.to_account || row.destination_account || '').trim().toLowerCase();
    if (direction === 'transfer') {
      if (!destinationName) throw new Error(`Import row ${rowNumber}: to_account is required for transfer rows.`);
      destinationAccount = accountLookup.get(destinationName);
      if (!destinationAccount) throw new Error(`Import row ${rowNumber}: to_account "${row.to_account}" does not match an existing account name in the app.`);
      if (destinationAccount.id === sourceAccount.id) throw new Error(`Import row ${rowNumber}: transfer source and destination must be different.`);
    }
    imported.push({ date:normalizeImportDate(row.date), title, direction, status, amount:normalizeImportAmount(row.amount), accountId:sourceAccount.id, toAccountId:destinationAccount?.id ?? null, category, notes });
  });

  if (!imported.length) throw new Error('The workbook only contained blank rows. Add rows below the header row and try again.');
  return imported;
}
