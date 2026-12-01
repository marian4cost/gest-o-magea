import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cents, directoryRows } from '../app/data.js';

const clients = [
  { id: 'local', name: 'João França', email: 'joao@example.com', phone: '(79) 99999-1234' },
  { id: 'international', name: 'Maria', email: '', phone: '+1 415 555 0100' },
];
const sales = [
  { id: 'historical', clientId: 'local', clientName: 'João Silva', date: '2026-12-01', items: [{ productName: 'Vaso Açucena' }] },
  { id: 'walk-in', clientId: null, clientName: null, date: '2026-11-30', items: [{ productName: 'Vaso Açucena' }] },
];
const products = [
  { id: 'min', name: 'Árvore', sku: 'NATAL-1', stock: 2, minStock: 2 },
  { id: 'over', name: 'Estrela', sku: 'NATAL-2', stock: 3, minStock: 2 },
];
const materials = [
  { id: 'low', name: 'PLA azul', color: 'Azul', stockGrams: 0, minStockGrams: 100 },
  { id: 'healthy', name: 'PLA rosa', color: 'Rosa', stockGrams: 150, minStockGrams: 100 },
];
const data = { clients, sales, products, materials };
const find = (section, filters) => directoryRows(section, data, filters).map(({ id }) => id);

test('busca clientes com ou sem acentos, caixa e espaços extras', () => {
  assert.deepEqual(find('clients', { query: ' JOAO FRANCA ' }), ['local']);
  assert.deepEqual(find('clients', { query: 'João França' }), ['local']);
  assert.deepEqual(find('clients', { query: 'JOAO@EXAMPLE.COM' }), ['local']);
});

test('encontra telefone brasileiro com DDI e conserva a busca por números estrangeiros', () => {
  assert.deepEqual(find('clients', { query: '+55 (79) 99999-1234' }), ['local']);
  assert.deepEqual(find('clients', { query: '99999-1234' }), ['local']);
  assert.deepEqual(find('clients', { query: '+1 (415) 555-0100' }), ['international']);
  assert.deepEqual(find('clients', { query: '+55' }), []);
});

test('busca venda tanto pelo nome histórico como pelo cadastro renomeado', () => {
  assert.deepEqual(find('sales', { query: 'joao silva' }), ['historical']);
  assert.deepEqual(find('sales', { query: 'joao franca' }), ['historical']);
  assert.deepEqual(find('sales', { query: 'venda avulsa' }), ['walk-in']);
});

test('combina o mês com busca de vendas e o limite de reposição com SKU e cor', () => {
  assert.deepEqual(find('sales', { query: 'acucena', month: '2026-12' }), ['historical']);
  assert.deepEqual(find('sales', { query: 'acucena', month: '2026-11' }), ['walk-in']);
  assert.deepEqual(find('products', { query: 'natal', lowOnly: true }), ['min']);
  assert.deepEqual(find('materials', { query: 'azul', lowOnly: true }), ['low']);
  assert.deepEqual(find('materials', { query: 'rosa', lowOnly: true }), []);
});

test('aceita valor com separadores de milhar e decimal ao colar no formulário', () => {
  assert.equal(cents('1.234,56'), 123456);
  assert.equal(cents(' 1.234.567,8 '), 123456780);
  assert.throws(() => cents('12.34,56'), /valor/i);
  assert.throws(() => cents('1.234'), /valor/i);
});

test('busca estoque pela cor ou SKU da movimentação e identifica dados antigos do catálogo', () => {
  const movements = [
    { id: 'preto', targetId: 'some-pla', targetName: 'PLA Fosco', targetVariant: 'Preto', date: '2026-12-01' },
    { id: 'branco', targetId: 'other-pla', targetName: 'PLA Fosco', targetVariant: 'Branco', date: '2026-12-01' },
    { id: 'legacy', targetId: 'min', targetName: 'Árvore', targetVariant: null, date: '2026-12-01' },
    { id: 'no-color', targetId: 'some-pla', targetName: 'PLA Fosco', targetVariant: '', date: '2026-12-01' },
    { id: 'sku', targetId: 'min', targetName: 'Árvore', targetVariant: 'NATAL-ORIGINAL', date: '2026-12-01' },
  ];
  const catalog = { ...data, movements, materials: [...materials, { id: 'some-pla', color: 'Azul' }] };
  const search = (query) => directoryRows('movements', catalog, { query });
  assert.deepEqual(search('preto').map(({ id }) => id), ['preto']);
  assert.deepEqual(search('branco').map(({ id }) => id), ['branco']);
  assert.deepEqual(search('azul'), []);
  assert.equal(search('natal-original')[0].usesCurrentVariant, false);
  assert.equal(search('natal-1')[0].usesCurrentVariant, true);
});
