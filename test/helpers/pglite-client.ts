import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';

const PRELUDE = `
  CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
  CREATE SCHEMA auth; CREATE SCHEMA storage;
  CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE,
    raw_user_meta_data jsonb DEFAULT '{}'::jsonb, raw_app_meta_data jsonb DEFAULT '{}'::jsonb,
    created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
  CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text, owner uuid, created_at timestamptz DEFAULT now());
  CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT string_to_array(regexp_replace(name, '/[^/]+$', ''), '/') $$;
  CREATE PUBLICATION supabase_realtime;
  CREATE SCHEMA IF NOT EXISTS realtime;
  CREATE TABLE IF NOT EXISTS realtime.messages (id bigserial PRIMARY KEY, topic text NOT NULL, extension text NOT NULL, payload jsonb, event text, private boolean DEFAULT true, inserted_at timestamptz DEFAULT now());
  ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;
  CREATE OR REPLACE FUNCTION realtime.send(payload jsonb, event text, topic text, private boolean DEFAULT true) RETURNS void LANGUAGE sql AS $$ INSERT INTO realtime.messages (topic, extension, payload, event, private) VALUES ($3, 'broadcast', $1, $2, $4) $$;
  CREATE OR REPLACE FUNCTION realtime.topic() RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('realtime.topic', true), '') $$;
  GRANT USAGE ON SCHEMA realtime TO anon, authenticated, service_role;
  GRANT SELECT ON realtime.messages TO authenticated, service_role;
  GRANT USAGE ON SCHEMA public, auth, storage TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
`;

/** A fresh in-memory database with the full current schema. */
export async function bootCleanInstall(): Promise<PGlite> {
  const db = new PGlite({ extensions: { pg_trgm, uuid_ossp } });
  await db.exec(PRELUDE);
  await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'supabase/schema_clean_install.sql'), 'utf8'));
  return db;
}

type Row = Record<string, unknown>;
type Result = { data: unknown; error: { code?: string; message: string } | null; count: number | null };

/** The part of the Supabase client the catalog actions use, on PGlite, with PostgREST's 1,000-row limit. */
export function pgliteClient(db: PGlite, userId?: string) {
  const failed = (error: unknown): Result => {
    const { code, message } = error as { code?: string; message: string };
    return { data: null, error: { code, message }, count: null };
  };
  return {
    auth: {
      getUser: async () => ({ data: { user: userId ? { id: userId, app_metadata: {} } : null }, error: null }),
      getClaims: async () => ({ data: userId ? { claims: { sub: userId, app_metadata: {} } } : null, error: null }),
    },
    async rpc(name: string, args: Row): Promise<Result> {
      const keys = Object.keys(args);
      try {
        const { rows } = await db.query<{ value: unknown }>(
          `SELECT public.${name}(${keys.map((key, i) => `${key} => $${i + 1}`).join(', ')}) AS value`,
          keys.map((key) => typeof args[key] === 'object' ? JSON.stringify(args[key]) : args[key]),
        );
        return { data: rows[0]?.value ?? null, error: null, count: null };
      } catch (error) {
        return failed(error);
      }
    },
    from(table: string) {
      const where: string[] = [];
      const params: unknown[] = [];
      const orders: string[] = [];
      let range: [number, number] = [0, 999];
      let single = false;
      const param = (value: unknown) => `$${params.push(value)}`;
      const run = async (): Promise<Result> => {
        const embed = table === 'book_copies' ? `, (SELECT to_jsonb(b) FROM public.books b WHERE b.id = t.book_id) AS books,
          (SELECT to_jsonb(l) FROM public.book_copy_lifecycle l WHERE l.copy_id = t.id) AS book_copy_lifecycle` : '';
        try {
          const { rows } = await db.query<Row>(`SELECT t.*${embed} FROM public.${table} t
            ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ${orders.length ? `ORDER BY ${orders.join(', ')}` : ''}
            OFFSET ${range[0]} LIMIT ${Math.min(range[1] - range[0] + 1, 1000)}`, params);
          return { data: single ? rows[0] ?? null : rows, error: null, count: rows.length };
        } catch (error) {
          return failed(error);
        }
      };
      const builder = {
        select: () => builder,
        eq: (column: string, value: unknown) => { where.push(`t.${column} = ${param(value)}`); return builder; },
        in: (column: string, values: unknown[]) => { where.push(`t.${column} = ANY(${param(values)})`); return builder; },
        not: (column: string, operator: string, value: string) => { where.push(`NOT t.${column} ${operator} ${param(value)}`); return builder; },
        order: (column: string, options?: { ascending?: boolean }) => { orders.push(`t.${column}${options?.ascending === false ? ' DESC' : ''}`); return builder; },
        range: (from: number, to: number) => { range = [from, to]; return builder; },
        single: () => { single = true; return builder; },
        maybeSingle: () => { single = true; return builder; },
        then: <T>(done: (value: Result) => T, fail?: (reason: unknown) => T) => run().then(done, fail),
      };
      return builder;
    },
  };
}
