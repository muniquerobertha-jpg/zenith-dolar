/**
 * Banco de dados próprio (SQLite embutido no Node, módulo `node:sqlite`).
 * Valores monetários são gravados como TEXT decimal para não perder precisão.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const MIGRATIONS = [
  // v1
  `CREATE TABLE IF NOT EXISTS ptax_rates (
     date        TEXT PRIMARY KEY,       -- AAAA-MM-DD
     buy         TEXT NOT NULL,          -- cotação de compra (R$)
     sell        TEXT NOT NULL,          -- cotação de venda (R$)
     quoted_at   TEXT NOT NULL,          -- data/hora divulgada pelo BCB
     fetched_at  TEXT NOT NULL           -- quando buscamos
   );
   CREATE TABLE IF NOT EXISTS conversions (
     id           INTEGER PRIMARY KEY AUTOINCREMENT,
     created_at   TEXT NOT NULL,
     direction    TEXT NOT NULL CHECK (direction IN ('USD_BRL','BRL_USD')),
     amount       TEXT NOT NULL,
     result       TEXT NOT NULL,
     rate         TEXT NOT NULL,
     rate_source  TEXT NOT NULL CHECK (rate_source IN ('ptax','manual','market','estimate')),
     rate_date    TEXT,
     note         TEXT
   );
   CREATE INDEX IF NOT EXISTS idx_conversions_created ON conversions(created_at DESC);`,
];

export function openDatabase(file = ':memory:') {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  migrate(db);
  return db;
}

function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)');
  const row = db.prepare('SELECT version FROM schema_version').get();
  let version = row ? row.version : 0;
  if (!row) db.prepare('INSERT INTO schema_version (version) VALUES (0)').run();
  while (version < MIGRATIONS.length) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[version]);
      version += 1;
      db.prepare('UPDATE schema_version SET version = ?').run(version);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

/** Repositório de cotações PTAX (cache local). */
export function createRatesRepo(db) {
  const upsert = db.prepare(`INSERT INTO ptax_rates (date, buy, sell, quoted_at, fetched_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(date) DO UPDATE SET buy=excluded.buy, sell=excluded.sell, quoted_at=excluded.quoted_at, fetched_at=excluded.fetched_at`);
  const latest = db.prepare('SELECT * FROM ptax_rates ORDER BY date DESC LIMIT 1');
  const range = db.prepare('SELECT * FROM ptax_rates WHERE date BETWEEN ? AND ? ORDER BY date ASC');
  const map = (r) => r && { date: r.date, buy: r.buy, sell: r.sell, quotedAt: r.quoted_at, fetchedAt: r.fetched_at };
  return {
    upsertMany(rows) {
      db.exec('BEGIN');
      try {
        for (const r of rows) upsert.run(r.date, r.buy, r.sell, r.quotedAt, r.fetchedAt);
        db.exec('COMMIT');
      } catch (err) { db.exec('ROLLBACK'); throw err; }
    },
    latest: () => map(latest.get()),
    range: (start, end) => range.all(start, end).map(map),
  };
}

/** Repositório do histórico de conversões. */
export function createConversionsRepo(db) {
  const insert = db.prepare(`INSERT INTO conversions (created_at, direction, amount, result, rate, rate_source, rate_date, note)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const byId = db.prepare('SELECT * FROM conversions WHERE id = ?');
  const list = db.prepare('SELECT * FROM conversions ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?');
  const count = db.prepare('SELECT COUNT(*) AS n FROM conversions');
  const del = db.prepare('DELETE FROM conversions WHERE id = ?');
  const delAll = db.prepare('DELETE FROM conversions');
  const map = (r) => r && {
    id: Number(r.id), createdAt: r.created_at, direction: r.direction, amount: r.amount, result: r.result,
    rate: r.rate, rateSource: r.rate_source, rateDate: r.rate_date, note: r.note,
  };
  return {
    create(c) {
      const info = insert.run(c.createdAt, c.direction, c.amount, c.result, c.rate, c.rateSource, c.rateDate ?? null, c.note ?? null);
      return map(byId.get(info.lastInsertRowid));
    },
    list: (limit = 50, offset = 0) => list.all(limit, offset).map(map),
    count: () => Number(count.get().n),
    delete: (id) => Number(del.run(id).changes) > 0,
    deleteAll: () => Number(delAll.run().changes),
  };
}
