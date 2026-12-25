"""End-to-end check of dist/index.html in headless Chromium (pip install playwright).

Run: python3 tests/e2e.py   Exits non-zero on any failure. Readbacks land in tests/out/.
"""
import asyncio, json, base64, pathlib
from playwright.async_api import async_playwright
GPU = ['--enable-unsafe-webgpu', '--enable-features=Vulkan,WebGPU', '--use-vulkan=swiftshader', '--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-vulkan-surface']
ROOT = pathlib.Path(__file__).resolve().parent.parent
# the page fetches its two vector stores from beside itself, which needs http rather than file://
import functools, http.server, threading
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
SERVER = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(ROOT / 'dist')))
threading.Thread(target=SERVER.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{SERVER.server_address[1]}/index.html'
OUT = ROOT / 'tests' / 'out'
OUT.mkdir(exist_ok=True)
CHROME = '/usr/bin/google-chrome'   # any Chromium build; WebGPU here runs on SwiftShader
SNAP = """async () => { const s = await __reef.snap('final'); const c = document.createElement('canvas'); c.width = s.w; c.height = s.h;
  c.getContext('2d').putImageData(new ImageData(s.data, s.w, s.h), 0, 0); return c.toDataURL('image/png').split(',')[1]; }"""
ok = True
def check(name, cond, extra=''):
    global ok
    ok = ok and bool(cond)
    print(('PASS ' if cond else 'FAIL ') + name + (' ' + str(extra) if extra else ''))
async def boot(pg, keep=False):
    # the page opens on the Christmas tree; most checks want a still reef, so settle there unless told to keep what loaded
    await pg.evaluate("__reef.boot")
    if keep == 'studio': await pg.evaluate("__reef.set('scene','studio')")
    if not keep:
        await pg.evaluate("__reef.set('demo','off')"); await pg.evaluate("__reef.set('scene','reef')")
async def main():
    async with async_playwright() as p:
        # 1. every renderer x scene with the whole effect chain switched on
        b = await p.chromium.launch(executable_path=CHROME, args=GPU)
        pg = await b.new_page(viewport={'width': 390, 'height': 760}, device_scale_factor=3)
        logs = []
        pg.on('console', lambda m: logs.append(m.type + ': ' + m.text[:200]) if m.type in ('error', 'warning') and 'ReadPixels' not in m.text and 'running under WebGL2' not in m.text else None)
        pg.on('pageerror', lambda e: logs.append('pageerror: ' + str(e)))
        await pg.goto(URL); await boot(pg)
        a = await pg.evaluate("__reef.active"); check('boots on WebGPU + WASM', a['renderer'] == 'webgpu' and a['engine'] == 'wasm', a)
        for k, v in [('mirror', 'kaleido'), ('trails', 60), ('glyphs', 'code'), ('look', 'vapor'), ('hue', 90), ('cycle', 'fast'), ('back', 'dusk')]:
            await pg.evaluate(f"__reef.set('{k}', {json.dumps(v)})")
        for r in ['webgpu', 'webgl', 'canvas']:
            await pg.evaluate(f"__reef.set('renderer','{r}')")
            for sc in ['jelly', 'tree', 'rain', 'fire', 'galaxy', 'synth', 'sculpt', 'studio', 'reef']:
                await pg.evaluate(f"__reef.set('scene','{sc}')")
                for acc in ['0', '1', '3']:
                    await pg.evaluate(f"__reef.set('pc','{acc}')")
                    await pg.evaluate("__reef.eng.lure(__reef.eng.W * 0.3, 0.3); __reef.advance(0.5)")
                a = await pg.evaluate("__reef.active")
                txt = await pg.evaluate("__reef.text()")
                good = a['renderer'] == r and a['scene'] == sc and a['glyphs'] > 300 and all(31 < ord(c) < 127 or c == '\n' for c in txt)
                # kaleido: every row reads the same as its mirror row count, and the code glyph set is all that is left
                allowed = set(' .:;=<>(){}[]/\\|-_#&%@')
                good = good and set(txt.replace('\n', '')) <= allowed
                check(f'{r:6} {sc:6} effects on', good, f"grid {a['cols']}x{a['rows']} glyphs {a['glyphs']}")
        await pg.evaluate("__reef.set('renderer','webgpu')")
        await pg.evaluate("__reef.set('scene','jelly')"); await pg.evaluate("__reef.advance(2)")
        open(OUT / 'gpu_fx.png', 'wb').write(base64.b64decode(await pg.evaluate(SNAP)))
        await pg.evaluate("__reef.act('reset')"); await pg.evaluate("__reef.set('scene','rain')"); await pg.evaluate("__reef.set('look','sunset')"); await pg.evaluate("__reef.set('pc','2')"); await pg.evaluate("__reef.advance(2)")
        open(OUT / 'gpu_rain.png', 'wb').write(base64.b64decode(await pg.evaluate(SNAP)))
        o = await pg.evaluate("__reef.opts")
        check('reset restores defaults', o['look'] == 'sunset' and o['mirror'] == 'off' and o['trails'] == 0 and o['glyphs'] == 'classic' and o['hue'] == 0)
        check('no console errors or warnings (GPU run)', not logs, logs[:5])
        await b.close()

        # 2. the real controls, on a touch phone
        b = await p.chromium.launch(executable_path=CHROME, args=GPU[3:])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
        pg = await ctx.new_page(); logs = []
        pg.on('console', lambda m: logs.append(m.type + ': ' + m.text[:200]) if m.type in ('error', 'warning') and 'ReadPixels' not in m.text and 'running under WebGL2' not in m.text and 'adapter' not in m.text else None)
        pg.on('pageerror', lambda e: logs.append('pageerror: ' + str(e)))
        await pg.goto(URL); await boot(pg)
        st = lambda: pg.evaluate("__reef.opts")
        await pg.tap('#scenes button[data-scene="rain"]'); await pg.wait_for_timeout(300)
        check('scene chip switches scene', (await pg.evaluate("__reef.active"))['scene'] == 'rain')
        check('chip shows pressed', await pg.evaluate("document.querySelector('#scenes button[data-scene=rain]').getAttribute('aria-pressed')") == 'true')
        await pg.tap('#b-options'); await pg.wait_for_timeout(350)
        box = await pg.evaluate("(() => { const r = document.querySelector('canvas').getBoundingClientRect(), s = document.getElementById('sheet').getBoundingClientRect(); return [r.bottom, s.top, r.width]; })()")
        check('the preview stays full screen behind the sheet', box[2] == 390 and box[0] > box[1] + 200 and await pg.evaluate("getComputedStyle(document.getElementById('mount')).transform") == 'none', box)
        check('dock hidden while the sheet is open', await pg.evaluate("getComputedStyle(document.getElementById('dock')).display") == 'none')
        tabs = await pg.evaluate("[...document.querySelectorAll('#tabs button')].map(b => { const r = b.getBoundingClientRect(); return [b.textContent, Math.round(r.left), Math.round(r.right), b.scrollWidth <= b.clientWidth + 1]; })")
        check('all five tabs fit on screen', len(tabs) == 5 and tabs[-1][2] <= 390 and all(t[3] for t in tabs), tabs)
        small = await pg.evaluate("[...document.querySelectorAll('#sheet button, #sheet .seg label, #dock button')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 36).map(e => e.textContent)")
        check('touch targets at least 36 px tall', not small, small)
        await pg.tap('label[for="o-pc-2"]'); await pg.tap('label[for="o-pa-2_4"]'); await pg.wait_for_timeout(300)
        o = await st(); check('scene tab: umbrella colour and rain amount', o['sc']['rain'] == '2' and o['sa']['rain'] == '2.4', [o['sc'], o['sa']])
        seed0 = o['seed']; await pg.tap('button[data-act="shuffle"]'); await pg.wait_for_timeout(300)
        check('shuffle picks a new seed', (await st())['seed'] != seed0, await pg.evaluate("document.getElementById('x-shuffle').textContent"))
        await pg.tap('#t-motion'); await pg.tap('label[for="o-mirror-kaleido"]')
        await pg.evaluate("(() => { const e = document.getElementById('o-trails'); e.value = 45; e.dispatchEvent(new Event('input', { bubbles: true })); })()")
        o = await st(); check('motion tab: mirror and trails', o['mirror'] == 'kaleido' and o['trails'] == 45 and await pg.evaluate("document.getElementById('v-trails').textContent") == '45%')
        await pg.tap('#t-glyph'); await pg.tap('#o-words'); await pg.fill('#o-words', ''); await pg.type('#o-words', 'ruv net'); await pg.wait_for_timeout(200)
        o = await st(); txt = await pg.evaluate("__reef.text()")
        check('glyph tab: typing words selects Words and draws with them', o['glyphs'] == 'words' and o['words'] == 'ruv net' and 'ruvnet' in txt and await pg.evaluate("document.getElementById('o-glyphs-words').checked"))
        await pg.tap('label[for="o-font-vt"]'); await pg.tap('label[for="o-density-2"]'); await pg.wait_for_timeout(500)
        o = await st(); a = await pg.evaluate("__reef.active"); check('glyph tab: font and density', o['font'] == 'vt' and o['density'] == '2' and a['cols'] > 150, f"{a['cols']}x{a['rows']}")
        await pg.tap('#t-colour'); await pg.tap('label[for="o-look-thermal"]'); await pg.tap('label[for="o-cycle-slow"]'); await pg.tap('label[for="o-back-moss"]'); await pg.tap('label[for="o-crt-on"]')
        o = await st(); check('colour tab: look, cycle, backdrop, CRT', [o['look'], o['cycle'], o['back'], o['crt']] == ['thermal', 'slow', 'moss', 'on'])
        await pg.tap('#t-system'); note = await pg.evaluate("document.getElementById('note').textContent")
        check('system tab reports the backend', 'WebGL' in note and 'WASM' in note, note[:70])
        t0 = await pg.evaluate("__reef.eng.t"); await pg.wait_for_timeout(1200); t1 = await pg.evaluate("__reef.eng.t")
        check('animation keeps running with every effect on', t1 - t0 > 0.6, f'{t1 - t0:.2f}s of sim in 1.2s, work {(await pg.evaluate("__reef.active"))["work"]:.1f} ms')
        await pg.tap('#b-close'); await pg.wait_for_timeout(350)
        check('close restores the full canvas and dock', await pg.evaluate("document.getElementById('sheet').hidden && getComputedStyle(document.getElementById('dock')).display !== 'none' && getComputedStyle(document.getElementById('mount')).transform === 'none'"))
        await pg.touchscreen.tap(190, 200); await pg.wait_for_timeout(100)
        await pg.tap('#b-hide'); await pg.wait_for_timeout(350)
        check('hide clears the screen', await pg.evaluate("getComputedStyle(document.getElementById('dock')).opacity === '0' && !document.getElementById('b-show').hidden"))
        await pg.tap('#b-show'); await pg.wait_for_timeout(350)
        check('show brings the controls back', await pg.evaluate("getComputedStyle(document.getElementById('dock')).opacity === '1' && document.getElementById('b-show').hidden"))
        await pg.tap('#b-stats'); check('stats pill opens the detail row', await pg.evaluate("!document.getElementById('stats').hidden && /WebGL \\+ WASM/.test(document.getElementById('stats').textContent)"))
        seen = set()
        for i in range(8):
            await pg.tap('#b-remix'); await pg.wait_for_timeout(250); o = await st(); seen.add((o['look'], o['glyphs'], o['mirror'], o['hue'], o['back']))
            txt = await pg.evaluate("__reef.text()")
            if not all(31 < ord(c) < 127 or c == '\n' for c in txt): check('remix output stays ASCII', False)
        check('remix gives varied combinations', len(seen) >= 5, f'{len(seen)} distinct of 8, toast: ' + await pg.evaluate("document.getElementById('hint').textContent"))
        # reset: three scopes from the dock, each undoable
        check('remix can be undone', await pg.evaluate("!document.getElementById('b-undo').disabled"))
        await pg.evaluate("__reef.set('scene','jelly')"); await pg.evaluate("__reef.set('pa','5')"); await pg.evaluate("__reef.set('speed',150)")
        await pg.evaluate("__reef.set('look','vapor')"); await pg.evaluate("__reef.set('mirror','kaleido')"); await pg.evaluate("__reef.set('trails',40)")
        check('reset choices stay folded until asked for', await pg.evaluate("document.getElementById('resets').hidden"))
        await pg.tap('#b-reset'); await pg.wait_for_timeout(150)
        fit = await pg.evaluate("[...document.querySelectorAll('#resets button, .actions button')].every(b => b.scrollWidth <= b.clientWidth + 1 && b.getBoundingClientRect().height >= 36)")
        check('the reset row opens and every dock label fits its cell', await pg.evaluate("!document.getElementById('resets').hidden") and fit)
        await pg.tap('#resets button[data-act="resetlook"]'); await pg.wait_for_timeout(300); o = await st()
        check('Reset Look clears the look and keeps the scene', [o['look'], o['mirror'], o['trails'], o['glyphs']] == ['natural', 'off', 0, 'classic'] and o['scene'] == 'jelly' and o['sa']['jelly'] == '5' and o['speed'] == 150, [o['look'], o['scene'], o['sa']['jelly']])
        await pg.tap('#b-undo'); await pg.wait_for_timeout(300); o = await st()
        check('Undo brings the look back', [o['look'], o['mirror'], o['trails']] == ['vapor', 'kaleido', 40])
        await pg.tap('#resets button[data-act="resetscene"]'); await pg.wait_for_timeout(300); o = await st()
        check('Reset Scene clears this scene only', o['sa']['jelly'] == '3' and o['speed'] == 100 and o['seed'] == 7 and o['look'] == 'vapor' and o['sa']['rain'] == '2.4', [o['sa'], o['look']])
        await pg.tap('#resets button[data-act="reset"]'); await pg.wait_for_timeout(400); o = await st()
        check('Reset All returns to the Christmas tree', o['scene'] == 'tree' and o['demo'] == 'on' and o['sa']['rain'] == '1' and o['density'] == '1' and (await pg.evaluate("__reef.active"))['scene'] == 'tree')
        await pg.tap('#b-undo'); await pg.wait_for_timeout(400); o = await st()
        check('Undo after Reset All restores everything', o['scene'] == 'jelly' and o['look'] == 'vapor' and o['sa']['rain'] == '2.4' and (await pg.evaluate("__reef.active"))['scene'] == 'jelly')
        radius = await pg.evaluate("[...document.querySelectorAll('#dock button, #b-stats, #hint')].map(e => getComputedStyle(e).borderTopLeftRadius).filter(r => r !== '0px').length")
        check('dock cells are square and framed', radius == 0 and await pg.evaluate("getComputedStyle(document.getElementById('dock')).borderTopStyle === 'solid' && getComputedStyle(document.getElementById('dock'), '::before').content === '\"+\"'"))
        icons = await pg.evaluate("[...document.querySelectorAll('.actions button')].map(b => { const s = b.querySelector('svg'); return !!s && s.getBoundingClientRect().width === 16 && getComputedStyle(s).stroke === getComputedStyle(b).color && b.querySelector('span').textContent.length > 0; })")
        check('each action cell carries a one-colour icon over its label', icons == [True] * 6, icons)
        await pg.evaluate("document.getElementById('scenes').scrollLeft = 0"); await pg.wait_for_timeout(150)
        ar = await pg.evaluate("[document.getElementById('b-prev').disabled, document.getElementById('b-next').disabled]")
        await pg.tap('#b-next'); await pg.wait_for_timeout(700); x1 = await pg.evaluate("document.getElementById('scenes').scrollLeft")
        await pg.tap('#b-next'); await pg.wait_for_timeout(900)
        ar2 = await pg.evaluate("[document.getElementById('b-prev').disabled, document.getElementById('b-next').disabled]")
        await pg.tap('#b-prev'); await pg.wait_for_timeout(700); x2 = await pg.evaluate("document.getElementById('scenes').scrollLeft")
        check('the arrows page the scene row and dim at each end', ar == [True, False] and x1 > 100 and ar2 == [False, True] and x2 < await pg.evaluate("document.getElementById('scenes').scrollWidth - document.getElementById('scenes').clientWidth"), [ar, x1, ar2, x2])
        h0 = await pg.evaluate("document.querySelector('.actions button').getBoundingClientRect().height")
        await pg.evaluate("__reef.set('ui','xl')"); await pg.evaluate("__reef.set('uifont','sans')"); await pg.wait_for_timeout(200)
        big = await pg.evaluate("({ h: document.querySelector('.actions button').getBoundingClientRect().height, fits: [...document.querySelectorAll('.actions button')].every(b => b.scrollWidth <= b.clientWidth + 1), right: document.getElementById('dock').getBoundingClientRect().right, tabs: (document.getElementById('b-options').click(), [...document.querySelectorAll('#tabs button')].every(b => b.scrollWidth <= b.clientWidth + 1) && (document.getElementById('b-close').click(), true)), font: getComputedStyle(document.getElementById('b-options')).fontFamily })")
        check('Menu size and Menu font scale and restyle the controls without clipping', big['h'] > h0 * 1.2 and big['fits'] and big['tabs'] and big['right'] <= 390 and big['font'].startswith('system-ui'), big)
        await pg.evaluate("__reef.set('density','0.25')"); c0 = (await pg.evaluate("__reef.active"))['cols']
        check('Glyph size Huge draws far fewer, larger glyphs', 40 < c0 < 80, c0)
        await pg.evaluate("__reef.set('density','1')"); await pg.evaluate("__reef.set('ui','m')"); await pg.evaluate("__reef.set('uifont','mono')")
        await pg.tap('#b-reset')
        await pg.tap('#b-pause'); t0 = await pg.evaluate("__reef.eng.t"); await pg.wait_for_timeout(400)
        check('pause stops the simulation', await pg.evaluate("__reef.eng.t") == t0 and await pg.evaluate("document.getElementById('b-pause').textContent") == 'Play')
        await pg.evaluate("__reef.set('look','amber')"); await pg.evaluate("__reef.set('pc','3')")
        saved = await st(); await pg.reload(); await boot(pg, True); o = await st()
        check('options persist across reload', all(o[k] == saved[k] for k in ['scene', 'look', 'glyphs', 'words', 'font', 'trails', 'mirror', 'hue', 'cycle', 'back', 'seed', 'density', 'crt']) and o['sc'] == saved['sc'])
        # options saved by the previous version of the page still load
        await pg.evaluate("localStorage.setItem('glyph-reef-options', JSON.stringify({scene:'tree', renderer:'auto', engine:'wasm', density:'1', look:'phosphor', crt:'on', bloom:80, current:120, speed:150, sa:{reef:'3',jelly:'5',tree:'1',rain:'1'}, sb:{reef:'1',jelly:'1',tree:'2.4',rain:'1'}}))")
        await pg.reload(); await boot(pg, True); o = await st(); a = await pg.evaluate("__reef.active")
        check('older saved options still load, and open on the tree once', a['scene'] == 'tree' and o['demo'] == 'on' and o['bloom'] == 80 and o['sa']['tree'] == '1' and o['glyphs'] == 'classic' and o['seed'] == 7)
        await pg.evaluate("localStorage.setItem('glyph-reef-options', '{\"scene\":\"nope\",\"hue\":\"x\",\"trails\":900,\"words\":17,\"seed\":-4,\"sc\":{\"reef\":\"99\"}}')")
        await pg.reload(); await boot(pg, True); o = await st()
        check('garbage in storage is ignored', o['scene'] == 'tree' and o['hue'] == 0 and o['trails'] == 0 and o['words'] == 'GLYPH REEF' and o['seed'] == 7 and o['sc']['reef'] == '0')
        check('no console errors or warnings (phone run)', not logs, logs[:5])
        await b.close()

        # 3. no GPU at all, reduced motion, JavaScript engine
        b = await p.chromium.launch(executable_path=CHROME, args=['--disable-3d-apis', '--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 760}, device_scale_factor=2, reduced_motion='reduce')
        pg = await ctx.new_page(); logs = []
        pg.on('pageerror', lambda e: logs.append('pageerror: ' + str(e)))
        await pg.goto(URL); await boot(pg)
        for k, v in [('scene', 'rain'), ('look', 'vapor'), ('hue', 120), ('glyphs', 'binary'), ('mirror', 'mirror'), ('trails', 50)]: await pg.evaluate(f"__reef.set('{k}', {json.dumps(v)})")
        await pg.wait_for_timeout(300)
        t1 = await pg.evaluate("__reef.eng.t"); await pg.wait_for_timeout(400); t2 = await pg.evaluate("__reef.eng.t")
        a = await pg.evaluate("__reef.active"); txt = await pg.evaluate("__reef.text()")
        check('Canvas fallback with reduced motion starts paused', a['renderer'] == 'canvas' and t1 == t2 and set(txt.replace('\n', '')) <= set(' .10'), a)
        await pg.evaluate("__reef.advance(1)"); await pg.screenshot(path=str(OUT / 'canvas.jpg'), type='jpeg', quality=88)
        await pg.evaluate("__reef.set('engine','js')"); a = await pg.evaluate("__reef.active")
        dis = await pg.evaluate("[...document.querySelectorAll('#scenes button:disabled')].map(e => e.textContent)")
        check('the JavaScript engine keeps the scene and locks nothing', a['engine'] == 'js' and a['scene'] == 'rain' and dis == [], [a['scene'], dis])
        await pg.click('#b-remix'); await pg.wait_for_timeout(300); await pg.evaluate("__reef.advance(0.5)")
        check('remix works on the JavaScript engine', (await pg.evaluate("__reef.active"))['glyphs'] > 300)
        check('no page errors (fallback run)', not logs, logs[:5])
        await b.close()
        # 4. the same core as JavaScript: frame-for-frame equal to WebAssembly, and a complete stand-in where WebAssembly is blocked
        b = await p.chromium.launch(executable_path=CHROME, args=GPU[3:])
        pg = await b.new_page(viewport={'width': 390, 'height': 844}, device_scale_factor=2); logs = []
        pg.on('pageerror', lambda e: logs.append('pageerror: ' + str(e)))
        await pg.goto(URL); await boot(pg); await pg.evaluate("__reef.set('live','off')"); await pg.evaluate("document.getElementById('b-pause').click()")
        FRAME = "(async () => { const out = {}; for (const e of ['wasm', 'js']) { await __reef.set('engine', e); __reef.advance(1.5); __reef.eng.lure(__reef.eng.W * 0.3, 0.4); __reef.advance(0.5); out[e] = __reef.text(); out[e + 'k'] = __reef.active.engine; } return out; })()"
        for sc in ['reef', 'jelly', 'tree', 'rain', 'fire', 'galaxy', 'synth', 'sculpt', 'studio']:
            await pg.evaluate(f"__reef.set('scene','{sc}')")
            f = await pg.evaluate(FRAME)
            check(f'{sc:6} JavaScript frame equals the WebAssembly frame', f['wasmk'] == 'wasm' and f['jsk'] == 'js' and f['wasm'] == f['js'] and len(f['js']) > 400, len(f['js']))
        await pg.evaluate("__reef.set('scene','reef')"); await pg.evaluate("document.getElementById('b-pause').click()"); await pg.wait_for_timeout(4000)
        wk = (await pg.evaluate("__reef.active"))['work']
        check('the JavaScript reef keeps up once warm', wk < 13, f'{wk:.1f} ms a frame in headless Chromium')
        check('no page errors (parity run)', not logs, logs[:5]); await b.close()

        b = await p.chromium.launch(executable_path=CHROME, args=GPU[3:])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
        pg = await ctx.new_page(); logs = []
        pg.on('console', lambda m: logs.append(m.type + ': ' + m.text[:200]) if m.type in ('error', 'warning') and 'ReadPixels' not in m.text and 'running under WebGL2' not in m.text and 'adapter' not in m.text else None)
        pg.on('pageerror', lambda e: logs.append('pageerror: ' + str(e)))
        await pg.add_init_script("WebAssembly.instantiate = () => Promise.reject(new Error('blocked by policy')); WebAssembly.compile = WebAssembly.instantiate; WebAssembly.Module = function () { throw new Error('blocked by policy'); };")
        await pg.goto(URL); await boot(pg)
        a = await pg.evaluate("__reef.active"); dis = await pg.evaluate("[...document.querySelectorAll('#scenes button:disabled')].length")
        check('WebAssembly blocked: the page starts on the JavaScript core with every chip live', a['engine'] == 'js' and a['glyphs'] > 3000 and dis == 0 and await pg.evaluate("__reef.avail.wasm") is False, a)
        for sc, floor in [('studio', 1500), ('jelly', 800), ('tree', 3000), ('rain', 2500), ('fire', 1500), ('galaxy', 900), ('synth', 1500), ('sculpt', 1500), ('reef', 5000)]:
            await pg.tap(f'#scenes button[data-scene="{sc}"]'); await pg.wait_for_timeout(700)
            a = await pg.evaluate("__reef.active"); t0 = await pg.evaluate("__reef.eng.t"); await pg.wait_for_timeout(500); t1 = await pg.evaluate("__reef.eng.t")
            check(f'WebAssembly blocked: {sc:6} chip opens the scene and it animates', a['scene'] == sc and a['engine'] == 'js' and a['glyphs'] > floor and t1 > t0, f"{a['glyphs']} glyphs")
        await pg.tap('#scenes button[data-scene="studio"]'); await pg.wait_for_timeout(300)
        await pg.set_input_files('#f-image', str(ROOT / 'tests' / 'pictures' / 'photo.jpg')); await pg.wait_for_function("__reef.studio.canvas && __reef.opts.sample === -1"); await pg.wait_for_timeout(400)
        check('WebAssembly blocked: the studio still takes an upload', await pg.evaluate("__reef.active.scene === 'studio' && __reef.active.stat > 10 && __reef.studio.name === 'photo.jpg'"))
        await pg.tap('#b-options'); await pg.tap('#t-scene'); await pg.tap('label[for="o-pc-1"]'); await pg.tap('#t-system'); await pg.wait_for_timeout(200)
        note = await pg.evaluate("document.getElementById('note').textContent"); wasm_off = await pg.evaluate("document.getElementById('o-engine-wasm').disabled")
        check('WebAssembly blocked: the system tab says so plainly', 'does not allow WebAssembly (blocked by policy)' in note and 'Every scene works' in note and wasm_off, note[:120])
        check('no console errors or warnings (blocked run)', not logs, logs[:5]); await b.close()

        # a visit that saved Sim as JavaScript must come back with its scene, not a locked reef
        b = await p.chromium.launch(executable_path=CHROME, args=GPU[3:])
        pg = await b.new_page(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        await pg.add_init_script("try { if (!localStorage.getItem('glyph-reef-options')) localStorage.setItem('glyph-reef-options', JSON.stringify({ v:3, engine: 'js', scene: 'galaxy', sa: { galaxy: '5' } })); } catch (e) {}")
        await pg.goto(URL); await boot(pg, True); a = await pg.evaluate("__reef.active")
        check('saved Sim = JavaScript: the saved scene opens', a['engine'] == 'js' and a['scene'] == 'galaxy' and a['glyphs'] > 900, a)
        await pg.click('#scenes button[data-scene="sculpt"]'); await pg.wait_for_timeout(500)
        check('saved Sim = JavaScript: chips switch scenes', (await pg.evaluate("__reef.active"))['scene'] == 'sculpt')
        await b.close()

        # 5. the studio: upload, framing, tone, picture cycling, storage, drop, and saving through a stubbed host
        PICS = ROOT / 'tests' / 'pictures'
        HOST = """window.__saves = []; window.__mode = 'ok';
          window.claude = { use: async name => name !== 'downloads' ? null : ({ save: async req => {
            if (window.__mode !== 'ok') throw { code: window.__mode, message: 'stub' };
            const blob = req.data instanceof Blob ? req.data : new Blob([req.data]);
            const head = Array.from(new Uint8Array(await blob.slice(0, 4).arrayBuffer()));
            let lit = -1;
            if (req.data instanceof Blob) { const bmp = await createImageBitmap(blob), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
              const x = c.getContext('2d'); x.drawImage(bmp, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; lit = 0;
              for (let i = 0; i < d.length; i += 4 * 97) if (d[i] + d[i + 1] + d[i + 2] > 150) lit++; }
            window.__saves.push({ filename: req.filename, size: blob.size, head, lit }); return { status: 'saved' }; } }) };"""
        for label, args in [('WebGL', GPU[3:]), ('WebGPU', GPU)]:
            b = await p.chromium.launch(executable_path=CHROME, args=args)
            ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
            pg = await ctx.new_page(); logs = []
            pg.on('console', lambda m: logs.append(m.type + ': ' + m.text[:200]) if m.type in ('error', 'warning') and 'ReadPixels' not in m.text and 'running under WebGL2' not in m.text and 'adapter' not in m.text else None)
            pg.on('pageerror', lambda e: logs.append('pageerror: ' + str(e)))
            await pg.add_init_script(HOST)
            await pg.goto(URL); await boot(pg); await pg.wait_for_timeout(200)
            check(f'{label}: dock offers Save when the host can save', await pg.evaluate("document.getElementById('b-copy').textContent") == 'Save')
            await pg.tap('#b-copy'); await pg.wait_for_function("window.__saves.length === 1", timeout=15000)
            sv = await pg.evaluate("window.__saves[0]")
            check(f'{label}: Save hands over a real PNG of the frame', sv['head'] == [137, 80, 78, 71] and sv['size'] > 20000 and sv['lit'] > 200 and sv['filename'].endswith('.png'), {k: sv[k] for k in ('filename', 'size', 'lit')})
            if label == 'WebGPU':
                check('WebGPU: no console errors or warnings (save run)', not logs, logs[:5]); await b.close(); continue
            await pg.evaluate("__reef.act('savetxt')"); await pg.wait_for_function("window.__saves.length === 2", timeout=8000)
            sv = await pg.evaluate("window.__saves[1]"); check('Save text hands over the frame as .txt', sv['filename'].endswith('.txt') and sv['size'] > 1000, sv['filename'])
            await pg.evaluate("window.__mode = 'declined'"); await pg.tap('#b-copy'); await pg.wait_for_function("!/Preparing|saved/.test(document.getElementById('hint').textContent)", timeout=15000)
            check('a declined save says so and keeps the button', await pg.evaluate("document.getElementById('hint').textContent") == 'Save cancelled.' and await pg.evaluate("document.getElementById('b-copy').textContent") == 'Save')
            await pg.evaluate("window.__mode = 'unavailable'"); await pg.tap('#b-copy'); await pg.wait_for_function("!/Preparing|cancelled/.test(document.getElementById('hint').textContent)", timeout=15000)
            check('an unavailable host falls back to Copy', await pg.evaluate("document.getElementById('b-copy').textContent") == 'Copy', await pg.evaluate("document.getElementById('hint').textContent"))

            await pg.tap('#scenes button[data-scene="studio"]'); await pg.wait_for_timeout(300)
            a = await pg.evaluate("__reef.active")
            check('studio opens on a built-in picture, with its own bar', a['scene'] == 'studio' and a['glyphs'] > 1500 and await pg.evaluate("!document.getElementById('studio').hidden && document.getElementById('b-remove').hidden"), a['glyphs'])
            await pg.set_input_files('#f-image', str(PICS / 'photo.jpg')); await pg.wait_for_function("__reef.studio.canvas && __reef.opts.sample === -1"); await pg.evaluate("__reef.set('pa', '0')")
            st = await pg.evaluate("({ name: __reef.studio.name, light: __reef.studio.light, size: [__reef.studio.canvas.width, __reef.studio.canvas.height], inv: __reef.opts.sc.studio, ink: __reef.active.stat, rm: document.getElementById('b-remove').hidden })")
            check('upload: the picture is on show and Remove appears', st['name'] == 'photo.jpg' and not st['light'] and st['size'] == [900, 600] and st['inv'] != '4' and not st['rm'], st)
            # the sun is top right in the picture: find where the brightest cells sit
            SUN = "(() => { const t = __reef.text().split('\\n'); let sx = 0, sy = 0, n = 0; t.forEach((row, j) => { for (let i = 0; i < row.length; i++) if ('#8&@%'.includes(row[i])) { sx += i; sy += j; n++; } }); return n ? [sx / n / __reef.active.cols, sy / n / __reef.active.rows, n] : [0, 0, 0]; })()"
            fit = await pg.evaluate("__reef.active.stat"); sun = await pg.evaluate(SUN)
            check('upload: Fit shows the whole picture in a band, sun to the right', 15 < fit < 45 and sun[0] > 0.6 and 0.3 < sun[1] < 0.6, [round(fit, 1)] + [round(v, 2) for v in sun])
            await pg.evaluate("__reef.set('fit', 'fill')"); fill = await pg.evaluate("__reef.active.stat")
            check('upload: Fill covers the screen', fill > fit + 30, round(fill, 1))
            await pg.evaluate("__reef.set('exposure', -100)"); dark = await pg.evaluate("__reef.active.stat")
            await pg.evaluate("__reef.set('exposure', 0)"); await pg.evaluate("__reef.set('contrast', 250)"); hard = await pg.evaluate("__reef.active.stat")
            check('upload: exposure and contrast change the tone live', dark < fill - 15 and hard < fill - 5, [round(dark, 1), round(hard, 1)])
            await pg.evaluate("__reef.set('contrast', 100)")
            t0 = await pg.evaluate("__reef.text()"); await pg.touchscreen.tap(195, 420); await pg.wait_for_timeout(500); t1 = await pg.evaluate("__reef.text()")
            check('a tap ripples the picture', t0 != t1)
            seq = []
            for i in range(9):
                await pg.tap('#b-sample'); await pg.wait_for_timeout(250); seq.append(await pg.evaluate("__reef.opts.sample"))
            check('Next picture cycles through the eight samples and back to the upload', seq == [0, 1, 2, 3, 4, 5, 6, 7, -1], seq)
            await pg.reload(); await boot(pg, True)
            st = await pg.evaluate("({ has: !!__reef.studio.canvas, sample: __reef.opts.sample, name: __reef.studio.name, scene: __reef.active.scene, fit: __reef.opts.fit })")
            check('the picture and its framing survive a reload', st == {'has': True, 'sample': -1, 'name': 'photo.jpg', 'scene': 'studio', 'fit': 'fill'}, st)
            await pg.evaluate("__reef.set('fit', 'fit')")
            await pg.set_input_files('#f-image', str(PICS / 'lineart.png')); await pg.wait_for_function("__reef.studio.name === 'lineart.png'"); await pg.wait_for_timeout(300)
            st = await pg.evaluate("({ light: __reef.studio.light, inv: __reef.opts.sc.studio, ink: __reef.active.stat, hint: document.getElementById('hint').textContent })")
            check('line art on white turns Invert on and leaves the paper empty', st['light'] and st['inv'] == '4' and 1 < st['ink'] < 15, st)
            await pg.tap('#b-sample'); await pg.wait_for_timeout(250)
            check('moving to a sample turns Invert back off', await pg.evaluate("__reef.opts.sc.studio") == '0')
            await pg.set_input_files('#f-image', str(PICS / 'logo.png')); await pg.wait_for_function("__reef.studio.name === 'logo.png'"); await pg.wait_for_timeout(300)
            st = await pg.evaluate("({ light: __reef.studio.light, inv: __reef.opts.sc.studio, ink: __reef.active.stat })")
            check('a dark logo on a see-through background is put on paper and inverted', st['light'] and st['inv'] == '4' and 3 < st['ink'] < 40, st)
            # a dropped file takes the same path as the picker
            await pg.evaluate("""async () => { const c = document.createElement('canvas'); c.width = 320; c.height = 200; const x = c.getContext('2d'); x.fillStyle = '#103'; x.fillRect(0, 0, 320, 200); x.fillStyle = '#fc4'; x.fillRect(60, 40, 200, 120);
              const blob = await new Promise(r => c.toBlob(r, 'image/png')), dt = new DataTransfer(); dt.items.add(new File([blob], 'dropped.png', { type: 'image/png' }));
              document.getElementById('stage').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }""")
            await pg.wait_for_function("__reef.studio.name === 'dropped.png'"); await pg.wait_for_timeout(300)
            check('a dropped picture loads', await pg.evaluate("__reef.opts.sample === -1 && !__reef.studio.light && __reef.active.stat > 5"))
            await pg.evaluate("""() => { const dt = new DataTransfer(); dt.items.add(new File(['not a picture'], 'notes.txt', { type: 'text/plain' }));
              document.getElementById('stage').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }""")
            await pg.wait_for_timeout(300)
            check('a file that is not a picture is refused politely', await pg.evaluate("document.getElementById('hint').textContent") == 'That file is not an image.' and await pg.evaluate("__reef.studio.name") == 'dropped.png')
            await pg.tap('#b-options'); await pg.wait_for_timeout(350)
            rows = await pg.evaluate("[...document.querySelectorAll('#panel .lab')].map(e => e.firstChild.textContent)")
            check('the scene tab grows the studio rows', rows == ['Scene', 'Picture', 'Demo', 'Motion', 'Edges', 'Colour', '3D pictures', '3D glow', '3D glyphs', 'Glyph fit', 'Styles', 'Framing', 'Exposure', 'Contrast', 'Layout'] and await pg.evaluate("document.getElementById('x-image').textContent") == 'dropped.png', rows)
            await pg.tap('#a-remove'); await pg.wait_for_timeout(300)
            st = await pg.evaluate("({ has: !!__reef.studio.canvas, sample: __reef.opts.sample, stored: localStorage.getItem('glyph-reef-image'), off: document.getElementById('a-remove').disabled })")
            check('Remove clears the picture from the page and from storage', st == {'has': False, 'sample': 0, 'stored': None, 'off': True}, st)
            check('no console errors or warnings (studio run)', not logs, logs[:5])
            await b.close()
        # 7. the two vector stores: ruvector for glyph shapes, rvlite for style memory, and the plain scan when they cannot load
        b = await p.chromium.launch(executable_path=CHROME, args=GPU[3:])
        pg = await b.new_page(viewport={'width': 390, 'height': 844}, device_scale_factor=2); logs = []
        pg.on('console', lambda m: logs.append(m.type + ': ' + m.text[:200]) if m.type in ('error', 'warning') and 'ReadPixels' not in m.text and 'running under WebGL2' not in m.text and 'adapter' not in m.text else None)
        pg.on('pageerror', lambda e: logs.append('pageerror: ' + str(e)))
        await pg.goto(URL); await boot(pg); await pg.evaluate("__reef.stores()"); await pg.evaluate("__reef.set('scene','studio')"); await pg.evaluate("document.getElementById('b-pause').click()")
        s1 = await pg.evaluate("({ vec: !!__reef.rv.vec, lite: !!__reef.rv.lite, by: (__reef.set('live','off'), __reef.set('match','tone'), __reef.set('match','table'), __reef.shape.by), glyphs: new Set(__reef.shape.table).size })")
        check('both stores load, and ruvector builds the glyph-shape table', s1['vec'] and s1['lite'] and s1['by'].startswith('ruvector') and s1['glyphs'] > 40, s1)
        table_rv = await pg.evaluate("Array.from(__reef.shape.table)")
        scan = await pg.evaluate("(() => { const keep = __reef.rv.vec; __reef.rv.vec = null; __reef.shape.table = null; __reef.set('match','tone'); __reef.set('match','table'); const t = Array.from(__reef.shape.table), by = __reef.shape.by; __reef.rv.vec = keep; __reef.shape.table = null; return { t, by }; })()")
        agree = sum(1 for a, c in zip(table_rv, scan['t']) if a == c) / 4096
        check('the ruvector table agrees with an exhaustive scan', scan['by'] == 'built-in scan' and agree > 0.97, f'{agree * 100:.1f}% of 4096 entries')
        await pg.evaluate("__reef.opts.sample = 2; __reef.set('pa','0')"); await pg.evaluate("__reef.set('match','tone')"); t_tone = await pg.evaluate("__reef.text()")
        await pg.evaluate("__reef.set('match','shape')"); t_shape = await pg.evaluate("__reef.text()")
        diff = sum(1 for a, c in zip(t_tone, t_shape) if a != c)
        check('Exact fit changes glyphs where the picture has structure, and only there', 40 < diff < len(t_tone) * 0.5, f'{diff} of {len(t_tone)} characters')
        await pg.evaluate("__reef.set('match','table')"); t_table = await pg.evaluate("__reef.text()")
        d2 = sum(1 for a, c in zip(t_table, t_shape) if a != c)
        check('the exact fit and the 4096-entry table disagree on some cells, and agree on where the ink is', 10 < d2 < diff and all((a == ' ') == (c == ' ') for a, c in zip(t_table, t_shape)), f'{d2} characters differ')
        await pg.evaluate("__reef.set('match','live')"); t_live = await pg.evaluate("__reef.text()"); fit = await pg.evaluate("({ ms: __reef.fit.ms, cells: __reef.fit.cells, by: __reef.fit.by })")
        check('RuVector fit searches the index for every structured cell of the frame', fit['by'] == 'ruvector' and fit['cells'] > 40 and fit['ms'] > 0, fit)
        d3 = sum(1 for a, c in zip(t_live, t_shape) if a != c)
        check('and returns the same glyphs as the exact fit inside the core', d3 <= max(3, fit['cells'] // 100), f'{d3} of {fit["cells"]} cells differ')
        bn = await pg.evaluate("__reef.bench()")
        check('the built-in benchmark times the three matchers on the same cells', bn['structured'] > 40 and bn['ruvector'] and bn['ruvectorMs'] > 0 and bn['scanMs'] >= 0 and bn['tableMs'] >= 0, bn)
        check('RuVector returns the true nearest glyph every time', bn['ruvectorAgrees'] == 100, bn['ruvectorAgrees'])
        check('the table is right for only part of the cells, which is why exact is the default', 20 < bn['tableAgrees'] < 95 and bn['tableError'] > 0, [bn['tableAgrees'], bn['tableError']])
        await pg.evaluate("__reef.set('match','shape')")
        await pg.evaluate("__reef.act('stylematch')"); await pg.wait_for_timeout(300)
        m1 = await pg.evaluate("({ hint: document.getElementById('hint').textContent, by: __reef.styles.by, look: __reef.opts.look, crt: __reef.opts.crt })")
        check('Match style asks rvlite and puts on the style made for the most similar picture', m1['hint'].startswith('Match 1/3') and m1['by'].startswith('rvlite') and ('code rain' in m1['hint'] or 'Glitch poster' in m1['hint']), m1)
        await pg.evaluate("__reef.act('stylematch')"); await pg.wait_for_timeout(300); h2 = await pg.evaluate("document.getElementById('hint').textContent")
        check('a second tap moves to the next closest style', h2.startswith('Match 2/3') and h2 != m1['hint'], h2)
        await pg.evaluate("__reef.set('look','ice')"); await pg.evaluate("__reef.set('trails',30)"); await pg.evaluate("__reef.act('stylesave')"); await pg.wait_for_timeout(200)
        await pg.evaluate("__reef.act('reset')"); await pg.wait_for_timeout(300); await pg.evaluate("__reef.set('scene','studio')"); await pg.evaluate("__reef.set('demo','off')"); await pg.evaluate("__reef.opts.sample = 2; __reef.set('pa','0')")
        await pg.evaluate("__reef.act('stylematch')"); await pg.wait_for_timeout(300); o = await pg.evaluate("__reef.opts"); h3 = await pg.evaluate("document.getElementById('hint').textContent")
        check('a saved style is the first match for the picture it was saved on', 'My style 1' in h3 and o['look'] == 'ice' and o['trails'] == 30, h3)
        await pg.reload(); await boot(pg, True)
        check('saved styles survive a reload', await pg.evaluate("__reef.styles.own.length === 1 && __reef.styles.own[0].set.look === 'ice'"))
        await pg.evaluate("__reef.act('styleforget')"); await pg.wait_for_timeout(200)
        check('Forget clears them', await pg.evaluate("__reef.styles.own.length === 0 && localStorage.getItem('glyph-reef-styles') === '[]'"))
        check('no console errors or warnings (stores run)', not logs, logs[:5]); await b.close()

        b = await p.chromium.launch(executable_path=CHROME, args=GPU[3:])
        pg = await b.new_page(viewport={'width': 390, 'height': 844}, device_scale_factor=2); logs = []
        pg.on('pageerror', lambda e: logs.append('pageerror: ' + str(e)))
        await pg.route('**/rv/*.wasm', lambda r: r.abort())
        await pg.goto(URL); await boot(pg); await pg.evaluate("__reef.stores()"); await pg.evaluate("__reef.set('scene','studio')"); await pg.evaluate("__reef.set('match','table')"); await pg.evaluate("__reef.act('stylematch')"); await pg.wait_for_timeout(300)
        f = await pg.evaluate("({ vec: !!__reef.rv.vec, lite: !!__reef.rv.lite, shape: __reef.shape.by, style: __reef.styles.by, hint: document.getElementById('hint').textContent, glyphs: __reef.active.glyphs })")
        await pg.evaluate("document.getElementById('b-options').click(); document.getElementById('t-system').click()"); note = await pg.evaluate("document.getElementById('note').textContent")
        check('without the stores, shapes and styles still work through the scan, and the page says so', not f['vec'] and not f['lite'] and f['shape'] == 'built-in scan' and f['style'] == 'built-in scan' and f['hint'].startswith('Match 1/3') and f['glyphs'] > 1000 and 'could not load here' in note, f)
        check('no page errors (stores missing)', not logs, logs[:5]); await b.close()

        # 6. first visit: the Studio demo is the introduction
        b = await p.chromium.launch(executable_path=CHROME, args=GPU[3:])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
        pg = await ctx.new_page(); logs = []
        pg.on('pageerror', lambda e: logs.append('pageerror: ' + str(e)))
        asked = []; pg.on('request', lambda r: asked.append(r.url))
        await pg.goto(URL); await boot(pg, True); await pg.wait_for_timeout(600)
        RUV = "(() => { const c = __reef.eng.cells, C = __reef.active.cols; let n = 0; for (let i = 0; i < c.length / 4; i++) if (c[i * 4 + 3] + 32 === 'rUv'.charCodeAt((i % C + 2 * Math.floor(i / C)) % 3)) n++; return n; })()"
        f0 = await pg.evaluate("({ scene: __reef.active.scene, hint: document.getElementById('hint').textContent, first: document.querySelector('#scenes button').id, look: __reef.opts.look, studio: document.getElementById('studio').hidden })"); f0['ruv'] = await pg.evaluate(RUV)
        check('a first visit opens on the Christmas tree, its needles spelling rUv', f0['scene'] == 'tree' and f0['hint'].startswith('Merry Christmas') and f0['first'] == 'c-tree' and f0['studio'] and f0['ruv'] > 500, f0)
        check('three.js is not fetched until the Studio opens', not any('/three/' in u for u in asked), [u for u in asked if '/three/' in u])
        await pg.evaluate("__reef.set('letters','off')"); n0 = await pg.evaluate(RUV); await pg.evaluate("__reef.set('letters','ruv')"); n1 = await pg.evaluate(RUV)
        check('Needles: Classic brings the plain tree back', n0 < 150 < n1, [n0, n1])
        await pg.evaluate("__reef.set('scene','studio')"); await pg.evaluate("__reef.demo.next()"); d1 = await pg.evaluate("__reef.opts.look"); await pg.evaluate("__reef.set('scene','tree')")
        check('leaving the Studio takes the demo look off the tree', d1 != 'natural' and await pg.evaluate("__reef.opts.look") == 'natural', d1)
        await pg.evaluate("localStorage.clear()"); await pg.reload(); await boot(pg, True); await pg.tap('#c-studio'); await pg.wait_for_function("__reef.active.scene === 'studio'")
        check('opening the Studio fetches three.js', any('/three/three.webgpu.js' in u for u in asked) or await pg.evaluate("!!__reef.live.asked"))
        s0 = await pg.evaluate("({ scene: __reef.active.scene, on: __reef.demo.on, hint: document.getElementById('hint').textContent, pressed: document.getElementById('b-demo').getAttribute('aria-pressed'), glyphs: __reef.active.glyphs })")
        check('the Studio opens with the demo running', s0['scene'] == 'studio' and s0['on'] and s0['hint'].startswith('Demo 1/8') and s0['pressed'] == 'true' and s0['glyphs'] > 1500, s0)
        await pg.wait_for_function("__reef.demo.at === 1", timeout=12000); o = await pg.evaluate("__reef.opts")
        check('the demo moves to the next style by itself', o['look'] == 'vapor' and o['sa']['studio'] == '2' and o['sample'] == 1, [o['look'], o['sample']])
        seen = set()
        for i in range(8):
            await pg.evaluate("__reef.demo.next()"); o = await pg.evaluate("__reef.opts"); a = await pg.evaluate("__reef.active")
            seen.add((o['look'], o['glyphs'], o['mirror'], o['sa']['studio'], o['sc']['studio'], o['sample']))
            if a['glyphs'] < 800: check('every demo style draws', False, [i, a['glyphs']])
        check('the demo holds eight distinct styles', len(seen) == 8, len(seen))
        await pg.tap('#b-pause'); at = await pg.evaluate("__reef.demo.at"); await pg.wait_for_timeout(8000)
        check('pausing holds the demo on the current style', await pg.evaluate("__reef.demo.at") == at and await pg.evaluate("__reef.demo.on"))
        await pg.tap('#b-pause'); await pg.tap('#b-options'); await pg.tap('#t-colour'); await pg.tap('label[for="o-look-ice"]'); await pg.wait_for_timeout(200); o = await pg.evaluate("__reef.opts")
        check('trying a setting turns the demo off and keeps the style', o['demo'] == 'off' and o['look'] == 'ice' and not await pg.evaluate("__reef.demo.on") and (await pg.evaluate("document.getElementById('hint').textContent")).startswith('Demo off'), o['demo'])
        await pg.tap('#b-close'); await pg.tap('#b-demo'); await pg.wait_for_timeout(300)
        check('the Demo button turns it back on', await pg.evaluate("__reef.demo.on && document.getElementById('b-demo').getAttribute('aria-pressed') === 'true'"))
        await pg.set_input_files('#f-image', str(PICS / 'photo.jpg')); await pg.wait_for_function("__reef.studio.canvas && __reef.opts.sample === -1"); await pg.wait_for_timeout(300)
        o = await pg.evaluate("__reef.opts"); await pg.wait_for_timeout(8000)
        check('uploading a picture ends the demo for good', o['demo'] == 'off' and await pg.evaluate("__reef.opts.sample === -1 && !__reef.demo.on && document.getElementById('b-demo').getAttribute('aria-pressed') === 'false'"))
        await pg.reload(); await boot(pg, True)
        check('the next visit opens on your picture, demo off', await pg.evaluate("__reef.active.scene === 'studio' && __reef.opts.sample === -1 && !__reef.demo.on"))
        check('no page errors (demo run)', not logs, logs[:5]); await b.close()

        # ---- three.js moving pictures: WebGPU, then the WebGL 2 fallback, then with three.js blocked ----
        NOTE = "(() => { document.getElementById('b-options').click(); document.getElementById('t-system').click(); const t = document.getElementById('sheet').textContent; document.getElementById('b-close').click(); return t; })()"
        MOVE = "(async () => { __reef.advance(1); await __reef.liveNow(); const a = __reef.text(); __reef.advance(1); await __reef.liveNow(); return [a !== __reef.text(), __reef.active.glyphs]; })()"
        texts = {}
        for mode, args, want in (('WebGPU', GPU, 'WebGPU'), ('WebGL 2', GPU[3:], 'WebGL 2')):
            b = await p.chromium.launch(executable_path=CHROME, args=args)
            ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
            pg = await ctx.new_page(); logs = []
            pg.on('console', lambda m: logs.append(m.type + ': ' + m.text[:200]) if m.type == 'error' else None)
            pg.on('pageerror', lambda e: logs.append('pageerror: ' + str(e)))
            await pg.goto(URL); await boot(pg, 'studio'); await pg.evaluate("__reef.three()"); await pg.wait_for_timeout(500)
            await pg.evaluate("__reef.set('demo','off')"); await pg.evaluate("document.getElementById('b-pause').click()")
            lv = await pg.evaluate("({ on: !!__reef.live.ren, backend: __reef.live.backend, why: __reef.live.why })")
            check(f'three.js loads and draws on {want}', lv['on'] and lv['backend'] == want, lv)
            for i, name in enumerate(('Neon city', 'Visor', 'Back alley', 'Night rider', 'Arcology', 'Neon gate', 'Data tunnel', 'Wire globe')):
                await pg.evaluate(f"__reef.opts.sample = {i}; __reef.set('pa','0')"); m = await pg.evaluate(MOVE)
                check(f'{mode:7} {name} is a moving 3D picture', m[0] and m[1] > 1200, m)
                txt = await pg.evaluate("__reef.text()")
                if not all(31 < ord(c) < 127 or c == '\n' for c in txt): check('3D output stays ASCII', False)
            await pg.evaluate("__reef.opts.sample = 7; __reef.set('pa','0')"); await pg.evaluate("__reef.liveNow()"); g1 = await pg.evaluate("__reef.active.glyphs")
            await pg.evaluate("__reef.set('glow3d','off')"); await pg.evaluate("__reef.liveNow()"); g0 = await pg.evaluate("__reef.active.glyphs")
            check(f'{mode:7} 3D glow: Sharp removes the bloom halo', 1200 < g0 < g1 * 0.9, [g0, g1]); await pg.evaluate("__reef.set('glow3d','on')")
            await pg.evaluate("__reef.opts.sample = 7; __reef.set('pa','0')"); await pg.evaluate("document.getElementById('b-pause').click()"); f0 = await pg.evaluate("__reef.text()"); moved = False
            for _ in range(16):                              # a software GPU manages a few frames a second
                await pg.wait_for_timeout(400)
                if await pg.evaluate("__reef.text()") != f0: moved = True; break
            check(f'{mode:7} the 3D picture animates by itself in the frame loop', moved)
            await pg.evaluate("document.getElementById('b-pause').click()")
            await pg.evaluate("__reef.set('live','off')"); await pg.wait_for_timeout(200); a = await pg.evaluate("__reef.text()"); await pg.evaluate("__reef.advance(1)")
            check(f'{mode:7} 3D pictures: Still shows the drawing', await pg.evaluate("__reef.text()") == a and await pg.evaluate("__reef.active.glyphs") > 800)
            await pg.evaluate("__reef.set('live','on')"); m = await pg.evaluate(MOVE); check(f'{mode:7} Moving brings the 3D picture back', m[0], m)
            note = await pg.evaluate(NOTE); check(f'{mode:7} the System tab names three.js and its backend', 'three.js' in note and want in note, note[-160:])
            await pg.evaluate("__reef.live.k = 2; __reef.live.slow = -1e9; __reef.opts.sample = 6; __reef.set('pa','0')"); await pg.evaluate("__reef.liveNow()"); await pg.evaluate("__reef.set('pa','0')"); await pg.evaluate("__reef.liveNow()"); texts[mode] = await pg.evaluate("__reef.active.glyphs")   # the second frame at the same clock: the first after the Options sheet can differ
            await pg.set_input_files('#f-image', str(PICS / 'photo.jpg')); await pg.wait_for_function("__reef.studio.canvas && __reef.opts.sample === -1"); await pg.wait_for_timeout(300)
            check(f'{mode:7} an uploaded picture replaces the 3D one', not await pg.evaluate("__reef.liveNow()") and await pg.evaluate("__reef.active.glyphs") > 800)
            await pg.reload(); await boot(pg, True); await pg.evaluate("__reef.three()"); await pg.wait_for_timeout(400); await pg.evaluate("__reef.set('demo','off')")
            await pg.evaluate("__reef.opts.sample = 7; __reef.set('pa','0')"); await pg.evaluate("__reef.liveNow()"); logs.clear()
            await pg.evaluate("__reef.live.ren.onDeviceLost({ message: 'test' })"); await pg.wait_for_timeout(300)
            lost = await pg.evaluate("({ on: !!__reef.live.ren, why: __reef.live.why, glyphs: __reef.active.glyphs })")
            check(f'{mode:7} a lost GPU device falls back to the drawing', not lost['on'] and 'lost' in lost['why'] and lost['glyphs'] > 800, lost)
            await pg.wait_for_function("!!__reef.live.ren", timeout=15000); m = await pg.evaluate(MOVE)
            check(f'{mode:7} and three.js comes back by itself', m[0] and m[1] > 1200, m)
            check(f'no console errors ({mode} three.js run)', not logs, logs[:5]); await b.close()
        g = list(texts.values()); check('both three.js backends ink about the same picture', abs(g[0] - g[1]) < 0.12 * max(g), texts)
        b = await p.chromium.launch(executable_path=CHROME, args=GPU[3:])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
        pg = await ctx.new_page(); logs = []
        pg.on('pageerror', lambda e: logs.append('pageerror: ' + str(e)))
        await pg.route('**/three/**', lambda r: r.abort())
        await pg.goto(URL); await boot(pg, 'studio'); await pg.evaluate("__reef.three().catch(() => 0)"); await pg.wait_for_timeout(400); await pg.evaluate("__reef.set('demo','off')")
        lv = await pg.evaluate("({ on: !!__reef.live.ren, why: __reef.live.why, glyphs: __reef.active.glyphs })")
        check('with three.js blocked the Studio shows its drawings', not lv['on'] and lv['why'] and lv['glyphs'] > 1500, lv)
        seq = []
        for i in range(8): await pg.tap('#b-sample'); await pg.wait_for_timeout(200); seq.append(await pg.evaluate("__reef.active.glyphs > 800"))
        check('all eight pictures still draw without three.js', all(seq), seq)
        note = await pg.evaluate(NOTE); check('the System tab says three.js did not load', 'three.js' in note and 'not' in note.split('three.js')[-1][:120].lower(), note[-200:])
        check('no page errors (three.js blocked)', not logs, logs[:5]); await b.close()
        b = await p.chromium.launch(executable_path=CHROME, args=GPU[3:])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
        pg = await ctx.new_page(); logs = []
        pg.on('pageerror', lambda e: logs.append('pageerror: ' + str(e)))
        await pg.route('**/three/bloom.js', lambda r: r.abort())
        await pg.goto(URL); await boot(pg, 'studio'); await pg.evaluate("__reef.three()"); await pg.wait_for_timeout(400); await pg.evaluate("__reef.set('demo','off')"); await pg.evaluate("document.getElementById('b-pause').click()")
        await pg.evaluate("__reef.opts.sample = 5; __reef.set('pa','0')"); m = await pg.evaluate(MOVE)
        check('with only the bloom file blocked the 3D pictures still move, without glow', m[0] and m[1] > 1200 and await pg.evaluate("!!__reef.live.ren && !__reef.live.bloom"), m)
        check('no page errors (bloom blocked)', not logs, logs[:5]); await b.close()

        # ---- glyph conversion on the GPU: no read-back on a shared WebGPU device, a grid-only read-back elsewhere ----
        ROWS = """(async () => { await __reef.liveNow(); const s = await __reef.ren.snapshot('scene'), R = __reef.active.rows, ch = s.h / R, rows = [];
          for (let j = 0; j < R; j++) { let n = 0; for (let y = Math.floor(j * ch); y < Math.floor((j + 1) * ch); y += 2) for (let x = 0; x < s.w; x += 2) if (s.data[(y * s.w + x) * 4] + s.data[(y * s.w + x) * 4 + 1] + s.data[(y * s.w + x) * 4 + 2] > 90) n++; rows.push(n); }
          const t = __reef.text().split('\\n').map(r => r.replace(/ /g, '').length); while (t.length < R) t.push(0);
          const m = a => a.reduce((x, y) => x + y, 0) / a.length, ma = m(rows), mb = m(t); let sab = 0, saa = 0, sbb = 0;
          for (let j = 0; j < R; j++) { sab += (rows[j] - ma) * (t[j] - mb); saa += (rows[j] - ma) ** 2; sbb += (t[j] - mb) ** 2; }
          return sab / Math.sqrt(saa * sbb); })()"""
        STROKES = "(() => { let n = 0; for (const c of __reef.text()) if ('/\\\\|-'.includes(c)) n++; return n; })()"
        def inked(a, c):
            a, c = a.split('\n'), c.split('\n'); same = tot = 0
            for y in range(max(len(a), len(c))):
                ra, rc = (a[y] if y < len(a) else ''), (c[y] if y < len(c) else '')
                for x in range(max(len(ra), len(rc))):
                    ia, ic = x < len(ra) and ra[x] != ' ', x < len(rc) and rc[x] != ' '
                    if ia or ic: tot += 1; same += ia and ic
            return same / max(1, tot)
        for mode, args in (('WebGPU', GPU), ('WebGL 2', GPU[3:])):
            b = await p.chromium.launch(executable_path=CHROME, args=args)
            ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
            pg = await ctx.new_page(); logs = []
            pg.on('console', lambda m: logs.append(m.type + ': ' + m.text[:200]) if m.type == 'error' else None)
            pg.on('pageerror', lambda e: logs.append('pageerror: ' + str(e)))
            await pg.goto(URL); await boot(pg, 'studio'); await pg.evaluate("__reef.three()"); await pg.evaluate("__reef.stores()"); await pg.wait_for_timeout(500)
            await pg.evaluate("__reef.set('demo','off')"); await pg.evaluate("document.getElementById('b-pause').click()")
            await pg.evaluate("__reef.live.slow = -1e9; __reef.opts.sample = 0; __reef.set('pa','0'); __reef.set('pb','0')"); await pg.evaluate("__reef.gpu.probe()"); await pg.evaluate("__reef.liveNow()")
            want = 'direct' if mode == 'WebGPU' else 'cells'
            st = await pg.evaluate("({ ok: __reef.gpu.ok, off: __reef.gpu.off, tier: __reef.gpu.tier, shared: __reef.live.shared, ren: __reef.active.renderer, backend: __reef.live.backend })")
            check(f'{mode:7} the cell pass proves itself and takes over: {want}', st['ok'] and not st['off'] and st['tier'] == want and st['shared'] == (mode == 'WebGPU'), st)
            for i in (0, 3, 6):
                await pg.evaluate(f"__reef.opts.sample = {i}; __reef.set('pa','0')")
                m = await pg.evaluate("(async () => { __reef.advance(1); await __reef.liveNow(); const a = __reef.text(); __reef.advance(1); await __reef.liveNow(); return [a !== __reef.text(), __reef.active.glyphs, __reef.gpu.tier, /^[\\x20-\\x7e\\n]*$/.test(a)]; })()")
                check(f'{mode:7} picture {i} moves as glyphs chosen on the GPU', m[0] and m[1] > 1200 and m[2] == want and m[3], m)
            await pg.evaluate("__reef.opts.sample = 0; __reef.set('pa','0')"); await pg.evaluate("__reef.liveNow()"); t_gpu = await pg.evaluate("__reef.text()")
            if mode == 'WebGPU':
                rc = await pg.evaluate(ROWS)
                check('WebGPU  what is on screen is the grid that was read back, the right way up', rc > 0.6, round(rc, 3))
            await pg.evaluate("__reef.set('gpu3d','off')"); await pg.evaluate("__reef.liveNow()"); await pg.evaluate("__reef.liveNow()"); t_core = await pg.evaluate("__reef.text()")
            check(f'{mode:7} 3D glyphs: Core hands the picture back to the core', await pg.evaluate("__reef.gpu.tier") == '' and len(t_core.replace(' ', '').replace('\n', '')) > 1200)
            ia = inked(t_gpu, t_core)
            check(f'{mode:7} both paths ink the same parts of the picture', ia > 0.5, round(ia, 2))
            await pg.evaluate("__reef.set('gpu3d','on')"); await pg.evaluate("__reef.liveNow()")
            await pg.evaluate("__reef.set('match','tone')"); await pg.evaluate("__reef.liveNow()"); t_tone = await pg.evaluate("__reef.text()")
            await pg.evaluate("__reef.set('match','shape')"); await pg.evaluate("__reef.liveNow()"); t_fit = await pg.evaluate("__reef.text()")
            d = sum(1 for a, c in zip(t_tone, t_fit) if a != c)
            check(f'{mode:7} the shader fits glyph shapes where the picture has structure', d > 200 and len(t_tone) == len(t_fit), d)
            s0 = await pg.evaluate(STROKES); await pg.evaluate("__reef.set('match','tone'); __reef.set('pb','2')"); await pg.evaluate("__reef.liveNow()"); s2 = await pg.evaluate(STROKES)
            await pg.evaluate("__reef.set('pb','0')"); await pg.evaluate("__reef.liveNow()"); s1 = await pg.evaluate(STROKES)
            check(f'{mode:7} Edges draws contour strokes on the GPU path too', s2 > s1 * 1.5 + 50 and await pg.evaluate("__reef.gpu.tier") == want, [s1, s2])
            await pg.evaluate("__reef.set('match','shape'); __reef.set('pa','2')"); m = await pg.evaluate("(async () => { __reef.advance(1); await __reef.liveNow(); const a = __reef.text(); __reef.advance(1); await __reef.liveNow(); return [a !== __reef.text(), __reef.gpu.tier]; })()")
            check(f'{mode:7} Wave runs in the shader', m[0] and m[1] == want, m)
            await pg.evaluate("__reef.set('pa','3')"); await pg.evaluate("__reef.liveNow()")
            check(f'{mode:7} Glitch belongs to the core, so it takes the picture', await pg.evaluate("__reef.gpu.tier") == '' and await pg.evaluate("__reef.active.glyphs") > 1200)
            await pg.evaluate("__reef.set('pa','0')"); await pg.evaluate("__reef.liveNow()")
            await pg.evaluate("__reef.set('trails',40)"); await pg.evaluate("__reef.liveNow()")
            check(f'{mode:7} glyph effects need the grid in memory: cells tier', await pg.evaluate("__reef.gpu.tier") == 'cells' and await pg.evaluate("__reef.active.glyphs") > 1200)
            await pg.evaluate("__reef.set('trails',0)"); await pg.evaluate("__reef.liveNow()")
            await pg.evaluate("__reef.set('match','live')"); await pg.evaluate("__reef.liveNow()"); await pg.evaluate("__reef.liveNow()")
            fit = await pg.evaluate("({ tier: __reef.gpu.tier, cells: __reef.fit.cells, by: __reef.fit.by, ms: __reef.fit.ms })")
            check(f'{mode:7} RuVector fit runs on the core path, every frame', fit['tier'] == '' and fit['cells'] > 100 and fit['by'] == 'ruvector', fit)
            await pg.evaluate("__reef.set('match','shape')"); await pg.evaluate("__reef.liveNow()")
            await pg.mouse.click(195, 300); await pg.evaluate("document.getElementById('b-pause').click()") if await pg.evaluate("document.getElementById('b-pause').getAttribute('aria-pressed') === 'false'") else None
            check(f'{mode:7} a tap ripples through the core, then the GPU takes over again', await pg.evaluate("__reef.gpu.tier") == '' and await pg.evaluate("(__reef.live.rippleUntil = 0, __reef.gpu.tier)") == want)
            bn = await pg.evaluate("__reef.bench()")
            keys = ['coreFrameMs', 'coreRuvectorFrameMs', 'gpuCellsFrameMs', 'presentMs', 'tableMs', 'scanMs', 'ruvectorMs'] + (['gpuDirectFrameMs'] if mode == 'WebGPU' else [])
            check(f'{mode:7} the benchmark times every path on this device', all(isinstance(bn.get(k), (int, float)) and bn[k] >= 0 for k in keys) and bn['ruvectorAgrees'] == 100, {k: bn.get(k) for k in keys})
            print(f'      {mode} software-GPU frame ms:', {k: bn.get(k) for k in ('coreFrameMs', 'coreRuvectorFrameMs', 'gpuCellsFrameMs', 'gpuDirectFrameMs', 'gpuHalfScaleFrameMs', 'presentMs')})
            await pg.evaluate("document.getElementById('b-options').click(); document.getElementById('t-system').click()"); note = await pg.evaluate("document.getElementById('note').textContent"); await pg.evaluate("document.getElementById('b-close').click()")
            check(f'{mode:7} the System tab says how glyphs are chosen and shows the measurement', ('no read-back' in note if mode == 'WebGPU' else 'only the finished grid' in note) and 'Frame:' in note, note[:260])
            if mode == 'WebGPU':
                check('WebGPU  sharing the device left the page renderer alive', await pg.evaluate("__reef.active.renderer") == 'webgpu')
                await pg.evaluate("__reef.set('renderer','webgl')"); await pg.wait_for_function("__reef.active.renderer === 'webgl' && !!__reef.live.ren", timeout=20000); await pg.evaluate("__reef.gpu.probe()"); await pg.evaluate("__reef.liveNow()")
                check('WebGPU  on a WebGL page renderer three.js starts again on its own device: cells tier', await pg.evaluate("__reef.gpu.tier === 'cells' && !__reef.live.shared && __reef.active.glyphs > 1200"))
                await pg.evaluate("__reef.set('renderer','webgpu')"); await pg.wait_for_function("__reef.active.renderer === 'webgpu' && !!__reef.live.ren && __reef.live.shared", timeout=20000); await pg.evaluate("__reef.gpu.probe()"); await pg.evaluate("__reef.liveNow()")
                check('WebGPU  and back on WebGPU it shares the device again: direct tier', await pg.evaluate("__reef.gpu.tier") == 'direct')
            check(f'no console errors (GPU glyph run, {mode})', not logs, logs[:5]); await b.close()

        # a renderer change while three.js is still starting used to leave two copies of it racing, and the picture frozen
        b = await p.chromium.launch(executable_path=CHROME, args=GPU[3:])
        pg = await b.new_page(viewport={'width': 390, 'height': 844}, device_scale_factor=2); logs = []
        pg.on('pageerror', lambda e: logs.append('pageerror: ' + str(e)))
        await pg.goto(URL); await boot(pg, 'studio'); await pg.evaluate("__reef.set('demo','off')"); await pg.evaluate("__reef.set('renderer','webgl')"); await pg.wait_for_timeout(300)
        await pg.evaluate("__reef.three()"); await pg.wait_for_timeout(1200); await pg.evaluate("document.getElementById('b-pause').click()"); await pg.evaluate("__reef.gpu.probe()")
        await pg.evaluate("__reef.opts.sample = 3; __reef.set('pa','0')")
        r = [await pg.evaluate("Promise.race([(async () => { __reef.advance(0.7); await __reef.liveNow(); return 'ok'; })(), new Promise(r => setTimeout(() => r('stalled'), 9000))])") for _ in range(3)]
        check('changing renderer while three.js starts leaves one three.js and a picture that still answers', r == ['ok'] * 3 and await pg.evaluate("__reef.gpu.tier") == 'cells' and not await pg.evaluate("__reef.live.reading"), r)
        check('no page errors (renderer race)', not logs, logs[:5]); await b.close()
    print('\nALL PASS' if ok else '\nFAILURES')
asyncio.run(main())
raise SystemExit(0 if ok else 1)
