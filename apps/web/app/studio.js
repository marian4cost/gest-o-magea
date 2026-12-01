'use client';

import { useEffect, useRef, useState } from 'react';
import { api, byDate, today } from './data';
import { Dashboard, Directory } from './views';
import { Editor } from './editor';

const sections = [
  { id: 'dashboard', title: 'Visão geral', icon: '◫' },
  { id: 'sales', title: 'Vendas', icon: '▤', action: 'Nova venda' },
  { id: 'expenses', title: 'Despesas', icon: '◴', action: 'Nova despesa' },
  { id: 'products', title: 'Produtos', icon: '◈', action: 'Novo produto' },
  { id: 'materials', title: 'Filamentos', icon: '◎', action: 'Novo filamento' },
  { id: 'movements', title: 'Movimentações', icon: '⇄', action: 'Movimentar estoque' },
  { id: 'clients', title: 'Clientes', icon: '♙', action: 'Novo cliente' },
];

function Brand() {
  return (
    <div className="brand">
      <div className="brand-mark" aria-hidden="true"><span>M</span></div>
      <div><strong>MAGEA</strong><small>Estúdio de impressão 3D</small></div>
    </div>
  );
}

function Login({ onLogin }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function login(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    const data = new FormData(event.currentTarget);
    try {
      await onLogin({ email: data.get('email').trim(), password: data.get('password') });
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <section className="login-brand">
        <Brand />
        <div className="login-intro"><h1>Gestão do<br/>estúdio 3D<span>.</span></h1><p>Acompanhe as vendas, as finanças e o estoque do MAGEA.</p></div>
        <div className="login-art" aria-hidden="true"><i/><i/><i/><i/><i/></div>
      </section>
      <section className="login-access">
        <form onSubmit={login} className="login-form">
          <h2>Acesse sua conta</h2>
          <label>E-mail<input name="email" type="email" autoComplete="username" required /></label>
          <label>Senha<input name="password" type="password" autoComplete="current-password" required /></label>
          {error && <p className="error" role="alert">{error}</p>}
          <button type="submit" className="primary" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
        </form>
      </section>
    </main>
  );
}

export default function Studio() {
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [loadError, setLoadError] = useState('');
  const [section, setSection] = useState('dashboard');
  const [editor, setEditor] = useState(null);
  const [notice, setNotice] = useState('');
  const [month, setMonth] = useState('');
  const workspaceRequest = useRef(0);

  function resetSession() {
    workspaceRequest.current += 1;
    setData(null);
    setEditor(null);
    setNotice('');
    setLoadError('');
    setSection('dashboard');
    setStatus('login');
  }

  async function load({ preserveEditor = false } = {}) {
    const request = ++workspaceRequest.current;
    try {
      const workspace = await api('/workspace');
      if (request !== workspaceRequest.current) return;
      setData(workspace);
      setStatus('ready');
    } catch (error) {
      if (request !== workspaceRequest.current) return;
      if (error.status === 401) {
        resetSession();
        return;
      }
      if (!preserveEditor) {
        setLoadError(error.message);
        setStatus('error');
      }
    }
  }

  useEffect(() => {
    setMonth(today().slice(0, 7));
    load();
  }, []);

  async function login(details) {
    await api('/auth/login', { method: 'POST', payload: details });
    await load();
  }

  async function logout() {
    try {
      await api('/auth/logout', { method: 'POST' });
      resetSession();
    } catch (error) {
      setNotice(error.message);
    }
  }

  async function save(path, method, payload, message) {
    try {
      await api(path, { method, payload });
    } catch (error) {
      if (error.status === 401) {
        resetSession();
        return;
      }
      if (error.status === 409 && (path === '/sales' || path === '/movements')) {
        await load({ preserveEditor: true });
      }
      throw error;
    }
    setEditor(null);
    setNotice(message);
    await load();
  }

  function navigate(next) {
    setSection(next);
    setNotice('');
  }

  if (status === 'login') return <Login onLogin={login} />;
  if (status === 'loading' || status === 'error') {
    return (
      <main className="startup">
        <Brand />
        {status === 'loading' ? <p role="status">Carregando o estúdio…</p> : (
          <><p role="alert">{loadError}</p><button type="button" className="primary" onClick={load}>Tentar novamente</button></>
        )}
      </main>
    );
  }

  const active = sections.find((item) => item.id === section);
  const open = (kind, record) => setEditor({ kind, record });
  const recent = [...data.sales].sort(byDate).slice(0, 5);

  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand />
        <nav aria-label="Menu principal">
          {sections.map((item) => (
            <button key={item.id} type="button" className={section === item.id ? 'selected' : ''} aria-current={section === item.id ? 'page' : undefined} onClick={() => navigate(item.id)}>
              <span className="nav-icon" aria-hidden="true">{item.icon}</span>{item.title}
            </button>
          ))}
        </nav>
        <button className="sign-out" type="button" onClick={logout}><span aria-hidden="true">↪</span> Sair</button>
      </aside>
      <main className="workspace">
        <header className="workspace-header">
          <div><div className="breadcrumb">Gestão do estúdio <span>/</span> {active.title}</div><h1>{active.title}</h1></div>
          <button className="primary" type="button" onClick={() => open(section === 'dashboard' ? 'sales' : section)}>
            <span aria-hidden="true">+</span> {active.action || 'Nova venda'}
          </button>
        </header>
        {notice && <div className="notice" role="status">{notice}<button type="button" aria-label="Fechar mensagem" onClick={() => setNotice('')}>×</button></div>}
        {section === 'dashboard' ? (
          <Dashboard data={data} month={month} onMonth={setMonth} recent={recent} navigate={navigate} open={open} />
        ) : (
          <Directory key={section} section={section} data={data} open={open} />
        )}
      </main>
      {editor && <Editor key={editor.kind + (editor.record?.id || '')} editor={editor} data={data} close={() => setEditor(null)} save={save} />}
    </div>
  );
}
