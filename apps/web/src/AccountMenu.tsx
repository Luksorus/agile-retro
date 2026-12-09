import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { api } from './api';
import { prepareAvatar } from './avatar';
import { Avatar, Dialog, ErrorBox, message } from './components';
import { applyTheme, savedTheme, type Theme } from './theme';
import type { User } from './types';

export function AccountMenu({ user, updated, logout, busy }: { user: User; updated: (user: User) => void; logout: () => void; busy: boolean }) {
  const [open, setOpen] = useState(false); const [dialog, setDialog] = useState<'profile' | 'settings' | null>(null);
  const [theme, setTheme] = useState<Theme>(savedTheme);
  const container = useRef<HTMLDivElement>(null); const trigger = useRef<HTMLButtonElement>(null); const mobileTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    container.current?.querySelector<HTMLButtonElement>('.account-popover button')?.focus();
    const outside = (event: PointerEvent) => { if (!container.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);
  function show(value: 'profile' | 'settings') { setOpen(false); setDialog(value); }
  function close() { setDialog(null); (window.matchMedia('(max-width:760px)').matches ? mobileTrigger : trigger).current?.focus(); }
  return <>
    <div className="account-control" ref={container} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false); }}>
      <div className="profile"><button ref={trigger} className="profile-trigger" aria-label="Профиль и настройки" aria-expanded={open} aria-controls="account-popover" onClick={() => setOpen(value => !value)}><Avatar name={user.name} avatar={user.avatar} /><span><strong>{user.name}</strong><small>{user.email}</small></span><span className="profile-chevron" aria-hidden="true">⌃</span></button><button className="icon-button" disabled={busy} aria-label="Выйти из аккаунта" title="Выйти" onClick={logout}>↪</button></div>
      {open && <div id="account-popover" className="account-popover" aria-label="Меню аккаунта"><div className="account-popover-caption">Ваш аккаунт</div><button onClick={() => show('profile')}><span aria-hidden="true">◯</span><span>Мой профиль<small>Имя, фото и информация о себе</small></span></button><button onClick={() => show('settings')}><span aria-hidden="true">⚙</span><span>Настройки<small>Оформление приложения</small></span></button></div>}
    </div>
    {createPortal(<><button ref={mobileTrigger} className="mobile-account-button" onClick={() => show('profile')} aria-label="Открыть профиль"><Avatar name={user.name} avatar={user.avatar} /></button>
    {dialog === 'profile' && <Dialog title="Мой профиль" close={close}><ProfileEditor user={user} saved={value => { updated(value); close(); }} /><button className="text-button profile-settings-link" onClick={() => setDialog('settings')}>Настройки оформления</button></Dialog>}
    {dialog === 'settings' && <Dialog title="Настройки" close={close}><div className="settings-section"><h3>Оформление</h3><p className="subtle">Выберите тему приложения. Изменения применяются сразу и сохраняются в этом браузере.</p><div className="theme-options" role="radiogroup" aria-label="Тема приложения">{(['light', 'dark'] as const).map(value => <label key={value} className={'theme-option ' + (theme === value ? 'chosen' : '')}><input type="radio" name="theme" value={value} checked={theme === value} onChange={() => { applyTheme(value); setTheme(value); }} /><span className={'theme-preview theme-preview-' + value} aria-hidden="true"><i /><b /><em /></span><span>{value === 'light' ? 'Светлая' : 'Тёмная'}</span></label>)}</div></div><button className="button full" onClick={() => setDialog('profile')}>Открыть профиль</button></Dialog>}
    </>, document.body)}
  </>;
}

function ProfileEditor({ user, saved }: { user: User; saved: (user: User) => void }) {
  const [name, setName] = useState(user.name); const [bio, setBio] = useState(user.bio ?? '');
  const [avatar, setAvatar] = useState(user.avatar ?? null); const [error, setError] = useState('');
  const [busy, setBusy] = useState(false); const [uploading, setUploading] = useState(false);
  const input = useRef<HTMLInputElement>(null); const revision = useRef(0);
  useEffect(() => () => { revision.current++; }, []);
  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; if (!file) return;
    const current = ++revision.current; setUploading(true); setError('');
    try { const image = await prepareAvatar(file); if (current === revision.current) setAvatar(image); }
    catch (e) { if (current === revision.current) setError(message(e)); }
    finally { if (current === revision.current) setUploading(false); }
  }
  function remove() { revision.current++; setAvatar(null); setUploading(false); if (input.current) input.current.value = ''; }
  async function submit(event: FormEvent) {
    event.preventDefault(); if (uploading || busy) return; setBusy(true); setError('');
    try { const result = await api<{ user: User }>('/auth/profile', { name, bio, avatar }); saved(result.user); }
    catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  return <form className="profile-form" onSubmit={submit}><ErrorBox error={error} /><div className="avatar-upload"><Avatar name={name || user.name} avatar={avatar} className="avatar-preview" /><div><label className="avatar-file-label" htmlFor="profile-avatar">Фото профиля</label><input ref={input} id="profile-avatar" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event => void pick(event)} /><small>{uploading ? 'Подготавливаем изображение…' : 'PNG, JPEG или WebP · до 5 МБ'}</small>{avatar && <button className="text-button" type="button" disabled={busy} onClick={remove}>Убрать аватар</button>}</div></div><label>Имя<input name="name" autoComplete="name" required maxLength={80} value={name} onChange={event => setName(event.target.value)} disabled={busy} /></label><label>Email<input type="email" value={user.email} readOnly /><small className="subtle" aria-hidden="true">Используется для входа в аккаунт</small></label><label>О себе<textarea name="bio" rows={4} maxLength={500} placeholder="Ваша роль в команде, интересы или несколько слов о себе" value={bio} onChange={event => setBio(event.target.value)} disabled={busy} /><small className="field-counter" aria-hidden="true">{bio.length} / 500</small></label><button disabled={busy || uploading || !name.trim()} className="button primary full">{busy ? 'Сохраняем…' : 'Сохранить профиль'}</button></form>;
}
