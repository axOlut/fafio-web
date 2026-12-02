// Sauvegarde en ligne (copie de Sync.kt) : avec un identifiant et un code secret, les documents et leurs images
// sont copiés sur le serveur FAFIO et reviennent sur n'importe quel appareil, avec les crédits.
import { Drafts, Images, Settings, imageRefs, draftListeners } from "./storage.js";
import { call, keep, deviceId, online } from "./pro.js";

const LIMIT = 3_500_000; // taille d'un envoi (caractères)
const jget = (k, def) => { try { return JSON.parse(Settings.get(k, "")) ?? def; } catch (e) { return def; } };
const jset = (k, v) => Settings.set(k, JSON.stringify(v));

export const handle = () => Settings.get("cloud.handle", "");
export const lastSync = () => parseInt(Settings.get("cloud.last", "0"), 10) || 0;
const listeners = new Set();
export const onStatus = (f) => { listeners.add(f); return () => listeners.delete(f); };
let state = "idle"; // idle | busy | error
export const status = () => state;
const setState = (s) => { state = s; for (const f of listeners) { try { f(s); } catch (e) { /* */ } } };

function b64(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
}
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Crée l'accès de cet appareil, puis envoie tout. */
export async function create(h, secret) {
    const r = await call("/api/cloud/create", { device: deviceId(), handle: h, secret });
    Settings.set("cloud.handle", r.handle);
    jset("cloud.pushed", {}); jset("cloud.imgs", []); jset("cloud.deleted", []);
    await sync();
    return r.handle;
}

/** Connexion depuis un autre appareil : crédits et documents reviennent ici. */
export async function login(h, secret) {
    const r = await call("/api/cloud/login", { device: deviceId(), handle: h, secret });
    Settings.set("pro.wallet", r.key);
    keep(r);
    Settings.set("cloud.handle", String(h).trim().toLowerCase().replace(/^@/, ""));
    jset("cloud.pushed", {}); jset("cloud.imgs", []); jset("cloud.deleted", []);
    return await sync();
}

/** Arrête la sauvegarde sur cet appareil (rien n'est effacé, ni ici ni en ligne). */
export function logout() {
    for (const k of ["cloud.handle", "cloud.pushed", "cloud.imgs", "cloud.deleted", "cloud.last"]) Settings.set(k, "");
    setState("idle");
}

export async function changeSecret(secret, next) {
    await call("/api/cloud/secret", { device: deviceId(), secret, next });
}

/** Synchronisation complète : récupère ce qui est plus récent en ligne, puis envoie ce qui a changé ici. Renvoie le nombre de documents récupérés. */
export async function sync() {
    if (!handle() || !online()) return 0;
    setState("busy");
    try {
        const got = await pull();
        await push();
        Settings.set("cloud.last", String(Date.now()));
        setState("idle");
        return got;
    } catch (e) {
        setState("error");
        if (e.status === 403) logout();
        throw e;
    }
}

async function pull() {
    const r = await call("/api/cloud/list", { device: deviceId() });
    const pushed = jget("cloud.pushed", {});
    const local = new Map((await Drafts.list()).map((d) => [d.id, d]));
    const want = [];
    for (const d of r.docs || []) {
        const mine = local.get(d.id);
        if (d.deleted) { if (mine && mine.updated <= d.updated) { await Drafts.drop(d.id); delete pushed[d.id]; } continue; }
        if (!mine || mine.updated < d.updated) want.push(d.id);
        else if (mine.updated === d.updated) pushed[d.id] = d.updated;
    }
    const online = new Set(r.images || []);
    jset("cloud.imgs", [...online]);
    let got = 0;
    for (let i = 0; i < want.length; i += 20) {
        const res = await call("/api/cloud/pull", { device: deviceId(), ids: want.slice(i, i + 20) });
        for (const d of res.docs || []) {
            let draft;
            try { draft = JSON.parse(d.data); } catch (e) { continue; }
            if (!draft || draft.id !== d.id) continue;
            draft.updated = d.updated;
            const refs = [...imageRefs(draft.data || {})];
            const missing = [];
            for (const ref of refs) if (!(await Images.get(ref)) && online.has(ref)) missing.push(ref);
            for (let j = 0; j < missing.length; j += 6) {
                const im = await call("/api/cloud/pull", { device: deviceId(), refs: missing.slice(j, j + 6) });
                for (const x of im.images || []) await Images.putBytes(x.ref, unb64(x.data), x.w, x.h);
            }
            await Drafts.put(draft);
            pushed[d.id] = d.updated;
            got++;
        }
    }
    jset("cloud.pushed", pushed);
    return got;
}

async function push() {
    const pushed = jget("cloud.pushed", {});
    const imgs = new Set(jget("cloud.imgs", []));
    const deleted = jget("cloud.deleted", []);
    const drafts = (await Drafts.list()).filter((d) => pushed[d.id] !== d.updated);
    let batch = { docs: deleted.map((id) => ({ id, deleted: true, updated: Date.now() })), images: [] }, size = 0, sentImgs = [], sentDocs = [];
    const flush = async () => {
        if (!batch.docs.length && !batch.images.length) return;
        await call("/api/cloud/push", { device: deviceId(), ...batch });
        for (const d of sentDocs) pushed[d.id] = d.updated;
        for (const r of sentImgs) imgs.add(r);
        jset("cloud.pushed", pushed); jset("cloud.imgs", [...imgs]); jset("cloud.deleted", []);
        batch = { docs: [], images: [] }; size = 0; sentImgs = []; sentDocs = [];
    };
    for (const d of drafts) {
        for (const ref of imageRefs(d.data || {})) {
            if (imgs.has(ref) || sentImgs.includes(ref)) continue;
            const b = await Images.bytes(ref);
            if (!b) continue;
            const data = b64(b.data);
            if (size + data.length > LIMIT) await flush();
            batch.images.push({ ref, w: b.w, h: b.h, data }); sentImgs.push(ref); size += data.length;
        }
        const data = JSON.stringify(d);
        if (size + data.length > LIMIT) await flush();
        batch.docs.push({ id: d.id, updated: d.updated, data }); sentDocs.push(d); size += data.length;
    }
    await flush();
}

// Sauvegarde automatique quelques secondes après chaque modification
let timer = null;
function schedule() {
    if (!handle()) return;
    clearTimeout(timer);
    timer = setTimeout(() => { sync().catch(() => {}); }, 5000);
}
draftListeners.add((id, deleted) => {
    if (!handle()) return;
    if (deleted) { const del = jget("cloud.deleted", []); if (!del.includes(id)) del.push(id); jset("cloud.deleted", del); }
    schedule();
});
addEventListener("online", schedule);
