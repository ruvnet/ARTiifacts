// The Daily board, on the site only (terds.ruv.io): everyone's best game of the day's stage.
//
// A row is a replay code, the same kind the Codes sheet hands out: the day, the score it claims and every throw.
// Nothing a row says is believed. The game plays the throws back on a spare physics core and shows a row as
// confirmed only if the stage is won with exactly that score (main.js does the playing, confirmRows below keeps the
// order and the time). The server (deploy/daily.js) only checks that a code is well formed.
//
// No names and no accounts. A device makes a random key the first time it posts and keeps it; the server knows it
// by a hash of that key, and the board shows a made-up name worked out from the hash.
// An artifact inside Claude has no network of its own, so there is no board there: createBoard gives null.
import { unpackReplay } from './share/replay-code.js';

export const BOARD_KEY = 'angry-terds-board-key';
/** Rows the sheet shows. */
export const BOARD_ROWS = 10;

const FIRST = ['Brave', 'Bold', 'Sneaky', 'Mighty', 'Muddy', 'Loud', 'Swift', 'Wild', 'Lucky', 'Grumpy', 'Jolly', 'Rowdy',
  'Sly', 'Plucky', 'Cheeky', 'Dizzy', 'Fuzzy', 'Zesty', 'Stormy', 'Sunny', 'Witty', 'Nimble', 'Bouncy', 'Mellow'];
const SECOND = ['Monkey', 'Llama', 'Raccoon', 'Boar', 'Gecko', 'Parrot', 'Otter', 'Badger', 'Toad', 'Goat', 'Mole', 'Crab'];
const WHO = /^[0-9a-f]{20}$/, KEY = /^[0-9a-f]{32}$/;

/** The name a player goes by: made from the hash, so it is the same on every device and says nothing about anyone. */
export function nameOf(who) {
  const n = parseInt(String(who).slice(0, 8), 16) || 0;
  return `${FIRST[n % FIRST.length]} ${SECOND[Math.floor(n / FIRST.length) % SECOND.length]} ${10 + (Math.floor(n / (FIRST.length * SECOND.length)) % 90)}`;
}

/** The hash the server keeps a key under (deploy/daily.js works out the same). */
export async function whoOf(key) {
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('terds-board:' + key));
  return Array.from(new Uint8Array(sum), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 20);
}

/**
 * The rows of a day as the server sent them, made safe to handle: only well-formed codes of a won-looking Daily game
 * of that very day, one per player, best first. Each is { who, name, score, stars, tape, code, state: 'wait' }.
 * The score is the code's own claim, still to be checked.
 */
export function rowsFrom(data, day) {
  const seen = new Set(), rows = [];
  for (const r of Array.isArray(data?.rows) ? data.rows.slice(0, 60) : []) {
    if (!r || typeof r.who !== 'string' || !WHO.test(r.who) || seen.has(r.who) || typeof r.code !== 'string') continue;
    const replay = unpackReplay(r.code);
    if (!replay || replay.ref.daily !== day || replay.score < 1 || !replay.tape.length) continue;
    seen.add(r.who);
    rows.push({ who: r.who, name: nameOf(r.who), score: replay.score, stars: replay.stars, tape: replay.tape, code: r.code, state: 'wait' });
  }
  return rows.sort((a, b) => b.score - a.score);
}

/**
 * The rows with this device's own game put among them: the server answers a board from memory for a few seconds, so
 * right after a post its answer may not hold the row yet, or still hold the row as it was before it was bettered.
 * `mine` is { who, code }. The game is checked like any other row before it counts.
 */
export function withMine(rows, mine, day) {
  const [own] = mine ? rowsFrom({ rows: [mine] }, day) : [];
  if (!own || rows.some((r) => r.who === own.who && r.score >= own.score)) return rows;
  return [...rows.filter((r) => r.who !== own.who), own].sort((a, b) => b.score - a.score);
}

/**
 * True if two lists of throws are the same throw for throw. A row holds up only if playing it back makes exactly
 * the throws it lists: a game that is over before its last throw, or that lists a tap that never did anything, is
 * somebody's game dressed up as another.
 */
export const sameThrows = (a, b) => a.length === b.length && a.every((s, i) => s.f === b[i].f && s.k === b[i].k && s.a === b[i].a && s.p === b[i].p && s.t === b[i].t);

/** Why the board could not do what was asked: 'offline', 'slow', 'full', 'down', 'taken', 'rules' or 'refused'. */
export class BoardError extends Error {
  constructor(kind) { super('board: ' + kind); this.kind = kind; }
}
const WORDS = {
  offline: 'The board needs a connection. Your score is safe on this device.',
  slow: 'Too many posts from this network just now. Try again in a minute.',
  full: 'Today\'s board is full. Your score is safe on this device.',
  down: 'The board is having a rest. Try again later.',
  taken: 'Those very throws are on the board already.',
  rules: 'This copy of the game and the board are not of the same release. Load the page again.',
  refused: 'The board did not take that game.',
};
/** What to say about an error from the board. */
export const boardWords = (error) => WORDS[error && error.kind] || WORDS.down;

/**
 * The board of the site. `site` is globalThis.terdSite (absent inside Claude), `sim` the fingerprint of this build's
 * rules. Returns null where there is no board.
 */
export function createBoard(site, { sim, url = './api/daily', ask = globalThis.fetch && globalThis.fetch.bind(globalThis), storage = globalThis.localStorage, bytes = (n) => crypto.getRandomValues(new Uint8Array(n)) } = {}) {
  if (!site || !ask || !/^[0-9a-f]{8}$/.test(sim || '')) return null;
  let key = null, who = null;
  const stored = () => { try { const v = storage.getItem(BOARD_KEY); return KEY.test(v || '') ? v : null; } catch (e) { return null; } };
  /** This device's key. Made at the first post and kept; in memory only where storage is closed. */
  const myKey = (make) => {
    key ??= stored();
    if (!key && make) {
      key = Array.from(bytes(16), (b) => b.toString(16).padStart(2, '0')).join('');
      try { storage.setItem(BOARD_KEY, key); } catch (e) { /* this visit only */ }
    }
    return key;
  };
  async function call(to, init) {
    let res;
    try { res = await ask(to, { cache: 'no-store', ...init }); } catch (e) { throw new BoardError('offline'); }
    let data = null;
    try { data = await res.json(); } catch (e) { /* not the board's answer */ }
    if (res.ok && data && data.ok === true) return data;
    const why = data && typeof data.why === 'string' ? data.why : '';
    throw new BoardError(res.status === 429 ? 'slow' : why === 'full' ? 'full' : res.status >= 500 || !data ? 'down' : why === 'taken' || why === 'rules' ? why : 'refused');
  }
  return {
    sim,
    /** Who this device is on the board, or null if it has never posted. */
    async me() { const k = myKey(false); who ??= k ? await whoOf(k) : null; return who; },
    /** The day's rows, best first, unchecked. Throws a BoardError. */
    async load(day) { return rowsFrom(await call(`${url}?day=${day | 0}&sim=${sim}`), day); },
    /** Posts a game by its code. Returns { who, best }: this device's name on the board and its row's best score now. Throws a BoardError. */
    async post(code) {
      const k = myKey(true);
      const data = await call(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: k, sim, code }) });
      if (!WHO.test(data.who || '') || !Number.isInteger(data.best)) throw new BoardError('down');
      who = data.who;
      return { who: data.who, best: data.best };
    },
  };
}

/**
 * Confirms rows best first, one per turn, so that the page never stands still for long. `holds(row)` plays a row's
 * throws back and says whether its score is true; `known` remembers the answers by code. A row that holds becomes
 * 'ok'; one that does not is taken out. It stops when the first `want` rows left are all confirmed, when `budget`
 * milliseconds of playing are used up (what is still unchecked is then taken out too), or when stop() is called.
 * `show({ rows, dropped, unchecked, done })` is called after every change. Returns { stop }.
 */
export function confirmRows(rows, { holds, show, known = new Map(), want = BOARD_ROWS, budget = 3000, later = (fn) => setTimeout(fn, 0), now = () => performance.now() }) {
  let list = rows.slice(), dropped = 0, unchecked = 0, spent = 0, stopped = false;
  const tell = (done) => show({ rows: list.slice(0, want), dropped, unchecked, done });
  const turn = () => {
    if (stopped) return;
    const next = list.slice(0, want).find((r) => r.state === 'wait');
    if (!next) { tell(true); return; }
    if (spent >= budget) {                                                 // out of time: what was not checked is not shown
      unchecked = list.filter((r) => r.state === 'wait').length;
      list = list.filter((r) => r.state === 'ok');
      tell(true);
      return;
    }
    let good = known.get(next.code);
    if (good === undefined) {
      const t0 = now();
      try { good = !!holds(next); } catch (e) { good = false; }
      spent += now() - t0;
      known.set(next.code, good);
    }
    if (good) next.state = 'ok'; else { list = list.filter((r) => r !== next); dropped += 1; }
    tell(false);
    later(turn);
  };
  tell(false);
  later(turn);
  return { stop() { stopped = true; } };
}
