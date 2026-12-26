// Angry Terds entry point: boots the Rust/WASM core and the renderer, wires screens, runs the loop.
// The wall clock is read only here (frame pacing and quality tier); everything below runs on the sim clock.
import { loadCore } from './sim/core.js';
import { DT } from './sim/constants.js';
import { createRenderer, applyTier, renderInfo } from './render/boot.js';
import { createAudio } from './audio.js';
import { SOUNDTRACK } from './soundtrack.js';
import { LEVELS, PAGE, PAGE_NAMES, STAGES, TWISTS, WORLD_NAMES } from './levels/levels.js';
import { HEARTS, afterStage, dailyStage, dayNumber, endlessStage, streakOn } from './levels/endless.js';
import { needs } from './levels/needs.js';
import { Game } from './game.js';
import { CameraRig } from './camera.js';
import { createUI } from './ui/ui.js';
import { bindInput } from './input.js';
import { loadSave, packSave, recordOf, storeSave } from './save.js';
import { firstUnbeaten, isOpen, mapSelection, nextUp } from './rules.js';
import { ART, createTitleScene } from './render/art.js';
import { titleLayout } from './rules.js';
import { preloadImages, hasImages, tex } from './render/textures.js';
import { createEditor } from './ui/editor.js';
import { loadShop, storeShop } from './shop.js';
import { nameOf, packLevel, problems as buildProblems, proofFrom, proven, standing, starsFor, tallest, toLevel, unpackLevel } from './levels/custom.js';
import { packReplay, unpackReplay } from './share/replay-code.js';
import { runTape, validTape } from './sim/replay.js';
import { replay as playShots, rngOf, solveInSlices, stability, thresholds } from './sim/solver.js';
import { askForLevel, gone, sampler, sorry } from './ask.js';
import { askCoach, lineFor, outcome, think } from './coach.js';
import { askDecree, decreeStage, fair, kept, playerRecord, ruleLine, terms } from './decree.js';
import { createOffline, offlineWords } from './offline.js';
import { createBoard, confirmRows, boardWords, withMine, sameThrows } from './board.js';
import { SIM } from 'terd-sim';
import { MADE } from 'terd-made';

const TEST = !!globalThis.__TERD_TEST__;
const KEY_AIM = { ArrowUp: [0.035, 0], ArrowDown: [-0.035, 0], ArrowRight: [0, 0.03], ArrowLeft: [0, -0.03] };
// what is on: a level (its place in the list and its version) or a stage of Endless or the Daily one
const app = { screen: 'title', kind: 'level', level: -1, mode: 0, stage: null, tier: 1, backend: '', selected: 0, mapMode: 0 };
let offline = null;                                                              // offline play, on the site only
/** The Daily board, on the site only: the way to its server, the sheet that is open, what was played back (by code), a core to play on. */
let board = null, boardView = null, bench3 = null;
const confirmed = new Map();
const IDS = LEVELS.map((l) => l.id);
const PAGES = PAGE_NAMES.map((name, p) => ({ name, world: LEVELS[p * PAGE].world, levels: Array.from({ length: PAGE }, (_, k) => p * PAGE + k) }));
let core, renderer, rig, game, ui, save, title = null;
// the Workshop: the build on the bench, its editor, the way to ask Claude (null where there is none), a call under way
let editor = null, shop = null, sample = null, asking = null;
/** The Royal Decree: the question to Claude that is under way, and the decree that is ready to be played. */
let decreeing = null, decree = null;
/** The Coach: the think or the question to Claude that is under way, and what he last advised. */
let coaching = null, advice = null;
/** A second world of the physics for checks that take seconds: what is on screen stays as it is meanwhile. */
let bench2 = null;
/** How long the game tries to beat a level of Claude's before it says it could not. */
const SOLVE_MS = 9000;
// the game that was just played or watched: what the result sheet can show again or turn into a code
let lastGame = null;
const audio = createAudio({ pack: SOUNDTRACK });
const appEl = document.getElementById('app');
const stageEl = document.getElementById('stage');

const loader = globalThis.terdBoot;

// Pictures come in groups: 'start' (title, terds, effects), one per world, one per thrower and a few for set pieces
// (levels/needs.js). A group is ready once its pictures are here and decoded; asking twice costs nothing.
const groups = new Map(), warmed = new Set();
function readyGroup(name, low = false) {
  if (!groups.has(name)) {
    const work = loader.load(name, low).then(() => preloadImages(loader.names(name)));
    work.catch(() => groups.delete(name));
    groups.set(name, work);
  }
  return groups.get(name);
}
const readyAll = (names, low = false) => Promise.all(names.map((name) => readyGroup(name, low)));
const isHere = (names) => names.every((name) => hasImages(loader.names(name)));
const nextFrame = () => new Promise((done) => (TEST ? done() : requestAnimationFrame(() => done())));

function persist() { storeSave(save, IDS); }
const today = () => dayNumber(new Date());

function setTier(tier) {
  app.tier = Math.max(0, Math.min(2, tier));
  applyTier(renderer, app.tier, rig.w, rig.h);
  game.setTier(app.tier);
}

function resize() {
  const w = appEl.clientWidth || innerWidth, h = appEl.clientHeight || innerHeight;
  rig.resize(w, h);
  applyTier(renderer, app.tier, w, h);
  ui.layout(w, h);
  const place = titleLayout(w, h);
  if (title) title.resize(w, h, place);
  // the painting only fills the view on upright screens; anywhere else the page shows its still picture
  app.titleLive = !!title && !place.wide;
  ui.setTitleLive(app.titleLive);
  if (app.screen === 'build' && editor) frameBench();                             // the panels moved: so does the stage between them
}

// One picture of whatever is on screen. The title draws its own living painting; the map is drawn by the page.
function draw() {
  if (game.mode !== 'menu') renderer.render(game.scene, rig.camera);
  else if (app.screen === 'title' && app.titleLive) renderer.render(title.scene, title.camera);
}

// ---------------------------------------------------------------- starting a stage
/** What the sign at the top calls it. */
const labelOf = ({ kind, mode, level, mine }) => (kind === 'endless' ? 'STAGE ' + save.endless.run.n : kind === 'daily' ? 'DAILY' : kind === 'custom' ? (mine ? 'TEST' : 'CUSTOM') : kind === 'watch' ? 'REPLAY' : kind === 'decree' ? 'DECREE'
  : `${['LEVEL', 'REMIX', 'TWIST'][mode]} ${level + 1}`);

// A stage may have to wait for its pictures. The loading window covers that wait, and the first frames of a group,
// when the renderer sees its pictures for the first time.
let entering = 0;
function startStage(stage, about) {
  const names = needs(stage), ticket = ++entering;
  const enter = () => { Object.assign(app, { level: -1, mode: 0 }, about, { stage }); enterStage(); };
  const warm = () => { for (const name of names) warmed.add(name); };
  if (TEST || (isHere(names) && names.every((name) => warmed.has(name)))) { warm(); enter(); return; }
  const label = labelOf(about);
  loader.open(label[0] + label.slice(1).toLowerCase(), stage.hint || stage.name, names);
  (async () => {
    try {
      await readyAll(names);
      if (ticket !== entering) return;
      loader.ready(0.5);
      await nextFrame();                                  // let the full bar be seen before the heavy work
      enter();
      for (let k = 0; k < 2; k++) { draw(); await nextFrame(); }
      warm(); loader.ready(1); loader.close();
    } catch (e) {
      console.warn('Level pictures did not arrive: ' + ((e && e.message) || e));
      if (ticket === entering) loader.stuck('The pipes are blocked. Check your connection.', () => startStage(stage, about));
    }
  })();
}
function startLevel(i, mode = 0) {
  i = Math.max(0, Math.min(LEVELS.length - 1, i));
  startStage(STAGES[mode][i], { kind: 'level', level: i, mode });
}
/** Goes on with the run that was left, or begins a new one. */
function startEndless() {
  if (!save.endless.run) { save.endless.run = { seed: (Date.now() / 1000) | 0, n: 1, hearts: HEARTS, score: 0 }; persist(); }
  const { seed, n } = save.endless.run;
  startStage(endlessStage(seed, n), { kind: 'endless', ref: { endless: { seed, n } } });
}
function startDaily(day = today()) { startStage(dailyStage(day), { kind: 'daily', day }); }
function restart() {
  if (app.kind === 'endless') startEndless(); else if (app.kind === 'daily') startDaily(app.day);
  else if (app.kind === 'custom') startStage(app.stage, { kind: 'custom', mine: app.mine, build: app.build });
  else if (app.kind === 'watch') watchGame(app.show);
  else if (app.kind === 'decree') startStage(app.stage, { kind: 'decree', decree: app.decree });
  else startLevel(app.level, app.mode);
}

// ---------------------------------------------------------------- replays: a game is the list of its throws
/** What a replay code calls the stage that is on. */
const refOf = () => (app.kind === 'level' ? { stage: app.stage.id } : app.kind === 'daily' ? { daily: app.day } : app.kind === 'endless' ? app.ref : app.kind === 'custom' ? { custom: packLevel(app.build) } : null);
/** The stage a replay code speaks of, or null if this game has none like it. */
function stageOf(ref) {
  if (ref.stage != null) return STAGES.flat().find((l) => l.id === ref.stage) || null;
  if (ref.daily != null) return dailyStage(ref.daily);
  if (ref.endless) return endlessStage(ref.endless.seed, Math.max(1, ref.endless.n));
  const level = unpackLevel(ref.custom);
  // a stranger's level has no star scores of its own: they come from the game that proved it can be won
  return level ? { ...toLevel(level.build), stars: level.proof ? starsFor(level.proof.score) : [0, 0] } : null;
}
/** Plays a recorded game back: { stage, tape, from } where `from` is where to go when the show is over. */
function watchGame(show) {
  startStage(show.stage, { kind: 'watch', show });
}

function enterStage() {
  const { stage, kind } = app, king = stage.enemies.some((e) => e.k === 3);
  app.screen = 'play';
  ui.show('play'); ui.modal(null); ui.setWorld(stage.world);
  game.loadLevel(stage, labelOf(app));
  if (kind === 'endless') ui.setChip(save.endless.run.hearts, stage.twist);
  ui.allowRetry(kind !== 'endless');                                              // starting over costs a heart there
  const own = kind === 'custom' || kind === 'watch' || kind === 'decree';
  ui.setBest(own ? 0 : kind === 'endless' ? save.endless.run.score : kind === 'daily' ? (save.daily.last === app.day ? save.daily.best : 0) : recordOf(save, app.mode).best[app.level], kind === 'endless' ? 'run' : 'best');
  ui.showReplay(kind === 'watch' ? 'REPLAY. Tap here to stop.' : '');
  coachStop(); ui.setCoach(kind !== 'watch');
  if (kind === 'watch') game.watch(app.show.tape);
  ui.showFinger(false);
  audio.duck(0); audio.music(king ? 'boss' : 'world' + stage.world);              // every world has its tune, the King his own
}

// ---------------------------------------------------------------- the Workshop
const BENCH_GROUPS = () => ['w' + shop.build.world, 'gear', 'castle', 'k0', 'k1', 'k2', 'k3', 'k4', 'k5'];
/** Opens the Workshop on the build that is on the bench, once the pictures of every piece are here. */
function openWorkshop(after = null) {
  const names = BENCH_GROUPS(), ticket = ++entering;
  const enter = () => {
    coachStop();
    app.screen = 'build'; app.kind = 'custom'; app.level = -1; app.stage = null;
    ui.show('build'); ui.modal(null); showBench(true);
    audio.duck(0); audio.music('menu');
    if (typeof after === 'function') after();
  };
  if (TEST || isHere(names)) { enter(); return; }
  loader.open('Workshop', 'Getting the tools out', names);
  readyAll(names).then(() => { if (ticket !== entering) return; loader.ready(1); loader.close(); enter(); })
    .catch(() => { if (ticket === entering) loader.stuck('The pipes are blocked. Check your connection.', () => openWorkshop(after)); });
}
/** Puts the build on show: the game draws it and holds it still. `fresh` starts the editor's memory anew. */
function showBench(fresh = false) {
  const was = fresh ? null : [rig.cx, rig.width, rig.need, rig.lift];
  game.loadLevel(toLevel(shop.build), 'WORKSHOP');
  if (fresh) editor.open(shop.build, editor.build !== shop.build);                 // back from a test, Undo still knows the way
  editor.setName(shop.build.pieces.length ? shop.name || nameOf(shop.build) : 'Workshop');
  const issues = buildProblems(shop.build);
  editor.setNote(issues[0] || (shop.proof ? 'Beaten. Tap Code to pass it on.' : shop.build.pieces.length ? 'Tap TEST to try it.' : 'Tap a piece, then tap the stage.'), issues.length > 0);
  editor.setTest(shop.proof ? 'PLAY' : 'TEST', issues.length === 0);
  editor.setAsk(!!sample);
  frameBench();
  if (was) [rig.cx, rig.width, rig.need, rig.lift] = was;                         // the view glides to its new frame, it does not jump
}
/**
 * The camera over the bench: the building site between the panels, with room above the tallest piece. The room
 * grows in a few fixed steps, so the view moves rarely; upright the width decides and it does not move at all.
 */
function frameBench() {
  const top = Math.min(8.2, 4.6 + 1.2 * Math.ceil(Math.max(0, tallest(shop.build) + 2.2 - 4.6) / 1.2));
  game.freeze({ top, insets: editor.insets() });
}
/** The editor changed the build: any proof is void, and the picture is redrawn (a new world may have to arrive first). */
function benchChanged(build) {
  shop.build = build; shop.proof = null;
  if (!build.pieces.length) shop.name = '';
  storeShop(shop);
  if (TEST || isHere(['w' + build.world])) { showBench(); return; }
  readyAll(['w' + build.world]).then(() => { if (app.screen === 'build') showBench(); }).catch(() => editor.setNote('That world would not load. Check your connection.', true));
}
/** TEST: the rules first, then the physics, then the builder plays it. */
function testBuild() {
  const issues = buildProblems(shop.build);
  if (issues.length) { editor.setNote(issues[0], true); audio.play('nope'); return; }
  const stage = toLevel(shop.build), rest = stability(core, stage);
  if (rest.problems.length) { showBench(); editor.setNote('It falls down by itself. Prop it up, or tap Settle.', true); audio.play('nope'); return; }
  startStage({ ...stage, name: shop.name || stage.name, stars: shop.proof ? starsFor(shop.proof.score) : [0, 0] }, { kind: 'custom', mine: true, build: shop.build });
}
/** The Codes sheet: with the code of the bench (only a beaten build has one worth passing on), or just to take one in. */
function showCodes() {
  const mine = app.screen === 'build' && shop.proof && !buildProblems(shop.build).length ? packLevel(shop.build, shop.proof) : null;
  ui.showCodes({ mine, what: 'Pass this on. Whoever pastes it gets your level, and the proof that it can be beaten.' });
  if (app.screen === 'build' && !mine) ui.codeStatus(shop.build.pieces.length ? 'Beat your level in TEST and its code appears here.' : '');
}
/** A code someone pasted: a level with its proof, or a replay. Nothing in it is believed until the physics has played it. */
function openCode(text) {
  const replay = unpackReplay(text);
  if (replay) {
    const stage = stageOf(replay.ref);
    if (!stage) { ui.codeStatus('That replay is of a stage this game does not have.', true); return; }
    ui.modal(null); watchGame({ stage, tape: replay.tape, claimed: replay.score, from: app.screen === 'build' ? 'bench' : 'title' });
    return;
  }
  const level = unpackLevel(text);
  if (!level) { ui.codeStatus('That is not a code this game knows. Check that all of it was copied.', true); return; }
  if (!level.proof) { ui.codeStatus('That level has not been beaten by its builder yet, so it cannot be played from a code.', true); return; }
  const stage = proven(core, level.build, level.proof, runTape);
  if (!stage) { if (app.screen === 'build') showBench(); ui.codeStatus('That code does not hold up: its winning game does not win.', true); return; }
  ui.modal(null);
  startStage(stage, { kind: 'custom', mine: false, build: level.build, proof: level.proof });
}

// ---------------------------------------------------------------- Ask Claude to build
const WISHES = ['A glass tower with the King on top', 'Two towers, a bridge, powder underneath', 'Something silly with trampolines'];
function openAsk() {
  ui.showAsk({ intro: 'Say what you want to knock down. Claude builds it, the physics checks it.', wishes: WISHES, placeholder: WISHES[0], go: 'BUILD IT' });
}
async function askGo(wish) {
  if (asking) { asking.abort(); return; }                                         // the button says STOP while Claude works
  if (!sample) { ui.askStatus('Claude is not available here.', true); return; }
  const call = asking = new AbortController();
  ui.askStatus('Claude is building. This can take a minute.', false, true);
  try {
    const made = await askForLevel(sample, wish, WORLD_NAMES, { signal: call.signal });
    if (asking !== call) return;                                                  // the sheet was closed meanwhile, and perhaps asked again
    // Claude's answer is a wish list, not a level: the physics says whether it stands and whether it can be beaten.
    // Both checks run on a world of their own, a little at a time, so the bench behind the sheet is never touched.
    ui.askStatus('Checking that it stands.', false, true);
    bench2 ??= await core.twin();
    if (asking !== call) return;
    const stood = standing(bench2, made.build, stability);
    if (!stood) throw { code: 'no_level' };
    ui.askStatus('Checking that it can be beaten.', false, true);
    const line = await solveInSlices(bench2, toLevel(stood), { signal: call.signal, budget: SOLVE_MS });
    if (asking !== call) return;
    if (call.signal.aborted) throw { code: 'cancelled' };
    const proof = line ? proofFrom(bench2, stood, line.shots, playShots, runTape) : null;
    asking = null;
    ui.modal(null); audio.play('coach');
    editor.replace(stood);                                                        // Undo brings the old build back
    shop.name = made.name; shop.proof = proof; storeShop(shop); showBench();
    editor.setNote(proof ? made.hint || 'It can be beaten. Tap PLAY.' : 'The game could not beat this one itself. Try it, or ask again.', !proof);
  } catch (e) {
    if (asking !== call) return;                                                  // an older call ending late: the newer one keeps the sheet
    asking = null;
    const code = e && e.code, say = code === 'no_level' ? 'That one would not stand up. Ask again, or change the wish.' : sorry(code);
    if (!code) console.warn('Ask Claude: ' + ((e && e.message) || e));
    if (gone(code)) { sample = null; editor.setAsk(false); }
    ui.askStatus(say || '', !!say, false);
  }
}
function closeAsk() { if (asking) asking.abort(); asking = null; ui.modal(null); }

// ---------------------------------------------------------------- the Royal Decree
function openDecree() { decree = null; ui.showDecree({ go: 'HEAR IT' }); }
/**
 * The court: builds the stage a decree asks for and has the physics try it, on the twin world. What cannot be won
 * is softened a step at a time: first the twist goes, then the terds and the King's move are as the stage has them,
 * which is a stage the game is known to be able to win. The rule is bent to what the winning game shows can be done.
 */
async function court(d, signal) {
  const base = STAGES[0][d.world * 10 + d.n - 1], softer = [];
  bench2 ??= await core.twin();
  const steps = [d, ...(d.twist ? [{ ...d, twist: '' }] : []), { ...d, twist: '', ammo: null, king: 0 }];
  for (const [i, attempt] of steps.entries()) {
    const stage = decreeStage(base, attempt), last = i === steps.length - 1;
    let line = stability(bench2, stage).problems.length ? null : await solveInSlices(bench2, stage, { signal, budget: SOLVE_MS / 2 });
    if (!line && last) { const played = playShots(bench2, stage, base.solution); if (played.result?.won) line = { shots: base.solution, score: played.result.score }; }
    if (signal.aborted) throw { code: 'cancelled' };
    if (!line) { softer.push(i === 0 && d.twist ? 'no twist' : 'the usual terds'); continue; }
    const { rule, softened } = fair(d.rule, line);
    if (softened) softer.push(rule.kind === 'throws' ? `${rule.most} throws allowed` : `${rule.least.toLocaleString('en-US')} points will do`);
    const made = { ...attempt, rule };
    return { stage: { ...decreeStage(base, made), stars: thresholds(line.score) }, rule, base,
      terms: [`${WORLD_NAMES[d.world]}, stage ${d.n}: ${base.name}`, ...terms(made, base), ruleLine(rule) || 'No rule but to win.'],
      note: softer.length ? `The court softened it: ${softer.join(', ')}.` : 'The court says it can be done.' };
  }
  throw { code: 'no_decree' };
}
async function decreeGo() {
  if (decreeing) { decreeing.abort(); return; }                                   // the button says STOP while the King thinks
  if (decree) { const d = decree; ui.modal(null); startStage(d.stage, { kind: 'decree', decree: d }); return; }
  if (!sample) { ui.showDecree({ status: 'Claude is not available here.', bad: true }); return; }
  const call = decreeing = new AbortController();
  ui.showDecree({ status: 'The King is thinking. This can take a minute', busy: true, go: 'STOP' });
  try {
    const d = await askDecree(sample, playerRecord(save, WORLD_NAMES, LEVELS), WORLD_NAMES, { signal: call.signal });
    ui.showDecree({ title: d.title, words: d.words, status: 'The court tries it out', busy: true, go: 'STOP' });
    const made = await court(d, call.signal);
    if (decreeing !== call) return;
    decreeing = null; decree = { title: d.title, words: d.words, ...made };
    audio.play('king_laugh');
    ui.showDecree({ title: d.title, words: d.words, terms: made.terms, status: made.note, go: 'OBEY' });
  } catch (e) {
    if (decreeing !== call) return;
    decreeing = null;
    const code = e && e.code, say = code === 'no_decree' ? 'The King mumbled something nobody understood. Ask again.' : sorry(code);
    if (!code) console.warn('Decree: ' + ((e && e.message) || e));
    if (gone(code)) { sample = null; ui.setDecree(false); }
    ui.showDecree({ status: say || '', bad: !!say, go: 'HEAR IT' });
  }
}
function closeDecree() { if (decreeing) { const call = decreeing; decreeing = null; call.abort(); } decree = null; ui.modal(null); }
/** The end of a decree: kept, won another way, or lost. Nothing is saved: the King's challenges are for the moment. */
function endOfDecree(r, left) {
  const d = app.decree, ok = kept(d.rule, r);
  return { heading: ok ? 'The King is furious!' : r.won ? 'Not by the Decree' : 'The King is pleased',
    sub: ok ? (d.rule.kind === 'none' ? 'You won his challenge.' : 'You did just what he said you could not.') : r.won ? ruleLine(d.rule).replace('By royal decree: win', 'He said: win') : leftLine(left),
    retry: true, main: { label: 'DONE', icon: 'next', act: 'title' } };
}

// ---------------------------------------------------------------- the Coach
/** Said under the Coach's advice, so nobody takes his arc for a fault in their own. */
const GOLD = 'The gold dots are my throw. Whistle again to clear them.';
/** Whether a throw can be advised right now. */
const canCoach = () => app.screen === 'play' && app.kind !== 'watch' && game.mode === 'level' && !game.ended && !game.paused && !game.frozen && !!game.pouch && game.session.phase === 'aim';
/**
 * The whistle: the Coach tries aimed throws on the physics, from exactly where the game stands, and shows the best
 * one as a gold arc. The stage holds still while he thinks, and every trial is undone, so asking costs nothing.
 */
async function coach() {
  if (coaching) return;
  // whistled again while his arc is up: the gold dots and his words are put away, and the stage is the player's alone
  if (advice && game.hint) { coachStop(); game.clearHint(true); audio.play('ui_tap'); return; }
  if (!canCoach()) { if (app.screen === 'play' && !game.ended) ui.coach({ text: 'Wait until it is your throw.' }); return; }
  const call = coaching = new AbortController(), session = game.session;
  game.thinking = true; game.cancelAim(); ui.coach({ text: 'Let me look', busy: true });
  const run = think(session, { rng: rngOf(session.frame * 31 + session.ammoIndex + 1) });
  let step = { done: false };
  while (!step.done && !call.signal.aborted) {
    const until = performance.now() + 9;
    do { step = run.next(); } while (!step.done && performance.now() < until);
    if (!step.done) await nextFrame();
  }
  if (game.session === session) game.thinking = false;
  if (coaching !== call) return;                                                  // the stage was left meanwhile
  coaching = null;
  const best = step.done ? step.value : null;
  if (!best || best.value <= 0) { advice = null; ui.coach({ text: 'Nothing clean from here. Knock something loose and whistle again.' }); return; }
  advice = best; game.showHint(best); audio.play('coach');
  ui.coach({ text: lineFor(best, session.currentKind), sub: GOLD, ask: !!sample });
}
/** A second opinion from Claude, on the player's own account. The physics tries whatever Claude suggests. */
async function coachAsk() {
  if (coaching || !sample || !advice || !canCoach()) return;
  const call = coaching = new AbortController(), session = game.session, mine = advice;
  game.thinking = true; ui.coach({ text: 'Claude is watching. This can take a minute', busy: true, stop: true });
  let said = null;
  try {
    const got = await askCoach(sample, session, mine.all, { signal: call.signal });
    said = { text: got.say || lineFor(got.shot, session.currentKind), sub: `Claude${got.own ? ', with a throw of its own' : ''}. The physics says: ${outcome(got.shot.out)}.`, shot: got.shot };
  } catch (e) {
    const code = e && e.code, say = code === 'no_advice' ? 'Claude had nothing to add.' : sorry(code);
    if (!code) console.warn('Coach: ' + ((e && e.message) || e));
    if (gone(code)) sample = null;
    said = { text: say || lineFor(mine, session.currentKind), sub: say ? 'My own advice stands.' : '', shot: mine };
  }
  if (game.session === session) game.thinking = false;
  if (coaching !== call) return;
  coaching = null;
  if (!canCoach()) { ui.coach(null); return; }
  advice = { ...said.shot, all: mine.all }; game.showHint(said.shot);
  ui.coach({ text: said.text, sub: said.sub });
}
/** Ends whatever the Coach is doing and puts his words away. */
function coachStop() {
  if (coaching) { const call = coaching; coaching = null; call.abort(); }
  if (game) { game.thinking = false; }
  advice = null; ui.coach(null);
}

/**
 * Where a reload of the page should come back to: a stage of the game itself, the Workshop (also from a test of
 * the bench), or the title. A stranger's level and a replay are not kept: their codes are.
 */
function hotScreen() {
  if (app.screen === 'build' || (app.screen === 'play' && app.kind === 'custom' && app.mine)) return 'build';
  return app.screen === 'play' && ['level', 'endless', 'daily'].includes(app.kind) ? 'play' : 'title';
}

function showTitle() {
  // on the site: another tab switched to a newer release while this one was mid-game. Between games is the moment to follow.
  if (globalThis.terdSite && globalThis.terdSite.stale) { location.reload(); return; }
  coachStop();
  app.screen = 'title'; app.level = -1; app.stage = null;
  ui.show('title'); ui.modal(null); signs();
  if (game.mode !== 'title') game.loadTitle();
  audio.duck(0); audio.music('menu');
}
/** What stands under ENDLESS and DAILY. */
function signs() {
  ui.setDecree(!!sample);
  const { run, stage } = save.endless, d = save.daily, day = today();
  ui.setModes(run ? `Stage ${run.n}, ${run.hearts} ${run.hearts === 1 ? 'heart' : 'hearts'}` : stage ? `Best: stage ${stage}` : 'How far can you go?',
    d.last === day ? `Done, streak ${d.streak}` : d.last === day - 1 && d.streak ? `Keep your streak: ${d.streak}` : 'New every day');
}

// The level map: two pages of five levels per world, over that world's own scenery, in one of three versions.
function showLevels() {
  coachStop();
  const from = app.kind === 'level' ? app.level : -1;
  app.mapMode = from >= 0 ? app.mode : 0;                 // coming from a level: its version; from the title: the originals
  app.screen = 'levels'; app.level = -1; app.kind = 'level'; app.stage = null;
  app.selected = mapSelection(from, save, app.mapMode);
  game.loadMap(LEVELS[app.selected].world);
  ui.show('levels'); ui.modal(null);
  drawMap();
  audio.duck(0); audio.music('menu');
}
function drawMap() {
  const mode = app.mapMode, stages = STAGES[mode];
  ui.buildMap({
    pages: PAGES, levels: LEVELS, record: recordOf(save, mode), selected: app.selected, mode,
    open: (i) => isOpen(save, i, mode),
    note: (i) => (mode === 2 ? `${stages[i].twist.name}. ${stages[i].twist.tip}` : mode === 1 ? `${stages[i].name}, rebuilt and re-armed` : stages[i].name),
    twist: (i) => (mode === 2 ? TWISTS[stages[i].twist.key].icon : null),
  });
}

function pause() {
  if (app.screen !== 'play' || game.ended || game.paused) return;
  game.paused = true; game.cancelAim();
  ui.modal('pause'); audio.duck(1);
}

function resume() {
  if (!game.paused) return;
  game.paused = false; ui.modal(null); audio.duck(0);
}

function toggle(key) {
  save[key] = !save[key];
  audio.setMuted(!save.sound); audio.setMusicOn(save.music);
  game.haptics = save.haptics;
  ui.setToggles(save.sound, save.music, save.haptics);
  if (key === 'haptics' && save.haptics) game.buzz(25);
  persist();
}

const handlers = {
  sfx: (name, opts) => audio.play(name, opts),
  play: () => { const { index, mode } = nextUp(save, LEVELS.length); startLevel(index, mode); },
  endless: startEndless,
  daily: () => startDaily(),
  version: (mode) => { app.mapMode = mode; drawMap(); },
  levels: () => (app.kind === 'level' || app.screen !== 'play' ? showLevels() : showTitle()),
  title: showTitle,
  pick: (i) => { app.selected = i; },
  world: (w) => { if (app.screen === 'levels') game.loadMap(w); },
  playSelected: () => startLevel(app.selected, app.mapMode),
  select: (kind) => { if (!game.player && game.selectAmmo(kind)) audio.play('ui_tap'); },
  build: () => openWorkshop(),
  codes: () => { app.sheetBack = null; showCodes(); },
  codesClose: () => { const back = app.sheetBack || null; app.sheetBack = null; ui.modal(back); },
  openCode,
  askGo, askClose: closeAsk,
  /** The result sheet's small buttons: see that game again, or get a code for it. */
  watch: () => { if (lastGame) watchGame({ stage: lastGame.stage, tape: lastGame.tape, from: lastGame.from, back: lastGame }); },
  share: () => {
    app.sheetBack = 'result';
    if (!lastGame) return;
    // a game left standing for a quarter of an hour does not fit the code's limits: say so, rather than hand out a code nobody can open
    if (!validTape(lastGame.tape)) { ui.showCodes(); ui.codeStatus('That game ran too long to fit in a code. A game of under 15 minutes will.', true); return; }
    ui.showCodes({ mine: packReplay(lastGame), what: lastGame.won ? 'A replay of that game. Whoever pastes it sees every throw.' : 'A replay of that game, misses and all.' });
  },
  stopWatch: () => endWatch(),
  decree: openDecree, decreeGo, decreeClose: closeDecree,
  coach, coachAsk,
  /** Stop: Claude's turn ends, the Coach's own advice stays on show. */
  coachStop: () => { const keep = advice; if (coaching) { const call = coaching; coaching = null; call.abort(); } game.thinking = false; if (keep && canCoach()) { game.showHint(keep); ui.coach({ text: lineFor(keep, game.session.currentKind), sub: GOLD, ask: !!sample }); } else ui.coach(null); },
  pause, resume,
  retry: restart,
  /** The big button of the result sheet, or the one below it. */
  result: (act) => {
    if (act === 'next') startLevel(app.level + 1, app.mode);
    else if (act === 'original') startLevel(app.level + 1, 0);
    else if (act === 'remix') startLevel(app.level, 1);
    else if (act === 'twist') startLevel(app.level, 2);
    else if (act === 'levels') showLevels();
    else if (act === 'title') showTitle();
    else if (act === 'bench') openWorkshop();
    else if (act === 'levelcode') openWorkshop(showCodes);
    else if (act === 'rebuild') { const { build } = app; openWorkshop(() => editor.replace(build)); }
    else if (act === 'back') endWatch();
    else if (act === 'board') openBoard(app.day, 'result');
    else restart();                                                               // again, or the next stage of a run
  },
  board: () => openBoard(today()),
  boardPost: postToBoard,
  boardClose: () => closeBoard(),
  boardWatch: watchRow,
  trophies: () => {
    const rows = WORLD_NAMES.map((name, w) => {
      const idx = LEVELS.map((l, i) => (l.world === w ? i : -1)).filter((i) => i >= 0);
      return { name, stars: [0, 1, 2].reduce((n, mode) => n + idx.reduce((m, i) => m + recordOf(save, mode).stars[i], 0), 0), of: idx.length * 9 };
    });
    const sum = (key) => [0, 1, 2].reduce((n, mode) => n + recordOf(save, mode)[key].reduce((a, b) => a + b, 0), 0);
    ui.showTrophies(rows, { stars: sum('stars'), of: LEVELS.length * 9, score: sum('best') },
      [{ name: 'Endless', text: save.endless.stage ? `Stage ${save.endless.stage}` : 'Not yet' }, { name: 'Daily streak', text: String(save.daily.streak) }]);
  },
  toggleSound: () => toggle('sound'),
  toggleMusic: () => toggle('music'),
  switchOutput: () => { save.player = !save.player; persist(); audio.setPlayerOutput(save.player); audio.play('star'); },
  toggleHaptics: () => toggle('haptics'),
  // Escape hatch for a device whose WebGPU misbehaves: remember the choice and reload on the other backend.
  offline: () => { if (offline) offline.tap(); },
  switchRenderer: () => {
    save.prefer = app.backend === 'webgpu' ? 'webgl' : 'auto';
    persist();
    try { location.reload(); } catch (e) { ui.setBootNote('Reload the page to switch renderer.'); }
  }
};

// ---------------------------------------------------------------- after a stage
const CHEER = ['', 'Flushed!', 'Nice mess!', 'Splat-tacular!'];
const bonusLine = (r) => (r.bonus > 0 ? `Unused terds bonus: +${r.bonus.toLocaleString('en-US')}` : 'Every last terd was needed.');
const leftLine = (n) => `${n} ${n === 1 ? 'toilet is' : 'toilets are'} still sparkling.`;

function endOfLevel(r, left) {
  const { level: i, mode } = app, record = recordOf(save, mode), first = r.won && !record.stars[i], isBest = r.won && r.score > record.best[i];
  if (r.won) {
    record.stars[i] = Math.max(record.stars[i], r.stars);
    record.best[i] = Math.max(record.best[i], r.score);
    if (!mode) save.unlocked = Math.max(save.unlocked, Math.min(LEVELS.length, i + 2));
  }
  // onward to the next level of the same version, if it is open; otherwise to the next original, or back to the map
  const next = i + 1 < LEVELS.length && isOpen(save, i + 1, mode), original = i + 1 < LEVELS.length && isOpen(save, i + 1, 0);
  const other = !r.won ? null : mode === 0 && !save.more[0].stars[i] ? { label: 'TRY THE REMIX', act: 'remix' } : mode < 2 && !save.more[1].stars[i] ? { label: 'TRY THE TWIST', act: 'twist' } : null;
  return {
    heading: r.won ? CHEER[r.stars] : 'Squeaky clean',
    sub: r.won ? (first && mode === 0 ? 'Its Remix and Twist are open now.' : bonusLine(r)) : leftLine(left),
    note: isBest ? 'New best' : '', retry: r.won, more: other,
    main: !r.won ? { label: 'RETRY', icon: 'retry', act: 'retry' } : next ? { label: 'NEXT', icon: 'next', act: 'next' } : original ? { label: `LEVEL ${i + 2}`, icon: 'next', act: 'original' } : { label: i + 1 < LEVELS.length ? 'MAP' : 'ALL DONE', icon: 'map', act: 'levels' },
  };
}

function endOfEndless(r, left) {
  const e = save.endless, was = e.run, run = afterStage(was, r.won, r.score), reached = Math.max(e.stage, was.n), record = was.n > e.stage || run.score > e.score;
  e.stage = reached; e.score = Math.max(e.score, run.score);
  e.run = run.hearts > 0 ? run : null;
  ui.setChip(run.hearts, app.stage.twist);
  const points = run.score.toLocaleString('en-US');
  if (r.won) return { heading: `Stage ${was.n} clear`, sub: run.hearts > was.hearts ? 'A heart back for the road.' : bonusLine(r), note: `Run: ${points}`, main: { label: 'NEXT', icon: 'next', act: 'again' } };
  if (e.run) return { heading: 'Squeaky clean', sub: `${leftLine(left)} ${run.hearts} ${run.hearts === 1 ? 'heart' : 'hearts'} left.`, note: `Run: ${points}`, main: { label: 'AGAIN', icon: 'retry', act: 'again' } };
  return { heading: 'Out of hearts', sub: `You got to stage ${was.n}. Your best is stage ${reached}.`, note: record && run.score ? `New best run: ${points}` : `Run: ${points}`, main: { label: 'NEW RUN', icon: 'retry', act: 'again' } };
}

function endOfDaily(r, left) {
  const d = save.daily;
  if (r.won) {
    if (d.last !== app.day) { d.streak = streakOn(app.day, d.last, d.streak); d.last = app.day; d.stars = 0; d.best = 0; d.code = ''; d.posted = 0; }
    d.stars = Math.max(d.stars, r.stars); d.best = Math.max(d.best, r.score);
    // the best game of the day that fits a code is what the board can be given (a game left standing too long does not fit)
    if (validTape(lastGame.tape) && r.score > codeScore(d.code)) d.code = packReplay(lastGame);
  }
  return { heading: r.won ? CHEER[r.stars] : 'Squeaky clean', sub: r.won ? `Daily streak: ${d.streak} ${d.streak === 1 ? 'day' : 'days'}. A new stage tomorrow.` : leftLine(left), retry: r.won, note: r.won && r.score >= d.best ? 'Best today' : '',
    main: r.won ? { label: 'DONE', icon: 'next', act: 'title' } : { label: 'RETRY', icon: 'retry', act: 'retry' }, more: board ? { label: 'DAILY BOARD', act: 'board' } : null };
}

// ---------------------------------------------------------------- the Daily board (the site only)
/** The score a replay code claims, 0 if it is not one. */
const codeScore = (code) => (code ? unpackReplay(code)?.score ?? 0 : 0);
/** True if this device has a game of that day that beats what it has posted. */
const canPost = (day) => !!board && save.daily.last === day && codeScore(save.daily.code) > save.daily.posted;
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/**
 * Opens the board of a day. The rows come from the server as replay codes; each is played back on a core of its own
 * before it counts, best first, a row a turn. `back` is the sheet to go back to, `note` a line to keep on show.
 */
async function openBoard(day = today(), back = null, note = '', posted = null) {
  if (!board) return;
  if (boardView && boardView.run) boardView.run.stop();
  const view = boardView = { day, back, rows: [], run: null, me: null };
  const mine = () => canPost(day);
  ui.showBoard({ what: `Everyone's best on ${day === today() ? 'today\'s' : 'that day\'s'} stage. Tap a score to watch it.`, status: note || 'Fetching the scores', post: mine() });
  let rows;
  try {
    [rows, view.me] = await Promise.all([board.load(day), board.me()]);
    rows = withMine(rows, posted, day);
    bench3 ??= await core.twin();
  } catch (e) { if (boardView === view) ui.boardStatus(boardWords(e), true); return; }
  if (boardView !== view) return;                                                 // closed or opened again while the answer was on its way
  if (!rows.length) { ui.boardStatus(note || (mine() ? 'No scores yet. Yours can be the first.' : 'No scores yet. Beat the stage to post one.')); return; }
  const stage = dailyStage(day);
  // A row holds up if playing it back makes exactly the throws it lists and wins the stage with the score and the
  // stars it says. (A game that is over before its last throw, or that lists a tap that did nothing, is somebody's
  // game with something added, to pass it off as another.)
  const holds = (row) => {
    const { session, ok } = runTape(bench3, stage, row.tape), r = session.result;
    return ok && !!r && r.won && r.score === row.score && r.stars === row.stars && sameThrows(session.tape, row.tape);
  };
  view.run = confirmRows(rows, { holds, known: confirmed, later: (fn) => setTimeout(fn, TEST ? 0 : 30), show: ({ rows: list, dropped, unchecked, done }) => {
    if (boardView !== view) return;
    view.rows = list;
    ui.boardRows(list.map((r) => ({ name: r.name, score: r.score, state: r.state, me: r.who === view.me })));
    if (!done) { ui.boardStatus('Playing the throws back'); return; }
    // the place is counted among the rows this device has confirmed, not taken from the server's word
    const place = list.findIndex((r) => r.who === view.me), posted = !!note;
    const words = [note, place >= 0 ? `You are number ${place + 1}.` : posted ? 'Your score is below the ones shown.' : '',
      dropped ? `${count(dropped, 'score', 'scores')} did not hold up when played back.` : '', unchecked ? `${count(unchecked, 'more score was', 'more scores were')} not checked.` : ''];
    ui.boardStatus(words.filter(Boolean).join(' ') || (list.length ? '' : 'No score on the board held up.'));
  } });
}
/** Leaves the board: back to the sheet it was opened from, or (to watch a row) to nothing. */
function closeBoard(restore = true) {
  const view = boardView;
  boardView = null;
  if (view && view.run) view.run.stop();
  if (restore) ui.modal(view && view.back === 'result' ? 'result' : null);
}
/** Posts this device's best game of the day, then shows the board again with its place on it. */
async function postToBoard() {
  const view = boardView, d = save.daily;
  if (!board || !view || !canPost(view.day)) return;
  const code = d.code, score = codeScore(code);
  ui.boardPost(true, true); ui.boardStatus('Posting');
  try {
    const { who } = await board.post(code);
    if (save.daily.last === view.day) { save.daily.posted = Math.max(save.daily.posted, score); persist(); }
    if (boardView === view) await openBoard(view.day, view.back, 'Posted.', { who, code });
  } catch (e) {
    if (boardView === view) { ui.boardPost(true, false); ui.boardStatus(boardWords(e), true); }
  }
}
/** Watches the game behind a confirmed row, and comes back to the board afterwards. */
function watchRow(i) {
  const view = boardView, row = view && view.rows[i];
  if (!row || row.state !== 'ok') return;
  closeBoard(false);
  watchGame({ stage: dailyStage(view.day), tape: row.tape, claimed: row.score, from: 'board', day: view.day });
}

/** A level from the Workshop or from a code. The builder's own win is the proof that goes into its code. */
function endOfCustom(r, left) {
  // a win on the bench is the level's proof, if it fits a code (a game left standing for 15 minutes does not)
  if (app.mine && r.won && (!shop.proof || r.score > shop.proof.score) && validTape(game.session.tape)) { shop.proof = { score: r.score, tape: game.session.tape.map((t) => ({ ...t })) }; storeShop(shop); }
  const sub = !r.won ? leftLine(left) : app.mine ? 'It can be beaten. Now it has a code to pass on.' : bonusLine(r);
  if (app.mine) return { heading: r.won ? 'It works!' : 'Squeaky clean', sub, retry: true, main: { label: 'WORKSHOP', icon: 'back', act: 'bench' }, more: r.won ? { label: 'GET ITS CODE', act: 'levelcode' } : null };
  return { heading: r.won ? CHEER[r.stars] : 'Squeaky clean', sub, retry: r.won, more: { label: 'REBUILD IT', act: 'rebuild' },
    main: r.won ? { label: 'DONE', icon: 'next', act: 'title' } : { label: 'RETRY', icon: 'retry', act: 'retry' } };
}
/** The end of a show. Nothing is saved: it was somebody's game, not a new one. */
function endOfWatch(r) {
  const claimed = app.show.claimed;
  const sub = app.show.broken ? 'This replay does not fit the stage as it is now.' : claimed != null && claimed !== r.score ? `The code said ${claimed.toLocaleString('en-US')}. The physics says otherwise.` : 'Every throw as it was made.';
  return { heading: r.won ? 'Replay over' : 'That is how it went', sub,
    retry: true, main: { label: 'BACK', icon: 'back', act: 'back' } };
}
/** Leaves a replay for where it was started from. */
function endWatch() {
  const show = app.show || {};
  if (show.back) { lastGame = show.back; }
  if (show.from === 'bench') openWorkshop(); else if (show.from === 'levels') showLevels(); else showTitle();
  if (show.from === 'board') openBoard(show.day);
}

function onEnd(result, enemiesLeft) {
  const { kind } = app, watching = kind === 'watch';
  // what the result sheet can show again or turn into a code; a replay that was watched keeps what it came from
  if (!watching) lastGame = { ref: refOf(), stage: app.stage, tape: game.session.tape.map((t) => ({ ...t })), score: result.score, stars: result.stars, won: result.won, from: kind === 'custom' && app.mine ? 'bench' : kind === 'level' ? 'levels' : 'title' };
  const sheet = (watching ? endOfWatch : kind === 'decree' ? endOfDecree : kind === 'custom' ? endOfCustom : kind === 'endless' ? endOfEndless : kind === 'daily' ? endOfDaily : endOfLevel)(result, enemiesLeft);
  if (!watching) persist();
  coachStop();
  ui.showReplay('');
  ui.setExtras(!watching && lastGame.tape.length > 0, !watching && lastGame.tape.length > 0 && !!lastGame.ref);    // a decree has no code to name its stage by
  ui.showResult({ won: result.won, stars: result.stars, score: result.score, home: kind !== 'level', ...sheet });
  audio.duck(0.7);
  audio.play(result.won ? 'win' : 'lose');
}

function tick(dt) {
  audio.update(dt); { const s = audio.stats(); ui.setSound(s.state, s.output); }
  game.update(dt);
  if (app.screen === 'build') editor.update();
  if (app.screen === 'title' && app.titleLive) title.update(dt);
  ui.update(dt);
}

let last = 0, sampleN = 0, sampleSum = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden) { last = now; return; }
  const dt = Math.min(0.1, Math.max(0.001, (now - last) / 1000));
  last = now;
  tick(dt);
  draw();
  // Adaptive quality: a slow second and a half of play steps the tier down. Decoration goes first.
  if (app.screen === 'play' && !game.paused) {
    sampleSum += dt;
    if (++sampleN >= 90) { const avg = sampleSum / sampleN; sampleN = 0; sampleSum = 0; if (avg > 0.027 && app.tier > 0) setTier(app.tier - 1); }
  }
}

async function boot(hot) {
  ui = createUI(handlers);
  save = loadSave(IDS, hot && hot.save ? hot.save : null);
  ui.setToggles(save.sound, save.music, save.haptics);
  audio.setMuted(!save.sound); audio.setMusicOn(save.music); audio.setPlayerOutput(save.player);
  ui.layout(appEl.clientWidth || innerWidth, appEl.clientHeight || innerHeight);
  const prefer = globalThis.__TERD_BACKEND__ || (location.hash === '#webgl' ? 'webgl' : save.prefer);
  // Everything that can happen at the same time does: the physics compiles while it downloads, the graphics device
  // starts, the first pictures arrive and are decoded. The tests want everything at once.
  const steps = [0, 0, 0], step = (k) => { steps[k] = 1; loader.ready((steps[0] + steps[1] + steps[2]) * 0.25); };
  // A download that fails for good is not the end: the loading screen offers to try again.
  const patiently = async (job) => { for (;;) { try { return await job(); } catch (e) { if (TEST) throw e; console.warn(e); await new Promise((again) => loader.stuck('The pipes are blocked. Check your connection.', again)); } } };
  const art = patiently(() => loader.load('start')).then(() => { ui.setArt(); return preloadImages(loader.names('start')); })
    .then(() => (TEST ? readyAll(Object.keys(loader.files).filter((name) => name !== 'start')) : null));
  const [physics, made] = await Promise.all([
    patiently(() => loader.core().then(loadCore)).then((c) => { step(0); return c; }),
    createRenderer(stageEl, { prefer, toneMapped: ART.toneMapped }).then((m) => { step(1); return m; }, (e) => { throw Object.assign(new Error((e && e.message) || String(e)), { needs: 'graphics' }); }),
    art.then(() => step(2)),
  ]);
  core = physics; renderer = made.renderer; app.backend = made.backend;
  // If the GPU device is lost on WebGPU, come back on WebGL2 once instead of showing a dead canvas.
  renderer.onDeviceLost = (info) => {
    console.warn('Graphics device lost: ' + ((info && info.message) || ''));
    if (app.backend === 'webgpu' && save.prefer !== 'webgl') { save.prefer = 'webgl'; persist(); try { location.reload(); return; } catch (e) { /* fall through */ } }
    ui.fatal('The graphics device was lost. Reload the page to keep flinging.', (info && info.message) || '');
  };
  rig = new CameraRig();
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  app.tier = TEST ? 1 : coarse ? 1 : 2;
  game = new Game({ renderer, core, audio, ui, rig, reducedMotion: ui.reduced });
  game.haptics = save.haptics;
  game.onEnd = onEnd;
  game.onShot = () => { if (save.tutorial < 1) { save.tutorial = 1; persist(); } };
  game.onHintGone = () => { if (!coaching) { advice = null; ui.coach(null); } };       // thrown, or another terd taken in hand
  // the drag hint waits until the camera has shown the target and come back to the thrower
  game.onReady = () => { ui.showFinger(app.screen === 'play' && app.kind === 'level' && app.level === 0 && save.tutorial < 1 && game.shots === 0); };
  title = ui.reduced ? null : createTitleScene(audio);
  resize();
  game.setTier(app.tier);
  if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(appEl); else addEventListener('resize', resize);

  shop = loadShop();
  editor = createEditor({ rig, worlds: WORLD_NAMES, on: { sfx: (name) => audio.play(name), change: benchChanged, back: showTitle, test: testBuild, codes: () => { app.sheetBack = null; showCodes(); }, ask: openAsk, nope: (text) => editor.setNote(text, true) } });
  // asking for the way to Claude costs nothing and prompts nobody; where there is none the button never appears
  sampler().then((fn) => { sample = fn && typeof fn.json === 'function' ? fn : null; if (app.screen === 'build') editor.setAsk(!!sample); ui.setDecree(!!sample); });
  // a tape that does not fit its stage, or ends before the game does: the show is over
  game.onTapeEnd = (failed) => { app.show.broken = failed; onEnd({ won: false, score: game.session.score, stars: 0, bonus: 0 }, game.session.enemiesAlive); };
  const building = () => app.screen === 'build';
  bindInput(stageEl, {
    down: (x, y) => (building() ? editor.down(x, y) : game.pointerDown(x, y)), move: (x, y) => (building() ? editor.move(x, y) : game.pointerMove(x, y)),
    up: () => (building() ? editor.up() : game.pointerUp()), cancel: () => (building() ? editor.cancel() : game.cancelAim()),
    abort: () => (building() ? editor.cancel() : game.abortAim())
  });
  // Audio may only start inside a tap, and iOS can suspend it again, so every tap re-arms it.
  const arm = () => { audio.unlock(); };
  // iPhones only count the finger coming up (touchend, click) as a gesture; other browsers accept the press.
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'click']) addEventListener(type, arm, { capture: true, passive: true });
  addEventListener('keydown', arm, true);
  addEventListener('keydown', (e) => {
    const onControl = e.target && e.target.closest && e.target.closest('button, a, input, select, textarea');
    const playing = app.screen === 'play' && !game.paused && !game.ended;
    // Arrow keys aim (they repeat while held; Shift makes fine steps): up and down turn the throw, left and right set
    // the power. They work whatever has focus, and leave Alt, Ctrl and Cmd combinations to the browser.
    if (playing && KEY_AIM[e.code] && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const [da, dp] = KEY_AIM[e.code], fine = e.shiftKey ? 0.25 : 1;
      if (game.keyAim(da * fine, dp * fine)) {
        if (onControl && e.target.blur) e.target.blur();         // so Space throws instead of pressing that button again
        e.preventDefault();
      }
      return;
    }
    if (e.repeat) return;
    if (e.code === 'Escape' && ui.closeSheet()) return;                      // settings and trophies close first
    // Space or Enter: throw what the arrows aimed; with a terd in the air, its trick, then hurry-up
    if (e.code === 'Space' || e.code === 'Enter') {
      if (playing && game.aim.active && game.aim.keys) { game.keyFire(); e.preventDefault(); }
      else if (playing && !onControl) { game.tapOrSkip(); e.preventDefault(); }
    }
    else if (e.code === 'Escape' && app.screen === 'play' && game.abortAim()) { /* Esc calls an aim off before it pauses anything */ }
    else if (e.code === 'Escape' || e.code === 'KeyP') { if (game.paused) resume(); else pause(); }
    else if (e.code === 'KeyR' && app.screen === 'play' && app.kind !== 'endless' && !onControl) restart();
    else if (e.code === 'KeyC' && app.screen === 'play' && !game.paused && !onControl) coach();
    else if (app.screen === 'play' && /^Digit[1-6]$/.test(e.code)) { const b = document.querySelectorAll('#tray .ammo')[+e.code.slice(5) - 1]; if (b) b.click(); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); audio.sleep(document.hidden); });

  const before = entering;
  if (hot && hot.screen === 'play' && hot.kind === 'endless' && save.endless.run) startEndless();
  else if (hot && hot.screen === 'play' && hot.kind === 'daily') startDaily();
  else if (hot && hot.screen === 'play' && hot.kind === 'level' && hot.level >= 0) startLevel(hot.id ? Math.max(0, IDS.indexOf(hot.id)) : firstUnbeaten(save), hot.mode | 0);
  else if (hot && hot.screen === 'build') openWorkshop();                         // the bench itself is kept by the Workshop
  else showTitle();
  // Warm the shader pipelines once, before the loop starts, so the first frames do not hitch. Awaited to the end:
  // nothing else renders while it runs (see ADR-012 for why levels do not precompile).
  try { if (renderer.compileAsync) await renderer.compileAsync(game.scene, rig.camera); } catch (e) { console.warn('Precompile skipped: ' + ((e && e.message) || e)); }
  if (app.titleLive && app.screen === 'title') { title.update(DT); draw(); }      // first picture in place before the still one fades
  loader.ready(1);
  // After a reload into a stage or the Workshop whose pictures are still on their way, the loading window is theirs
  // and they close it. In every other case it is closed here.
  if (app.screen !== 'title' || entering === before) loader.close();
  ui.setReady(app.backend);
  // The site keeps the whole game for offline play (offline.js). Inside Claude there is nothing to keep it with: null.
  offline = createOffline(globalThis.terdSite, { onChange: (state) => ui.setOffline(offlineWords(state)) });
  if (offline) { globalThis.terdSite.started = true; offline.look().then(() => { if (!TEST) offline.save(); }); }
  // The Daily board lives on the site's own server. Inside Claude a page has no network of its own: null, and no way in is shown.
  // The site says in Settings what the screen and the page measure: on an iPhone they can differ (web/fill.js).
  const fill = globalThis.terdFill;
  // The build's name is on the same line: a screenshot of Settings then says which release that device is running.
  if (fill && globalThis.terdSite) { fill.onchange = () => ui.setScreen(`${fill.say()} Build ${globalThis.terdSite.build}.`); fill.onchange(); }
  board = createBoard(globalThis.terdSite, { sim: SIM });
  ui.setBoard(!!board);
  // A game kept for the board was played under the rules of the build that kept it. Under other rules it would not
  // play back the same, so it is not offered to a board of other rules.
  if (save.daily.sim !== SIM) { save.daily.code = ''; save.daily.posted = 0; save.daily.sim = SIM; }
  // A republish reloads the page for anyone playing: hand progress and the current level across it.
  const h = globalThis.claude && globalThis.claude.hot;
  if (h && h.snapshot) h.snapshot(() => ({ save: packSave(save, IDS), screen: hotScreen(), kind: app.kind, level: app.level, id: IDS[app.level], mode: app.mode }));
  if (!TEST) requestAnimationFrame((now) => { last = now; requestAnimationFrame(frame); });
  if (!TEST) fetchTheRest();
  return { backend: app.backend, tier: app.tier, levels: LEVELS.length };
}

// While the title is up, the next world's sprites go to the graphics card one per frame, so entering the level is
// quick. The big paintings are left out: each stage makes its own texture of them.
async function handToGpu(names) {
  for (const name of names) {
    if (/^(plate|cliff|strip|liquid)_/.test(name)) continue;
    await nextFrame();
    if (app.screen === 'play' || !renderer.initTexture) return;
    try { renderer.initTexture(tex(name)); } catch (e) { return; }
  }
}

// Once the game can be played, the rest follows in the order it is likely to be wanted: the next level, the sounds,
// then what the levels after it need. A tap on PLAY only waits for its own stage.
async function fetchTheRest() {
  const { index, mode } = app.level >= 0 ? { index: app.level, mode: app.mode } : nextUp(save, LEVELS.length);
  const first = needs(STAGES[mode][index]), world = LEVELS[index].world;
  const quietly = (job) => job.catch(() => {});             // whoever needs it later asks again and gets to see the error
  await quietly(readyAll(first, true));
  handToGpu(first.flatMap((name) => loader.names(name)));
  if (SOUNDTRACK) await Promise.all([quietly(loader.file('audio/sfx.mp3', true)), quietly(loader.file('audio/title.mp3', true))]);
  if (SOUNDTRACK) await quietly(loader.file(`audio/world${world}.mp3`, true));
  for (let k = 1; k <= LEVELS.length; k++) await quietly(readyAll(needs(LEVELS[(index + k) % LEVELS.length]), true));
  await quietly(readyAll(Object.keys(loader.files), true));
}

// The sheet that says the game did not start. It uses only what every release of the page has had (the sheet and
// its two lines), and makes its own button if the page has none: the page may be an older one than this script.
function sheet(message, detail, again) {
  const box = document.getElementById('fatal'), msg = document.getElementById('fatal-msg'), more = document.getElementById('fatal-detail');
  if (!box || !msg) return;
  msg.textContent = message;
  if (more) more.textContent = detail || '';
  let button = document.getElementById('fatal-again');
  if (again && !button && box.firstElementChild) { button = document.createElement('button'); button.id = 'fatal-again'; button.type = 'button'; button.textContent = 'LOAD IT AGAIN'; button.style.cssText = 'display:block;margin:18px auto 0;padding:10px 22px 12px;border:0;border-radius:999px;font:inherit'; box.firstElementChild.appendChild(button); }
  if (button) { button.hidden = !again; button.onclick = again || null; }
  box.hidden = false;
}
// The page and this script are two files, and a browser can end up holding one from a release and the other from
// the next: a copy of either that it kept. Each names the build it was made in. If the names differ, nothing of
// the game is started: this script would look for parts the page does not have (that is how a release once showed
// "the game needs WebGL2" on a phone that lacked nothing). The page is loaded again, once; if the two still do not
// match, the sheet says so and offers a fresh address, which no kept copy can answer.
const MIXED = 'terds-mixed';
class Mixed extends Error {}
function mixedUp() {
  let tried = true;
  try { tried = sessionStorage.getItem(MIXED) === MADE; sessionStorage.setItem(MIXED, MADE); } catch (e) { /* no storage to remember the try in: do not go round in circles */ }
  if (!tried) { location.reload(); return; }
  loader.close();
  sheet('Two versions of the game got mixed up in this browser. Loading it again sorts that out.', `page ${loader.made || 'unnamed'}, script ${MADE}`,
    () => { const url = new URL(location.href); url.searchParams.set('fresh', MADE + '-' + Date.now().toString(36)); location.replace(url.href); });
}
function fail(e) {
  if (e instanceof Mixed) { mixedUp(); throw e; }
  loader.close();
  const detail = String((e && e.message) || e);
  // Only say the browser lacks something when it does: the graphics device would not start, or there is no WebAssembly.
  const needs = e && e.needs === 'graphics' ? 'The game needs WebGL2 or WebGPU, and this browser would not start either. Try another browser or update this one.'
    : typeof WebAssembly !== 'object' ? 'The game needs WebAssembly, which this browser does not have. Try another browser or update this one.' : '';
  sheet(needs || 'The game could not start. That is a fault in the game, not in your browser or your phone.', detail, needs ? null : () => location.reload());
  console.error('Angry Terds failed to start: ' + ((e && e.stack) || e));
  throw e;
}

for (const path of ['three.js', 'app.js']) loader.here(path);
const hot = globalThis.claude && globalThis.claude.hot;
const ready = (loader.made !== MADE ? Promise.reject(new Mixed(`page ${loader.made || 'unnamed'}, script ${MADE}`))
  : (hot && hot.ready ? new Promise((resolve) => hot.ready((data) => resolve(data || {}))) : Promise.resolve((hot && hot.data) || {})).then(boot)
    .then((value) => { try { sessionStorage.removeItem(MIXED); } catch (e) { /* nothing was remembered */ } return value; }))
  .catch(fail);

// Test hooks (see docs/CONTRACT.md section 6). In test mode nothing runs on its own: the test steps the clock.
globalThis.__terd = {
  ready,
  frame(n = 1, dt = DT) {
    for (let i = 0; i < n; i++) tick(dt);
    if (renderer.info && renderer.info.reset) renderer.info.reset();
    draw();
    return this.state();
  },
  goto(i, mode = 0) { startLevel(i, mode); return this.state(); },
  endless(run) { if (run) save.endless.run = run; startEndless(); return this.state(); },
  daily(day) { startDaily(day); return this.state(); },
  saved() { return packSave(save, IDS); },
  beatAll() { save.stars.fill(1); save.unlocked = LEVELS.length; },
  needs() { return needs(app.stage); },
  menu() { showTitle(); },
  /** The Workshop: opens it, optionally on a build; bench() says what is on it. */
  workshop(build) { if (build) { shop.build = build; shop.proof = null; shop.name = ''; } openWorkshop(); return this.bench(); },
  bench() { return { build: editor.build, proof: shop.proof, name: shop.name, note: document.getElementById('ed-note').textContent, ask: !document.getElementById('ed-ask').hidden }; },
  /** Where a point of the stage is on the screen, for tapping it. */
  at(x, y) { const p = rig.worldToScreen(x, y, { x: 0, y: 0 }); return [p.x, p.y]; },
  openCode(text) { openCode(text); return this.state(); },
  last() { return lastGame && { ref: lastGame.ref, score: lastGame.score, won: lastGame.won, shots: lastGame.tape.length, code: packReplay(lastGame) }; },
  watching() { return !!game.player; },
  /** How many dots of the player's own aiming arc are on show. */
  arcDots() { let n = 0; const m = new Float32Array(16); for (let i = 0; i < game.aimDots.count; i++) { game.aimDots.getMatrixAt(i, { toArray: () => m, fromArray(a, o) { for (let k = 0; k < 16; k++) m[k] = a[o + k]; return this; } }); if (Math.abs(m[0]) > 0.01) n++; } return n; },
  /** What the hint line said when the first long-range stage of this visit was loaded ('' if none was yet). */
  firstWideHint() { return game.wideHint || ''; },
  /** The Royal Decree: what the sheet shows and what is ready to be played. */
  decree() { return { shown: !document.getElementById('decree').hidden, title: document.getElementById('decree-h').textContent, words: document.getElementById('decree-words').textContent, terms: [...document.querySelectorAll('#decree-terms li')].map((li) => li.textContent),
    status: document.getElementById('decree-status').textContent, go: document.getElementById('decree-go-label').textContent, button: !document.getElementById('btn-decree').hidden, ready: decree && { rule: decree.rule, stars: decree.stage.stars, ammo: decree.stage.ammo, twist: decree.stage.twist ? decree.stage.twist.key : '' }, playing: app.kind === 'decree' && app.decree ? app.decree.rule : null }; },
  /** Makes the throw the Coach advised, tap and all, and runs the game until it is the next throw's turn or over. */
  follow(maxFrames = 4000) {
    const s = game.session, shot = advice;
    if (!shot || !game.fire(shot.angle, shot.power)) return null;
    let tapAt = shot.tapFrame == null || shot.tapFrame < 0 ? -1 : s.frame + shot.tapFrame, guard = 0;
    while (!s.result && guard++ < maxFrames && !(s.phase === 'aim' && s.core.settled && guard > 5)) {
      if (tapAt >= 0 && s.frame >= tapAt) { tapAt = -1; game.tap(); }
      game.stepOnce();
    }
    return this.state();
  },
  /** The Coach: what he says and shows right now. */
  coach() { const box = document.getElementById('coach'); return { shown: !box.hidden, busy: box.classList.contains('busy'), text: document.getElementById('coach-text').textContent, sub: document.getElementById('coach-sub').textContent, ask: !document.getElementById('coach-ask').hidden, stop: !document.getElementById('coach-stop').hidden, advice: advice && { angle: advice.angle, power: advice.power, tapFrame: advice.tapFrame, won: advice.out.won, kills: advice.out.kills }, thinking: game.thinking }; },
  /** A replay code whose game was never finished: one weak throw on the first stage, and then nothing. */
  cutCode() { return packReplay({ ref: { stage: LEVELS[0].id }, score: 0, stars: 0, tape: [{ f: 90, k: LEVELS[0].ammo[0], a: 12000, p: 1500, t: -1 }] }); },
  levels() { showLevels(); },
  skipIntro() { game.introT = 0; game.frameIdle(); rig.snap(); if (game.onReady) game.onReady(); },
  solution() { return (game.level && game.level.solution) || []; },
  levelList(mode = 0) { return STAGES[mode].map((l) => ({ id: l.id, name: l.name, world: l.world, ammo: l.ammo.slice(), enemies: l.enemies.map((e) => e.k), wheel: !!l.wheel, rings: (l.bumpers || []).filter((b) => b.k === 1).length, pads: (l.bumpers || []).filter((b) => b.k === 2).length, jets: (l.jets || []).length, drains: (l.portals || []).length, blades: (l.rotors || []).length, boats: (l.movers || []).filter((m) => m.skin).length, pickups: (l.pickups || []).length, twist: l.twist ? l.twist.key : null, lifts: (l.movers || []).filter((m) => m.k === 3).length })); },
  fire(angleDeg, power01) { return game.fire((angleDeg * Math.PI) / 180, power01); },
  tap() { return game.tap(); },
  tapOrSkip() { return game.tapOrSkip(); },
  aim() { const a = game.aim; return { active: a.active, keys: a.keys, angle: a.angle, power: a.power, lastPower: a.lastPower, maxPx: a.maxPx, fast: game.fast }; },
  motion() { return game.motion(); },
  /** Velocity of the terd in play, bouncing or flying. */
  terd() { for (const v of game.views.values()) if (v.cls === 3) return { x: v.x, y: v.y, vx: v.vx, vy: v.vy, fuse: v.fuse }; return null; },
  sound() { return audio.stats(); },
  select(kind) { return game.selectAmmo(kind); },
  setTier(t) { setTier(t); },
  // Replays a stored solution with the canonical policy used by tools/solve.mjs:
  // 60 frames (plus the throw's `wait`) after the level loads or after each return to 'aim', then fire; tapFrame steps later, tap.
  replay(solution, maxFrames = 6000) {
    const s = game.session;
    let shot = 0, fireAt = 60, tapAt = -1, guard = 0;
    while (!s.result && guard++ < maxFrames) {
      if (s.phase === 'aim' && shot < solution.length && s.frame >= fireAt + (solution[shot].wait || 0)) {
        const sol = solution[shot++];
        game.fire(sol.angle, sol.power);
        tapAt = sol.tapFrame == null ? -1 : s.frame + sol.tapFrame;
      }
      if (tapAt >= 0 && s.frame >= tapAt) { tapAt = -1; game.tap(); }
      const before = s.phase;
      game.stepOnce();
      if (before === 'flight' && s.phase === 'aim') fireAt = s.frame + 60;
    }
    return this.state();
  },
  state() {
    const s = game && game.session;
    if (!s) return { screen: app.screen, mode: game ? game.mode : 'none', selected: app.selected };
    return { screen: app.screen, mode: game.mode, kindOf: app.kind, version: app.mode, stage: app.stage && app.stage.id, level: app.level, phase: s.phase, kind: s.currentKind, score: s.score, enemies: s.enemiesAlive, ammoLeft: s.ammoLeft, frame: s.frame,
      ended: game.ended, paused: game.paused, result: s.result, bodies: core.bodyCount, tier: app.tier, saveStars: save.stars.slice(), unlocked: save.unlocked, run: save.endless.run, dailyDone: save.daily };
  },
  info() { return { backend: app.backend, tier: app.tier, ...renderInfo(renderer) }; },
  /** Offline play (the site only): its state, and saving the rest now. */
  offline: () => (offline ? { ...offline.state, words: offline.words() } : null),
  offlineSave: () => (offline ? offline.save({ asked: true }).then((state) => ({ ...state })) : null),
  /** The Daily board (the site only): what its sheet shows; opening it for a day. null where there is no board. */
  board: () => (board ? { open: !document.getElementById('board').hidden, day: boardView ? boardView.day : null, sim: SIM, status: document.getElementById('board-status').textContent, bad: document.getElementById('board-status').classList.contains('bad'),
    post: !document.getElementById('btn-board-post').hidden, door: !document.getElementById('btn-trophies-board').hidden,
    rows: [...document.querySelectorAll('#board-list button')].map((b) => ({ place: b.children[0].textContent, name: b.children[1].textContent, score: b.children[2].textContent, state: b.className })) } : null),
  boardOpen: (day) => openBoard(day),
};
