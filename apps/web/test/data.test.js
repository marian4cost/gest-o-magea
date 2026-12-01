import assert from 'node:assert/strict';
import { test } from 'node:test';
import { api, cents, dateLabel, decimalAmount, financialCsv, lastMonths, money, summarize, today } from '../app/data.js';

test('converte valores brasileiros em centavos sem arredondamento', () => {
  assert.equal(cents(' 18,07 '), 1807);
  assert.equal(cents('0.01'), 1);
  assert.equal(cents('52,1'), 5210);
  for (const invalid of ['', '-1', '1,234', '1e2', 'R$ 12', '90071992547409,92']) {
    assert.throws(() => cents(invalid), /valor/i);
  }
});

test('exibe os centavos exatos até o limite seguro e preserva valores negativos', () => {
  assert.equal(decimalAmount(Number.MAX_SAFE_INTEGER), '90071992547409,91');
  assert.equal(decimalAmount(-1), '-0,01');
  assert.equal(decimalAmount(0), '0,00');
  assert.match(money(Number.MAX_SAFE_INTEGER), /90\.071\.992\.547\.409,91$/);
});

test('calcula o resultado usando apenas vendas concluídas e valores históricos', () => {
  const sales = [
    { status: 'completed', totalCents: 4917, costCents: 1713 },
    { status: 'cancelled', totalCents: 10000, costCents: 200 },
  ];
  assert.deepEqual(summarize(sales, [{ amountCents: 836 }]), {
    revenue: 4917, costs: 1713, spending: 836, profit: 2368, count: 1,
  });
  assert.deepEqual(summarize([], [{ amountCents: 836 }]), {
    revenue: 0, costs: 0, spending: 836, profit: -836, count: 0,
  });
  assert.deepEqual(summarize([], []), { revenue: 0, costs: 0, spending: 0, profit: 0, count: 0 });
});

test('avança a data na meia-noite de São Paulo e preserva a data exibida', () => {
  assert.equal(today(new Date('2026-12-01T02:59:59Z')), '2026-11-30');
  assert.equal(today(new Date('2026-12-01T03:00:00Z')), '2026-12-01');
  assert.equal(dateLabel('2024-02-29'), '29/02/2024');
});

test('atravessa a virada do ano e mantém anos inferiores a 100', () => {
  assert.deepEqual(lastMonths('2026-02', 4), ['2025-11', '2025-12', '2026-01', '2026-02']);
  assert.deepEqual(lastMonths('0010-02', 3), ['0009-12', '0010-01', '0010-02']);
  assert.deepEqual(lastMonths('0000-02', 4), ['0000-01', '0000-02']);
});

test('gera CSV com valores exatos, campos escapados e sem vendas canceladas', () => {
  const sales = [
    { date: '2026-12-01', status: 'completed', totalCents: Number.MAX_SAFE_INTEGER, costCents: 1, items: [{ productName: '  =Produto; "Kit"' }] },
    { date: '2026-12-02', status: 'cancelled', items: [{ productName: 'Item cancelado' }] },
  ];
  const expenses = [{ date: '2026-12-03', description: 'Embalagem; tamanho "M"', amountCents: 19 }];
  const [header, sale, expense] = financialCsv(sales, expenses).split('\r\n');
  assert.ok(header.startsWith('\uFEFF"Data";"Tipo";"Descrição"'));
  assert.equal(sale, `"2026-12-01";"Venda";"'  =Produto; ""Kit""";"90071992547409,91";"0,01";"";"90071992547409,90"`);
  assert.equal(expense, '"2026-12-03";"Despesa";"Embalagem; tamanho ""M""";"";"";"0,19";"-0,19"');
  assert.doesNotMatch(financialCsv(sales, expenses), /Item cancelado/);
});

test('mantém o código HTTP e transforma a resposta de erro da API em mensagem', async (t) => {
  const requests = t.mock.method(globalThis, 'fetch', async () => Response.json(
    { message: ['Informe o nome.', 'Informe o SKU.'] },
    { status: 400 },
  ));
  const payload = { name: '' };
  await assert.rejects(api('/products', { method: 'POST', payload }), {
    status: 400,
    message: 'Informe o nome. Informe o SKU.',
  });
  assert.deepEqual(requests.mock.calls[0].arguments, [
    '/api/products',
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), cache: 'no-store' },
  ]);
});
