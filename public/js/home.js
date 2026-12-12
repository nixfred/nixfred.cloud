/* nixfred.cloud v2: page behavior. No framework, no network calls. */
(function () {
  'use strict';
  var d = document, root = d.documentElement;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var S = window.NIX_FLEET || null;

  // GrafCharts shim used by the ported constellation
  function fmtBytesRate(bps, bits) {
    var v = bits ? bps * 8 : bps, u = bits ? ['bps', 'Kbps', 'Mbps', 'Gbps'] : ['B/s', 'KB/s', 'MB/s', 'GB/s'], i = 0;
    while (v >= 1000 && i < u.length - 1) { v /= 1000; i++; }
    return (v >= 100 ? v.toFixed(0) : v.toFixed(1)) + ' ' + u[i];
  }
  window.GrafCharts = { fmtBytesRate: fmtBytesRate };

  // reveal on scroll
  if (!reduce && 'IntersectionObserver' in window) {
    root.classList.add('js');
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
    }, { threshold: 0.08 });
    d.querySelectorAll('section.s .wrap > *, .reveal, .panel').forEach(function (el) { el.classList.add('reveal'); io.observe(el); });
  } else {
    d.querySelectorAll('.panel, .pool').forEach(function (el) { el.classList.add('in'); });
  }

  // scroll progress
  var prog = d.querySelector('.progress');
  function onScroll() {
    var h = root.scrollHeight - root.clientHeight;
    if (prog) prog.style.setProperty('--p', h > 0 ? (root.scrollTop / h).toFixed(4) : 0);
  }
  window.addEventListener('scroll', onScroll, { passive: true }); onScroll();

  // nav highlight
  var links = [].slice.call(d.querySelectorAll('.top nav a, .menu-panel a')).filter(function (a) { return (a.getAttribute('href') || '').charAt(0) === '#'; });
  if ('IntersectionObserver' in window && links.length) {
    var nio = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) links.forEach(function (a) { var on = a.getAttribute('href') === '#' + e.target.id; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current'); }); });
    }, { rootMargin: '-45% 0px -50% 0px' });
    links.forEach(function (a) { var s = d.querySelector(a.getAttribute('href')); if (s) nio.observe(s); });
  }


  // section menu (tablet and mobile): a plain disclosure, closes on Esc, outside tap or link
  (function () {
    var btn = d.querySelector('.menu-btn'), panel = d.getElementById('section-menu');
    if (!btn || !panel) return;
    function set(open, back) {
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.setAttribute('aria-label', open ? 'Close sections menu' : 'Sections menu');
      if (open) panel.removeAttribute('hidden'); else panel.setAttribute('hidden', '');
      if (!open && back) btn.focus();
    }
    btn.addEventListener('click', function () { set(btn.getAttribute('aria-expanded') !== 'true'); });
    d.addEventListener('keydown', function (e) { if (e.key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') set(false, true); });
    d.addEventListener('click', function (e) {
      if (btn.getAttribute('aria-expanded') !== 'true') return;
      if (e.target.closest && (e.target.closest('.menu-panel a'))) set(false);
      else if (!(e.target.closest && (e.target.closest('.menu-panel') || e.target.closest('.menu-btn')))) set(false);
    });
    panel.addEventListener('focusout', function (e) { if (!panel.contains(e.relatedTarget) && e.relatedTarget !== btn && btn.getAttribute('aria-expanded') === 'true') set(false); });
    window.addEventListener('resize', function () { if (window.innerWidth > 1100) set(false); });
  })();

  // pointer glow on cards
  d.addEventListener('pointermove', function (ev) {
    var c = ev.target.closest && ev.target.closest('.card');
    if (!c) return;
    var r = c.getBoundingClientRect();
    c.style.setProperty('--mx', (ev.clientX - r.left) + 'px');
    c.style.setProperty('--my', (ev.clientY - r.top) + 'px');
  }, { passive: true });

  // count-up stats
  if (!reduce && 'IntersectionObserver' in window) {
    var cio = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return; cio.unobserve(e.target);
        var el = e.target, to = +el.dataset.count, suf = el.dataset.suffix || '', t0 = performance.now(), dur = 1600;
        (function step(t) {
          var p = Math.min(1, (t - t0) / dur), v = Math.round(to * (1 - Math.pow(1 - p, 3)));
          el.textContent = v.toLocaleString('en-US') + suf;
          if (p < 1) requestAnimationFrame(step);
        })(t0);
      });
    }, { threshold: 0.4 });
    d.querySelectorAll('[data-count]').forEach(function (el) { cio.observe(el); });
  }

  // hero terminal
  var typed = d.getElementById('typed');
  if (typed && !reduce) {
    var lines = ['hex: 128GB of unified memory', 'graf: prometheus, loki, tempo, pyroscope', 'alloy: linux + macos fleet', 'tailscale: 0 open home ports', 'larry: remembers everything', 'pbs: nightly, four copies', 'fleet: 70+ agents, one memory', 'book a call: calendly.com/nixfred'];
    var li = 0, ci = typed.textContent.length, del = true;
    var tick = function () {
      var s = lines[li];
      if (!del) { ci++; typed.textContent = s.slice(0, ci); if (ci === s.length) { del = true; return setTimeout(tick, 1900); } }
      else { ci--; typed.textContent = s.slice(0, ci); if (ci <= 0) { del = false; li = (li + 1) % lines.length; } }
      setTimeout(tick, del ? 24 : 52);
    };
    setTimeout(tick, 2600);
  }

  if (!S) return;
  var byId = {}; S.fleet.forEach(function (n) { byId[n.id] = n; });

  // inspector
  var insp = d.getElementById('inspector');
  var tierName = { core: 'hex core', 'hex-guest': 'proxmox guest', workstation: 'workstation', edge: 'cloud edge' };
  function el(tag, cls, txt) { var x = d.createElement(tag); if (cls) x.className = cls; if (txt != null) x.textContent = txt; return x; }
  function sparkSvg(vals, w, h, cls) {
    var ns = 'http://www.w3.org/2000/svg', svg = d.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
    if (cls) svg.setAttribute('class', cls);
    if (!vals || vals.length < 2) return svg;
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), rg = (hi - lo) || 1;
    var dd = vals.map(function (v, i) { return (i ? 'L' : 'M') + (i * w / (vals.length - 1)).toFixed(1) + ' ' + (h - 2 - (v - lo) / rg * (h - 4)).toFixed(1); }).join(' ');
    var p = d.createElementNS(ns, 'path'); p.setAttribute('d', dd); p.setAttribute('class', 'l'); svg.appendChild(p);
    return svg;
  }
  function accClass(c) { return 'a-' + String(c || '#7ff9bc').replace('#', '').toLowerCase(); }
  function inspect(id) {
    var n = byId[id]; if (!n || !insp) return;
    insp.textContent = '';
    var head = el('div', 'ihead'); head.appendChild(el('h4', null, n.id));
    head.appendChild(el('span', 'tier-tag ' + n.tier, n.badge)); insp.appendChild(head);
    insp.appendChild(el('p', 'irole', n.role)); insp.appendChild(el('p', 'ihw', n.hardware)); insp.appendChild(el('p', 'isum', n.summary));
    var dl = el('dl');
    [['cores', n.cores], ['ram', Math.round(n.ramTotalGb) + ' GB'], ['cpu', Math.round(n.cpuPct) + '%'], ['tier', tierName[n.tier] || n.tier]].forEach(function (kv) {
      var w = el('div'); w.appendChild(el('dt', null, kv[0])); w.appendChild(el('dd', null, String(kv[1]))); dl.appendChild(w);
    });
    insp.appendChild(dl);
    var sw = el('div', accClass(n.accent)); sw.appendChild(sparkSvg(n.spark, 300, 56, 'spark')); insp.appendChild(sw);
    insp.appendChild(el('p', 'snapnote', 'cpu trend · ' + n.os + ' ' + n.arch));
    d.querySelectorAll('#roster button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.host === id ? 'true' : 'false'); });
  }
  var roster = d.getElementById('roster');
  if (roster) roster.addEventListener('click', function (ev) { var b = ev.target.closest('button[data-host]'); if (b) inspect(b.dataset.host); });

  // constellation
  var canvas = d.getElementById('topo');
  if (canvas && window.TopologyConstellation && canvas.getContext) {
    var live = S.fleet.map(function (n) { var o = {}; for (var k in n) o[k] = n[k]; return o; });
    var topo;
    try {
      // Display-only: no click-to-inspect from the canvas. Fleet roster buttons still call inspect().
      topo = new window.TopologyConstellation(canvas, null, null);
      topo.updateData(live, S.kpis.hexPowerW, S.kpis.hexGpuTempC, S.unifi);
    } catch (err) { canvas.style.display = 'none'; }
    // Keep the baked Grafana figures steady. Random retargets every 3.2s
    // changed planet size and speed and made some worlds look like they jitter.

  }

  // hex chart
  var chart = d.getElementById('hexchart');
  if (chart && S.hexSilicon) {
    var ns = 'http://www.w3.org/2000/svg', W = 600, H = 190, pad = 22;
    var hs = S.hexSilicon, all = hs.cpu.concat(hs.gpu), lo = 30, hi = Math.max(100, Math.max.apply(null, all) + 5);
    var wmax = Math.max.apply(null, hs.watts) * 1.1;
    for (var g = 0; g <= 4; g++) {
      var y = pad + g * (H - pad * 2) / 4, ln = d.createElementNS(ns, 'line');
      ln.setAttribute('x1', 0); ln.setAttribute('x2', W); ln.setAttribute('y1', y); ln.setAttribute('y2', y); ln.setAttribute('class', 'gl'); chart.appendChild(ln);
    }
    var series = [[hs.watts, '#7FF9BC', 0, wmax], [hs.gpu, '#36E2F0', lo, hi], [hs.cpu, '#FF6B00', lo, hi]];
    series.forEach(function (s) {
      var v = s[0], n = v.length; if (n < 2) return;
      var pts = v.map(function (x, i) { return [i * W / (n - 1), H - pad - (x - s[2]) / (s[3] - s[2]) * (H - pad * 2)]; });
      var dd = pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' ');
      var area = d.createElementNS(ns, 'path'); area.setAttribute('d', dd + ' L' + W + ' ' + H + ' L0 ' + H + ' Z'); area.setAttribute('fill', s[1]); area.setAttribute('class', 'ar'); chart.appendChild(area);
      var p = d.createElementNS(ns, 'path'); p.setAttribute('d', dd); p.setAttribute('stroke', s[1]); p.setAttribute('class', 'ln'); chart.appendChild(p);
      var len = 2400; try { len = Math.ceil(p.getTotalLength()) + 2; } catch (e) {}
      p.style.setProperty('--len', len);
    });
    var lab = function (x, y, t, anchor) { var tx = d.createElementNS(ns, 'text'); tx.setAttribute('x', x); tx.setAttribute('y', y); if (anchor) tx.setAttribute('text-anchor', anchor); tx.textContent = t; chart.appendChild(tx); };
    lab(4, 14, Math.round(hi) + '°C'); lab(4, H - 6, lo + '°C'); lab(W - 4, 14, Math.round(wmax) + ' W', 'end');
  }

  // fleet filter
  var filt = d.getElementById('filters');
  if (filt) filt.addEventListener('click', function (ev) {
    var b = ev.target.closest('button[data-tier]'); if (!b) return;
    var t = b.dataset.tier;
    filt.querySelectorAll('button').forEach(function (x) { x.classList.toggle('active', x === b); });
    d.querySelectorAll('#fleetrows tr').forEach(function (tr) {
      var rt = tr.dataset.tier, show = t === 'all' || (t === 'core' ? (rt === 'core' || rt === 'hex-guest') : rt === t);
      tr.classList.toggle('hide', !show);
    });
  });

  // bot fleet console: representative jobs, not a live feed
  var log = d.getElementById('botlog');
  if (log) {
    var J = [
      ['security', '#ff5fa8', 'daily scan on 5 hosts', 'clean'],
      ['backup', '#7ff9bc', 'fleet backup, per bot, sha256 manifest', 'ok'],
      ['proxmox-expert', '#ff6b00', 'restore point on hex guest before upgrade', 'taken'],
      ['the-phredd-times', '#ffb347', 'overnight paper assembled', 'final'],
      ['local-ai', '#5ef2c0', 'lesson written against hex models', 'checked'],
      ['grafana', '#38bdf8', 'slo rules armed, 0 firing', 'ok'],
      ['chief-of-staff', '#a78bfa', 'routed 3 asks to their owner bots', 'done'],
      ['tailscale', '#36e2f0', 'acl diff reviewed, no exposure', 'ok'],
      ['larry:prime', '#b6ff9e', 'shipped a commit, curled the live url', 'verified'],
      ['nixfred.cloud', '#7ff9bc', 'pushed to main, pages deploy', 'live'],
      ['lgms', '#a78bfa', 'decision written to shared memory', 'saved'],
      ['chip-brief', '#ffb347', 'semiconductor brief for the paper', 'filed'],
      ['game-forge', '#ff5fa8', 'mobile playtest of a browser game', 'passed'],
      ['nixnet-troubleshooter', '#38bdf8', 'dns probe from 3 hosts', 'healthy'],
      ['office-manager', '#5ef2c0', 'bot office check-ins', 'synced']
    ];
    var i = 0, max = 14;
    var add = function () {
      var j = J[i++ % J.length], li = el('li'), now = new Date();
      var ts = ('0' + now.getHours()).slice(-2) + ':' + ('0' + now.getMinutes()).slice(-2) + ':' + ('0' + now.getSeconds()).slice(-2);
      li.appendChild(el('span', null, ts + ' '));
      var b = el('b', null, '[' + j[0] + '] '); b.style.color = j[1]; li.appendChild(b);
      li.appendChild(el('span', null, j[2] + ' '));
      li.appendChild(el('em', null, j[3]));
      log.appendChild(li);
      while (log.children.length > max) log.removeChild(log.firstChild);
    };
    for (var k = 0; k < 9; k++) add();
    if (!reduce) setInterval(function () { if (!d.hidden) add(); }, 1700);
  }
})();
