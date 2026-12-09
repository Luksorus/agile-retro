import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ActionItem, Member } from './types';

export const message = (error: unknown) => error instanceof Error ? error.message : 'Не удалось выполнить действие';
export function Avatar({ name, avatar, className = '', title }: { name: string; avatar?: string | null; className?: string; title?: string }) {
  return <span className={'avatar ' + className} title={title ?? name}>{avatar ? <img src={avatar} alt="" /> : name.slice(0, 1)}</span>;
}
export function PasswordField({ name = 'password', label = 'Пароль', autoComplete = 'current-password', disabled = false }: { name?: string; label?: string; autoComplete?: string; disabled?: boolean }) {
  const [visible, setVisible] = useState(false);
  const id = 'auth-' + name;
  return <div className="password-field"><label htmlFor={id}>{label}</label><div className="password-control"><input id={id} name={name} type={visible ? 'text' : 'password'} required minLength={12} maxLength={128} autoComplete={autoComplete} disabled={disabled} placeholder={name === 'passwordConfirmation' ? 'Повторите пароль' : 'Не менее 12 символов'} /><button type="button" className="password-toggle" aria-label={`${visible ? 'Скрыть' : 'Показать'} ${name === 'passwordConfirmation' ? 'повторный пароль' : 'пароль'}`} aria-pressed={visible} disabled={disabled} onClick={() => setVisible(value => !value)}><svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" fill="none" stroke="currentColor" strokeWidth="1.7" /><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="1.7" />{visible && <path d="m4 3 16 18" stroke="currentColor" strokeWidth="1.7" />}</svg></button></div></div>;
}
export function Dialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current!; dialog.showModal(); return () => { if (dialog.open) dialog.close(); }; }, []);
  return <dialog ref={ref} className="dialog" aria-label={title} onCancel={e => { e.preventDefault(); close(); }}>
    <div className="dialog-heading"><h2>{title}</h2><button className="icon-button" aria-label="Закрыть окно" onClick={close}>×</button></div>{children}
  </dialog>;
}
export function ErrorBox({ error }: { error: string }) { return error ? <div role="alert" className="error">{error}</div> : null; }
export function ActionList({ actions, members, canEdit, onChange, busy = false }: { actions: ActionItem[]; members: Member[]; canEdit: (a: ActionItem) => boolean; onChange: (a: ActionItem) => void; busy?: boolean }) {
  return actions.length ? <div className="action-list">{actions.map(action => {
    const overdue = action.status === 'todo' && action.dueDate < new Date().toLocaleDateString('sv-SE');
    return <article className={'action-row ' + (action.status === 'done' ? 'completed' : '')} key={action.id}>
      <input type="checkbox" aria-label={`Выполнено: ${action.text}`} checked={action.status === 'done'} disabled={!canEdit(action) || busy} onChange={() => onChange(action)} />
      <div><p>{action.text}</p><small>{members.find(m => m.id === action.assigneeId)?.name ?? 'Участник'} · <span className={overdue ? 'overdue' : ''}>{new Date(action.dueDate + 'T12:00:00').toLocaleDateString('ru-RU')}{overdue ? ' · просрочено' : ''}</span></small></div>
      <span className={'status ' + (action.status === 'done' ? 'status-done' : '')}>{action.status === 'done' ? 'Выполнено' : 'В работе'}</span>
    </article>;
  })}</div> : <div className="empty compact"><h3>Пока нет решений</h3><p>Зафиксируйте следующий шаг команды после обсуждения карточек.</p></div>;
}
