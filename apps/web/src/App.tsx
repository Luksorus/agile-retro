import { useEffect, useState, type FormEvent } from 'react';
import { api, setCsrf, navigate, sendCommand } from './api';
import { AuthScreen } from './AuthScreen';
import { Dashboard } from './Dashboard';
import { RoomScreen } from './RoomScreen';
import { Dialog, ErrorBox, message } from './components';
import type { Session, Team, Dashboard as Data, ActionItem } from './types';

export function App() {
  const [session, setSession] = useState<Session | null>();
  const [route, setRoute] = useState(() => new URLSearchParams(location.hash.slice(1)));
  const [teams, setTeams] = useState<Team[]>([]); const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(''); const [template, setTemplate] = useState('start-stop-continue');
  const [invite, setInvite] = useState(''); const [copied, setCopied] = useState(false); const [revision, setRevision] = useState(0);
  const teamId = route.get('team'); const roomId = route.get('room'); const joinToken = route.get('join'); const tab = route.get('tab') ?? 'retros';
  useEffect(() => {
    const change = () => { setRoute(new URLSearchParams(location.hash.slice(1))); setError(''); };
    const expired = () => { setSession(null); setCsrf(''); setData(null); setTeams([]); };
    window.addEventListener('hashchange', change); window.addEventListener('session-expired', expired);
    api<Session>('/auth/me').then(s => { setSession(s); setCsrf(s.csrf); }).catch(() => setSession(null));
    return () => { window.removeEventListener('hashchange', change); window.removeEventListener('session-expired', expired); };
  }, []);
  useEffect(() => {
    if (!session) return; let live = true;
    api<Team[]>('/teams').then(list => {
      if (!live) return; setTeams(list);
      if (!teamId && !roomId && !joinToken && list[0]) navigate({ team: list[0].id });
    }).catch(e => { if (live) setError(message(e)); });
    return () => { live = false; };
  }, [session, revision, teamId, roomId, joinToken]);
  useEffect(() => {
    if (!session || !teamId || roomId) return;
    const abort = new AbortController(); setData(null);
    const load = () => api<Data>(`/teams/${teamId}`, undefined, abort.signal).then(setData).catch(e => { if (!abort.signal.aborted) setError(message(e)); });
    void load(); const interval = setInterval(load, 15000);
    return () => { abort.abort(); clearInterval(interval); };
  }, [session, teamId, roomId, revision]);
  async function run(work: () => Promise<void>) {
    setBusy(true); setError(''); try { await work(); } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  function close() { setDialog(''); setInvite(''); setCopied(false); }
  async function newTeam(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const name = String(new FormData(e.currentTarget).get('name'));
    await run(async () => { const team = await api<Team>('/teams', { name }); close(); setRevision(v => v + 1); navigate({ team: team.id }); });
  }
  async function newRoom(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const title = String(new FormData(e.currentTarget).get('title'));
    await run(async () => { const room = await api<{ id: string }>(`/teams/${teamId}/rooms`, { title, templateId: template }); close(); navigate({ team: teamId!, room: room.id }); });
  }
  async function invitation() {
    await run(async () => {
      const { token } = await api<{ token: string }>(`/teams/${teamId}/invite`, {});
      setInvite(location.origin + '/#join=' + token); setCopied(false); setDialog('invite');
    });
  }
  async function changeAction(action: ActionItem & { roomId: string }) {
    await run(async () => { await sendCommand(action.roomId, { type: 'set-action-status', actionId: action.id, status: action.status === 'done' ? 'todo' : 'done' }); setRevision(v => v + 1); });
  }
  if (session === undefined) return <div className="loading-screen" role="status">Открываем пространство…</div>;
  if (!session) return <AuthScreen invitation={!!joinToken} onSession={setSession} />;
  return <div className={'shell ' + (roomId ? 'room-shell' : '')}>
    <aside className="sidebar"><a href="#" className="brand"><span className="brand-icon">р</span>ретро<span className="brand-dot">.</span></a><div className="workspace-select"><label htmlFor="team-select">ВАША КОМАНДА</label><select id="team-select" value={teamId ?? ''} onChange={e => navigate({ team: e.target.value })}><option value="" disabled>Выберите команду</option>{teams.map(t => <option value={t.id} key={t.id}>{t.name}</option>)}</select><button className="text-button" onClick={() => setDialog('team')}>+ Новая команда</button></div><nav aria-label="Основное меню">{[['retros', '▦', 'Ретроспективы'], ['actions', '✓', 'Решения команды'], ['analytics', '↗', 'Аналитика']].map(([key, icon, title]) => <button className={'nav-item ' + (tab === key && !roomId ? 'active' : '')} disabled={!teamId} key={key} onClick={() => navigate({ team: teamId!, tab: key })}>{icon}<span>{title}</span></button>)}</nav><div className="sidebar-bottom"><span className="mini-label">ОДНА КОМАНДА. ОБЩИЙ ШАГ.</span><p>Карточки анонимны для коллег. За решениями стоят ответственные.</p></div><div className="profile"><div className="avatar">{session.user.name.slice(0, 1)}</div><div><strong>{session.user.name}</strong><small>{session.user.email}</small></div><button className="icon-button" aria-label="Выйти из аккаунта" title="Выйти" onClick={() => void run(async () => { await api('/auth/logout', {}); setSession(null); setCsrf(''); setTeams([]); setData(null); })}>↪</button></div></aside>
    <main><header className="topbar"><span>{teams.find(t => t.id === teamId)?.name ?? 'Рабочее пространство'} / <strong>{roomId ? 'Встреча' : tab === 'actions' ? 'Решения' : tab === 'analytics' ? 'Аналитика' : 'Ретроспективы'}</strong></span><div className="mobile-controls"><button className="text-button" onClick={() => navigate(teamId ? { team: teamId } : {})}>Команда</button><button className="text-button" onClick={() => void run(async () => { await api('/auth/logout', {}); setSession(null); setCsrf(''); })}>Выйти</button></div><span className="topbar-account">{session.user.name}</span></header>
      <div className="mobile-navigation"><select aria-label="Команда на мобильном" value={teamId ?? ''} onChange={e => navigate({ team: e.target.value })}><option value="" disabled>Команда</option>{teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select><button className="text-button" aria-label="Создать команду на мобильном" onClick={() => setDialog('team')}>+</button>{teamId && <><button className="text-button" onClick={() => navigate({ team: teamId, tab: 'actions' })}>Решения</button><button className="text-button" onClick={() => navigate({ team: teamId, tab: 'analytics' })}>Аналитика</button></>}</div>
      {roomId ? <RoomScreen roomId={roomId} user={session.user} back={id => navigate({ team: id })} /> : <div className="content"><ErrorBox error={error} />
        {joinToken ? <div className="empty"><span className="eyebrow">ПРИГЛАШЕНИЕ</span><h1>Присоединиться к команде?</h1><p>Вы получите доступ к её встречам, карточкам и решениям.</p><button disabled={busy} className="button primary" onClick={() => void run(async () => { const result = await api<{ teamId: string }>('/teams/join', { token: joinToken }); setRevision(v => v + 1); navigate({ team: result.teamId }); })}>Принять приглашение</button><button className="text-button" onClick={() => navigate({})}>Отменить</button></div> : !teamId ? <div className="empty welcome"><span className="eyebrow">ВАШ ПЕРВЫЙ ШАГ</span><h1>Добро пожаловать, {session.user.name}.</h1><p>Создайте команду или откройте ссылку-приглашение от коллеги.</p><button className="button primary" onClick={() => setDialog('team')}>+ Создать команду</button></div> : data ? <Dashboard data={data} tab={tab} busy={busy} create={id => { setTemplate(id ?? 'start-stop-continue'); setDialog('room'); }} open={id => navigate({ team: teamId, room: id })} invite={() => void invitation()} change={a => void changeAction(a)} /> : !error && <p role="status" className="subtle">Загружаем команду…</p>}
        <footer className="page-footer"><span>Обратная связь → обсуждение → действия</span><span>Ретро / 2026</span></footer></div>}
    </main>
    {dialog && <Dialog title={dialog === 'team' ? 'Новая команда' : dialog === 'room' ? 'Новая ретроспектива' : 'Приглашение в команду'} close={close}><ErrorBox error={error} />
      {dialog === 'team' && <form onSubmit={newTeam}><label>Название команды<input autoFocus name="name" required maxLength={100} placeholder="Например, команда Ocean" /></label><p className="form-footnote">Вы станете ведущим команды и сможете создавать встречи и приглашать участников.</p><button disabled={busy} className="button primary full">Создать команду</button></form>}
      {dialog === 'room' && <form onSubmit={newRoom}><label>Название встречи<input autoFocus name="title" required maxLength={120} placeholder="Ретроспектива спринта 1" /></label><label>Формат<select value={template} onChange={e => setTemplate(e.target.value)}><option value="start-stop-continue">Start · Stop · Continue</option><option value="mad-sad-glad">Mad · Sad · Glad</option></select></label><p className="form-footnote">Сначала участники увидят только свои карточки. Вы раскроете их на следующем этапе.</p><button disabled={busy} className="button primary full">Открыть встречу</button></form>}
      {dialog === 'invite' && <><p className="form-footnote">Ссылка действует 7 дней. Поделитесь ею с коллегами: для входа в команду им потребуется аккаунт. Создание новой ссылки отменит предыдущую.</p><label>Ссылка-приглашение<input readOnly value={invite} onFocus={e => e.target.select()} /></label><button className="button primary full" onClick={() => { void navigator.clipboard.writeText(invite).then(() => setCopied(true)).catch(() => setError('Выделите ссылку и скопируйте вручную')); }}>{copied ? 'Ссылка скопирована' : 'Скопировать ссылку'}</button></>}
    </Dialog>}
  </div>;
}
