const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createApp } = require('../src/main');
const { Store } = require('../src/store');

test('a API exige uma sessão e revoga o acesso ao sair', async (t) => {
  process.env.MAGEA_DB_PATH = ':memory:';
  process.env.MAGEA_ADMIN_EMAIL = 'admin@example.com';
  process.env.MAGEA_ADMIN_PASSWORD = 'uma-senha-do-teste';
  const app = await createApp();
  t.after(async () => {
    await app.close();
    app.get(Store).close();
  });
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl();
  const request = (path, { method = 'GET', body, cookie, fetchSite } = {}) => fetch(base + '/api' + path, {
    method,
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(cookie && { Cookie: cookie }),
      ...(fetchSite && { 'Sec-Fetch-Site': fetchSite }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });

  assert.equal((await request('/workspace')).status, 401);

  const login = await request('/auth/login', {
    method: 'POST',
    body: { email: process.env.MAGEA_ADMIN_EMAIL, password: process.env.MAGEA_ADMIN_PASSWORD },
  });
  assert.equal(login.status, 200);
  const setCookie = login.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/u);
  assert.match(setCookie, /SameSite=Strict/u);
  const cookie = setCookie.split(';')[0];
  assert.deepEqual(await (await request('/workspace', { cookie })).json(), {
    products: [], materials: [], clients: [], sales: [], expenses: [], movements: [],
  });

  const product = await request('/products', {
    method: 'POST', cookie,
    body: { name: 'Suporte', sku: 'SUP', priceCents: 1500, costCents: 500, stock: 2, minStock: 1 },
  });
  assert.equal(product.status, 201);
  assert.equal((await request('/auth/logout', { method: 'POST', cookie, fetchSite: 'cross-site' })).status, 403);
  assert.equal((await request('/auth/logout', { method: 'POST', cookie })).status, 200);
  assert.equal((await request('/workspace', { cookie })).status, 401);
});
