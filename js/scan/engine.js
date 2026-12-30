// Scanner de documents (version web) : tout se fait sur l'appareil, sans serveur et sans connexion.
// 1. repérage automatique des bords de la feuille ; 2. redressement (perspective) ; 3. filtres.

/** Charge un fichier image (photo) dans un canevas, réduit à `max` pixels sur le grand côté. */
export async function loadImage(file, max = 2800) {
    let src;
    try { src = await createImageBitmap(file, { imageOrientation: "from-image" }); }
    catch (e) {
        src = await new Promise((res, rej) => {
            const img = new Image();
            img.onload = () => res(img);
            img.onerror = rej;
            img.src = URL.createObjectURL(file);
        });
    }
    const w0 = src.width, h0 = src.height;
    const k = Math.min(1, max / Math.max(w0, h0));
    const cv = document.createElement("canvas");
    cv.width = Math.round(w0 * k); cv.height = Math.round(h0 * k);
    cv.getContext("2d").drawImage(src, 0, 0, cv.width, cv.height);
    if (src.close) src.close();
    return cv;
}

/**
 * Bords de la feuille : la feuille est en général plus claire que la table. On cherche la plus grande
 * zone claire d'un seul tenant, puis ses 4 coins. Renvoie 4 points [x, y] (haut-gauche, haut-droit,
 * bas-droit, bas-gauche) en pixels de l'image ; à défaut, un cadre légèrement en retrait.
 */
export function detectCorners(cv) {
    const W = cv.width, H = cv.height;
    const fallback = () => { const mx = W * 0.06, my = H * 0.06; return [[mx, my], [W - mx, my], [W - mx, H - my], [mx, H - my]]; };
    try {
        const k = 220 / Math.max(W, H);
        const w = Math.max(8, Math.round(W * k)), h = Math.max(8, Math.round(H * k));
        const sm = document.createElement("canvas");
        sm.width = w; sm.height = h;
        const c = sm.getContext("2d", { willReadFrequently: true });
        c.filter = "blur(1.5px)";
        c.drawImage(cv, 0, 0, w, h);
        const px = c.getImageData(0, 0, w, h).data;
        const g = new Uint8Array(w * h);
        const hist = new Uint32Array(256);
        for (let i = 0; i < w * h; i++) {
            const r = px[i * 4], gg = px[i * 4 + 1], b = px[i * 4 + 2];
            // Clair et peu coloré : papier blanc (on pénalise la saturation pour ne pas confondre une table colorée)
            const v = Math.max(0, Math.round(0.299 * r + 0.587 * gg + 0.114 * b - 0.5 * (Math.max(r, gg, b) - Math.min(r, gg, b))));
            g[i] = v; hist[v]++;
        }
        const t = otsu(hist, w * h);
        const lab = new Int32Array(w * h).fill(-1);
        let best = -1, bestN = 0;
        const stack = new Int32Array(w * h);
        for (let s = 0, id = 0; s < w * h; s++) {
            if (g[s] < t || lab[s] >= 0) continue;
            let n = 0, sp = 0;
            stack[sp++] = s; lab[s] = id;
            while (sp) {
                const p = stack[--sp]; n++;
                const x = p % w, y = (p / w) | 0;
                if (x > 0 && lab[p - 1] < 0 && g[p - 1] >= t) { lab[p - 1] = id; stack[sp++] = p - 1; }
                if (x < w - 1 && lab[p + 1] < 0 && g[p + 1] >= t) { lab[p + 1] = id; stack[sp++] = p + 1; }
                if (y > 0 && lab[p - w] < 0 && g[p - w] >= t) { lab[p - w] = id; stack[sp++] = p - w; }
                if (y < h - 1 && lab[p + w] < 0 && g[p + w] >= t) { lab[p + w] = id; stack[sp++] = p + w; }
            }
            if (n > bestN) { bestN = n; best = id; }
            id++;
        }
        if (best < 0 || bestN < w * h * 0.12 || bestN > w * h * 0.97) return fallback();
        // Coins : points extrêmes selon x+y et x−y
        let tl = null, tr = null, br = null, bl = null;
        let a = Infinity, b2 = -Infinity, c2 = -Infinity, d = Infinity;
        for (let p = 0; p < w * h; p++) {
            if (lab[p] !== best) continue;
            const x = p % w, y = (p / w) | 0;
            if (x + y < a) { a = x + y; tl = [x, y]; }
            if (x + y > b2) { b2 = x + y; br = [x, y]; }
            if (x - y > c2) { c2 = x - y; tr = [x, y]; }
            if (x - y < d) { d = x - y; bl = [x, y]; }
        }
        const q = [tl, tr, br, bl].map(([x, y]) => [Math.min(W, Math.max(0, (x + 0.5) / k)), Math.min(H, Math.max(0, (y + 0.5) / k))]);
        if (area(q) < W * H * 0.1) return fallback();
        return q;
    } catch (e) { return fallback(); }
}

function otsu(hist, total) {
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sumB = 0, wB = 0, best = 0, t = 128;
    for (let i = 0; i < 256; i++) {
        wB += hist[i]; if (!wB) continue;
        const wF = total - wB; if (!wF) break;
        sumB += i * hist[i];
        const mB = sumB / wB, mF = (sum - sumB) / wF;
        const v = wB * wF * (mB - mF) * (mB - mF);
        if (v > best) { best = v; t = i; }
    }
    return t;
}

export function area(q) {
    let s = 0;
    for (let i = 0; i < 4; i++) { const [x1, y1] = q[i], [x2, y2] = q[(i + 1) % 4]; s += x1 * y2 - x2 * y1; }
    return Math.abs(s) / 2;
}

/** Matrice 3×3 qui envoie le carré unité (0,0)(1,0)(1,1)(0,1) sur le quadrilatère q. */
function squareToQuad(q) {
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
    const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2;
    const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
    let g = 0, hh = 0;
    if (sx !== 0 || sy !== 0) {
        const den = dx1 * dy2 - dx2 * dy1;
        g = (sx * dy2 - dx2 * sy) / den;
        hh = (dx1 * sy - sx * dy1) / den;
    }
    return [x1 - x0 + g * x1, x3 - x0 + hh * x3, x0, y1 - y0 + g * y1, y3 - y0 + hh * y3, y0, g, hh, 1];
}

/** Redresse le quadrilatère q de l'image en une page rectangulaire (au plus `max` px sur le grand côté). */
export function warp(cv, q, max = 2200) {
    const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    let ow = Math.max(d(q[0], q[1]), d(q[3], q[2]));
    let oh = Math.max(d(q[0], q[3]), d(q[1], q[2]));
    const k = Math.min(1.4, max / Math.max(ow, oh)); // un peu d'agrandissement pour les petits documents, sans excès
    ow = Math.max(16, Math.round(ow * k)); oh = Math.max(16, Math.round(oh * k));
    const W = cv.width, H = cv.height;
    const src = cv.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    const out = document.createElement("canvas");
    out.width = ow; out.height = oh;
    const oc = out.getContext("2d");
    const img = oc.createImageData(ow, oh);
    const dst = img.data;
    const [a, b, c, dd, e, f, g, hh] = squareToQuad(q);
    for (let y = 0; y < oh; y++) {
        const v = (y + 0.5) / oh;
        for (let x = 0; x < ow; x++) {
            const u = (x + 0.5) / ow;
            const z = g * u + hh * v + 1;
            let sx = (a * u + b * v + c) / z - 0.5, sy = (dd * u + e * v + f) / z - 0.5;
            if (sx < 0) sx = 0; else if (sx > W - 1.001) sx = W - 1.001;
            if (sy < 0) sy = 0; else if (sy > H - 1.001) sy = H - 1.001;
            const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0;
            const i00 = (y0 * W + x0) * 4, i10 = i00 + 4, i01 = i00 + W * 4, i11 = i01 + 4;
            const o = (y * ow + x) * 4;
            for (let ch = 0; ch < 3; ch++) {
                const top = src[i00 + ch] + (src[i10 + ch] - src[i00 + ch]) * fx;
                const bot = src[i01 + ch] + (src[i11 + ch] - src[i01 + ch]) * fx;
                dst[o + ch] = top + (bot - top) * fy;
            }
            dst[o + 3] = 255;
        }
    }
    oc.putImageData(img, 0, 0);
    return out;
}

/** Tourne un canevas d'un quart de tour (sens horaire). */
export function rotate(cv) {
    const out = document.createElement("canvas");
    out.width = cv.height; out.height = cv.width;
    const c = out.getContext("2d");
    c.translate(out.width, 0); c.rotate(Math.PI / 2);
    c.drawImage(cv, 0, 0);
    return out;
}

export const FILTERS = ["original", "auto", "noshadow", "document", "gray", "bright", "ink"];

/** Fond du papier estimé couleur par couleur (calculé en petit puis agrandi : rapide même sur une grande photo). */
function paperOf(cv) {
    const W = cv.width, H = cv.height;
    const k = Math.min(1, 220 / Math.max(W, H));
    const sw = Math.max(8, Math.round(W * k)), sh = Math.max(8, Math.round(H * k));
    const small = document.createElement("canvas");
    small.width = sw; small.height = sh;
    const sc = small.getContext("2d", { willReadFrequently: true });
    sc.drawImage(cv, 0, 0, sw, sh);
    const im = sc.getImageData(0, 0, sw, sh);
    const n = sw * sh, r = Math.max(3, Math.round(Math.max(sw, sh) / 30));
    for (let ch = 0; ch < 3; ch++) {
        const g = new Float32Array(n);
        // Maximum local d'abord (le papier est le plus clair), puis moyenne : le texte ne « salit » pas le fond
        for (let i = 0; i < n; i++) g[i] = im.data[i * 4 + ch];
        const mx = new Float32Array(n);
        for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
            let m = 0;
            for (let dy = -2; dy <= 2; dy++) { const yy = Math.min(sh - 1, Math.max(0, y + dy)); for (let dx = -2; dx <= 2; dx++) { const xx = Math.min(sw - 1, Math.max(0, x + dx)); if (g[yy * sw + xx] > m) m = g[yy * sw + xx]; } }
            mx[y * sw + x] = m;
        }
        const b = boxMean(mx, sw, sh, r);
        for (let i = 0; i < n; i++) im.data[i * 4 + ch] = b[i];
    }
    sc.putImageData(im, 0, 0);
    const big = document.createElement("canvas");
    big.width = W; big.height = H;
    const bc = big.getContext("2d", { willReadFrequently: true });
    bc.imageSmoothingQuality = "high";
    bc.drawImage(small, 0, 0, W, H);
    return bc.getImageData(0, 0, W, H).data;
}

/** Filtres en couleur : sans ombre, auto (couleurs nettes), lumineux. */
function colorFilter(cv, filter) {
    const W = cv.width, H = cv.height;
    const out = document.createElement("canvas");
    out.width = W; out.height = H;
    const c = out.getContext("2d", { willReadFrequently: true });
    c.drawImage(cv, 0, 0);
    const img = c.getImageData(0, 0, W, H);
    const p = img.data, n = W * H;
    const bg = filter === "bright" ? null : paperOf(cv);
    const cl = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
    for (let i = 0; i < n; i++) {
        let r = p[i * 4], g = p[i * 4 + 1], b = p[i * 4 + 2];
        if (bg) { r = cl(r / Math.max(1, bg[i * 4]) * 255); g = cl(g / Math.max(1, bg[i * 4 + 1]) * 255); b = cl(b / Math.max(1, bg[i * 4 + 2]) * 255); }
        if (filter === "auto") {
            r = cl((r - 35) * 1.16); g = cl((g - 35) * 1.16); b = cl((b - 35) * 1.16);
            const l = 0.299 * r + 0.587 * g + 0.114 * b;
            r = cl(l + (r - l) * 1.35); g = cl(l + (g - l) * 1.35); b = cl(l + (b - l) * 1.35);
        } else if (filter === "bright") {
            r = cl(r * 1.12 + 22); g = cl(g * 1.12 + 22); b = cl(b * 1.12 + 22);
        }
        p[i * 4] = r; p[i * 4 + 1] = g; p[i * 4 + 2] = b;
    }
    c.putImageData(img, 0, 0);
    return out;
}

/**
 * Filtres : « original » (couleurs, légèrement éclaircies), « document » (noir et blanc net, ombres
 * effacées, comme une photocopie), « gray » (niveaux de gris contrastés).
 */
export function applyFilter(cv, filter) {
    const W = cv.width, H = cv.height;
    const out = document.createElement("canvas");
    out.width = W; out.height = H;
    const c = out.getContext("2d", { willReadFrequently: true });
    c.drawImage(cv, 0, 0);
    if (filter === "original") return out;
    if (filter === "auto" || filter === "noshadow" || filter === "bright") return colorFilter(cv, filter);
    const img = c.getImageData(0, 0, W, H);
    const p = img.data, n = W * H;
    const g = new Float32Array(n);
    for (let i = 0; i < n; i++) g[i] = 0.299 * p[i * 4] + 0.587 * p[i * 4 + 1] + 0.114 * p[i * 4 + 2];
    // Fond estimé (moyenne locale large) : la division efface les ombres et le jaunissement du papier
    const r = Math.max(8, Math.round(Math.max(W, H) / 40));
    const bg = boxMean(g, W, H, r);
    for (let i = 0; i < n; i++) {
        let v = Math.min(255, (g[i] / Math.max(1, bg[i])) * 255);
        if (filter === "document") {
            // Courbe en S très raide : texte noir, papier blanc, sans les « trous » d'un seuil brutal
            v = 255 / (1 + Math.exp(-(v - 200) / 9));
        } else if (filter === "ink") {
            // Économie d'encre : texte gris foncé, fond blanc pur, aucun aplat sombre
            v = 255 / (1 + Math.exp(-(v - 190) / 14));
            v = 255 - (255 - v) * 0.62;
        } else {
            v = Math.max(0, Math.min(255, (v - 60) * 255 / 185));
        }
        p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = v;
    }
    c.putImageData(img, 0, 0);
    return out;
}

function boxMean(g, W, H, r) {
    // Image intégrale : moyenne d'un carré (2r+1)² en temps constant par pixel
    const I = new Float64Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) {
        let row = 0;
        for (let x = 0; x < W; x++) { row += g[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row; }
    }
    const out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
        const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
        for (let x = 0; x < W; x++) {
            const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
            const s = I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0];
            out[y * W + x] = s / ((x1 - x0) * (y1 - y0));
        }
    }
    return out;
}
