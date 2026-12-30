// Stockage hors ligne : brouillons et images dans IndexedDB (tout reste sur le téléphone).
const DB = "fafio", VERSION = 1;
let dbp = null;

function db() {
    if (!dbp) {
        dbp = new Promise((resolve, reject) => {
            const r = indexedDB.open(DB, VERSION);
            r.onupgradeneeded = () => {
                const d = r.result;
                if (!d.objectStoreNames.contains("drafts")) d.createObjectStore("drafts", { keyPath: "id" });
                if (!d.objectStoreNames.contains("images")) d.createObjectStore("images", { keyPath: "id" });
            };
            r.onsuccess = () => resolve(r.result);
            r.onerror = () => reject(r.error);
        });
    }
    return dbp;
}

async function tx(store, mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
        const t = d.transaction(store, mode);
        const s = t.objectStore(store);
        let out;
        const req = fn(s);
        if (req) req.onsuccess = () => { out = req.result; };
        t.oncomplete = () => resolve(out);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
    });
}

// ---------------------------------------------------------------- Brouillons

export const Drafts = {
    async list() {
        const all = (await tx("drafts", "readonly", (s) => s.getAll())) || [];
        return all.filter((d) => d.typeId !== "_file").sort((a, b) => b.updated - a.updated);
    },
    /** Tous les brouillons, y compris les fichiers ouverts dans l'éditeur (typeId « _file »). */
    async all() { return (await tx("drafts", "readonly", (s) => s.getAll())) || []; },
    get: (id) => tx("drafts", "readonly", (s) => s.get(id)),
    async save(draft) {
        draft.updated = Date.now();
        await tx("drafts", "readwrite", (s) => s.put(draft));
        return draft;
    },
    async remove(id) {
        const d = await this.get(id);
        if (d) for (const ref of imageRefs(d.data)) await Images.remove(ref);
        await tx("drafts", "readwrite", (s) => s.delete(id));
    },
    newId: () => "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
};

/** Toutes les références d'images utilisées par un brouillon. */
export function imageRefs(data) {
    const out = new Set();
    const scan = (obj) => {
        for (const [k, v] of Object.entries(obj || {})) {
            if (typeof v !== "string") continue;
            if (v.startsWith("img_") && (k.endsWith("__img") || k === "image" || k === "photo" || k.startsWith("cv_logo") || k === "cv_photo" || k === "inst_logo" || k === "author_photo" || /^image[234]$/.test(k))) out.add(v);
            // image insérée dans un texte : « obj.ID » = « image␟img_…␟légende »
            if (k.startsWith("obj.") && v.startsWith("image\u001F")) { const ref = v.split("\u001F")[1]; if (ref && ref.startsWith("img_")) out.add(ref); }
        }
    };
    scan(data.values);
    for (const items of Object.values(data.groups || {})) for (const it of items) scan(it);
    return out;
}

// ---------------------------------------------------------------- Images

export const Images = {
    /** Importe une photo : redimensionnée (1800 px max), corrigée de son orientation, en JPEG. */
    async importFile(file) {
        let bmp;
        try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); }
        catch (e) { bmp = await createImageBitmap(file); }
        const max = 1800;
        const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
        const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
        const cv = document.createElement("canvas");
        cv.width = w; cv.height = h;
        const c = cv.getContext("2d");
        c.fillStyle = "#fff"; c.fillRect(0, 0, w, h);
        c.drawImage(bmp, 0, 0, w, h);
        const blob = await new Promise((res) => cv.toBlob(res, "image/jpeg", 0.88));
        const id = "img_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        await tx("images", "readwrite", (s) => s.put({ id, blob, w, h }));
        return id;
    },
    /** Image reprise d'une sauvegarde (.fafio). */
    async putBytes(id, bytes) {
        const blob = new Blob([bytes], { type: "image/jpeg" });
        let w = 0, h = 0;
        try { const bmp = await createImageBitmap(blob); w = bmp.width; h = bmp.height; } catch (e) { /* image illisible : gardée telle quelle */ }
        await tx("images", "readwrite", (s) => s.put({ id, blob, w, h }));
    },
    get: (id) => tx("images", "readonly", (s) => s.get(id)),
    remove: (id) => tx("images", "readwrite", (s) => s.delete(id)),
    async bytes(id) {
        const r = await this.get(id);
        if (!r) return null;
        return { data: new Uint8Array(await r.blob.arrayBuffer()), w: r.w, h: r.h };
    },
    async url(id) {
        const r = await this.get(id);
        return r ? URL.createObjectURL(r.blob) : null;
    },
};

// ---------------------------------------------------------------- Réglages

export const Settings = {
    get(k, def) { try { const v = localStorage.getItem("fafio." + k); return v == null ? def : v; } catch (e) { return def; } },
    set(k, v) { try { localStorage.setItem("fafio." + k, v); } catch (e) { /* stockage indisponible */ } },
};

// ---------------------------------------------------------------- Sauvegarde d'un document dans un fichier (.fafio)
// Même format sur le web et sur Android : { fafio: "backup", v: 1, doc: { id, typeId, name, updated, data }, images: { réf: base64 } }

const b64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (str) => { const bin = atob(str); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8; };

export async function backupOf(draft) {
    const images = {};
    for (const ref of imageRefs(draft.data)) { const b = await Images.bytes(ref); if (b) images[ref] = b64(b.data); }
    return JSON.stringify({ fafio: "backup", v: 1, doc: { id: draft.id, typeId: draft.typeId, name: draft.name || "", updated: draft.updated || Date.now(), data: draft.data }, images });
}

/** Sauvegarde de plusieurs documents dans un seul fichier (v2 : « docs » + images partagées). */
export async function backupOfMany(drafts) {
    const images = {};
    for (const d of drafts) for (const ref of imageRefs(d.data)) {
        if (images[ref]) continue;
        const b = await Images.bytes(ref); if (b) images[ref] = b64(b.data);
    }
    return JSON.stringify({ fafio: "backup", v: 2, docs: drafts.map((d) => ({ id: d.id, typeId: d.typeId, name: d.name || "", updated: d.updated || Date.now(), data: d.data })), images });
}

/** Reprend une sauvegarde (un ou plusieurs documents) : renvoie les documents ajoutés (copie si le même existe déjà ici). */
export async function restoreAll(text) {
    const o = JSON.parse(text);
    const docs = o && o.fafio === "backup" ? (Array.isArray(o.docs) ? o.docs : o.doc ? [o.doc] : []) : [];
    if (!docs.length || docs.some((x) => !x || !x.typeId || !x.data)) throw new Error("backup");
    for (const [ref, data] of Object.entries(o.images || {})) {
        if (/^img_[A-Za-z0-9._-]+$/.test(ref) && !(await Images.get(ref))) await Images.putBytes(ref, unb64(data));
    }
    const out = [];
    for (const x of docs) {
        const exists = x.id && (await Drafts.get(x.id));
        const d = { id: exists || !x.id ? Drafts.newId() : String(x.id), typeId: x.typeId, name: x.name || "", data: x.data, created: Date.now() };
        await Drafts.save(d);
        out.push(d);
    }
    return out;
}

/** Ancienne forme (un seul document) : gardée pour les appels existants. */
export async function restoreBackup(text) { return (await restoreAll(text))[0]; }
