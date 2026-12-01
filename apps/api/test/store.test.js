const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { DatabaseSync } = require('node:sqlite');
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

  store.saveProduct({ name: 'Suporte ampliado', sku: 'SP-NOVO', priceCents: 1650, costCents: 900 }, product.id);
  store.saveClient({ name: 'Maria Souza' }, client.id);
  const savedSale = store.workspace().sales[0];
  assert.deepEqual(savedSale, sale);

  assert.equal(store.cancelSale(sale.id).status, 'cancelled');
  assert.equal(store.cancelSale(sale.id).status, 'cancelled');
  const { movements, products } = store.workspace();
  assert.equal(products[0].stock, 4);
  assert.equal(movements.filter(({ source }) => source === 'cancellation').length, 1);
  assert.equal(movements.reduce((total, { quantity }) => total + quantity, 0), 4);
  assert.ok(movements.every((movement) => movement.targetVariant === product.sku));
  const restock = store.createMovement({ target: 'product', targetId: product.id, quantity: 1, reason: 'Reposição' });
  assert.equal(restock.targetVariant, 'SP-NOVO');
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

test('migra as movimentações antigas e preserva a cor que existia no lançamento', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'magea-movements-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'database.sqlite');
  const legacy = new DatabaseSync(path);
  const schema = readFileSync(join(__dirname, '../src/schema.sql'), 'utf8');
  legacy.exec(schema.replace('  targetVariant TEXT,\n', ''));
  legacy.exec(`
    INSERT INTO movements VALUES ('legacy', 'material', 'legacy-material', 'PLA Fosco', 500,
      'Estoque inicial', '2026-10-01', 'initial', NULL);
  `);
  legacy.close();

  const store = new Store(path);
  t.after(() => store.close());
  const black = store.saveMaterial({ name: 'PLA Fosco', color: 'Preto', stockGrams: 300, minStockGrams: 100 });
  const white = store.saveMaterial({ name: 'PLA Fosco', color: 'Branco', stockGrams: 400, minStockGrams: 100 });
  const uncolored = store.saveMaterial({ name: 'PLA natural', stockGrams: 250, minStockGrams: 100 });
  const restock = store.createMovement({ target: 'material', targetId: white.id, quantity: 1000, reason: 'Reposição' });
  assert.equal(restock.targetVariant, 'Branco');
  store.saveMaterial({ color: 'Marfim' }, white.id);
  const consumption = store.createMovement({ target: 'material', targetId: white.id, quantity: -200, reason: 'Produção' });
  assert.equal(consumption.targetVariant, 'Marfim');

  const reopened = new Store(path);
  t.after(() => reopened.close());
  const movements = reopened.workspace().movements;
  assert.equal(movements.find((movement) => movement.id === 'legacy').targetVariant, null);
  assert.equal(movements.find((movement) => movement.targetId === black.id).targetVariant, 'Preto');
  assert.equal(movements.find((movement) => movement.targetId === uncolored.id).targetVariant, '');
  assert.equal(movements.find((movement) => movement.id === restock.id).targetVariant, 'Branco');
  assert.equal(movements.find((movement) => movement.id === consumption.id).targetVariant, 'Marfim');
});

test('rejeita texto que o SQLite não preserva antes de alterar o cadastro', (t) => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const product = sampleProduct(store, { sku: 'PLA-001' });
  const client = store.saveClient({ name: 'João', notes: 'Contato\npor WhatsApp 🔖' });
  const before = store.workspace();

  assert.throws(() => sampleProduct(store, { sku: 'PLA-001\0duplicado' }), { status: 400 });
  assert.throws(() => store.saveClient({ name: 'Nome\0oculto' }, client.id), { status: 400 });
  assert.throws(() => store.saveClient({ notes: 'Texto\uD800ilegível' }, client.id), { status: 400 });
  assert.throws(() => store.createMovement({
    target: 'product', targetId: product.id, reason: 'Reposição\0oculta', quantity: 1,
  }), { status: 400 });

  assert.deepEqual(store.workspace(), before);
  assert.equal(store.workspace().clients[0].notes, 'Contato\npor WhatsApp 🔖');
});

test('reverte um estorno interrompido e permite repetir a operação', (t) => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const first = sampleProduct(store);
  const second = sampleProduct(store, { sku: 'SP-002' });
  const sale = store.createSale({
    date: '2026-12-01',
    items: [
      { productId: first.id, quantity: 1 },
      { productId: second.id, quantity: 2 },
    ],
  });
  const before = store.workspace();
  store.db.exec(`
    CREATE TRIGGER reject_second_cancellation_movement
    BEFORE INSERT ON movements WHEN NEW.source = 'cancellation' AND NEW.targetId = '${second.id}'
    BEGIN
      SELECT RAISE(ABORT, 'Falha simulada no segundo estorno');
    END;
  `);

  assert.throws(() => store.cancelSale(sale.id), /Falha simulada no segundo estorno/u);
  assert.deepEqual(store.workspace(), before);

  store.db.exec('DROP TRIGGER reject_second_cancellation_movement');
  assert.equal(store.cancelSale(sale.id).status, 'cancelled');
  const after = store.workspace();
  assert.deepEqual(after.products.map(({ stock }) => stock), [4, 4]);
  assert.deepEqual(after.movements.filter((item) => item.source === 'cancellation')
    .map(({ targetId, quantity }) => ({ targetId, quantity })), [
    { targetId: second.id, quantity: 2 },
    { targetId: first.id, quantity: 1 },
  ]);
  assert.equal(store.cancelSale(sale.id).status, 'cancelled');
  assert.deepEqual(store.workspace(), after);
});

test('saldo no limite de precisão impede estorno até que haja espaço para devolver as unidades', (t) => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const product = sampleProduct(store, { stock: 1 });
  const sale = store.createSale({
    date: '2026-12-01',
    items: [{ productId: product.id, quantity: 1 }],
  });
  // Simula um estoque acumulado por movimentações até o limite de leitura do SQLite.
  store.db.prepare('UPDATE products SET stock = ? WHERE id = ?').run(Number.MAX_SAFE_INTEGER, product.id);
  const before = store.workspace();

  assert.throws(() => store.cancelSale(sale.id), { status: 400 });
  assert.throws(() => store.createMovement({
    target: 'product', targetId: product.id, reason: 'Reposição', quantity: 1,
  }), { status: 400 });
  assert.deepEqual(store.workspace(), before);

  store.createMovement({ target: 'product', targetId: product.id, reason: 'Ajuste', quantity: -1 });
  assert.equal(store.cancelSale(sale.id).status, 'cancelled');
  assert.equal(store.workspace().products[0].stock, Number.MAX_SAFE_INTEGER);
});

test('rejeita total financeiro impreciso sem baixar o estoque de nenhum item', (t) => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const items = Array.from({ length: 91 }, (_, index) => {
    const product = sampleProduct(store, {
      sku: 'LIMITE-' + index, stock: 100_000, costCents: 0, priceCents: 1_000_000_000,
    });
    return { productId: product.id, quantity: 100_000 };
  });
  const before = store.workspace();

  assert.throws(
    () => store.createSale({ date: '2026-12-01', items }),
    { status: 400, message: 'O valor total da venda excede o limite permitido.' },
  );
  assert.deepEqual(store.workspace(), before);

  const valid = store.createSale({ date: '2026-12-01', items: items.slice(0, -1) });
  assert.equal(valid.totalCents, 9_000_000_000_000_000);
  assert.equal(store.workspace().products.filter(({ stock }) => stock === 0).length, 90);
});
