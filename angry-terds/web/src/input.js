// Pointer input for the play field. One active pointer at a time; every way a touch can end is handled
// so a control can never get stuck down.
export function bindInput(el, handlers) {
  let active = null;
  const finish = (cancelled, e) => {
    if (active === null) return;
    active = null;
    if (cancelled) handlers.cancel(); else handlers.up(e.clientX, e.clientY);
  };
  // Calls a drag off from outside it: a second finger, the right mouse button. The first finger's lift is then nobody's.
  const abort = (e) => {
    if (active === null) return;
    const was = active; active = null;
    try { el.releasePointerCapture(was); } catch (err) { /* it may be gone already */ }
    if (handlers.abort) handlers.abort(); else handlers.cancel();
    if (e) e.preventDefault();
  };
  el.addEventListener('pointerdown', (e) => {
    if (active !== null) { if (e.pointerId !== active) abort(e); return; }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    active = e.pointerId;
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* capture is optional */ }
    handlers.down(e.clientX, e.clientY);
    e.preventDefault();
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== active) return;
    if (e.pointerType === 'mouse' && (e.buttons & 2)) { abort(e); return; }       // the other button went down during the drag
    handlers.move(e.clientX, e.clientY);
  });
  el.addEventListener('pointerup', (e) => { if (e.pointerId === active) finish(false, e); });
  el.addEventListener('pointercancel', (e) => { if (e.pointerId === active) finish(true, e); });
  el.addEventListener('lostpointercapture', (e) => { if (e.pointerId === active) finish(true, e); });
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); abort(null); });
  window.addEventListener('blur', () => finish(true, null));
  document.addEventListener('visibilitychange', () => { if (document.hidden) finish(true, null); });
}
