(function () {
  'use strict';

  /**
   * 3D NixNet Telemetry Orrery (ported from graf.nixnet.dev, by Fred Nix and Larry; display-only on nixfred.cloud, fed sanitized data from graf.nixnet.dev) - True 3D perspective engine on HiDPI Canvas.
   * - Central molten star: hex (scales solar flares with live APU PPT watts & GPU temp)
   * - 15 planets orbiting hex on uniquely inclined 3D orbital planes with sun-lit spherical shading
   * - Planet radius dynamically grows & shrinks smoothly with live bandwidth + pulses with CPU/traffic
   * - Bandwidth surges emit 3D expanding shockwave ripples around active worlds
   * - Autonomous cinematic camera smoothly orbits & breathes when idle; user can drag (mouse/1-finger),
   *   scroll/pinch-zoom, or pick camera presets, with graceful auto-pilot resume after 8s idle.
   */
  class TopologyConstellation {
    constructor(canvas, tooltipEl, onSelectHost) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.tooltip = tooltipEl;
      this.onSelectHost = onSelectHost;

      this.nodes = [];
      this.planets = new Map();
      this.packets = [];
      this.ripples = [];
      this.bgStars = this._createBgStars(210);
      this.projected = [];

      this.tierFilter = 'all';
      this.flowFilter = 'both';
      this.hoveredId = null;
      this.followTopBw = false;
      this.orbitsPaused = false;

      this.hexPowerW = 120;
      this.hexGpuTempC = 65;
      this.topBwNode = null;

      this.w = 800;
      this.h = 560;
      this.lastTime = performance.now();
      this.simTime = 0;

      // 3D Spherical Camera with inertial damping + autonomous director
      this.cam = {
        yaw: 0.55,
        pitch: 0.38,
        dist: 1480,
        targetYaw: 0.55,
        targetPitch: 0.38,
        targetDist: 1480,
        velYaw: 0,
        velPitch: 0,
        focusX: 0,
        focusY: 0,
        focusZ: 0,
        targetFocusX: 0,
        targetFocusY: 0,
        targetFocusZ: 0,
        autoPilot: true,
        preset: 'orbit',
        lastInteractAt: 0,
        idleResumeMs: 8000,
      };

      // Pointer / Touch interaction state
      this.drag = {
        active: false,
        moved: false,
        startX: 0,
        startY: 0,
        lastX: 0,
        lastY: 0,
        pinchDist: 0,
      };

      this.visible = true;
      if ('IntersectionObserver' in window) {
        new IntersectionObserver((es) => { this.visible = es[0].isIntersecting; }, { threshold: 0 }).observe(canvas);
      }
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        this.orbitsPaused = true;
        this.cam.autoPilot = false;
      }
      // Display-only on nixfred.cloud: no mouse, wheel or touch capture so the page scrolls.
      this.canvas.style.pointerEvents = 'none';
      this.canvas.style.touchAction = 'auto';
      this.canvas.style.cursor = 'default';
      window.addEventListener('resize', () => this._resize());
      this._resize();
      this._loop(performance.now());
    }

    _createBgStars(count) {
      const stars = [];
      for (let i = 0; i < count; i++) {
        // Distribute on a distant 3D celestial sphere
        const u = Math.random();
        const v = Math.random();
        const theta = u * Math.PI * 2;
        const phi = Math.acos(2 * v - 1);
        const rad = 1150 + Math.random() * 650;
        stars.push({
          x: rad * Math.sin(phi) * Math.cos(theta),
          y: rad * Math.cos(phi),
          z: rad * Math.sin(phi) * Math.sin(theta),
          size: Math.random() * 1.45 + 0.35,
          alpha: Math.random() * 0.6 + 0.18,
          phase: Math.random() * Math.PI * 2,
          color: i % 11 === 0 ? '#FFB347' : i % 8 === 0 ? '#5EF2C0' : i % 13 === 0 ? '#A78BFA' : '#d8e6ff',
        });
      }
      return stars;
    }

    _initHudBindings() {
      const presetWrap = document.getElementById('topo-cam-presets');
      if (presetWrap) {
        presetWrap.addEventListener('click', (ev) => {
          const btn = ev.target.closest('button[data-preset]');
          if (!btn) return;
          this.setCameraPreset(btn.dataset.preset);
        });
      }
      const autoBtn = document.getElementById('topo-auto-btn');
      if (autoBtn) {
        autoBtn.addEventListener('click', () => {
          this.cam.autoPilot = !this.cam.autoPilot;
          if (this.cam.autoPilot) this.cam.lastInteractAt = 0;
          this._syncHudBadges();
        });
      }
      const pauseOrbBtn = document.getElementById('topo-orbit-pause');
      if (pauseOrbBtn) {
        pauseOrbBtn.addEventListener('click', () => {
          this.orbitsPaused = !this.orbitsPaused;
          pauseOrbBtn.classList.toggle('active', this.orbitsPaused);
          pauseOrbBtn.textContent = this.orbitsPaused ? 'Resume Orbits' : 'Freeze Orbits';
        });
      }
      const resetBtn = document.getElementById('topo-cam-reset');
      if (resetBtn) {
        resetBtn.addEventListener('click', () => this.resetCamera());
      }
    }

    setCameraPreset(preset) {
      this.cam.preset = preset;
      this.followTopBw = preset === 'topbw';
      this.cam.lastInteractAt = 0;
      this.cam.autoPilot = true;

      if (preset === 'orbit') {
        this.cam.targetPitch = 0.38;
        this.cam.targetDist = this._defaultDist();
        this.cam.targetFocusX = 0;
        this.cam.targetFocusY = 0;
        this.cam.targetFocusZ = 0;
      } else if (preset === 'top') {
        this.cam.targetPitch = 1.26;
        this.cam.targetDist = this._defaultDist() * 1.12;
        this.cam.targetFocusX = 0;
        this.cam.targetFocusY = 0;
        this.cam.targetFocusZ = 0;
      } else if (preset === 'edge') {
        this.cam.targetPitch = 0.08;
        this.cam.targetDist = this._defaultDist() * 0.94;
        this.cam.targetFocusX = 0;
        this.cam.targetFocusY = 0;
        this.cam.targetFocusZ = 0;
      } else if (preset === 'topbw') {
        this.cam.targetPitch = 0.34;
        this.cam.targetDist = this._defaultDist() * 0.76;
      }

      document.querySelectorAll('#topo-cam-presets button[data-preset]').forEach((b) => {
        b.classList.toggle('active', b.dataset.preset === preset);
      });
      this._syncHudBadges();
    }

    resetCamera() {
      this.cam.velYaw = 0;
      this.cam.velPitch = 0;
      this.setCameraPreset('orbit');
    }

    _defaultDist() {
      return this.w < 640 ? 1740 : 1480;
    }

    setTierFilter(tier) {
      this.tierFilter = tier;
    }

    setFlowFilter(flow) {
      this.flowFilter = flow;
    }

    updateData(fleet, hexPowerW, hexGpuTempC) {
      this.nodes = fleet || [];
      if (Number.isFinite(hexPowerW)) this.hexPowerW = hexPowerW;
      if (Number.isFinite(hexGpuTempC)) this.hexGpuTempC = hexGpuTempC;

      const guests = this.nodes.filter((n) => n.tier === 'hex-guest').sort((a, b) => (a.id === 'graf' ? -1 : b.id === 'graf' ? 1 : a.id.localeCompare(b.id)));
      const works = this.nodes.filter((n) => n.tier === 'workstation').sort((a, b) => a.id.localeCompare(b.id));
      const edges = this.nodes.filter((n) => n.tier === 'edge').sort((a, b) => a.id.localeCompare(b.id));

      // Compute total live bandwidth per node (Tailscale mesh + physical NICs)
      let maxBw = 250000; // floor 250 Kbps so small bursts still animate nicely
      let leader = null;
      let leaderBw = -1;
      for (const n of this.nodes) {
        const bw = this._nodeBandwidth(n);
        if (bw > maxBw) maxBw = bw;
        if (n.id !== 'hex' && bw > leaderBw) {
          leaderBw = bw;
          leader = n;
        }
      }
      this.topBwNode = leader;

      const assignOrbit = (list, baseRadius, radiusSpread, baseSpeed, tiltAmp, baseSize, phaseOffset) => {
        list.forEach((n, idx) => {
          const prev = this.planets.get(n.id);
          const bw = this._nodeBandwidth(n);
          // Dramatic, unmistakable live bandwidth radius scaling (0.78x rocky dwarf -> 2.75x gas giant!)
          const logScore = Math.min(1, Math.log10(Math.max(1500, bw) / 1500) / 4.4); // 1.5 Kbps -> 0, ~40 Mbps -> 1
          const relScore = maxBw > 0 ? Math.pow(bw / maxBw, 0.52) : 0;
          const bwFactor = Math.min(1, logScore * 0.48 + relScore * 0.62);
          const targetRadius = baseSize * (0.78 + bwFactor * 1.95);

          // Emit expanding 3D shockwave ripple whenever a planet's bandwidth jumps noticeably
          if (prev && bw > prev.bw * 1.18 + 60_000) {
            this.ripples.push({
              id: n.id,
              age: 0,
              maxAge: 1.65,
              color: n.accent || '#5EF2C0',
            });
          }

          if (prev) {
            prev.node = n;
            prev.bw = bw;
            prev.bwNorm = bwFactor;
            prev.targetSize = n.id === 'graf' ? Math.max(targetRadius, 15.5) : targetRadius;
          } else {
            const angle0 = (idx / Math.max(1, list.length)) * Math.PI * 2 + phaseOffset;
            const orbitR = baseRadius + (idx % 3) * radiusSpread;
            const tiltX = (((idx * 37) % 100) / 100 - 0.5) * tiltAmp;
            const tiltZ = (((idx * 53 + 17) % 100) / 100 - 0.5) * tiltAmp * 0.85;
            const speed = baseSpeed * (1 - (idx % 3) * 0.1) * (idx % 2 === 0 ? 1 : 0.93);
            this.planets.set(n.id, {
              id: n.id,
              node: n,
              orbitR,
              angle: angle0,
              speed,
              tiltX,
              tiltZ,
              size: n.id === 'graf' ? Math.max(targetRadius, 15.5) : targetRadius,
              targetSize: n.id === 'graf' ? Math.max(targetRadius, 15.5) : targetRadius,
              bw,
              bwNorm: bwFactor,
              hasRing: n.id === 'graf' || n.id === 'fnix' || n.id === 'ai',
              ringColor: n.id === 'graf' ? '#FF8A2B' : n.id === 'fnix' ? '#C084FC' : '#5EF2C0',
              x: 0,
              y: 0,
              z: 0,
              trail: [],
            });
          }
        });
      };

      // Central star hex
      const hex = this.nodes.find((n) => n.id === 'hex');
      if (hex) {
        const prev = this.planets.get('hex');
        const hexBw = this._nodeBandwidth(hex);
        const hexSize = 35 + Math.min(12, (this.hexPowerW / 180) * 10);
        if (prev) {
          prev.node = hex;
          prev.bw = hexBw;
          prev.bwNorm = Math.min(1, this.hexPowerW / 180);
          prev.targetSize = hexSize;
        } else {
          this.planets.set('hex', {
            id: 'hex',
            node: hex,
            orbitR: 0,
            angle: 0,
            speed: 0,
            tiltX: 0,
            tiltZ: 0,
            size: hexSize,
            targetSize: hexSize,
            bw: hexBw,
            bwNorm: 0.6,
            hasRing: true,
            ringColor: '#FF6B00',
            x: 0,
            y: 0,
            z: 0,
            trail: [],
          });
        }
      }

      // Uniform baseline planet radius (11.5) so live bandwidth truly controls who grows biggest!
      assignOrbit(guests, 170, 42, 0.23, 0.38, 11.5, 0.35);
      assignOrbit(works, 332, 34, 0.145, 0.56, 11.5, 1.15);
      assignOrbit(edges, 456, 32, 0.095, 0.5, 11.5, 2.2);

      this._syncPackets();
      this._syncHudBadges();
    }

    _nodeBandwidth(n) {
      return (n.meshRxBps || 0) + (n.meshTxBps || 0) + (n.physRxBps || 0) + (n.physTxBps || 0);
    }

    _syncPackets() {
      const next = [];
      for (const p of this.planets.values()) {
        if (p.id !== 'graf') {
          // Alloy telemetry comets curving into graf
          const count = p.id === 'hex' ? 2 : 1;
          for (let c = 0; c < count; c++) {
            next.push({
              from: p.id,
              to: 'graf',
              kind: 'alloy',
              t: (Math.random() + c * 0.5) % 1,
              speed: 0.22 + Math.random() * 0.14,
              color: '#FF8A2B',
            });
          }
        }
        if (p.id !== 'hex') {
          // Tailnet mesh energy bursts proportional to bandwidth
          const count = p.bwNorm > 0.55 ? 3 : p.bwNorm > 0.25 ? 2 : 1;
          for (let c = 0; c < count; c++) {
            next.push({
              from: p.id,
              to: 'hex',
              kind: 'mesh',
              t: (Math.random() + c / count) % 1,
              speed: 0.16 + p.bwNorm * 0.36 + Math.random() * 0.08,
              color: p.node.tier === 'edge' ? '#A78BFA' : p.node.tier === 'workstation' ? '#38BDF8' : '#5EF2C0',
            });
          }
        }
      }
      this.packets = next;
    }

    _syncHudBadges() {
      const camBadge = document.getElementById('topo-cam-status');
      const autoBtn = document.getElementById('topo-auto-btn');
      const bwBadge = document.getElementById('topo-topbw-badge');

      const manualHold = this.cam.lastInteractAt > 0 && performance.now() - this.cam.lastInteractAt < this.cam.idleResumeMs;
      if (camBadge) {
        if (!this.cam.autoPilot) camBadge.textContent = 'MANUAL CAM · LOCKED';
        else if (manualHold) {
          const left = Math.max(1, Math.ceil((this.cam.idleResumeMs - (performance.now() - this.cam.lastInteractAt)) / 1000));
          camBadge.textContent = `MANUAL CAM · AUTO IN ${left}s`;
        } else if (this.followTopBw && this.topBwNode) {
          camBadge.textContent = `3D AUTOPILOT · TRACKING ${this.topBwNode.id.toUpperCase()}`;
        } else {
          camBadge.textContent = `3D AUTOPILOT · ${this.cam.preset.toUpperCase()}`;
        }
      }
      if (autoBtn) {
        autoBtn.classList.toggle('active', this.cam.autoPilot);
        autoBtn.textContent = this.cam.autoPilot ? 'Auto-Cam: ON' : 'Auto-Cam: OFF';
      }
      if (bwBadge && this.topBwNode && window.GrafCharts) {
        const rate = window.GrafCharts.fmtBytesRate(this._nodeBandwidth(this.topBwNode), true);
        bwBadge.textContent = `LARGEST PLANET: ${this.topBwNode.id} · ${rate}`;
      }
    }

    _isPlanetVisible(p) {
      if (this.tierFilter === 'all') return true;
      if (this.tierFilter === 'core') return p.node.tier === 'core' || p.node.tier === 'hex-guest';
      return p.id === 'hex' || p.id === 'graf' || p.node.tier === this.tierFilter;
    }

    /* ========================================================================
       USER CAMERA CONTROLS (MOUSE DRAG, WHEEL ZOOM, 1-FINGER ORBIT, 2-FINGER PINCH)
       ======================================================================== */

    _markUserInteract() {
      this.cam.lastInteractAt = performance.now();
      this.followTopBw = false;
      this._syncHudBadges();
    }

    _bindEvents() {
      window.addEventListener('resize', () => this._resize());

      // Mouse drag to orbit camera
      this.canvas.addEventListener('mousedown', (ev) => {
        this.drag.active = true;
        this.drag.moved = false;
        this.drag.startX = ev.clientX;
        this.drag.startY = ev.clientY;
        this.drag.lastX = ev.clientX;
        this.drag.lastY = ev.clientY;
        this.canvas.style.cursor = 'grabbing';
      });

      window.addEventListener('mousemove', (ev) => {
        if (this.drag.active) {
          const dx = ev.clientX - this.drag.lastX;
          const dy = ev.clientY - this.drag.lastY;
          if (Math.hypot(ev.clientX - this.drag.startX, ev.clientY - this.drag.startY) > 5) {
            this.drag.moved = true;
          }
          this.drag.lastX = ev.clientX;
          this.drag.lastY = ev.clientY;
          this.cam.targetYaw -= dx * 0.0065;
          this.cam.targetPitch = Math.max(-1.32, Math.min(1.32, this.cam.targetPitch + dy * 0.0058));
          this.cam.velYaw = -dx * 0.0022;
          this.cam.velPitch = dy * 0.0018;
          this._markUserInteract();
          this.tooltip.classList.add('hidden');
          return;
        }

        const rect = this.canvas.getBoundingClientRect();
        const mx = ev.clientX - rect.left;
        const my = ev.clientY - rect.top;
        if (mx < 0 || my < 0 || mx > rect.width || my > rect.height) return;
        const hit = this._hitTest(mx, my, 12);
        this.hoveredId = hit ? hit.id : null;
        this.canvas.style.cursor = hit ? 'pointer' : 'grab';
        this._renderTooltip(hit, mx, my);
      });

      window.addEventListener('mouseup', () => {
        if (!this.drag.active) return;
        this.drag.active = false;
        this.canvas.style.cursor = this.hoveredId ? 'pointer' : 'grab';
      });

      this.canvas.addEventListener('mouseleave', () => {
        if (!this.drag.active) {
          this.hoveredId = null;
          this.tooltip.classList.add('hidden');
        }
      });

      // Scroll wheel zoom (only zooms when pointer is over canvas; ctrl/normal wheel clamped nicely)
      this.canvas.addEventListener(
        'wheel',
        (ev) => {
          ev.preventDefault();
          const factor = ev.deltaY > 0 ? 1.08 : 0.92;
          this.cam.targetDist = Math.max(760, Math.min(2650, this.cam.targetDist * factor));
          this._markUserInteract();
        },
        { passive: false },
      );

      // Click planet to inspect (ignored if user was dragging camera)
      this.canvas.addEventListener('click', (ev) => {
        if (this.drag.moved) return;
        const rect = this.canvas.getBoundingClientRect();
        const hit = this._hitTest(ev.clientX - rect.left, ev.clientY - rect.top, this.w < 640 ? 20 : 12);
        if (hit && this.onSelectHost) {
          this.onSelectHost(hit.id);
        }
      });

      // Double-click empty space to reset camera smoothly
      this.canvas.addEventListener('dblclick', (ev) => {
        const rect = this.canvas.getBoundingClientRect();
        const hit = this._hitTest(ev.clientX - rect.left, ev.clientY - rect.top, 14);
        if (!hit) this.resetCamera();
      });

      // Touch controls for iPhone Safari (1-finger orbit, 2-finger pinch zoom, tap planet to inspect)
      this.canvas.addEventListener(
        'touchstart',
        (ev) => {
          if (ev.touches.length === 1) {
            const t = ev.touches[0];
            this.drag.active = true;
            this.drag.moved = false;
            this.drag.startX = t.clientX;
            this.drag.startY = t.clientY;
            this.drag.lastX = t.clientX;
            this.drag.lastY = t.clientY;
            this.drag.pinchDist = 0;
          } else if (ev.touches.length === 2) {
            this.drag.active = false;
            this.drag.moved = true;
            this.drag.pinchDist = Math.hypot(
              ev.touches[0].clientX - ev.touches[1].clientX,
              ev.touches[0].clientY - ev.touches[1].clientY,
            );
          }
        },
        { passive: true },
      );

      this.canvas.addEventListener(
        'touchmove',
        (ev) => {
          if (ev.touches.length === 1 && this.drag.active) {
            const t = ev.touches[0];
            const dx = t.clientX - this.drag.lastX;
            const dy = t.clientY - this.drag.lastY;
            const tdx = Math.abs(t.clientX - this.drag.startX);
            const tdy = Math.abs(t.clientY - this.drag.startY);
            if (!this.drag.moved && tdy > 8 && tdy > tdx * 1.2) {
              // vertical swipe: let the page scroll (iPhone friendly)
              this.drag.active = false;
              return;
            }
            if (Math.hypot(tdx, tdy) > 6) {
              this.drag.moved = true;
              ev.preventDefault();
            }
            this.drag.lastX = t.clientX;
            this.drag.lastY = t.clientY;
            this.cam.targetYaw -= dx * 0.008;
            this.cam.targetPitch = Math.max(-1.32, Math.min(1.32, this.cam.targetPitch + dy * 0.007));
            this.cam.velYaw = -dx * 0.0025;
            this.cam.velPitch = dy * 0.002;
            this._markUserInteract();
          } else if (ev.touches.length === 2) {
            ev.preventDefault();
            const d = Math.hypot(
              ev.touches[0].clientX - ev.touches[1].clientX,
              ev.touches[0].clientY - ev.touches[1].clientY,
            );
            if (this.drag.pinchDist > 0 && d > 0) {
              const ratio = this.drag.pinchDist / d;
              this.cam.targetDist = Math.max(760, Math.min(2650, this.cam.targetDist * ratio));
              this._markUserInteract();
            }
            this.drag.pinchDist = d;
          }
        },
        { passive: false },
      );

      this.canvas.addEventListener(
        'touchend',
        (ev) => {
          if (ev.touches.length === 0) {
            this.drag.active = false;
            this.drag.pinchDist = 0;
          }
        },
        { passive: true },
      );
    }

    _resize() {
      const rect = this.canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.w = Math.max(320, rect.width);
      this.h = Math.max(400, rect.height);
      this.canvas.width = Math.floor(this.w * dpr);
      this.canvas.height = Math.floor(this.h * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (this.cam.lastInteractAt === 0 && this.cam.preset === 'orbit') {
        this.cam.targetDist = this._defaultDist();
      }
    }

    /* ========================================================================
       3D MATH & CAMERA PROJECTION
       ======================================================================== */

    _orbitPoint3D(orbitR, angle, tiltX, tiltZ) {
      let x = Math.cos(angle) * orbitR;
      let y = 0;
      let z = Math.sin(angle) * orbitR;

      // Tilt around X axis
      const cx = Math.cos(tiltX);
      const sx = Math.sin(tiltX);
      const y1 = y * cx - z * sx;
      const z1 = y * sx + z * cx;

      // Tilt around Z axis
      const cz = Math.cos(tiltZ);
      const sz = Math.sin(tiltZ);
      const x2 = x * cz - y1 * sz;
      const y2 = x * sz + y1 * cz;

      return { x: x2, y: y2, z: z1 };
    }

    _project(wx, wy, wz) {
      // Translate relative to camera focus target
      const rx = wx - this.cam.focusX;
      const ry = wy - this.cam.focusY;
      const rz = wz - this.cam.focusZ;

      // Rotate by camera -yaw around Y
      const cy = Math.cos(-this.cam.yaw);
      const sy = Math.sin(-this.cam.yaw);
      const x1 = rx * cy - rz * sy;
      const z1 = rx * sy + rz * cy;

      // Rotate by camera pitch around X
      const cp = Math.cos(this.cam.pitch);
      const sp = Math.sin(this.cam.pitch);
      const y2 = ry * cp - z1 * sp;
      const z2 = ry * sp + z1 * cp;

      // Depth relative to camera eye at (0, 0, -dist)
      const camZ = z2 + this.cam.dist;
      if (camZ < 60) return null;

      // Cinematic telephoto focal length: fills desktop wide viewport cleanly while preventing foreground fisheye distortion
      const fov = this.w < 640 ? this.w * 1.56 : Math.min(this.w * 0.96, this.h * 2.15);
      const scale = fov / camZ;
      const centerY = this.w < 640 ? this.h * 0.56 : this.h * 0.5;
      return {
        sx: this.w * 0.5 + x1 * scale,
        sy: centerY + y2 * scale,
        scale,
        depth: camZ,
        camX: x1,
        camY: y2,
      };
    }

    _hitTest(mx, my, pad = 12) {
      // Iterate front-to-back (smallest depth first)
      const sorted = [...this.projected].sort((a, b) => a.depth - b.depth);
      for (const item of sorted) {
        const dx = mx - item.sx;
        const dy = my - item.sy;
        const r = item.screenR + pad;
        if (dx * dx + dy * dy <= r * r) {
          return item.planet.node;
        }
      }
      return null;
    }

    _renderTooltip(node, mx, my) {
      if (!node) {
        this.tooltip.classList.add('hidden');
        return;
      }
      this.tooltip.classList.remove('hidden');
      const bw = window.GrafCharts.fmtBytesRate(this._nodeBandwidth(node), true);
      const meshBw = window.GrafCharts.fmtBytesRate((node.meshRxBps || 0) + (node.meshTxBps || 0), true);
      this.tooltip.innerHTML = '';

      const h4 = document.createElement('h4');
      const nameSpan = document.createElement('span');
      nameSpan.textContent = node.id;
      const badge = document.createElement('span');
      badge.className = `tier-tag ${node.tier}`;
      badge.textContent = node.badge;
      h4.appendChild(nameSpan);
      h4.appendChild(badge);
      this.tooltip.appendChild(h4);

      const role = document.createElement('div');
      role.className = 'tt-role';
      role.textContent = `${node.role} · ${node.os} ${node.arch}`;
      this.tooltip.appendChild(role);

      const grid = document.createElement('div');
      grid.className = 'tt-grid';
      const stats = [
        ['CPU', `${node.cpuPct.toFixed(1)}%`],
        ['RAM', `${node.ramPct.toFixed(1)}% (${node.ramTotalGb}G)`],
        ['TOTAL BW', bw],
        ['TAILNET', meshBw],
      ];
      for (const [k, v] of stats) {
        const cell = document.createElement('div');
        cell.textContent = `${k}: ${v}`;
        grid.appendChild(cell);
      }
      this.tooltip.appendChild(grid);

      const cta = document.createElement('div');
      cta.className = 'tt-cta';
      cta.textContent = 'Tap or click to pin this node';
      this.tooltip.appendChild(cta);

      const tx = mx + 290 > this.w ? Math.max(12, mx - 270) : mx + 18;
      const ty = my + 165 > this.h ? Math.max(12, my - 150) : my + 12;
      this.tooltip.style.left = `${tx}px`;
      this.tooltip.style.top = `${ty}px`;
    }

    /* ========================================================================
       60FPS SIMULATION & RENDER LOOP
       ======================================================================== */

    _loop(now) {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;

      if (!document.hidden && this.visible) {
        this._step(dt, now);
        this._draw(now);
      }
      this.raf = requestAnimationFrame((t) => this._loop(t));
    }

    _step(dt, now) {
      if (!this.orbitsPaused) {
        this.simTime += dt;
      }

      // 1. Step planetary 3D orbits + smooth spring bandwidth size modulation + motion trails
      for (const p of this.planets.values()) {
        p.size += (p.targetSize - p.size) * Math.min(1, dt * 3.8);

        if (p.id === 'hex') {
          p.x = 0;
          p.y = 0;
          p.z = 0;
          continue;
        }

        if (!this.orbitsPaused) {
          // Busier planets slightly accelerate along their orbit!
          const speedBoost = 1 + p.bwNorm * 0.45;
          p.angle = (p.angle + p.speed * speedBoost * dt) % (Math.PI * 2);
        }
        const pos = this._orbitPoint3D(p.orbitR, p.angle, p.tiltX, p.tiltZ);
        p.x = pos.x;
        p.y = pos.y;
        p.z = pos.z;

        if (!this.orbitsPaused) {
          p.trail.push({ x: p.x, y: p.y, z: p.z });
          if (p.trail.length > 26) p.trail.shift();
        }
      }

      // 2. Step bandwidth shockwave ripples
      for (let i = this.ripples.length - 1; i >= 0; i--) {
        this.ripples[i].age += dt;
        if (this.ripples[i].age >= this.ripples[i].maxAge) {
          this.ripples.splice(i, 1);
        }
      }

      // 3. Autonomous Cinematic Camera Director + Inertial Damping
      const userIdle = this.cam.lastInteractAt === 0 || now - this.cam.lastInteractAt >= this.cam.idleResumeMs;

      if (!this.drag.active) {
        // Apply inertial glide after flick
        this.cam.targetYaw += this.cam.velYaw;
        this.cam.targetPitch = Math.max(-1.32, Math.min(1.32, this.cam.targetPitch + this.cam.velPitch));
        this.cam.velYaw *= Math.pow(0.06, dt);
        this.cam.velPitch *= Math.pow(0.06, dt);

        if (this.cam.autoPilot && userIdle) {
          // Graceful continuous 3D camera sweep + subtle pitch/zoom breathing!
          const yawSpeed = this.cam.preset === 'top' ? 0.09 : 0.13;
          this.cam.targetYaw += yawSpeed * dt;

          if (this.cam.preset === 'orbit') {
            this.cam.targetPitch = 0.37 + Math.sin(now * 0.00028) * 0.19;
            const baseD = this._defaultDist();
            this.cam.targetDist = baseD + Math.cos(now * 0.00021) * (baseD * 0.07);
            this.cam.targetFocusX = 0;
            this.cam.targetFocusY = 0;
            this.cam.targetFocusZ = 0;
          } else if (this.followTopBw && this.topBwNode) {
            const tp = this.planets.get(this.topBwNode.id);
            if (tp) {
              this.cam.targetFocusX = tp.x * 0.72;
              this.cam.targetFocusY = tp.y * 0.72;
              this.cam.targetFocusZ = tp.z * 0.72;
              this.cam.targetPitch = 0.34 + Math.sin(now * 0.0004) * 0.12;
            }
          }
        }
      }

      // Smooth critically damped camera interpolation
      const lerp = Math.min(1, dt * 5.2);
      this.cam.yaw += (this.cam.targetYaw - this.cam.yaw) * lerp;
      this.cam.pitch += (this.cam.targetPitch - this.cam.pitch) * lerp;
      this.cam.dist += (this.cam.targetDist - this.cam.dist) * lerp;
      this.cam.focusX += (this.cam.targetFocusX - this.cam.focusX) * lerp;
      this.cam.focusY += (this.cam.targetFocusY - this.cam.focusY) * lerp;
      this.cam.focusZ += (this.cam.targetFocusZ - this.cam.focusZ) * lerp;

      // Refresh countdown HUD label roughly twice a second
      if (Math.floor(now / 500) !== Math.floor((now - dt * 1000) / 500)) {
        this._syncHudBadges();
      }
    }

    _draw(now) {
      const ctx = this.ctx;
      const w = this.w;
      const h = this.h;
      ctx.clearRect(0, 0, w, h);

      // Deep cosmic obsidian nebula backdrop + parallax galactic band that drifts as 3D camera orbits
      const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 16, w * 0.5, h * 0.5, Math.max(w, h) * 0.68);
      bg.addColorStop(0, 'rgba(255, 107, 0, 0.12)');
      bg.addColorStop(0.35, 'rgba(20, 30, 56, 0.2)');
      bg.addColorStop(0.75, 'rgba(7, 11, 22, 0.45)');
      bg.addColorStop(1, 'rgba(4, 6, 12, 0.88)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Soft 3D parallax galactic nebula clouds drifting smoothly with camera yaw & pitch
      const nebX1 = w * 0.5 + Math.sin(this.cam.yaw * 0.7) * w * 0.28;
      const nebY1 = h * 0.5 - Math.sin(this.cam.pitch) * h * 0.24;
      const neb1 = ctx.createRadialGradient(nebX1, nebY1, 20, nebX1, nebY1, Math.max(w, h) * 0.42);
      neb1.addColorStop(0, 'rgba(94, 242, 192, 0.065)');
      neb1.addColorStop(0.5, 'rgba(56, 189, 248, 0.035)');
      neb1.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = neb1;
      ctx.fillRect(0, 0, w, h);

      const nebX2 = w * 0.5 - Math.cos(this.cam.yaw * 0.6) * w * 0.3;
      const nebY2 = h * 0.48 + Math.sin(this.cam.pitch) * h * 0.22;
      const neb2 = ctx.createRadialGradient(nebX2, nebY2, 16, nebX2, nebY2, Math.max(w, h) * 0.38);
      neb2.addColorStop(0, 'rgba(167, 139, 250, 0.065)');
      neb2.addColorStop(1, 'rgba(167, 139, 250, 0)');
      ctx.fillStyle = neb2;
      ctx.fillRect(0, 0, w, h);

      // 1. Draw 3D Parallax Starfield rotating with camera
      for (const s of this.bgStars) {
        const pr = this._project(s.x, s.y, s.z);
        if (!pr || pr.sx < -4 || pr.sx > w + 4 || pr.sy < -4 || pr.sy > h + 4) continue;
        const tw = 0.55 + 0.45 * Math.sin(now * 0.002 + s.phase);
        ctx.globalAlpha = s.alpha * tw;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(pr.sx, pr.sy, s.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 2. Draw subtle 3D tilted orbital path ellipses + equatorial reference grid
      this._drawOrbitalPaths(ctx);

      // 3. Draw 3D curved telemetry links & flowing glowing energy packets
      this._drawLinksAndPackets(ctx, now);

      // 4. Project all visible planets and depth-sort back-to-front (Painter's Algorithm!)
      const projected = [];
      for (const p of this.planets.values()) {
        if (!this._isPlanetVisible(p)) continue;
        const pr = this._project(p.x, p.y, p.z);
        if (!pr) continue;

        // Live breathing heartbeat pulse scaled by CPU % + bandwidth!
        const pulseSpeed = 0.0025 + p.bwNorm * 0.0045 + (p.node.cpuPct || 0) * 0.00004;
        const pulseAmp = p.id === 'hex' ? 0.045 : 0.04 + p.bwNorm * 0.095;
        const pulse = 1 + Math.sin(now * pulseSpeed + p.orbitR * 0.05) * pulseAmp;
        const screenR = Math.max(5.5, p.size * pr.scale * pulse);

        projected.push({
          planet: p,
          sx: pr.sx,
          sy: pr.sy,
          scale: pr.scale,
          depth: pr.depth,
          screenR,
        });
      }

      projected.sort((a, b) => b.depth - a.depth);
      this.projected = projected;

      // 5. Render each planet in true back-to-front 3D order (spheres & rings first)
      const hexProj = projected.find((x) => x.planet.id === 'hex');
      for (const item of projected) {
        if (item.planet.id === 'hex') {
          this._drawHexSun(ctx, item, now);
        } else {
          this._drawPlanet(ctx, item, hexProj, now);
        }
      }

      // 6. Render 3D expanding bandwidth shockwave ripples
      for (const rip of this.ripples) {
        const p = this.planets.get(rip.id);
        if (!p || !this._isPlanetVisible(p)) continue;
        const pr = this._project(p.x, p.y, p.z);
        if (!pr) continue;
        const frac = rip.age / rip.maxAge;
        const rad = (p.size * 1.15 + frac * 54) * pr.scale;
        ctx.save();
        ctx.strokeStyle = rip.color;
        ctx.globalAlpha = (1 - frac) * 0.78;
        ctx.lineWidth = Math.max(1, 2.3 * (1 - frac));
        ctx.beginPath();
        ctx.ellipse(pr.sx, pr.sy, rad, rad * Math.max(0.28, Math.abs(Math.sin(this.cam.pitch)) + 0.2), 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 7. Render smart de-collided HUD planet labels on top with obsidian glass pills
      this._drawDeCollidedLabels(ctx, projected);
    }

    _drawOrbitalPaths(ctx) {
      const steps = 64;
      for (const p of this.planets.values()) {
        if (p.id === 'hex' || !this._isPlanetVisible(p)) continue;
        const isHovered = this.hoveredId === p.id;
        ctx.beginPath();
        let started = false;
        for (let i = 0; i <= steps; i++) {
          const a = (i / steps) * Math.PI * 2;
          const pt = this._orbitPoint3D(p.orbitR, a, p.tiltX, p.tiltZ);
          const pr = this._project(pt.x, pt.y, pt.z);
          if (!pr) {
            started = false;
            continue;
          }
          if (!started) {
            ctx.moveTo(pr.sx, pr.sy);
            started = true;
          } else {
            ctx.lineTo(pr.sx, pr.sy);
          }
        }
        ctx.strokeStyle = isHovered
          ? `${p.node.accent || '#5EF2C0'}75`
          : p.node.tier === 'hex-guest'
            ? 'rgba(94, 242, 192, 0.075)'
            : p.node.tier === 'workstation'
              ? 'rgba(56, 189, 248, 0.085)'
              : 'rgba(167, 139, 250, 0.08)';
        ctx.lineWidth = isHovered ? 1.5 : 0.85;
        ctx.stroke();

        // Fading comet motion trail behind each planet
        if (p.trail.length > 2) {
          for (let i = 1; i < p.trail.length; i++) {
            const a = this._project(p.trail[i - 1].x, p.trail[i - 1].y, p.trail[i - 1].z);
            const b = this._project(p.trail[i].x, p.trail[i].y, p.trail[i].z);
            if (!a || !b) continue;
            const frac = i / p.trail.length;
            ctx.strokeStyle = p.node.accent || '#5EF2C0';
            ctx.globalAlpha = frac * (0.18 + p.bwNorm * 0.34);
            ctx.lineWidth = Math.max(0.8, frac * (1.6 + p.bwNorm * 2.2) * b.scale);
            ctx.beginPath();
            ctx.moveTo(a.sx, a.sy);
            ctx.lineTo(b.sx, b.sy);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }
      }
    }

    _drawLinksAndPackets(ctx, now) {
      const hex = this.planets.get('hex');
      const graf = this.planets.get('graf');
      const hexPr = hex ? this._project(hex.x, hex.y, hex.z) : null;
      const grafPr = graf ? this._project(graf.x, graf.y, graf.z) : null;

      // Subtle live 3D beams
      for (const p of this.planets.values()) {
        if (!this._isPlanetVisible(p)) continue;
        const pPr = this._project(p.x, p.y, p.z);
        if (!pPr) continue;

        if (hexPr && p.id !== 'hex' && (this.flowFilter === 'both' || this.flowFilter === 'mesh')) {
          const hot = this.hoveredId === p.id || this.hoveredId === 'hex' || p.bwNorm > 0.45;
          ctx.beginPath();
          ctx.moveTo(hexPr.sx, hexPr.sy);
          ctx.lineTo(pPr.sx, pPr.sy);
          ctx.strokeStyle = hot
            ? `rgba(94, 242, 192, ${0.14 + p.bwNorm * 0.32})`
            : 'rgba(94, 242, 192, 0.065)';
          ctx.lineWidth = hot ? 1.1 + p.bwNorm * 1.4 : 0.7;
          ctx.stroke();
        }

        if (grafPr && p.id !== 'graf' && (this.flowFilter === 'both' || this.flowFilter === 'alloy')) {
          const hot = this.hoveredId === p.id || this.hoveredId === 'graf';
          // 3D arched midpoint above orbital plane
          const mid = this._project((p.x + graf.x) * 0.5, (p.y + graf.y) * 0.5 - 46, (p.z + graf.z) * 0.5);
          if (mid) {
            ctx.beginPath();
            ctx.moveTo(pPr.sx, pPr.sy);
            ctx.quadraticCurveTo(mid.sx, mid.sy, grafPr.sx, grafPr.sy);
            ctx.strokeStyle = hot ? 'rgba(255, 138, 43, 0.42)' : 'rgba(255, 107, 0, 0.08)';
            ctx.lineWidth = hot ? 1.4 : 0.75;
            ctx.stroke();
          }
        }
      }

      // Glowing 3D data packets flying through space
      const dtStep = this.orbitsPaused ? 0 : 0.016;
      for (const pk of this.packets) {
        if (this.flowFilter !== 'both' && pk.kind !== this.flowFilter) continue;
        const a = this.planets.get(pk.from);
        const b = this.planets.get(pk.to);
        if (!a || !b || !this._isPlanetVisible(a) || !this._isPlanetVisible(b)) continue;

        pk.t = (pk.t + pk.speed * dtStep) % 1;
        let wx;
        let wy;
        let wz;
        if (pk.kind === 'alloy') {
          const mx = (a.x + b.x) * 0.5;
          const my = (a.y + b.y) * 0.5 - 46;
          const mz = (a.z + b.z) * 0.5;
          const inv = 1 - pk.t;
          wx = inv * inv * a.x + 2 * inv * pk.t * mx + pk.t * pk.t * b.x;
          wy = inv * inv * a.y + 2 * inv * pk.t * my + pk.t * pk.t * b.y;
          wz = inv * inv * a.z + 2 * inv * pk.t * mz + pk.t * pk.t * b.z;
        } else {
          wx = a.x + (b.x - a.x) * pk.t;
          wy = a.y + (b.y - a.y) * pk.t;
          wz = a.z + (b.z - a.z) * pk.t;
        }

        const pr = this._project(wx, wy, wz);
        if (!pr) continue;
        const r = Math.max(1.4, (pk.kind === 'alloy' ? 2.4 : 2.1 + a.bwNorm * 1.4) * pr.scale);
        ctx.fillStyle = pk.color;
        ctx.shadowColor = pk.color;
        ctx.shadowBlur = 9;
        ctx.beginPath();
        ctx.arc(pr.sx, pr.sy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      void now;
    }

    _drawHexSun(ctx, item, now) {
      const { sx, sy, screenR, planet } = item;
      const hovered = this.hoveredId === 'hex';
      const r = screenR + (hovered ? 4 : 0);
      const flare = 1 + Math.sin(now * 0.004) * 0.08 + Math.min(0.25, (this.hexPowerW / 180) * 0.22);

      // Outer volumetric solar corona
      const corona = ctx.createRadialGradient(sx, sy, r * 0.35, sx, sy, r * 3.1 * flare);
      corona.addColorStop(0, 'rgba(255, 210, 120, 0.55)');
      corona.addColorStop(0.28, 'rgba(255, 107, 0, 0.32)');
      corona.addColorStop(0.62, 'rgba(255, 70, 0, 0.08)');
      corona.addColorStop(1, 'rgba(255, 107, 0, 0)');
      ctx.fillStyle = corona;
      ctx.beginPath();
      ctx.arc(sx, sy, r * 3.1 * flare, 0, Math.PI * 2);
      ctx.fill();

      // 3D Tilted Equatorial Plasma Accretion Ring (back half + front glow)
      const tiltRatio = Math.max(0.2, Math.abs(Math.sin(this.cam.pitch)) * 0.85);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(Math.sin(now * 0.0004) * 0.14 - 0.18);
      ctx.strokeStyle = 'rgba(255, 168, 76, 0.5)';
      ctx.lineWidth = Math.max(1.4, r * 0.08);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.85, r * 1.85 * tiltRatio, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(94, 242, 192, 0.32)';
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 2.25, r * 2.25 * tiltRatio, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Molten 3D sphere gradient
      const sunGrad = ctx.createRadialGradient(sx - r * 0.28, sy - r * 0.28, r * 0.08, sx, sy, r);
      sunGrad.addColorStop(0, '#fff7db');
      sunGrad.addColorStop(0.32, '#ffb347');
      sunGrad.addColorStop(0.72, '#ff6b00');
      sunGrad.addColorStop(1, '#8c2200');
      ctx.fillStyle = sunGrad;
      ctx.shadowColor = '#ff6b00';
      ctx.shadowBlur = hovered ? 32 : 22;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      // Crisp inner telemetry readout
      ctx.fillStyle = '#090c14';
      ctx.font = `900 ${Math.max(11, Math.round(r * 0.42))}px Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('HEX', sx, sy - r * 0.12);

      ctx.fillStyle = '#fff5e0';
      ctx.font = `700 ${Math.max(9, Math.round(r * 0.28))}px JetBrains Mono, monospace`;
      ctx.fillText(`${Math.round(this.hexPowerW)}W`, sx, sy + r * 0.34);
      void planet;
    }

    _drawPlanet(ctx, item, hexProj, now) {
      const { sx, sy, screenR, planet, depth } = item;
      const n = planet.node;
      const hovered = this.hoveredId === planet.id;
      const isTopBw = Boolean(this.topBwNode && this.topBwNode.id === planet.id);
      const r = screenR + (hovered ? 3.5 : 0);
      const color = n.accent || '#5EF2C0';

      // Depth atmospheric attenuation (closer planets pop brighter, far back planets soften gently)
      const depthAlpha = Math.max(0.5, Math.min(1, 1850 / Math.max(850, depth)));
      ctx.save();
      ctx.globalAlpha = depthAlpha;

      // Directional sunlight vector from hex to this planet for true 3D shading!
      let lx = -0.35;
      let ly = -0.35;
      if (hexProj) {
        const dx = hexProj.sx - sx;
        const dy = hexProj.sy - sy;
        const len = Math.hypot(dx, dy) || 1;
        lx = (dx / len) * 0.42;
        ly = (dy / len) * 0.42;
      }

      // Soft atmospheric Fresnel halo (grows stronger with bandwidth!)
      const haloR = r * (1.8 + planet.bwNorm * 0.9);
      const halo = ctx.createRadialGradient(sx, sy, r * 0.7, sx, sy, haloR);
      halo.addColorStop(0, `${color}${hovered || isTopBw ? '6b' : '3d'}`);
      halo.addColorStop(1, `${color}00`);
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(sx, sy, haloR, 0, Math.PI * 2);
      ctx.fill();

      // Rhythmic live-bandwidth energy pulse ring radiating continuously from high-bandwidth worlds!
      if (planet.bwNorm > 0.36) {
        const cycle = ((now * (0.00055 + planet.bwNorm * 0.00065) + planet.orbitR * 0.01) % 1);
        const pulseR = r * (1.1 + cycle * (0.95 + planet.bwNorm * 0.5));
        ctx.save();
        ctx.strokeStyle = isTopBw ? '#FFB347' : color;
        ctx.globalAlpha = (1 - cycle) * (0.35 + planet.bwNorm * 0.35);
        ctx.lineWidth = Math.max(0.9, 1.8 * (1 - cycle));
        ctx.beginPath();
        ctx.arc(sx, sy, pulseR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Back half of planetary ring (for ringed worlds: graf, ai, fnix)
      const ringTilt = Math.max(0.24, Math.abs(Math.sin(this.cam.pitch + 0.3)) * 0.75);
      if (planet.hasRing) {
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(planet.id === 'graf' ? -0.32 : 0.25);
        ctx.strokeStyle = `${planet.ringColor}78`;
        ctx.lineWidth = Math.max(1.2, r * 0.12);
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.95, r * 1.95 * ringTilt, 0, Math.PI, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 3D Lit Sphere Body (sun-facing highlight + obsidian night hemisphere)
      const sphereGrad = ctx.createRadialGradient(
        sx + r * lx,
        sy + r * ly,
        r * 0.1,
        sx,
        sy,
        r * 1.05,
      );
      sphereGrad.addColorStop(0, '#ffffff');
      sphereGrad.addColorStop(0.28, color);
      sphereGrad.addColorStop(0.74, '#131d34');
      sphereGrad.addColorStop(1, '#060a14');

      ctx.fillStyle = sphereGrad;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();

      // Subtle crisp rim highlight
      ctx.strokeStyle = hovered ? '#ffffff' : isTopBw ? '#FFB347' : `${color}aa`;
      ctx.lineWidth = hovered ? 2.2 : isTopBw ? 1.8 : 1.1;
      ctx.stroke();

      // Front half of planetary ring (drawn OVER the sphere for real 3D occlusion!)
      if (planet.hasRing) {
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(planet.id === 'graf' ? -0.32 : 0.25);
        ctx.strokeStyle = `${planet.ringColor}cc`;
        ctx.lineWidth = Math.max(1.4, r * 0.13);
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.95, r * 1.95 * ringTilt, 0, 0, Math.PI);
        ctx.stroke();
        ctx.restore();
      }

      // Rotating sci-fi lock-on reticle on hovered OR #1 top-bandwidth planet
      if (hovered || isTopBw) {
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(now * (hovered ? 0.0022 : 0.0012));
        ctx.strokeStyle = hovered ? '#ffffff' : '#FFB347';
        ctx.globalAlpha = hovered || this.followTopBw ? 0.92 : 0.58;
        ctx.lineWidth = hovered || this.followTopBw ? 1.7 : 1.25;
        const br = r + (hovered ? 7 : 5.5);
        for (let q = 0; q < 4; q++) {
          const a0 = q * (Math.PI / 2) + 0.28;
          ctx.beginPath();
          ctx.arc(0, 0, br, a0, a0 + 0.5);
          ctx.stroke();
        }
        ctx.restore();
      }

      ctx.restore();
    }

    _drawDeCollidedLabels(ctx, projected) {
      const compact = this.w < 640;
      const topId = this.topBwNode ? this.topBwNode.id : null;
      const topPad = compact ? 52 : 46;

      // Priority order: hovered > hex > top bandwidth > graf > highest bandwidth > frontmost depth
      const items = [...projected].sort((a, b) => {
        const score = (it) => {
          const id = it.planet.id;
          if (id === this.hoveredId) return 1000;
          if (id === 'hex') return 900;
          if (id === topId) return 820;
          if (id === 'graf') return 760;
          return it.planet.bwNorm * 220 + (2200 - it.depth) * 0.1;
        };
        return score(b) - score(a);
      });

      // Pre-seed no-go obstacle boxes with the HEX sun & all planet spheres so labels NEVER cover HEX or another world!
      const sphereObstacles = projected.map((it) => {
        const pad = it.planet.id === 'hex' ? it.screenR * 1.15 : it.screenR * 0.92;
        return {
          id: it.planet.id,
          x: it.sx - pad,
          y: it.sy - pad,
          w: pad * 2,
          h: pad * 2,
        };
      });

      const placed = [];
      const rectHits = (rect, b, padX, padY) =>
        rect.x < b.x + b.w + padX &&
        rect.x + rect.w + padX > b.x &&
        rect.y < b.y + b.h + padY &&
        rect.y + rect.h + padY > b.y;

      const hasCollision = (rect, selfId, checkSpheres) => {
        if (placed.some((b) => rectHits(rect, b, 5, 3))) return true;
        if (checkSpheres) {
          if (sphereObstacles.some((s) => s.id !== selfId && rectHits(rect, s, 2, 2))) return true;
        } else {
          // Always protect HEX sun from being covered by any label!
          const hexObs = sphereObstacles.find((s) => s.id === 'hex');
          if (hexObs && selfId !== 'hex' && rectHits(rect, hexObs, 3, 3)) return true;
        }
        return false;
      };

      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      let subCount = 0;
      for (const item of items) {
        const p = item.planet;
        const n = p.node;
        const isHex = p.id === 'hex';
        const isTop = p.id === topId;
        const isHover = p.id === this.hoveredId;
        const isGraf = p.id === 'graf';

        const title = isHex ? `hex · ${Math.round(n.cpuPct)}% · ${Math.round(this.hexGpuTempC)}°C` : p.id;
        const showSub =
          !isHex &&
          (isHover || isTop || isGraf || (!compact && p.bwNorm > 0.28) || (compact && subCount < 3 && p.bwNorm > 0.35));
        const subText =
          showSub && window.GrafCharts
            ? `${Math.round(n.cpuPct)}% · ${window.GrafCharts.fmtBytesRate(p.bw, true)}`
            : '';

        const titleFont =
          isHover || isGraf || isTop || isHex
            ? compact
              ? '700 10.5px JetBrains Mono, monospace'
              : '700 11.5px JetBrains Mono, monospace'
            : compact
              ? '600 9.5px JetBrains Mono, monospace'
              : '600 10.5px JetBrains Mono, monospace';
        const subFont = compact ? '600 8.5px JetBrains Mono, monospace' : '600 9px JetBrains Mono, monospace';

        ctx.font = titleFont;
        const tw = ctx.measureText(title).width;
        let sw = 0;
        if (subText) {
          ctx.font = subFont;
          sw = ctx.measureText(subText).width;
        }

        const boxW = Math.max(tw, sw) + (isHover || isTop || isHex ? 12 : 6);
        const boxH = subText ? (compact ? 24 : 26) : compact ? 14 : 16;
        const r = item.screenR;

        // Candidate placements around the planet: below, above, right, left, diagonals
        const candidates = [
          { cx: item.sx, cy: item.sy + r + boxH * 0.5 + 6, nudged: false },
          { cx: item.sx, cy: item.sy - r - boxH * 0.5 - 6, nudged: false },
          { cx: item.sx + r + boxW * 0.5 + 8, cy: item.sy, nudged: true },
          { cx: item.sx - r - boxW * 0.5 - 8, cy: item.sy, nudged: true },
          { cx: item.sx + r + boxW * 0.45 + 6, cy: item.sy + r + boxH * 0.5 + 4, nudged: true },
          { cx: item.sx - r - boxW * 0.45 - 6, cy: item.sy - r - boxH * 0.5 - 4, nudged: true },
          { cx: item.sx, cy: item.sy + r + boxH * 1.55 + 10, nudged: true },
          { cx: item.sx, cy: item.sy - r - boxH * 1.55 - 10, nudged: true },
        ];

        let chosen = null;
        // Pass 1: Avoid BOTH labels AND all planet spheres
        for (const cand of candidates) {
          const x = Math.max(6, Math.min(this.w - boxW - 6, cand.cx - boxW * 0.5));
          const y = Math.max(topPad, Math.min(this.h - boxH - 6, cand.cy - boxH * 0.5));
          const rect = { x, y, w: boxW, h: boxH, cx: x + boxW * 0.5, cy: y + boxH * 0.5, nudged: cand.nudged };
          if (!hasCollision(rect, p.id, true)) {
            chosen = rect;
            break;
          }
        }
        // Pass 2: If tightly packed, still avoid other labels AND HEX sun
        if (!chosen) {
          for (const cand of candidates) {
            const x = Math.max(6, Math.min(this.w - boxW - 6, cand.cx - boxW * 0.5));
            const y = Math.max(topPad, Math.min(this.h - boxH - 6, cand.cy - boxH * 0.5));
            const rect = { x, y, w: boxW, h: boxH, cx: x + boxW * 0.5, cy: y + boxH * 0.5, nudged: cand.nudged };
            if (!hasCollision(rect, p.id, false)) {
              chosen = rect;
              break;
            }
          }
        }

        // Skip crowded far-back minor labels rather than colliding over planets
        if (!chosen) {
          if (!isHover && !isHex && !isTop && !isGraf) continue;
          const x = Math.max(6, Math.min(this.w - boxW - 6, item.sx - boxW * 0.5));
          const y = Math.max(topPad, Math.min(this.h - boxH - 6, item.sy + r + 6));
          chosen = { x, y, w: boxW, h: boxH, cx: x + boxW * 0.5, cy: y + boxH * 0.5, nudged: false };
        }

        placed.push(chosen);
        if (subText) subCount += 1;

        // Hairline leader tick when nudged off-center
        if (chosen.nudged && Math.hypot(chosen.cx - item.sx, chosen.cy - item.sy) > r + 15) {
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(item.sx, item.sy);
          ctx.lineTo(chosen.cx, chosen.cy);
          ctx.stroke();
        }

        // Sleek obsidian pill ONLY for hovered, top-BW leader, or hex thermal pill (keeps planets unobstructed!)
        if (isHover || isTop || isHex) {
          ctx.fillStyle = isHover ? 'rgba(10, 16, 30, 0.88)' : 'rgba(6, 10, 19, 0.72)';
          ctx.strokeStyle = isHover ? 'rgba(255, 255, 255, 0.55)' : 'rgba(255, 179, 71, 0.42)';
          ctx.lineWidth = 1;
          this._roundRect(ctx, chosen.x, chosen.y, chosen.w, chosen.h, 6);
          ctx.fill();
          ctx.stroke();
        }

        // Crisp dark halo stroke behind text so floating labels pop cleanly over bright trails/nebula
        const titleY = subText ? chosen.y + (compact ? 7.2 : 8.2) : chosen.cy + 0.5;
        ctx.font = titleFont;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(4, 7, 15, 0.92)';
        ctx.lineWidth = 3.2;
        ctx.strokeText(title, chosen.cx, titleY);
        ctx.fillStyle = isHover ? '#ffffff' : isHex || isGraf || isTop ? '#FFB347' : '#eaf2ff';
        ctx.fillText(title, chosen.cx, titleY);

        if (subText) {
          const subY = chosen.y + (compact ? 18 : 19.5);
          ctx.font = subFont;
          ctx.strokeStyle = 'rgba(4, 7, 15, 0.92)';
          ctx.lineWidth = 2.8;
          ctx.strokeText(subText, chosen.cx, subY);
          ctx.fillStyle = isTop || p.bwNorm > 0.45 ? '#5EF2C0' : '#a8b8d0';
          ctx.fillText(subText, chosen.cx, subY);
        }
      }
      ctx.restore();
    }

    _roundRect(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    }
  }

  window.TopologyConstellation = TopologyConstellation;
})();
