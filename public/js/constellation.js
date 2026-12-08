(function () {
  'use strict';

  /**
   * 3D NixNet Celestial Sphere v2 (ported from graf.nixnet.dev, display-only on nixfred.cloud). Hardware-accelerated WebGL telemetry universe.
   *
   * - Central molten Dyson Fusion Star: hex (custom 3D fBm GLSL plasma convection shader +
   *   4 animated 3D magnetic solar prominence loops + spinning volumetric coronal god-rays +
   *   twin counter-rotating plasma gyro rings + 2 vault sentinel moons + real PointLight)
   * - Live UniFi Dream Router 7 (UDR7) 3D Hyperspace Warp-Gate on the outer WAN edge:
   *   counter-rotating energy rings + animated GLSL swirling quantum vortex portal + live
   *   volumetric plasma beam feeding real-time WAN Mbps straight into hex!
   * - 15 procedural rotating 3D worlds in full 360° spherical shells (live morph to Galaxy Disk):
   *   dual counter-rotating cloud decks on gas giants, glowing night-side cyber-circuits on
   *   Proxmox worlds, custom GLSL Fresnel atmospheres, Cassini-gap rings, vertex-fading 3D
   *   comet trails, and orbiting mini-moons (5 LGTM+P moons on graf, 3 GPU moons on ai,
   *   1 LGMS sentinel moon on larry).
   * - Animated GLSL volumetric 3D plasma conduits linking top-bandwidth worlds & UDR7 to hex.
   * - 3-Axis Live Telemetry Physics: Size = live bandwidth; 3D Distance = live ICMP RTT ms;
   *   Orbital Speed, Axial Spin & Comet Wake = live CPU utilization (%).
   * - Autonomous "Director Tour" multi-shot camera choreography + 6 view presets (zero mouse
   *   drag or scroll hijacking; hover tooltips & click-planet deep dive remain active).
   */

  const GOLDEN_ANGLE = 2.39996323;

  /* NIXFRED v10 BEGIN: device profile. Phones and low-memory devices get a lighter build of the same scene.
     Everything v10 adds is fenced by NIXFRED v10 markers so a graf re-port can merge around it. */
  const NIX_LITE = (window.innerWidth || 1024) < 720 || !!(navigator.deviceMemory && navigator.deviceMemory <= 2);
  const NIX_TEX = NIX_LITE ? 1 : 2; // planet texture scale: 512x256 canvases on phones, 1024x512 elsewhere
  const nixSeg = (n) => (NIX_LITE ? Math.max(12, Math.round(n * 0.6)) : n); // sphere segment counts
  /* NIXFRED v10 END */

  /* ==========================================================================
     CUSTOM GLSL SHADERS (iOS Safari Metal + Desktop WebGL2 + SwiftShader Safe)
     ========================================================================== */

  const SUN_VERT = `
    varying vec3 vNormal;
    varying vec3 vPos;
    varying vec3 vViewDir;
    void main() {
      vPos = position;
      vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
      vNormal = normalize(normalMatrix * normal);
      vViewDir = normalize(-mvPos.xyz);
      gl_Position = projectionMatrix * mvPos;
    }
  `;

  const SUN_FRAG = `
    precision highp float;
    uniform float uTime;
    uniform float uPower;
    varying vec3 vNormal;
    varying vec3 vPos;
    varying vec3 vViewDir;

    float hash(vec3 p) {
      p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
      p *= 17.0;
      return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
    }

    float noise(vec3 x) {
      vec3 i = floor(x);
      vec3 f = fract(x);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
            mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
        mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
            mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
        f.z
      );
    }

    float fbm(vec3 p) {
      float v = 0.0;
      float a = 0.52;
      for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = p * 2.05 + vec3(1.7, -1.3, 0.9);
        a *= 0.5;
      }
      return v;
    }

    void main() {
      vec3 dir = normalize(vPos);
      float t = uTime * (0.3 + uPower * 0.45);
      float n1 = fbm(dir * 3.8 + vec3(t, -t * 0.6, t * 0.4));
      float n2 = fbm(dir * 7.6 - vec3(t * 0.7, t * 0.5, -t * 0.8) + n1 * 1.45);
      float plasma = clamp(n1 * 0.52 + n2 * 0.68, 0.0, 1.0);

      vec3 deep = vec3(0.42, 0.05, 0.0);
      vec3 flame = vec3(1.0, 0.36, 0.02);
      vec3 gold = vec3(1.0, 0.74, 0.22);
      vec3 hot = vec3(1.0, 0.98, 0.88);

      vec3 col = mix(deep, flame, smoothstep(0.16, 0.50, plasma));
      col = mix(col, gold, smoothstep(0.46, 0.76, plasma));
      col = mix(col, hot, smoothstep(0.74, 0.95, plasma + uPower * 0.14));

      float ndotv = clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0);
      float rim = pow(1.0 - ndotv, 2.1);
      col += vec3(1.0, 0.62, 0.16) * rim * (0.95 + uPower * 0.65);

      gl_FragColor = vec4(col, 1.0);
    }
  `;

  const CORONA_RAY_VERT = `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;

  const CORONA_RAY_FRAG = `
    precision highp float;
    uniform float uTime;
    uniform float uPower;
    varying vec2 vUv;
    void main() {
      vec2 p = vUv - vec2(0.5);
      float r = length(p) * 2.0;
      if (r > 1.0) discard;
      float ang = atan(p.y, p.x);
      float rays1 = 0.5 + 0.5 * sin(ang * 14.0 + uTime * 0.55);
      float rays2 = 0.5 + 0.5 * sin(ang * 9.0 - uTime * 0.38 + 1.3);
      float rayField = pow(rays1 * 0.6 + rays2 * 0.4, 2.2);
      float coreGlow = exp(-r * 3.1);
      float rayFalloff = smoothstep(1.0, 0.14, r) * smoothstep(0.08, 0.32, r);
      float alpha = (coreGlow * 0.65 + rayFalloff * rayField * (0.28 + uPower * 0.26));
      vec3 col = mix(vec3(1.0, 0.36, 0.03), vec3(1.0, 0.86, 0.48), coreGlow + rayField * 0.35);
      gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.85));
    }
  `;

  const PROMINENCE_VERT = `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;

  const PROMINENCE_FRAG = `
    precision highp float;
    uniform float uTime;
    uniform float uSpeed;
    uniform float uOpacity;
    uniform vec3 uColorA;
    uniform vec3 uColorB;
    varying vec2 vUv;
    void main() {
      float archFade = sin(vUv.x * 3.14159265);
      float wave1 = 0.5 + 0.5 * sin(vUv.x * 20.0 - uTime * uSpeed);
      float wave2 = 0.5 + 0.5 * sin(vUv.x * 36.0 - uTime * uSpeed * 1.65 + 2.1);
      float pulse = pow(wave1 * 0.65 + wave2 * 0.35, 1.8);
      vec3 col = mix(uColorA, uColorB, pulse);
      float alpha = archFade * (0.28 + pulse * 0.72) * uOpacity;
      gl_FragColor = vec4(col, alpha);
    }
  `;

  const PORTAL_VERT = `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;

  const PORTAL_FRAG = `
    precision highp float;
    uniform float uTime;
    uniform float uFlow;
    varying vec2 vUv;
    void main() {
      vec2 p = (vUv - vec2(0.5)) * 2.0;
      float r = length(p);
      if (r > 1.0) discard;
      float ang = atan(p.y, p.x);
      float swirl = sin(ang * 5.0 - r * 11.0 + uTime * (2.2 + uFlow * 4.5));
      float swirl2 = cos(ang * 3.0 + r * 8.0 - uTime * (1.5 + uFlow * 3.0));
      float energy = 0.5 + 0.5 * (swirl * 0.6 + swirl2 * 0.4);
      float rim = smoothstep(0.55, 0.96, r) * smoothstep(1.0, 0.92, r);
      float core = exp(-r * 2.8);
      vec3 cMint = vec3(0.37, 0.95, 0.75);
      vec3 cCyan = vec3(0.22, 0.74, 0.97);
      vec3 cViol = vec3(0.65, 0.55, 0.98);
      vec3 col = mix(cViol, cCyan, energy);
      col = mix(col, cMint, rim * 0.85 + core * 0.65);
      col += vec3(0.95, 1.0, 1.0) * core * 0.55;
      float alpha = clamp((0.35 + energy * 0.45) * smoothstep(1.0, 0.82, r) + rim * 0.7, 0.0, 0.92);
      gl_FragColor = vec4(col, alpha);
    }
  `;

  const ATMOS_VERT = `
    varying vec3 vNormal;
    varying vec3 vViewDir;
    void main() {
      vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
      vNormal = normalize(normalMatrix * normal);
      vViewDir = normalize(-mvPos.xyz);
      gl_Position = projectionMatrix * mvPos;
    }
  `;

  const ATMOS_FRAG = `
    precision highp float;
    uniform vec3 uColor;
    uniform float uIntensity;
    uniform float uPower;
    varying vec3 vNormal;
    varying vec3 vViewDir;
    void main() {
      float ndotv = abs(dot(normalize(vNormal), normalize(vViewDir)));
      float rim = pow(clamp(1.0 - ndotv, 0.0, 1.0), uPower);
      gl_FragColor = vec4(uColor, rim * uIntensity);
    }
  `;

  const STAR_VERT = `
    uniform float uTime;
    attribute float aSize;
    attribute float aPhase;
    attribute vec3 aColor;
    varying vec3 vColor;
    varying float vTwinkle;
    void main() {
      vColor = aColor;
      vTwinkle = 0.68 + 0.32 * sin(uTime * 1.9 + aPhase);
      vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = clamp(aSize * (520.0 / max(80.0, -mvPos.z)), 1.8, 12.5);
      gl_Position = projectionMatrix * mvPos;
    }
  `;

  const STAR_FRAG = `
    precision highp float;
    varying vec3 vColor;
    varying float vTwinkle;
    void main() {
      float d = length(gl_PointCoord - vec2(0.5));
      if (d > 0.5) discard;
      float core = exp(-d * 9.5);
      float halo = pow(clamp(1.0 - d * 2.0, 0.0, 1.0), 2.4);
      vec3 col = mix(vColor, vec3(1.0, 1.0, 1.0), core * 0.78);
      float alpha = clamp((halo * 0.65 + core * 0.95) * vTwinkle, 0.0, 1.0);
      gl_FragColor = vec4(col, alpha * 0.92);
    }
  `;

  const PACKET_VERT = `
    attribute float aSize;
    attribute vec3 aColor;
    varying vec3 vColor;
    void main() {
      vColor = aColor;
      vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = aSize <= 0.01 ? 0.0 : clamp(aSize * (420.0 / max(75.0, -mvPos.z)), 2.8, 16.0);
      gl_Position = projectionMatrix * mvPos;
    }
  `;

  const PACKET_FRAG = `
    precision highp float;
    varying vec3 vColor;
    void main() {
      float d = length(gl_PointCoord - vec2(0.5));
      if (d > 0.5) discard;
      float core = exp(-d * 9.0);
      float halo = pow(clamp(1.0 - d * 2.0, 0.0, 1.0), 1.45);
      vec3 col = mix(vColor, vec3(1.0, 1.0, 1.0), core * 0.85);
      float alpha = clamp(halo * 0.82 + core * 0.95, 0.0, 1.0);
      gl_FragColor = vec4(col, alpha);
    }
  `;

  /* Infinite-resolution per-pixel GPU 3D Deep-Space Nebula Sky-Dome (zero pixelation at 4K/5K!) */
  const NEBULA_SKY_VERT = `
    varying vec3 vDir;
    void main() {
      vDir = normalize(position);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;

  const NEBULA_SKY_FRAG = `
    precision highp float;
    uniform float uTime;
    varying vec3 vDir;

    float h31(vec3 p) {
      p = fract(p * 0.1031);
      p += dot(p, p.yzx + 33.33);
      return fract((p.x + p.y) * p.z);
    }

    // C2-smooth quintic 3D gradient-like value noise (zero voxel seams or blocky artifacts at 5K!)
    float n3(vec3 x) {
      vec3 i = floor(x);
      vec3 f = fract(x);
      f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
      return mix(
        mix(mix(h31(i + vec3(0,0,0)), h31(i + vec3(1,0,0)), f.x),
            mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
        mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x),
            mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y),
        f.z
      );
    }

    float fbm5(vec3 p) {
      float v = 0.0;
      float a = 0.5;
      mat3 rot = mat3(
         0.00,  0.80,  0.60,
        -0.80,  0.36, -0.48,
        -0.60, -0.48,  0.64
      );
      for (int i = 0; i < 5; i++) {
        v += a * n3(p);
        p = rot * p * 2.04 + vec3(1.9, -1.4, 2.3);
        a *= 0.5;
      }
      return v;
    }

    float fbm7(vec3 p) {
      float v = 0.0;
      float a = 0.5;
      mat3 rot = mat3(
         0.00,  0.80,  0.60,
        -0.80,  0.36, -0.48,
        -0.60, -0.48,  0.64
      );
      for (int i = 0; i < 7; i++) {
        v += a * n3(p);
        p = rot * p * 2.06 + vec3(1.7, -1.3, 2.1);
        a *= 0.5;
      }
      return v;
    }

    void main() {
      vec3 d = normalize(vDir);
      float t = uTime * 0.010;

      // Tilted Galactic Milky Way band
      vec3 galAxis = normalize(vec3(0.26, 0.88, -0.39));
      float galLat = dot(d, galAxis);
      float band = exp(-galLat * galLat * 4.8);
      float coreGlow = exp(-galLat * galLat * 14.0);

      // Multi-scale domain-warped JWST/Hubble cosmic gas filaments (silky per-pixel detail!)
      vec3 q = vec3(
        fbm5(d * 2.4 + vec3(t, -t * 0.5, 0.0)),
        fbm5(d * 2.4 + vec3(4.2, t * 0.4, -2.1)),
        fbm5(d * 2.4 + vec3(-3.1, 2.7, t * 0.6))
      );
      float nebA = fbm7(d * 3.8 + q * 2.05 + vec3(0.0, t * 0.25, -t * 0.2));
      float nebB = fbm7(d * 6.4 - q * 1.65 + vec3(2.4, -1.7, 3.1));
      float fineWisp = fbm5(d * 13.5 + q * 2.4 - vec3(1.3, 2.8, -0.9));

      float ridge = 1.0 - abs(nebB * 2.0 - 1.0);
      float filament = pow(clamp(ridge, 0.0, 1.0), 2.8);
      float microFilament = pow(clamp(1.0 - abs(fineWisp * 2.0 - 1.0), 0.0, 1.0), 3.4);

      // Sculpted dark molecular dust lanes & Bok pillars carved across the bright nebula core
      float dustRaw = fbm7(d * 5.2 + q * 1.35 + vec3(7.1, -4.3, 1.8));
      float dustMask = smoothstep(0.44, 0.76, dustRaw);
      float dustEdge = smoothstep(0.38, 0.50, dustRaw) * (1.0 - smoothstep(0.50, 0.64, dustRaw));
      float dustAbsorb = 1.0 - dustMask * (0.28 + band * 0.62);

      vec3 voidCol = vec3(0.008, 0.015, 0.036);
      vec3 cyanGas = vec3(0.05, 0.36, 0.64);
      vec3 mintGas = vec3(0.10, 0.60, 0.50);
      vec3 violetGas = vec3(0.32, 0.14, 0.64);
      vec3 amberGas = vec3(0.84, 0.36, 0.10);

      float cloudA = smoothstep(0.34, 0.84, nebA) * (0.34 + band * 0.96);
      float cloudV = smoothstep(0.42, 0.86, q.y) * (0.26 + band * 0.74);
      float cloudWarm = smoothstep(0.52, 0.88, nebA * q.x * 1.68) * (0.22 + band * 0.92);

      vec3 col = voidCol;
      col += cyanGas * cloudA * 0.44;
      col += mintGas * (filament * 0.75 + microFilament * 0.35) * cloudA * 0.52;
      col += violetGas * cloudV * 0.40;
      col += amberGas * cloudWarm * (0.45 + filament * 0.75) * 0.48;
      // Crisp ionized rim lighting along the edges of dark dust pillars
      col += vec3(0.42, 0.82, 1.0) * dustEdge * band * (0.32 + microFilament * 0.45) * 0.36;
      col += vec3(0.52, 0.76, 1.0) * coreGlow * filament * 0.16;
      col *= dustAbsorb;

      // Subtle screen-space dither eliminates 8-bit dark-sky gradient banding completely
      float dither = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
      gl_FragColor = vec4(max(col + dither, 0.0), 1.0);
    }
  `;

  /* Infinite-resolution per-pixel GPU 3D Parallax Volumetric Nebula Cloud Billboards */
  const NEBULA_CLOUD_VERT = `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;

  const NEBULA_CLOUD_FRAG = `
    precision highp float;
    uniform float uTime;
    uniform float uSeed;
    uniform vec3 uColorA;
    uniform vec3 uColorB;
    uniform float uOpacity;
    varying vec2 vUv;

    float h21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    float n2(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
      return mix(
        mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x),
        mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x),
        f.y
      );
    }

    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.52;
      mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
      for (int i = 0; i < 6; i++) {
        v += a * n2(p);
        p = rot * p * 2.06 + vec2(1.7, -2.1);
        a *= 0.5;
      }
      return v;
    }

    void main() {
      vec2 p = (vUv - 0.5) * 2.0;
      float r = length(p);
      if (r > 1.0) discard;
      float radial = pow(smoothstep(1.0, 0.08, r), 1.75);

      float t = uTime * 0.030;
      vec2 uv = p * 2.25 + vec2(uSeed * 3.7, -uSeed * 2.3);
      vec2 warp = vec2(fbm(uv + vec2(t, 0.0)), fbm(uv + vec2(-t * 0.7, 3.1)));
      float d1 = fbm(uv * 1.45 + warp * 1.65);
      float d2 = fbm(uv * 3.1 - warp * 1.25 + vec2(t * 0.45, -t * 0.35));
      float wisp = smoothstep(0.30, 0.85, d1 * 0.60 + d2 * 0.55);
      float ridge = pow(clamp(1.0 - abs(d2 * 2.0 - 1.0), 0.0, 1.0), 2.7);

      vec3 col = mix(uColorB, uColorA, clamp(d1 * 0.88 + ridge * 0.48, 0.0, 1.0));
      col += vec3(0.92, 0.97, 1.0) * ridge * wisp * 0.24;
      float alpha = radial * (wisp * 0.68 + ridge * 0.38) * uOpacity;
      gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.52));
    }
  `;

  function seededRand(seed) {
    let s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  function hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h);
  }

  /**
   * Procedural equirectangular planetary diffuse + night-side emissive + wispy cloud textures.
   */
  function createPlanetTextures(THREE, id, tier, accentHex, maxAniso = 4) {
    const rand = seededRand(hashString(id) + 17);
    const w = 512;
    const h = 256;

    const diffC = document.createElement('canvas');
    diffC.width = w * NIX_TEX;
    diffC.height = h * NIX_TEX;
    const dctx = diffC.getContext('2d');
    dctx.scale(NIX_TEX, NIX_TEX); // NIXFRED v10: was scale(2, 2)

    const emisC = document.createElement('canvas');
    emisC.width = w * NIX_TEX;
    emisC.height = h * NIX_TEX;
    const ectx = emisC.getContext('2d');
    ectx.scale(NIX_TEX, NIX_TEX);
    ectx.fillStyle = '#000000';
    ectx.fillRect(0, 0, w, h);

    // Full-HD 1024x512 procedural 3D topographic relief / storm-band bump map!
    const bumpC = document.createElement('canvas');
    bumpC.width = w * NIX_TEX;
    bumpC.height = h * NIX_TEX;
    const bctx = bumpC.getContext('2d');
    bctx.scale(NIX_TEX, NIX_TEX);
    bctx.fillStyle = '#707070';
    bctx.fillRect(0, 0, w, h);
    for (let k = 0; k < 96; k++) {
      const bx = rand() * w;
      const by = 14 + rand() * (h - 28);
      const rx = tier === 'workstation' || id === 'larry' ? 20 + rand() * 64 : 6 + rand() * 30;
      const ry = tier === 'workstation' || id === 'larry' ? 2.5 + rand() * 9 : 6 + rand() * 22;
      const bright = k % 2 === 0 ? 242 : 26;
      const bg = bctx.createRadialGradient(bx, by, 0.8, bx, by, rx);
      bg.addColorStop(0, `rgba(${bright},${bright},${bright},0.82)`);
      bg.addColorStop(0.65, `rgba(${bright},${bright},${bright},0.22)`);
      bg.addColorStop(1, 'rgba(112,112,112,0)');
      bctx.fillStyle = bg;
      bctx.beginPath();
      bctx.ellipse(bx, by, rx, ry, 0, 0, Math.PI * 2);
      bctx.fill();
    }

    const baseCol = new THREE.Color(accentHex || '#5EF2C0');
    const darkCol = baseCol.clone().multiplyScalar(0.18);
    const midCol = baseCol.clone().multiplyScalar(0.64);
    const hiCol = baseCol.clone().lerp(new THREE.Color('#ffffff'), 0.46);
    const toCss = (c, a = 1) => `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${a})`;

    if (tier === 'workstation' || id === 'larry') {
      const bg = dctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, toCss(hiCol));
      bg.addColorStop(0.18, toCss(midCol));
      bg.addColorStop(0.5, toCss(darkCol));
      bg.addColorStop(0.82, toCss(midCol));
      bg.addColorStop(1, toCss(hiCol));
      dctx.fillStyle = bg;
      dctx.fillRect(0, 0, w, h);

      for (let b = 0; b < 26; b++) {
        const y = rand() * h;
        const bh = 4 + rand() * 16;
        const c = b % 3 === 0 ? hiCol : b % 2 === 0 ? baseCol : darkCol;
        dctx.fillStyle = toCss(c, 0.28 + rand() * 0.44);
        dctx.beginPath();
        dctx.moveTo(0, y);
        const amp = 2 + rand() * 6;
        const freq = 1 + Math.floor(rand() * 3);
        const phase = rand() * Math.PI * 2;
        for (let x = 0; x <= w; x += 16) {
          dctx.lineTo(x, y + Math.sin((x / w) * Math.PI * 2 * freq + phase) * amp);
        }
        for (let x = w; x >= 0; x -= 16) {
          dctx.lineTo(x, y + bh + Math.sin((x / w) * Math.PI * 2 * freq + phase + 0.5) * amp);
        }
        dctx.closePath();
        dctx.fill();
      }

      for (let s = 0; s < 6; s++) {
        const sx = rand() * w;
        const sy = 38 + rand() * (h - 76);
        const rx = 14 + rand() * 26;
        const ry = 7 + rand() * 11;
        const sg = dctx.createRadialGradient(sx, sy, 1, sx, sy, rx);
        sg.addColorStop(0, toCss(hiCol, 0.85));
        sg.addColorStop(0.55, toCss(baseCol, 0.35));
        sg.addColorStop(1, toCss(baseCol, 0));
        dctx.fillStyle = sg;
        dctx.beginPath();
        dctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2);
        dctx.fill();
      }

      const aurTop = ectx.createLinearGradient(0, 0, 0, 44);
      aurTop.addColorStop(0, toCss(baseCol, 0.72));
      aurTop.addColorStop(1, 'rgba(0,0,0,0)');
      ectx.fillStyle = aurTop;
      ectx.fillRect(0, 0, w, 44);
      const aurBot = ectx.createLinearGradient(0, h, 0, h - 44);
      aurBot.addColorStop(0, toCss(baseCol, 0.72));
      aurBot.addColorStop(1, 'rgba(0,0,0,0)');
      ectx.fillStyle = aurBot;
      ectx.fillRect(0, h - 44, w, 44);
    } else if (tier === 'hex-guest') {
      dctx.fillStyle = toCss(darkCol.clone().multiplyScalar(0.72));
      dctx.fillRect(0, 0, w, h);

      for (let c = 0; c < 42; c++) {
        const cx = rand() * w;
        const cy = 22 + rand() * (h - 44);
        const rad = 14 + rand() * 44;
        const cg = dctx.createRadialGradient(cx, cy, 2, cx, cy, rad);
        cg.addColorStop(0, toCss(c % 3 === 0 ? hiCol : midCol, 0.76));
        cg.addColorStop(0.6, toCss(baseCol, 0.26));
        cg.addColorStop(1, toCss(darkCol, 0));
        dctx.fillStyle = cg;
        dctx.beginPath();
        dctx.arc(cx, cy, rad, 0, Math.PI * 2);
        dctx.fill();
      }

      ectx.strokeStyle = toCss(baseCol, 0.8);
      ectx.lineWidth = 1.7;
      for (let g = 0; g < 18; g++) {
        const y = 30 + rand() * (h - 60);
        const x0 = rand() * w;
        const len = 36 + rand() * 110;
        ectx.beginPath();
        ectx.moveTo(x0, y);
        ectx.lineTo(x0 + len * 0.55, y);
        ectx.lineTo(x0 + len * 0.7, y + (rand() > 0.5 ? 14 : -14));
        ectx.lineTo(x0 + len, y + (rand() > 0.5 ? 14 : -14));
        ectx.stroke();
      }
      for (let p = 0; p < 60; p++) {
        ectx.fillStyle = toCss(p % 3 === 0 ? hiCol : baseCol, 0.68 + rand() * 0.32);
        ectx.beginPath();
        ectx.arc(rand() * w, 24 + rand() * (h - 48), 1.2 + rand() * 2.2, 0, Math.PI * 2);
        ectx.fill();
      }
    } else {
      dctx.fillStyle = toCss(darkCol);
      dctx.fillRect(0, 0, w, h);

      for (let m = 0; m < 38; m++) {
        const mx = rand() * w;
        const my = rand() * h;
        const mr = 18 + rand() * 52;
        const mg = dctx.createRadialGradient(mx, my, 2, mx, my, mr);
        mg.addColorStop(0, toCss(m % 4 === 0 ? hiCol : baseCol, 0.72));
        mg.addColorStop(0.5, toCss(midCol, 0.32));
        mg.addColorStop(1, 'rgba(0,0,0,0)');
        dctx.fillStyle = mg;
        dctx.beginPath();
        dctx.ellipse(mx, my, mr * 1.4, mr * 0.65, rand() * Math.PI, 0, Math.PI * 2);
        dctx.fill();
      }
      ectx.strokeStyle = toCss(hiCol, 0.62);
      ectx.lineWidth = 1.5;
      for (let v = 0; v < 15; v++) {
        ectx.beginPath();
        let x = rand() * w;
        let y = 24 + rand() * (h - 48);
        ectx.moveTo(x, y);
        for (let step = 0; step < 4; step++) {
          x += 16 + rand() * 28;
          y += (rand() - 0.5) * 26;
          ectx.lineTo(x, y);
        }
        ectx.stroke();
      }
    }

    const diffTex = new THREE.CanvasTexture(diffC);
    diffTex.colorSpace = THREE.SRGBColorSpace;
    diffTex.anisotropy = maxAniso;
    const emisTex = new THREE.CanvasTexture(emisC);
    emisTex.colorSpace = THREE.SRGBColorSpace;
    emisTex.anisotropy = maxAniso;
    const bumpTex = new THREE.CanvasTexture(bumpC);
    bumpTex.anisotropy = maxAniso;
    return { map: diffTex, emissiveMap: emisTex, bumpMap: bumpTex };
  }

  function createCloudDeckTexture(THREE, seed, maxAniso = 4) {
    const rand = seededRand(seed);
    const c = document.createElement('canvas');
    c.width = 512 * NIX_TEX; // NIXFRED v10: 1024x512 on desktop, 512x256 on phones (drawing stays in 1024x512 space)
    c.height = 256 * NIX_TEX;
    const ctx = c.getContext('2d');
    ctx.scale(NIX_TEX / 2, NIX_TEX / 2);
    ctx.clearRect(0, 0, 1024, 512);
    // High-resolution 1024x512 swirling atmospheric cloud bands + fine cirrus tendrils!
    for (let i = 0; i < 96; i++) {
      const x = rand() * 1024;
      const y = 36 + rand() * 440;
      const rx = 34 + rand() * 150;
      const ry = 5 + rand() * 24;
      const g = ctx.createRadialGradient(x, y, 2, x, y, rx);
      g.addColorStop(0, `rgba(255,255,255,${(0.28 + rand() * 0.24).toFixed(2)})`);
      g.addColorStop(0.45, 'rgba(214,242,255,0.16)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, (rand() - 0.5) * 0.22, 0, Math.PI * 2);
      ctx.fill();
    }
    // Fine sheared cyclone wisps for razor-sharp fullscreen close-ups
    ctx.lineCap = 'round';
    for (let s = 0; s < 54; s++) {
      const sx = rand() * 1024;
      const sy = 44 + rand() * 424;
      const len = 45 + rand() * 140;
      const amp = 4 + rand() * 14;
      ctx.strokeStyle = `rgba(235, 248, 255, ${(0.14 + rand() * 0.22).toFixed(2)})`;
      ctx.lineWidth = 1.2 + rand() * 2.6;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.bezierCurveTo(sx + len * 0.33, sy - amp, sx + len * 0.66, sy + amp, sx + len, sy);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    return tex;
  }

  function createRingTexture(THREE, hexColor, maxAniso = 4) {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 32;
    const ctx = c.getContext('2d');
    const col = new THREE.Color(hexColor);
    const rgb = `${Math.round(col.r * 255)},${Math.round(col.g * 255)},${Math.round(col.b * 255)}`;
    const grad = ctx.createLinearGradient(0, 0, 1024, 0);
    grad.addColorStop(0.0, `rgba(${rgb}, 0)`);
    grad.addColorStop(0.12, `rgba(${rgb}, 0.52)`);
    grad.addColorStop(0.24, `rgba(255,255,255, 0.72)`);
    grad.addColorStop(0.32, `rgba(${rgb}, 0.42)`);
    grad.addColorStop(0.45, `rgba(${rgb}, 0.66)`);
    grad.addColorStop(0.52, `rgba(${rgb}, 0.03)`);
    grad.addColorStop(0.58, `rgba(255,255,255, 0.82)`);
    grad.addColorStop(0.70, `rgba(${rgb}, 0.56)`);
    grad.addColorStop(0.80, `rgba(${rgb}, 0.14)`);
    grad.addColorStop(0.86, `rgba(${rgb}, 0.44)`);
    grad.addColorStop(1.0, `rgba(${rgb}, 0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 32);
    // Crisp Saturn-style micro-ringlets
    for (let x = 80; x < 960; x += 7) {
      const a = 0.08 + ((x * 13) % 19) * 0.014;
      ctx.fillStyle = x % 21 === 0 ? `rgba(255,255,255,${a.toFixed(2)})` : `rgba(0,0,0,${(a * 0.75).toFixed(2)})`;
      ctx.fillRect(x, 0, 2, 32);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    return tex;
  }

  class TopologyConstellation {
    constructor(canvas, tooltipEl, onSelectHost) {
      this.canvas = canvas;
      this.hudCanvas = document.getElementById('topology-hud-canvas');
      this.hudCtx = this.hudCanvas ? this.hudCanvas.getContext('2d') : null;
      this.tooltip = tooltipEl;
      this.onSelectHost = onSelectHost;

      this.nodes = [];
      this.planets = new Map();
      this.packets = [];
      this.ripples = [];
      this.meteors = [];
      this.conduits = [];
      this.projectedHud = [];

      this.tierFilter = 'all';
      this.flowFilter = 'both';
      this.hoveredId = null;
      this.followTopBw = false;
      this.orbitsPaused = false;
      this.layoutMode = 'sphere'; // 'sphere' | 'disk'

      this.hexPowerW = 120;
      this.hexGpuTempC = 65;
      this.topBwNode = null;
      this.topCpuNode = null;
      this.unifi = null;
      this.matrixEdges = [];
      this.outwardPackets = [];
      this.inViewport = true;
      this.directorShotIdx = 0;
      this.directorShotLabel = 'CELESTIAL SPHERE';

      this.w = 900;
      this.h = 720;
      this.lastTime = performance.now();
      this.simTime = 0;

      // Smooth 3D Spherical Camera with autonomous Director Tour choreography
      this.cam = {
        yaw: 0.48,
        pitch: 0.34,
        dist: 820,
        targetYaw: 0.48,
        targetPitch: 0.34,
        targetDist: 820,
        focus: null,
        targetFocus: null,
        autoPilot: true,
        preset: 'director',
      };

      // nixfred.cloud v10: test hook so the perf and framing scripts can read quality state.
      TopologyConstellation.last = this;
      this.THREE = window.THREE;
      this.webglReady = false;
      if (this.THREE) {
        try {
          this._initThree();
          this.webglReady = true;
        } catch (err) {
          console.error('[topology] WebGL init failed:', err);
        }
      }

      // Display-only on nixfred.cloud: no mouse, wheel or touch capture so the page scrolls.
      this.visible = true;
      this.inViewport = true;
      if ('IntersectionObserver' in window) {
        const rootEl = canvas.parentElement || canvas;
        this._visObserver = new IntersectionObserver(
          (entries) => {
            const on = entries.some((e) => e.isIntersecting);
            this.inViewport = on;
            this.visible = on;
          },
          { rootMargin: '140px', threshold: 0 },
        );
        this._visObserver.observe(rootEl);
      }
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        this.orbitsPaused = true;
        this.cam.autoPilot = false;
      }
      this.canvas.style.pointerEvents = 'none';
      this.canvas.style.touchAction = 'auto';
      this.canvas.style.cursor = 'default';
      if (this.hudCanvas) {
        this.hudCanvas.style.pointerEvents = 'none';
        this.hudCanvas.style.touchAction = 'auto';
      }
      window.addEventListener('resize', () => this._resize());
      this._resize();
      /* NIXFRED v10 BEGIN: headline width changes when web fonts land, so frame once more then */
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => this._resize());
      /* NIXFRED v10 END */
      this._loop(performance.now());
    }

    _initThree() {
      const THREE = this.THREE;
      this.cam.focus = new THREE.Vector3(0, 0, 0);
      this.cam.targetFocus = new THREE.Vector3(0, 0, 0);
      this.raycaster = new THREE.Raycaster();
      this.pointerNdc = new THREE.Vector2();
      this._tmpVec = new THREE.Vector3();
      this._tmpMid = new THREE.Vector3();

      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.w < 640 ? 1.5 : 2.5));
      this.maxAnisotropy = Math.min(NIX_LITE ? 2 : 8, this.renderer.capabilities?.getMaxAnisotropy?.() || 4);
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.35;
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;

      this.scene = new THREE.Scene();
      this.scene.fog = new THREE.FogExp2(0x040712, 0.00018);

      this.camera = new THREE.PerspectiveCamera(46, 16 / 9, 2, 4800);

      // Dramatic NASA-grade 3D PBR planetary lighting: deep shadow terminator + bright solar illumination + specular rim!
      this.scene.add(new THREE.AmbientLight(0x162442, 0.26));
      this.scene.add(new THREE.HemisphereLight(0x88ccff, 0x050814, 0.36));
      const keyLight = new THREE.DirectionalLight(0xfff4e0, 2.55);
      keyLight.position.set(-280, 360, 420);
      this.scene.add(keyLight);
      const rimBack = new THREE.DirectionalLight(0x4fc3f7, 1.15);
      rimBack.position.set(340, -190, -340);
      this.scene.add(rimBack);
      this.sunLight = new THREE.PointLight(0xffb866, 13.5, 2800, 0.08);
      this.sunLight.position.set(0, 0, 0);
      this.scene.add(this.sunLight);

      this.cosmosGroup = new THREE.Group();
      this.astrolabeGroup = new THREE.Group();
      this.orbitsGroup = new THREE.Group();
      this.linksGroup = new THREE.Group();
      this.conduitsGroup = new THREE.Group();
      this.planetsGroup = new THREE.Group();
      this.ripplesGroup = new THREE.Group();
      this.scene.add(this.cosmosGroup);
      this.scene.add(this.astrolabeGroup);
      this.scene.add(this.orbitsGroup);
      this.scene.add(this.linksGroup);
      this.scene.add(this.conduitsGroup);
      this.scene.add(this.planetsGroup);
      this.scene.add(this.ripplesGroup);

      this._buildDeepSpaceStarfield();
      this._buildDataDustBelt();
      this._buildVolumetricNebulae();
      this._buildShootingMeteors();
      this._buildGeodesicLatencyShells();
      this._buildPeerMatrix();
      this._buildOutwardInternetStreams();
      this._buildPacketCloud();
      this._buildHexSun();
      this._buildUnifiWarpGate();
    }

    _buildDeepSpaceStarfield() {
      const THREE = this.THREE;
      const count = NIX_LITE ? 1800 : 3600; // NIXFRED v10: half the stars on phones
      const positions = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3);
      const sizes = new Float32Array(count);
      const phases = new Float32Array(count);
      const palette = [
        new THREE.Color('#e3eeff'),
        new THREE.Color('#9cc4ff'),
        new THREE.Color('#ffd39e'),
        new THREE.Color('#7ff7d4'),
        new THREE.Color('#cbb6ff'),
      ];
      const rand = seededRand(42069);

      for (let i = 0; i < count; i++) {
        const u = rand();
        const v = rand();
        const theta = u * Math.PI * 2;
        const phi = Math.acos(2 * v - 1);
        const r = 680 + rand() * 1550;
        positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        positions[i * 3 + 1] = r * Math.cos(phi);
        positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

        const col = palette[Math.floor(rand() * palette.length)];
        colors[i * 3] = col.r;
        colors[i * 3 + 1] = col.g;
        colors[i * 3 + 2] = col.b;
        sizes[i] = 2.4 + Math.pow(rand(), 2.1) * 7.4;
        phases[i] = rand() * Math.PI * 2;
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('aColor', new THREE.Float32BufferAttribute(colors, 3));
      geo.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1));
      geo.setAttribute('aPhase', new THREE.Float32BufferAttribute(phases, 1));

      this.starUniforms = { uTime: { value: 0 } };
      const mat = new THREE.ShaderMaterial({
        uniforms: this.starUniforms,
        vertexShader: STAR_VERT,
        fragmentShader: STAR_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.starField = new THREE.Points(geo, mat);
      this.cosmosGroup.add(this.starField);
    }

    /**
     * Rotating 3D volumetric belt of 900 sparkling micro-data dust particles floating
     * between the LAN and WAN latency shells for rich cosmic depth.
     */
    _buildDataDustBelt() {
      const THREE = this.THREE;
      const count = NIX_LITE ? 450 : 900; // NIXFRED v10
      const positions = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3);
      const sizes = new Float32Array(count);
      const phases = new Float32Array(count);
      const rand = seededRand(90210);
      const cMint = new THREE.Color('#5EF2C0');
      const cCyan = new THREE.Color('#38BDF8');
      const cViol = new THREE.Color('#A78BFA');
      const cFlame = new THREE.Color('#FF8A2B');

      for (let i = 0; i < count; i++) {
        const ang = rand() * Math.PI * 2;
        const r = 174 + rand() * 170;
        const elev = (rand() - 0.5) * 1.1;
        positions[i * 3] = Math.cos(ang) * Math.cos(elev) * r;
        positions[i * 3 + 1] = Math.sin(elev) * r * 0.65;
        positions[i * 3 + 2] = Math.sin(ang) * Math.cos(elev) * r;

        const c = i % 9 === 0 ? cFlame : i % 3 === 0 ? cMint : i % 2 === 0 ? cCyan : cViol;
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
        sizes[i] = 1.4 + rand() * 2.4;
        phases[i] = rand() * Math.PI * 2;
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('aColor', new THREE.Float32BufferAttribute(colors, 3));
      geo.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1));
      geo.setAttribute('aPhase', new THREE.Float32BufferAttribute(phases, 1));

      const mat = new THREE.ShaderMaterial({
        uniforms: this.starUniforms,
        vertexShader: STAR_VERT,
        fragmentShader: STAR_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.dustBelt = new THREE.Points(geo, mat);
      this.cosmosGroup.add(this.dustBelt);
    }

    /**
     * Infinite-resolution GPU procedural 3D Nebula Sky-Dome + parallax domain-warped GLSL cloud curtains.
     * Renders razor-sharp cosmic filaments and dust lanes per-pixel at native Retina/4K resolution!
     */
    _buildVolumetricNebulae() {
      const THREE = this.THREE;
      // nixfred.cloud: phones get fewer fBm octaves and 4 curtains instead of 6 (same look, lighter GPU load).
      const lite = NIX_LITE; // NIXFRED v10: shared device profile
      const skyFrag = lite
        ? NEBULA_SKY_FRAG.replace('i < 5; i++', 'i < 4; i++').replace('i < 7; i++', 'i < 5; i++')
        : NEBULA_SKY_FRAG;
      const cloudFrag = lite ? NEBULA_CLOUD_FRAG.replace('i < 6; i++', 'i < 4; i++') : NEBULA_CLOUD_FRAG;
      this.nebulaSkyUniforms = { uTime: { value: 0 } };
      const skyMat = new THREE.ShaderMaterial({
        uniforms: this.nebulaSkyUniforms,
        vertexShader: NEBULA_SKY_VERT,
        fragmentShader: skyFrag,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      });
      this.nebulaSkyDome = new THREE.Mesh(new THREE.SphereGeometry(2400, nixSeg(64), nixSeg(48)), skyMat);
      this.cosmosGroup.add(this.nebulaSkyDome);

      // 6 Mid-deep 3D parallax procedural GLSL nebula curtains (per-pixel fBm wisps, zero blurry sprites!)
      this.nebulaClouds = [];
      const cloudDefs = [
        { pos: [-780, 320, -820], scale: 960, seed: 1.3, cA: '#5EF2C0', cB: '#1d4ed8', op: 0.34 },
        { pos: [840, -260, -760], scale: 1020, seed: 2.7, cA: '#a78bfa', cB: '#312e81', op: 0.36 },
        { pos: [240, 560, 880], scale: 920, seed: 4.1, cA: '#ff8a2b', cB: '#6d28d9', op: 0.28 },
        { pos: [-680, -480, 740], scale: 940, seed: 5.9, cA: '#38bdf8', cB: '#0f766e', op: 0.32 },
        { pos: [880, 410, 520], scale: 880, seed: 7.4, cA: '#c084fc', cB: '#0284c7', op: 0.28 },
        { pos: [-920, 140, 340], scale: 900, seed: 9.2, cA: '#ffb347', cB: '#4f46e5', op: 0.26 },
      ];
      const planeGeo = new THREE.PlaneGeometry(1, 1);
      for (const cl of lite ? cloudDefs.slice(0, 3) : cloudDefs) {
        const u = {
          uTime: { value: 0 },
          uSeed: { value: cl.seed },
          uColorA: { value: new THREE.Color(cl.cA) },
          uColorB: { value: new THREE.Color(cl.cB) },
          uOpacity: { value: cl.op },
        };
        const mat = new THREE.ShaderMaterial({
          uniforms: u,
          vertexShader: NEBULA_CLOUD_VERT,
          fragmentShader: cloudFrag,
          transparent: true,
          depthWrite: false,
          depthTest: true,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          fog: false,
        });
        const mesh = new THREE.Mesh(planeGeo, mat);
        mesh.position.set(cl.pos[0], cl.pos[1], cl.pos[2]);
        mesh.scale.set(cl.scale, cl.scale, 1);
        this.cosmosGroup.add(mesh);
        this.nebulaClouds.push({ mesh, uniforms: u });
      }
      /* NIXFRED v10 BEGIN */
      this._nixCloudBase = this.nebulaClouds.length;
      if (lite) this._nixSkyRT(true);
      /* NIXFRED v10 END */
    }

    /* NIXFRED v10 BEGIN: half-resolution nebula sky dome.
       The dome is the heaviest full-screen shader (fBm per pixel). On phones, or when the quality guard asks,
       it is drawn into a half-size render target and shown through a raw screen quad (same colors, no tone map). */
    _nixSkyRT(on) {
      const THREE = this.THREE;
      if (!this.nebulaSkyDome) return;
      if (on && !this._skyRT) {
        this._skyRT = new THREE.WebGLRenderTarget(8, 8, { depthBuffer: false }); // default filters are linear
        this._skyScene = new THREE.Scene();
        this._skyQuad = new THREE.Mesh(
          new THREE.PlaneGeometry(2, 2),
          new THREE.ShaderMaterial({
            uniforms: { tSky: { value: this._skyRT.texture } },
            vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }',
            fragmentShader:
              'precision highp float; uniform sampler2D tSky; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(tSky, vUv).rgb, 1.0); }',
            depthTest: false,
            depthWrite: false,
            fog: false,
          }),
        );
        this._skyQuad.frustumCulled = false;
        this._skyQuad.renderOrder = -1000;
        this._skyQuad.visible = false;
        this.scene.add(this._skyQuad);
      }
      if (!this._skyRT || on === !!this._skyOn) return;
      this._skyOn = on;
      if (on) {
        this.cosmosGroup.remove(this.nebulaSkyDome);
        this._skyScene.add(this.nebulaSkyDome);
      } else {
        this._skyScene.remove(this.nebulaSkyDome);
        this.cosmosGroup.add(this.nebulaSkyDome);
      }
      this._skyQuad.visible = on;
      this._nixSizeSkyRT();
    }

    _nixSizeSkyRT() {
      if (!this._skyRT) return;
      const k = 0.5 * (this._glDpr || 1);
      this._skyRT.setSize(Math.max(8, Math.round(this.w * k)), Math.max(8, Math.round(this.h * k)));
    }
    /* NIXFRED v10 END */

    /**
     * Periodic shooting telemetry meteors arcing softly through outer deep space.
     */
    _buildShootingMeteors() {
      const THREE = this.THREE;
      const palette = [0x7ff9bc, 0x36e2f0, 0xa78bfa, 0xd7fff2, 0x9fe8ff, 0xb9a6ff];
      for (let i = 0; i < 6; i++) {
        const segs = 7;
        const positions = new Float32Array((segs + 1) * 3);
        const alphas = new Float32Array(segs + 1);
        for (let k = 0; k <= segs; k++) alphas[k] = k / segs;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('aAlpha', new THREE.Float32BufferAttribute(alphas, 1));
        const mat = new THREE.ShaderMaterial({
          uniforms: {
            uColor: { value: new THREE.Color(palette[i % palette.length]) },
            uOpacity: { value: 0 },
          },
          vertexShader: `
            attribute float aAlpha;
            varying float vAlpha;
            void main() {
              vAlpha = aAlpha;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
          fragmentShader: `
            uniform vec3 uColor;
            uniform float uOpacity;
            varying float vAlpha;
            void main() {
              float a = uOpacity * pow(vAlpha, 1.35);
              gl_FragColor = vec4(uColor, a);
            }
          `,
          transparent: true,
          depthWrite: false,
          depthTest: true,
          blending: THREE.AdditiveBlending,
        });
        const line = new THREE.Line(geo, mat);
        line.frustumCulled = false;
        line.renderOrder = -2;
        this.cosmosGroup.add(line);
        const met = {
          line,
          mat,
          segs,
          start: new THREE.Vector3(),
          dir: new THREE.Vector3(),
          age: -4 - i * 3.4,
          dur: 2.1,
          len: 90,
          travel: 360,
        };
        this.meteors.push(met);
        const keepAge = met.age;
        this._resetMeteor(met, true);
        met.age = keepAge;
      }
    }

    _resetMeteor(met, first) {
      const THREE = this.THREE;
      const r = 900 + Math.random() * 620;
      const away = new THREE.Vector3(0, 0.15, -1);
      if (this.camera) {
        away.copy(this.camera.position).multiplyScalar(-1);
        if (away.lengthSq() < 1) away.set(0, 0.2, -1);
        away.normalize();
      }
      const jitter = new THREE.Vector3(Math.random() - 0.5, (Math.random() - 0.35) * 0.8, Math.random() - 0.5);
      const base = away.clone().add(jitter.multiplyScalar(0.72)).normalize();
      met.start.copy(base).multiplyScalar(r);

      const up = new THREE.Vector3(0, 1, 0);
      const tangent = new THREE.Vector3().crossVectors(base, up);
      if (tangent.lengthSq() < 0.02) tangent.set(1, 0, 0);
      tangent.normalize();
      if (Math.random() < 0.5) tangent.multiplyScalar(-1);
      tangent.y += (Math.random() - 0.45) * 0.28;
      tangent.normalize();
      met.dir.copy(tangent);

      met.dur = 1.8 + Math.random() * 1.6;
      met.len = 78 + Math.random() * 110;
      met.travel = 320 + Math.random() * 280;
      met.age = first ? met.age : -(8 + Math.random() * 14);
    }

    _buildGeodesicLatencyShells() {
      const THREE = this.THREE;
      this.latencyShellDefs = [
        { r: 248, label: '< 1 ms · HEX CORE', color: 0x5ef2c0, opacity: 0.14, tagVec: new THREE.Vector3(248 * 0.78, 248 * 0.56, 248 * 0.27) },
        { r: 334, label: '1-15 ms · LAN / WIFI', color: 0x38bdf8, opacity: 0.13, tagVec: new THREE.Vector3(334 * 0.94, -334 * 0.22, -334 * 0.25) },
        { r: 414, label: '35+ ms · CLOUD / WAN', color: 0xa78bfa, opacity: 0.14, tagVec: new THREE.Vector3(-414 * 0.72, -414 * 0.52, 414 * 0.45) },
      ];

      const makeCirclePoints = (r, segments = 96) => {
        const pts = [];
        for (let i = 0; i < segments; i++) {
          const a = (i / segments) * Math.PI * 2;
          pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
        }
        return new THREE.BufferGeometry().setFromPoints(pts);
      };

      for (const sh of this.latencyShellDefs) {
        const shellGroup = new THREE.Group();
        const geo = makeCirclePoints(sh.r, 96);

        const eq = new THREE.LineLoop(
          geo,
          new THREE.LineBasicMaterial({ color: sh.color, transparent: true, opacity: sh.opacity, depthWrite: false }),
        );
        shellGroup.add(eq);

        const m1 = new THREE.LineLoop(
          geo,
          new THREE.LineBasicMaterial({ color: sh.color, transparent: true, opacity: sh.opacity * 0.62, depthWrite: false }),
        );
        m1.rotation.x = Math.PI / 2;
        shellGroup.add(m1);

        const m2 = new THREE.LineLoop(
          geo,
          new THREE.LineBasicMaterial({ color: sh.color, transparent: true, opacity: sh.opacity * 0.62, depthWrite: false }),
        );
        m2.rotation.z = Math.PI / 2;
        shellGroup.add(m2);

        this.astrolabeGroup.add(shellGroup);
      }
    }

    /**
     * Central hex Dyson Fusion Core: GLSL boiling solar plasma + 4 animated magnetic
     * solar prominence arcs + spinning volumetric coronal god-rays + twin gyro rings +
     * 2 orbiting Proxmox storage sentinel moons.
     */
    _buildHexSun() {
      const THREE = this.THREE;
      const group = new THREE.Group();
      this.planetsGroup.add(group);

      this.sunUniforms = {
        uTime: { value: 0 },
        uPower: { value: 0.55 },
      };
      const sunMat = new THREE.ShaderMaterial({
        uniforms: this.sunUniforms,
        vertexShader: SUN_VERT,
        fragmentShader: SUN_FRAG,
      });
      const sunMesh = new THREE.Mesh(new THREE.SphereGeometry(70, nixSeg(72), nixSeg(72)), sunMat);
      sunMesh.userData.hostId = 'hex';
      group.add(sunMesh);

      // Volumetric 3D Fresnel Solar Corona
      const coronaMat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color('#ff7b1c') },
          uIntensity: { value: 1.12 },
          uPower: { value: 2.15 },
        },
        vertexShader: ATMOS_VERT,
        fragmentShader: ATMOS_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
      });
      const coronaMesh = new THREE.Mesh(new THREE.SphereGeometry(84, nixSeg(48), nixSeg(48)), coronaMat);
      group.add(coronaMesh);

      // Spinning volumetric coronal god-ray billboard behind hex
      this.coronaRayUniforms = { uTime: { value: 0 }, uPower: { value: 0.55 } };
      const rayPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(310, 310),
        new THREE.ShaderMaterial({
          uniforms: this.coronaRayUniforms,
          vertexShader: CORONA_RAY_VERT,
          fragmentShader: CORONA_RAY_FRAG,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      group.add(rayPlane);

      // 4 Animated 3D Magnetic Solar Prominence Loops arching off hex's boiling surface!
      const prominences = [];
      const promConfigs = [
        { rot: [0.3, 0.2, 0.4], apex: 96, span: 1.05, speed: 3.4 },
        { rot: [2.1, -1.2, 0.7], apex: 92, span: 0.95, speed: 4.1 },
        { rot: [-1.1, 2.3, -0.5], apex: 100, span: 1.12, speed: 2.9 },
        { rot: [0.9, -2.4, 1.8], apex: 90, span: 0.9, speed: 3.8 },
      ];
      for (const pc of promConfigs) {
        const pts = [];
        for (let i = 0; i <= 20; i++) {
          const t = i / 20;
          const a = (t - 0.5) * pc.span;
          const r = 61.5 + Math.sin(t * Math.PI) * (pc.apex - 61.5);
          pts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, Math.sin(t * Math.PI) * 11));
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const tubeGeo = new THREE.TubeGeometry(curve, 32, 1.65, 10, false);
        const pUniforms = {
          uTime: { value: 0 },
          uSpeed: { value: pc.speed },
          uOpacity: { value: 0.88 },
          uColorA: { value: new THREE.Color('#ff4d00') },
          uColorB: { value: new THREE.Color('#fff1b8') },
        };
        const pMat = new THREE.ShaderMaterial({
          uniforms: pUniforms,
          vertexShader: PROMINENCE_VERT,
          fragmentShader: PROMINENCE_FRAG,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const pMesh = new THREE.Mesh(tubeGeo, pMat);
        pMesh.rotation.set(pc.rot[0], pc.rot[1], pc.rot[2]);
        group.add(pMesh);
        prominences.push({ mesh: pMesh, uniforms: pUniforms, baseSpeed: pc.speed });
      }

      // Twin counter-rotating 3D plasma gyroscope rings
      const gyro1 = new THREE.Mesh(
        new THREE.TorusGeometry(88, 1.0, 14, 112),
        new THREE.MeshBasicMaterial({ color: 0xffa03c, transparent: true, opacity: 0.54, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      gyro1.rotation.set(1.12, 0.35, 0.2);
      group.add(gyro1);

      const gyro2 = new THREE.Mesh(
        new THREE.TorusGeometry(98, 0.72, 12, 112),
        new THREE.MeshBasicMaterial({ color: 0x5ef2c0, transparent: true, opacity: 0.38, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      gyro2.rotation.set(-0.85, 0.9, 0.45);
      group.add(gyro2);

      // 2 Proxmox Vault Sentinel Moons skimming outside hex's gyro rings
      const hexMoons = [];
      ['#FFB347', '#5EF2C0'].forEach((mc, mi) => {
        const mMesh = new THREE.Mesh(
          new THREE.SphereGeometry(3.1, 20, 20),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(mc) }),
        );
        group.add(mMesh);
        hexMoons.push({ mesh: mMesh, dist: 108 + mi * 12, angle: mi * 3.1, speed: 0.65 - mi * 0.14, tilt: mi === 0 ? 0.45 : -0.52 });
      });

      this.hexRig = { group, sunMesh, coronaMesh, coronaMat, rayPlane, prominences, gyro1, gyro2, hexMoons };
    }

    /**
     * Live UniFi Dream Router 7 (UDR7) 3D Hyperspace Warp-Gate floating on the outer WAN edge,
     * beaming real-time Internet WAN Mbps straight into hex via a volumetric GLSL plasma conduit!
     */
    _buildUnifiWarpGate() {
      const THREE = this.THREE;
      const pos = new THREE.Vector3(-410, 168, 232);
      const group = new THREE.Group();
      group.position.copy(pos);
      group.lookAt(0, 0, 0);
      this.planetsGroup.add(group);

      // Outer structural cyan energy ring + inner counter-rotating mint ring + amber beacon rim
      const outerRing = new THREE.Mesh(
        new THREE.TorusGeometry(26, 1.65, 16, 64),
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x38bdf8,
          emissiveIntensity: 0.85,
          roughness: 0.25,
          metalness: 0.7,
        }),
      );
      outerRing.userData.hostId = '__unifi_gate__';
      group.add(outerRing);

      const innerRing = new THREE.Mesh(
        new THREE.TorusGeometry(19.6, 0.95, 12, 56),
        new THREE.MeshBasicMaterial({ color: 0x5ef2c0, transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      group.add(innerRing);

      const accentRing = new THREE.Mesh(
        new THREE.TorusGeometry(30.5, 0.52, 10, 48),
        new THREE.MeshBasicMaterial({ color: 0xff8a2b, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      accentRing.rotation.x = 0.35;
      group.add(accentRing);

      // Swirling GLSL Quantum Event-Horizon Portal Disc
      this.portalUniforms = { uTime: { value: 0 }, uFlow: { value: 0.25 } };
      const portalDisc = new THREE.Mesh(
        new THREE.PlaneGeometry(40, 40),
        new THREE.ShaderMaterial({
          uniforms: this.portalUniforms,
          vertexShader: PORTAL_VERT,
          fragmentShader: PORTAL_FRAG,
          transparent: true,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      portalDisc.userData.hostId = '__unifi_gate__';
      group.add(portalDisc);

      // Volumetric 3D GLSL Plasma Conduit beaming live WAN traffic from UDR7 Warp-Gate -> hex!
      const mid = pos.clone().multiplyScalar(0.5).add(new THREE.Vector3(0, 52, -28));
      const wanCurve = new THREE.QuadraticBezierCurve3(pos.clone(), mid, new THREE.Vector3(0, 0, 0));
      const wanTubeGeo = new THREE.TubeGeometry(wanCurve, 44, 1.8, 10, false);
      this.wanConduitUniforms = {
        uTime: { value: 0 },
        uSpeed: { value: 3.0 },
        uOpacity: { value: 0.62 },
        uColorA: { value: new THREE.Color('#5EF2C0') },
        uColorB: { value: new THREE.Color('#FF8A2B') },
      };
      const wanConduit = new THREE.Mesh(
        wanTubeGeo,
        new THREE.ShaderMaterial({
          uniforms: this.wanConduitUniforms,
          vertexShader: PROMINENCE_VERT,
          fragmentShader: PROMINENCE_FRAG,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      this.conduitsGroup.add(wanConduit);

      // Deep-space upstream WAN intake beam extending behind the gate into the cosmos
      const farPt = pos.clone().multiplyScalar(1.85);
      const extCurve = new THREE.QuadraticBezierCurve3(farPt, pos.clone().multiplyScalar(1.38), pos.clone());
      const extGeo = new THREE.TubeGeometry(extCurve, 24, 0.9, 8, false);
      const extBeam = new THREE.Mesh(
        extGeo,
        new THREE.ShaderMaterial({
          uniforms: this.wanConduitUniforms,
          vertexShader: PROMINENCE_VERT,
          fragmentShader: PROMINENCE_FRAG,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      this.conduitsGroup.add(extBeam);

      this.warpGate = { group, pos, outerRing, innerRing, accentRing, portalDisc, wanConduit, extBeam };
    }

    /**
     * Full 3D Inter-Planetary WireGuard Mesh Matrix: single batched LineSegments draw call
     * weaving peer-to-peer filaments across all 16 planets in 3D space.
     */
    _buildPeerMatrix() {
      const THREE = this.THREE;
      this.maxMatrixEdges = 120;
      const positions = new Float32Array(this.maxMatrixEdges * 2 * 3);
      const colors = new Float32Array(this.maxMatrixEdges * 2 * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geo.setDrawRange(0, 0);

      const mat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.44,
        depthWrite: false,
      });
      this.peerMatrixLines = new THREE.LineSegments(geo, mat);
      this.peerMatrixLines.frustumCulled = false;
      this.linksGroup.add(this.peerMatrixLines);
    }

    /**
     * True Network Topology Internet Routing:
     * 1) Planet <-> UniFi UDR7 Warp-Gate WAN Feeder Lines (all planet Internet traffic routes THROUGH UDR7!)
     * 2) UniFi UDR7 Warp-Gate ONLY -> Outward Deep-Space Interstellar WAN Plume shooting radially AWAY from hex!
     */
    _buildOutwardInternetStreams() {
      const THREE = this.THREE;

      // 1. Planet <-> UniFi UDR7 WAN Feeder Lines (single batched draw call)
      this.maxWanFeeders = 24;
      const fPos = new Float32Array(this.maxWanFeeders * 2 * 3);
      const fCol = new Float32Array(this.maxWanFeeders * 2 * 3);
      const fGeo = new THREE.BufferGeometry();
      fGeo.setAttribute('position', new THREE.Float32BufferAttribute(fPos, 3));
      fGeo.setAttribute('color', new THREE.Float32BufferAttribute(fCol, 3));
      fGeo.setDrawRange(0, 0);
      this.wanFeederLines = new THREE.LineSegments(
        fGeo,
        new THREE.LineBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.52,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      this.wanFeederLines.frustumCulled = false;
      this.linksGroup.add(this.wanFeederLines);

      // 2. UniFi UDR7 ONLY -> Outward Radial Deep-Space WAN Plume (7 flared rays shooting away from hex)
      this.maxOutwardRays = 12;
      const rPos = new Float32Array(this.maxOutwardRays * 2 * 3);
      const rCol = new Float32Array(this.maxOutwardRays * 2 * 3);
      const rGeo = new THREE.BufferGeometry();
      rGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
      rGeo.setAttribute('color', new THREE.Float32BufferAttribute(rCol, 3));
      rGeo.setDrawRange(0, 0);
      this.outwardRays = new THREE.LineSegments(
        rGeo,
        new THREE.LineBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.78,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      this.outwardRays.frustumCulled = false;
      this.linksGroup.add(this.outwardRays);

      // 3. Batched GPU packet orbs + laser tracer streaks for BOTH Planet <-> UDR7 feeders AND UDR7 -> Outer Universe
      this.maxOutwardPackets = 160;
      const pPos = new Float32Array(this.maxOutwardPackets * 3);
      const pCol = new Float32Array(this.maxOutwardPackets * 3);
      const pSiz = new Float32Array(this.maxOutwardPackets);
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
      pGeo.setAttribute('aColor', new THREE.Float32BufferAttribute(pCol, 3));
      pGeo.setAttribute('aSize', new THREE.Float32BufferAttribute(pSiz, 1));
      this.outwardPacketPoints = new THREE.Points(
        pGeo,
        new THREE.ShaderMaterial({
          vertexShader: PACKET_VERT,
          fragmentShader: PACKET_FRAG,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      this.outwardPacketPoints.frustumCulled = false;
      this.linksGroup.add(this.outwardPacketPoints);

      const sPos = new Float32Array(this.maxOutwardPackets * 2 * 3);
      const sCol = new Float32Array(this.maxOutwardPackets * 2 * 3);
      const sGeo = new THREE.BufferGeometry();
      sGeo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
      sGeo.setAttribute('color', new THREE.Float32BufferAttribute(sCol, 3));
      sGeo.setDrawRange(0, 0);
      this.outwardPacketStreaks = new THREE.LineSegments(
        sGeo,
        new THREE.LineBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.94,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      this.outwardPacketStreaks.frustumCulled = false;
      this.linksGroup.add(this.outwardPacketStreaks);
    }

    _buildPacketCloud() {
      const THREE = this.THREE;
      this.maxPackets = 320;
      const positions = new Float32Array(this.maxPackets * 3);
      const colors = new Float32Array(this.maxPackets * 3);
      const sizes = new Float32Array(this.maxPackets);

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('aColor', new THREE.Float32BufferAttribute(colors, 3));
      geo.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1));

      const mat = new THREE.ShaderMaterial({
        vertexShader: PACKET_VERT,
        fragmentShader: PACKET_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.packetPoints = new THREE.Points(geo, mat);
      this.packetPoints.frustumCulled = false;
      this.linksGroup.add(this.packetPoints);

      // Luminous 3D laser-tracer streaks trailing behind every moving data packet across the matrix!
      const streakPos = new Float32Array(this.maxPackets * 2 * 3);
      const streakCol = new Float32Array(this.maxPackets * 2 * 3);
      const streakGeo = new THREE.BufferGeometry();
      streakGeo.setAttribute('position', new THREE.Float32BufferAttribute(streakPos, 3));
      streakGeo.setAttribute('color', new THREE.Float32BufferAttribute(streakCol, 3));
      streakGeo.setDrawRange(0, 0);

      const streakMat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.packetStreaks = new THREE.LineSegments(streakGeo, streakMat);
      this.packetStreaks.frustumCulled = false;
      this.linksGroup.add(this.packetStreaks);
    }

    /* ========================================================================
       HUD BUTTON BINDINGS & VIEW PRESETS
       ======================================================================== */

    _initHudBindings() {
      const presetWrap = document.getElementById('topo-cam-presets');
      if (presetWrap) {
        presetWrap.addEventListener('click', (ev) => {
          const btn = ev.target.closest('button[data-preset]');
          if (!btn) return;
          this.setCameraPreset(btn.dataset.preset);
        });
      }
      const layoutBtn = document.getElementById('topo-layout-btn');
      if (layoutBtn) {
        layoutBtn.addEventListener('click', () => {
          this.layoutMode = this.layoutMode === 'sphere' ? 'disk' : 'sphere';
          layoutBtn.classList.toggle('active', this.layoutMode === 'sphere');
          layoutBtn.textContent = this.layoutMode === 'sphere' ? '3D Sphere' : 'Galaxy Disk';
          this._recomputeOrbitTargets();
          this._syncHudBadges();
        });
      }
      const autoBtn = document.getElementById('topo-auto-btn');
      if (autoBtn) {
        autoBtn.addEventListener('click', () => {
          this.cam.autoPilot = !this.cam.autoPilot;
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
      const fsBtn = document.getElementById('topo-fullscreen-btn');
      if (fsBtn) {
        fsBtn.addEventListener('click', () => this.toggleFullscreen());
      }
      const fsExitFab = document.getElementById('topo-fs-exit-fab');
      if (fsExitFab) {
        fsExitFab.addEventListener('click', () => this.exitFullscreen());
      }
      const onFsChange = () => this._syncFullscreenUi();
      document.addEventListener('fullscreenchange', onFsChange);
      document.addEventListener('webkitfullscreenchange', onFsChange);
    }

    isFullscreen() {
      const stage = document.getElementById('topo-stage');
      if (!stage) return false;
      const nativeEl = document.fullscreenElement || document.webkitFullscreenElement;
      return nativeEl === stage || stage.classList.contains('is-fullscreen');
    }

    async toggleFullscreen() {
      const stage = document.getElementById('topo-stage');
      if (!stage) return;
      if (this.isFullscreen()) {
        await this.exitFullscreen();
        return;
      }
      const req = stage.requestFullscreen || stage.webkitRequestFullscreen;
      if (req) {
        try {
          await req.call(stage);
          this._syncFullscreenUi();
          return;
        } catch {
          // Fallback to fixed-viewport fullscreen (e.g., iOS Safari or headless browser)
        }
      }
      stage.classList.add('is-fullscreen');
      document.body.classList.add('topo-is-fullscreen');
      this._syncFullscreenUi();
    }

    async exitFullscreen() {
      const stage = document.getElementById('topo-stage');
      if (!stage) return;
      const nativeEl = document.fullscreenElement || document.webkitFullscreenElement;
      if (nativeEl === stage) {
        const exitFn = document.exitFullscreen || document.webkitExitFullscreen;
        if (exitFn) {
          try {
            await exitFn.call(document);
          } catch {}
        }
      }
      stage.classList.remove('is-fullscreen');
      document.body.classList.remove('topo-is-fullscreen');
      this._syncFullscreenUi();
    }

    _syncFullscreenUi() {
      const active = this.isFullscreen();
      const stage = document.getElementById('topo-stage');
      if (stage && !active) {
        stage.classList.remove('is-fullscreen');
        document.body.classList.remove('topo-is-fullscreen');
      } else if (active) {
        document.body.classList.add('topo-is-fullscreen');
        this.inViewport = true;
      }
      const btn = document.getElementById('topo-fullscreen-btn');
      const lbl = document.getElementById('topo-fs-label');
      if (btn) {
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      }
      if (lbl) {
        lbl.textContent = active ? 'Exit Full' : 'Fullscreen';
      }
      requestAnimationFrame(() => this._resize());
      setTimeout(() => this._resize(), 140);
    }

    setCameraPreset(preset) {
      this.cam.preset = preset;
      this.followTopBw = preset === 'topbw';
      this.cam.autoPilot = true;

      if (preset === 'director' || preset === 'orbit') {
        this.cam.targetPitch = 0.34;
        this.cam.targetDist = this._defaultDist();
        if (this.cam.targetFocus) this.cam.targetFocus.set(0, 0, 0);
      } else if (preset === 'top') {
        this.cam.targetPitch = 1.32;
        this.cam.targetDist = this._defaultDist() * 1.24;
        if (this.cam.targetFocus) this.cam.targetFocus.set(0, 0, 0);
      } else if (preset === 'edge') {
        this.cam.targetPitch = 0.04;
        this.cam.targetDist = this._defaultDist() * 0.96;
        if (this.cam.targetFocus) this.cam.targetFocus.set(0, 0, 0);
      } else if (preset === 'topbw') {
        this.cam.targetPitch = 0.28;
        this.cam.targetDist = this.w < 640 ? 375 : 290;
      } else if (preset === 'warpgate') {
        this.cam.targetPitch = 0.26;
        this.cam.targetDist = this.w < 640 ? 355 : 280;
        if (this.warpGate && this.cam.targetFocus) {
          this.cam.targetFocus.copy(this.warpGate.pos).multiplyScalar(0.76);
        }
      }

      document.querySelectorAll('#topo-cam-presets button[data-preset]').forEach((b) => {
        b.classList.toggle('active', b.dataset.preset === preset);
      });
      this._syncHudBadges();
    }

    resetCamera() {
      this.setCameraPreset('director');
    }

    _defaultDist() {
      return this.w < 640 ? 960 : 820;
    }

    _fmtLatency(ms) {
      if (!Number.isFinite(ms) || ms <= 0) return '0 ms';
      if (ms < 1) return `${ms.toFixed(2)} ms`;
      if (ms < 10) return `${ms.toFixed(1)} ms`;
      return `${Math.round(ms)} ms`;
    }

    _latencyToRawOrbitR(ms) {
      const clamped = Math.max(0.04, Math.min(90, Number.isFinite(ms) && ms > 0 ? ms : 0.4));
      const logMin = Math.log10(0.04);
      const logMax = Math.log10(70);
      const frac = Math.max(0, Math.min(1.04, (Math.log10(clamped) - logMin) / (logMax - logMin)));
      return 158 + frac * 260;
    }

    _cpuToPhysics(cpuPct, orbitR) {
      const pct = Math.max(0, Math.min(100, Number.isFinite(cpuPct) ? cpuPct : 0));
      const cpuNorm = Math.pow(pct / 100, 0.72);
      // True 3D tangential speed (world units/sec) driven purely by CPU load so speed is visually honest across shells
      const linearSpeed = 11 + cpuNorm * 88;
      const angularSpeed = Math.max(0.032, Math.min(0.48, linearSpeed / Math.max(158, orbitR)));
      const spinSpeed = 0.1 + cpuNorm * 1.65;
      const trailPts = Math.round(10 + cpuNorm * 34);
      return { cpuPct: pct, cpuNorm, linearSpeed, angularSpeed, spinSpeed, trailPts };
    }

    setTierFilter(tier) {
      this.tierFilter = tier;
      this._applyVisibility();
    }

    setFlowFilter(flow) {
      this.flowFilter = flow;
      this._applyVisibility();
    }

    _isPlanetVisible(p) {
      if (this.tierFilter === 'all') return true;
      if (this.tierFilter === 'core') return p.node.tier === 'core' || p.node.tier === 'hex-guest';
      return p.id === 'hex' || p.id === 'graf' || p.node.tier === this.tierFilter;
    }

    _applyVisibility() {
      if (!this.webglReady) return;
      for (const p of this.planets.values()) {
        const vis = this._isPlanetVisible(p);
        if (p.group) p.group.visible = vis;
        if (p.orbitLine) p.orbitLine.visible = vis;
        if (p.trailLine) p.trailLine.visible = vis;
        if (p.meshBeam) p.meshBeam.visible = vis && (this.flowFilter === 'both' || this.flowFilter === 'mesh');
        if (p.alloyArc) p.alloyArc.visible = vis && (this.flowFilter === 'both' || this.flowFilter === 'alloy');
        if (p.plasmaConduit) p.plasmaConduit.visible = vis && (this.flowFilter === 'both' || this.flowFilter === 'mesh');
      }
    }

    /* ========================================================================
       DATA INGESTION, 3D PLANET RIGS, CLOUD DECKS, MOONS & PLASMA CONDUITS
       ======================================================================== */

    _nodeBandwidth(n) {
      return (n.meshRxBps || 0) + (n.meshTxBps || 0) + (n.physRxBps || 0) + (n.physTxBps || 0);
    }

    _createPlanetRig(n, rank, orbitR, inc, nodeYaw, size) {
      const THREE = this.THREE;
      const group = new THREE.Group();
      this.planetsGroup.add(group);

      const accent = n.accent || '#5EF2C0';
      const { map, emissiveMap, bumpMap } = createPlanetTextures(THREE, n.id, n.tier, accent, this.maxAnisotropy);

      const spinAxis = new THREE.Group();
      spinAxis.rotation.z = (((rank * 41) % 100) / 100 - 0.5) * 0.45;
      group.add(spinAxis);

      // True sculpted 3D PBR planet shader: glossy specular + 1024x512 relief bumpMap + night-side circuit glow
      const bodyMat = new THREE.MeshStandardMaterial({
        map,
        emissiveMap,
        emissive: new THREE.Color(accent),
        emissiveIntensity: n.tier === 'hex-guest' ? 0.36 : 0.2,
        bumpMap,
        bumpScale: 0.28,
        roughness: n.tier === 'workstation' || n.id === 'larry' ? 0.26 : 0.36,
        metalness: n.tier === 'hex-guest' ? 0.22 : 0.14,
      });
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, nixSeg(64), nixSeg(64)), bodyMat);
      mesh.userData.hostId = n.id;
      spinAxis.add(mesh);

      // Counter-rotating 1024x512 HD 3D atmospheric cloud-deck layer for crisp spherical depth parallax!
      let cloudMesh = null;
      if (n.tier === 'workstation' || n.id === 'larry' || n.id === 'graf' || n.id === 'nixnet' || n.id === 'whi') {
        const cloudTex = createCloudDeckTexture(THREE, hashString(n.id) + 99, this.maxAnisotropy);
        cloudMesh = new THREE.Mesh(
          new THREE.SphereGeometry(1.045, nixSeg(48), nixSeg(48)),
          new THREE.MeshStandardMaterial({
            map: cloudTex,
            transparent: true,
            opacity: n.tier === 'workstation' || n.id === 'larry' ? 0.72 : 0.48,
            depthWrite: false,
            roughness: 0.85,
            metalness: 0.04,
          }),
        );
        spinAxis.add(cloudMesh);
      }

      // Volumetric 3D Fresnel Atmospheric Halo
      const atmosMat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(accent) },
          uIntensity: { value: 0.98 },
          uPower: { value: 2.35 },
        },
        vertexShader: ATMOS_VERT,
        fragmentShader: ATMOS_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
      });
      const atmosMesh = new THREE.Mesh(new THREE.SphereGeometry(1.27, nixSeg(28), nixSeg(28)), atmosMat);
      group.add(atmosMesh);

      // Razor-thin expanding 3D bandwidth energy pulse wave
      const pulseRingMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(accent),
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const pulseRing = new THREE.Mesh(new THREE.RingGeometry(1.22, 1.27, 48), pulseRingMat);
      pulseRing.rotation.x = Math.PI / 2;
      group.add(pulseRing);

      // Multi-band translucent Saturn rings with Cassini division
      let ringMesh = null;
      if (n.id === 'graf' || n.id === 'fnix' || n.id === 'ai' || n.id === 'larry') {
        const ringColor = n.id === 'graf' ? '#FF8A2B' : n.id === 'fnix' ? '#C084FC' : n.id === 'ai' ? '#5EF2C0' : '#38BDF8';
        const ringTex = createRingTexture(THREE, ringColor, this.maxAnisotropy);
        const rGeo = new THREE.RingGeometry(1.3, 1.84, 64);
        const posAttr = rGeo.attributes.position;
        const uvAttr = rGeo.attributes.uv;
        for (let i = 0; i < posAttr.count; i++) {
          const rad = Math.hypot(posAttr.getX(i), posAttr.getY(i));
          uvAttr.setXY(i, (rad - 1.3) / (1.84 - 1.3), 0.5);
        }
        const rMat = new THREE.MeshBasicMaterial({
          map: ringTex,
          transparent: true,
          opacity: 0.8,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        ringMesh = new THREE.Mesh(rGeo, rMat);
        ringMesh.rotation.x = Math.PI / 2 + (n.id === 'graf' ? 0.35 : -0.28);
        ringMesh.rotation.y = 0.25;
        group.add(ringMesh);
      }

      // Orbiting 3D micro-moons + hair-thin miniature orbital rings!
      const moons = [];
      const moonPalette =
        n.id === 'graf'
          ? ['#FF8A2B', '#FB7185', '#5EF2C0', '#38BDF8', '#A78BFA'] // 5 LGTM+P moons!
          : n.id === 'ai'
            ? ['#5EF2C0', '#38BDF8', '#FFB347'] // 3 GPU Model moons!
            : n.id === 'larry'
              ? ['#5EF2C0'] // LGMS Shared Memory sentinel moon!
              : [];

      moonPalette.forEach((mc, mi) => {
        const dist = 1.46 + mi * 0.18;
        const tilt = (mi % 2 === 0 ? 1 : -1) * (0.28 + mi * 0.16);
        const mMesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.11, 14, 14),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(mc) }),
        );
        group.add(mMesh);

        // Delicate miniature moon orbit track
        const mPts = [];
        for (let s = 0; s < 36; s++) {
          const a = (s / 36) * Math.PI * 2;
          mPts.push(new THREE.Vector3(Math.cos(a) * dist, Math.sin(a) * dist * Math.sin(tilt), Math.sin(a) * dist * Math.cos(tilt)));
        }
        const mOrbit = new THREE.LineLoop(
          new THREE.BufferGeometry().setFromPoints(mPts),
          new THREE.LineBasicMaterial({ color: new THREE.Color(mc), transparent: true, opacity: 0.24, depthWrite: false }),
        );
        group.add(mOrbit);

        moons.push({
          mesh: mMesh,
          dist,
          angle: (mi / moonPalette.length) * Math.PI * 2,
          speed: 1.15 - mi * 0.14,
          tilt,
        });
      });

      // True 3D great-circle orbital track line
      const orbitPts = [];
      for (let i = 0; i < 96; i++) {
        const a = (i / 96) * Math.PI * 2;
        orbitPts.push(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)));
      }
      const orbitGeo = new THREE.BufferGeometry().setFromPoints(orbitPts);
      const orbitMat = new THREE.LineBasicMaterial({
        color: new THREE.Color(accent),
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      });
      const orbitLine = new THREE.LineLoop(orbitGeo, orbitMat);
      this.orbitsGroup.add(orbitLine);

      // True vertex-colored fading 3D orbital comet trail (length & glow scale dynamically with CPU speed!)
      const maxTrailLen = 44;
      const trailPos = new Float32Array(maxTrailLen * 3);
      const trailCol = new Float32Array(maxTrailLen * 3);
      const cAccent = new THREE.Color(accent);
      for (let i = 0; i < maxTrailLen; i++) {
        const fade = Math.pow(i / (maxTrailLen - 1), 1.85);
        trailCol[i * 3] = cAccent.r * fade;
        trailCol[i * 3 + 1] = cAccent.g * fade;
        trailCol[i * 3 + 2] = cAccent.b * fade;
      }
      const trailGeo = new THREE.BufferGeometry();
      trailGeo.setAttribute('position', new THREE.Float32BufferAttribute(trailPos, 3));
      trailGeo.setAttribute('color', new THREE.Float32BufferAttribute(trailCol, 3));
      const trailMat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const trailLine = new THREE.Line(trailGeo, trailMat);
      trailLine.frustumCulled = false;
      this.orbitsGroup.add(trailLine);

      // Live WireGuard mesh beam (planet <-> hex)
      const meshBeamGeo = new THREE.BufferGeometry();
      meshBeamGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3));
      const meshBeamMat = new THREE.LineBasicMaterial({
        color: n.tier === 'edge' ? 0xa78bfa : n.tier === 'workstation' ? 0x38bdf8 : 0x5ef2c0,
        transparent: true,
        opacity: 0.14,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const meshBeam = new THREE.Line(meshBeamGeo, meshBeamMat);
      meshBeam.frustumCulled = false;
      this.linksGroup.add(meshBeam);

      // Live 3D arched Alloy telemetry curve (planet -> graf)
      let alloyArc = null;
      let alloyArcMat = null;
      if (n.id !== 'graf') {
        const arcSegs = 20;
        const arcGeo = new THREE.BufferGeometry();
        arcGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((arcSegs + 1) * 3), 3));
        alloyArcMat = new THREE.LineBasicMaterial({
          color: 0xff8a2b,
          transparent: true,
          opacity: 0.12,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        alloyArc = new THREE.Line(arcGeo, alloyArcMat);
        alloyArc.frustumCulled = false;
        this.linksGroup.add(alloyArc);
      }

      // Volumetric 3D GLSL Plasma Conduit (enabled dynamically for top-bandwidth giants & graf!)
      const conduitGeo = new THREE.BufferGeometry();
      const conduitSegs = 28;
      // Thin ribbon quad strip built along curve in _updatePlasmaConduit for zero GC & silky 60fps!
      const cVerts = new Float32Array((conduitSegs + 1) * 2 * 3);
      const cUvs = new Float32Array((conduitSegs + 1) * 2 * 2);
      const cIdx = [];
      for (let i = 0; i <= conduitSegs; i++) {
        const u = i / conduitSegs;
        cUvs[i * 4] = u;
        cUvs[i * 4 + 1] = 0;
        cUvs[i * 4 + 2] = u;
        cUvs[i * 4 + 3] = 1;
        if (i < conduitSegs) {
          const a = i * 2;
          cIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
      conduitGeo.setAttribute('position', new THREE.Float32BufferAttribute(cVerts, 3));
      conduitGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cUvs, 2));
      conduitGeo.setIndex(cIdx);
      const conduitUniforms = {
        uTime: { value: 0 },
        uSpeed: { value: 3.2 },
        uOpacity: { value: 0 },
        uColorA: { value: new THREE.Color(accent) },
        uColorB: { value: new THREE.Color('#ffffff') },
      };
      const plasmaConduit = new THREE.Mesh(
        conduitGeo,
        new THREE.ShaderMaterial({
          uniforms: conduitUniforms,
          vertexShader: PROMINENCE_VERT,
          fragmentShader: PROMINENCE_FRAG,
          transparent: true,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      plasmaConduit.frustumCulled = false;
      this.conduitsGroup.add(plasmaConduit);

      group.scale.setScalar(size);

      return {
        group,
        spinAxis,
        mesh,
        cloudMesh,
        atmosMesh,
        atmosMat,
        pulseRing,
        pulseRingMat,
        ringMesh,
        moons,
        orbitLine,
        orbitMat,
        trailLine,
        trailMat,
        meshBeam,
        meshBeamMat,
        alloyArc,
        alloyArcMat,
        plasmaConduit,
        conduitUniforms,
      };
    }

    _recomputeOrbitTargets() {
      const orbiters = [...this.planets.values()]
        .filter((p) => p.id !== 'hex')
        .sort((a, b) => (a.latencyMs !== b.latencyMs ? a.latencyMs - b.latencyMs : a.id.localeCompare(b.id)));

      orbiters.forEach((p, rank) => {
        if (this.layoutMode === 'sphere') {
          const bands = [0.46, 0.84, 1.16, 0.62, 1.0, 1.26, 0.42, 0.92];
          p.targetInc = bands[rank % bands.length];
        } else {
          p.targetInc = (((rank * 37) % 100) / 100 - 0.5) * 0.24;
        }
      });
    }

    updateData(fleet, hexPowerW, hexGpuTempC, unifi) {
      this.nodes = fleet || [];
      if (Number.isFinite(hexPowerW)) this.hexPowerW = hexPowerW;
      if (Number.isFinite(hexGpuTempC)) this.hexGpuTempC = hexGpuTempC;
      if (unifi) this.unifi = unifi;
      if (!this.webglReady) return;

      let maxBw = 250000;
      let leader = null;
      let leaderBw = -1;
      let fastLeader = null;
      let fastCpu = -1;
      for (const n of this.nodes) {
        const bw = this._nodeBandwidth(n);
        if (bw > maxBw) maxBw = bw;
        if (n.id !== 'hex' && bw > leaderBw) {
          leaderBw = bw;
          leader = n;
        }
        if (n.id !== 'hex' && (n.cpuPct || 0) > fastCpu) {
          fastCpu = n.cpuPct || 0;
          fastLeader = n;
        }
      }
      this.topBwNode = leader;
      this.topCpuNode = fastLeader;

      // Central star hex (0 ms origin)
      const hex = this.nodes.find((n) => n.id === 'hex');
      if (hex) {
        const prev = this.planets.get('hex');
        const hexBw = this._nodeBandwidth(hex);
        const powerNorm = Math.max(0.15, Math.min(1, this.hexPowerW / 170));
        const hexCpuNorm = Math.pow(Math.max(0, Math.min(100, hex.cpuPct || 0)) / 100, 0.72);
        if (prev) {
          prev.node = hex;
          prev.bw = hexBw;
          prev.bwNorm = powerNorm;
          prev.cpuNorm = hexCpuNorm;
        } else {
          this.planets.set('hex', {
            id: 'hex',
            node: hex,
            orbitR: 0,
            targetOrbitR: 0,
            latencyMs: 0,
            angle: 0,
            speed: 0,
            targetSpeed: 0,
            linearSpeed: 0,
            cpuNorm: hexCpuNorm,
            targetCpuNorm: hexCpuNorm,
            inc: 0,
            targetInc: 0,
            nodeYaw: 0,
            size: 70,
            targetSize: 70,
            bw: hexBw,
            bwNorm: powerNorm,
            pos: new this.THREE.Vector3(0, 0, 0),
            group: this.hexRig.group,
            mesh: this.hexRig.sunMesh,
          });
        }
      }

      const orbiters = this.nodes
        .filter((n) => n.id !== 'hex')
        .sort((a, b) => {
          const la = Number.isFinite(a.latencyMs) ? a.latencyMs : 1;
          const lb = Number.isFinite(b.latencyMs) ? b.latencyMs : 1;
          return la !== lb ? la - lb : a.id.localeCompare(b.id);
        });

      let prevLaneR = 0;

      orbiters.forEach((n, rank) => {
        const prev = this.planets.get(n.id);
        const bw = this._nodeBandwidth(n);
        const latMs = Number.isFinite(n.latencyMs) && n.latencyMs > 0 ? n.latencyMs : 0.4;

        // 1. DISTANCE = Live ICMP RTT Latency from hex (minimal 9-unit clearance for large spheres while staying in true shells)
        let targetOrbitR = this._latencyToRawOrbitR(latMs);
        if (prevLaneR > 0 && targetOrbitR < prevLaneR + 9) {
          targetOrbitR = prevLaneR + 9;
        }
        prevLaneR = targetOrbitR;

        // 2. SIZE = Live Total Network Bandwidth scaled cleanly so every planet holds its name + speeds inside!
        const logScore = Math.min(1, Math.log10(Math.max(1500, bw) / 1500) / 4.5);
        const relScore = maxBw > 0 ? Math.pow(bw / maxBw, 0.5) : 0;
        const bwFactor = Math.min(1, logScore * 0.42 + relScore * 0.58);
        const nameFloor = 17.5 + Math.min(5.2, Math.max(0, n.id.length - 4) * 0.72);
        const targetRadius = nameFloor + bwFactor * 17.0;

        // 3. SPEED = Live CPU Utilization (%) driving orbital tangential speed, axial spin, & comet wake
        const cpuPhys = this._cpuToPhysics(n.cpuPct, targetOrbitR);

        if (prev && bw > prev.bw * 1.18 + 60_000) {
          this._spawnRipple(prev.pos, n.accent || '#5EF2C0', prev.size);
        }

        if (prev) {
          prev.node = n;
          prev.bw = bw;
          prev.bwNorm = bwFactor;
          prev.latencyMs = latMs;
          prev.targetOrbitR = targetOrbitR;
          prev.targetSpeed = cpuPhys.angularSpeed;
          prev.linearSpeed = cpuPhys.linearSpeed;
          prev.targetSpinSpeed = cpuPhys.spinSpeed;
          prev.targetCpuNorm = cpuPhys.cpuNorm;
          prev.targetTrailPts = cpuPhys.trailPts;
          prev.targetSize = targetRadius;
        } else {
          const bands = [0.46, 0.84, 1.16, 0.62, 1.0, 1.26, 0.42, 0.92];
          const inc = this.layoutMode === 'sphere' ? bands[rank % bands.length] : (((rank * 37) % 100) / 100 - 0.5) * 0.24;
          const nodeYaw = (rank * GOLDEN_ANGLE) % (Math.PI * 2);
          const hemiBase = rank % 2 === 0 ? Math.PI + 0.45 : 0.45;
          const angle0 = (hemiBase + ((rank * 0.67) % 2.1)) % (Math.PI * 2);
          const rig = this._createPlanetRig(n, rank, targetOrbitR, inc, nodeYaw, targetRadius);

          this.planets.set(n.id, {
            id: n.id,
            node: n,
            orbitR: targetOrbitR,
            targetOrbitR,
            latencyMs: latMs,
            angle: angle0,
            speed: cpuPhys.angularSpeed,
            targetSpeed: cpuPhys.angularSpeed,
            linearSpeed: cpuPhys.linearSpeed,
            inc,
            targetInc: inc,
            nodeYaw,
            size: targetRadius,
            targetSize: targetRadius,
            bw,
            bwNorm: bwFactor,
            cpuNorm: cpuPhys.cpuNorm,
            targetCpuNorm: cpuPhys.cpuNorm,
            spinSpeed: cpuPhys.spinSpeed,
            targetSpinSpeed: cpuPhys.spinSpeed,
            targetTrailPts: cpuPhys.trailPts,
            pos: new this.THREE.Vector3(),
            trail: [],
            ...rig,
          });
        }
      });

      this._syncMatrixEdges();
      this._syncPackets();
      this._syncOutwardPackets();
      this._applyVisibility();
      this._syncHudBadges();
    }

    _spawnRipple(originVec, colorHex, planetSize) {
      const THREE = this.THREE;
      if (this.ripples.length > 18) return;
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(colorHex),
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.0, 40), mat);
      mesh.position.copy(originVec);
      mesh.lookAt(this.camera.position);
      this.ripplesGroup.add(mesh);
      this.ripples.push({ mesh, mat, age: 0, maxAge: 1.5, baseScale: Math.max(6, planetSize * 1.1) });
    }

    /**
     * Builds the full peer-to-peer 3D Tailnet WireGuard Mesh Matrix between planets
     * (combining real NixNet architectural flows + cross-sphere mesh chords).
     */
    _syncMatrixEdges() {
      const THREE = this.THREE;
      const present = new Set(this.planets.keys());
      const seen = new Set();
      const edges = [];

      const addEdge = (a, b, colorHex, weight = 0.6) => {
        if (a === b || !present.has(a) || !present.has(b)) return;
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        if (seen.has(key)) return;
        seen.add(key);
        edges.push({
          a,
          b,
          color: new THREE.Color(colorHex),
          weight,
        });
      };

      // 1. Real NixNet inter-planetary fabric routes
      // LGMS shared live brain (whi <-> fleet)
      for (const h of ['larry', 'vic', 'gus', 'fnix', 'red', 'for']) addEdge(h, 'whi', '#A78BFA', 0.85);
      // Fleet dev & herdr cross-machine mesh
      for (const [a, b] of [
        ['vic', 'larry'],
        ['gus', 'larry'],
        ['fnix', 'larry'],
        ['vic', 'gus'],
        ['vic', 'fnix'],
        ['gus', 'fnix'],
      ]) {
        addEdge(a, b, '#38BDF8', 0.92);
      }
      // Local AI GPU Ollama inference mesh (ai <-> fleet & web)
      for (const h of ['larry', 'vic', 'gus', 'fnix', 'nixnet', 'nixnet-jupyter', 'nnm', 'graf']) {
        addEdge(h, 'ai', '#5EF2C0', 0.82);
      }
      // Forgejo private git mirror mesh (for <-> fleet & edge)
      for (const h of ['larry', 'vic', 'gus', 'fnix', 'red', 'nixnet']) addEdge(h, 'for', '#818CF8', 0.72);
      // Cloudflare public ingress & NixNet app fabric
      for (const [a, b] of [
        ['cf-tunnel', 'graf'],
        ['cf-tunnel', 'nixnet'],
        ['cf-tunnel', 'nnm'],
        ['cf-tunnel', 'ai'],
        ['nixnet', 'nixnet-jupyter'],
        ['nixnet', 'nnm'],
        ['nnm', 'graf'],
        ['red', 'nixnet'],
        ['red', 'vic'],
        ['red', 'larry'],
      ]) {
        addEdge(a, b, '#5EF2C0', 0.78);
      }
      // DNS (pihole) & audio/control (ears) fabric
      for (const h of ['vic', 'gus', 'fnix', 'larry', 'nixnet', 'red']) addEdge(h, 'pihole', '#38BDF8', 0.65);
      for (const h of ['larry', 'vic', 'gus', 'ai', 'graf']) addEdge(h, 'ears', '#5EF2C0', 0.62);

      // 2. Ensure every orbiting planet has rich cross-sphere matrix density (>= 5 peer links)
      const orbiters = [...this.planets.values()]
        .filter((p) => p.id !== 'hex')
        .sort((a, b) => a.latencyMs - b.latencyMs);
      const deg = new Map();
      for (const e of edges) {
        deg.set(e.a, (deg.get(e.a) || 0) + 1);
        deg.set(e.b, (deg.get(e.b) || 0) + 1);
      }
      const nCount = orbiters.length;
      for (let i = 0; i < nCount; i++) {
        const a = orbiters[i];
        const offsets = [1, 3, Math.floor(nCount / 2)];
        for (const off of offsets) {
          if ((deg.get(a.id) || 0) >= 6) break;
          const b = orbiters[(i + off) % nCount];
          if (a.id === b.id) continue;
          const col = a.node.tier === 'edge' || b.node.tier === 'edge' ? '#A78BFA' : '#5EF2C0';
          const before = edges.length;
          addEdge(a.id, b.id, col, 0.56);
          if (edges.length > before) {
            deg.set(a.id, (deg.get(a.id) || 0) + 1);
            deg.set(b.id, (deg.get(b.id) || 0) + 1);
          }
        }
      }

      this.matrixEdges = edges.slice(0, this.maxMatrixEdges);
    }

    _syncPackets() {
      const prevT = new Map();
      for (const old of this.packets) {
        if (old.key) prevT.set(old.key, old.t);
      }
      const next = [];
      const THREE = this.THREE;
      const pushPacket = (key, spec) => {
        spec.key = key;
        if (prevT.has(key)) spec.t = prevT.get(key);
        next.push(spec);
      };

      // 1. Peer-to-peer planet-to-planet matrix data streams (bidirectional!)
      for (const edge of this.matrixEdges) {
        const pa = this.planets.get(edge.a);
        const pb = this.planets.get(edge.b);
        if (!pa || !pb) continue;
        const pairBw = Math.max(pa.bwNorm || 0, pb.bwNorm || 0);
        const count = pairBw > 0.55 ? 3 : pairBw > 0.25 ? 2 : 1;
        for (let c = 0; c < count; c++) {
          const rev = c % 2 === 1;
          const from = rev ? edge.b : edge.a;
          const to = rev ? edge.a : edge.b;
          pushPacket(`m:${from}>${to}#${c}`, {
            from,
            to,
            kind: 'mesh',
            isMatrix: true,
            t: (Math.random() + c / count) % 1,
            speed: 0.16 + pairBw * 0.34 + ((c * 0.037) % 0.08),
            tailLen: 0.07 + pairBw * 0.07,
            color: edge.color.clone(),
            size: 6.2 + pairBw * 4.4,
          });
        }
      }

      // 2. Alloy telemetry curves (every world -> graf) & core mesh (every world <-> hex)
      for (const p of this.planets.values()) {
        if (p.id !== 'graf') {
          const count = p.id === 'hex' || p.bwNorm > 0.45 ? 2 : 1;
          for (let c = 0; c < count; c++) {
            pushPacket(`a:${p.id}>graf#${c}`, {
              from: p.id,
              to: 'graf',
              kind: 'alloy',
              isMatrix: false,
              t: (Math.random() + c * 0.5) % 1,
              speed: 0.24 + ((c * 0.055) % 0.14),
              tailLen: 0.08,
              color: new THREE.Color('#FF8A2B'),
              size: 7.4,
            });
          }
        }
        if (p.id !== 'hex') {
          const count = p.bwNorm > 0.5 ? 2 : 1;
          const col = new THREE.Color(
            p.node.tier === 'edge' ? '#A78BFA' : p.node.tier === 'workstation' ? '#38BDF8' : '#5EF2C0',
          );
          for (let c = 0; c < count; c++) {
            const rev = c % 2 === 1;
            const from = rev ? 'hex' : p.id;
            const to = rev ? p.id : 'hex';
            pushPacket(`c:${from}>${to}#${c}`, {
              from,
              to,
              kind: 'mesh',
              isMatrix: false,
              t: (Math.random() + c / count) % 1,
              speed: 0.2 + p.bwNorm * 0.38 + ((c * 0.041) % 0.08),
              tailLen: 0.085 + p.bwNorm * 0.06,
              color: col,
              size: 6.8 + p.bwNorm * 4.2,
            });
          }
        }
      }

      // 3. Live WAN packets streaming between UDR7 Warp-Gate and hex!
      for (let w = 0; w < 8; w++) {
        pushPacket(`w:gate>hex#${w}`, {
          from: '__unifi_gate__',
          to: 'hex',
          kind: 'mesh',
          isMatrix: false,
          t: w / 8,
          speed: 0.34 + (w % 2) * 0.12,
          tailLen: 0.095,
          color: new THREE.Color(w % 2 === 0 ? '#5EF2C0' : '#FF8A2B'),
          size: 8.6,
        });
      }
      this.packets = next.slice(0, this.maxPackets);
    }

    /**
     * Populates true network topology Internet streams:
     * 1) Planet <-> UniFi UDR7 Warp-Gate feeder packets (all planet Internet traffic goes THROUGH UDR7!)
     * 2) UniFi UDR7 ONLY -> Deep Outer Universe outward plume (amber outbound TX / cyan inbound RX)
     */
    _syncOutwardPackets() {
      const THREE = this.THREE;
      const prevT = new Map();
      for (const old of this.outwardPackets) {
        if (old.key) prevT.set(old.key, old.t);
      }
      const next = [];
      const wanTotalMbps = this.unifi && this.unifi.available ? this.unifi.wan.totalBps / 1e6 : 14;
      const wanRxMbps = this.unifi && this.unifi.available ? this.unifi.wan.rxBps / 1e6 : 10;
      const wanTxMbps = this.unifi && this.unifi.available ? this.unifi.wan.txBps / 1e6 : 4;
      const wanNorm = Math.min(1, Math.log10(Math.max(1, wanTotalMbps)) / 2.4);
      const rxBoost = Math.min(1, Math.log10(Math.max(0.5, wanRxMbps) * 2) / 2.4);
      const txBoost = Math.min(1, Math.log10(Math.max(0.5, wanTxMbps) * 2) / 2.4);

      // 1. SOLE Internet Gateway -> Outward Universe radial plume (UniFi UDR7 ONLY!)
      const udrRayCount = 52;
      const fanAngles = [0, -0.07, 0.07, -0.14, 0.14, -0.21, 0.21];
      for (let i = 0; i < udrRayCount; i++) {
        const outbound = i % 2 === 0;
        const key = `udr-space#${i}`;
        const fan = fanAngles[i % fanAngles.length];
        const fanY = ((((i * 7) % 5) - 2) / 2) * 0.13;
        const dirBoost = outbound ? txBoost : rxBoost;
        next.push({
          key,
          mode: 'space',
          outbound,
          reach: 460,
          fan,
          fanY,
          t: prevT.has(key) ? prevT.get(key) : (i / udrRayCount + Math.random() * 0.1) % 1,
          speed: 0.28 + dirBoost * 0.44 + ((i * 0.029) % 0.12),
          tailLen: 0.085 + dirBoost * 0.085,
          color: new THREE.Color(outbound ? '#FFB347' : '#38BDF8'),
          size: (outbound ? 8.6 : 8.2) + dirBoost * 4.2,
        });
      }

      // 2. All Planet Internet Traffic routing directly THROUGH the UniFi UDR7 Warp-Gate!
      const wanPeers = [...this.planets.values()].filter((p) => p.id !== 'hex');
      for (const p of wanPeers) {
        const isPrimaryWan =
          p.id === 'cf-tunnel' ||
          p.id === 'nixnet' ||
          p.id === 'whi' ||
          p.id === 'for' ||
          p.id === 'red' ||
          p.id === 'pihole' ||
          p.node.tier === 'workstation' ||
          p.id === 'larry';
        const cnt = p.id === 'cf-tunnel' || p.id === 'vic' || p.id === 'fnix' || p.id === 'larry'
          ? 6
          : isPrimaryWan
            ? 4
            : 2;
        for (let c = 0; c < cnt; c++) {
          const outbound = c % 2 === 0; // outbound: planet -> UDR7; inbound: UDR7 -> planet
          const key = `feeder:${p.id}#${c}`;
          next.push({
            key,
            mode: 'feeder',
            hostId: p.id,
            outbound,
            t: prevT.has(key) ? prevT.get(key) : (c / cnt + Math.random() * 0.15) % 1,
            speed: 0.24 + (p.bwNorm || 0) * 0.34 + wanNorm * 0.16 + ((c * 0.031) % 0.09),
            tailLen: 0.075 + (p.bwNorm || 0) * 0.06,
            color: new THREE.Color(outbound ? '#FFB347' : '#38BDF8'),
            size: 6.4 + (p.bwNorm || 0) * 3.8,
          });
        }
      }

      this.outwardPackets = next.slice(0, this.maxOutwardPackets);
    }

    _syncHudBadges() {
      const camBadge = document.getElementById('topo-cam-status');
      const autoBtn = document.getElementById('topo-auto-btn');
      const bwBadge = document.getElementById('topo-topbw-badge');
      const solarEl = document.getElementById('topo-stat-solar');
      const gateEl = document.getElementById('topo-stat-gate');
      const speedEl = document.getElementById('topo-stat-speed');
      const spanEl = document.getElementById('topo-stat-span');

      const modeTag = this.layoutMode === 'sphere' ? '3D SPHERE' : 'GALAXY';
      if (camBadge) {
        if (!this.cam.autoPilot) camBadge.textContent = `CAM PAUSED · ${modeTag}`;
        else if (this.cam.preset === 'director') camBadge.textContent = `DIRECTOR · ${this.directorShotLabel}`;
        else if (this.cam.preset === 'warpgate') camBadge.textContent = 'WEBGL 3D · UNIFI UDR7 WARP-GATE';
        else if (this.followTopBw && this.topBwNode) camBadge.textContent = `WEBGL 3D · TRACKING ${this.topBwNode.id.toUpperCase()}`;
        else camBadge.textContent = `WEBGL ${modeTag} · ${this.cam.preset === 'orbit' ? 'FLYING' : this.cam.preset.toUpperCase()}`;
      }
      if (autoBtn) {
        autoBtn.classList.toggle('active', this.cam.autoPilot);
        autoBtn.textContent = this.cam.autoPilot ? 'Auto-Cam: ON' : 'Auto-Cam: OFF';
      }
      if (bwBadge && this.topBwNode && window.GrafCharts) {
        const rate = window.GrafCharts.fmtBytesRate(this._nodeBandwidth(this.topBwNode), true);
        bwBadge.textContent = `LARGEST PLANET: ${this.topBwNode.id} · ${rate}`;
      }
      if (solarEl) {
        solarEl.textContent = `SOLAR CORE: ${Math.round(this.hexPowerW)}W · ${Math.round(this.hexGpuTempC)}°C`;
      }
      if (gateEl && window.GrafCharts) {
        if (this.unifi && this.unifi.available) {
          gateEl.textContent = `UDR7 WAN GATE: ${window.GrafCharts.fmtBytesRate(this.unifi.wan.totalBps, true)} · LAN ${window.GrafCharts.fmtBytesRate(this.unifi.lan.totalBps, true)}`;
        } else {
          gateEl.textContent = 'UDR7 WAN GATE: 2.5 GbE LIVE';
        }
      }
      if (speedEl && this.topCpuNode) {
        speedEl.textContent = `FASTEST ORBIT: ${this.topCpuNode.id} · ${Math.round(this.topCpuNode.cpuPct || 0)}% CPU`;
      }
      if (spanEl) {
        const orbiters = [...this.planets.values()].filter((p) => p.id !== 'hex' && Number.isFinite(p.latencyMs));
        if (orbiters.length) {
          orbiters.sort((a, b) => a.latencyMs - b.latencyMs);
          const fast = orbiters[0];
          const far = orbiters[orbiters.length - 1];
          spanEl.textContent = `RTT SPAN: ${fast.id} ${this._fmtLatency(fast.latencyMs)} -> ${far.id} ${this._fmtLatency(far.latencyMs)}`;
        }
      }
    }

    /* ========================================================================
       PLANET HOVER TOOLTIP & CLICK-TO-INSPECT (ZERO MOUSE CAMERA HIJACKING)
       ======================================================================== */

    _hitTest(clientX, clientY, isTouch = false) {
      if (!this.webglReady) return null;
      const rect = this.canvas.getBoundingClientRect();
      const mx = clientX - rect.left;
      const my = clientY - rect.top;

      this.pointerNdc.x = (mx / rect.width) * 2 - 1;
      this.pointerNdc.y = -(my / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);

      const meshes = [];
      for (const p of this.planets.values()) {
        if (this._isPlanetVisible(p) && p.mesh) meshes.push(p.mesh);
      }
      if (this.warpGate) {
        meshes.push(this.warpGate.outerRing, this.warpGate.portalDisc);
      }
      const hits = this.raycaster.intersectObjects(meshes, false);
      if (hits.length > 0 && hits[0].object?.userData?.hostId) {
        const hid = hits[0].object.userData.hostId;
        if (hid === '__unifi_gate__') return { id: '__unifi_gate__', isWarpGate: true };
        const p = this.planets.get(hid);
        return p ? p.node : null;
      }

      const pad = isTouch ? 24 : 11;
      const sorted = [...this.projectedHud].sort((a, b) => a.dist - b.dist);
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

    _bindEvents() {
      window.addEventListener('resize', () => this._resize());

      this.canvas.addEventListener('mousemove', (ev) => {
        const rect = this.canvas.getBoundingClientRect();
        const mx = ev.clientX - rect.left;
        const my = ev.clientY - rect.top;
        if (mx < 0 || my < 0 || mx > rect.width || my > rect.height) return;
        const hit = this._hitTest(ev.clientX, ev.clientY, false);
        this.hoveredId = hit ? hit.id : null;
        this.canvas.style.cursor = hit ? 'pointer' : 'default';
        this._renderTooltip(hit, mx, my);
      });

      this.canvas.addEventListener('mouseleave', () => {
        this.hoveredId = null;
        this.canvas.style.cursor = 'default';
        this.tooltip.classList.add('hidden');
      });

      this.canvas.addEventListener('click', (ev) => {
        const hit = this._hitTest(ev.clientX, ev.clientY, this.w < 640);
        if (!hit) return;
        if (hit.isWarpGate) {
          if (this.isFullscreen()) this.exitFullscreen();
          document.getElementById('unifi-gateway')?.scrollIntoView({ behavior: 'smooth' });
          return;
        }
        if (this.onSelectHost) {
          this.onSelectHost(hit.id);
        }
      });
    }

    _resize() {
      const parent = this.canvas.parentElement || this.canvas;
      const rect = parent.getBoundingClientRect();
      /* NIXFRED v10 BEGIN: GL and HUD get separate pixel ratios. The HUD (labels) stays crisp at up to 2x,
         the WebGL buffer is capped lower on phones and tablets and steps down further under the quality guard. */
      const dev = window.devicePixelRatio || 1;
      const vw = window.innerWidth || this.w;
      const glBase = Math.min(dev, NIX_LITE ? 1.25 : vw < 1100 ? 1.5 : 2);
      const lvl = this._nixLevel || 0;
      const dpr = Math.max(lvl >= 3 ? 0.65 : 1, glBase * (this.qualityScale || 1));
      const hudDpr = Math.min(dev, 2);
      this._glDpr = dpr;
      this._hudDpr = hudDpr;
      /* NIXFRED v10 END */
      this.w = Math.max(320, rect.width);
      this.h = Math.max(420, rect.height);

      if (this.webglReady) {
        this.renderer.setPixelRatio(dpr);
        this.renderer.setSize(this.w, this.h, false);
        this.camera.aspect = this.w / this.h;
        /* NIXFRED v10 BEGIN: per-breakpoint framing.
           stacked (phones, portrait tablets): the stage sits above the copy, system centered.
           desktop (>1100px): graf's framing, hex a touch right of center (~57% of width).
           landscape tablets (overlay layout): center the system in the free space right of the headline and
           pull the camera back just enough to fit it there. */
        let fx = 0.5;
        let mul = 1;
        const stacked = window.getComputedStyle(parent).position === 'relative';
        this._copyRect = null;
        if (!stacked) {
          const copy = document.querySelector('.hero-copy');
          if (copy) {
            const cr = copy.getBoundingClientRect();
            this._copyRect = { l: cr.left - rect.left, r: cr.right - rect.left, t: cr.top - rect.top, b: cr.bottom - rect.top };
          }
          if (this.w > 1100 || !this._copyRect) {
            fx = 0.57;
          } else {
            const free = Math.max(160, this.w - this._copyRect.r - 14);
            fx = Math.min(0.8, Math.max(0.57, (this._copyRect.r + free / 2) / this.w));
            mul = Math.min(1.8, Math.max(1, (760 * this.h) / (696 * Math.min(free * 0.95, this.h * 0.9))));
          }
        }
        this._frameMul = mul;
        if (fx !== 0.5) {
          this.camera.setViewOffset(this.w, this.h, this.w * (0.5 - fx), 0, this.w, this.h);
        } else if (this.camera.clearViewOffset) {
          this.camera.clearViewOffset();
        }
        /* NIXFRED v10 END */
        this.camera.updateProjectionMatrix();
        this._nixSizeSkyRT(); // NIXFRED v10
      }
      if (this.hudCanvas && this.hudCtx) {
        this.hudCanvas.width = Math.floor(this.w * hudDpr);
        this.hudCanvas.height = Math.floor(this.h * hudDpr);
        this.hudCtx.setTransform(hudDpr, 0, 0, hudDpr, 0, 0);
      }
      if (this.cam.preset === 'orbit' || this.cam.preset === 'director') {
        this.cam.targetDist = this._defaultDist();
      }
    }

    _renderTooltip(node, mx, my) {
      if (!this.tooltip) return;
      if (!node) {
        this.tooltip.classList.add('hidden');
        return;
      }
      this.tooltip.classList.remove('hidden');
      this.tooltip.innerHTML = '';

      if (node.isWarpGate) {
        const u = this.unifi;
        const h4 = document.createElement('h4');
        const nameSpan = document.createElement('span');
        nameSpan.textContent = u?.gateway?.model || 'UniFi Dream Router 7';
        const badge = document.createElement('span');
        badge.className = 'tier-tag core';
        badge.textContent = '2.5G WARP-GATE';
        h4.appendChild(nameSpan);
        h4.appendChild(badge);
        this.tooltip.appendChild(h4);

        const role = document.createElement('div');
        role.className = 'tt-role';
        role.textContent = 'Internet WAN + Wired & Wi-Fi 7 LAN Gateway';
        this.tooltip.appendChild(role);

        if (u && u.available && window.GrafCharts) {
          const grid = document.createElement('div');
          grid.className = 'tt-grid';
          for (const [k, v] of [
            ['WAN DOWN', window.GrafCharts.fmtBytesRate(u.wan.rxBps, true)],
            ['WAN UP', window.GrafCharts.fmtBytesRate(u.wan.txBps, true)],
            ['LAN FABRIC', window.GrafCharts.fmtBytesRate(u.lan.totalBps, true)],
            ['CLIENTS', `${u.lan.totalClients} (${u.lan.wiredClients}W/${u.lan.wirelessClients}WF)`],
          ]) {
            const cell = document.createElement('div');
            cell.textContent = `${k}: ${v}`;
            grid.appendChild(cell);
          }
          this.tooltip.appendChild(grid);
        }

        const cta = document.createElement('div');
        cta.className = 'tt-cta';
        cta.textContent = 'UniFi Dream Router 7 warp-gate';
        this.tooltip.appendChild(cta);
      } else {
        const bw = window.GrafCharts.fmtBytesRate(this._nodeBandwidth(node), true);
        const latTxt =
          node.id === 'hex'
            ? '0 ms (Origin)'
            : `${this._fmtLatency(node.latencyMs)} (${node.latencySource === 'icmp' ? 'ICMP' : 'Bridge'})`;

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
        const pObj = this.planets.get(node.id);
        const spdTxt =
          node.id === 'hex'
            ? `${node.cpuPct.toFixed(1)}% CPU (Core)`
            : `${node.cpuPct.toFixed(1)}% CPU (${(pObj?.linearSpeed || 0).toFixed(0)} u/s)`;
        for (const [k, v] of [
          ['SIZE · BW', bw],
          ['DIST · RTT', latTxt],
          ['SPEED · CPU', spdTxt],
          ['RAM', `${node.ramPct.toFixed(1)}% (${node.ramTotalGb}G)`],
        ]) {
          const cell = document.createElement('div');
          cell.textContent = `${k}: ${v}`;
          grid.appendChild(cell);
        }
        this.tooltip.appendChild(grid);

        const cta = document.createElement('div');
        cta.className = 'tt-cta';
        cta.textContent = 'See the fleet roster below';
        this.tooltip.appendChild(cta);
      }

      const tx = mx + 290 > this.w ? Math.max(12, mx - 270) : mx + 18;
      const ty = my + 165 > this.h ? Math.max(12, my - 150) : my + 12;
      this.tooltip.style.left = `${tx}px`;
      this.tooltip.style.top = `${ty}px`;
    }

    /* ========================================================================
       60FPS WEBGL SIMULATION + VOLUMETRIC PLASMA CONDUITS + DIRECTOR CAMERA
       ======================================================================== */

    /* NIXFRED v10 BEGIN: quality guard with recovery.
       Four levels. 0 = full scene for this device. 1 = half-res sky dome, at most 3 nebula curtains.
       2 = no curtains, lower pixel ratio. 3 = lowest pixel ratio. Windows are 2 s of frames; slow windows step
       down at once, and three fast windows in a row step back up (unless the step up itself made frames slow again). */
    _perfWatch(rawMs) {
      if (!(rawMs > 0) || rawMs > 1500) return;
      const w = this._pw || (this._pw = { skipMs: 1500, ms: 0, n: 0, sum: 0, steps: 0, good: 0, upped: false, noUp: false });
      if (w.skipMs > 0) { w.skipMs -= rawMs; return; }
      w.n++; w.sum += rawMs; w.ms += rawMs;
      if (w.ms < 2000 || w.n < 6) return;
      const avg = w.sum / w.n;
      w.n = 0; w.sum = 0; w.ms = 0;
      if (avg > 40 && w.steps < 3) {
        if (w.upped) w.noUp = true;
        w.steps++; w.good = 0; w.skipMs = 1200;
        this._nixApplyLevel(w.steps);
      } else if (avg < 22 && w.steps > 0 && !w.noUp) {
        if (++w.good >= 3) { w.steps--; w.good = 0; w.upped = true; w.skipMs = 1200; this._nixApplyLevel(w.steps); }
      } else {
        w.good = 0;
      }
    }

    _nixApplyLevel(lvl) {
      this._nixLevel = lvl;
      const base = this._nixCloudBase || 0;
      const keep = lvl === 0 ? base : lvl === 1 ? Math.min(3, base) : 0;
      (this.nebulaClouds || []).forEach((nc, i) => { nc.mesh.visible = i < keep; });
      this.qualityScale = [1, 0.85, 0.7, 0.55][lvl];
      this._nixSkyRT(lvl >= 1 || NIX_LITE);
      this._resize();
    }
    /* NIXFRED v10 END */

    _loop(now) {
      const rawMs = now - this.lastTime;
      const dt = Math.min(0.05, Math.max(0.001, rawMs / 1000));
      this.lastTime = now;

      if (!document.hidden && this.webglReady && this.inViewport) {
        this._perfWatch(rawMs);
        this._step(dt, now);
        /* NIXFRED v10 BEGIN */
        if (this._skyOn) {
          this.renderer.setRenderTarget(this._skyRT);
          this.renderer.clear();
          this.renderer.render(this._skyScene, this.camera);
          this.renderer.setRenderTarget(null);
        }
        /* NIXFRED v10 END */
        this.renderer.render(this.scene, this.camera);
        this._drawHudOverlay(now);
      }
      this.raf = requestAnimationFrame((t) => this._loop(t));
    }

    _orbitPosition3D(r, angle, inc, nodeYaw, targetVec) {
      const lx = Math.cos(angle) * r;
      const lz = Math.sin(angle) * r;
      const ci = Math.cos(inc);
      const si = Math.sin(inc);
      const y1 = -lz * si;
      const z1 = lz * ci;
      const cy = Math.cos(nodeYaw);
      const sy = Math.sin(nodeYaw);
      targetVec.set(lx * cy + z1 * sy, y1, -lx * sy + z1 * cy);
      return targetVec;
    }

    _updatePlasmaRibbon(mesh, p0, ctrl, p1, halfWidth) {
      const posAttr = mesh.geometry.attributes.position;
      const segs = posAttr.count / 2 - 1;
      const camPos = this.camera.position;

      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const inv = 1 - t;
        const px = inv * inv * p0.x + 2 * inv * t * ctrl.x + t * t * p1.x;
        const py = inv * inv * p0.y + 2 * inv * t * ctrl.y + t * t * p1.y;
        const pz = inv * inv * p0.z + 2 * inv * t * ctrl.z + t * t * p1.z;

        // Tangent along Bezier
        const tx = 2 * inv * (ctrl.x - p0.x) + 2 * t * (p1.x - ctrl.x);
        const ty = 2 * inv * (ctrl.y - p0.y) + 2 * t * (p1.y - ctrl.y);
        const tz = 2 * inv * (ctrl.z - p0.z) + 2 * t * (p1.z - ctrl.z);

        // View vector -> cross(tangent, view) gives camera-facing ribbon normal!
        const vx = camPos.x - px;
        const vy = camPos.y - py;
        const vz = camPos.z - pz;
        let sx = ty * vz - tz * vy;
        let sy = tz * vx - tx * vz;
        let sz = tx * vy - ty * vx;
        const slen = Math.hypot(sx, sy, sz) || 1;
        const w = halfWidth * (0.45 + 0.55 * Math.sin(t * Math.PI));
        sx = (sx / slen) * w;
        sy = (sy / slen) * w;
        sz = (sz / slen) * w;

        posAttr.setXYZ(i * 2, px + sx, py + sy, pz + sz);
        posAttr.setXYZ(i * 2 + 1, px - sx, py - sy, pz - sz);
      }
      posAttr.needsUpdate = true;
    }

    _step(dt, now) {
      if (!this.orbitsPaused) {
        this.simTime += dt;
      }
      const sec = now * 0.001;
      if (this.starUniforms) this.starUniforms.uTime.value = sec;
      if (this.nebulaSkyUniforms) this.nebulaSkyUniforms.uTime.value = sec;
      if (this.nebulaSkyDome) this.nebulaSkyDome.rotation.y += dt * 0.003;
      if (this.nebulaClouds) {
        for (const nc of this.nebulaClouds) {
          nc.uniforms.uTime.value = sec;
          nc.mesh.lookAt(this.camera.position);
        }
      }

      // 1. Animate hex Dyson Fusion Core, solar prominences, coronal god-rays & sentinel moons
      const powerNorm = Math.max(0.15, Math.min(1, this.hexPowerW / 170));
      if (this.hexRig) {
        this.sunUniforms.uTime.value = sec;
        this.sunUniforms.uPower.value += (powerNorm - this.sunUniforms.uPower.value) * Math.min(1, dt * 3);
        this.coronaRayUniforms.uTime.value = sec;
        this.coronaRayUniforms.uPower.value = this.sunUniforms.uPower.value;

        const hexPlanet = this.planets.get('hex');
        const hexCpuNorm = hexPlanet?.cpuNorm || 0.25;
        const sunBreath = 1 + Math.sin(now * 0.0032) * 0.03 + powerNorm * 0.1;
        this.hexRig.sunMesh.scale.setScalar(sunBreath);
        this.hexRig.sunMesh.rotation.y += dt * (0.08 + hexCpuNorm * 0.45);
        this.hexRig.coronaMesh.scale.setScalar(sunBreath * (1.03 + Math.sin(now * 0.0045) * 0.04));
        this.hexRig.rayPlane.lookAt(this.camera.position);
        const rayScale = 1 + powerNorm * 0.25 + Math.sin(now * 0.0025) * 0.05;
        this.hexRig.rayPlane.scale.setScalar(rayScale);

        for (const pr of this.hexRig.prominences) {
          pr.uniforms.uTime.value = sec;
          pr.uniforms.uSpeed.value = pr.baseSpeed * (0.85 + powerNorm * 0.85);
          pr.uniforms.uOpacity.value = 0.65 + powerNorm * 0.35;
          pr.mesh.rotation.y += dt * 0.07;
        }

        this.hexRig.gyro1.rotation.z += dt * 0.24;
        this.hexRig.gyro1.rotation.y += dt * 0.15;
        this.hexRig.gyro2.rotation.x -= dt * 0.19;
        this.hexRig.gyro2.rotation.z -= dt * 0.13;
        this.sunLight.intensity = 11.0 + powerNorm * 3.5;

        for (const m of this.hexRig.hexMoons) {
          if (!this.orbitsPaused) m.angle += m.speed * dt;
          m.mesh.position.set(
            Math.cos(m.angle) * m.dist,
            Math.sin(m.angle) * m.dist * Math.sin(m.tilt),
            Math.sin(m.angle) * m.dist * Math.cos(m.tilt),
          );
        }
      }

      // 2. Animate UniFi Dream Router 7 (UDR7) Hyperspace Warp-Gate!
      if (this.warpGate) {
        const wanMbps = this.unifi && this.unifi.available ? this.unifi.wan.totalBps / 1e6 : 12;
        const wanNorm = Math.min(1, Math.log10(Math.max(1, wanMbps)) / 2.6);
        this.portalUniforms.uTime.value = sec;
        this.portalUniforms.uFlow.value = wanNorm;
        this.wanConduitUniforms.uTime.value = sec;
        this.wanConduitUniforms.uSpeed.value = 2.4 + wanNorm * 5.2;
        this.wanConduitUniforms.uOpacity.value = 0.42 + wanNorm * 0.48;
        this.warpGate.outerRing.rotation.z += dt * (0.35 + wanNorm * 0.9);
        this.warpGate.innerRing.rotation.z -= dt * (0.55 + wanNorm * 1.25);
        this.warpGate.accentRing.rotation.y += dt * 0.42;
      }

      // 3. Cosmic starfield, rotating data-dust belt & shooting meteors
      if (this.starField) this.starField.rotation.y += dt * 0.008;
      if (this.dustBelt) {
        this.dustBelt.rotation.y -= dt * 0.022;
        this.dustBelt.rotation.x = Math.sin(sec * 0.08) * 0.14;
      }
      for (const met of this.meteors) {
        met.age += dt;
        if (met.age < 0) {
          met.mat.uniforms.uOpacity.value = 0;
          continue;
        }
        if (met.age > met.dur) {
          met.mat.uniforms.uOpacity.value = 0;
          this._resetMeteor(met, false);
          continue;
        }
        const frac = met.age / met.dur;
        const travel = frac * met.travel;
        const hx = met.start.x + met.dir.x * travel;
        const hy = met.start.y + met.dir.y * travel;
        const hz = met.start.z + met.dir.z * travel;
        const attr = met.line.geometry.attributes.position;
        for (let k = 0; k <= met.segs; k++) {
          const back = (1 - k / met.segs) * met.len;
          attr.setXYZ(k, hx - met.dir.x * back, hy - met.dir.y * back, hz - met.dir.z * back);
        }
        attr.needsUpdate = true;

        let fade = Math.sin(frac * Math.PI);
        fade = fade * fade * 0.55;
        // Keep streaks in the deep background and off the left headline column.
        if (this.camera) {
          const hp = this._tmpVec.set(hx, hy, hz);
          const camDist = hp.distanceTo(this.camera.position);
          const originDist = this.camera.position.length();
          if (camDist < originDist * 0.92) fade *= 0.15;
          hp.project(this.camera);
          const sx = (hp.x * 0.5 + 0.5) * this.w;
          if (sx < this.w * 0.40) fade *= 0.08;
        }
        met.mat.uniforms.uOpacity.value = fade;
      }

      // 4. Identify top 3 highest-bandwidth planets for live volumetric 3D plasma conduits
      const topConduitIds = new Set(['graf']);
      const byBw = [...this.planets.values()]
        .filter((p) => p.id !== 'hex')
        .sort((a, b) => b.bw - a.bw);
      for (const p of byBw.slice(0, 3)) topConduitIds.add(p.id);

      const grafPlanet = this.planets.get('graf');
      const topId = this.topBwNode ? this.topBwNode.id : null;

      for (const p of this.planets.values()) {
        if (p.id === 'hex') continue;

        p.size += (p.targetSize - p.size) * Math.min(1, dt * 3.6);
        p.orbitR += (p.targetOrbitR - p.orbitR) * Math.min(1, dt * 2.4);
        p.inc += (p.targetInc - p.inc) * Math.min(1, dt * 3.2);
        p.speed += ((p.targetSpeed ?? p.speed) - p.speed) * Math.min(1, dt * 2.6);
        p.spinSpeed += ((p.targetSpinSpeed ?? p.spinSpeed) - p.spinSpeed) * Math.min(1, dt * 2.8);
        p.cpuNorm += ((p.targetCpuNorm ?? p.cpuNorm ?? 0) - (p.cpuNorm ?? 0)) * Math.min(1, dt * 2.6);

        if (!this.orbitsPaused) {
          p.angle = (p.angle + p.speed * dt) % (Math.PI * 2);
          p.mesh.rotation.y += p.spinSpeed * dt;
          if (p.cloudMesh) p.cloudMesh.rotation.y += p.spinSpeed * 1.45 * dt;
        }

        this._orbitPosition3D(p.orbitR, p.angle, p.inc, p.nodeYaw, p.pos);
        p.group.position.copy(p.pos);

        // Gentle breathing on the simulation clock. The old wall-clock pulse
        // (up to ~1.8 Hz and ~11% scale on high-bandwidth worlds) read as jitter.
        const pulseSpeed = 0.42 + p.bwNorm * 0.16;
        const pulseAmp = 0.008 + p.bwNorm * 0.010;
        const pulse = 1 + Math.sin(this.simTime * pulseSpeed + p.orbitR * 0.08) * pulseAmp;
        const hovered = this.hoveredId === p.id;
        p.group.scale.setScalar(p.size * pulse * (hovered ? 1.12 : 1));
        p.atmosMat.uniforms.uIntensity.value = (hovered ? 1.3 : 0.72) + p.bwNorm * 0.6;

        if (p.bwNorm > 0.32 || p.id === topId) {
          const cyc = ((now * (0.0005 + p.bwNorm * 0.00065) + p.orbitR * 0.02) % 1);
          p.pulseRing.scale.setScalar(1.0 + cyc * (1.25 + p.bwNorm * 0.75));
          p.pulseRing.lookAt(this.camera.position);
          p.pulseRingMat.opacity = (1 - cyc) * (p.id === topId ? 0.65 : 0.42);
        } else {
          p.pulseRingMat.opacity = 0;
        }

        if (p.moons && p.moons.length) {
          for (const m of p.moons) {
            if (!this.orbitsPaused) m.angle += m.speed * (0.7 + (p.cpuNorm || 0) * 1.1) * dt;
            m.mesh.position.set(
              Math.cos(m.angle) * m.dist,
              Math.sin(m.angle) * m.dist * Math.sin(m.tilt),
              Math.sin(m.angle) * m.dist * Math.cos(m.tilt),
            );
          }
        }

        p.orbitLine.scale.setScalar(p.orbitR);
        p.orbitLine.rotation.order = 'YXZ';
        p.orbitLine.rotation.set(p.inc, p.nodeYaw, 0);
        p.orbitMat.opacity = hovered ? 0.58 : p.id === topId ? 0.28 : 0.13;

        if (!this.orbitsPaused || p.trail.length === 0) {
          const activeTrailLen = Math.max(10, Math.min(44, p.targetTrailPts || 20));
          p.trail.push(p.pos.clone());
          while (p.trail.length > activeTrailLen) p.trail.shift();
          const attr = p.trailLine.geometry.attributes.position;
          const offset = 44 - p.trail.length;
          for (let i = 0; i < 44; i++) {
            const pt = i < offset ? p.trail[0] || p.pos : p.trail[i - offset] || p.pos;
            attr.setXYZ(i, pt.x, pt.y, pt.z);
          }
          attr.needsUpdate = true;
          p.trailMat.opacity = 0.28 + (p.cpuNorm || 0) * 0.62;
        }

        if (p.meshBeam) {
          const attr = p.meshBeam.geometry.attributes.position;
          attr.setXYZ(0, 0, 0, 0);
          attr.setXYZ(1, p.pos.x, p.pos.y, p.pos.z);
          attr.needsUpdate = true;
          p.meshBeamMat.opacity = hovered || p.bwNorm > 0.45 ? 0.26 + p.bwNorm * 0.28 : 0.14;
        }

        // Dynamic volumetric 3D GLSL plasma energy conduit on top-bandwidth worlds & graf!
        if (p.plasmaConduit) {
          const activeConduit = (topConduitIds.has(p.id) || hovered) && this._isPlanetVisible(p) && this.flowFilter !== 'alloy';
          if (activeConduit) {
            p.conduitUniforms.uTime.value = sec;
            p.conduitUniforms.uSpeed.value = 2.6 + p.bwNorm * 4.5;
            p.conduitUniforms.uOpacity.value = hovered ? 0.85 : p.id === topId ? 0.68 : 0.42;
            this._tmpMid.copy(p.pos).multiplyScalar(0.5);
            this._tmpMid.y += 28;
            this._updatePlasmaRibbon(p.plasmaConduit, p.pos, this._tmpMid, this.hexRig.group.position, hovered || p.id === topId ? 1.85 : 1.15);
          } else {
            p.conduitUniforms.uOpacity.value = 0;
          }
        }
      }

      // 5. Arched Alloy telemetry curves -> graf
      if (grafPlanet) {
        const gPos = grafPlanet.pos;
        for (const p of this.planets.values()) {
          if (!p.alloyArc) continue;
          const attr = p.alloyArc.geometry.attributes.position;
          const segs = 20;
          const mx = (p.pos.x + gPos.x) * 0.5;
          const my = (p.pos.y + gPos.y) * 0.5 + 34;
          const mz = (p.pos.z + gPos.z) * 0.5;
          for (let i = 0; i <= segs; i++) {
            const t = i / segs;
            const inv = 1 - t;
            attr.setXYZ(
              i,
              inv * inv * p.pos.x + 2 * inv * t * mx + t * t * gPos.x,
              inv * inv * p.pos.y + 2 * inv * t * my + t * t * gPos.y,
              inv * inv * p.pos.z + 2 * inv * t * mz + t * t * gPos.z,
            );
          }
          attr.needsUpdate = true;
          const hot = this.hoveredId === p.id || this.hoveredId === 'graf';
          p.alloyArcMat.opacity = hot ? 0.56 : 0.16;
        }
      }

      // 5b. Full 3D Inter-Planetary WireGuard Mesh Matrix (planet <-> planet filaments)
      if (this.peerMatrixLines) {
        const showMatrix = this.flowFilter === 'both' || this.flowFilter === 'mesh';
        this.peerMatrixLines.visible = showMatrix;
        if (showMatrix) {
          const posAttr = this.peerMatrixLines.geometry.attributes.position;
          const colAttr = this.peerMatrixLines.geometry.attributes.color;
          let segIdx = 0;
          const hasHover = Boolean(this.hoveredId && this.hoveredId !== '__unifi_gate__');

          for (let ei = 0; ei < this.matrixEdges.length; ei++) {
            const edge = this.matrixEdges[ei];
            const pa = this.planets.get(edge.a);
            const pb = this.planets.get(edge.b);
            if (!pa || !pb || !this._isPlanetVisible(pa) || !this._isPlanetVisible(pb)) continue;

            const isHot = hasHover && (this.hoveredId === edge.a || this.hoveredId === edge.b);
            const pairBw = Math.max(pa.bwNorm || 0, pb.bwNorm || 0);
            const pulse = 0.8 + 0.2 * Math.sin(sec * 1.5 + ei * 0.73);
            const intensity = isHot
              ? 1.0
              : hasHover
                ? 0.14
                : (0.26 + pairBw * 0.42) * edge.weight * pulse;

            const v0 = segIdx * 2;
            const v1 = v0 + 1;
            posAttr.setXYZ(v0, pa.pos.x, pa.pos.y, pa.pos.z);
            posAttr.setXYZ(v1, pb.pos.x, pb.pos.y, pb.pos.z);

            const r = Math.min(1, edge.color.r * intensity);
            const g = Math.min(1, edge.color.g * intensity);
            const b = Math.min(1, edge.color.b * intensity);
            colAttr.setXYZ(v0, r, g, b);
            colAttr.setXYZ(v1, r, g, b);
            segIdx++;
          }
          this.peerMatrixLines.geometry.setDrawRange(0, segIdx * 2);
          posAttr.needsUpdate = true;
          colAttr.needsUpdate = true;
        }
      }

      // 6. Luminous 3D energy packets + laser tracer streaks flying across the full planet-to-planet matrix
      if (this.packetPoints && this.packetStreaks) {
        const posAttr = this.packetPoints.geometry.attributes.position;
        const colAttr = this.packetPoints.geometry.attributes.aColor;
        const sizeAttr = this.packetPoints.geometry.attributes.aSize;
        const stPosAttr = this.packetStreaks.geometry.attributes.position;
        const stColAttr = this.packetStreaks.geometry.attributes.color;
        let idx = 0;

        const evalPacketPos = (pk, aPos, bPos, tVal, out) => {
          if (pk.kind === 'alloy' || pk.from === '__unifi_gate__') {
            const mx = (aPos.x + bPos.x) * 0.5;
            const my = (aPos.y + bPos.y) * 0.5 + (pk.from === '__unifi_gate__' ? 52 : 34);
            const mz = (aPos.z + bPos.z) * 0.5 + (pk.from === '__unifi_gate__' ? -28 : 0);
            const inv = 1 - tVal;
            out.x = inv * inv * aPos.x + 2 * inv * tVal * mx + tVal * tVal * bPos.x;
            out.y = inv * inv * aPos.y + 2 * inv * tVal * my + tVal * tVal * bPos.y;
            out.z = inv * inv * aPos.z + 2 * inv * tVal * mz + tVal * tVal * bPos.z;
          } else {
            out.x = aPos.x + (bPos.x - aPos.x) * tVal;
            out.y = aPos.y + (bPos.y - aPos.y) * tVal;
            out.z = aPos.z + (bPos.z - aPos.z) * tVal;
          }
        };

        const headPt = { x: 0, y: 0, z: 0 };
        const tailPt = { x: 0, y: 0, z: 0 };

        for (const pk of this.packets) {
          if (this.flowFilter !== 'both' && pk.kind !== this.flowFilter) continue;
          const aPos = pk.from === '__unifi_gate__' ? this.warpGate?.pos : this.planets.get(pk.from)?.pos;
          const bPos = this.planets.get(pk.to)?.pos;
          if (!aPos || !bPos) continue;
          if (pk.from !== '__unifi_gate__' && !this._isPlanetVisible(this.planets.get(pk.from))) continue;
          if (!this._isPlanetVisible(this.planets.get(pk.to))) continue;

          // Keep live telemetry packets flowing across the matrix even when orbits are frozen!
          pk.t = (pk.t + pk.speed * dt) % 1;
          const tailT = Math.max(0, pk.t - (pk.tailLen || 0.08));
          evalPacketPos(pk, aPos, bPos, pk.t, headPt);
          evalPacketPos(pk, aPos, bPos, tailT, tailPt);

          posAttr.setXYZ(idx, headPt.x, headPt.y, headPt.z);
          colAttr.setXYZ(idx, pk.color.r, pk.color.g, pk.color.b);
          sizeAttr.setX(idx, pk.size);

          const sv0 = idx * 2;
          const sv1 = sv0 + 1;
          stPosAttr.setXYZ(sv0, tailPt.x, tailPt.y, tailPt.z);
          stPosAttr.setXYZ(sv1, headPt.x, headPt.y, headPt.z);
          stColAttr.setXYZ(sv0, pk.color.r * 0.08, pk.color.g * 0.08, pk.color.b * 0.08);
          stColAttr.setXYZ(
            sv1,
            Math.min(1, pk.color.r * 0.7 + 0.35),
            Math.min(1, pk.color.g * 0.7 + 0.35),
            Math.min(1, pk.color.b * 0.7 + 0.35),
          );
          idx++;
        }
        for (let i = idx; i < this.maxPackets; i++) sizeAttr.setX(i, 0);
        this.packetStreaks.geometry.setDrawRange(0, idx * 2);
        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
        sizeAttr.needsUpdate = true;
        stPosAttr.needsUpdate = true;
        stColAttr.needsUpdate = true;
      }

      // 6b. True Network Topology WAN Routing: ALL Planet Internet traffic -> UniFi UDR7 -> Outward Universe ONLY!
      if (this.warpGate && this.wanFeederLines && this.outwardRays && this.outwardPacketPoints && this.outwardPacketStreaks) {
        const showOutward = this.flowFilter === 'both' || this.flowFilter === 'mesh';
        this.wanFeederLines.visible = showOutward;
        this.outwardRays.visible = showOutward;
        this.outwardPacketPoints.visible = showOutward;
        this.outwardPacketStreaks.visible = showOutward;

        if (showOutward) {
          const gPos = this.warpGate.pos;
          const gateHover = this.hoveredId === '__unifi_gate__';

          // A) Planet <-> UniFi UDR7 WAN Feeder Lines (every visible planet routes Internet via UDR7!)
          const fPos = this.wanFeederLines.geometry.attributes.position;
          const fCol = this.wanFeederLines.geometry.attributes.color;
          let fIdx = 0;
          for (const p of this.planets.values()) {
            if (p.id === 'hex' || !this._isPlanetVisible(p) || fIdx >= this.maxWanFeeders) continue;
            const isHot = gateHover || this.hoveredId === p.id;
            const isEdge = p.node.tier === 'edge' || p.id === 'cf-tunnel' || p.id === 'nixnet';
            const strength = isHot ? 0.92 : isEdge ? 0.34 + (p.bwNorm || 0) * 0.24 : 0.14 + (p.bwNorm || 0) * 0.3;
            const v0 = fIdx * 2;
            const v1 = v0 + 1;
            fPos.setXYZ(v0, p.pos.x, p.pos.y, p.pos.z);
            fPos.setXYZ(v1, gPos.x, gPos.y, gPos.z);
            // Warm amber at planet egress -> electric cyan entering UDR7 Warp-Gate
            fCol.setXYZ(v0, 0.96 * strength, 0.62 * strength, 0.22 * strength);
            fCol.setXYZ(v1, 0.22 * strength, 0.82 * strength, 1.0 * strength);
            fIdx++;
          }
          this.wanFeederLines.geometry.setDrawRange(0, fIdx * 2);
          fPos.needsUpdate = true;
          fCol.needsUpdate = true;

          // B) UniFi UDR7 ONLY -> Outward Deep-Space WAN Plume (7 flared rays shooting straight AWAY from hex!)
          const rPos = this.outwardRays.geometry.attributes.position;
          const rCol = this.outwardRays.geometry.attributes.color;
          const gLen = gPos.length() || 1;
          const dx = gPos.x / gLen;
          const dy = gPos.y / gLen;
          const dz = gPos.z / gLen;
          let ux = -dz;
          let uz = dx;
          const ulen = Math.hypot(ux, uz) || 1;
          ux /= ulen;
          uz /= ulen;

          const udrFans = [
            { f: 0, fy: 0, s: 0.92, col: [0.22, 0.88, 1.0] },
            { f: -0.08, fy: 0.05, s: 0.62, col: [1.0, 0.68, 0.24] },
            { f: 0.08, fy: -0.05, s: 0.62, col: [0.35, 0.95, 0.78] },
            { f: -0.16, fy: -0.07, s: 0.4, col: [0.22, 0.78, 1.0] },
            { f: 0.16, fy: 0.07, s: 0.4, col: [1.0, 0.6, 0.2] },
            { f: -0.23, fy: 0.1, s: 0.26, col: [0.35, 0.9, 0.82] },
            { f: 0.23, fy: -0.1, s: 0.26, col: [1.0, 0.68, 0.28] },
          ];
          const reach = 460;
          let rayIdx = 0;
          for (const rf of udrFans) {
            const rx = dx + ux * rf.f;
            const ry = dy + rf.fy;
            const rz = dz + uz * rf.f;
            const rl = Math.hypot(rx, ry, rz) || 1;
            const v0 = rayIdx * 2;
            const v1 = v0 + 1;
            rPos.setXYZ(v0, gPos.x, gPos.y, gPos.z);
            rPos.setXYZ(v1, gPos.x + (rx / rl) * reach, gPos.y + (ry / rl) * reach, gPos.z + (rz / rl) * reach);
            rCol.setXYZ(v0, rf.col[0] * rf.s, rf.col[1] * rf.s, rf.col[2] * rf.s);
            rCol.setXYZ(v1, 0, 0, 0);
            rayIdx++;
          }
          this.outwardRays.geometry.setDrawRange(0, rayIdx * 2);
          rPos.needsUpdate = true;
          rCol.needsUpdate = true;

          // C) Batched bidirectional laser-streak packets:
          //    mode='space'  -> UniFi UDR7 ONLY <-> Deep Outer Universe (radial away from hex!)
          //    mode='feeder' -> Every Planet <-> UniFi UDR7 Warp-Gate!
          const pPos = this.outwardPacketPoints.geometry.attributes.position;
          const pCol = this.outwardPacketPoints.geometry.attributes.aColor;
          const pSiz = this.outwardPacketPoints.geometry.attributes.aSize;
          const sPos = this.outwardPacketStreaks.geometry.attributes.position;
          const sCol = this.outwardPacketStreaks.geometry.attributes.color;
          let pidx = 0;

          for (const pk of this.outwardPackets) {
            if (pidx >= this.maxOutwardPackets) break;
            let hx;
            let hy;
            let hz;
            let tx;
            let ty;
            let tz;
            let fade = 1;

            if (pk.mode === 'space') {
              const rx = dx + ux * pk.fan;
              const ry = dy + pk.fanY;
              const rz = dz + uz * pk.fan;
              const rl = Math.hypot(rx, ry, rz) || 1;
              const ndx = rx / rl;
              const ndy = ry / rl;
              const ndz = rz / rl;

              pk.t = (pk.t + pk.speed * dt) % 1;
              const headFrac = pk.outbound ? pk.t : 1 - pk.t;
              const tailFrac = pk.outbound ? Math.max(0, pk.t - pk.tailLen) : Math.min(1, 1 - pk.t + pk.tailLen);
              hx = gPos.x + ndx * (headFrac * pk.reach);
              hy = gPos.y + ndy * (headFrac * pk.reach);
              hz = gPos.z + ndz * (headFrac * pk.reach);
              tx = gPos.x + ndx * (tailFrac * pk.reach);
              ty = gPos.y + ndy * (tailFrac * pk.reach);
              tz = gPos.z + ndz * (tailFrac * pk.reach);
              fade = Math.sin(pk.t * Math.PI);
            } else {
              const p = this.planets.get(pk.hostId);
              if (!p || !this._isPlanetVisible(p)) continue;
              pk.t = (pk.t + pk.speed * dt) % 1;
              const a = pk.outbound ? p.pos : gPos;
              const b = pk.outbound ? gPos : p.pos;
              const tailT = Math.max(0, pk.t - pk.tailLen);
              hx = a.x + (b.x - a.x) * pk.t;
              hy = a.y + (b.y - a.y) * pk.t;
              hz = a.z + (b.z - a.z) * pk.t;
              tx = a.x + (b.x - a.x) * tailT;
              ty = a.y + (b.y - a.y) * tailT;
              tz = a.z + (b.z - a.z) * tailT;
              fade = 0.88;
            }

            pPos.setXYZ(pidx, hx, hy, hz);
            pCol.setXYZ(pidx, pk.color.r * fade, pk.color.g * fade, pk.color.b * fade);
            pSiz.setX(pidx, pk.size * (0.45 + 0.55 * fade));

            const sv0 = pidx * 2;
            const sv1 = sv0 + 1;
            sPos.setXYZ(sv0, tx, ty, tz);
            sPos.setXYZ(sv1, hx, hy, hz);
            sCol.setXYZ(sv0, pk.color.r * 0.06, pk.color.g * 0.06, pk.color.b * 0.06);
            sCol.setXYZ(
              sv1,
              Math.min(1, (pk.color.r * 0.72 + 0.32) * fade),
              Math.min(1, (pk.color.g * 0.72 + 0.32) * fade),
              Math.min(1, (pk.color.b * 0.72 + 0.32) * fade),
            );
            pidx++;
          }
          for (let i = pidx; i < this.maxOutwardPackets; i++) pSiz.setX(i, 0);
          this.outwardPacketStreaks.geometry.setDrawRange(0, pidx * 2);
          pPos.needsUpdate = true;
          pCol.needsUpdate = true;
          pSiz.needsUpdate = true;
          sPos.needsUpdate = true;
          sCol.needsUpdate = true;
        }
      }

      // 7. Expanding 3D shockwave ripples
      for (let i = this.ripples.length - 1; i >= 0; i--) {
        const rip = this.ripples[i];
        rip.age += dt;
        if (rip.age >= rip.maxAge) {
          this.ripplesGroup.remove(rip.mesh);
          rip.mesh.geometry.dispose();
          rip.mat.dispose();
          this.ripples.splice(i, 1);
          continue;
        }
        const frac = rip.age / rip.maxAge;
        rip.mesh.scale.setScalar(rip.baseScale * (1 + frac * 3.8));
        rip.mesh.lookAt(this.camera.position);
        rip.mat.opacity = (1 - frac) * 0.72;
      }

      // 8. Autonomous Director Tour & Preset Camera Choreography
      if (this.cam.autoPilot) {
        const baseD = this._defaultDist();
        if (this.cam.preset === 'director') {
          // 5-shot IMAX Director Tour cycling smoothly every 11 seconds
          const shotIdx = Math.floor(sec / 11) % 5;
          if (shotIdx !== this.directorShotIdx) {
            this.directorShotIdx = shotIdx;
          }
          this.cam.targetYaw += 0.145 * dt;

          if (shotIdx === 0) {
            // Shot 1: Wide Celestial Sphere Establish
            this.directorShotLabel = 'CELESTIAL SPHERE';
            this.cam.targetFocus.set(0, 0, 0);
            this.cam.targetPitch = 0.24 + Math.sin(sec * 0.35) * 0.28;
            this.cam.targetDist = baseD * 1.02;
          } else if (shotIdx === 1) {
            // Shot 2: Solar Core & graf LGTM+P Moons Swoop
            this.directorShotLabel = 'HEX SOLAR CORE & MOONS';
            const gp = this.planets.get('graf');
            if (gp) this.cam.targetFocus.copy(gp.pos).multiplyScalar(0.35);
            else this.cam.targetFocus.set(0, 0, 0);
            this.cam.targetPitch = 0.2 + Math.sin(sec * 0.5) * 0.18;
            this.cam.targetDist = this.w < 640 ? 470 : 395;
          } else if (shotIdx === 2 && this.topBwNode) {
            // Shot 3: Top-Bandwidth Giant Close Flyby
            const tp = this.planets.get(this.topBwNode.id);
            this.directorShotLabel = `FLYBY · ${this.topBwNode.id.toUpperCase()}`;
            if (tp) this.cam.targetFocus.copy(tp.pos).multiplyScalar(0.84);
            this.cam.targetPitch = 0.24 + Math.sin(sec * 0.45) * 0.2;
            this.cam.targetDist = this.w < 640 ? 375 : 295;
          } else if (shotIdx === 3 && this.warpGate) {
            // Shot 4: UniFi Dream Router 7 Hyperspace Warp-Gate
            this.directorShotLabel = 'UNIFI UDR7 WARP-GATE';
            this.cam.targetFocus.copy(this.warpGate.pos).multiplyScalar(0.72);
            this.cam.targetPitch = 0.26 + Math.sin(sec * 0.4) * 0.14;
            this.cam.targetDist = this.w < 640 ? 380 : 300;
          } else {
            // Shot 5: Polar Overhead Geodesic Nebula
            this.directorShotLabel = 'POLAR LATENCY SHELLS';
            this.cam.targetFocus.set(0, 0, 0);
            this.cam.targetPitch = 1.08 + Math.sin(sec * 0.3) * 0.16;
            this.cam.targetDist = baseD * 1.16;
          }
        } else if (this.cam.preset === 'orbit') {
          this.cam.targetYaw += 0.14 * dt;
          this.cam.targetPitch = 0.18 + Math.sin(now * 0.00032) * 0.46;
          this.cam.targetDist = baseD + Math.cos(now * 0.00024) * (baseD * 0.1);
          this.cam.targetFocus.set(0, 0, 0);
        } else if (this.cam.preset === 'warpgate' && this.warpGate) {
          this.cam.targetYaw += 0.12 * dt;
          this.cam.targetFocus.copy(this.warpGate.pos).multiplyScalar(0.74);
          this.cam.targetPitch = 0.24 + Math.sin(sec * 0.4) * 0.14;
        } else if (this.followTopBw && this.topBwNode) {
          this.cam.targetYaw += 0.14 * dt;
          const tp = this.planets.get(this.topBwNode.id);
          if (tp) {
            this.cam.targetFocus.copy(tp.pos).multiplyScalar(0.84);
            this.cam.targetPitch = 0.24 + Math.sin(now * 0.00045) * 0.22;
          }
        } else {
          this.cam.targetYaw += (this.cam.preset === 'top' ? 0.1 : 0.13) * dt;
        }
      }

      const lerp = Math.min(1, dt * 2.8);
      this.cam.yaw += (this.cam.targetYaw - this.cam.yaw) * lerp;
      this.cam.pitch += (this.cam.targetPitch - this.cam.pitch) * lerp;
      this.cam.dist += (this.cam.targetDist * (this._frameMul || 1) - this.cam.dist) * lerp; // NIXFRED v10: per-breakpoint framing zoom
      this.cam.focus.lerp(this.cam.targetFocus, lerp);

      const cp = Math.cos(this.cam.pitch);
      const sp = Math.sin(this.cam.pitch);
      const cy = Math.cos(this.cam.yaw);
      const sy = Math.sin(this.cam.yaw);
      this.camera.position.set(
        this.cam.focus.x + this.cam.dist * cp * sy,
        this.cam.focus.y + this.cam.dist * sp,
        this.cam.focus.z + this.cam.dist * cp * cy,
      );
      this.camera.lookAt(this.cam.focus);
      this.camera.updateMatrixWorld();

      if (Math.floor(now / 500) !== Math.floor((now - dt * 1000) / 500)) {
        this._syncHudBadges();
      }
    }

    /* ========================================================================
       CRISP 2D RETINA HUD OVERLAY (SYNCED TO EXACT 3D WEBGL CAMERA MATRIX)
       ======================================================================== */

    _projectToScreen(vec3) {
      this._tmpVec.copy(vec3).project(this.camera);
      if (this._tmpVec.z > 1) return null;
      return {
        sx: (this._tmpVec.x * 0.5 + 0.5) * this.w,
        sy: (-this._tmpVec.y * 0.5 + 0.5) * this.h,
        dist: vec3.distanceTo(this.camera.position),
      };
    }

    _drawHudOverlay(now) {
      const ctx = this.hudCtx;
      if (!ctx) return;
      ctx.clearRect(0, 0, this.w, this.h);

      const compact = this.w < 640;
      const topId = this.topBwNode ? this.topBwNode.id : null;
      const fovRad = (this.camera.fov * Math.PI) / 180;
      const pxPerUnitAt1 = this.h / (2 * Math.tan(fovRad / 2));

      // 1. Geodesic latency shell beacon tags (desktop)
      if (this.w >= 760 && this.latencyShellDefs) {
        ctx.save();
        ctx.font = '600 9.5px JetBrains Mono, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const sh of this.latencyShellDefs) {
          const pr = this._projectToScreen(sh.tagVec);
          if (!pr || pr.sx < 75 || pr.sx > this.w - 75 || pr.sy < 52 || pr.sy > this.h - 42) continue;
          ctx.fillStyle = `#${sh.color.toString(16).padStart(6, '0')}`;
          ctx.globalAlpha = 0.56;
          ctx.fillText(sh.label, pr.sx, pr.sy);
        }
        ctx.restore();
      }

      // 2. UniFi UDR7 Hyperspace Warp-Gate floating beacon badge
      if (this.warpGate) {
        const gpr = this._projectToScreen(this.warpGate.pos);
        if (gpr && gpr.sx > 30 && gpr.sx < this.w - 30 && gpr.sy > 46 && gpr.sy < this.h - 36) {
          const gateR = Math.max(14, (28 / Math.max(40, gpr.dist)) * pxPerUnitAt1);
          const wanTxt =
            this.unifi && this.unifi.available && window.GrafCharts
              ? `WAN ${window.GrafCharts.fmtBytesRate(this.unifi.wan.totalBps, true)} · LAN ${window.GrafCharts.fmtBytesRate(this.unifi.lan.totalBps, true)}`
              : '2.5 GbE WAN PORTAL';
          ctx.save();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const title = 'UDR7 WARP-GATE';
          const titleFont = compact ? '700 9.5px JetBrains Mono, monospace' : '700 10.5px JetBrains Mono, monospace';
          const subFont = compact ? '600 8px JetBrains Mono, monospace' : '600 8.5px JetBrains Mono, monospace';
          ctx.font = titleFont;
          const tw = ctx.measureText(title).width;
          ctx.font = subFont;
          const sw = ctx.measureText(wanTxt).width;
          const bw = Math.max(tw, sw) + 14;
          const bh = compact ? 24 : 26;
          const bx = Math.max(8, Math.min(this.w - bw - 8, gpr.sx - bw * 0.5));
          const by = Math.max(48, Math.min(this.h - bh - 38, gpr.sy + gateR + 8));
          /* NIXFRED v10 BEGIN: fade the gate badge out while it would sit on the headline copy */
          const cr = this._copyRect;
          const hit = !!cr && bx < cr.r + 8 && bx + bw > cr.l - 8 && by < cr.b + 8 && by + bh > cr.t - 8;
          this._gateA = (this._gateA === undefined ? 1 : this._gateA) + ((hit ? 0 : 1) - (this._gateA === undefined ? 1 : this._gateA)) * 0.25;
          ctx.globalAlpha = this._gateA;
          /* NIXFRED v10 END */

          ctx.fillStyle = 'rgba(6, 14, 26, 0.84)';
          ctx.strokeStyle = this.hoveredId === '__unifi_gate__' ? '#ffffff' : 'rgba(56, 189, 248, 0.56)';
          ctx.lineWidth = 1;
          this._roundRect(ctx, bx, by, bw, bh, 6);
          ctx.fill();
          ctx.stroke();

          ctx.font = titleFont;
          ctx.fillStyle = '#38BDF8';
          ctx.fillText(title, bx + bw * 0.5, by + (compact ? 7.5 : 8.5));
          ctx.font = subFont;
          ctx.fillStyle = '#5EF2C0';
          ctx.fillText(wanTxt, bx + bw * 0.5, by + (compact ? 17.5 : 19));
          ctx.globalAlpha = 1;
          ctx.restore();
        }
      }

      // 3. Project all visible planets
      const projected = [];
      const hexPowerScale = 1 + Math.max(0.15, Math.min(1, this.hexPowerW / 170)) * 0.1;
      for (const p of this.planets.values()) {
        if (!this._isPlanetVisible(p)) continue;
        const pr = this._projectToScreen(p.pos);
        if (!pr) continue;
        const worldR = p.id === 'hex' ? 70 * hexPowerScale : p.size;
        const screenR = Math.max(compact ? 11 : 13, (worldR / Math.max(40, pr.dist)) * pxPerUnitAt1);
        projected.push({
          planet: p,
          sx: pr.sx,
          sy: pr.sy,
          dist: pr.dist,
          screenR,
        });
      }
      this.projectedHud = projected;

      // 4. Rotating golden targeting reticles on hovered & #1 top-bandwidth giant
      for (const item of projected) {
        const id = item.planet.id;
        if (id === 'hex') continue;
        const isHover = id === this.hoveredId;
        const isTop = id === topId;
        if (!isHover && !isTop) continue;

        ctx.save();
        ctx.translate(item.sx, item.sy);
        ctx.rotate(now * (isHover ? 0.0022 : 0.0012));
        ctx.strokeStyle = isHover ? '#ffffff' : '#FFB347';
        ctx.globalAlpha = isHover || this.followTopBw ? 0.92 : 0.62;
        ctx.lineWidth = isHover || this.followTopBw ? 1.8 : 1.4;
        const br = item.screenR + (isHover ? 8 : 6);
        for (let q = 0; q < 4; q++) {
          const a0 = q * (Math.PI / 2) + 0.28;
          ctx.beginPath();
          ctx.arc(0, 0, br, a0, a0 + 0.48);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 5. Render auto-fitted Planet Names & Live Speeds RIGHT INSIDE every planet sphere (including HEX!)
      this._drawInsidePlanetLabels(ctx, projected);
    }

    _drawInsidePlanetLabels(ctx, projected) {
      const topId = this.topBwNode ? this.topBwNode.id : null;
      // Draw back-to-front so closer planets naturally sit in front of farther planets!
      const ordered = [...projected].sort((a, b) => b.dist - a.dist);

      const chordW = (r, dy) => {
        const innerR = r * 0.89;
        const rem = innerR * innerR - dy * dy;
        return rem > 4 ? 2 * Math.sqrt(rem) * 0.92 : innerR * 0.55;
      };

      /* NIXFRED v10 BEGIN: crisp, steady labels. Font sizes snap to half pixels, text positions snap to device
         pixels (the HUD canvas now matches devicePixelRatio), no shadow blur, and a label fades while a nearer
         planet passes over it so two labels never print on top of each other. */
      const hudDpr = this._hudDpr || 1;
      const snap = (v) => Math.round(v * hudDpr) / hudDpr;
      const q = (px) => Math.max(4, Math.round(px * 2) / 2);
      const fitTextFont = (text, idealPx, minPx, maxW, weight, family) => {
        idealPx = q(idealPx);
        ctx.font = `${weight} ${idealPx.toFixed(1)}px ${family}`;
        const w = ctx.measureText(text).width;
        const px = w > maxW && w > 0 ? Math.max(minPx, idealPx * (maxW / w) * 0.96) : idealPx;
        return `${weight} ${q(px).toFixed(1)}px ${family}`;
      };
      for (let a = 0; a < ordered.length; a++) {
        const far = ordered[a];
        let cover = 0;
        for (let b = a + 1; b < ordered.length; b++) {
          const near = ordered[b];
          if (near.dist >= far.dist) continue;
          const d = Math.hypot(far.sx - near.sx, far.sy - near.sy);
          cover = Math.max(cover, (near.screenR * 0.96 + far.screenR * 0.55 - d) / (far.screenR * 0.9));
        }
        const target = 1 - Math.max(0, Math.min(1, cover));
        const pl = far.planet;
        pl._nixLblA = pl._nixLblA === undefined ? target : pl._nixLblA + (target - pl._nixLblA) * 0.3;
        far.lblA = pl._nixLblA;
      }
      /* NIXFRED v10 END */

      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';

      for (const item of ordered) {
        const r = item.screenR;
        if (item.lblA < 0.04) continue; // NIXFRED v10: covered by a nearer planet
        const cx = snap(item.sx); // NIXFRED v10
        const cy = snap(item.sy);
        if (item.sx < -r || item.sx > this.w + r || item.sy < -r || item.sy > this.h + r) continue;

        const p = item.planet;
        const n = p.node;
        const isHex = p.id === 'hex';
        const isTop = p.id === topId;
        const isHover = p.id === this.hoveredId;
        const isGraf = p.id === 'graf';

        const bwStr = window.GrafCharts ? window.GrafCharts.fmtBytesRate(p.bw, true) : '';
        const latStr = this._fmtLatency(p.latencyMs);
        const cpuStr = `${Math.round(n.cpuPct || 0)}%`;

        // NO flat dark 2D disc pasted over orbiting planets! Let true sculpted 3D lighting, specular
        // highlights, bump relief, and shadow terminators shine 100% unobstructed; use crisp text halos instead.
        if (isHex) {
          const hexScrim = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 0.62);
          hexScrim.addColorStop(0, 'rgba(32, 8, 0, 0.34)');
          hexScrim.addColorStop(1, 'rgba(20, 4, 0, 0)');
          ctx.fillStyle = hexScrim;
          ctx.beginPath();
          ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2);
          ctx.fill();
        }

        const depthAlpha = isHover || isHex || isTop ? 1 : Math.max(0.76, Math.min(1, 980 / Math.max(460, item.dist)));
        ctx.globalAlpha = depthAlpha * item.lblA; // NIXFRED v10: * item.lblA

        // Build stacked interior lines based on screen radius
        const lines = [];
        if (isHex) {
          lines.push({
            text: 'HEX',
            dy: r >= 34 ? -r * 0.34 : -r * 0.24,
            idealPx: Math.min(36, r * 0.44),
            minPx: 11,
            weight: 900,
            family: 'Kanit, sans-serif',
            color: '#fffaf0',
            stroke: 'rgba(24, 6, 0, 0.88)',
          });
          if (bwStr) {
            lines.push({
              text: bwStr,
              dy: r >= 34 ? 0 : r * 0.14,
              idealPx: Math.min(17.5, r * 0.23),
              minPx: 8,
              weight: 700,
              family: 'JetBrains Mono, monospace',
              color: '#5EF2C0',
              stroke: 'rgba(20, 5, 0, 0.9)',
            });
          }
          if (r >= 30) {
            lines.push({
              text: `${Math.round(this.hexPowerW)}W · ${cpuStr} · ${Math.round(this.hexGpuTempC)}°C`,
              dy: r * 0.34,
              idealPx: Math.min(13.5, r * 0.17),
              minPx: 7.2,
              weight: 700,
              family: 'JetBrains Mono, monospace',
              color: '#ffd999',
              stroke: 'rgba(20, 5, 0, 0.9)',
            });
          } else {
            lines.push({
              text: `${Math.round(this.hexPowerW)}W · ${cpuStr}`,
              dy: r * 0.42,
              idealPx: 8.5,
              minPx: 6.5,
              weight: 700,
              family: 'JetBrains Mono, monospace',
              color: '#ffd999',
              stroke: 'rgba(20, 5, 0, 0.9)',
            });
          }
        } else {
          // Split extra-long hyphenated names cleanly onto 2 lines when planet is compact
          const splitLongName = p.id.includes('-') && p.id.length > 10 && r < 40;
          const titleColor = isHover ? '#ffffff' : isTop || isGraf ? '#FFB347' : '#f1f6ff';
          const bwColor = isTop || p.bwNorm > 0.45 ? '#5EF2C0' : '#7dd3fc';
          const compactMeta = `${latStr.replace(' ms', 'ms')}·${cpuStr}`;
          const wideMeta = `${latStr} · ${cpuStr}`;

          if (r >= 25.5) {
            if (splitLongName) {
              const parts = p.id.split('-');
              lines.push({
                text: `${parts[0]}-`,
                dy: -r * 0.42,
                idealPx: Math.min(10.5, r * 0.34),
                minPx: 5.5,
                weight: 700,
                family: 'JetBrains Mono, monospace',
                color: titleColor,
                stroke: 'rgba(4, 7, 15, 0.94)',
              });
              lines.push({
                text: parts.slice(1).join('-'),
                dy: -r * 0.13,
                idealPx: Math.min(10.5, r * 0.34),
                minPx: 5.5,
                weight: 700,
                family: 'JetBrains Mono, monospace',
                color: titleColor,
                stroke: 'rgba(4, 7, 15, 0.94)',
              });
              if (bwStr) {
                lines.push({
                  text: bwStr,
                  dy: r * 0.17,
                  idealPx: Math.min(9.5, r * 0.28),
                  minPx: 5.2,
                  weight: 700,
                  family: 'JetBrains Mono, monospace',
                  color: bwColor,
                  stroke: 'rgba(4, 7, 15, 0.94)',
                });
              }
              lines.push({
                text: r >= 33 ? wideMeta : compactMeta,
                dy: r * 0.44,
                idealPx: Math.min(8.5, r * 0.23),
                minPx: 4.8,
                weight: 600,
                family: 'JetBrains Mono, monospace',
                color: '#cbd5e1',
                stroke: 'rgba(4, 7, 15, 0.94)',
              });
            } else {
              lines.push({
                text: p.id,
                dy: -r * 0.33,
                idealPx: Math.min(14.0, r * 0.42),
                minPx: 6.0,
                weight: 800,
                family: 'JetBrains Mono, monospace',
                color: titleColor,
                stroke: 'rgba(4, 7, 15, 0.95)',
              });
              if (bwStr) {
                lines.push({
                  text: bwStr,
                  dy: r * 0.03,
                  idealPx: Math.min(11.0, r * 0.3),
                  minPx: 5.5,
                  weight: 700,
                  family: 'JetBrains Mono, monospace',
                  color: bwColor,
                  stroke: 'rgba(4, 7, 15, 0.95)',
                });
              }
              lines.push({
                text: r >= 32 ? wideMeta : compactMeta,
                dy: r * 0.36,
                idealPx: Math.min(9.4, r * 0.25),
                minPx: 5.0,
                weight: 600,
                family: 'JetBrains Mono, monospace',
                color: '#cbd5e1',
                stroke: 'rgba(4, 7, 15, 0.95)',
              });
            }
          } else if (r >= 15) {
            lines.push({
              text: splitLongName ? p.id.split('-')[1] : p.id,
              dy: -r * 0.22,
              idealPx: Math.min(10.8, r * 0.48),
              minPx: 5.6,
              weight: 700,
              family: 'JetBrains Mono, monospace',
              color: titleColor,
              stroke: 'rgba(4, 7, 15, 0.95)',
            });
            lines.push({
              text: bwStr || compactMeta,
              dy: r * 0.24,
              idealPx: Math.min(8.8, r * 0.36),
              minPx: 5.2,
              weight: 600,
              family: 'JetBrains Mono, monospace',
              color: bwColor,
              stroke: 'rgba(4, 7, 15, 0.95)',
            });
          } else {
            lines.push({
              text: splitLongName ? p.id.split('-')[1] : p.id,
              dy: 0,
              idealPx: Math.min(9.5, r * 0.68),
              minPx: 5.5,
              weight: 700,
              family: 'JetBrains Mono, monospace',
              color: titleColor,
              stroke: 'rgba(4, 7, 15, 0.95)',
            });
          }
        }

        // Clip strictly to the sphere's interior so text never spills outside the globe
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
        ctx.clip();

        // NIXFRED v10: shadowBlur removed (it blurred and shimmered); the stroke halo below does the contrast work
        for (const ln of lines) {
          const maxW = chordW(r, ln.dy);
          ctx.font = fitTextFont(ln.text, ln.idealPx, ln.minPx, maxW, ln.weight, ln.family);
          ctx.strokeStyle = ln.stroke;
          ctx.lineWidth = r >= 26 ? 3.5 : 2.8;
          ctx.strokeText(ln.text, cx, snap(cy + ln.dy));
          ctx.fillStyle = ln.color;
          ctx.fillText(ln.text, cx, snap(cy + ln.dy));
        }
        ctx.restore();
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
