// A stand-in for a Cloudflare D1 binding, over a real SQLite database in memory (node:sqlite), for the tests of the
// Daily board. Only what deploy/daily.js uses: prepare().bind().first() / all() / run(), and exec() for the schema.
import { DatabaseSync } from 'node:sqlite';

export function d1(schema = '') {
  const db = new DatabaseSync(':memory:');
  if (schema) db.exec(schema);
  const binding = {
    /** The database itself, for a test that wants to look or to plant a row. */
    raw: db,
    /** Set to an Error to make every statement fail with it, as a database that is down would. */
    down: null,
    prepare(sql) {
      let args = [];
      const run = (how) => { if (binding.down) throw binding.down; return how(db.prepare(sql)); };
      const stmt = {
        bind(...values) { args = values; return stmt; },
        async first() { return run((s) => s.get(...args) ?? null); },
        async all() { return run((s) => ({ success: true, results: s.all(...args) })); },
        async run() { return run((s) => { const r = s.run(...args); return { success: true, meta: { changes: Number(r.changes) } }; }); },
      };
      return stmt;
    },
    async exec(sql) { if (binding.down) throw binding.down; db.exec(sql); },
  };
  return binding;
}
