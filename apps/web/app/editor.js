import { useEffect, useRef, useState } from 'react';
import { byDate, cents, dateLabel, decimalAmount, money, number, today } from './data';

const maxSaleItems = 100;
const maxSaleQuantity = 100_000;

const titles = {
  products: ['Novo produto', 'Editar produto'],
  materials: ['Novo filamento', 'Editar filamento'],
  clients: ['Novo cliente', 'Editar cliente'],
  expenses: ['Nova despesa'],
  sales: ['Nova venda'],
  movements: ['Movimentar estoque'],
  saleDetail: ['Detalhes da venda'],
  clientHistory: ['Histórico do cliente'],
};

const success = {
  products: 'Produto salvo.',
  materials: 'Filamento salvo.',
  clients: 'Cliente salvo.',
  expenses: 'Despesa registrada.',
  sales: 'Venda registrada.',
  movements: 'Estoque atualizado.',
};

function Input({ label, name, value, ...props }) {
  return <label>{label}<input name={name} defaultValue={value} {...props} /></label>;
}
function Notes({ value, label = 'Observações' }) {
  return <label>{label}<textarea name="notes" rows="3" defaultValue={value} maxLength={1000} /></label>;
}
function Amount({ name, label, value }) {
  return <Input name={name} label={label + ' (R$)'} value={value === undefined ? undefined : decimalAmount(value)} inputMode="decimal" placeholder="0,00" required />;
}
function Units({ label, name, value, positive = false }) {
  return <Input label={label} name={name} value={value} type="number" step={1} min={positive ? 1 : 0} required />;
}

function MoveFields({ data }) {
  const [target, setTarget] = useState(data.products.length || !data.materials.length ? 'product' : 'material');
  const list = target === 'product' ? data.products : data.materials;
  return (
    <>
      <div className="field-pair">
        <label>Tipo de item<select name="target" value={target} onChange={(event) => setTarget(event.target.value)}>
          <option value="product">Produto</option><option value="material">Filamento</option>
        </select></label>
        <label>Item<select key={target} name="targetId" defaultValue="" required>
          <option value="">Selecione</option>
          {list.map((item) => <option key={item.id} value={item.id}>{item.name}{item.color ? ' · ' + item.color : ''} ({number(item.stock ?? item.stockGrams)} {target === 'product' ? 'un.' : 'g'})</option>)}
        </select></label>
      </div>
      <label>Operação<select name="direction"><option value="in">Entrada</option><option value="out">Saída</option></select></label>
      <Units label={target === 'product' ? 'Quantidade em unidades' : 'Quantidade em gramas'} name="quantity" positive />
      <Input label="Motivo" name="reason" maxLength={250} required />
    </>
  );
}

function SaleFields({ data, items, setItems }) {
  const nextItemKey = useRef(0);
  const change = (key, fields) => setItems((current) => current.map((item) => item.key === key ? { ...item, ...fields } : item));
  const available = data.products.filter((product) => product.stock > 0);
  function addItem() {
    const key = ++nextItemKey.current;
    setItems((current) => [...current, { key, productId: '', price: '', quantity: '1' }]);
  }
  let total = 0;
  try {
    total = items.reduce((sum, item) => sum + (item.price ? cents(item.price) : 0) * Number(item.quantity || 0), 0);
  } catch {
    // The amount is validated on submission.
  }
  return (
    <>
      <div className="field-pair">
        <label>Cliente<select name="clientId"><option value="">Venda avulsa</option>{data.clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select></label>
        <Input name="date" label="Data" type="date" value={today()} required />
      </div>
      <fieldset className="sale-lines">
        <legend>Itens da venda</legend>
        {available.length === 0 && <p className="inline-info">Cadastre um produto com saldo para registrar uma venda.</p>}
        {items.map((item, index) => {
          const product = data.products.find((entry) => entry.id === item.productId);
          const choices = product?.stock === 0 ? [...available, product] : available;
          return (
            <div key={item.key} className="sale-line">
              <label className="line-product">Produto {index + 1}<select value={item.productId} onChange={(event) => {
                const selected = available.find((entry) => entry.id === event.target.value);
                change(item.key, { productId: event.target.value, price: selected ? decimalAmount(selected.priceCents) : '', quantity: '1' });
              }} required><option value="">Selecione</option>
                {choices.filter((entry) => item.productId === entry.id || !items.some((line) => line.productId === entry.id)).map((entry) => <option key={entry.id} value={entry.id} disabled={entry.stock === 0}>{entry.name} ({number(entry.stock)} un.)</option>)}
              </select></label>
              <label>Quantidade<input type="number" min="1" max={Math.min(product?.stock ?? maxSaleQuantity, maxSaleQuantity)} value={item.quantity} onChange={(event) => change(item.key, { quantity: event.target.value })} required /></label>
              <label>Preço (R$)<input inputMode="decimal" value={item.price} onChange={(event) => change(item.key, { price: event.target.value })} required /></label>
              {items.length > 1 && <button className="icon-button" type="button" aria-label={'Remover item ' + (index + 1)} onClick={() => setItems((current) => current.filter((line) => line.key !== item.key))}>×</button>}
            </div>
          );
        })}
        <button type="button" className="text-button" disabled={items.length >= Math.min(available.length, maxSaleItems)} onClick={addItem}>Adicionar item</button>
      </fieldset>
      <Notes />
      <div className="sale-total"><span>Total da venda</span><strong>{money(total)}</strong></div>
    </>
  );
}

function BaseFields({ kind, record }) {
  if (kind === 'products') return (
    <>
      <Input label="Nome" name="name" value={record?.name} maxLength={120} required />
      <Input label="SKU" name="sku" value={record?.sku} maxLength={60} required />
      <div className="field-pair">
        <Amount label="Preço de venda" name="price" value={record?.priceCents} />
        <Amount label="Custo unitário" name="cost" value={record?.costCents} />
      </div>
      <div className="field-pair">
        {!record && <Units label="Estoque inicial" name="stock" value={0} />}
        <Units label="Estoque mínimo" name="minStock" value={record?.minStock ?? 0} />
      </div>
    </>
  );
  if (kind === 'materials') return (
    <>
      <Input label="Nome do filamento" name="name" value={record?.name} maxLength={120} placeholder="Ex.: PLA fosco" required />
      <Input label="Cor" name="color" value={record?.color} maxLength={60} />
      <div className="field-pair">
        {!record && <Units label="Estoque inicial (g)" name="stockGrams" value={0} />}
        <Units label="Estoque mínimo (g)" name="minStockGrams" value={record?.minStockGrams ?? 0} />
      </div>
    </>
  );
  if (kind === 'clients') return (
    <>
      <Input label="Nome" name="name" value={record?.name} maxLength={120} required />
      <div className="field-pair">
        <Input label="E-mail" name="email" type="email" value={record?.email} maxLength={254} />
        <Input label="Telefone" name="phone" type="tel" value={record?.phone} maxLength={40} />
      </div>
      <Notes value={record?.notes} />
    </>
  );
  return (
    <>
      <p className="inline-info">Registre despesas que ainda não estão no custo das peças.</p>
      <Input label="Descrição" name="description" maxLength={200} required />
      <label>Categoria<select name="category" required>
        {['Materiais', 'Energia', 'Embalagem', 'Frete', 'Manutenção', 'Taxas', 'Marketing', 'Outros'].map((category) => <option key={category}>{category}</option>)}
      </select></label>
      <div className="field-pair"><Amount name="amount" label="Valor" /><Input label="Data" name="date" type="date" value={today()} required /></div>
    </>
  );
}

function getPayload(kind, data, items, editing) {
  const field = (name) => String(data.get(name) ?? '').trim();
  if (kind === 'products') return {
    name: field('name'), sku: field('sku'), priceCents: cents(field('price')), costCents: cents(field('cost')), minStock: Number(field('minStock')),
    ...(editing ? {} : { stock: Number(field('stock')) }),
  };
  if (kind === 'materials') return {
    name: field('name'), color: field('color'), minStockGrams: Number(field('minStockGrams')),
    ...(editing ? {} : { stockGrams: Number(field('stockGrams')) }),
  };
  if (kind === 'clients') return { name: field('name'), email: field('email'), phone: field('phone'), notes: field('notes') };
  if (kind === 'expenses') return { description: field('description'), category: field('category'), amountCents: cents(field('amount')), date: field('date') };
  if (kind === 'movements') return {
    target: field('target'), targetId: field('targetId'), reason: field('reason'),
    quantity: Number(field('quantity')) * (field('direction') === 'out' ? -1 : 1),
  };
  return {
    clientId: field('clientId') || undefined, date: field('date'), notes: field('notes'),
    items: items.map((item) => ({ productId: item.productId, quantity: Number(item.quantity), unitPriceCents: cents(item.price) })),
  };
}

function SaleDetail({ data, sale, onCancel, busy, close }) {
  const [confirm, setConfirm] = useState(false);
  const client = sale.clientName || data.clients.find((person) => person.id === sale.clientId)?.name;
  return (
    <>
      <div className="detail-meta"><span>{dateLabel(sale.date)}</span><span className={'pill ' + (sale.status === 'completed' ? 'success' : 'muted')}>{sale.status === 'completed' ? 'Concluída' : 'Cancelada'}</span></div>
      <p><strong>{client || 'Venda avulsa'}</strong></p>
      {sale.notes && <p className="preserve">{sale.notes}</p>}
      <ul className="detail-list">
        {sale.items.map((item, index) => <li key={item.id || index}><span>{item.productName} × {number(item.quantity)}<small>{money(item.unitPriceCents)} por unidade</small></span><strong>{money(item.unitPriceCents * item.quantity)}</strong></li>)}
      </ul>
      <div className="sale-total"><span>Total da venda</span><strong>{money(sale.totalCents)}</strong></div>
      {confirm && <p className="inline-info">Confirme o cancelamento para devolver os itens ao estoque e retirar a venda do resultado financeiro.</p>}
      <div className="dialog-actions">
        <button type="button" className="secondary" onClick={close} disabled={busy}>Fechar</button>
        {sale.status === 'completed' && <button type="button" className="danger" disabled={busy} onClick={confirm ? onCancel : () => setConfirm(true)}>{busy ? 'Cancelando…' : confirm ? 'Confirmar cancelamento' : 'Cancelar venda'}</button>}
      </div>
    </>
  );
}

function ClientHistory({ data, client, close }) {
  const history = data.sales.filter((sale) => sale.clientId === client.id).sort(byDate);
  const total = history.filter((sale) => sale.status === 'completed').reduce((sum, sale) => sum + sale.totalCents, 0);
  return (
    <>
      <p><strong>{client.name}</strong></p>
      {(client.email || client.phone) && <p className="subtle">{[client.email, client.phone].filter(Boolean).join(' · ')}</p>}
      {client.notes && <p className="preserve">{client.notes}</p>}
      {history.length ? <ul className="detail-list">{history.map((sale) => <li key={sale.id}><span>{dateLabel(sale.date)} · {sale.status === 'completed' ? 'Concluída' : 'Cancelada'}<small>{sale.items.map((item) => item.productName + ' × ' + item.quantity).join(', ')}</small></span><strong>{money(sale.totalCents)}</strong></li>)}</ul> : <p className="empty">Nenhuma venda vinculada a este cliente.</p>}
      <div className="sale-total"><span>Total das vendas concluídas</span><strong>{money(total)}</strong></div>
      <div className="dialog-actions"><button type="button" className="secondary" onClick={close}>Fechar</button></div>
    </>
  );
}

export function Editor({ editor, data, close, save }) {
  const { kind, record } = editor;
  const [items, setItems] = useState([{ key: 'initial', productId: '', price: '', quantity: '1' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef(null);

  useEffect(() => {
    const current = dialog.current;
    current.showModal();
    return () => current.close();
  }, []);

  async function submit(event) {
    if (event) event.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (kind === 'saleDetail') {
        await save('/sales/' + record.id + '/cancel', 'POST', undefined, 'Venda cancelada. O estoque foi reposto.');
      } else {
        const payload = getPayload(kind, new FormData(event.currentTarget), items, Boolean(record));
        await save('/' + kind + (record ? '/' + record.id : ''), record ? 'PATCH' : 'POST', payload, success[kind]);
      }
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  const title = titles[kind][record && titles[kind][1] ? 1 : 0];
  const unavailable = (kind === 'sales' && !data.products.some((item) => item.stock > 0))
    || (kind === 'movements' && !data.products.length && !data.materials.length);

  return (
    <dialog ref={dialog} className="editor" aria-labelledby="editor-title" onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>
      <header><h2 id="editor-title">{title}</h2><button type="button" className="icon-button" aria-label="Fechar" disabled={busy} onClick={close}>×</button></header>
      {kind === 'saleDetail' ? <SaleDetail data={data} sale={record} onCancel={() => submit()} close={close} busy={busy} />
        : kind === 'clientHistory' ? <ClientHistory data={data} client={record} close={close} />
          : <form onSubmit={submit}>
            {kind === 'sales' ? <SaleFields data={data} items={items} setItems={setItems} />
              : kind === 'movements' ? <MoveFields data={data} />
                : <BaseFields kind={kind} record={record} />}
            <div className="dialog-actions">
              <button type="button" className="secondary" onClick={close} disabled={busy}>Voltar</button>
              <button type="submit" className="primary" disabled={busy || unavailable}>{busy ? 'Salvando…' : kind === 'sales' ? 'Registrar venda' : 'Salvar'}</button>
            </div>
          </form>}
      {error && <p className="error" role="alert">{error}</p>}
    </dialog>
  );
}
