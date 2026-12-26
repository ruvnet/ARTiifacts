// A stand-in for a Cloudflare D1 binding, over a real SQLite database in memory (node:sqlite), for the tests of the
// Daily board. Only what deploy/daily.js uses: prepare().bind().first() / all() / run(), batch() and exec().
import { DatabaseSync } from 'node:sqlite';

export function d1(schema = '') {
  const db = new DatabaseSync(':memory:');
  if (schema) db.exec(schema);
  const binding = {
    /** The database itself, for a test that wants to look or to plant a row. */
    raw: db,
    /** Set to an Error to make every statement fail with it, as a database that is down would. */
    down: null,
    /** Milliseconds every statement takes to answer, to let two posts overlap as they can on a network. */
    lag: 0,
    prepare(sql) {
      let args = [];
      const now = (how) => { if (binding.down) throw binding.down; return how(db.prepare(sql)); };
      const later = async (how) => { if (binding.lag) await new Promise((r) => setTimeout(r, binding.lag)); return now(how); };
      const write = (s) => { const r = s.run(...args); return { success: true, meta: { changes: Number(r.changes) } }; };
      const stmt = {
        bind(...values) { args = values; return stmt; },
        first: () => later((s) => s.get(...args) ?? null),
        all: () => later((s) => ({ success: true, results: s.all(...args) })),
        run: () => later(write),
        /** For batch(): the statement run at once, inside the batch's transaction. */
        runNow: () => now(write),
      };
      return stmt;
    },
    /** As D1 does it: the statements in one transaction, all or none. */
    async batch(statements) {
      if (binding.lag) await new Promise((r) => setTimeout(r, binding.lag));
      if (binding.down) throw binding.down;
      db.exec('BEGIN');
      try { const out = statements.map((s) => s.runNow()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    async exec(sql) { if (binding.down) throw binding.down; db.exec(sql); },
  };
  return binding;
}
