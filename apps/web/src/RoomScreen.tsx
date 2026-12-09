import { useEffect, useRef, useState, type FormEvent } from 'react';
import { io } from 'socket.io-client';
import { api, sendCommand } from './api';
import { ActionList, Avatar, Dialog, ErrorBox, message } from './components';
import { MembersDialog } from './MembersDialog';
import { stageNames, stages, type Room, type User, type Card } from './types';

export function RoomScreen({ roomId, user, back }: { roomId: string; user: User; back: (teamId: string) => void }) {
  const [room, setRoom] = useState<Room | null>(null);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [connection, setConnection] = useState('Подключаемся…');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [dialog, setDialog] = useState(''); const [editing, setEditing] = useState<Card | null>(null);
  const [viewingMember, setViewingMember] = useState<string | null | false>(false);
  const [now, setNow] = useState(Date.now()); const refresh = useRef<() => void>(() => {});
  useEffect(() => {
    let active = true; let loading = false; let rerun = false;
    const abort = new AbortController(); setRoom(null); setError(''); setSelected([]); setDrafts({});
    const load = async () => {
      if (!active) return; if (loading) { rerun = true; return; } loading = true;
      try {
        const value = await api<Room>(`/rooms/${roomId}`, undefined, abort.signal);
        if (active) setRoom(previous => previous?.id === value.id && previous.version > value.version ? previous : value);
      } catch (e) { if (active) setError(message(e)); }
      finally { loading = false; if (rerun && active) { rerun = false; void load(); } }
    };
    refresh.current = () => { void load(); };
    const socket = io({ withCredentials: true, autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true });
    socket.on('connect', () => {
      socket.timeout(5000).emit('room:watch', roomId, (err: Error | null, ack: { ok: boolean; message?: string }) => {
        if (!active) return;
        if (err || !ack?.ok) { setConnection('Обновляем каждые 10 с'); if (ack?.message) setError(ack.message); }
        else { setConnection('В реальном времени'); socket.emit('room:heartbeat'); }
        void load();
      });
    });
    socket.on('room:changed', () => { void load(); });
    socket.on('disconnect', () => { if (active) setConnection('Переподключаемся…'); });
    socket.on('connect_error', () => { if (active) setConnection('Обновляем каждые 10 с'); });
    socket.connect(); void load();
    const polling = setInterval(() => { void load(); }, 10000);
    const heartbeat = setInterval(() => { if (socket.connected) socket.emit('room:heartbeat'); }, 30000);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => { active = false; abort.abort(); clearInterval(polling); clearInterval(heartbeat); clearInterval(clock); socket.disconnect(); };
  }, [roomId]);
  useEffect(() => { refresh.current(); }, [user.name, user.avatar]);
  async function perform(command: unknown) {
    setBusy(true); setError('');
    try { await sendCommand(roomId, command); refresh.current(); return true; }
    catch (e) { setError(message(e)); return false; } finally { setBusy(false); }
  }
  async function addCard(e: FormEvent, columnId: string) {
    e.preventDefault(); if (await perform({ type: 'add-card', columnId, text: drafts[columnId] ?? '' })) setDrafts(previous => ({ ...previous, [columnId]: '' }));
  }
  async function submitDialog(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const data = new FormData(e.currentTarget);
    let command: unknown;
    if (dialog === 'edit' && editing) command = { type: 'edit-card', cardId: editing.id, text: String(data.get('text')) };
    if (dialog === 'group') command = { type: 'group-cards', cardIds: selected, title: String(data.get('title')) };
    if (dialog === 'action') command = { type: 'add-action', text: String(data.get('text')), assigneeId: String(data.get('assignee')), dueDate: String(data.get('dueDate')), ...(editing ? { sourceCardId: editing.id } : {}) };
    if (command && await perform(command)) { setDialog(''); setEditing(null); setSelected([]); }
  }
  if (!room) return <div className="content"><ErrorBox error={error} />{!error && <p role="status">Открываем встречу…</p>}<button className="text-button" onClick={() => back(new URLSearchParams(location.hash.slice(1)).get('team') ?? '')}>← К команде</button></div>;
  const editable = room.stage === 'collection';
  const decisions = room.stage === 'discussion' || room.stage === 'decisions';
  const seconds = room.timerEndsAt ? Math.max(0, Math.ceil((room.timerEndsAt - now) / 1000)) : null;
  const nextStage = stages[stages.indexOf(room.stage) + 1];
  return <div className="room-content">
    {viewingMember !== false && <MembersDialog members={room.members} currentUserId={user.id} initialMemberId={viewingMember ?? undefined} close={() => setViewingMember(false)} />}
    <button className="text-button back-link" onClick={() => back(room.teamId)}>← Все ретроспективы</button>
    <div className="room-heading"><div><span className="eyebrow">{room.templateId === 'mad-sad-glad' ? 'MAD · SAD · GLAD' : 'START · STOP · CONTINUE'}</span><h1>{room.title}</h1><p className="lead"><button className="text-button participant-count" onClick={() => setViewingMember(null)}>Участников: {room.members.length}</button> · <span className="live-dot" /> {connection}</p></div><div className="participant-avatars" aria-label="Участники встречи">{room.members.slice(0, 7).map(member => <button className="participant-profile-button" aria-label={`Открыть профиль: ${member.name}`} onClick={() => setViewingMember(member.id)} key={member.id}><Avatar name={member.name} avatar={member.avatar} className={room.online.includes(member.id) ? 'online' : ''} title={member.name + (room.online.includes(member.id) ? ' · недавно в сети' : '')} /></button>)}{room.members.length > 7 && <button className="participant-profile-button" aria-label="Все участники встречи" onClick={() => setViewingMember(null)}><span className="avatar">+{room.members.length - 7}</span></button>}</div></div>
    <div className="stage-track" aria-label="Этапы ретроспективы">{stages.map((stage, index) => <div key={stage} className={room.stage === stage ? 'current' : stages.indexOf(room.stage) > index ? 'passed' : ''}><span>{stages.indexOf(room.stage) > index ? '✓' : index + 1}</span>{stageNames[stage]}</div>)}</div>
    <ErrorBox error={error} />
    <div className="meeting-toolbar"><div className="stage-instruction"><strong>{stageNames[room.stage]}</strong><p>{({ collection: 'Пока видны только ваши карточки. Авторство не показывается команде.', grouping: 'Все карточки раскрыты. Ведущий может объединить связанные идеи в группы.', voting: `Выберите важные карточки. Осталось голосов: ${room.votesRemaining} из ${room.voteLimit}. Итоги пока скрыты.`, discussion: 'Обсудите темы с наибольшим числом голосов и зафиксируйте следующий шаг.', decisions: 'Проверьте решения, ответственных и сроки. Эти задачи останутся с командой.', closed: 'Встреча завершена. Ответственные и ведущий могут обновлять статусы решений.' } as Record<string, string>)[room.stage]}</p></div><div className="button-row">
      {seconds !== null && <span className={'timer ' + (seconds === 0 ? 'timer-done' : '')} role="timer" aria-label="Оставшееся время">{Math.floor(seconds / 60).toString().padStart(2, '0')}:{(seconds % 60).toString().padStart(2, '0')}</span>}
      {room.isFacilitator && room.stage !== 'closed' && <><select aria-label="Установить таймер" value="" disabled={busy} onChange={e => void perform({ type: 'set-timer', seconds: Number(e.target.value) })}><option value="" disabled>Таймер</option><option value="60">1 минута</option><option value="180">3 минуты</option><option value="300">5 минут</option><option value="600">10 минут</option><option value="0">Остановить</option></select><button disabled={busy} className="button primary" onClick={() => setDialog('next')}>{nextStage === 'closed' ? 'Завершить встречу' : 'Далее: ' + stageNames[nextStage]}</button></>}
    </div></div>
    {editable && room.previousActions.length > 0 && <section className="panel"><h2>С прошлых встреч</h2><p className="subtle">Открытые договорённости команды. Обсудите прогресс перед новым сбором обратной связи.</p>{room.previousActions.map(action => <div key={action.id}><small className="subtle">{action.roomTitle}</small><ActionList actions={[action]} members={room.members} busy={busy} canEdit={() => action.canEdit} onChange={() => { setBusy(true); setError(''); void sendCommand(action.roomId, { type: 'set-action-status', actionId: action.id, status: 'done' }).then(() => refresh.current()).catch(e => setError(message(e))).finally(() => setBusy(false)); }} /></div>)}</section>}
    {editable && <section className="mood-check"><div><strong>Как прошёл спринт?</strong><small>Оценка настроения от 1 до 5. Среднее показывается только при 3+ ответах.</small></div><div className="mood-buttons">{[1, 2, 3, 4, 5].map(value => <button key={value} aria-label={`Настроение ${value} из 5`} aria-pressed={room.myMood === value} disabled={busy} className={room.myMood === value ? 'chosen' : ''} onClick={() => void perform({ type: 'mood', value })}><span aria-hidden="true">{['☹', '◔', '◉', '◕', '☺'][value - 1]}</span>{value}</button>)}</div></section>}
    {!editable && room.mood !== null && <div className="mood-summary">Настроение команды: <strong>{room.mood.toFixed(1)} / 5</strong><span>{room.moodResponses} ответов</span></div>}
    {room.isFacilitator && room.stage === 'grouping' && <div className="group-toolbar"><span>Выбрано карточек: {selected.length}. Выберите минимум две карточки без группы.</span><button className="button" disabled={busy || selected.length < 2} onClick={() => setDialog('group')}>Объединить в группу</button></div>}
    {room.stage !== 'decisions' && <div className="board">{room.columns.map((column, columnIndex) => {
      const cards = room.cards.filter(card => card.columnId === column.id).sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0));
      return <section className={'board-column tone-' + columnIndex} key={column.id}><div className="column-heading"><h2>{column.title}</h2><span>{cards.length}</span></div><div className="column-cards">{cards.map(card => <article className={'feedback-card ' + (selected.includes(card.id) ? 'card-selected' : '')} key={card.id}>
        {room.stage === 'grouping' && room.isFacilitator && !card.groupId && <label className="card-select"><input type="checkbox" aria-label={'Выбрать карточку: ' + card.text} checked={selected.includes(card.id)} onChange={e => setSelected(ids => e.target.checked ? [...ids, card.id] : ids.filter(id => id !== card.id))} />Выбрать</label>}
        {card.groupId && <span className="group-tag">{room.groups.find(group => group.id === card.groupId)?.title}</span>}
        <p>{card.text}</p><div className="card-footer"><span>{card.isOwn ? 'Ваша карточка' : 'Анонимно'}</span><div className="card-controls">
          {editable && card.isOwn && <><button className="icon-button" aria-label={'Редактировать: ' + card.text} disabled={busy} onClick={() => { setEditing(card); setDialog('edit'); }}>✎</button><button className="icon-button" aria-label={'Удалить: ' + card.text} disabled={busy} onClick={() => { setEditing(card); setDialog('delete'); }}>×</button></>}
          {room.stage === 'voting' && <button className={'vote-button ' + (card.voted ? 'voted' : '')} aria-pressed={card.voted} disabled={busy || (!card.voted && room.votesRemaining === 0)} onClick={() => void perform({ type: card.voted ? 'unvote' : 'vote', cardId: card.id })}>{card.voted ? '✓ Ваш голос' : '+ Голос'}</button>}
          {card.votes !== null && <span className="vote-count">● {card.votes}</span>}
        </div></div>{room.isFacilitator && decisions && <button className="text-button card-action" onClick={() => { setEditing(card); setDialog('action'); }}>+ Решение по карточке</button>}
      </article>)}</div>{editable && <form className="card-form" onSubmit={e => void addCard(e, column.id)}><label><span className="sr-only">Новая карточка: {column.title}</span><textarea value={drafts[column.id] ?? ''} maxLength={2000} required placeholder="Поделитесь мыслью…" onChange={e => setDrafts(values => ({ ...values, [column.id]: e.target.value }))} /></label><button className="button" disabled={busy || !(drafts[column.id] ?? '').trim()}>+ Добавить карточку</button></form>}{!cards.length && !editable && <p className="column-empty">В этой колонке нет карточек</p>}</section>;
    })}</div>}
    {(decisions || room.stage === 'closed') && <section className="panel decisions-panel"><div className="section-heading"><div><span className="eyebrow">СЛЕДУЮЩИЙ ШАГ</span><h2>О чём договорились</h2></div>{room.isFacilitator && decisions && <button className="button primary" onClick={() => { setEditing(null); setDialog('action'); }}>+ Добавить решение</button>}</div><ActionList actions={room.actions} members={room.members} busy={busy} canEdit={action => room.isFacilitator || action.assigneeId === user.id} onChange={action => void perform({ type: 'set-action-status', actionId: action.id, status: action.status === 'todo' ? 'done' : 'todo' })} /></section>}
    {dialog && <Dialog title={dialog === 'next' ? nextStage === 'closed' ? 'Завершить встречу?' : 'Перейти к следующему этапу?' : dialog === 'delete' ? 'Удалить карточку?' : dialog === 'edit' ? 'Изменить карточку' : dialog === 'group' ? 'Объединить идеи' : 'Новое решение'} close={() => { setDialog(''); setEditing(null); }}><ErrorBox error={error} />
      {dialog === 'next' ? <><p className="form-footnote">{room.stage === 'collection' ? 'Все карточки станут видны команде без указания авторов.' : nextStage === 'closed' ? 'Карточки и голоса больше нельзя будет изменять. Статусы решений останутся доступны.' : 'Текущий этап завершится. Вернуться к нему в MVP нельзя.'}</p><button className="button primary full" disabled={busy} onClick={() => void perform({ type: 'next-stage' }).then(ok => { if (ok) { setDialog(''); setSelected([]); } })}>{nextStage === 'closed' ? 'Завершить' : 'Перейти: ' + stageNames[nextStage]}</button></> : dialog === 'delete' ? <><p className="form-footnote">Карточка будет удалена. Это действие нельзя отменить.</p><button className="button danger full" disabled={busy} onClick={() => void perform({ type: 'delete-card', cardId: editing?.id }).then(ok => { if (ok) setDialog(''); })}>Удалить карточку</button></> : <form onSubmit={submitDialog}>
        {dialog === 'group' ? <label>Название группы<input autoFocus name="title" required maxLength={120} placeholder="Например, код-ревью" /></label> : <label>{dialog === 'edit' ? 'Текст карточки' : 'Что сделаем'}<textarea autoFocus name="text" required maxLength={2000} defaultValue={dialog === 'edit' ? editing?.text : ''} placeholder={dialog === 'action' ? 'Конкретный шаг, который можно проверить' : ''} /></label>}
        {dialog === 'action' && <><label>Ответственный<select name="assignee" required defaultValue=""><option value="" disabled>Выберите участника</option>{room.members.map(member => <option value={member.id} key={member.id}>{member.name}</option>)}</select></label><label>Срок<input name="dueDate" type="date" required defaultValue={new Date(Date.now() + 7 * 86400000).toLocaleDateString('sv-SE')} /></label></>}
        <button disabled={busy} className="button primary full">{busy ? 'Сохраняем…' : 'Сохранить'}</button>
      </form>}
    </Dialog>}
  </div>;
}
