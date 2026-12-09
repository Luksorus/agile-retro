import { useState, type FormEvent } from 'react';
import { api, setCsrf } from './api';
import { ErrorBox, message } from './components';
import type { Session } from './types';

export function AuthScreen({ onSession, invitation }: { onSession: (s: Session) => void; invitation: boolean }) {
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = new FormData(event.currentTarget); setBusy(true); setError('');
    try {
      const body = { email: String(data.get('email')), password: String(data.get('password')), ...(register ? { name: String(data.get('name')) } : {}) };
      const session = await api<Session>(register ? '/auth/register' : '/auth/login', body);
      setCsrf(session.csrf); onSession(session);
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  return <div className="auth-page"><section className="auth-story"><a href="/" className="brand"><span className="brand-icon">р</span>ретро<span className="brand-dot">.</span></a><span className="eyebrow">РАСТЁМ ВМЕСТЕ, СПРИНТ ЗА СПРИНТОМ</span><h1>Хорошая команда<br />начинается с диалога.</h1><p>Одна встреча. Честная обратная связь.<br />Понятный следующий шаг.</p><div className="auth-cards" aria-hidden="true"><div className="paper paper-one"><span>Что получилось?</span><b>Делимся опытом ↗</b></div><div className="paper paper-two"><span>Что улучшим?</span><b>Превращаем идеи<br />в решения.</b></div></div><small>Карточки анонимны для команды.<br />Решения остаются с вами между встречами.</small></section><section className="auth-panel"><div className="auth-form"><span className="mini-label">ВАШЕ РАБОЧЕЕ ПРОСТРАНСТВО</span><h2>{register ? 'Начнём знакомство' : 'С возвращением'}</h2><p>{invitation ? 'Войдите или зарегистрируйтесь, чтобы принять приглашение.' : 'Обсудите главное и договоритесь о следующем шаге.'}</p><div className="segmented"><button onClick={() => { setRegister(false); setError(''); }} className={!register ? 'selected' : ''}>Вход</button><button onClick={() => { setRegister(true); setError(''); }} className={register ? 'selected' : ''}>Регистрация</button></div><ErrorBox error={error} /><form onSubmit={submit}>
      {register && <label>Имя<input name="name" autoComplete="name" required maxLength={80} placeholder="Как к вам обращаться" /></label>}
      <label>Email<input name="email" type="email" required maxLength={254} autoComplete="email" placeholder="you@example.com" /></label>
      <label>Пароль<input name="password" type="password" required minLength={12} maxLength={128} autoComplete={register ? 'new-password' : 'current-password'} placeholder="Не менее 12 символов" /></label>
      <button className="button primary full" disabled={busy}>{busy ? 'Подождите…' : register ? 'Создать аккаунт' : 'Войти в пространство'}</button>
    </form><p className="form-footnote">Используйте отдельный пароль для учебного приложения. Email служит логином; письма не отправляются.</p></div></section></div>;
}
