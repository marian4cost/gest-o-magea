const moneyFormat = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const numberFormat = new Intl.NumberFormat('pt-BR');
const dateFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC' });
const monthFormat = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortMonthFormat = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' });

export const money = (cents) => moneyFormat.format((cents || 0) / 100);
export const number = (value) => numberFormat.format(value);
export const dateLabel = (value) => dateFormat.format(new Date(value.slice(0, 10) + 'T12:00:00Z'));
export const monthLabel = (value) => monthFormat.format(new Date(value + '-01T12:00:00Z'));
export const shortMonth = (value) => shortMonthFormat.format(new Date(value + '-01T12:00:00Z')).replace('.', '');
export const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
export const byDate = (left, right) => right.date.localeCompare(left.date);

export function lastMonths(anchor, count) {
  const [year, month] = anchor.split('-').map(Number);
  return Array.from({ length: count }, (_, index) => {
    return new Date(Date.UTC(year, month - count + index, 1)).toISOString().slice(0, 7);
  });
}

export function cents(value) {
  const normalized = value.trim().replace(',', '.');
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
