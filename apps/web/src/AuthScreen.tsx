import { useRef, useState, type FormEvent, type ChangeEvent } from 'react';
import { api, setCsrf } from './api';
import { Avatar, ErrorBox, PasswordField, message } from './components';
import { Brand } from './Brand';
import { prepareAvatar } from './avatar';
import type { Session } from './types';

export function AuthScreen({ onSession, invitation }: { onSession: (s: Session) => void; invitation: boolean }) {
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [avatar, setAvatar] = useState<string | null>(null); const [avatarBusy, setAvatarBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null); const uploadRevision = useRef(0);
  async function pickAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; if (!file) return;
    const revision = ++uploadRevision.current; setAvatarBusy(true); setError('');
    try { const image = await prepareAvatar(file); if (revision === uploadRevision.current) setAvatar(image); }
    catch (e) { if (revision === uploadRevision.current) setError(message(e)); }
    finally { if (revision === uploadRevision.current) setAvatarBusy(false); }
  }
  function removeAvatar() { uploadRevision.current++; setAvatar(null); setAvatarBusy(false); if (fileInput.current) fileInput.current.value = ''; }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = new FormData(event.currentTarget); setError('');
    const password = String(data.get('password'));
    const passwordConfirmation = String(data.get('passwordConfirmation'));
    if (register && password !== passwordConfirmation) { setError('Пароли не совпадают'); return; }
    if (avatarBusy) return;
    setBusy(true);
    try {
      const body = { email: String(data.get('email')), password,
        ...(register ? { name: String(data.get('name')), passwordConfirmation, avatar } : {}) };
      const session = await api<Session>(register ? '/auth/register' : '/auth/login', body);
      setCsrf(session.csrf); onSession(session);
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  return <div className="auth-page"><section className="auth-story"><Brand href="/" /><span className="eyebrow">РАСТЁМ ВМЕСТЕ, СПРИНТ ЗА СПРИНТОМ</span><h1>Хорошая команда<br />начинается с диалога.</h1><p>Одна встреча. Честная обратная связь.<br />Понятный следующий шаг.</p><div className="auth-cards" aria-hidden="true"><div className="paper paper-one"><span>Что получилось?</span><b>Делимся опытом ↗</b></div><div className="paper paper-two"><span>Что улучшим?</span><b>Превращаем идеи<br />в решения.</b></div></div><small>Карточки анонимны для команды.<br />Решения остаются с вами между встречами.</small></section><section className="auth-panel"><div className="auth-form"><span className="mini-label">ВАШЕ РАБОЧЕЕ ПРОСТРАНСТВО</span><h2>{register ? 'Начнём знакомство' : 'С возвращением'}</h2><p>{invitation ? 'Войдите или зарегистрируйтесь, чтобы принять приглашение.' : 'Обсудите главное и договоритесь о следующем шаге.'}</p><div className="segmented"><button disabled={busy} onClick={() => { setRegister(false); setError(''); }} className={!register ? 'selected' : ''}>Вход</button><button disabled={busy} onClick={() => { setRegister(true); setError(''); }} className={register ? 'selected' : ''}>Регистрация</button></div><ErrorBox error={error} /><form onSubmit={submit}>
      {register && <><div className="avatar-upload"><Avatar name="A" avatar={avatar} className="avatar-preview" /><div><label className="avatar-file-label" htmlFor="avatar-file">Аватар <span>необязательно</span></label><input ref={fileInput} id="avatar-file" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event => void pickAvatar(event)} /><small>{avatarBusy ? 'Подготавливаем изображение…' : 'PNG, JPEG или WebP · до 5 МБ'}</small>{avatar && <button className="text-button" type="button" disabled={busy} onClick={removeAvatar}>Убрать аватар</button>}</div></div><label>Имя<input name="name" autoComplete="name" required maxLength={80} disabled={busy} placeholder="Как к вам обращаться" /></label></>}
      <label>Email<input name="email" type="email" required maxLength={254} autoComplete="email" disabled={busy} placeholder="you@example.com" /></label>
      <PasswordField key={register ? 'new-password' : 'login-password'} autoComplete={register ? 'new-password' : 'current-password'} disabled={busy} />
      {register && <PasswordField name="passwordConfirmation" label="Повторите пароль" autoComplete="new-password" disabled={busy} />}
      <button className="button primary full" disabled={busy || avatarBusy}>{busy ? 'Подождите…' : register ? 'Создать аккаунт' : 'Войти в пространство'}</button>
    </form><p className="form-footnote">Используйте отдельный пароль для учебного приложения. Email служит логином; письма не отправляются.</p></div></section></div>;
}
