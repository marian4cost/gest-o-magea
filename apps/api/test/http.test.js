const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { createApp } = require('../src/main');
const { Store } = require('../src/store');

const credentials = { email: 'admin@example.com', password: 'uma-senha-do-teste' };
const sampleProduct = { name: 'Suporte', sku: 'SUP', priceCents: 1500, costCents: 500, stock: 2, minStock: 1 };
const sampleDate = '2026-12-01';

async function startApi(t, { production = false } = {}) {
  const settings = {
    MAGEA_DB_PATH: ':memory:',
    MAGEA_ADMIN_EMAIL: credentials.email,
    MAGEA_ADMIN_PASSWORD: credentials.password,
    MAGEA_SECURE_COOKIE: production ? 'true' : 'false',
  };
  const previous = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));
  Object.assign(process.env, settings);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const app = await createApp();
  t.after(async () => {
    await app.close();
    app.get(Store).close();
  });
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl();
  return (path, { method = 'GET', body, cookie, fetchSite } = {}) => fetch(base + '/api' + path, {
    method,
    headers: {
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(cookie && { Cookie: cookie }),
      ...(fetchSite && { 'Sec-Fetch-Site': fetchSite }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

async function signIn(request, cookie) {
  const response = await request('/auth/login', { method: 'POST', body: credentials, cookie });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { email: credentials.email });
  const setCookie = response.headers.get('set-cookie');
  assert.ok(setCookie);
  return { cookie: setCookie.split(';')[0], setCookie };
}

function authenticated(request, cookie) {
  return async (path, status, options) => {
    const response = await request(path, { ...options, cookie });
    const json = await response.json();
    assert.equal(response.status, status, JSON.stringify(json));
    return json;
  };
}

test('protege o workspace, troca a sessão no login e a revoga no logout', async (t) => {
  const request = await startApi(t, { production: true });
  const health = await request('/health');
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });
  const deniedWorkspace = await request('/workspace');
  assert.equal(deniedWorkspace.status, 401);
  assert.equal(deniedWorkspace.headers.get('cache-control'), 'no-store');
  assert.equal((await request('/products', { method: 'POST', body: sampleProduct })).status, 401);

  const wrongLogin = await request('/auth/login', {
    method: 'POST',
    body: { ...credentials, password: 'senha-incorreta' },
  });
  assert.equal(wrongLogin.status, 401);
  assert.equal(wrongLogin.headers.get('set-cookie'), null);
  const { cookie, setCookie } = await signIn(request);
  assert.match(setCookie, /HttpOnly/u);
  assert.match(setCookie, /SameSite=Strict/u);
  assert.match(setCookie, /; Secure(?:;|$)/u);
  assert.match(setCookie, /Path=\/api/u);
  assert.deepEqual(await (await request('/workspace', { cookie })).json(), {
    products: [], materials: [], clients: [], sales: [], expenses: [], movements: [],
  });

  const rotated = await signIn(request, cookie);
  assert.notEqual(rotated.cookie, cookie);
  assert.equal((await request('/workspace', { cookie })).status, 401);
  for (const fetchSite of ['cross-site', 'same-site']) {
    const blocked = await request('/auth/logout', { method: 'POST', cookie: rotated.cookie, fetchSite });
    assert.equal(blocked.status, 403);
  }
  assert.equal((await request('/workspace', { cookie: rotated.cookie })).status, 200);
  const logout = await request('/auth/logout', { method: 'POST', cookie: rotated.cookie, fetchSite: 'same-origin' });
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('set-cookie'), /^magea_session=;/u);
  assert.equal((await request('/workspace', { cookie: rotated.cookie })).status, 401);
});

test('limita tentativas consecutivas de login inválido', async (t) => {
  const request = await startApi(t);
  const invalidCredentials = { ...credentials, password: 'senha-incorreta' };
  for (let attempt = 0; attempt < 10; attempt += 1) {
    assert.equal((await request('/auth/login', { method: 'POST', body: invalidCredentials })).status, 401);
  }
  const throttled = await request('/auth/login', { method: 'POST', body: credentials });
  assert.equal(throttled.status, 429);
  assert.equal(throttled.headers.get('set-cookie'), null);
});

test('cadastra e edita registros, valida campos e preserva estoque fora das movimentações', async (t) => {
  const request = await startApi(t);
  const { cookie } = await signIn(request);
  const call = authenticated(request, cookie);

  const product = await call('/products', 201, { method: 'POST', body: sampleProduct });
  await call('/products', 409, { method: 'POST', body: { ...sampleProduct, sku: 'sup' } });
  await call('/products', 400, { method: 'POST', body: { ...sampleProduct, priceCents: 12.5 } });
  await call('/products', 400, { method: 'POST', body: { ...sampleProduct, stock: -1 } });
  const editedProduct = await call('/products/' + product.id, 200, {
    method: 'PATCH', body: { name: 'Suporte alterado', stock: 999 },
  });
  assert.equal(editedProduct.name, 'Suporte alterado');
  assert.equal(editedProduct.stock, 2);
  await call('/products/' + randomUUID(), 404, { method: 'PATCH', body: { name: 'Ausente' } });

  const material = await call('/materials', 201, {
    method: 'POST', body: { name: 'PLA', color: 'Rosa', stockGrams: 100, minStockGrams: 50 },
  });
  const editedMaterial = await call('/materials/' + material.id, 200, {
    method: 'PATCH', body: { color: '', stockGrams: 999, minStockGrams: 30 },
  });
  assert.equal(editedMaterial.color, '');
  assert.equal(editedMaterial.stockGrams, 100);
  assert.equal(editedMaterial.minStockGrams, 30);

  const client = await call('/clients', 201, {
    method: 'POST', body: { name: 'Cliente fictício', email: '  CLIENTE@EXAMPLE.COM  ' },
  });
  assert.equal(client.email, 'cliente@example.com');
  const editedClient = await call('/clients/' + client.id, 200, {
    method: 'PATCH', body: { email: '', phone: '79999990000', notes: 'Cliente de teste' },
  });
  assert.equal(editedClient.email, '');
  assert.equal(editedClient.phone, '79999990000');
  assert.equal(editedClient.notes, 'Cliente de teste');
  await call('/clients', 400, { method: 'POST', body: { name: 'Outro', email: 'sem-arroba' } });

  const movement = { target: 'material', targetId: material.id, reason: 'x'.repeat(250), quantity: -100 };
  await call('/movements', 201, { method: 'POST', body: movement });
  await call('/movements', 400, { method: 'POST', body: { ...movement, reason: 'x'.repeat(251) } });
  await call('/movements', 400, { method: 'POST', body: { ...movement, quantity: 0 } });
  await call('/movements', 409, { method: 'POST', body: { ...movement, quantity: -1 } });
  await call('/movements', 201, { method: 'POST', body: { ...movement, quantity: 30 } });

  const expense = { date: '2028-02-29', description: 'x'.repeat(200), category: 'Energia', amountCents: 840 };
  await call('/expenses', 201, { method: 'POST', body: expense });
  await call('/expenses', 400, { method: 'POST', body: { ...expense, description: 'x'.repeat(201) } });
  await call('/expenses', 400, { method: 'POST', body: { ...expense, date: '2026-02-29' } });
  await call('/expenses', 400, { method: 'POST', body: { ...expense, amountCents: 0 } });
  const workspace = await call('/workspace', 200);
  assert.equal(workspace.products.length, 1);
  assert.equal(workspace.clients.length, 1);
  assert.equal(workspace.materials[0].stockGrams, 30);
  assert.equal(workspace.expenses[0].amountCents, 840);
  assert.equal(workspace.movements.length, 4);
});

test('valida itens da venda, impede saídas concorrentes e estorna uma única vez', async (t) => {
  const request = await startApi(t);
  const { cookie } = await signIn(request);
  const call = authenticated(request, cookie);
  const product = await call('/products', 201, { method: 'POST', body: { ...sampleProduct, stock: 1 } });
  const item = { productId: product.id, quantity: 1 };
  const sale = { date: sampleDate, items: [item] };

  await call('/sales', 400, { method: 'POST', body: { ...sale, items: [] } });
  await call('/sales', 400, { method: 'POST', body: { ...sale, items: [item, item] } });
  await call('/sales', 400, { method: 'POST', body: { ...sale, clientId: false } });
  await call('/sales', 404, { method: 'POST', body: { ...sale, clientId: randomUUID() } });
  await call('/sales', 404, { method: 'POST', body: { ...sale, items: [{ ...item, productId: randomUUID() }] } });
  await call('/sales', 409, { method: 'POST', body: { ...sale, items: [{ ...item, quantity: 2 }] } });

  const responses = await Promise.all([1, 2].map(() => request('/sales', { method: 'POST', body: sale, cookie })));
  assert.deepEqual(responses.map(({ status }) => status).sort(), [201, 409]);
  const completed = await responses.find(({ status }) => status === 201).json();
  assert.equal(completed.clientId, null);
  assert.equal(completed.totalCents, 1500);
  assert.equal(completed.costCents, 500);
  assert.equal((await call('/workspace', 200)).products[0].stock, 0);

  const firstCancellation = await call('/sales/' + completed.id + '/cancel', 200, { method: 'POST' });
  const secondCancellation = await call('/sales/' + completed.id + '/cancel', 200, { method: 'POST' });
  assert.equal(firstCancellation.status, 'cancelled');
  assert.deepEqual(secondCancellation, firstCancellation);
  const workspace = await call('/workspace', 200);
  assert.equal(workspace.products[0].stock, 1);
  assert.equal(workspace.sales.length, 1);
  assert.equal(workspace.movements.filter(({ source }) => source === 'cancellation').length, 1);
});
