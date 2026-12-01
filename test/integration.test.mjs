import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import apiModule from '../apps/api/src/main.js';
import storeModule from '../apps/api/src/store.js';

const webDir = new URL('../apps/web/', import.meta.url);
const nextCli = fileURLToPath(new URL('../node_modules/next/dist/bin/next', import.meta.url));
const host = '127.0.0.1';

async function startWeb(t, upstream) {
  assert.ok(existsSync(new URL('.next/BUILD_ID', webDir)), 'Execute npm run build antes do teste de integração.');
  const child = spawn(process.execPath, [nextCli, 'start', '--hostname', host, '--port', '0'], {
    cwd: webDir,
    env: { ...process.env, API_UPSTREAM: upstream, NEXT_TELEMETRY_DISABLED: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  let error;
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  const closed = new Promise((resolve) => {
    child.once('close', resolve);
    child.once('error', (problem) => { error = problem; });
  });
  t.after(async () => {
    child.kill();
    const watchdog = setTimeout(() => child.kill('SIGKILL'), 3000);
    try {
      await closed;
    } finally {
      clearTimeout(watchdog);
    }
  });

  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline && !error && child.exitCode === null && child.signalCode === null) {
    const address = output.match(/Local:\s+(http:\/\/127\.0\.0\.1:\d+)/u)?.[1];
    if (address) {
      const ready = await fetch(address + '/api/health', { signal: AbortSignal.timeout(1000) })
        .then((response) => response.json())
        .catch(() => null);
      if (ready?.status === 'ok') return address;
    }
    await delay(75);
  }
  throw new Error('Não foi possível iniciar o Next.js para integração.\n' + (error?.message || output));
}

test('Next.js e NestJS integram acesso, estoque, vendas e persistência de uma base isolada', { timeout: 35_000 }, async (t) => {
  const tempDir = await mkdtemp(join(tmpdir(), 'magea-integration-'));
  const credentials = { email: 'qa@magea.example', password: randomUUID() };
  const env = {
    MAGEA_DB_PATH: join(tempDir, 'test.sqlite'),
    MAGEA_ADMIN_EMAIL: credentials.email,
    MAGEA_ADMIN_PASSWORD: credentials.password,
    MAGEA_SECURE_COOKIE: 'true',
  };
  const previous = Object.fromEntries(Object.keys(env).map((name) => [name, process.env[name]]));
  Object.assign(process.env, env);
  let nest;
  async function closeApi() {
    if (!nest) return;
    const store = nest.get(storeModule.Store);
    await nest.close();
    store.close();
    nest = undefined;
  }
  t.after(async () => {
    await closeApi();
    await rm(tempDir, { recursive: true, force: true });
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  nest = await apiModule.createApp();
  await nest.listen(0, host);
  const apiPort = nest.getHttpServer().address().port;
  const base = await startWeb(t, await nest.getUrl());

  let cookie;
  async function request(path, status, {
    data, rawBody, contentType = 'application/json', site, authenticated = true,
    method = data || rawBody !== undefined ? 'POST' : 'GET',
  } = {}) {
    const response = await fetch(base + '/api/' + path, {
      method,
      headers: {
        ...((data || rawBody !== undefined) && { 'Content-Type': contentType }),
        ...(site && { 'Sec-Fetch-Site': site }),
        ...(authenticated && cookie && { Cookie: cookie }),
      },
      body: rawBody ?? (data ? JSON.stringify(data) : undefined),
      ...(rawBody instanceof ReadableStream && { duplex: 'half' }),
      signal: AbortSignal.timeout(3000),
    });
    assert.match(response.headers.get('content-type'), /^application\/json\b/iu);
    const body = method === 'HEAD' ? await response.text() : await response.json();
    assert.equal(response.status, status, [method, path, JSON.stringify(body)].join(' '));
    assert.equal(response.headers.get('cache-control'), 'no-store', method + ' ' + path + ' precisa de Cache-Control: no-store');
    if (path === 'auth/login' && status === 200) {
      const session = response.headers.get('set-cookie');
      assert.match(session, /HttpOnly/iu);
      assert.match(session, /SameSite=Strict/iu);
      assert.match(session, /; Secure(?:;|$)/u);
      cookie = session.split(';')[0];
    }
    return body;
  }

  await t.test('protege os dados e repassa o cookie de sessão', async () => {
    const page = await fetch(base, { signal: AbortSignal.timeout(3000) });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /MAGEA/u);
    await request('workspace', 401);
    await request('inexistente', 404);
    await request('auth/login', 403, { data: credentials, site: 'cross-site' });
    await request('auth/login', 403, { data: credentials, site: 'same-site' });
    await request('auth/login', 401, { data: { ...credentials, password: 'senha-incorreta' } });
    await request('auth/login', 200, { data: credentials });
    assert.deepEqual(await request('workspace', 200), {
      products: [], materials: [], clients: [], sales: [], expenses: [], movements: [],
    });
  });

  await t.test('mantém o contrato HTTP para HEAD, JSON inválido e diferentes codificações', async () => {
    assert.equal(await request('health', 200, { method: 'HEAD' }), '');
    assert.equal(await request('workspace', 401, { method: 'HEAD', authenticated: false }), '');
    assert.equal(await request('workspace', 200, { method: 'HEAD' }), '');
    assert.match((await request('auth/login', 400, { rawBody: '{' })).message, /JSON/iu);
    const body = JSON.stringify(credentials);
    await request('auth/login', 200, {
      rawBody: Buffer.from(body, 'utf16le'), contentType: 'application/json; charset=utf-16le',
    });
    const maximum = 100 * 1024;
    await request('auth/login', 200, { rawBody: body.padEnd(maximum) });
    assert.match((await request('auth/login', 413, { rawBody: body.padEnd(maximum + 1) })).message, /100 KiB/u);
    await request('workspace', 200);
  });

  await t.test('preserva valores históricos, saldos e lançamentos no SQLite', async () => {
    await request('auth/login', 200, { data: credentials });
    const date = '2026-06-15';
    const customer = await request('clients', 201, { data: {
      name: 'Ana Fictícia', email: 'ana@example.com', phone: '79999991234', notes: 'Pedido de demonstração',
    } });
    const product = await request('products', 201, { data: {
      name: 'Porta-canetas Dragão', sku: 'MAGEA-001', priceCents: 4500, costCents: 1500, stock: 8, minStock: 4,
    } });
    const product2 = await request('products', 201, { data: {
      name: 'Mini chaveiro em PLA', sku: 'MAGEA-002', priceCents: 800, costCents: 250, stock: 3, minStock: 3,
    } });
    const material = await request('materials', 201, { data: {
      name: 'PLA', color: 'Verde', stockGrams: 820, minStockGrams: 200,
    } });
    await request('movements', 201, { data: {
      target: 'material', targetId: material.id, quantity: -160, reason: 'Consumo de teste',
    } });
    await request('movements', 409, { data: {
      target: 'material', targetId: material.id, quantity: -999, reason: 'Saída acima do saldo',
    } });
    await request('expenses', 201, { data: {
      description: 'Embalagens para envio', category: 'Embalagem', amountCents: 800, date,
    } });

    const sale = await request('sales', 201, { data: {
      clientId: customer.id, date, items: [{ productId: product.id, quantity: 2 }, { productId: product2.id, quantity: 1 }],
    } });
    assert.equal(sale.totalCents, 9800);
    assert.equal(sale.costCents, 3250);
    await request('products/' + product.id, 200, { method: 'PATCH', data: { priceCents: 4900, costCents: 1700 } });
    await request('sales', 409, { data: {
      date, items: [{ productId: product.id, quantity: 1 }, { productId: product2.id, quantity: 99 }],
    } });

    const state = await request('workspace', 200);
    assert.equal(state.clients[0].id, customer.id);
    assert.equal(state.materials[0].stockGrams, 660);
    assert.equal(state.products.find((item) => item.id === product.id).stock, 6);
    assert.equal(state.products.find((item) => item.id === product2.id).stock, 2);
    assert.equal(state.sales.length, 1);
    assert.equal(state.sales[0].clientId, customer.id);
    assert.equal(state.sales[0].items[0].unitPriceCents, 4500);
    assert.equal(state.sales[0].items[0].unitCostCents, 1500);
    assert.equal(state.sales[0].totalCents - state.sales[0].costCents - state.expenses[0].amountCents, 5750);

    const cancel = 'sales/' + sale.id + '/cancel';
    await request(cancel, 200, { method: 'POST' });
    await request(cancel, 200, { method: 'POST' });

    const retryExpense = {
      description: 'Despesa reenviada após recuperação', category: 'Operacional', amountCents: 250, date,
    };
    await closeApi();
    try {
      await request('workspace', 502);
      await request('expenses', 502, { data: retryExpense });
      const stream = new ReadableStream({
        start(controller) {
          for (let index = 0; index < 3; index += 1) controller.enqueue(new Uint8Array(40 * 1024));
          controller.close();
        },
      });
      await request('expenses', 413, { rawBody: stream });
    } finally {
      nest = await apiModule.createApp();
      await nest.listen(apiPort, host);
    }
    const reopened = await request('workspace', 200);
    assert.equal(reopened.sales[0].status, 'cancelled');
    assert.equal(reopened.products.find((item) => item.id === product.id).stock, 8);
    assert.equal(reopened.products.find((item) => item.id === product2.id).stock, 3);
    assert.equal(reopened.materials[0].stockGrams, 660);
    assert.deepEqual(reopened.expenses.map((expense) => expense.amountCents), [800]);
    const created = await request('expenses', 201, { data: retryExpense });
    const recovered = await request('workspace', 200);
    assert.equal(recovered.expenses.filter((expense) => expense.id === created.id).length, 1);
    assert.equal(recovered.expenses.length, 2);
    assert.equal(reopened.movements.filter((item) => item.source === 'cancellation' && item.sourceId === sale.id).length, 2);
  });

  await t.test('revoga a sessão no logout, inclusive com o cookie anterior', async () => {
    await request('auth/login', 200, { data: credentials });
    await request('workspace', 200);
    await request('auth/logout', 200, { method: 'POST' });
    await request('workspace', 401);
    await request('workspace', 401, { authenticated: false });
  });
});
