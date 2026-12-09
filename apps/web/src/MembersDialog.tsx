import { useState } from 'react';
import { Avatar, Dialog } from './components';
import type { Member } from './types';

export function MembersDialog({ members, currentUserId, initialMemberId, close }: {
  members: Member[]; currentUserId: string; initialMemberId?: string; close: () => void;
}) {
  const [selectedId, setSelectedId] = useState(initialMemberId ?? null);
  const selected = members.find(member => member.id === selectedId);
  return <Dialog title={selected ? 'Профиль участника' : 'Участники команды'} close={close}>
    {selected ? <><button className="text-button member-back" onClick={() => setSelectedId(null)}>← Все участники</button><section className="member-profile"><Avatar name={selected.name} avatar={selected.avatar} className="member-profile-avatar" /><h3>{selected.name}</h3><span className="role-badge">{selected.role === 'facilitator' ? 'Ведущий' : 'Участник'}{selected.id === currentUserId ? ' · Вы' : ''}</span><div className="member-bio"><h4>О себе</h4>{selected.bio ? <p>{selected.bio}</p> : <p className="subtle">Пользователь пока не добавил информацию о себе.</p>}</div></section></>
      : <><p className="form-footnote">Участников: {members.length}. Выберите человека, чтобы посмотреть профиль.</p><div className="member-list">{members.map(member => <button className="member-row member-row-button" key={member.id} aria-label={`Открыть профиль: ${member.name}`} onClick={() => setSelectedId(member.id)}><Avatar name={member.name} avatar={member.avatar} /><strong>{member.name}{member.id === currentUserId && <small>Вы</small>}</strong><span className="role-badge">{member.role === 'facilitator' ? 'Ведущий' : 'Участник'}</span><span className="member-row-arrow" aria-hidden="true">↗</span></button>)}</div></>}
  </Dialog>;
}
