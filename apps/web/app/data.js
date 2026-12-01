const moneyFormat = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const numberFormat = new Intl.NumberFormat('pt-BR');
const dateFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC' });
const monthFormat = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortMonthFormat = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' });
const localDateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });

export function decimalAmount(cents, separator = ',') {
  const digits = String(Math.abs(cents)).padStart(3, '0');
  return (cents < 0 ? '-' : '') + digits.slice(0, -2) + separator + digits.slice(-2);
}

export const money = (cents) => moneyFormat.format(decimalAmount(cents || 0, '.'));
export const number = (value) => numberFormat.format(value);
export const dateLabel = (value) => dateFormat.format(new Date(value.slice(0, 10) + 'T12:00:00Z'));
export const monthLabel = (value) => monthFormat.format(new Date(value + '-01T12:00:00Z'));
export const shortMonth = (value) => shortMonthFormat.format(new Date(value + '-01T12:00:00Z')).replace('.', '');
export const today = (date = new Date()) => localDateFormat.format(date);
export const byDate = (left, right) => right.date.localeCompare(left.date);

export function lastMonths(anchor, count) {
  const [year, month] = anchor.split('-').map(Number);
  const last = year * 12 + month - 1;
  const first = Math.max(0, last - count + 1);
  return Array.from({ length: last - first + 1 }, (_, index) => {
    const offset = first + index;
    const yearPart = String(Math.floor(offset / 12)).padStart(4, '0');
    const monthPart = String(offset % 12 + 1).padStart(2, '0');
    return yearPart + '-' + monthPart;
  });
}

export function cents(value) {
  const input = value.trim();
  const ungrouped = /^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(input) ? input.replace(/\./g, '') : input;
  const normalized = ungrouped.replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) throw new Error('Informe um valor em reais com até duas casas decimais.');
  const [whole, decimal = ''] = normalized.split('.');
  const result = Number(whole) * 100 + Number(decimal.padEnd(2, '0'));
  if (!Number.isSafeInteger(result)) throw new Error('O valor informado é muito alto.');
  return result;
}

export function summarize(sales, expenses) {
  const completed = sales.filter((sale) => sale.status === 'completed');
  const revenue = completed.reduce((sum, sale) => sum + sale.totalCents, 0);
  const costs = completed.reduce((sum, sale) => sum + sale.costCents, 0);
  const spending = expenses.reduce((sum, expense) => sum + expense.amountCents, 0);
  return { revenue, costs, spending, profit: revenue - costs - spending, count: completed.length };
}

export function financialCsv(sales, expenses) {
  const csvCell = (value) => '"' + String(value).replace(/"/g, '""') + '"';
  const text = (value) => /^\s*[=+\-@\t\r\n]/.test(value) ? "'" + value : value;
  const rows = [
    ['Data', 'Tipo', 'Descrição', 'Receita (R$)', 'Custo dos produtos (R$)', 'Despesa (R$)', 'Resultado (R$)'],
    ...sales.filter((sale) => sale.status === 'completed').map((sale) => [
      sale.date, 'Venda', text(sale.items.map((item) => item.productName).join(', ')),
      decimalAmount(sale.totalCents), decimalAmount(sale.costCents), '', decimalAmount(sale.totalCents - sale.costCents),
    ]),
    ...expenses.map((expense) => [
      expense.date, 'Despesa', text(expense.description), '', '', decimalAmount(expense.amountCents), decimalAmount(-expense.amountCents),
    ]),
  ];
  return '\uFEFF' + rows.map((row) => row.map(csvCell).join(';')).join('\r\n');
}

function comparison(value) {
  return value.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{Diacritic}/gu, '');
}

function phoneMatches(value, query) {
  const digits = value?.replace(/\D/g, '') ?? '';
  const requested = query.replace(/\D/g, '');
  const matches = query.startsWith('+') ? digits.startsWith(requested) : digits.includes(requested);
  return matches || (/^55\d{10,11}$/.test(requested) && digits === requested.slice(2));
}

export function directoryRows(section, data, { query = '', month = '', lowOnly = false } = {}) {
  const needle = comparison(query.trim());
  const phoneQuery = section === 'clients' && /\d/.test(needle) && /^[\d\s()+.-]+$/.test(needle);
  const clientsById = section === 'sales' && needle
    ? new Map(data.clients.map(({ id, name }) => [id, name]))
    : null;

  const movements = section === 'movements';
  const variantsById = movements
    ? new Map([...data.products.map(({ id, sku }) => [id, sku]), ...data.materials.map(({ id, color }) => [id, color])])
    : null;
  const entries = movements ? data.movements.map((item) => ({
    ...item,
    displayVariant: item.targetVariant ?? variantsById.get(item.targetId),
    usesCurrentVariant: item.targetVariant == null,
  })) : data[section];

  return entries.filter((item) => {
    if (month && !item.date?.startsWith(month)) return false;
    if (lowOnly && (item.stock ?? item.stockGrams) > (item.minStock ?? item.minStockGrams)) return false;
    if (!needle || (phoneQuery && phoneMatches(item.phone, needle))) return true;

    const currentClient = clientsById?.get(item.clientId);
    const values = section === 'sales'
      ? [item.clientName || currentClient || 'Venda avulsa', currentClient, ...item.items.map((line) => line.productName)]
      : [item.name, item.email, item.phone, item.sku, item.color, item.description, item.category, item.targetName, item.displayVariant, item.reason];
    return values.some((value) => value && comparison(value).includes(needle));
  }).sort((left, right) => left.date ? byDate(left, right) : left.name.localeCompare(right.name, 'pt-BR'));
}

export async function api(path, options = {}) {
  const { method, payload } = options;
  const response = await fetch('/api' + path, {
    method,
    headers: payload ? { 'content-type': 'application/json' } : undefined,
    body: payload ? JSON.stringify(payload) : undefined,
    cache: 'no-store',
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const message = Array.isArray(result?.message) ? result.message.join(' ') : result?.message;
    const error = new Error(message || 'Não foi possível concluir a operação.');
    error.status = response.status;
    throw error;
  }
  return result;
}
