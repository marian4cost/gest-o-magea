import { useState } from 'react';
import { byDate, dateLabel, lastMonths, money, monthLabel, number, shortMonth, summarize, today } from './data';

function downloadReport(month, sales, expenses) {
  const amount = (cents) => (cents / 100).toFixed(2).replace('.', ',');
  const csvCell = (value) => '"' + String(value).replace(/"/g, '""') + '"';
  const text = (value) => /^[\s]*[=+\-@\t\r\n]/.test(value) ? "'" + value : value;
  const rows = [
    ['Data', 'Tipo', 'Descrição', 'Receita (R$)', 'Custo dos produtos (R$)', 'Despesa (R$)', 'Resultado (R$)'],
    ...sales.filter((sale) => sale.status === 'completed').map((sale) => [
      sale.date, 'Venda', text(sale.items.map((item) => item.productName).join(', ')),
      amount(sale.totalCents), amount(sale.costCents), '', amount(sale.totalCents - sale.costCents),
    ]),
    ...expenses.map((expense) => [
      expense.date, 'Despesa', text(expense.description), '', '', amount(expense.amountCents), amount(-expense.amountCents),
    ]),
  ];
  const file = new Blob(['\uFEFF', rows.map((row) => row.map(csvCell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const href = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = href;
  link.download = 'magea-financeiro-' + month + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

function PeriodChart({ data, month }) {
  const points = lastMonths(month, 6).map((key) => ({
    key,
    ...summarize(data.sales.filter((sale) => sale.date.startsWith(key)), data.expenses.filter((expense) => expense.date.startsWith(key))),
  }));
  const ceiling = Math.max(1, ...points.flatMap((point) => [point.revenue, point.costs + point.spending]));

  return (
    <section className="panel chart-panel">
      <div className="panel-heading"><div><h2>Receitas e saídas</h2><p>Seis meses até o período selecionado</p></div></div>
      <div className="chart-labels"><span><i />Receitas</span><span><i />Custos e despesas</span></div>
      <ol className="chart">
        {points.map(({ key, revenue, costs, spending }) => (
          <li key={key}>
            <div className="chart-bars">
              <span className="sr-only">{monthLabel(key)}. Receitas {money(revenue)}. Custos e despesas {money(costs + spending)}.</span>
              <div title={money(revenue)} className="bar revenue" style={{ height: revenue / ceiling * 100 + '%' }} />
              <div title={money(costs + spending)} className="bar outgoing" style={{ height: (costs + spending) / ceiling * 100 + '%' }} />
            </div>
            <span aria-hidden="true">{shortMonth(key)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function Dashboard({ data, month, onMonth, recent, navigate, open }) {
  const sales = data.sales.filter((sale) => sale.date.startsWith(month));
  const expenses = data.expenses.filter((expense) => expense.date.startsWith(month));
  const metrics = summarize(sales, expenses);
  const products = data.products.filter((product) => product.stock <= product.minStock);
  const materials = data.materials.filter((material) => material.stockGrams <= material.minStockGrams);
  const lowStockCount = products.length + materials.length;
  const months = [...new Set([
    ...lastMonths(today().slice(0, 7), 12),
    ...data.sales.map((record) => record.date.slice(0, 7)),
    ...data.expenses.map((record) => record.date.slice(0, 7)),
  ])].sort().reverse();

  return (
    <>
      <div className="overview-toolbar">
        <p>Resumo financeiro e operacional</p>
        <div className="controls">
          <label className="sr-only" htmlFor="period">Período do relatório</label>
          <select id="period" value={month} onChange={(event) => onMonth(event.target.value)}>
            {months.map((key) => <option key={key} value={key}>{monthLabel(key)}</option>)}
          </select>
          <button type="button" className="secondary" onClick={() => downloadReport(month, sales, expenses)}>Exportar CSV</button>
        </div>
      </div>
      <div className="metrics">
        <section className="metric"><span className="metric-icon mint" aria-hidden="true">↗</span><h2>Receita de vendas</h2><strong>{money(metrics.revenue)}</strong><small>{metrics.count} {metrics.count === 1 ? 'venda concluída' : 'vendas concluídas'}</small></section>
        <section className="metric"><span className="metric-icon lavender" aria-hidden="true">◈</span><h2>Custo dos produtos</h2><strong>{money(metrics.costs)}</strong><small>Custo das peças vendidas</small></section>
        <section className="metric"><span className="metric-icon peach" aria-hidden="true">↘</span><h2>Despesas</h2><strong>{money(metrics.spending)}</strong><small>{expenses.length} {expenses.length === 1 ? 'lançamento' : 'lançamentos'}</small></section>
        <section className={'metric result' + (metrics.profit < 0 ? ' loss' : '')}><span className="metric-icon" aria-hidden="true">≈</span><h2>Resultado do período</h2><strong>{money(metrics.profit)}</strong><small>Receita − custo − despesas</small></section>
      </div>
      <div className="dashboard-grid">
        <PeriodChart data={data} month={month} />
        <section className="panel stock-panel">
          <div className="panel-heading"><div><h2>Reposição de estoque</h2><p>{lowStockCount} {lowStockCount === 1 ? 'item' : 'itens'} no limite ou abaixo</p></div></div>
          {lowStockCount === 0 ? <p className="empty">Nenhum item precisa de reposição.</p> : (
            <ul className="stock-list">
              {products.slice(0, 4).map((item) => <li key={item.id}><span><strong>{item.name}</strong><small>Mínimo {number(item.minStock)} un.</small></span><b className="pill warning">{number(item.stock)} un.</b></li>)}
              {materials.slice(0, 4).map((item) => <li key={item.id}><span><strong>{item.name}{item.color && ' · ' + item.color}</strong><small>Mínimo {number(item.minStockGrams)} g</small></span><b className="pill warning">{number(item.stockGrams)} g</b></li>)}
            </ul>
          )}
          <div className="panel-links"><button type="button" className="text-button" onClick={() => navigate('products')}>Produtos</button><button type="button" className="text-button" onClick={() => navigate('materials')}>Filamentos</button></div>
        </section>
      </div>
      <section className="panel">
        <div className="panel-heading"><div><h2>Vendas recentes</h2></div><button type="button" className="text-button" onClick={() => navigate('sales')}>Ver vendas</button></div>
        <SalesTable rows={recent} clients={data.clients} open={open} />
      </section>
    </>
  );
}

function Table({ headings, children, empty }) {
  if (empty) return <p className="empty">{empty}</p>;
  return (
    <div className="table-wrap" tabIndex={0} aria-label="Tabela com rolagem">
      <table>
        <thead><tr>{headings.map((heading) => <th scope="col" key={heading}>{heading}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function clientName(sale, clients) {
  return sale.clientName || clients.find((client) => client.id === sale.clientId)?.name || 'Venda avulsa';
}

function SalesTable({ rows, clients, open, empty = 'Nenhuma venda registrada.' }) {
  return (
    <Table headings={['Data', 'Cliente', 'Produtos', 'Total', 'Status', 'Ações']} empty={!rows.length && empty}>
      {rows.map((sale) => (
        <tr key={sale.id}>
          <td>{dateLabel(sale.date)}</td>
          <td><strong>{clientName(sale, clients)}</strong></td>
          <td>{sale.items.map((item) => item.productName + ' × ' + item.quantity).join(', ')}</td>
          <td className="currency">{money(sale.totalCents)}</td>
          <td><span className={'pill ' + (sale.status === 'completed' ? 'success' : 'muted')}>{sale.status === 'completed' ? 'Concluída' : 'Cancelada'}</span></td>
          <td><button type="button" className="text-button" onClick={() => open('saleDetail', sale)}>Detalhes</button></td>
        </tr>
      ))}
    </Table>
  );
}

function RecordTable({ data, section, rows, open, empty }) {
  if (section === 'sales') return <SalesTable rows={rows} clients={data.clients} open={open} empty={empty} />;
  if (section === 'products') return (
    <Table headings={['Produto', 'SKU', 'Preço', 'Custo unitário', 'Estoque', 'Mínimo', 'Ações']} empty={!rows.length && empty}>
      {rows.map((item) => <tr key={item.id}><td><strong>{item.name}</strong></td><td>{item.sku}</td><td>{money(item.priceCents)}</td><td>{money(item.costCents)}</td><td><span className={'pill ' + (item.stock <= item.minStock ? 'warning' : 'success')}>{number(item.stock)} un.</span></td><td>{number(item.minStock)} un.</td><td><button type="button" className="text-button" onClick={() => open(section, item)}>Editar</button></td></tr>)}
    </Table>
  );
  if (section === 'materials') return (
    <Table headings={['Filamento', 'Cor', 'Estoque', 'Mínimo', 'Ações']} empty={!rows.length && empty}>
      {rows.map((item) => <tr key={item.id}><td><strong>{item.name}</strong></td><td>{item.color || '—'}</td><td><span className={'pill ' + (item.stockGrams <= item.minStockGrams ? 'warning' : 'success')}>{number(item.stockGrams)} g</span></td><td>{number(item.minStockGrams)} g</td><td><button type="button" className="text-button" onClick={() => open(section, item)}>Editar</button></td></tr>)}
    </Table>
  );
  if (section === 'clients') return (
    <Table headings={['Cliente', 'E-mail', 'Telefone', 'Ações']} empty={!rows.length && empty}>
      {rows.map((item) => <tr key={item.id}><td><strong>{item.name}</strong></td><td>{item.email || '—'}</td><td>{item.phone || '—'}</td><td><div className="row-actions"><button type="button" className="text-button" onClick={() => open('clientHistory', item)}>Histórico</button><button type="button" className="text-button" onClick={() => open(section, item)}>Editar</button></div></td></tr>)}
    </Table>
  );
  if (section === 'expenses') return (
    <Table headings={['Data', 'Descrição', 'Categoria', 'Valor']} empty={!rows.length && empty}>
      {rows.map((item) => <tr key={item.id}><td>{dateLabel(item.date)}</td><td><strong>{item.description}</strong></td><td>{item.category}</td><td className="currency">{money(item.amountCents)}</td></tr>)}
    </Table>
  );
  return (
    <Table headings={['Data', 'Item', 'Tipo', 'Quantidade', 'Motivo']} empty={!rows.length && empty}>
      {rows.map((item) => <tr key={item.id}><td>{dateLabel(item.date)}</td><td><strong>{item.targetName}</strong></td><td>{item.target === 'product' ? 'Produto' : 'Filamento'}</td><td><span className={'pill ' + (item.quantity < 0 ? 'warning' : 'success')}>{item.quantity > 0 ? '+' : ''}{number(item.quantity)} {item.target === 'product' ? 'un.' : 'g'}</span></td><td>{item.reason}</td></tr>)}
    </Table>
  );
}

const labels = {
  sales: ['Histórico de vendas', 'Cliente ou produto', 'Nenhuma venda registrada.'],
  expenses: ['Despesas registradas', 'Descrição ou categoria', 'Nenhuma despesa registrada.'],
  products: ['Catálogo de produtos', 'Produto ou SKU', 'Nenhum produto cadastrado.'],
  materials: ['Estoque de filamentos', 'Nome ou cor', 'Nenhum filamento cadastrado.'],
  movements: ['Histórico de estoque', 'Item ou motivo', 'Nenhuma movimentação registrada.'],
  clients: ['Cadastro de clientes', 'Nome, telefone ou e-mail', 'Nenhum cliente cadastrado.'],
};

function comparison(value) {
  return value.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{Diacritic}/gu, '');
}

export function Directory({ section, data, open }) {
  const [query, setQuery] = useState('');
  const [month, setMonth] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const entries = data[section];
  const rows = entries.filter((item) => {
    if (month && !item.date?.startsWith(month)) return false;
    if (lowOnly && (item.stock ?? item.stockGrams) > (item.minStock ?? item.minStockGrams)) return false;
    const values = section === 'sales' ? [clientName(item, data.clients), ...item.items.map((line) => line.productName)]
      : [item.name, item.email, item.phone, item.sku, item.color, item.description, item.category, item.targetName, item.reason];
    const needle = query.trim();
    const phoneMatch = section === 'clients' && /\d/.test(needle) && /^[\d\s()+.-]+$/.test(needle) &&
      item.phone?.replace(/\D/g, '').includes(needle.replace(/\D/g, ''));
    return phoneMatch || values.some((value) => comparison(value || '').includes(comparison(needle)));
  }).sort((left, right) => left.date ? byDate(left, right) : left.name.localeCompare(right.name, 'pt-BR'));
  const [title, placeholder, defaultEmpty] = labels[section];
  const hasDate = ['sales', 'expenses', 'movements'].includes(section);
  const months = [...new Set(entries.map((item) => item.date?.slice(0, 7)).filter(Boolean))].sort().reverse();
  return (
    <section className="panel directory">
      <div className="panel-heading">
        <div><h2>{title}</h2><p>{rows.length} {rows.length === 1 ? 'registro' : 'registros'}</p></div>
        <div className="controls">
          <label className="sr-only" htmlFor="search">Buscar por {placeholder.toLowerCase()}</label>
          <input id="search" type="search" placeholder={placeholder} value={query} onChange={(event) => setQuery(event.target.value)} />
          {hasDate && <><label className="sr-only" htmlFor="directory-month">Período</label><select id="directory-month" value={month} onChange={(event) => setMonth(event.target.value)}><option value="">Todos os meses</option>{months.map((key) => <option key={key} value={key}>{monthLabel(key)}</option>)}</select></>}
          {['products', 'materials'].includes(section) && <label className="check"><input type="checkbox" checked={lowOnly} onChange={(event) => setLowOnly(event.target.checked)} /> Reposição</label>}
        </div>
      </div>
      <RecordTable data={data} section={section} rows={rows} open={open} empty={entries.length ? 'Nenhum resultado para os filtros.' : defaultEmpty} />
    </section>
  );
}
