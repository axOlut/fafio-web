// Serveur FAFIO (Cloudflare Workers, offre gratuite) : portefeuilles de crédits (sans compte), parrainage, codes de recharge,
// paiement Mobile Money (Fapshi), assistant IA.
// IA : Workers AI de Cloudflare (liaison « AI », sans clé) ou, si un secret GEMINI_KEY est ajouté, Gemini.
// Aucun secret dans ce fichier : les clés sont des « secrets » du Worker (GEMINI_KEY, FAPSHI_USER, FAPSHI_KEY, ADMIN_TOKEN).
// Stockage : un espace KV lié sous le nom FAFIO.

// 1 crédit = 25 F ; bonus sur les gros packs. Les montants en francs n'apparaissent qu'au moment de l'achat.
const PACKS = {
    p4: { price: 100, credits: 4 },
    p11: { price: 250, credits: 11 },
    p24: { price: 500, credits: 24 },
    p50: { price: 1000, credits: 50 },
    p130: { price: 2500, credits: 130 },
};
// Nombre de crédits au choix : 25 F le crédit, sans bonus (les packs restent plus avantageux), de 100 F à 100 000 F.
const CREDIT_PRICE = 25, CUSTOM_MIN = 4, CUSTOM_MAX = 4000;
// Pack Mémoire : un mémoire entier (IA, rédaction au nombre de pages, exports illimités, kit soutenance) pour 2 000 F.
const MEMO_PRICE = 2000;
const WELCOME = 5;          // crédits offerts à la création du portefeuille
const AD_REWARD = 2;        // crédits par vidéo publicitaire regardée
const ADS_PER_DAY = 2;      // vidéos récompensées par jour
const REF_NEW = 3;          // bonus du filleul
const REF_SPONSOR = 5;      // bonus du parrain, quand le filleul fait son premier achat
const REF_PER_MONTH = 10;   // parrainages récompensés par parrain et par mois
const UNLOCK_DAYS = 7;      // un document payé se retélécharge gratuitement pendant 7 jours
const FILL_COST = { info: 1, idea: 3 };
const AI_PER_DAY = 10; // demandes d'IA gratuites par appareil et par jour
const AI_COST = 1;     // au-delà des demandes gratuites du jour : 1 crédit par demande d'aide à la rédaction
const AI_HARD = 300;   // plafond de sécurité par appareil et par jour (demandes payées comprises)
const MAX_TEXT = 6000;
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sans 0/O, 1/I/L

const json = (data, status = 200) => new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Authorization" },
});
const fail = (error, status = 400) => json({ error }, status);
const today = () => new Date().toISOString().slice(0, 10).replaceAll("-", "");

function newCode() {
    const b = crypto.getRandomValues(new Uint8Array(8));
    const s = [...b].map((x) => CODE_CHARS[x % CODE_CHARS.length]).join("");
    return `FAF-${s.slice(0, 4)}-${s.slice(4)}`;
}

async function createCode(env, credits, origin, memo = 0) {
    for (let i = 0; i < 5; i++) {
        const code = newCode();
        if (await kv(env).get("code:" + code)) continue;
        await kv(env).put("code:" + code, JSON.stringify({ credits, memo, used: false, origin, created: Date.now() }));
        return code;
    }
    throw new Error("code");
}

// ---------------------------------------------------------------- Portefeuilles (sans compte)
// Chaque appareil crée une clé secrète FAF-XXXX-XXXX-XXXX-XXXX (80 bits) : c'est aussi son code de sauvegarde.
// La saisir sur un autre appareil (ou sur le web) y ramène le solde. Aucun nom, aucun numéro.

const WALLET_RE = /^FAF(-[A-Z0-9]{4}){4}$/;
const month = () => today().slice(0, 6);

// ---------------------------------------------------------------- Stockage
// Base D1 si elle est branchée au Worker (liaison « DB » : 100 000 écritures gratuites par jour), sinon KV (1 000 par jour).
// Passage en douceur : ce qui n'est pas encore dans D1 est relu dans KV, puis recopié (portefeuilles, codes, identifiants).

const KEEP_PREFIX = /^(w|ref|code|acct|acctw):/;
let d1Ready = null;
const d1Init = (env) => d1Ready || (d1Ready = env.DB.prepare("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, exp INTEGER)").run().catch((e) => { d1Ready = null; throw e; }));
const nowSec = () => Math.floor(Date.now() / 1000);

function kv(env) {
    if (!env.DB) return env.FAFIO;
    return {
        async get(k) {
            await d1Init(env);
            const r = await env.DB.prepare("SELECT v, exp FROM kv WHERE k = ?").bind(k).first();
            if (r) return r.exp && r.exp < nowSec() ? null : r.v;
            const old = env.FAFIO ? await env.FAFIO.get(k) : null;
            if (old != null && KEEP_PREFIX.test(k)) await this.put(k, old);
            return old;
        },
        /** Remplace la valeur seulement si elle vaut encore « old » ; renvoie vrai si c'est fait. */
        async cas(k, old, v) {
            await d1Init(env);
            const r = await env.DB.prepare("UPDATE kv SET v = ? WHERE k = ? AND v = ?").bind(String(v), k, String(old)).run();
            return ((r && r.meta && r.meta.changes) ?? (r && r.changes) ?? 0) === 1;
        },
        async put(k, v, opts) {
            await d1Init(env);
            const exp = opts && opts.expirationTtl ? nowSec() + opts.expirationTtl : null;
            await env.DB.prepare("INSERT INTO kv (k, v, exp) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, exp = excluded.exp").bind(k, String(v), exp).run();
            // ménage de temps en temps : compteurs du jour et paiements expirés
            if (Math.random() < 0.01) await env.DB.prepare("DELETE FROM kv WHERE exp IS NOT NULL AND exp < ?").bind(nowSec()).run().catch(() => {});
        },
    };
}

function walletKey(body) {
    const k = String(body.device || "").trim().toUpperCase();
    return WALLET_RE.test(k) ? k : null;
}

// Écritures « tout ou rien » : un portefeuille n'est enregistré que s'il n'a pas changé entre-temps (sinon on refait le calcul
// sur la version la plus récente). Deux demandes simultanées ne peuvent donc ni perdre ni créer de crédits.
const loadedRaw = new WeakMap();
async function loadWallet(env, key) {
    const raw = await kv(env).get("w:" + key);
    if (!raw) return null;
    const w = JSON.parse(raw);
    loadedRaw.set(w, { raw, credits: w.credits, memo: w.memo || 0 });
    return w;
}
async function saveWallet(env, key, w) {
    const base = loadedRaw.get(w);
    const store = kv(env);
    const next = JSON.stringify(w);
    if (!base || !store.cas) { await store.put("w:" + key, next); loadedRaw.set(w, { raw: next, credits: w.credits, memo: w.memo || 0 }); return; }
    if (await store.cas("w:" + key, base.raw, next)) { loadedRaw.set(w, { raw: next, credits: w.credits, memo: w.memo || 0 }); return; }
    for (let i = 0; i < 6; i++) {
        const raw = await store.get("w:" + key);
        const fresh = raw ? JSON.parse(raw) : {};
        const merged = { ...fresh, ...w,
            credits: (fresh.credits || 0) + (w.credits - base.credits),
            memo: (fresh.memo || 0) + ((w.memo || 0) - base.memo),
            passDocs: { ...(fresh.passDocs || {}), ...(w.passDocs || {}) } };
        if (merged.credits < 0 || merged.memo < 0) throw new Error("solde insuffisant, réessaie");
        const nx = JSON.stringify(merged);
        if (await store.cas("w:" + key, raw, nx)) { Object.assign(w, merged); loadedRaw.set(w, { raw: nx, credits: merged.credits, memo: merged.memo }); return; }
    }
    throw new Error("trop de demandes en même temps, réessaie");
}

const REF_LEN = 3; // codes de parrainage courts : 3 caractères, lettres et chiffres (ex. K7P)

function refCode(len = REF_LEN) {
    const b = crypto.getRandomValues(new Uint8Array(len));
    return [...b].map((x) => CODE_CHARS[x % CODE_CHARS.length]).join("");
}

/** Code libre et unique ; 4 caractères seulement si les codes à 3 caractères venaient à manquer. */
async function freeRefCode(env) {
    for (let i = 0; i < 40; i++) {
        const ref = refCode(i < 30 ? REF_LEN : REF_LEN + 1);
        if (!(await kv(env).get("ref:" + ref))) return ref;
    }
    return refCode(REF_LEN + 2);
}

/** Portefeuille de l'appareil ; créé au premier appel avec les crédits de bienvenue (+ les anciens crédits locaux, plafonnés). */
async function getWallet(env, key, migrate = 0) {
    let w = await loadWallet(env, key);
    if (w) {
        // Anciens codes à 6 caractères : l'appareil reçoit un code court, l'ancien reste valable.
        if (w.ref && w.ref.length > REF_LEN + 1) {
            w.ref = await freeRefCode(env);
            await kv(env).put("ref:" + w.ref, key);
            await saveWallet(env, key, w);
        }
        return w;
    }
    const ref = await freeRefCode(env);
    w = { credits: WELCOME + Math.max(0, Math.min(50, parseInt(migrate, 10) || 0)), created: Date.now(), ref, by: null, first: false, ads: { day: "", n: 0 } };
    await kv(env).put("ref:" + ref, key);
    await saveWallet(env, key, w);
    await stat(env, "new_user");
    return w;
}

const view = (w) => ({
    credits: w.credits,
    ref: w.ref,
    adsLeft: w.ads && w.ads.day === today() ? Math.max(0, ADS_PER_DAY - w.ads.n) : ADS_PER_DAY,
    canRefer: !w.by && !w.first,
    referred: !!w.by,
    memo: w.memo || 0,
    passes: Object.keys(w.passDocs || {}).slice(-60),
});
/** Le Pack Mémoire couvre-t-il ce document ? */
const hasPass = (w, doc) => !!(w && doc && w.passDocs && w.passDocs[String(doc).slice(0, 60)]);

async function wallet(env, body) {
    const key = walletKey(body);
    if (!key) return fail("portefeuille invalide");
    return json(view(await getWallet(env, key, body.migrate)));
}

/** Premier document : après lui, un code de parrainage ne peut plus être saisi. */
async function firstDocument(env, w) {
    if (!w.first) w.first = true;
}

/** Premier achat du filleul : le parrain reçoit son bonus (plafonné par mois). */
async function firstPurchase(env, w) {
    if (w.bought) return;
    w.bought = true;
    if (!w.by) return;
    const sponsor = await loadWallet(env, w.by);
    if (!sponsor) return;
    const m = month();
    sponsor.refs = sponsor.refs && sponsor.refs.m === m ? sponsor.refs : { m, n: 0 };
    if (sponsor.refs.n >= REF_PER_MONTH) return;
    sponsor.refs.n++;
    sponsor.credits += REF_SPONSOR;
    await saveWallet(env, w.by, sponsor);
}

/**
 * Téléchargement d'un document : cost = crédits demandés (0 pour un PDF gratuit avec la mention FAFIO).
 * Un document payé se retélécharge gratuitement pendant UNLOCK_DAYS ; s'il grossit, seule la différence est demandée.
 */
async function spend(env, body) {
    const key = walletKey(body);
    if (!key) return fail("portefeuille invalide");
    const doc = String(body.doc || "").slice(0, 60);
    const cost = Math.max(0, Math.min(20, parseInt(body.cost, 10) || 0));
    const w = await getWallet(env, key);
    let charged = 0;
    if (cost > 0 && doc && !hasPass(w, doc)) {
        const uk = `u:${key}:${doc}`;
        const raw = await kv(env).get(uk);
        const u = raw ? JSON.parse(raw) : null;
        const paid = u && u.until > Date.now() ? u.paid : 0;
        const need = Math.max(0, cost - paid);
        if (need > w.credits) return json({ error: "crédits insuffisants", need, ...view(w) }, 402);
        if (need > 0) {
            w.credits -= need; charged = need;
            await kv(env).put(uk, JSON.stringify({ paid: cost, until: Date.now() + UNLOCK_DAYS * 86400000 }), { expirationTtl: UNLOCK_DAYS * 86400 + 3600 });
        }
    }
    await firstDocument(env, w);
    await saveWallet(env, key, w);
    return json({ charged, ...view(w) });
}

/** Vidéo publicitaire regardée jusqu'au bout (application Android). */
async function reward(env, body) {
    const key = walletKey(body);
    if (!key) return fail("portefeuille invalide");
    const w = await getWallet(env, key);
    const d = today();
    if (!w.ads || w.ads.day !== d) w.ads = { day: d, n: 0 };
    if (w.ads.n >= ADS_PER_DAY) return json({ error: `limite de ${ADS_PER_DAY} vidéos par jour atteinte`, ...view(w) }, 429);
    w.ads.n++;
    w.credits += AD_REWARD;
    await saveWallet(env, key, w);
    return json({ added: AD_REWARD, ...view(w) });
}

/** Code de parrainage d'un ami : seulement avant le premier document, une seule fois. */
async function referral(env, body) {
    const key = walletKey(body);
    if (!key) return fail("portefeuille invalide");
    const code = String(body.code || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    const w = await getWallet(env, key);
    if (w.by) return fail("un code de parrainage a déjà été utilisé sur cet appareil", 409);
    if (w.first) return fail("le code de parrainage se saisit avant le premier document", 409);
    const sponsor = await kv(env).get("ref:" + code);
    if (!sponsor) return fail("code de parrainage inconnu", 404);
    if (sponsor === key) return fail("tu ne peux pas utiliser ton propre code", 409);
    w.by = sponsor;
    w.credits += REF_NEW;
    await saveWallet(env, key, w);
    return json({ added: REF_NEW, ...view(w) });
}

/** Restauration : le solde de l'appareil actuel rejoint le portefeuille sauvegardé, qui devient celui de l'appareil. */
async function restore(env, body) {
    const target = String(body.code || "").trim().toUpperCase();
    if (!WALLET_RE.test(target)) return fail("code de sauvegarde invalide");
    const t = await loadWallet(env, target);
    if (!t) return fail("code de sauvegarde inconnu", 404);
    const key = walletKey(body);
    if (key && key !== target) {
        const cur = await loadWallet(env, key);
        if (cur && cur.credits > 0) {
            t.credits += cur.credits;
            cur.credits = 0;
            await saveWallet(env, key, cur);
        }
    }
    await saveWallet(env, target, t);
    return json({ key: target, ...view(t) });
}

/** Mode test (variable TEST_CREDITS = 1 dans Cloudflare) : +5 crédits, 3 fois par jour au plus. */
async function testCredits(env, body) {
    if (env.TEST_CREDITS !== "1") return fail("mode test désactivé", 403);
    const key = walletKey(body);
    if (!key) return fail("portefeuille invalide");
    const w = await getWallet(env, key);
    const d = today();
    w.test = w.test && w.test.day === d ? w.test : { day: d, n: 0 };
    if (w.test.n >= 3) return fail("limite du mode test atteinte pour aujourd'hui", 429);
    w.test.n++;
    w.credits += 5;
    await saveWallet(env, key, w);
    return json({ added: 5, ...view(w) });
}

// ---------------------------------------------------------------- Codes de recharge

async function redeem(env, body) {
    const code = String(body.code || "").trim().toUpperCase();
    const device = String(body.device || "").slice(0, 40);
    if (!/^FAF-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) return fail(WALLET_RE.test(code) ? "c'est un code de sauvegarde : utilise « Restaurer mes crédits »" : "code invalide");
    const raw = await kv(env).get("code:" + code);
    if (!raw) return fail("code inconnu", 404);
    const c = JSON.parse(raw);
    if (c.used) return fail("code déjà utilisé", 409);
    c.used = true; c.device = device; c.usedAt = Date.now();
    // Le code n'est pris que s'il est encore libre à cet instant précis : deux personnes en même temps → une seule l'obtient
    const store = kv(env);
    if (store.cas) { if (!(await store.cas("code:" + code, raw, JSON.stringify(c)))) return fail("code déjà utilisé", 409); }
    else await store.put("code:" + code, JSON.stringify(c));
    const key = walletKey(body);
    if (key) {
        const w = await getWallet(env, key);
        w.credits += c.credits;
        if (c.memo) w.memo = (w.memo || 0) + c.memo;
        await firstPurchase(env, w);
        await saveWallet(env, key, w);
        return json({ added: c.credits, memoAdded: c.memo || 0, ...view(w) });
    }
    return json({ added: c.credits, credits: c.credits });
}

/** Codes créés à la main (vente par WhatsApp avant la passerelle) : Authorization: Bearer ADMIN_TOKEN. */
async function adminCodes(env, req, body) {
    const auth = req.headers.get("Authorization") || "";
    if (!env.ADMIN_TOKEN || auth !== "Bearer " + env.ADMIN_TOKEN) return fail("non autorisé", 401);
    const credits = Math.max(1, Math.min(500, parseInt(body.credits, 10) || 0));
    const count = Math.max(1, Math.min(50, parseInt(body.count, 10) || 1));
    const codes = [];
    for (let i = 0; i < count; i++) codes.push(await createCode(env, credits, "admin"));
    return json({ codes, credits });
}

/**
 * Accès propriétaire (caché dans « À propos ») : avec le mot de passe ADMIN_TOKEN (secret Cloudflare),
 * ajoute des crédits à son propre portefeuille ou crée un code pour un proche (crédits et/ou Pack Mémoire).
 * 5 essais faux par jour et par adresse, puis blocage ; au-delà de 20 essais faux par jour au total, tout est bloqué.
 */
/** Vérifie le mot de passe propriétaire (ADMIN_TOKEN) avec blocage après trop d'essais. Renvoie une réponse d'erreur, ou null si c'est bon. */
async function ownerAuth(env, body, req) {
    if (!env.ADMIN_TOKEN || String(env.ADMIN_TOKEN).length < 8) return fail("accès propriétaire non configuré", 503);
    const ip = String(req.headers.get("CF-Connecting-IP") || "anon").slice(0, 60);
    const ipKey = `adminfail:${ip}:${today()}`, allKey = `adminfail:all:${today()}`;
    const ipFails = parseInt((await kv(env).get(ipKey)) || "0", 10), allFails = parseInt((await kv(env).get(allKey)) || "0", 10);
    if (ipFails >= 5 || allFails >= 20) return fail("trop d'essais, réessaie demain", 429);
    const given = String(body.secret || ""), real = String(env.ADMIN_TOKEN);
    let diff = given.length ^ real.length;
    for (let i = 0; i < real.length; i++) diff |= real.charCodeAt(i) ^ (given.charCodeAt(i) || 0);
    if (diff !== 0) {
        await kv(env).put(ipKey, String(ipFails + 1), { expirationTtl: 60 * 60 * 26 });
        await kv(env).put(allKey, String(allFails + 1), { expirationTtl: 60 * 60 * 26 });
        return fail("mot de passe incorrect", 401);
    }
    return null;
}

async function adminGrant(env, body, req) {
    const denied = await ownerAuth(env, body, req);
    if (denied) return denied;
    const credits = Math.max(0, Math.min(2000, parseInt(body.credits, 10) || 0));
    const memo = Math.max(0, Math.min(5, parseInt(body.memo, 10) || 0));
    if (body.mode === "check") return json({ ok: true });
    if (!credits && !memo) return fail("indique un nombre de crédits ou de Pack Mémoire");
    if (body.mode === "code") {
        const code = await createCode(env, credits, "owner", memo);
        await stat(env, "gift_credits", credits);
        if (memo) await stat(env, "gift_memo", memo);
        return json({ code, credits, memo });
    }
    const key = walletKey(body);
    if (!key) return fail("portefeuille invalide");
    const w = await getWallet(env, key);
    w.credits += credits;
    if (memo) w.memo = (w.memo || 0) + memo;
    await saveWallet(env, key, w);
    return json({ added: credits, memoAdded: memo, ...view(w) });
}

// ---------------------------------------------------------------- Statistiques (tableau de bord privé du propriétaire)
// Seulement des compteurs par jour (aucun contenu, aucune donnée personnelle) : appareils actifs, documents, aides, recettes.

let statReady = null;
const statInit = (env) => statReady || (statReady = env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS stat (day TEXT NOT NULL, name TEXT NOT NULL, n REAL NOT NULL DEFAULT 0, PRIMARY KEY (day, name))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS seen (day TEXT NOT NULL, w TEXT NOT NULL, PRIMARY KEY (day, w))"),
]).catch((e) => { statReady = null; throw e; }));

/** Ajoute n au compteur du jour. Ne bloque jamais la demande en cas d'erreur. */
async function stat(env, name, n = 1) {
    if (!env.DB || !n) return;
    try {
        await statInit(env);
        await env.DB.prepare("INSERT INTO stat (day, name, n) VALUES (?, ?, ?) ON CONFLICT(day, name) DO UPDATE SET n = n + excluded.n").bind(today(), name, n).run();
    } catch (e) { /* statistiques facultatives */ }
}

/** Appareil actif aujourd'hui (compté une seule fois par jour), web ou application Android. */
const seenCache = new Set();
async function seen(env, key, req) {
    if (!env.DB || !key) return;
    const id = today() + key;
    if (seenCache.has(id)) return;
    if (seenCache.size > 20000) seenCache.clear();
    try {
        await statInit(env);
        const r = await env.DB.prepare("INSERT OR IGNORE INTO seen (day, w) VALUES (?, ?)").bind(today(), key).run();
        seenCache.add(id);
        if (((r && r.meta && r.meta.changes) ?? (r && r.changes) ?? 0) === 1) {
            const ua = String(req.headers.get("User-Agent") || "");
            await stat(env, "active");
            await stat(env, /Dalvik|okhttp/i.test(ua) ? "active_android" : "active_web");
        }
    } catch (e) { /* statistiques facultatives */ }
}

/** Tableau de bord : séries par jour sur [days] jours et chiffres totaux. */
async function ownerStats(env, body, req) {
    const denied = await ownerAuth(env, body, req);
    if (denied) return denied;
    if (!env.DB) return fail("base D1 non branchée", 503);
    await statInit(env);
    await d1Init(env);
    const days = Math.max(7, Math.min(366, parseInt(body.days, 10) || 30));
    const from = new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10).replaceAll("-", "");
    // Recettes déjà encaissées avant la mise en place des statistiques : reprises une fois depuis les paiements (30 derniers jours)
    if (!(await env.DB.prepare("SELECT 1 FROM stat WHERE day = '0' AND name = 'backfill'").first())) {
        const { results: txs = [] } = await env.DB.prepare("SELECT v FROM kv WHERE k LIKE 'tx:%'").all();
        for (const { v } of txs) {
            try {
                const t = JSON.parse(v);
                if (!t.code) continue;
                const d = new Date(t.paid || t.created).toISOString().slice(0, 10).replaceAll("-", "");
                for (const [name, n] of [["revenue", t.price || 0], ["pay", 1], ["memo_sold", t.memo || 0]]) if (n) {
                    await env.DB.prepare("INSERT INTO stat (day, name, n) VALUES (?, ?, ?) ON CONFLICT(day, name) DO UPDATE SET n = n + excluded.n").bind(d, name, n).run();
                }
            } catch (e) { /* paiement illisible : ignoré */ }
        }
        await env.DB.prepare("INSERT OR IGNORE INTO stat (day, name, n) VALUES ('0', 'backfill', 1)").run();
    }
    const series = {};
    const { results: rows = [] } = await env.DB.prepare("SELECT day, name, n FROM stat WHERE day >= ? AND day <> '0'").bind(from).all();
    for (const r of rows) (series[r.name] = series[r.name] || {})[r.day] = r.n;
    // Nouveaux utilisateurs : date de création de chaque portefeuille (historique complet)
    const { results: born = [] } = await env.DB.prepare(
        "SELECT strftime('%Y%m%d', CAST(json_extract(v, '$.created') AS INTEGER) / 1000, 'unixepoch') AS d, COUNT(*) AS c FROM kv WHERE k LIKE 'w:%' GROUP BY d").all();
    series.new_users = {};
    let users = 0, before = 0;
    for (const r of born) { users += r.c; if (r.d >= from) series.new_users[r.d] = r.c; else before += r.c; }
    const tot = await env.DB.prepare(
        "SELECT COALESCE(SUM(json_extract(v, '$.credits')), 0) AS credits, COALESCE(SUM(json_extract(v, '$.memo')), 0) AS memo FROM kv WHERE k LIKE 'w:%'").first();
    const all = await env.DB.prepare("SELECT name, SUM(n) AS n FROM stat WHERE day <> '0' GROUP BY name").all();
    const sums = Object.fromEntries((all.results || []).map((r) => [r.name, r.n]));
    const month = today().slice(0, 6);
    const m = await env.DB.prepare("SELECT COALESCE(SUM(n), 0) AS n FROM stat WHERE name = 'revenue' AND day LIKE ?").bind(month + "%").first();
    const accounts = await env.DB.prepare("SELECT COUNT(*) AS c FROM kv WHERE k LIKE 'acct:%'").first();
    return json({
        from, days, today: today(), series,
        totals: { users, usersBefore: before, creditsHeld: tot.credits, memoUnused: tot.memo, accounts: accounts.c, revenueMonth: m.n, ...sums },
        note: "Les utilisateurs déjà créés avant la base D1 apparaissent au fur et à mesure qu'ils rouvrent FAFIO.",
    });
}

// ---------------------------------------------------------------- Paiement Mobile Money (Fapshi)

const fapshiBase = (env) => (env.FAPSHI_SANDBOX === "1" ? "https://sandbox.fapshi.com" : "https://live.fapshi.com");

async function fapshi(env, path, init = {}) {
    const r = await fetch(fapshiBase(env) + path, {
        ...init,
        headers: { "Content-Type": "application/json", apiuser: env.FAPSHI_USER || "", apikey: env.FAPSHI_KEY || "", ...(init.headers || {}) },
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.message || "Fapshi " + r.status);
    return data;
}

/** Offre choisie : un pack, ou un nombre de crédits libre (« custom »). */
function offerOf(body) {
    if (body.pack === "memoire") return { price: MEMO_PRICE, credits: 0, memo: 1 };
    if (body.pack === "custom") {
        const n = Math.floor(Number(body.credits));
        if (!Number.isFinite(n) || n < CUSTOM_MIN || n > CUSTOM_MAX) return null;
        return { price: n * CREDIT_PRICE, credits: n };
    }
    return PACKS[body.pack] || null;
}

async function payInit(env, body) {
    const pack = offerOf(body);
    if (!pack) return fail("offre inconnue");
    if (!env.FAPSHI_USER || !env.FAPSHI_KEY) return fail("paiement pas encore activé", 503);
    const externalId = "fafio-" + Date.now().toString(36);
    const data = await fapshi(env, "/initiate-pay", {
        method: "POST",
        body: JSON.stringify({ amount: pack.price, externalId, message: pack.memo ? "FAFIO : Pack Mémoire" : `FAFIO : ${pack.credits} crédits`, redirectUrl: String(body.redirect || "") }),
    });
    await kv(env).put("tx:" + data.transId, JSON.stringify({ pack: body.pack, credits: pack.credits, memo: pack.memo || 0, price: pack.price, status: "PENDING", created: Date.now() }), { expirationTtl: 60 * 60 * 24 * 30 });
    return json({ link: data.link, tx: data.transId });
}

/** Vérifie le paiement auprès de Fapshi (on ne croit jamais le corps du message reçu) et crée le code une seule fois. */
async function settle(env, transId) {
    const raw = await kv(env).get("tx:" + transId);
    if (!raw) return null;
    const tx = JSON.parse(raw);
    if (tx.code || tx.status === "FAILED" || tx.status === "EXPIRED") return tx;
    const st = await fapshi(env, "/payment-status/" + encodeURIComponent(transId));
    tx.status = st.status;
    if (st.status === "SUCCESSFUL" && !tx.code && Number(st.amount) >= (tx.price || (PACKS[tx.pack] || {}).price || Infinity)) {
        tx.code = await createCode(env, tx.credits, "fapshi:" + transId, tx.memo || 0);
        tx.paid = Date.now();
        await stat(env, "revenue", tx.price || 0);
        await stat(env, "pay");
        if (tx.memo) await stat(env, "memo_sold", tx.memo);
    }
    await kv(env).put("tx:" + transId, JSON.stringify(tx), { expirationTtl: 60 * 60 * 24 * 30 });
    return tx;
}

/** Active un Pack Mémoire acheté sur un mémoire précis. */
async function passUse(env, body) {
    const key = walletKey(body);
    const doc = String(body.doc || "").slice(0, 60);
    if (!key || !doc) return fail("document inconnu");
    const w = await getWallet(env, key);
    if (!hasPass(w, doc)) {
        if (!(w.memo > 0)) return json({ error: "aucun Pack Mémoire disponible", needMemo: 1, ...view(w) }, 402);
        w.memo -= 1;
        w.passDocs = { ...(w.passDocs || {}), [doc]: Date.now() };
        await saveWallet(env, key, w);
    }
    return json({ ok: true, ...view(w) });
}

/** Les diapositives de soutenance créées depuis un mémoire profitent du même Pack Mémoire. */
async function passLink(env, body) {
    const key = walletKey(body);
    const doc = String(body.doc || "").slice(0, 60), to = String(body.to || "").slice(0, 60);
    if (!key || !doc || !to) return fail("document inconnu");
    const w = await getWallet(env, key);
    if (!hasPass(w, doc)) return fail("pas de Pack Mémoire sur ce mémoire", 403);
    const linked = Object.values(w.passDocs).filter((v) => v === "from:" + doc).length;
    if (!w.passDocs[to] && linked < 5) { w.passDocs[to] = "from:" + doc; await saveWallet(env, key, w); }
    return json({ ok: true, ...view(w) });
}

async function payWebhook(env, body) {
    if (body && body.transId) await settle(env, String(body.transId));
    return json({ ok: true });
}

async function payStatus(env, url) {
    const transId = url.searchParams.get("tx") || "";
    const tx = await settle(env, transId);
    if (!tx) return fail("paiement inconnu", 404);
    return json({ status: tx.status, code: tx.code || null, credits: tx.credits, memo: tx.memo || 0 });
}

// ---------------------------------------------------------------- Assistant de rédaction (Workers AI ou Gemini)

const RULES = "Réponds uniquement avec le texte demandé, sans introduction ni commentaire. Garde la langue du texte (sauf traduction). "
    + "Garde intactes les formules entre $…$ ou $$…$$, les lignes qui commencent par # (titres) ou - (puces) et les repères [[…]]. "
    + "N'invente ni chiffre, ni source, ni citation.";
const TASKS = {
    improve: "Améliore la formulation du texte de cette rubrique : phrases claires, vocabulaire précis, ton qui convient à ce type de document et à cette rubrique. Garde le sens, les informations et à peu près la longueur.",
    fix: "Corrige l'orthographe, la grammaire, la conjugaison et la ponctuation de ce texte. Ne change rien d'autre.",
    expand: "L'utilisateur a noté des éléments (mots-clés, liste, notes) pour cette rubrique. Transforme-les en phrases bien tournées pour CETTE rubrique de CE document, "
        + "en reprenant uniquement ses éléments, dans l'ordre. Parle de la personne, de l'organisme ou du sujet du document, jamais des éléments en général : "
        + "pas de définition, pas d'explication encyclopédique, pas de titres. Longueur adaptée à la rubrique (pour un CV ou une lettre : court et percutant).",
    summarize: "Résume ce texte en gardant les idées principales, dans une longueur adaptée à la rubrique.",
    translate: "Traduis ce texte en anglais, dans le ton qui convient à ce type de document (par exemple un abstract pour un mémoire, un CV en anglais pour un CV).",
    // Aide par rubrique : l'IA connaît le document, la rubrique et ce qui est déjà rempli ailleurs.
    continue: "L'utilisateur a commencé à écrire cette rubrique et a perdu le fil. Écris UNIQUEMENT la suite immédiate de son texte, "
        + "dans son style et sa langue, pour terminer la phrase ou l'idée en cours (une à trois phrases). Ne répète pas ce qui est déjà écrit. "
        + "Si le texte s'arrête au milieu d'un mot ou d'une phrase, commence exactement là où il s'arrête.",
    complete: "L'utilisateur a commencé cette rubrique. Écris UNIQUEMENT la suite qui manque pour qu'elle soit complète et cohérente, "
        + "en développant l'idée de départ et en restant cohérent avec le reste du document. Ne répète pas ce qui est déjà écrit.",
    write: "Rédige le contenu de cette rubrique pour ce document, à partir de son intitulé et des informations déjà remplies ailleurs. "
        + "Reste cohérent avec le thème et le type de document.",
    clean: "Ce texte a été dicté à voix haute puis transcrit automatiquement. Mets-le au propre : enlève les hésitations (euh, hum, ben), "
        + "les répétitions et les faux départs, rétablis la ponctuation, les majuscules et les mots mal reconnus quand le sens est évident "
        + "(aide-toi de la rubrique et du document). Garde exactement les idées, la personne (je, nous) et la langue ; n'ajoute aucune idée.",
    // Accompagnement du mémoire (sujet, problématique, plan) et kit soutenance
    topics: "L'utilisateur prépare un mémoire. À partir de sa filière et de son domaine, propose exactement 5 sujets de mémoire précis, réalistes "
        + "pour un étudiant (terrain accessible, données faciles à recueillir) et formulés comme de vrais intitulés. Un sujet par ligne, sans numéro ni tiret.",
    problem: "À partir de ce sujet de mémoire, rédige : la problématique (une question centrale), 3 questions de recherche, 3 hypothèses, "
        + "l'objectif général et 3 objectifs spécifiques. Présente chaque partie avec un titre « # Problématique », « # Questions de recherche », "
        + "« # Hypothèses », « # Objectifs », puis une ligne par élément commençant par « - ».",
    plan: "Propose le plan détaillé de ce mémoire, conforme aux usages universitaires (cadre théorique, méthodologie, résultats et analyse, discussion). "
        + "Format strict : pour chaque chapitre une ligne « ## Titre du chapitre », puis ses sous-parties, une par ligne, commençant par « # ». "
        + "Entre 3 et 5 chapitres, 2 à 4 sous-parties par chapitre. Pas d'introduction ni de conclusion générales (elles ont leurs propres rubriques).",
    jury: "Voici le résumé d'un mémoire. Liste les 20 questions que le jury posera le plus probablement lors de la soutenance (sur la problématique, "
        + "la méthode, les résultats, les limites, les perspectives). Pour chaque question, une ligne « Q : … » puis une ligne « Piste : … » "
        + "avec une piste de réponse courte et concrète tirée du mémoire.",
    speech: "Voici le résumé d'un mémoire. Rédige le texte que l'étudiant dira à l'oral pour présenter son mémoire devant le jury, "
        + "au rythme d'environ 130 mots par minute pour la durée indiquée : salutations au jury, contexte, problématique, méthode, principaux résultats, "
        + "limites, conclusion et remerciements. Phrases simples et naturelles à dire à voix haute, avec des titres « # » pour chaque partie.",
    ideas: "Propose exactement 3 contenus différents et prêts à l'emploi pour cette rubrique, cohérents avec le document. "
        + "Si la rubrique contient déjà un début, chaque proposition est une suite possible de ce début (sans le répéter). "
        + "Sépare les 3 propositions par une ligne contenant seulement ---. Pas de numéro, pas de titre.",
};
/** Tâches qui travaillent sur une rubrique précise (le texte peut être vide pour write et ideas). */
const FIELD_TASKS = new Set(["continue", "complete", "write", "ideas", "clean"]);
/** Tâches de réécriture : elles reçoivent aussi le document et la rubrique quand l'application les envoie. */
const REWRITE_TASKS = new Set(["improve", "fix", "expand", "summarize", "translate"]);
/** Consignes propres au type de document, pour que l'IA reste dans le cadre de la rubrique. */
const DOC_GUIDE = [
    [/\bcv\b|curriculum|résumé professionnel/i, "C'est un CV : style CV, phrases courtes et concrètes qui parlent du candidat (à la première personne ou sans sujet). "
        + "Pour les centres d'intérêt, loisirs, qualités ou compétences : une courte phrase par élément qui montre ce que cela dit du candidat (ce qu'il y fait, ce que cela lui apporte), jamais une définition du loisir."],
    [/lettre|motivation|demande|courrier/i, "C'est une lettre : ton poli et direct, à la première personne, phrases adressées au destinataire."],
    [/stage/i, "C'est un rapport de stage : ton professionnel, parle de l'entreprise, des tâches réalisées et de ce que le stagiaire a appris."],
    [/mémoire|thèse|memoire/i, "C'est un mémoire universitaire : ton académique, précis, sans affirmations non justifiées."],
    [/exposé|expose|présentation|tpe|pitch/i, "C'est un exposé ou une présentation : phrases claires, faciles à dire à l'oral, sur le sujet de l'exposé."],
    [/réunion|compte[- ]rendu|procès/i, "C'est un compte rendu : style neutre et factuel, au passé, qui rapporte ce qui a été dit et décidé."],
    [/attestation|certificat/i, "C'est une attestation : style administratif, formules officielles et sobres."],
];
const guideFor = (doc) => (DOC_GUIDE.find(([re]) => re.test(String(doc || ""))) || [null, ""])[1];
const KIND_RULE = {
    line: "La rubrique est un champ d'une seule ligne : réponds par une seule ligne courte, sans point final inutile.",
    list: "La rubrique est une liste : un élément par ligne, sans tiret ni puce ni numéro.",
    text: "La rubrique est un texte libre : écris des phrases complètes, en paragraphes si besoin.",
};

/** Compteur des demandes d'IA du jour pour l'appareil. Le remplissage est payé en crédits : seul le plafond de sécurité l'arrête. */
async function takeQuota(env, body, req) {
    const who = String(body.device || req.headers.get("CF-Connecting-IP") || "anon").slice(0, 40);
    const key = `ai:${who}:${today()}`;
    const used = parseInt((await kv(env).get(key)) || "0", 10);
    if (used >= AI_HARD) return null;
    await kv(env).put(key, String(used + 1), { expirationTtl: 60 * 60 * 48 });
    return used;
}

async function ai(env, body, req) {
    const task = TASKS[body.task];
    const text = String(body.text || "").slice(0, MAX_TEXT).trim();
    if (!task) return fail("tâche inconnue");
    const field = FIELD_TASKS.has(body.task);
    if (!text && !(body.task === "write" || body.task === "ideas")) return fail("texte vide");
    if (!env.GEMINI_KEY && !env.AI) return fail("assistant pas encore activé", 503);
    // Demandes gratuites du jour, puis 1 crédit par demande
    const who = String(body.device || req.headers.get("CF-Connecting-IP") || "anon").slice(0, 40);
    const qKey = `ai:${who}:${today()}`;
    const used = parseInt((await kv(env).get(qKey)) || "0", 10);
    if (used >= AI_HARD) return fail("trop de demandes aujourd'hui, reviens demain", 429);
    const key = walletKey(body);
    let w = null;
    let free = used < AI_PER_DAY;
    if (!free && key && body.docId) { w = await getWallet(env, key); free = hasPass(w, body.docId); }
    if (!free) {
        if (!key) return fail(`limite de ${AI_PER_DAY} demandes gratuites par jour atteinte, reviens demain`, 429);
        w = w || await getWallet(env, key);
        if (w.credits < AI_COST) return json({ error: "crédits insuffisants", need: AI_COST, ...view(w) }, 402);
    }
    let system = task + " " + RULES;
    let user = text;
    const withCtx = field || (REWRITE_TASKS.has(body.task) && (body.doc || body.field));
    if (withCtx) {
        const guide = guideFor(body.doc);
        system += " Reste strictement dans le cadre de la rubrique et du type de document indiqués : ne change pas de sujet, n'écris pas un exposé ni des définitions si la rubrique ne le demande pas."
            + (guide ? " " + guide : "");
    }
    if (withCtx) {
        const lang = LANG_NAME[body.lang] || "français";
        system += " " + (KIND_RULE[body.kind] || KIND_RULE.text) + ` Écris en ${lang} si la rubrique est vide.`;
        const ctx = String(body.context || "").slice(0, 4000).trim();
        user = `Document : ${String(body.doc || "").slice(0, 120)}\nRubrique : ${String(body.field || "").slice(0, 160)}`
            + (body.hint ? `\nConsigne de la rubrique : ${String(body.hint).slice(0, 300)}` : "")
            + (ctx ? `\n\nDéjà rempli dans le document :\n${ctx}` : "")
            + `\n\nTexte actuel de la rubrique :\n${text || "(vide)"}`;
    }
    let out;
    try {
        if (!env.GEMINI_KEY) {
            // IA intégrée de Cloudflare : incluse dans l'offre gratuite (10 000 « neurones » par jour), aucune clé à gérer
            const res = await env.AI.run(env.AI_MODEL || "@cf/mistralai/mistral-small-3.1-24b-instruct", {
                messages: [{ role: "system", content: system }, { role: "user", content: user }],
                max_tokens: 2048, temperature: field && body.task !== "clean" ? 0.7 : 0.4,
            });
            out = String((res && res.response) || "").trim();
        } else {
            out = await gemini(env, system, [{ text: user }], false, field && body.task !== "clean" ? 0.7 : 0.4);
        }
    } catch (e) {
        return fail(String(e.message || e), 502);
    }
    if (!out) return fail("aucune réponse", 502);
    // Aucune demande n'est comptée ni payée si l'IA n'a rien rendu
    await kv(env).put(qKey, String(used + 1), { expirationTtl: 60 * 60 * 48 });
    let charged = 0;
    if (!free) {
        w = await getWallet(env, key);
        w.credits -= AI_COST; charged = AI_COST;
        await saveWallet(env, key, w);
    }
    const res = { text: out, left: Math.max(0, AI_PER_DAY - used - 1), charged, ...(w ? view(w) : {}) };
    if (body.task === "ideas") res.ideas = out.split(/\n\s*-{3,}\s*\n|^\s*-{3,}\s*$/m).map((x) => x.trim()).filter((x) => x).slice(0, 3);
    return json(res);
}

async function gemini(env, system, parts, asJson, temp = 0.4, maxTokens = 4096) {
    const model = env.GEMINI_MODEL || "gemini-3.5-flash-lite";
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_KEY },
        body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: "user", parts }],
            generationConfig: { temperature: asJson ? 0.1 : temp, maxOutputTokens: maxTokens, ...(asJson ? { responseMimeType: "application/json" } : {}) },
        }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((data.error && data.error.message) || "IA indisponible");
    return ((data.candidates || [])[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
}

// ---------------------------------------------------------------- Remplissage automatique d'un formulaire

const FILL_FILES = 4;
const LANG_NAME = { fr: "français", en: "anglais", ar: "arabe" };

function bytesOf(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}

/** Extrait l'objet JSON d'une réponse de modèle (avec ou sans ``` autour). */
function parseJsonReply(out) {
    if (out && typeof out === "object") return out;
    const txt = String(out || "");
    const a = txt.indexOf("{"), b = txt.lastIndexOf("}");
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(txt.slice(a, b + 1)); } catch (e) { return null; }
}

/** Ne garde que les champs du formulaire, en texte. */
// ---------------------------------------------------------------- Consignes chiffrées de l'utilisateur
// « 50 questions », « 300 mots », « 1500 caractères », « 200 pages », « 12 diapositives » : si c'est précisé, c'est obligatoire.

const MAX_ITEMS = 400;
const WORDS_PER_PAGE = 650;      // page A4 de FAFIO (mesuré sur l'aperçu réel), l'application ajuste ensuite au nombre de pages exact
const FREE_WORDS = 6500;         // environ 10 pages comprises dans le prix du remplissage
const WORDS_PER_CREDIT = 6500;   // ensuite 1 crédit par tranche d'environ 10 pages
const NUM_RE = "(\\d{1,3}(?:[ .\\u00a0\\u202f]\\d{3})+|\\d+)";
const plain = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const toInt = (x) => parseInt(String(x).replace(/[ .  ]/g, ""), 10) || 0;
const ITEM_WORDS = "questions?|diapositives?|slides?|chapitres?|chapters?|parties?|sections?|lignes?|rows?|points?|elements?|items?|exercices?|exercises?|etapes?|steps?|taches?|tasks?|criteres?|criteria|experiences?|competences?|skills?|idees?|ideas?|entrees?|entries|activites?|activities|objectifs?|objectives?|hypotheses?|recommandations?|recommendations?|annexes?|figures?|tableaux?|tables?";

function targetsOf(text) {
    const t = plain(text);
    const one = (unit) => { const m = new RegExp(NUM_RE + "\\s*(?:de\\s+|d')?(?:" + unit + ")\\b").exec(t); return m ? toInt(m[1]) : 0; };
    const items = [];
    const re = new RegExp(NUM_RE + "\\s+(?:de\\s+|d')?(?:\\w+\\s+)?(" + ITEM_WORDS + ")\\b", "g");
    let m;
    while ((m = re.exec(t))) { const n = toInt(m[1]); if (n > 0 && n <= MAX_ITEMS) items.push({ n, word: m[2] }); }
    const pages = one("pages?");
    let words = one("mots|words|كلمة");
    if (!words && pages) words = pages * WORDS_PER_PAGE;
    return { items, words: Math.min(words, 300000), chars: one("caracteres|characters|signes|حرف"), pages };
}
const hasTargets = (tg) => !!(tg && (tg.items.length || tg.words || tg.chars));

/** Rattache « 50 questions » au groupe du formulaire qui correspond (Questions, Diapositives, Chapitres…). */
function groupTargets(tg, schema) {
    const groups = (schema.groups || []).filter((g) => g.id !== "figures");
    const out = {};
    for (const { n, word } of tg.items) {
        const stem = plain(word).slice(0, 5);
        let g = groups.find((x) => plain(x.id).startsWith(stem) || plain(x.label).split(/\W+/).some((w) => w.startsWith(stem)));
        if (!g && groups.length === 1 && /^(point|eleme|item|entre|ligne|row)/.test(stem)) g = groups[0];
        if (g && !out[g.id]) out[g.id] = n;
    }
    return out;
}

function targetsRule(tg, counts, schema) {
    if (!hasTargets(tg)) return "";
    const lines = [];
    for (const [gid, n] of Object.entries(counts)) {
        const g = schema.groups.find((x) => x.id === gid);
        lines.push(`- le groupe « ${g.label} » (${gid}) doit contenir EXACTEMENT ${n} éléments, ni plus ni moins ;`);
    }
    if (tg.pages) lines.push(`- le document doit faire ${tg.pages} pages, soit environ ${tg.words} mots de texte au total ;`);
    else if (tg.words) lines.push(`- le texte doit faire environ ${tg.words} mots au total (à 5 % près) ;`);
    if (tg.chars) lines.push(`- le texte ne doit pas dépasser ${tg.chars} caractères au total (espaces compris) ;`);
    return "CONSIGNES CHIFFRÉES DE L'UTILISATEUR — OBLIGATOIRES, elles passent avant toute autre indication de longueur :\n" + lines.join("\n") + "\n";
}

const wordCount = (x) => (String(x || "").match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || []).length;
function totals(out) {
    let words = 0, chars = 0;
    const add = (v) => { words += wordCount(v); chars += String(v || "").length; };
    Object.values(out.values || {}).forEach(add);
    Object.values(out.groups || {}).forEach((list) => list.forEach((it) => Object.values(it).forEach(add)));
    return { words, chars };
}

/** Champs de texte long à allonger ou raccourcir : [{ label, get, set }], du plus long au plus court. */
function longFields(out, schema) {
    const res = [];
    for (const f of schema.fields || []) if ((f.type === "MULTILINE") && out.values[f.id]) {
        res.push({ label: f.label, get: () => out.values[f.id], set: (v) => { out.values[f.id] = v; } });
    }
    for (const g of schema.groups || []) for (const f of (g.fields || []).filter((x) => x.type === "MULTILINE")) {
        (out.groups[g.id] || []).forEach((it, i) => {
            if (it[f.id]) res.push({ label: `${g.label} ${i + 1} — ${f.label}`, get: () => it[f.id], set: (v) => { it[f.id] = v; } });
        });
    }
    return res.sort((a, b) => wordCount(b.get()) - wordCount(a.get()));
}

/** Un appel à l'IA (Gemini, sinon l'IA intégrée de Cloudflare). */
async function llm(env, system, user, asJson, maxTokens = 8192, temp = 0.5) {
    if (env.GEMINI_KEY) return await gemini(env, system, [{ text: user }], asJson, temp, maxTokens);
    const model = env.AI_MODEL || "@cf/mistralai/mistral-small-3.1-24b-instruct";
    const input = { messages: [{ role: "system", content: system }, { role: "user", content: user }], max_tokens: Math.min(maxTokens, 8000), temperature: temp };
    let res;
    try { res = await env.AI.run(model, asJson ? { ...input, response_format: { type: "json_object" } } : input); }
    catch (e) { res = await env.AI.run(model, input); }
    const r = res && res.response;
    return r && typeof r === "object" ? r : String(r || "").trim();
}

/** Complète un groupe jusqu'au nombre demandé (par paquets de 25), puis coupe ce qui dépasse. */
async function completeGroup(env, context, g, items, need, lang) {
    const first = (it) => String(Object.values(it)[0] || "").replace(/\s+/g, " ").slice(0, 140);
    for (let round = 0; items.length < need && round < 10; round++) {
        const k = Math.min(need - items.length, 25);
        const done = items.map((it, i) => `${i + 1}. ${first(it)}`).join("\n").slice(-7000);
        const system = "Tu complètes un document. Réponds UNIQUEMENT avec un objet JSON {\"items\":[...]} sans texte autour. " + RULES + ` Écris en ${lang}.`;
        const user = `${context}\n\nLe groupe « ${g.label} » contient déjà ${items.length} éléments :\n${done}\n\n`
            + `Écris UNIQUEMENT les ${k} éléments suivants (numéros ${items.length + 1} à ${items.length + k}), nouveaux et différents des précédents, dans la même logique. `
            + `Chaque élément est un objet {identifiant_du_champ: valeur} avec ces champs : ${JSON.stringify(g.fields)}.`;
        const parsed = parseJsonReply(await llm(env, system, user, true, 16000, 0.6));
        const list = parsed && Array.isArray(parsed.items) ? parsed.items : [];
        const clean = cleanFill({ groups: { [g.id]: list } }, { fields: [], groups: [g] }).groups[g.id] || [];
        if (!clean.length) break;
        items.push(...clean);
    }
    return items.slice(0, need);
}

/** Allonge (suite du texte) ou raccourcit un champ pour approcher un nombre de mots. */
async function resize(env, context, label, text, targetWords, lang) {
    const cur = wordCount(text);
    if (targetWords > cur) {
        const add = Math.min(targetWords - cur, 2500);
        const system = "Tu continues un document. " + RULES + ` Écris en ${lang}. Réponds uniquement avec la suite du texte.`;
        const user = `${context}\n\nPartie : ${label}\nTexte actuel :\n${String(text).slice(-6000)}\n\n`
            + `Écris la SUITE de cette partie, environ ${add} mots, sans répéter ce qui précède, en approfondissant (exemples, explications, sous-parties « # Titre » si utile).`;
        const more = String(await llm(env, system, user, false, Math.ceil(add * 2.2) + 400, 0.6) || "").trim();
        return more ? text.replace(/\s+$/, "") + "\n\n" + more : text;
    }
    const system = "Tu raccourcis un texte. " + RULES + ` Écris en ${lang}. Réponds uniquement avec le texte raccourci.`;
    const user = `Raccourcis ce texte à environ ${Math.max(20, targetWords)} mots en gardant les idées essentielles, la structure et la langue :\n\n${text}`;
    const out = String(await llm(env, system, user, false, 8192, 0.3) || "").trim();
    return out || text;
}

/** Fait respecter les nombres demandés : éléments des groupes, puis mots ou caractères. Renvoie { expand } si le reste doit être rédigé par étapes. */
async function enforceTargets(env, out, schema, tg, counts, context, lang) {
    for (const [gid, need] of Object.entries(counts)) {
        const g = schema.groups.find((x) => x.id === gid);
        const items = out.groups[gid] || [];
        out.groups[gid] = items.length < need ? await completeGroup(env, context, g, items, need, lang) : items.slice(0, need);
    }
    let goal = tg.words;
    if (tg.chars) {
        const words = Math.round(tg.chars / 6.2);
        goal = goal ? Math.min(goal, words) : words;
    }
    if (!goal) return {};
    // Gros documents : la suite est rédigée par étapes depuis l'application (une partie à la fois, avec la progression à l'écran).
    let { words } = totals(out);
    if (words < goal * 0.9 && (goal > 6000 || tg.pages)) return { expand: goal };
    for (let pass = 0; pass < 6; pass++) {
        words = totals(out).words;
        const chars = totals(out).chars;
        const tooLong = tg.chars ? chars > tg.chars : words > goal * 1.1;
        const tooShort = words < goal * 0.9 && (!tg.chars || chars < tg.chars * 0.85);
        if (!tooLong && !tooShort) break;
        const fields = longFields(out, schema);
        if (!fields.length) break;
        const f = fields[pass % Math.min(fields.length, 3)];
        const share = wordCount(f.get()) / Math.max(1, words);
        const target = Math.max(15, Math.round(wordCount(f.get()) + (goal - words) * (tooLong ? Math.max(share, 0.5) : 1)));
        f.set(await resize(env, context, f.label, f.get(), tooLong ? Math.min(target, wordCount(f.get()) - 5) : target, lang));
    }
    if (tg.chars) {
        // Dernier filet : on ne dépasse jamais le nombre de caractères demandé
        let over = totals(out).chars - tg.chars;
        for (const f of longFields(out, schema)) {
            if (over <= 0) break;
            const v = f.get();
            const keep = Math.max(0, v.length - over);
            const cut = v.slice(0, keep).replace(/\s+\S*$/, "").replace(/[,;:\s]+$/, "");
            const end = /[.!?…]$/.test(cut) ? cut : cut.replace(/[^.!?…]*$/, "") || cut;
            over -= v.length - end.length;
            f.set(end);
        }
    }
    return {};
}

function cleanFill(raw, schema) {
    const str = (v) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter((x) => x).join("\n") : v == null ? "" : typeof v === "object" ? "" : String(v).trim());
    const values = {}, groups = {};
    const fieldIds = new Set((schema.fields || []).map((f) => f.id));
    for (const [k, v] of Object.entries((raw && raw.values) || {})) if (fieldIds.has(k) && str(v)) values[k] = str(v);
    for (const g of schema.groups || []) {
        const ids = new Set((g.fields || []).map((f) => f.id));
        const list = ((raw && raw.groups) || {})[g.id];
        if (!Array.isArray(list)) continue;
        const items = [];
        for (const it of list.slice(0, MAX_ITEMS)) {
            if (!it || typeof it !== "object") continue;
            const o = {};
            for (const [k, v] of Object.entries(it)) if (ids.has(k) && str(v)) o[k] = str(v);
            // Un élément sans ses champs obligatoires (ex. une question sans texte) est écarté : il sera redemandé
            if (Object.keys(o).length && (g.fields || []).every((f) => !f.required || o[f.id])) items.push(o);
        }
        if (items.length) groups[g.id] = items;
    }
    return { values, groups };
}

async function fill(env, body, req) {
    const schema = body.schema;
    if (!schema || !Array.isArray(schema.fields)) return fail("formulaire inconnu");
    const text = String(body.text || "").slice(0, 12000).trim();
    const files = (Array.isArray(body.files) ? body.files : []).slice(0, FILL_FILES);
    if (!text && !files.length) return fail("rien à lire : écris quelques lignes ou ajoute un fichier");
    if (!env.GEMINI_KEY && !env.AI) return fail("assistant pas encore activé", 503);
    const key = walletKey(body);
    if (!key) return fail("portefeuille invalide");
    // Longs documents (au-delà d'environ 10 pages) : 1 crédit de plus par tranche d'environ 10 pages
    const tg = body.mode === "idea" ? targetsOf(text) : null;
    const extra = tg && tg.words > FREE_WORDS ? Math.ceil((tg.words - FREE_WORDS) / WORDS_PER_CREDIT) : 0;
    let w = await getWallet(env, key);
    const fillCost = hasPass(w, body.docId) ? 0 : (body.mode === "idea" ? FILL_COST.idea : FILL_COST.info) + extra;
    if (w.credits < fillCost) return json({ error: "crédits insuffisants", need: fillCost, ...view(w) }, 402);
    const used = await takeQuota(env, body, req);
    if (used === null) return fail("trop de demandes aujourd'hui, reviens demain", 429);
    try {
        const out = await fillRun(env, body, schema, text, files, tg);
        if (out instanceof Response) return out;
        w = await getWallet(env, key);
        w.credits -= fillCost;
        await saveWallet(env, key, w);
        return json({ ...out, charged: fillCost, left: Math.max(0, AI_PER_DAY - used - 1), ...view(w) });
    } catch (e) {
        return fail(String(e.message || e), 502);
    }
}

/** Le travail de l'IA : renvoie { values, groups, sources } ou une réponse d'erreur. Aucun crédit n'est pris en cas d'échec. */
async function fillRun(env, body, schema, text, files, tg = null) {
    // Fichiers : images à part, documents (PDF, Word) convertis en texte
    const images = [], docs = [];
    for (const f of files) {
        const m = /^data:([^;,]+);base64,(.+)$/.exec(String(f.data || ""));
        if (!m) continue;
        const name = String(f.name || "document").slice(0, 80);
        if (m[1].startsWith("image/")) images.push({ mime: m[1], b64: m[2], url: f.data });
        else docs.push({ name, mime: m[1], b64: m[2] });
    }

    const lang = LANG_NAME[body.lang] || "français";
    const idea = body.mode === "idea";
    const rule = body.rule === "full" ? "full" : "facts";
    const todo = TODO[body.lang] || TODO.fr;
    const common = "Réponds UNIQUEMENT avec un objet JSON de la forme {\"values\":{},\"groups\":{}}, sans aucun texte autour. "
        + "« values » : pour chaque champ simple que tu remplis, son identifiant « id » et sa valeur en texte. "
        + "« groups » : pour chaque groupe, une liste d'éléments ; chaque élément est un objet {identifiant_du_champ: valeur}. "
        + "Champs de type LIST : une valeur par ligne, séparées par \\n, sans tiret ni puce. "
        + "Champs de type CHOICE : le numéro de l'option choisie (0, 1, 2…). "
        + `Écris en ${lang}, sans faute d'orthographe. `;
    let system;
    let sources = [];
    let wikiText = "";
    if (!idea) {
        system = "Tu remplis automatiquement un formulaire de document à partir des informations fournies (texte, photo ou document). " + common
            + "N'invente rien : n'utilise que ce qui figure dans la source et omets les champs inconnus. "
            + "Lis TOUTE la source, jusqu'à la fin, et place chaque information dans le champ le plus proche, même si son intitulé est différent "
            + "(par exemple : loisirs, hobbies ou passions → centres d'intérêt ; état civil, date de naissance, nationalité → les champs correspondants ; "
            + "logiciels ou outils informatiques → informatique ; bénévolat ou associations → activités associatives ; stages et emplois → expériences). "
            + "N'oublie aucune rubrique de la source. Si une information utile ne correspond à aucun champ, ajoute-la à la fin du champ de texte long le plus proche plutôt que de la perdre. "
            + "Corrige l'orthographe et la grammaire sans changer le sens. Garde l'ordre de la source. ";
    } else {
        const level = LEVELS[body.level] || LEVELS.lycee;
        const size = hasTargets(tg) ? "celle des consignes chiffrées de l'utilisateur (voir plus bas)" : SIZES[body.length] || SIZES.moyen;
        system = "Tu es un rédacteur expert. À partir de l'idée donnée, tu rédiges le contenu complet d'un document en remplissant les champs du formulaire. " + common
            + `Public : ${level}. Longueur : ${size}. `
            + "Rédige un contenu exact, structuré et clair : un titre précis, une introduction, des parties qui se suivent logiquement, une conclusion. "
            + "Dans les champs de texte long, sépare les paragraphes par une ligne vide ; tu peux faire des listes avec « - » en début de ligne. "
            + "Pour une présentation, chaque diapositive a un titre court et 3 à 5 points brefs. "
            + "N'invente jamais de citation, de statistique précise, de date ou de source : si une donnée précise est indispensable et que tu n'en es pas sûr, écris "
            + `« ${todo} » à sa place. Ne rédige pas de bibliographie toi-même : laisse vides les champs de références ou de sources. `
            + "Laisse vides les champs d'identité et d'administration : noms de personnes, établissement, entreprise, enseignant, encadreur, date, lieu, contacts, numéros, signataire. ";
        if (rule === "facts") system += "Ce document décrit des faits réels que tu ne connais pas (lieu, personnes, résultats, chiffres, dates, missions réelles) : "
            + `rédige le texte, mais à chaque endroit où un fait réel est nécessaire, écris « ${todo} » au lieu de l'inventer. `;
        if (body.wiki) {
            try {
                const w = await wikipedia(env, text, body.lang);
                sources = w.sources; wikiText = w.text;
            } catch (e) { /* Wikipédia indisponible : on rédige sans */ }
            if (wikiText) system += "Appuie-toi en priorité sur les extraits de Wikipédia fournis pour les faits. ";
        }
    }
    const counts = hasTargets(tg) ? groupTargets(tg, schema) : {};
    if (hasTargets(tg)) system += " " + targetsRule(tg, counts, schema);
    system += "Formulaire (identifiants, libellés et types) : " + JSON.stringify(schema);
    const intro = idea ? "Idée du document :\n" + (text || "(voir les fichiers joints)") : (text ? "Informations fournies :\n" + text : "Lis les fichiers joints.");

    let reply;
    if (env.GEMINI_KEY) {
        // Gemini lit directement les images et les PDF
        const parts = [{ text: intro + (wikiText ? "\n\nExtraits de Wikipédia :\n" + wikiText : "") }];
        for (const im of images) parts.push({ inline_data: { mime_type: im.mime, data: im.b64 } });
        for (const d of docs) parts.push({ inline_data: { mime_type: d.mime, data: d.b64 } });
        reply = await gemini(env, system, parts, true, 0.4, idea ? 32000 : 8192);
    } else {
        let extra = "";
        if (docs.length) {
            if (!env.AI.toMarkdown) return fail("lecture des documents indisponible", 503);
            const res = await env.AI.toMarkdown(docs.map((d) => ({ name: d.name, blob: new Blob([bytesOf(d.b64)], { type: d.mime }) })));
            for (const r of [].concat(res || [])) {
                if (r && r.data) extra += `\n\n--- ${r.name} ---\n` + String(r.data).slice(0, 15000);
                else if (r && r.error) return fail(`fichier illisible (${r.name}) : ${r.error}`, 422);
            }
        }
        if (wikiText) extra += "\n\nExtraits de Wikipédia :\n" + wikiText;
        const userText = intro + extra;
        const model = images.length ? (env.AI_VISION_MODEL || "@cf/meta/llama-4-scout-17b-16e-instruct") : (env.AI_MODEL || "@cf/mistralai/mistral-small-3.1-24b-instruct");
        const content = images.length ? [{ type: "text", text: userText }, ...images.map((im) => ({ type: "image_url", image_url: { url: im.url } }))] : userText;
        const input = { messages: [{ role: "system", content: system }, { role: "user", content }], max_tokens: idea ? 7000 : 3500, temperature: idea ? 0.5 : 0.1 };
        let res;
        try { res = await env.AI.run(model, { ...input, response_format: { type: "json_object" } }); }
        catch (e) { res = await env.AI.run(model, input); }
        reply = res && res.response;
    }
    const parsed = parseJsonReply(reply);
    if (!parsed) return fail("réponse de l'IA illisible, réessaie", 502);
    const out = cleanFill(parsed, schema);
    if (!hasTargets(tg)) return { ...out, sources };
    const context = `Document : ${schema.document || ""}\nIdée de l'utilisateur : ${text.slice(0, 1500)}`;
    const r = await enforceTargets(env, out, schema, tg, counts, context, lang);
    if (!r.expand) return { ...out, sources };
    // La suite sera rédigée partie par partie depuis l'application, déjà payée avec ce remplissage
    const job = crypto.randomUUID();
    const missing = Math.max(0, r.expand - totals(out).words);
    await kv(env).put("job:" + job, JSON.stringify({ w: walletKey(body), left: Math.ceil(missing / 1000) + 25 }), { expirationTtl: 60 * 60 * 24 });
    return { ...out, sources, expand: { job, words: r.expand, pages: tg.pages || 0 } };
}

/** Rédaction par étapes d'un long document : écrit la suite d'une partie (déjà payée par le remplissage). */
async function expandPart(env, body) {
    const key = walletKey(body);
    const id = String(body.job || "");
    if (!key || !/^[0-9a-f-]{36}$/.test(id)) return fail("rédaction inconnue");
    const raw = await kv(env).get("job:" + id);
    const job = raw ? JSON.parse(raw) : null;
    if (!job || job.w !== key) return fail("rédaction terminée ou expirée", 410);
    if (job.left <= 0) return fail("rédaction terminée", 410);
    job.left -= 1;
    await kv(env).put("job:" + id, JSON.stringify(job), { expirationTtl: 60 * 60 * 24 });
    const lang = LANG_NAME[body.lang] || "français";
    const text = String(body.text || "").slice(0, 200000);
    const add = Math.max(100, Math.min(2500, parseInt(body.add, 10) || 800));
    const context = `Document : ${String(body.doc || "").slice(0, 160)}\nSujet : ${String(body.topic || "").slice(0, 1200)}`;
    try {
        const out = await resize(env, context, String(body.label || "").slice(0, 200), text, wordCount(text) + add, lang);
        return json({ text: out.slice(text.replace(/\s+$/, "").length).replace(/^\s+/, ""), left: job.left });
    } catch (e) {
        job.left += 1;
        await kv(env).put("job:" + id, JSON.stringify(job), { expirationTtl: 60 * 60 * 24 });
        return fail(String(e.message || e), 502);
    }
}

// ---------------------------------------------------------------- Rédaction à partir d'une idée

const TODO = { fr: "[à compléter]", en: "[to be completed]", ar: "[يُستكمل]" };
const LEVELS = {
    college: "élèves de collège (vocabulaire simple, explications concrètes)",
    lycee: "élèves de lycée (vocabulaire courant, notions expliquées)",
    universite: "étudiants à l'université (vocabulaire précis, analyse approfondie)",
    pro: "professionnels (ton soutenu, concret, orienté résultats)",
};
const SIZES = {
    court: "court (2 parties d'un ou deux paragraphes, ou 6 diapositives environ)",
    moyen: "moyen (3 parties de deux ou trois paragraphes, ou 10 diapositives environ)",
    long: "détaillé (4 ou 5 parties de trois paragraphes ou plus, avec sous-parties, ou 14 diapositives environ)",
};
const WIKI_UA = "FAFIO/1.0 (https://fafio.axolut.net/)";

/** Lit 1 ou 2 articles Wikipédia liés à l'idée (gratuit, sans clé). Renvoie { text, sources: [{ title, url }] }. */
async function wikipedia(env, idea, lang) {
    const wl = ["fr", "en", "ar"].includes(lang) ? lang : "fr";
    // 1. sujets à chercher (l'IA les extrait de l'idée ; sinon l'idée elle-même)
    let topics = [];
    if (env.AI) {
        try {
            const r = await env.AI.run(env.AI_MODEL || "@cf/mistralai/mistral-small-3.1-24b-instruct", {
                messages: [
                    { role: "system", content: `Donne 1 ou 2 titres d'articles Wikipédia (en ${LANG_NAME[wl]}) qui couvrent le sujet de cette idée. Réponds uniquement par un tableau JSON de chaînes, par exemple ["Photosynthèse"].` },
                    { role: "user", content: String(idea).slice(0, 600) },
                ],
                max_tokens: 60, temperature: 0,
            });
            const m = /\[[\s\S]*\]/.exec(String((r && r.response) || ""));
            if (m) topics = JSON.parse(m[0]).filter((x) => typeof x === "string" && x.trim()).slice(0, 2);
        } catch (e) { topics = []; }
    }
    if (!topics.length) topics = [String(idea).slice(0, 120)];
    // 2. recherche puis texte des articles
    const seen = new Set(), sources = [];
    let text = "";
    for (const q of topics) {
        const sr = await fetch(`https://${wl}.wikipedia.org/w/rest.php/v1/search/page?q=${encodeURIComponent(q)}&limit=1`, { headers: { "User-Agent": WIKI_UA } });
        const sj = await sr.json().catch(() => ({}));
        const page = (sj.pages || [])[0];
        if (!page || seen.has(page.key)) continue;
        seen.add(page.key);
        const er = await fetch(`https://${wl}.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&titles=${encodeURIComponent(page.title)}`, { headers: { "User-Agent": WIKI_UA } });
        const ej = await er.json().catch(() => ({}));
        const pg = Object.values((ej.query && ej.query.pages) || {})[0];
        const extract = String((pg && pg.extract) || "").replace(/\n{3,}/g, "\n\n").slice(0, 9000);
        if (!extract) continue;
        text += `\n\n=== ${page.title} ===\n` + extract;
        sources.push({ title: page.title, url: `https://${wl}.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, "_"))}` });
    }
    return { text: text.trim(), sources };
}

// ---------------------------------------------------------------- Accès personnalisé aux crédits
// L'utilisateur choisit un identifiant (unique) et un code secret, faciles à retenir, à la place du long code de
// sauvegarde. Ils ne servent qu'à retrouver ses crédits sur un autre appareil : aucun document n'est envoyé au serveur.
// KV : « acct:<identifiant> » → { wallet, salt, hash, fails, locked } ; « acctw:<portefeuille> » → identifiant.

const HANDLE_RE = /^[a-z0-9][a-z0-9._-]{2,23}$/;
const cleanHandle = (h) => String(h || "").trim().toLowerCase().replace(/^@/, "");
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Code secret haché (PBKDF2-SHA256 salé) : il n'est jamais gardé en clair. */
async function hashSecret(secret, salt) {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(secret)), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 5000 }, key, 256);
    return hex(bits);
}

function sameHash(a, b) {
    if (a.length !== b.length) return false;
    let d = 0;
    for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return d === 0;
}

const loadAcct = async (env, handle) => { const raw = await kv(env).get("acct:" + handle); return raw ? JSON.parse(raw) : null; };
const saveAcct = (env, handle, a) => kv(env).put("acct:" + handle, JSON.stringify(a));

/** Crée l'accès personnalisé du portefeuille de l'appareil. */
async function accountCreate(env, body) {
    const key = walletKey(body);
    if (!key) return fail("portefeuille invalide");
    const handle = cleanHandle(body.handle), secret = String(body.secret || "");
    if (!HANDLE_RE.test(handle)) return fail("identifiant invalide : 3 à 24 caractères, lettres, chiffres, point, tiret");
    if (secret.length < 6 || secret.length > 64) return fail("le code secret doit avoir au moins 6 caractères");
    const had = await kv(env).get("acctw:" + key);
    if (had) return fail(`cet appareil a déjà l'identifiant @${had}`);
    if (await loadAcct(env, handle)) return fail("cet identifiant est déjà pris", 409);
    await getWallet(env, key);
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    await saveAcct(env, handle, { wallet: key, salt, hash: await hashSecret(secret, salt), fails: 0, locked: 0, created: Date.now() });
    await kv(env).put("acctw:" + key, handle);
    return json({ handle });
}

/** Connexion sur un autre appareil : les crédits reviennent (ceux de l'appareil s'y ajoutent). */
async function accountLogin(env, body) {
    const handle = cleanHandle(body.handle);
    const a = HANDLE_RE.test(handle) ? await loadAcct(env, handle) : null;
    if (!a) return fail("identifiant ou code secret incorrect", 401);
    const now = Date.now();
    if (a.locked > now) return fail(`trop d'essais : réessaie dans ${Math.ceil((a.locked - now) / 60000)} min`, 429);
    if (!sameHash(await hashSecret(String(body.secret || ""), a.salt), a.hash)) {
        a.fails = (a.fails || 0) + 1;
        if (a.fails >= 5) { a.fails = 0; a.locked = now + 15 * 60000; }
        await saveAcct(env, handle, a);
        return fail("identifiant ou code secret incorrect", 401);
    }
    if (a.fails || a.locked) { a.fails = 0; a.locked = 0; await saveAcct(env, handle, a); }
    const r = await restore(env, { device: body.device, code: a.wallet });
    return r;
}

/** Identifiant déjà créé pour ce portefeuille (pour l'afficher dans les Paramètres). */
async function accountWho(env, body) {
    const key = walletKey(body);
    if (!key) return fail("portefeuille invalide");
    return json({ handle: (await kv(env).get("acctw:" + key)) || "" });
}

/** Changer le code secret (il faut connaître l'ancien). */
async function accountSecret(env, body) {
    const key = walletKey(body);
    const handle = key ? await kv(env).get("acctw:" + key) : null;
    const a = handle ? await loadAcct(env, handle) : null;
    if (!a) return fail("aucun identifiant pour cet appareil", 404);
    if (!sameHash(await hashSecret(String(body.secret || ""), a.salt), a.hash)) return fail("code secret actuel incorrect", 401);
    const next = String(body.next || "");
    if (next.length < 6 || next.length > 64) return fail("le code secret doit avoir au moins 6 caractères");
    a.salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    a.hash = await hashSecret(next, a.salt);
    await saveAcct(env, handle, a);
    return json({ ok: true });
}

// ---------------------------------------------------------------- Routage

export default {
    async fetch(req, env, ctx) {
        const url = new URL(req.url);
        if (req.method === "OPTIONS") return json({});
        try {
            if (url.pathname === "/api/health") return json({ ok: true, db: !!env.DB, ai: !!(env.GEMINI_KEY || env.AI), pay: !!(env.FAPSHI_USER && env.FAPSHI_KEY), test: env.TEST_CREDITS === "1", packs: PACKS, creditPrice: CREDIT_PRICE, wordsPerPage: WORDS_PER_PAGE, freeWords: FREE_WORDS, wordsPerCredit: WORDS_PER_CREDIT, customMin: CUSTOM_MIN, customMax: CUSTOM_MAX });
            if (url.pathname === "/api/pay/status" && req.method === "GET") return await payStatus(env, url);
            if (req.method !== "POST") return fail("introuvable", 404);
            const body = await req.json().catch(() => ({}));
            // Statistiques : appareil actif aujourd'hui, puis événement réussi (aide IA, remplissage, téléchargement…)
            const key = url.pathname.startsWith("/api/owner") || url.pathname === "/api/pay/webhook" ? "" : walletKey(body);
            const later = (p) => (ctx && ctx.waitUntil ? ctx.waitUntil(p) : p);
            if (key) later(seen(env, key, req));
            const res = await route(env, url, body, req);
            const EVENT = { "/api/ai": "ai", "/api/fill": "fill", "/api/expand": "expand", "/api/spend": "download", "/api/redeem": "redeem", "/api/pass/use": "memo_used", "/api/account/create": "account" };
            if (res.status === 200 && EVENT[url.pathname]) later(stat(env, EVENT[url.pathname]));
            return res;
        } catch (e) {
            return fail(String(e.message || e), 500);
        }
    },
};

async function route(env, url, body, req) {
        {
            switch (url.pathname) {
                case "/api/wallet": return await wallet(env, body);
                case "/api/spend": return await spend(env, body);
                case "/api/reward": return await reward(env, body);
                case "/api/referral": return await referral(env, body);
                case "/api/restore": return await restore(env, body);
                case "/api/test/credits": return await testCredits(env, body);
                case "/api/redeem": return await redeem(env, body);
                case "/api/ai": return await ai(env, body, req);
                case "/api/fill": return await fill(env, body, req);
                case "/api/expand": return await expandPart(env, body);
                case "/api/pass/use": return await passUse(env, body);
                case "/api/owner": return await adminGrant(env, body, req);
                case "/api/owner/stats": return await ownerStats(env, body, req);
                case "/api/pass/link": return await passLink(env, body);
                case "/api/pay/init": return await payInit(env, body);
                case "/api/pay/webhook": return await payWebhook(env, body);
                case "/api/admin/codes": return await adminCodes(env, req, body);
                case "/api/account/create": return await accountCreate(env, body);
                case "/api/account/login": return await accountLogin(env, body);
                case "/api/account/who": return await accountWho(env, body);
                case "/api/account/secret": return await accountSecret(env, body);
                default: return fail("introuvable", 404);
            }
        }
}
