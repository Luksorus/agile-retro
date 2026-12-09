import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

type Template = { id: string; title: string; columns: { id: string; title: string }[] };

function App() {
  const [status, setStatus] = useState('Проверяем соединение…');
  const [templates, setTemplates] = useState<Template[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      try {
        const [health, formats] = await Promise.all([
          fetch('/api/health', { signal: abort.signal }),
          fetch('/api/templates', { signal: abort.signal }),
        ]);
        if (!health.ok || !formats.ok) throw new Error('Сервер вернул ошибку');
        const check = await health.json();
        if (check.status !== 'ok') throw new Error('Сервер пока не готов');
        setTemplates(await formats.json()); setStatus('API подключён');
      } catch (e) {
        if (abort.signal.aborted) return;
        setStatus('Нет соединения с API');
        setError(e instanceof Error ? e.message : 'Не удалось загрузить данные');
      }
    }
    void load(); return () => abort.abort();
  }, []);
  return <div className="shell">
    <aside className="sidebar">
      <a className="brand" href="/" aria-label="Ретро — главная"><span className="brand-icon">р</span>ретро<span className="brand-dot">.</span></a>
      <div className="workspace"><div className="workspace-icon">К</div><div><strong>Пространство команды</strong><small>Технологическая практика</small></div></div>
      <nav aria-label="Основное меню"><a href="#formats" className="nav-item active">▦ <span>Ретроспективы</span></a><span className="nav-item muted">✓ <span>Решения команды</span><small>скоро</small></span><span className="nav-item muted">↗ <span>Аналитика</span><small>скоро</small></span></nav>
      <div className="sidebar-bottom"><span className="mini-label">ПЕРВЫЙ ЭТАП</span><p>Основа проекта готова к проверке. Комнаты и аккаунты появятся на следующем этапе.</p></div>
    </aside>
    <main>
      <header className="topbar"><span>Рабочее пространство / <strong>Ретроспективы</strong></span><span className="connection"><i className={error ? 'offline' : ''} />{status}</span></header>
      <div className="content">
        <div className="page-heading"><div><span className="eyebrow">РАСТЁМ ВМЕСТЕ, СПРИНТ ЗА СПРИНТОМ</span><h1>Хорошая команда<br />начинается с диалога.</h1><p className="lead">Собирайте обратную связь, обсуждайте главное<br className="desktop-break" /> и превращайте идеи в конкретные решения.</p></div><div className="hero-art" aria-hidden="true"><div className="paper paper-one"><span>Что получилось?</span><b>Делимся опытом ↗</b></div><div className="paper paper-two"><span>Что улучшим?</span><b>Одна команда.<br />Общий следующий шаг.</b></div><span className="art-star">✳</span></div></div>
        <section className="notice" aria-label="Состояние разработки"><span className="notice-icon">i</span><div><strong>Подготавливаем первую ретроспективу</strong><p>Сейчас проверяем запуск интерфейса и связь с сервером. Создание встреч пока недоступно.</p></div><span className="tag">Этап 1 из 5</span></section>
        {error && <div role="alert" className="error"><strong>Не удалось подключиться к серверу.</strong> Убедитесь, что команда npm run dev продолжает работать. {error}</div>}
        <section id="formats"><div className="section-heading"><div><h2>С чего начнём разговор?</h2><p>Два формата для первого запуска.</p></div><span className="subtle">Шаблоны с сервера</span></div>
          <div className="template-grid">{templates.map((template, index) => <article className="template" key={template.id}><div className={`template-preview preview-${index}`} aria-hidden="true">{template.columns.map((column, i) => <div key={column.id} className={`preview-column column-${i}`}><span>{column.title}</span><div /><div /></div>)}</div><div className="template-body"><span className="mini-label">{index === 0 ? 'ПРОЦЕССЫ И ПРИВЫЧКИ' : 'ЭМОЦИИ И ОПЫТ'}</span><h3>{template.title}</h3><p>{index === 0 ? 'Что стоит начать, от чего отказаться и что сохранить в следующем спринте.' : 'Что раздражает, что огорчает и что радует команду по итогам спринта.'}</p><div className="template-footer"><span>3 колонки</span><span>Анонимные карточки</span></div></div></article>)}</div>
          {!templates.length && !error && <p className="subtle" role="status">Загружаем форматы…</p>}
        </section>
        <footer className="page-footer"><span>Обратная связь → обсуждение → действия</span><span>Ретро / 2026</span></footer>
      </div>
    </main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
