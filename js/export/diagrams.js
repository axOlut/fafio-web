// Graphiques à plusieurs séries et schémas : barres groupées, barres empilées, radar, chronogramme (Gantt),
// diagramme de production et organigramme. Dessinés en PNG comme les autres graphiques (copie de Diagrams.kt).
import { css } from "./canvasutil.js";

const W = 1600;
const SANS = 'Inter, "Open Sans", Roboto, "Helvetica Neue", Arial, sans-serif';
const INK = "#1F2937", MUTED = "#6B7280", GRID = "#E5E7EB";
const PALETTE = [0x4F46E5, 0xF97316, 0x10B981, 0x0EA5E9, 0xA855F7, 0xEF4444, 0xEAB308, 0x14B8A6, 0xEC4899, 0x64748B];

/** Types dessinés ici (les autres restent dans chart.js). */
export const DIAGRAM_TYPES = new Set(["GROUP", "STACK", "RADAR", "GANTT", "FLOW", "ORG"]);

/** Lignes « a ; b ; c » (ou tabulations) : cellules gardées à leur place, même vides. */
export function rowsOf(text) {
    return String(text || "").split("\n").map((l) => l.trim()).filter((l) => l).map((l) => l.split(/[;\t]/).map((x) => x.trim()));
}

const num = (s) => {
    const v = Number(String(s == null ? "" : s).replace(/\s/g, "").replace(",", "."));
    return String(s == null ? "" : s).trim() !== "" && !isNaN(v) ? v : null;
};

/** Séries : première ligne d'en-tête si ses valeurs ne sont pas des nombres. */
function table(rows, lang) {
    if (!rows.length) return null;
    let names = null, body = rows;
    if (rows[0].slice(1).some((x) => x !== "" && num(x) == null)) { names = rows[0].slice(1); body = rows.slice(1); }
    const n = Math.max(1, ...body.map((r) => r.length - 1), names ? names.length : 0);
    const word = lang === "en" ? "Series" : lang === "ar" ? "سلسلة" : "Série";
    names = Array.from({ length: n }, (_, i) => (names && names[i]) || `${word} ${i + 1}`);
    const cats = body.map((r) => r[0] || "");
    const vals = body.map((r) => Array.from({ length: n }, (_, i) => num(r[i + 1]) || 0));
    return cats.length ? { names, cats, vals } : null;
}

/** Hauteur de l'image selon le type et les données (les schémas grandissent avec le contenu). */
export function diagramHeight(spec) {
    const rows = rowsOf(spec.data);
    if (spec.type === "GANTT") return Math.max(500, 250 + rows.length * 74);
    if (spec.type === "FLOW") return Math.max(500, 120 + rows.length * 165);
    if (spec.type === "ORG") return 160 + orgLevels(rows).length * 210;
    if (spec.type === "RADAR") return 1150;
    return 1000;
}

export function hasData(spec) {
    const rows = rowsOf(spec.data);
    if (spec.type === "FLOW" || spec.type === "ORG") return rows.length > 0;
    if (spec.type === "GANTT") return rows.some((r) => num(r[1]) != null);
    return !!table(rows, spec.lang);
}

function font(c, size, bold) { c.font = `${bold ? "700 " : ""}${size}px ${SANS}`; }
function text(c, s, x, y, { color = INK, size = 28, bold = false, align = "left" } = {}) {
    font(c, size, bold); c.fillStyle = color; c.textAlign = align; c.textBaseline = "alphabetic"; c.fillText(s, x, y);
}
function ellipsize(c, s, maxW) {
    if (c.measureText(s).width <= maxW) return s;
    let t = s;
    while (t.length > 1 && c.measureText(t + "…").width > maxW) t = t.slice(0, -1);
    return t + "…";
}
/** Coupe un texte en lignes de largeur maximale (au plus maxLines). */
function wrap(c, s, maxW, size, bold, maxLines = 3) {
    font(c, size, bold);
    const words = String(s || "").split(/\s+/).filter((w) => w);
    const out = [];
    let cur = "";
    for (const w of words) {
        const t = cur ? cur + " " + w : w;
        if (c.measureText(t).width <= maxW || !cur) cur = t;
        else { out.push(cur); cur = w; }
    }
    if (cur) out.push(cur);
    if (out.length > maxLines) { out.length = maxLines; out[maxLines - 1] = ellipsize(c, out[maxLines - 1] + "…", maxW); }
    return out.map((l) => ellipsize(c, l, maxW));
}
function niceStep(raw) {
    if (raw <= 0) return 1;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const f = raw / mag;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
}
function fmt(v) {
    if (Math.abs(v - Math.round(v)) < 1e-9) return String(Math.round(v));
    return v.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}
function rr(c, x0, y0, x1, y1, r) {
    c.beginPath();
    if (c.roundRect) c.roundRect(x0, y0, x1 - x0, y1 - y0, r); else c.rect(x0, y0, x1 - x0, y1 - y0);
}
const color = (i, accent) => css(i === 0 && accent != null ? accent : PALETTE[i % PALETTE.length]);

function legend(c, names, accent, y) {
    font(c, 26, false);
    const items = names.map((n, i) => ({ n, w: 40 + c.measureText(n).width + 30, i }));
    const total = items.reduce((a, b) => a + b.w, 0);
    let x = (W - total) / 2;
    for (const it of items) {
        c.fillStyle = color(it.i, accent); rr(c, x, y - 22, x + 28, y + 4, 6); c.fill();
        text(c, it.n, x + 38, y, { color: INK, size: 26 });
        x += it.w;
    }
}

export function drawDiagram(c, spec, H) {
    const top0 = spec.title && spec.title.trim() ? 120 : 50;
    const rows = rowsOf(spec.data);
    if (spec.type === "GROUP" || spec.type === "STACK") bars(c, spec, table(rows, spec.lang), top0, H);
    else if (spec.type === "RADAR") radar(c, spec, table(rows, spec.lang), top0, H);
    else if (spec.type === "GANTT") gantt(c, spec, rows, top0);
    else if (spec.type === "FLOW") flow(c, spec, rows, top0);
    else if (spec.type === "ORG") org(c, spec, rows, top0);
}

// ------------------------------------------------------------ Barres groupées / empilées

function bars(c, spec, t, top0, H) {
    const stack = spec.type === "STACK";
    const multi = t.names.length > 1;
    const top = top0 + (multi ? 60 : 0) + 20, left = 170, right = W - 60, bottom = H - 150;
    if (multi) legend(c, t.names, spec.accent, top0 + 30);
    const totals = t.vals.map((v) => v.reduce((a, b) => a + Math.max(0, b), 0));
    const all = stack ? totals : t.vals.flat();
    let lo = Math.min(0, ...(stack ? t.vals.map((v) => v.reduce((a, b) => a + Math.min(0, b), 0)) : all)), hi = Math.max(0, ...all);
    if (hi === lo) hi = lo + 1;
    const step = niceStep((hi - lo) / 5);
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    const y = (v) => bottom - (v - lo) / (hi - lo) * (bottom - top);
    c.strokeStyle = GRID; c.lineWidth = 2;
    for (let v = lo; v <= hi + step / 2; v += step) {
        c.beginPath(); c.moveTo(left, y(v)); c.lineTo(right, y(v)); c.stroke();
        text(c, fmt(v), left - 16, y(v) + 10, { color: MUTED, size: 28, align: "right" });
    }
    c.strokeStyle = INK; c.lineWidth = 3;
    c.beginPath(); c.moveTo(left, top); c.lineTo(left, bottom); c.stroke();
    c.beginPath(); c.moveTo(left, y(0)); c.lineTo(right, y(0)); c.stroke();
    const n = t.cats.length, slot = (right - left) / n, k = t.names.length;
    font(c, 26, false);
    t.cats.forEach((cat, i) => text(c, ellipsize(c, cat, slot - 8), left + slot * (i + 0.5), bottom + 40, { color: MUTED, size: 26, align: "center" }));
    t.vals.forEach((vs, i) => {
        const cx = left + slot * (i + 0.5);
        if (stack) {
            const bw = Math.min(slot * 0.6, 170);
            let pos = 0, neg = 0;
            vs.forEach((v, s) => {
                const from = v >= 0 ? pos : neg, to = from + v;
                if (v >= 0) pos = to; else neg = to;
                c.fillStyle = color(s, spec.accent);
                c.fillRect(cx - bw / 2, Math.min(y(from), y(to)), bw, Math.abs(y(to) - y(from)));
                if (Math.abs(y(to) - y(from)) > 34) text(c, fmt(v), cx, (y(from) + y(to)) / 2 + 9, { color: "#FFFFFF", size: 24, bold: true, align: "center" });
            });
            text(c, fmt(totals[i]), cx, y(pos) - 14, { color: INK, size: 26, bold: true, align: "center" });
        } else {
            const group = Math.min(slot * 0.8, 120 * k), bw = group / k;
            vs.forEach((v, s) => {
                const x0 = cx - group / 2 + s * bw;
                c.fillStyle = color(s, spec.accent);
                rr(c, x0 + 3, Math.min(y(0), y(v)), x0 + bw - 3, Math.max(y(0), y(v)), 6); c.fill();
                if (bw > 44) text(c, fmt(v), x0 + bw / 2, v >= 0 ? y(v) - 12 : y(v) + 32, { color: INK, size: bw > 70 ? 24 : 20, bold: true, align: "center" });
            });
        }
    });
    if ((spec.xLabel || "").trim()) text(c, spec.xLabel, (left + right) / 2, H - 50, { size: 30, bold: true, align: "center" });
    if ((spec.yLabel || "").trim()) {
        c.save(); c.translate(50, (top + bottom) / 2); c.rotate(-Math.PI / 2);
        text(c, spec.yLabel, 0, 10, { size: 30, bold: true, align: "center" });
        c.restore();
    }
}

// ------------------------------------------------------------ Radar

function radar(c, spec, t, top0, H) {
    const multi = t.names.length > 1;
    if (multi) legend(c, t.names, spec.accent, H - 40);
    const cx = W / 2, cy = (top0 + (H - (multi ? 90 : 30))) / 2 + 10;
    const R = Math.min(W * 0.3, (H - top0 - (multi ? 90 : 30)) / 2 - 70);
    const n = t.cats.length;
    if (n < 3) { bars(c, { ...spec, type: "GROUP" }, t, top0, H); return; }
    const hi0 = Math.max(...t.vals.flat(), 1);
    const step = niceStep(hi0 / 5), hi = Math.ceil(hi0 / step) * step;
    const ang = (i) => -Math.PI / 2 + (2 * Math.PI * i) / n;
    const pt = (i, v) => [cx + Math.cos(ang(i)) * R * (v / hi), cy + Math.sin(ang(i)) * R * (v / hi)];
    c.strokeStyle = GRID; c.lineWidth = 2;
    for (let v = step; v <= hi + step / 2; v += step) {
        c.beginPath();
        for (let i = 0; i <= n; i++) { const [x, y] = pt(i % n, v); if (i === 0) c.moveTo(x, y); else c.lineTo(x, y); }
        c.stroke();
        text(c, fmt(v), cx + 8, cy - R * (v / hi) + 26, { color: MUTED, size: 22 });
    }
    for (let i = 0; i < n; i++) {
        const [x, y] = pt(i, hi);
        c.beginPath(); c.moveTo(cx, cy); c.lineTo(x, y); c.stroke();
        const [lx, ly] = pt(i, hi * 1.13);
        const cos = Math.cos(ang(i));
        text(c, ellipsize((font(c, 26, true), c), t.cats[i], 300), lx, ly + 10, { size: 26, bold: true, align: Math.abs(cos) < 0.2 ? "center" : cos > 0 ? "left" : "right" });
    }
    t.names.forEach((_, s) => {
        c.beginPath();
        for (let i = 0; i <= n; i++) { const [x, y] = pt(i % n, t.vals[i % n][s]); if (i === 0) c.moveTo(x, y); else c.lineTo(x, y); }
        c.globalAlpha = 0.16; c.fillStyle = color(s, spec.accent); c.fill(); c.globalAlpha = 1;
        c.strokeStyle = color(s, spec.accent); c.lineWidth = 5; c.lineJoin = "round"; c.stroke();
        for (let i = 0; i < n; i++) { const [x, y] = pt(i, t.vals[i][s]); c.fillStyle = color(s, spec.accent); c.beginPath(); c.arc(x, y, 9, 0, 2 * Math.PI); c.fill(); }
    });
}

// ------------------------------------------------------------ Chronogramme (Gantt)

function gantt(c, spec, rows, top0) {
    const acts = rows.map((r) => ({ name: r[0] || "", a: Math.max(1, Math.round(num(r[1]) || 1)), b: Math.round(num(r[2]) || num(r[1]) || 1), who: r[3] || "" }))
        .map((x) => ({ ...x, b: Math.max(x.a, x.b) }));
    const weeks = Math.max(4, ...acts.map((x) => x.b));
    const months = Math.ceil(weeks / 4);
    const names = (spec.xLabel || "").split(/[,;]/).map((x) => x.trim()).filter((x) => x);
    const mWord = spec.lang === "en" ? "Month" : spec.lang === "ar" ? "الشهر" : "Mois";
    const wWord = spec.lang === "en" ? "W" : spec.lang === "ar" ? "أ" : "S";
    const hasWho = acts.some((x) => x.who);
    const left = 40, nameW = 440, whoW = hasWho ? 220 : 0, right = W - 40;
    const gx0 = left + nameW, gx1 = right - whoW, cw = (gx1 - gx0) / (months * 4);
    const rowH = 74, y0 = top0 + 10, h1 = 56, h2 = 46;
    const yb = y0 + h1 + h2;
    // En-têtes : mois puis semaines
    c.fillStyle = "#F3F4F6"; c.fillRect(left, y0, right - left, h1 + h2);
    text(c, spec.lang === "en" ? "Activities" : spec.lang === "ar" ? "الأنشطة" : "Activités", left + 16, y0 + 66, { size: 28, bold: true });
    if (hasWho) text(c, spec.yLabel || (spec.lang === "en" ? "In charge" : spec.lang === "ar" ? "المسؤول" : "Responsable"), gx1 + whoW / 2, y0 + 66, { size: 24, bold: true, align: "center" });
    for (let m = 0; m < months; m++) {
        const x = gx0 + m * 4 * cw;
        font(c, 26, true);
        text(c, ellipsize(c, names[m] || `${mWord} ${m + 1}`, 4 * cw - 10), x + 2 * cw, y0 + 38, { size: 26, bold: true, align: "center" });
        for (let w = 0; w < 4; w++) text(c, `${wWord}${w + 1}`, x + (w + 0.5) * cw, y0 + h1 + 32, { color: MUTED, size: cw > 50 ? 22 : 18, align: "center" });
    }
    const yEnd = yb + acts.length * rowH;
    acts.forEach((x, i) => {
        const y = yb + i * rowH;
        if (i % 2 === 1) { c.fillStyle = "#FAFAFB"; c.fillRect(left, y, right - left, rowH); }
        const lines = wrap(c, x.name, nameW - 28, 25, false, 2);
        lines.forEach((l, k) => text(c, l, left + 16, y + rowH / 2 + 9 - (lines.length - 1) * 15 + k * 30, { size: 25 }));
        c.fillStyle = color(i % 3 === 0 ? 0 : i % 3 === 1 ? 2 : 1, spec.accent);
        rr(c, gx0 + (x.a - 1) * cw + 3, y + 16, gx0 + x.b * cw - 3, y + rowH - 16, 8); c.fill();
        if (x.who) { const wl = wrap(c, x.who, whoW - 20, 22, false, 2); wl.forEach((l, k) => text(c, l, gx1 + whoW / 2, y + rowH / 2 + 8 - (wl.length - 1) * 13 + k * 26, { color: MUTED, size: 22, align: "center" })); }
    });
    // Quadrillage
    c.strokeStyle = "#D1D5DB"; c.lineWidth = 1.5;
    for (let k = 0; k <= months * 4; k++) {
        const x = gx0 + k * cw;
        c.lineWidth = k % 4 === 0 ? 2.5 : 1;
        c.beginPath(); c.moveTo(x, k % 4 === 0 ? y0 : y0 + h1); c.lineTo(x, yEnd); c.stroke();
    }
    c.lineWidth = 1.5;
    for (let i = 0; i <= acts.length; i++) { c.beginPath(); c.moveTo(left, yb + i * rowH); c.lineTo(right, yb + i * rowH); c.stroke(); }
    c.beginPath(); c.moveTo(gx0, y0 + h1); c.lineTo(gx1, y0 + h1); c.stroke();
    c.strokeStyle = INK; c.lineWidth = 2.5;
    c.strokeRect(left, y0, right - left, yEnd - y0);
    c.beginPath(); c.moveTo(gx0, y0); c.lineTo(gx0, yEnd); c.stroke();
    if (hasWho) { c.beginPath(); c.moveTo(gx1, y0); c.lineTo(gx1, yEnd); c.stroke(); }
}

// ------------------------------------------------------------ Diagramme de production

function arrow(c, x0, y0, x1, y1, w = 4) {
    c.strokeStyle = INK; c.fillStyle = INK; c.lineWidth = w;
    c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
    const a = Math.atan2(y1 - y0, x1 - x0), s = 20;
    c.beginPath(); c.moveTo(x1, y1);
    c.lineTo(x1 - s * Math.cos(a - 0.4), y1 - s * Math.sin(a - 0.4));
    c.lineTo(x1 - s * Math.cos(a + 0.4), y1 - s * Math.sin(a + 0.4));
    c.closePath(); c.fill();
}

function flow(c, spec, rows, top0) {
    const n = rows.length;
    const bw = 560, bh = 96, gap = 69, cx = W / 2;
    rows.forEach((r, i) => {
        const y = top0 + 10 + i * (bh + gap);
        const oval = n > 2 && (i === 0 || i === n - 1);
        c.lineWidth = 3.5; c.strokeStyle = INK;
        c.fillStyle = oval ? css(spec.accent) + "22" : "#FFFFFF";
        if (oval) { c.beginPath(); c.ellipse(cx, y + bh / 2, bw / 2, bh / 2, 0, 0, 2 * Math.PI); c.fill(); c.stroke(); }
        else { rr(c, cx - bw / 2, y, cx + bw / 2, y + bh, 10); c.fill(); c.stroke(); }
        const lines = wrap(c, r[0] || "", bw - 60, 28, true, 2);
        lines.forEach((l, k) => text(c, l, cx, y + bh / 2 + 10 - (lines.length - 1) * 17 + k * 34, { size: 28, bold: true, align: "center" }));
        if (i < n - 1) arrow(c, cx, y + bh, cx, y + bh + gap - 2);
        const mid = y + bh / 2;
        if (r[1]) {
            const wl = wrap(c, r[1], 300, 25, false, 2);
            wl.forEach((l, k) => text(c, l, cx - bw / 2 - 112, mid + 9 - (wl.length - 1) * 15 + k * 30, { size: 25, align: "right" }));
            arrow(c, cx - bw / 2 - 100, mid, cx - bw / 2 - 4, mid, 3);
        }
        if (r[2]) {
            const wl = wrap(c, r[2], 300, 25, false, 2);
            wl.forEach((l, k) => text(c, l, cx + bw / 2 + 112, mid + 9 - (wl.length - 1) * 15 + k * 30, { size: 25, align: "left" }));
            arrow(c, cx + bw / 2 + 4, mid, cx + bw / 2 + 100, mid, 3);
        }
    });
}

// ------------------------------------------------------------ Organigramme

function orgTree(rows) {
    const nodes = rows.map((r, i) => ({ id: i, name: r[0] || "", parent: (r[1] || "").trim(), kids: [] }));
    const byName = new Map();
    nodes.forEach((n) => { if (!byName.has(n.name.toLowerCase())) byName.set(n.name.toLowerCase(), n); });
    const roots = [];
    nodes.forEach((n) => {
        const p = n.parent ? byName.get(n.parent.toLowerCase()) : null;
        if (p && p !== n) p.kids.push(n); else roots.push(n);
    });
    return roots;
}

function orgLevels(rows) {
    const levels = [];
    const walk = (n, d, seen) => { if (seen.has(n)) return; seen.add(n); (levels[d] = levels[d] || []).push(n); n.kids.forEach((k) => walk(k, d + 1, seen)); };
    const seen = new Set();
    orgTree(rows).forEach((r) => walk(r, 0, seen));
    return levels.length ? levels : [[]];
}

function org(c, spec, rows, top0) {
    const roots = orgTree(rows);
    const leaves = (n, seen = new Set()) => { if (seen.has(n)) return 1; seen.add(n); return n.kids.length ? n.kids.reduce((a, k) => a + leaves(k, seen), 0) : 1; };
    const total = roots.reduce((a, r) => a + leaves(r), 0);
    const slotW = (W - 80) / Math.max(1, total);
    const bw = Math.min(340, slotW - 24), bh = 104, vgap = 106;
    const pos = new Map();
    let cursor = 40;
    const place = (n, d, seen) => {
        if (seen.has(n)) return;
        seen.add(n);
        const y = top0 + 10 + d * (bh + vgap);
        if (!n.kids.length) { pos.set(n, [cursor + slotW / 2, y]); cursor += slotW; return; }
        n.kids.forEach((k) => place(k, d + 1, seen));
        const xs = n.kids.map((k) => pos.get(k)[0]);
        pos.set(n, [(Math.min(...xs) + Math.max(...xs)) / 2, y]);
    };
    const seen = new Set();
    roots.forEach((r) => place(r, 0, seen));
    c.strokeStyle = INK; c.lineWidth = 3;
    for (const [n, [x, y]] of pos) {
        if (!n.kids.length) continue;
        const mid = y + bh + vgap / 2;
        c.beginPath(); c.moveTo(x, y + bh); c.lineTo(x, mid); c.stroke();
        const xs = n.kids.map((k) => pos.get(k)[0]);
        c.beginPath(); c.moveTo(Math.min(...xs), mid); c.lineTo(Math.max(...xs), mid); c.stroke();
        n.kids.forEach((k) => { const [kx, ky] = pos.get(k); arrow(c, kx, mid, kx, ky - 2, 3); });
    }
    for (const [n, [x, y]] of pos) {
        const head = !n.parent || roots.includes(n);
        c.fillStyle = head ? css(spec.accent) : "#FFFFFF";
        c.strokeStyle = head ? css(spec.accent) : INK; c.lineWidth = 3;
        rr(c, x - bw / 2, y, x + bw / 2, y + bh, 12); c.fill(); c.stroke();
        const size = bw < 200 ? 20 : 25;
        const lines = wrap(c, n.name, bw - 24, size, true, 3);
        lines.forEach((l, k) => text(c, l, x, y + bh / 2 + 9 - (lines.length - 1) * (size * 0.6) + k * size * 1.2, { color: head ? "#FFFFFF" : INK, size, bold: true, align: "center" }));
    }
}
