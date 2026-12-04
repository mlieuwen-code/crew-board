#!/usr/bin/env python3
"""Builds the DEV copy of the Crew Board into dev/.

Source: dev-src/index.html if it exists (work in progress), otherwise the live root index.html.
When a feature is approved, copy dev-src/index.html over the root index.html and go through
the normal preview / "push it" steps.

    python3 make_dev.py

The dev copy must never reach the crew, so this script:
  - points the app at the DEV backend (its own data file, PIN and crew code);
  - keeps its saved settings apart from the live app on the same phone (dev: prefix);
  - gives it its own service worker, cache and home-screen app ("Crew Board DEV");
  - adds an orange "DEV · test data" badge.
It stops with an error if anything it expects to change is missing, or if the
live backend address is still in the result.
"""
import pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent
DEV = ROOT / "dev"

# The DEV backend web app (Apps Script project "Crew Job Board DEV").
# While this still starts with "__" the dev app runs in SAMPLE MODE: made-up data kept in the browser, no backend at all.
DEV_API_URL = "__DEV_API_URL__"

DEV_CACHE = "cbdev-v1"   # must NOT start with "crewboard-": the live app clears those caches

BADGE = ('<div style="position:fixed;left:50%;top:6px;transform:translateX(-50%);z-index:99;'
         'background:#E8590C;color:#fff;font:800 14px/1 system-ui;padding:8px 14px;border-radius:20px;'
         'pointer-events:none;box-shadow:0 2px 8px rgba(0,0,0,.25);white-space:nowrap">DEV · test data</div>')


def swap(text, old, new, count=1, what=""):
    """Replace exactly `count` occurrences (count=None: one or more)."""
    n = text.count(old)
    if n == 0 or (count is not None and n != count):
        sys.exit("make_dev: expected %s of %r (%s), found %d" % (count or "1+", old[:60], what, n))
    return text.replace(old, new)


def build_index():
    wip = ROOT / "dev-src" / "index.html"
    src = (wip if wip.exists() else ROOT / "index.html").read_text(encoding="utf-8")
    m = re.search(r'var API_URL="([^"]+)";', src)
    if not m:
        sys.exit("make_dev: can't find API_URL in index.html")
    live_url = m.group(1)
    live_id = live_url.split("/s/")[1].split("/")[0]

    sample = DEV_API_URL.startswith("__")
    out = src.replace(m.group(0), 'var API_URL="%s";' % ("https://dev.invalid/api" if sample else DEV_API_URL))
    if sample:   # no dev backend yet: a pretend one that lives in the browser (made-up data)
        fake = (ROOT / "dev-src" / "sample-backend.js").read_text(encoding="utf-8")
        out = swap(out, '<style id="app-style">', "<script>\n" + fake + "</script>\n" + '<style id="app-style">', 1, "sample backend")
    # separate saved settings from the live app (same website, same phone)
    out = swap(out, '"cjb-', '"dev:cjb-', None, "storage keys")
    out = swap(out, "'cbSplashSeen'", "'dev:cbSplashSeen'", 2, "splash flag")
    # its own home-screen app
    out = swap(out, "<title>Crew Job Board</title>", "<title>Crew Board DEV</title>", 1, "title")
    out = swap(out, 'name="apple-mobile-web-app-title" content="Crew Board"',
               'name="apple-mobile-web-app-title" content="Board DEV"', 1, "app title")
    out = swap(out, 'href="manifest.webmanifest?v=3"', 'href="manifest.webmanifest?v=1"', 1, "manifest")
    out = swap(out, 'href="ra-icon-192.png"', 'href="dev-icon-192.png"', 1, "icon")
    out = swap(out, 'href="ra-icon-180.png"', 'href="dev-icon-180.png"', 1, "touch icon")
    # version shows as dev
    out = re.sub(r'var APP_VERSION="([^"]+)";', r'var APP_VERSION="\1-dev";', out, count=1)
    # the Safety forms are the real ones (separate app) - say so when one opens
    out = swap(out, """</button><b>'+esc(f[0])+'</b><a class="btn sm ghost" """,
               """</button><b>'+esc(f[0])+' <span style="color:#E8590C">· REAL FORM</span></b><a class="btn sm ghost" """,
               1, "safety form warning")
    out = swap(out, "</body></html>", (BADGE.replace("DEV · test data", "DEV · sample data") if sample else BADGE) + "</body></html>", 1, "badge")

    if live_id in out or '"cjb-' in out:
        sys.exit("make_dev: the live backend or live storage keys are still in the dev build - stopping")
    (DEV / "index.html").write_text(out, encoding="utf-8")


def build_sw():
    sw = (ROOT / "sw.js").read_text(encoding="utf-8")
    sw = re.sub(r"const CACHE = '[^']+';", "const CACHE = '%s';" % DEV_CACHE, sw, count=1)
    sw = swap(sw, "k.startsWith('crewboard-')", "k.startsWith('cbdev-')", 1, "cache cleanup")
    sw = swap(sw, "'ra-icon-192.png', 'ra-icon-512.png'", "'dev-icon-192.png', 'dev-icon-512.png'", 1, "core icons")
    sw = swap(sw, "icon: 'icon-192.png', badge: 'icon-192.png'", "icon: 'dev-icon-192.png', badge: 'dev-icon-192.png'", 1, "push icon")
    sw = swap(sw, "d.title || 'Crew Board'", "d.title || 'Crew Board DEV'", 1, "push title")
    if "crewboard-" in sw:
        sys.exit("make_dev: dev service worker still touches the live cache name - stopping")
    (DEV / "sw.js").write_text("// DEV copy - built by make_dev.py, don't edit by hand.\n" + sw, encoding="utf-8")


def build_manifest():
    (DEV / "manifest.webmanifest").write_text("""{
 "id": "/crew-board/dev/",
 "name": "Crew Board DEV",
 "short_name": "Board DEV",
 "start_url": "./",
 "scope": "./",
 "display": "standalone",
 "background_color": "#EDF1F5",
 "theme_color": "#E8590C",
 "icons": [
  {"src": "dev-icon-192.png", "sizes": "192x192", "type": "image/png"},
  {"src": "dev-icon-512.png", "sizes": "512x512", "type": "image/png"},
  {"src": "dev-icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}
 ]
}
""", encoding="utf-8")


def build_icons():
    """Orange DEV band across the bottom of the normal icon. Only made if missing."""
    if all((DEV / ("dev-icon-%d.png" % s)).exists() for s in (180, 192, 512)):
        return
    from PIL import Image, ImageDraw, ImageFont
    font_path = "/usr/share/fonts/truetype/google-fonts/Poppins-Bold.ttf"
    for s in (180, 192, 512):
        im = Image.open(ROOT / ("ra-icon-%d.png" % s)).convert("RGBA")
        d = ImageDraw.Draw(im)
        band = int(s * 0.30)
        d.rectangle([0, s - band, s, s], fill="#E8590C")
        try:
            font = ImageFont.truetype(font_path, int(band * 0.62))
        except OSError:
            font = ImageFont.load_default()
        d.text((s / 2, s - band / 2), "DEV", fill="#fff", font=font, anchor="mm")
        im.convert("RGB").save(DEV / ("dev-icon-%d.png" % s))


def build_backend():
    """apps-script-dev/: the DEV backend source, made from apps-script/Code.gs.
    Paste it into the "Crew Job Board DEV" Apps Script project (never the live one)."""
    out_dir = ROOT / "apps-script-dev"; out_dir.mkdir(exist_ok=True)
    gs = (ROOT / "apps-script" / "Code.gs").read_text(encoding="utf-8")
    gs = swap(gs, "const DATA_FILE_NAME = 'Crew Job Board - data.json';",
              "const DATA_FILE_NAME = 'Crew Job Board - DEV data.json';\n"
              "const LIVE_DATA_FILE_NAME = 'Crew Job Board - data.json';   // only ever read, by seedFromLive()", 1, "data file")
    gs = swap(gs, "const APP_URL = 'https://mlieuwen-code.github.io/crew-board/';",
              "const APP_URL = 'https://mlieuwen-code.github.io/crew-board/dev/';", 1, "app url")
    # its own settings, so nothing carried over from the live project can be used by mistake
    for name in ("ADMIN_PIN", "CREW_CODE", "DATA_FILE_ID"):
        gs = swap(gs, "Property('%s'" % name, "Property('DEV_%s'" % name, None, name)
    for name in ("pushSubs", "vapidPublic", "vapidPrivate"):
        gs = swap(gs, "Property('%s'" % name, "Property('dev_%s'" % name, None, name)
    gs = swap(gs, "pr.setProperties({ vapidPublic: ", "pr.setProperties({ dev_vapidPublic: ", 1, "vapid set")
    gs = swap(gs, ", vapidPrivate: JSON.stringify(body.privateJwk", ", dev_vapidPrivate: JSON.stringify(body.privateJwk", 1, "vapid set")
    # never write to the real calendar
    a = gs.index("function addAwayEvent_(x) {"); b = gs.index("function emailRequest_(x) {")
    gs = gs[:a] + ("function addAwayEvent_(x) {   // DEV: nothing goes on the real calendar\n"
                   "  Logger.log('DEV: would add AWAY - ' + x.name + ' ' + x.from + ' to ' + x.to);\n"
                   "  return 'dev-' + Utilities.getUuid();\n}\n"
                   "function removeAwayEvent_(id) { Logger.log('DEV: would remove AWAY event ' + id); }\n") + gs[b:]
    gs = swap(gs, "subject: 'Time off request: '", "subject: '[DEV] Time off request: '", 1, "email subject")
    gs = swap(gs, "/**\n * Crew Job Board — Google Apps Script backend",
              "/**\n * *** DEV COPY - built by make_dev.py. Test data only. Never paste this into the live project. ***\n"
              " * Crew Job Board — Google Apps Script backend", 1, "header")
    gs += """
/** DEV: run once from the editor. Copies the live board data into the DEV data file so the screens look real.
 *  It only READS the live file. Run it again any time you want a fresh copy. */
function seedFromLive() {
  const live = DriveApp.getFilesByName(LIVE_DATA_FILE_NAME);
  if (!live.hasNext()) throw new Error('Can\\'t find "' + LIVE_DATA_FILE_NAME + '" in this Drive');
  const src = live.next(), dev = dataFile_();
  if (dev.getId() === src.getId() || dev.getName() !== DATA_FILE_NAME) throw new Error('DEV data file is wrong (' + dev.getName() + ') - stopping');
  dev.setContent(src.getBlob().getDataAsString());
  Logger.log('DEV data file refreshed from live: ' + dev.getName());
}
"""
    # belt and braces: the dev data file must really be the DEV file before anything is written
    gs = swap(gs, "function writeState_(st) { dataFile_().setContent(JSON.stringify(st)); }",
              "function writeState_(st) {\n  const f = dataFile_();\n"
              "  if (f.getName() !== DATA_FILE_NAME) throw new Error('DEV backend pointed at the wrong data file: ' + f.getName());\n"
              "  f.setContent(JSON.stringify(st));\n}", 1, "write guard")
    for bad in ("createAllDayEvent", "deleteEvent", "Property('ADMIN_PIN'", "Property('DATA_FILE_ID'", "Property('pushSubs'"):
        if bad in gs:
            sys.exit("make_dev: dev backend still contains %s - stopping" % bad)
    (out_dir / "Code.gs").write_text(gs, encoding="utf-8")
    js = (ROOT / "apps-script" / "appsscript.json").read_text(encoding="utf-8")
    js = swap(js, '"https://www.googleapis.com/auth/calendar"', '"https://www.googleapis.com/auth/calendar.readonly"', 1, "calendar scope")
    (out_dir / "appsscript.json").write_text(js, encoding="utf-8")


if __name__ == "__main__":
    DEV.mkdir(exist_ok=True)
    build_index(); build_sw(); build_manifest(); build_icons(); build_backend()
    print("dev/ built ·", "SAMPLE MODE (no dev backend yet, made-up data in the browser)" if DEV_API_URL.startswith("__") else DEV_API_URL)
