import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Pool, type PoolClient } from 'pg';
import { createClient } from 'redis';
import { settings } from './config.js';

const schema = `
CREATE TABLE IF NOT EXISTS schema_migrations (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS users (
 id uuid PRIMARY KEY, email text UNIQUE NOT NULL, name text NOT NULL, password_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS teams (
 id uuid PRIMARY KEY, name text NOT NULL, owner_id uuid NOT NULL REFERENCES users(id),
 invite_hash text UNIQUE, invite_expires_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS team_members (
 team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 role text NOT NULL CHECK(role IN ('facilitator','participant')),
 PRIMARY KEY(team_id,user_id)
);
CREATE TABLE IF NOT EXISTS rooms (
 id uuid PRIMARY KEY, team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
 state jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rooms_team_created ON rooms(team_id, created_at DESC);
CREATE INDEX IF NOT EXISTS memberships_user ON team_members(user_id);
CREATE TABLE IF NOT EXISTS room_commands (
 room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
 actor_id uuid NOT NULL REFERENCES users(id), command_id uuid NOT NULL, payload_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(room_id,actor_id,command_id)
);
INSERT INTO schema_migrations(version) VALUES(1) ON CONFLICT DO NOTHING;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar text;
INSERT INTO schema_migrations(version) VALUES(2) ON CONFLICT DO NOTHING;
ALTER TABLE users ADD COLUMN IF NOT EXISTS bio text NOT NULL DEFAULT '';
INSERT INTO schema_migrations(version) VALUES(3) ON CONFLICT DO NOTHING;
`;

@Injectable()
export class Infrastructure implements OnModuleInit, OnModuleDestroy {
  readonly db = new Pool({ connectionString: settings.databaseUrl, max: 12, connectionTimeoutMillis: 5000, statement_timeout: 10000 });
  readonly redis = createClient({ url: settings.redisUrl, socket: { connectTimeout: 5000, reconnectStrategy: retries => retries < 3 ? 250 : false } });
  constructor() {
    this.redis.on('error', () => console.error('Redis connection error'));
    this.db.on('error', () => console.error('PostgreSQL connection error'));
  }
  async onModuleInit() {
    if (!settings.databaseUrl) throw new Error('DATABASE_URL is required');
    await this.redis.connect();
    await this.transaction(async client => {
      await client.query('SELECT pg_advisory_xact_lock(76188421)');
      await client.query(schema);
    });
  }
  async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.db.connect();
    try { await client.query('BEGIN'); const result = await work(client); await client.query('COMMIT'); return result; }
    catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }
  async onModuleDestroy() {
    await Promise.all([this.db.end(), this.redis.isOpen ? this.redis.quit() : Promise.resolve()]);
  }
}
