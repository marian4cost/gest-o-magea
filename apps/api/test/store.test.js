const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Store } = require('../src/store');

function sampleProduct(store, overrides = {}) {
  return store.saveProduct({
    name: 'Suporte de plantas',
    sku: 'SP-001',
    stock: 4,
    minStock: 2,
    costCents: 725,
    priceCents: 1290,
    ...overrides,
  });
}

test('registra a venda, preserva custos e preços e só devolve o estoque uma vez', (t) => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const product = sampleProduct(store);
  const client = store.saveClient({ name: 'Maria Lima', email: 'MARIA@example.com' });
  const sale = store.createSale({
    clientId: client.id,
    date: '2026-12-01',
    items: [{ productId: product.id, quantity: 2, unitPriceCents: 1100 }],
  });
  assert.equal(sale.clientName, 'Maria Lima');
  assert.equal(sale.totalCents, 2200);
  assert.equal(sale.costCents, 1450);
  assert.equal(store.workspace().products[0].stock, 2);

  store.saveProduct({ name: 'Suporte ampliado', priceCents: 1650, costCents: 900 }, product.id);
  store.saveClient({ name: 'Maria Souza' }, client.id);
  const savedSale = store.workspace().sales[0];
  assert.deepEqual(savedSale, sale);

  assert.equal(store.cancelSale(sale.id).status, 'cancelled');
  assert.equal(store.cancelSale(sale.id).status, 'cancelled');
  const { movements, products } = store.workspace();
  assert.equal(products[0].stock, 4);
  assert.equal(movements.filter(({ source }) => source === 'cancellation').length, 1);
  assert.equal(movements.reduce((total, { quantity }) => total + quantity, 0), 4);
});

test('uma venda com item indisponível preserva os saldos e o histórico', (t) => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const first = sampleProduct(store);
  const second = sampleProduct(store, { sku: 'SP-002', stock: 1 });
  assert.throws(() => store.createSale({
    date: '2026-12-01',
    items: [
      { productId: first.id, quantity: 1 },
      { productId: second.id, quantity: 2 },
    ],
  }), { status: 409 });
  const { products, sales, movements } = store.workspace();
  assert.deepEqual(products.map(({ stock }) => stock), [4, 1]);
  assert.equal(sales.length, 0);
  assert.equal(movements.length, 2);
});

test('reverte a venda inteira se o banco recusar a segunda movimentação', (t) => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const first = sampleProduct(store);
  const second = sampleProduct(store, { sku: 'SP-002' });
  store.db.exec(`
    CREATE TRIGGER reject_second_sale_movement
    BEFORE INSERT ON movements WHEN NEW.source = 'sale' AND NEW.targetId = '${second.id}'
    BEGIN
      SELECT RAISE(ABORT, 'Falha simulada na segunda movimentação');
    END;
  `);
  const before = store.workspace();

  assert.throws(() => store.createSale({
    date: '2026-12-01',
    items: [
      { productId: first.id, quantity: 1 },
      { productId: second.id, quantity: 1 },
    ],
  }), /Falha simulada na segunda movimentação/u);
  assert.deepEqual(store.workspace(), before);
  assert.equal(store.db.prepare('SELECT COUNT(*) AS count FROM saleItems').get().count, 0);
});

test('persiste materiais, despesas e sessões e rejeita saída excessiva', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'magea-store-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'database.sqlite');
  const store = new Store(path);
  const material = store.saveMaterial({ name: 'PLA', color: 'Terracota', stockGrams: 1000, minStockGrams: 250 });
  store.createMovement({ target: 'material', targetId: material.id, reason: 'Produção', quantity: -250 });
  assert.throws(() => store.createMovement({
    target: 'material', targetId: material.id, reason: 'Produção', quantity: -751,
  }), { status: 409 });
  assert.throws(() => store.createExpense({
    date: '2026-02-31', description: 'Energia', category: 'Produção', amountCents: 15000,
  }), { status: 400 });
  store.createExpense({
    date: '2026-12-01', description: 'Energia', category: 'Produção', amountCents: 15000,
  });
  const expiredToken = store.issueSession(0);
  const token = store.issueSession(60_000);
  store.close();

  const reopened = new Store(path);
  t.after(() => reopened.close());
  assert.equal(reopened.workspace().materials[0].stockGrams, 750);
  assert.equal(reopened.workspace().expenses[0].amountCents, 15000);
  assert.equal(reopened.sessionIsActive(expiredToken), false);
  assert.equal(reopened.sessionIsActive(token), true);
  reopened.revokeSession(token);
  assert.equal(reopened.sessionIsActive(token), false);
});
