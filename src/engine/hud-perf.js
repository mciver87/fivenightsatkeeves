/**
 * Zero-Thrash HUD Updater
 *
 * Eliminates redundant per-frame getElementById() queries, style writes,
 * innerHTML diffs, and unnecessary raycasting when the player is far from office buttons.
 */
export function createHudController() {
  const cache = {};
  const getEl = (id) => cache[id] || (cache[id] = document.getElementById(id));

  let lastPowerPct = -1;
  let lastPowerCol = '';
  let lastUsage = -1;
  let lastStamPct = -1;
  let lastTired = null;
  let lastStatus = '';
  let lastLockVis = null;
  let lastHintText = null;
  let lastHintClass = null;

  let cachedAim = null;
  let lastAimAt = 0;

  return {
    updatePowerUI(S, P, DOORS) {
      const p = Math.ceil(S.power);
      if (p !== lastPowerPct) {
        lastPowerPct = p;
        const pctEl = getEl('ppct');
        const barEl = getEl('pbar');
        if (pctEl) pctEl.textContent = p + '%';
        if (barEl) barEl.style.width = p + '%';
        const col = p > 50 ? '#00ff41' : p > 25 ? '#ffaa00' : '#ff4400';
        if (col !== lastPowerCol) {
          lastPowerCol = col;
          if (barEl) barEl.style.background = col;
        }
      }

      let u = 1;
      if (S.camUp) u++;
      if (DOORS.l.closed) u++;
      if (DOORS.r.closed) u++;
      if (S.lLight) u++;
      if (S.rLight) u++;
      if (P.flash) u++;
      if (u !== lastUsage) {
        lastUsage = u;
        const usageEl = getEl('usage-txt');
        if (usageEl) usageEl.textContent = 'Usage: ' + '■'.repeat(u) + '□'.repeat(Math.max(0, 7 - u));
      }

      const sp = Math.round(P.stam * 100);
      if (sp !== lastStamPct || P.tired !== lastTired) {
        lastStamPct = sp;
        lastTired = P.tired;
        const sb = getEl('sbar');
        if (sb) {
          sb.style.width = sp + '%';
          sb.style.background = P.tired ? '#ff5555' : '#88bbff';
        }
      }
    },

    updateStatus(S, P, DOORS, locked, gpIndex) {
      const o = (b, c) => (b ? `<span class="${c}">■ ON</span>` : '□ off');
      const s = `LEFT DOOR ${o(DOORS.l.closed, 'on')}<br>LEFT LIGHT ${o(S.lLight, 'lit')}<br>RIGHT DOOR ${o(DOORS.r.closed, 'on')}<br>RIGHT LIGHT ${o(S.rLight, 'lit')}<br>FLASHLIGHT ${o(P.flash, 'lit')}`;
      if (s !== lastStatus) {
        lastStatus = s;
        const el = getEl('status-hud');
        if (el) el.innerHTML = s;
      }
      const hideLock = !!(locked || S.camUp || gpIndex !== null);
      if (hideLock !== lastLockVis) {
        lastLockVis = hideLock;
        const lh = getEl('lock-hint');
        if (lh) lh.style.display = hideLock ? 'none' : 'block';
      }
    },

    /**
     * Throttled aim check (~15 Hz) and early distance skip when far from the security office.
     * Pass force=true on explicit interact() press for instant zero-latency accuracy.
     */
    getAimThrottled(S, P, raycaster, camera, buttons, force = false) {
      if (S.camUp || !S.running || S.downed) return null;
      // Office buttons are around (20..30, 31.1). Skip raycasting completely when far away!
      const dx = P.x - 25;
      const dz = P.z - 31.1;
      if (dx * dx + dz * dz > 144) {
        cachedAim = null;
        return null;
      }
      const now = performance.now();
      if (!force && now - lastAimAt < 65) return cachedAim;
      lastAimAt = now;
      raycaster.setFromCamera({ x: 0, y: 0 }, camera);
      const h = raycaster.intersectObjects(buttons, false);
      cachedAim = h.length && h[0].distance < 2.8 ? h[0].object.userData : null;
      return cachedAim;
    },

    updateHint(S, P, chars, inOffice, getAimFn) {
      const a = getAimFn();
      let chased = false;
      for (const k in chars) {
        if (chars[k].mode === 'chase') {
          chased = true;
          break;
        }
      }
      let cls = '';
      let txt = '';
      if (a) {
        txt = `[E] ${a.side === 'l' ? 'LEFT' : 'RIGHT'} ${a.act === 'door' ? 'DOOR' : 'LIGHT'}`;
      } else if (chased && !inOffice(P.x, P.z)) {
        cls = 'danger';
        txt = 'RUN TO THE OFFICE!';
      }

      if (txt !== lastHintText || cls !== lastHintClass) {
        lastHintText = txt;
        lastHintClass = cls;
        const h = getEl('hint');
        if (h) {
          h.className = cls;
          h.textContent = txt;
        }
      }
    },
  };
}
