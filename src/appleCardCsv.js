function normalizeHeader(value) {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function normalizeDate(value) {
  const text = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const match = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (match) {
    const [, month, day, sourceYear] = match;
    const year = sourceYear.length === 2 ? `20${sourceYear}` : sourceYear;
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }
  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  throw new Error(`Could not read Apple Card date "${value}".`);
}

async function readWorkbook(file) {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  return { XLSX, workbook };
}

export async function isAppleCardCsv(file) {
  if (!file || !/\.csv$/i.test(file.name)) return false;
  const { XLSX, workbook } = await readWorkbook(file);
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) return false;
  const [headerRow] = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: '', raw: false });
  const headers = new Set((headerRow || []).map(normalizeHeader));
  return ['transaction_date', 'description', 'merchant', 'category', 'type', 'amount_usd'].every((header) => headers.has(header));
}

export async function parseAppleCardCsv(file, accounts, cardAccountId) {
  const { XLSX, workbook } = await readWorkbook(file);
  const sheetName = workbook.SheetNames[0];
  const rows = sheetName ? XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: '', raw: false }) : [];
  const cardAccount = accounts.find((account) => account.id === Number(cardAccountId));
  if (!cardAccount || cardAccount.trackingType !== 'credit') throw new Error('Choose the Apple Card credit account to import these transactions into.');
  if (!rows.length) throw new Error('The Apple Card export does not contain any transaction rows.');
  const paymentAccount = accounts.find((account) => account.id === Number(cardAccount.creditDetails?.paymentAccountId));

  return rows.map((source, index) => {
    const row = Object.fromEntries(Object.entries(source).map(([key, value]) => [normalizeHeader(key), value]));
    const type = String(row.type || '').trim().toLowerCase();
    const title = String(row.merchant || row.description || '').trim();
    if (!title) throw new Error(`Apple Card row ${index + 2}: merchant or description is required.`);
    const signedAmount = Number(String(row.amount_usd ?? '').replace(/[$,]/g, '').trim());
    if (!Number.isFinite(signedAmount)) throw new Error(`Apple Card row ${index + 2}: amount is missing or invalid.`);
    const isPayment = type === 'payment';
    if (isPayment && !paymentAccount) throw new Error(`Apple Card row ${index + 2} is a payment, but the Apple Card account has no valid payment account configured.`);
    const isCredit = /^(credit|refund|cashback|cash back|daily cash)$/.test(type);
    const clearingDate = String(row.clearing_date || '').trim();
    return {
      date: normalizeDate(row.transaction_date),
      title,
      direction: isPayment ? 'transfer' : isCredit ? 'income' : 'expense',
      status: clearingDate ? 'cleared' : 'actual',
      amount: Math.abs(signedAmount),
      accountId: isPayment ? paymentAccount.id : cardAccount.id,
      toAccountId: isPayment ? cardAccount.id : null,
      category: String(row.category || '').trim() || (isPayment ? 'Transfer' : 'Uncategorized'),
      notes: [row.purchased_by ? `Purchased by: ${String(row.purchased_by).trim()}` : '', clearingDate ? `Clearing date: ${normalizeDate(clearingDate)}` : ''].filter(Boolean).join(' · '),
    };
  });
}
