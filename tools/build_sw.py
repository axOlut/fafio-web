"""Génère sw.js : liste de tous les fichiers à garder hors ligne + version (empreinte du contenu)."""
import hashlib, os, json
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
files = []
for d, _, fs in os.walk(ROOT):
    rel = os.path.relpath(d, ROOT)
    if rel.startswith(('.git', 'tools', 'docs', 'server')) or '/.' in rel: continue
    for f in sorted(fs):
        if f in ('sw.js', 'README.md', '.nojekyll', 'CNAME') or f.startswith('.') or f.startswith('zz_') or f == 'cases.txt': continue
        files.append(os.path.normpath(os.path.join(rel, f)).replace(os.sep, '/'))
files.sort()
h = hashlib.sha256()
for f in files: h.update(f.encode()); h.update(open(os.path.join(ROOT, f), 'rb').read())
version = h.hexdigest()[:10]
# Fichiers indispensables pour ouvrir l'application : mis en cache tout de suite, pour que FAFIO
# soit installable sans attendre. Le reste (thèmes, captures, modèles) suit en arrière-plan.
CORE_EXT = ('.html', '.js', '.mjs', '.css', '.webmanifest', '.woff2', '.woff', '.ttf')
UI_FONTS = ('fonts/f_poppins_r.ttf', 'fonts/f_poppins_b.ttf', 'fonts/f_playfair_b.ttf', 'fonts/vina_sans.ttf')
def is_core(f):
    if f.startswith('fonts/'):
        return f in UI_FONTS  # les autres polices ne servent qu'aux documents exportés
    return f.endswith(CORE_EXT) or f.startswith('img/icon') or f in ('apple-touch-icon.png', 'apple-touch-icon-precomposed.png', 'img/apple-touch-icon.png', 'img/favicon.png', 'img/logo_fafio.png', 'img/bg_welcome.jpg')
core = ['./'] + [f for f in files if is_core(f)]
rest = [f for f in files if not is_core(f)]
sw = f'''// Généré par tools/build_sw.py — garde FAFIO disponible hors ligne.
const CACHE = "fafio-{version}";
const CORE = {json.dumps(core, indent=0)};
const REST = {json.dumps(rest, indent=0)};

// Chaque fichier est ajouté séparément : un fichier qui échoue (connexion coupée) ne bloque plus
// l'installation du service worker, donc l'installation de l'application.
const keep = (c, list) => Promise.allSettled(list.map((f) => c.add(new Request(f, {{ cache: "reload" }}))));

// La nouvelle version prend la main tout de suite, même sur une connexion lente :
// on n'attend pas le téléchargement des fichiers, la copie hors ligne se remplit ensuite en arrière-plan.
self.addEventListener("install", (e) => {{
    self.skipWaiting();
    e.waitUntil(caches.open(CACHE).then((c) => keep(c, ["./", "index.html"])));
}});

self.addEventListener("activate", (e) => {{
    e.waitUntil(self.clients.claim().then(() => caches.keys()).then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
    caches.open(CACHE).then((c) => keep(c, CORE).then(() => keep(c, REST)));
}});

// Réseau d'abord (la dernière version s'affiche dès qu'il y a Internet), copie locale si hors ligne.
self.addEventListener("fetch", (e) => {{
    if (e.request.method !== "GET") return;
    const url = new URL(e.request.url);
    if (url.origin !== location.origin) return;
    e.respondWith(fetch(e.request, {{ cache: "no-cache" }}).then((r) => {{
        if (r.ok) {{ const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }}
        return r;
    }}).catch(() => caches.match(e.request, {{ ignoreSearch: true }}).then((hit) => hit || caches.match("./"))));
}});
'''
open(os.path.join(ROOT, 'sw.js'), 'w').write(sw)
print(version, len(files), 'fichiers', len(core), 'essentiels')
