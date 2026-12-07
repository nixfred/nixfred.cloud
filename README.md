<p align="center">
  <img src="public/brand/nixfred-logo.svg" alt="nixfred" width="360">
</p>

<p align="center">
  <img src="docs/banner.png" alt="NixNet: private AI infrastructure by Fred Nix" width="100%">
</p>

<p align="center">
  <a href="https://nixfred.cloud/"><img alt="live" src="https://img.shields.io/badge/live-nixfred.cloud-7ff9bc?style=flat-square&labelColor=070707"></a>
  <img alt="hosting" src="https://img.shields.io/badge/hosting-Cloudflare%20Pages-36e2f0?style=flat-square&labelColor=070707">
  <img alt="stack" src="https://img.shields.io/badge/stack-HTML%20%2B%20CSS%20%2B%20a%20little%20JS-a77bff?style=flat-square&labelColor=070707">
</p>

# nixfred.cloud

**v2 (Dec 6, 2026): the showpiece.** The home page opens on a display-only WebGL celestial sphere ported from [graf.nixnet.dev](https://graf.nixnet.dev) (`public/vendor/three.bundle.min.js` + `public/js/constellation.js`), fed sanitized fleet figures from graf (`public/js/fleet-data.js`: no IPs, no internal URLs, no client workloads). A top-right button links to the live graf view. The hero canvas does not capture scroll or drag. Sections: constellation roster and inspector, what Fred can do, hex silicon and all 36 guests, the 16-node fleet matrix, the Grafana LGTM+P pipeline, the 70+ agent bot fleet, the private AI stack for companies, and favorites from the nixfred universe. Fonts are self-hosted; CSP allows only `'self'`.

The public showcase for **NixNet**, Fred Nix's live reference build of private AI infrastructure: multi-user chat, an OpenAI-compatible API and MCP server, image, voice and video generation, offline agent sandboxes, ZFS storage and nightly backups on one 128GB box, reached only over Tailscale. It pitches the same build as a service. NixNet itself stays private; this page is the tour. The offer, what you get in a private AI build, is at [nixfred.cloud/offer](https://nixfred.cloud/offer). Every build is sized to the client's team and hardware. Seats and models depend on the hardware the client buys (sized on the call, billed separately); nightly backups with an offsite copy at a cloud storage provider, likely Backblaze B2. CTA: [Let's chat](https://calendly.com/nixfred/a-free-1-hour-call-about-your-own-private-ai-cloud).

```mermaid
flowchart LR
  people[Your people and their agents] --> mesh[Tailscale mesh, zero public ports]
  mesh --> nixnet[Chat, API and MCP]
  nixnet --> hex[hex: 128GB AI box]
  hex --> nas[nas / tank, ZFS over NFS]
  hex --> sandboxes[Sandboxes, tested nightly]
  hex --> sessions[hex.sessions spawn broker]
  hex --> backups[PBS backups, nightly, offsite]
  mesh --> vault[Infisical secrets vault]
  sandboxes --> agents[Short-lived linux agent containers]
  sessions --> agents
```

## Layout

| Path | What |
|---|---|
| `public/` | The whole site. Hand-written HTML, CSS and a little JS, no framework, no build. |
| `public/brand/` | The locked nixfred hexagon files, copied unmodified. |
| `public/llms.txt` | Plain-text summary for agents. No fake endpoints. |
| `tools/build_home.py` | Renders `public/index.html` from `tools/index.tpl.html` plus the fleet figures (pre-renders roster, rack, fleet table, KPIs). Run it after editing the template or data file, then commit the output. |
| `public/js/` | `constellation.js` (ported WebGL celestial sphere), `fleet-data.js` (sanitized data from graf), `home.js` (page behavior). Self-hosted Three.js lives in `public/vendor/three.bundle.min.js`. |
| `tools/diagram.py` | Generates the inline SVG flowchart (wide and mobile layouts). |
| Cloudflare Pages | Project `nixfred-cloud` is Git-connected: push to `main` deploys `public/` (no build step). |

The old snowstorm landing page lives on the [`snowstorm-archive`](../../tree/snowstorm-archive) branch and at [storm.nixfred.com](https://storm.nixfred.com/).

## Run locally

```
cd public && python3 -m http.server
```

Animations switch off for anyone with `prefers-reduced-motion` set.
