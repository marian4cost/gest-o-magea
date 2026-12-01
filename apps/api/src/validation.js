class DomainError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new DomainError('Informe os dados em um objeto JSON.');
  }
  return value;
}

function string(value, label, { required = true, max = 160 } = {}) {
  if (!required && value == null) return '';
  const normalized = typeof value === 'string' ? value.trim() : null;
  // SQLite's JavaScript reader truncates text at NUL and UTF-8 replaces lone surrogates.
  if (normalized === null || normalized.includes('\0') || !normalized.isWellFormed() ||
      normalized.length > max || (required && !normalized)) {
    throw new DomainError(`Confira o campo ${label}.`);
  }
  return normalized;
}

function integer(value, label, { min = 0, max = 1_000_000_000 } = {}) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new DomainError(`${label} deve ser um número inteiro entre ${min} e ${max}.`);
  }
  return value;
}

function email(value, required = false) {
  const normalized = string(value, 'e-mail', { required, max: 254 }).toLowerCase();
  if (normalized && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(normalized)) {
    throw new DomainError('Informe um e-mail válido.');
  }
  return normalized;
}

function date(value) {
  const normalized = string(value, 'data', { max: 10 });
  const parsed = new Date(`${normalized}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(normalized) ||
      !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== normalized) {
    throw new DomainError('Informe uma data válida no formato AAAA-MM-DD.');
  }
  return normalized;
}

function id(value, label = 'identificador') {
  const normalized = string(value, label, { max: 36 });
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(normalized)) {
    throw new DomainError(`Confira o campo ${label}.`);
  }
  return normalized.toLowerCase();
}

module.exports = { DomainError, object, string, integer, email, date, id };
