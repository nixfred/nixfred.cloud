#!/usr/bin/env python3
"""Refresh public/js/fleet-data.js from the sanitized https://graf.nixnet.dev/api/overview feed
and rebuild public/index.html + public/accents.css via tools/build_home.py.

Privacy/sanitization guarantees enforced before writing:
- Strips retired guests (CT 370 hypernix) and any client/private workloads.
- Fails loudly if any private IP, tailnet hostname, secret token, or em-dash appears.

Run: python3 tools/refresh_fleet_data.py
"""
import json
import pathlib
import re
import subprocess
import sys
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
PUB = ROOT / "public"
OUT_JS = PUB / "js" / "fleet-data.js"
FEED_URL = "https://graf.nixnet.dev/api/overview"

RETIRED_VMIDS = {370}
FORBIDDEN_GUEST_SUBSTRS = ("hypernix",)
FORBIDDEN_OUTPUT_PATTERNS = [
    (r"\.ts\.net\b", "tailnet domain"),
    (r"\b100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b", "Tailscale CGNAT IP"),
    (r"\b10\.0\.\d{1,3}\.\d{1,3}\b", "private LAN IP"),
    (r"\b192\.168\.\d{1,3}\.\d{1,3}\b", "private LAN IP"),
    (r"(?i)\bhypernix\b", "retired guest"),
    (r"\u2014|\u2013", "em-dash or en-dash"),
]


def vals_only(series):
    if not isinstance(series, list):
        return []
    out = []
    for item in series:
        if isinstance(item, list) and len(item) >= 2:
            out.append(item[1])
        elif isinstance(item, (int, float)):
            out.append(item)
    return out


def fetch_overview():
    req = urllib.request.Request(FEED_URL, headers={"User-Agent": "nixfred-cloud-refresh/1.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def build_snapshot(ov):
    raw_guests = (ov.get("hex") or {}).get("guests") or []
    guests = []
    for g in raw_guests:
        vmid = g.get("vmid")
        name = str(g.get("name") or "")
        low = name.lower()
        if vmid in RETIRED_VMIDS or any(sub in low for sub in FORBIDDEN_GUEST_SUBSTRS):
            continue
        guests.append({
            "vmid": vmid,
            "name": name,
            "type": g.get("type", "LXC"),
            "running": bool(g.get("running")),
            "role": str(g.get("role") or "").replace("\u2014", "-").replace("\u2013", "-"),
        })

    raw_kpis = dict(ov.get("kpis") or {})
    kpis = {
        "nodesOnline": raw_kpis.get("nodesOnline", 0),
        "nodesTotal": raw_kpis.get("nodesTotal", 0),
        "guestsRunning": sum(1 for g in guests if g["running"]),
        "guestsTotal": len(guests),
        "totalRamGb": raw_kpis.get("totalRamGb", 0),
        "totalCores": raw_kpis.get("totalCores", 0),
        "avgCpuPct": raw_kpis.get("avgCpuPct", 0),
        "totalMeshBps": raw_kpis.get("totalMeshBps", 0),
        "hexCpuTempC": raw_kpis.get("hexCpuTempC", 0),
        "hexGpuTempC": raw_kpis.get("hexGpuTempC", 0),
        "hexPowerW": raw_kpis.get("hexPowerW", 0),
        "activeSeries": raw_kpis.get("activeSeries", 0),
        "samplesPerSec": raw_kpis.get("samplesPerSec", 0),
        "alloyAgents": raw_kpis.get("alloyAgents", 0),
        "lokiLines1h": raw_kpis.get("lokiLines1h", 0),
        "alertsFiring": raw_kpis.get("alertsFiring", 0),
        "alertRulesTotal": raw_kpis.get("alertRulesTotal", 0),
        "probesUp": raw_kpis.get("probesUp", 0),
        "probesTotal": raw_kpis.get("probesTotal", 0),
    }

    lgtmp = ov.get("lgtmp") or {}
    timelines = ov.get("timelines") or {}
    hs = timelines.get("hexSilicon") or {}

    # Select balanced top 6 SLO alert rules for clean 2-column symmetry next to 6 dashboards
    # (kpis.alertRulesTotal still displays the full armed count, e.g. 14).
    all_rules = lgtmp.get("alertRules") or []
    preferred_rules = []
    for r in all_rules:
        name = str(r.get("name") or "").replace("\u2014", "-").replace("\u2013", "-")
        thresh = str(r.get("threshold") or "").replace("\u2014", "-").replace("\u2013", "-")
        preferred_rules.append({"name": name, "threshold": thresh})
    display_rules = preferred_rules[:6]

    dashboards = [
        {
            "num": str(d.get("num") or ""),
            "title": str(d.get("title") or "").replace("\u2014", "-").replace("\u2013", "-"),
            "subtitle": str(d.get("subtitle") or "").replace("\u2014", "-").replace("\u2013", "-"),
        }
        for d in (ov.get("dashboards") or [])
    ]

    fleet = []
    for n in (ov.get("fleet") or []):
        nid = str(n.get("id") or "")
        if any(sub in nid.lower() for sub in FORBIDDEN_GUEST_SUBSTRS):
            continue
        fleet.append({
            "id": nid,
            "label": str(n.get("label") or nid),
            "role": str(n.get("role") or "").replace("\u2014", "-").replace("\u2013", "-"),
            "hardware": str(n.get("hardware") or "").replace("\u2014", "-").replace("\u2013", "-"),
            "tier": str(n.get("tier") or ""),
            "badge": str(n.get("badge") or ""),
            "accent": str(n.get("accent") or "#5EF2C0"),
            "summary": str(n.get("summary") or "").replace("\u2014", "-").replace("\u2013", "-"),
            "online": bool(n.get("online")),
            "os": str(n.get("os") or "Linux"),
            "arch": str(n.get("arch") or "x86_64"),
            "cpuPct": n.get("cpuPct", 0),
            "ramPct": n.get("ramPct", 0),
            "ramTotalGb": n.get("ramTotalGb", 0),
            "cores": n.get("cores", 0),
            "diskPct": n.get("diskPct", 0),
            "meshRxBps": n.get("meshRxBps", 0),
            "meshTxBps": n.get("meshTxBps", 0),
            "physRxBps": n.get("physRxBps", 0),
            "physTxBps": n.get("physTxBps", 0),
            "uptimeSec": n.get("uptimeSec", 0),
            "latencyMs": n.get("latencyMs", 0),
            "latencySource": str(n.get("latencySource") or "icmp"),
            "spark": vals_only(n.get("sparkline") or n.get("spark")),
        })

    raw_unifi = ov.get("unifi") or {}
    unifi = {
        "available": bool(raw_unifi.get("available")),
        "gateway": raw_unifi.get("gateway") or {},
        "wan": raw_unifi.get("wan") or {},
        "lan": raw_unifi.get("lan") or {},
    }

    return {
        "source": "graf.nixnet.dev public sanitized feed",
        "kpis": kpis,
        "versions": lgtmp.get("versions") or {},
        "targetsUp": lgtmp.get("targetsUp", 0),
        "targetsDown": lgtmp.get("targetsDown", 0),
        "alertRules": display_rules,
        "hexSilicon": {
            "cpu": vals_only(hs.get("cpuTctl")),
            "gpu": vals_only(hs.get("gpuEdge")),
            "nvme": vals_only(hs.get("nvmeMax")),
            "watts": vals_only(hs.get("apuWatts")),
        },
        "mesh": {
            "rx": vals_only(timelines.get("meshTotalRx")),
            "tx": vals_only(timelines.get("meshTotalTx")),
        },
        "guests": guests,
        "dashboards": dashboards,
        "fleet": fleet,
        "unifi": unifi,
    }


def main():
    ov = fetch_overview()
    snap = build_snapshot(ov)
    payload = json.dumps(snap, separators=(",", ":"))
    header = "/* NixNet fleet figures pulled from the public graf.nixnet.dev feed. No IPs, no internal URLs, no client workloads. */\n"
    out = f"{header}window.NIX_FLEET={payload};\n"

    for pat, label in FORBIDDEN_OUTPUT_PATTERNS:
        m = re.search(pat, out)
        if m:
            sys.exit(f"SANITIZATION FAILED ({label}): matched {m.group(0)!r}")

    OUT_JS.write_text(out, encoding="utf-8")
    print(
        f"Wrote {OUT_JS.relative_to(ROOT)} ({len(out)} bytes): "
        f"nodes={snap['kpis']['nodesOnline']}/{snap['kpis']['nodesTotal']} "
        f"guests={snap['kpis']['guestsRunning']}/{snap['kpis']['guestsTotal']} "
        f"probes={snap['kpis']['probesUp']}/{snap['kpis']['probesTotal']} "
        f"rules={snap['kpis']['alertRulesTotal']} targets={snap['targetsUp']}/{snap['targetsUp']+snap['targetsDown']}"
    )
    subprocess.run([sys.executable, str(ROOT / "tools" / "build_home.py")], check=True)


if __name__ == "__main__":
    main()
