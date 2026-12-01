CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sku TEXT NOT NULL COLLATE NOCASE UNIQUE,
  priceCents INTEGER NOT NULL CHECK (priceCents >= 0),
  costCents INTEGER NOT NULL CHECK (costCents >= 0),
  stock INTEGER NOT NULL CHECK (stock >= 0),
  minStock INTEGER NOT NULL CHECK (minStock >= 0)
) STRICT;
CREATE TABLE IF NOT EXISTS materials (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  stockGrams INTEGER NOT NULL CHECK (stockGrams >= 0),
  minStockGrams INTEGER NOT NULL CHECK (minStockGrams >= 0)
) STRICT;
CREATE TABLE IF NOT EXISTS clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  notes TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS sales (
  id TEXT PRIMARY KEY,
  clientId TEXT REFERENCES clients(id),
  clientName TEXT,
  date TEXT NOT NULL,
  notes TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('completed', 'cancelled')),
  totalCents INTEGER NOT NULL CHECK (totalCents >= 0),
  costCents INTEGER NOT NULL CHECK (costCents >= 0)
) STRICT;
CREATE TABLE IF NOT EXISTS saleItems (
  saleId TEXT NOT NULL REFERENCES sales(id),
  productId TEXT NOT NULL REFERENCES products(id),
  productName TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unitPriceCents INTEGER NOT NULL CHECK (unitPriceCents >= 0),
  unitCostCents INTEGER NOT NULL CHECK (unitCostCents >= 0),
  PRIMARY KEY (saleId, productId)
) STRICT;
CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  amountCents INTEGER NOT NULL CHECK (amountCents > 0),
  date TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS movements (
  id TEXT PRIMARY KEY,
  target TEXT NOT NULL CHECK (target IN ('product', 'material')),
  targetId TEXT NOT NULL,
  targetName TEXT NOT NULL,
  targetVariant TEXT,
  quantity INTEGER NOT NULL CHECK (quantity <> 0),
  reason TEXT NOT NULL,
  date TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('initial', 'manual', 'sale', 'cancellation')),
  sourceId TEXT REFERENCES sales(id)
) STRICT;
CREATE INDEX IF NOT EXISTS sale_movements ON movements (sourceId) WHERE source = 'sale';
CREATE TABLE IF NOT EXISTS sessions (
  tokenHash TEXT PRIMARY KEY,
  expiresAt INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS session_expiration ON sessions (expiresAt);
