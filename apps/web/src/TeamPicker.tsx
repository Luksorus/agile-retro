import type { Team } from './types';

export function TeamPicker({ teams, loading, create, select }: { teams: Team[]; loading: boolean; create: () => void; select: (id: string) => void }) {
  return <section className="team-picker"><span className="eyebrow">ВАШЕ ПРОСТРАНСТВО AERA</span><h1>С какой командой работаем?</h1><p className="lead">Выберите существующую команду или создайте новую.<br />Здесь начинаются ваши ретроспективы.</p>
    {loading ? <p role="status" className="subtle">Загружаем команды…</p> : <div className="team-picker-grid">
      {teams.map(team => <button key={team.id} className="team-choice" onClick={() => select(team.id)}><span className="team-choice-icon">{team.name.slice(0, 1)}</span><strong>{team.name}</strong><span>{team.role === 'facilitator' ? 'Ведущий команды' : 'Участник команды'}</span><span className="team-choice-arrow" aria-hidden="true">↗</span></button>)}
      <button className="team-choice create-team-choice" onClick={create}><span className="team-choice-icon" aria-hidden="true">+</span><strong>Создать команду</strong><span>Пригласите коллег и начните встречу</span></button>
    </div>}
    {!loading && teams.length === 0 && <p className="team-picker-hint">Есть приглашение от коллеги? Откройте его ссылку, чтобы присоединиться к команде.</p>}
  </section>;
}
