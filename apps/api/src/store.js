const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { mkdirSync, readFileSync } = require('node:fs');
const { dirname, join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { DomainError, date, email, id, integer, object, string } = require('./validation');

const brazilDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' });
const today = () => brazilDate.format(new Date());
const hash = (value) => createHash('sha256').update(value).digest('hex');

class Store {
  constructor(path) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf8');
    this.transaction(() => {
      this.db.exec(schema);
      const columns = this.db.prepare('PRAGMA table_info(movements)').all();
      if (!columns.some(({ name }) => name === 'targetVariant')) {
        this.db.exec('ALTER TABLE movements ADD COLUMN targetVariant TEXT');
      }
    });
  }

  close() {
    this.db.close();
  }

  transaction(callback, mode = 'IMMEDIATE') {
    this.db.exec(`BEGIN ${mode}`);
    try {
      const result = callback();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  workspace() {
    return this.transaction(() => {
      const itemsBySale = new Map();
      for (const { saleId, ...item } of this.db.prepare('SELECT * FROM saleItems ORDER BY rowid').all()) {
        const saleItems = itemsBySale.get(saleId) ?? [];
        saleItems.push(item);
        itemsBySale.set(saleId, saleItems);
      }
      return {
        products: this.db.prepare('SELECT * FROM products ORDER BY name COLLATE NOCASE, sku').all(),
        materials: this.db.prepare('SELECT * FROM materials ORDER BY name COLLATE NOCASE, color').all(),
        clients: this.db.prepare('SELECT * FROM clients ORDER BY name COLLATE NOCASE').all(),
        sales: this.db.prepare('SELECT * FROM sales ORDER BY date DESC, rowid DESC').all()
          .map((sale) => ({ ...sale, items: itemsBySale.get(sale.id) ?? [] })),
        expenses: this.db.prepare('SELECT * FROM expenses ORDER BY date DESC, rowid DESC').all(),
        movements: this.db.prepare('SELECT * FROM movements ORDER BY date DESC, rowid DESC').all(),
      };
    }, 'DEFERRED');
  }

  saveProduct(input, productId) {
    const body = object(input);
    return this.transaction(() => {
      const current = productId ? this.product(productId) : null;
      const name = string(body.name ?? current?.name, 'nome');
      const sku = string(body.sku ?? current?.sku, 'SKU', { max: 64 });
      const priceCents = integer(body.priceCents ?? current?.priceCents, 'Preço de venda');
      const costCents = integer(body.costCents ?? current?.costCents, 'Custo unitário');
      const minStock = integer(body.minStock ?? current?.minStock, 'Estoque mínimo');
      const stock = current?.stock ?? integer(body.stock, 'Estoque inicial');
      const recordId = current?.id ?? randomUUID();
      if (this.db.prepare('SELECT id FROM products WHERE sku = ? AND id != ?').get(sku, recordId)) {
        throw new DomainError('Já existe um produto com esse SKU.', 409);
      }
      if (current) {
        this.db.prepare(
          'UPDATE products SET name = ?, sku = ?, priceCents = ?, costCents = ?, minStock = ? WHERE id = ?',
        ).run(name, sku, priceCents, costCents, minStock, recordId);
      } else {
        this.db.prepare('INSERT INTO products VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(recordId, name, sku, priceCents, costCents, stock, minStock);
        if (stock > 0) this.recordMovement({
          target: 'product', targetId: recordId, targetName: name, targetVariant: sku,
          quantity: stock, reason: 'Estoque inicial', date: today(), source: 'initial',
        });
      }
      return { id: recordId, name, sku, priceCents, costCents, stock, minStock };
    });
  }

  saveMaterial(input, materialId) {
    const body = object(input);
    return this.transaction(() => {
      const current = materialId ? this.material(materialId) : null;
      const name = string(body.name ?? current?.name, 'nome');
      const color = string(body.color ?? current?.color, 'cor', { required: false, max: 64 });
      const minStockGrams = integer(body.minStockGrams ?? current?.minStockGrams, 'Estoque mínimo em gramas');
      const stockGrams = current?.stockGrams ?? integer(body.stockGrams, 'Estoque inicial em gramas');
      const recordId = current?.id ?? randomUUID();
      if (current) {
        this.db.prepare('UPDATE materials SET name = ?, color = ?, minStockGrams = ? WHERE id = ?')
          .run(name, color, minStockGrams, recordId);
      } else {
        this.db.prepare('INSERT INTO materials VALUES (?, ?, ?, ?, ?)')
          .run(recordId, name, color, stockGrams, minStockGrams);
        if (stockGrams > 0) {
          this.recordMovement({
            target: 'material', targetId: recordId, targetName: name, targetVariant: color,
            quantity: stockGrams, reason: 'Estoque inicial', date: today(), source: 'initial',
          });
        }
      }
      return { id: recordId, name, color, stockGrams, minStockGrams };
    });
  }

  saveClient(input, clientId) {
    const body = object(input);
    return this.transaction(() => {
      const current = clientId ? this.client(clientId) : null;
      const name = string(body.name ?? current?.name, 'nome');
      const clientEmail = email(body.email ?? current?.email);
      const phone = string(body.phone ?? current?.phone, 'telefone', { required: false, max: 40 });
      const notes = string(body.notes ?? current?.notes, 'observações', { required: false, max: 2000 });
      const recordId = current?.id ?? randomUUID();
      if (current) {
        this.db.prepare('UPDATE clients SET name = ?, email = ?, phone = ?, notes = ? WHERE id = ?')
          .run(name, clientEmail, phone, notes, recordId);
      } else {
        this.db.prepare('INSERT INTO clients VALUES (?, ?, ?, ?, ?)').run(recordId, name, clientEmail, phone, notes);
      }
      return { id: recordId, name, email: clientEmail, phone, notes };
    });
  }

  product(productId) {
    const row = this.db.prepare('SELECT * FROM products WHERE id = ?').get(id(productId, 'produto'));
    if (!row) throw new DomainError('Produto não encontrado.', 404);
    return row;
  }

  material(materialId) {
    const row = this.db.prepare('SELECT * FROM materials WHERE id = ?').get(id(materialId, 'material'));
    if (!row) throw new DomainError('Material não encontrado.', 404);
    return row;
  }

  client(clientId) {
    const row = this.db.prepare('SELECT * FROM clients WHERE id = ?').get(id(clientId, 'cliente'));
    if (!row) throw new DomainError('Cliente não encontrado.', 404);
    return row;
  }

  createSale(input) {
    const body = object(input);
    const saleDate = date(body.date);
    const notes = string(body.notes, 'observações', { required: false, max: 2000 });
    if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 100) {
      throw new DomainError('Informe de 1 a 100 produtos na venda.');
    }
    return this.transaction(() => {
      const client = body.clientId == null || body.clientId === '' ? null : this.client(body.clientId);
      const saleId = randomUUID();
      const soldSkus = new Map();
      const items = body.items.map((inputItem) => {
        const entry = object(inputItem);
        const product = this.product(entry.productId);
        if (soldSkus.has(product.id)) {
          throw new DomainError(`Agrupe as unidades de ${product.name} em um único item.`);
        }
        soldSkus.set(product.id, product.sku);
        const quantity = integer(entry.quantity, 'Quantidade', { min: 1, max: 100_000 });
        if (quantity > product.stock) throw new DomainError(`Estoque insuficiente para ${product.name}.`, 409);
        return {
          productId: product.id,
          productName: product.name,
          quantity,
          unitPriceCents: integer(entry.unitPriceCents ?? product.priceCents, 'Preço unitário'),
          unitCostCents: product.costCents,
        };
      });
      const totalCents = items.reduce((sum, item) => sum + item.quantity * item.unitPriceCents, 0);
      const costCents = items.reduce((sum, item) => sum + item.quantity * item.unitCostCents, 0);
      if (!Number.isSafeInteger(totalCents) || !Number.isSafeInteger(costCents)) {
        throw new DomainError('O valor total da venda excede o limite permitido.');
      }
      const sale = {
        id: saleId,
        clientId: client?.id ?? null,
        clientName: client?.name ?? null,
        date: saleDate,
        notes,
        status: 'completed',
        totalCents,
        costCents,
      };
      this.db.prepare('INSERT INTO sales VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(sale.id, sale.clientId, sale.clientName, sale.date, sale.notes, sale.status, sale.totalCents, sale.costCents);
      for (const item of items) {
        this.db.prepare('INSERT INTO saleItems VALUES (?, ?, ?, ?, ?, ?)')
          .run(sale.id, item.productId, item.productName, item.quantity, item.unitPriceCents, item.unitCostCents);
        this.db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').run(item.quantity, item.productId);
        this.recordMovement({
          target: 'product', targetId: item.productId, targetName: item.productName, targetVariant: soldSkus.get(item.productId),
          quantity: -item.quantity, reason: 'Venda', date: saleDate, source: 'sale', sourceId: sale.id,
        });
      }
      return { ...sale, items };
    });
  }

  cancelSale(saleId) {
    const recordId = id(saleId, 'venda');
    return this.transaction(() => {
      const sale = this.db.prepare('SELECT * FROM sales WHERE id = ?').get(recordId);
      if (!sale) throw new DomainError('Venda não encontrada.', 404);
      const items = this.db.prepare(
        'SELECT productId, productName, quantity, unitPriceCents, unitCostCents FROM saleItems WHERE saleId = ? ORDER BY rowid',
      ).all(recordId);
      if (sale.status === 'cancelled') return { ...sale, items };
      const movementDate = today();
      const soldVariants = this.db.prepare(
        "SELECT targetId, targetVariant FROM movements WHERE sourceId = ? AND source = 'sale'",
      ).all(recordId);
      const soldSkus = new Map(soldVariants.map(({ targetId, targetVariant }) => [targetId, targetVariant]));
      for (const item of items) {
        const { stock, sku } = this.product(item.productId);
        const restored = integer(stock + item.quantity, 'Saldo de estoque', { max: Number.MAX_SAFE_INTEGER });
        this.db.prepare('UPDATE products SET stock = ? WHERE id = ?').run(restored, item.productId);
        this.recordMovement({
          target: 'product', targetId: item.productId, targetName: item.productName,
          targetVariant: soldSkus.get(item.productId) ?? sku,
          quantity: item.quantity, reason: 'Cancelamento de venda',
          date: movementDate, source: 'cancellation', sourceId: recordId,
        });
      }
      this.db.prepare("UPDATE sales SET status = 'cancelled' WHERE id = ?").run(recordId);
      return { ...sale, status: 'cancelled', items };
    });
  }

  createExpense(input) {
    const body = object(input);
    const expense = {
      id: randomUUID(),
      description: string(body.description, 'descrição', { max: 200 }),
      category: string(body.category, 'categoria', { max: 64 }),
      amountCents: integer(body.amountCents, 'Valor da despesa', { min: 1 }),
      date: date(body.date),
    };
    this.db.prepare('INSERT INTO expenses VALUES (?, ?, ?, ?, ?)')
      .run(expense.id, expense.description, expense.category, expense.amountCents, expense.date);
    return expense;
  }

  createMovement(input) {
    const body = object(input);
    const { target } = body;
    if (target !== 'product' && target !== 'material') {
      throw new DomainError('Escolha um produto ou material para movimentar.');
    }
    const quantity = integer(body.quantity, 'Quantidade', { min: -1_000_000_000 });
    if (quantity === 0) throw new DomainError('Informe uma quantidade diferente de zero.');
    const reason = string(body.reason, 'motivo', { max: 250 });
    return this.transaction(() => {
      const isProduct = target === 'product';
      const record = isProduct ? this.product(body.targetId) : this.material(body.targetId);
      const nextQuantity = (isProduct ? record.stock : record.stockGrams) + quantity;
      if (nextQuantity < 0) throw new DomainError('Estoque insuficiente para essa saída.', 409);
      integer(nextQuantity, 'Saldo de estoque', { max: Number.MAX_SAFE_INTEGER });
      const sql = isProduct ? 'UPDATE products SET stock = ? WHERE id = ?' :
        'UPDATE materials SET stockGrams = ? WHERE id = ?';
      this.db.prepare(sql).run(nextQuantity, record.id);
      return this.recordMovement({
        target, targetId: record.id, targetName: record.name, targetVariant: isProduct ? record.sku : record.color,
        quantity, reason, date: today(), source: 'manual',
      });
    });
  }

  recordMovement({ target, targetId, targetName, targetVariant, quantity, reason, date, source, sourceId = null }) {
    const id = randomUUID();
    this.db.prepare(`
      INSERT INTO movements (id, target, targetId, targetName, targetVariant, quantity, reason, date, source, sourceId)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, target, targetId, targetName, targetVariant, quantity, reason, date, source, sourceId);
    return { id, target, targetId, targetName, targetVariant, quantity, reason, date, source, sourceId };
  }

  issueSession(durationMs) {
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    this.db.prepare('DELETE FROM sessions WHERE expiresAt <= ?').run(now);
    this.db.prepare('INSERT INTO sessions VALUES (?, ?)').run(hash(token), now + durationMs);
    return token;
  }

  sessionIsActive(token) {
    return Boolean(token && this.db.prepare('SELECT 1 FROM sessions WHERE tokenHash = ? AND expiresAt > ?')
      .get(hash(token), Date.now()));
  }

  revokeSession(token) {
    if (token) this.db.prepare('DELETE FROM sessions WHERE tokenHash = ?').run(hash(token));
  }
}

module.exports = { Store };
