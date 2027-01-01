// Éditeur de pages : le document s'affiche exactement comme il sera imprimé, et chaque rubrique (titre, paragraphe,
// liste entière) est une zone qu'on touche pour la modifier (effacer, réécrire, gras, taille, couleur…) et qu'on
// déplace d'un bloc ; le texte ajouté garde la police de l'endroit où l'on écrit et repousse la suite. On ajoute du texte, des images, des formes et des
// cadres, on les déplace et on les agrandit au doigt ; on change le fond d'une page (blanc, couleur, sa photo).
// Deux sources : un fichier PDF (le fichier d'origine est gardé, seules les retouches sont ajoutées),
// ou un document FAFIO dessiné par l'application (même rendu que l'aperçu).
import { lib } from "../file/convert.js";
import { el, shell, formatTools, draggable, colorChoices } from "./shell.js";
import { shrink } from "./editor.js";

const K = 96 / 72; // 1 point = 1,333 px à l'écran
const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const FAM = (f) => (/serif/i.test(f) && !/sans/i.test(f) ? "Times New Roman, serif" : /mono/i.test(f) ? "Courier New, monospace" : "Arial, Helvetica, sans-serif");
// Formes : tracés dans une boîte de 100 × 100, étirés à la taille choisie
const PATHS = {
    rect: "M0 0H100V100H0Z",
    roundRect: "M16 0H84Q100 0 100 16V84Q100 100 84 100H16Q0 100 0 84V16Q0 0 16 0Z",
    circle: "M0 50A50 50 0 1 0 100 50A50 50 0 1 0 0 50Z",
    triangle: "M50 0L100 100H0Z",
    rightTri: "M0 0L100 100H0Z",
    diamond: "M50 0L100 50L50 100L0 50Z",
    pentagon: "M50 0L100 38L81 100H19L0 38Z",
    hexagon: "M25 0H75L100 50L75 100H25L0 50Z",
    star: "M50 0L61.8 35.4H99L68.9 57.3L80.4 92.7L50 70.8L19.6 92.7L31.1 57.3L1 35.4H38.2Z",
    arrow: "M0 30H62V0L100 50L62 100V70H0Z",
    heart: "M50 95C22 74 0 56 0 31C0 13 14 0 30 0C40 0 47 6 50 15C53 6 60 0 70 0C86 0 100 13 100 31C100 56 78 74 50 95Z",
    bubble: "M0 0H100V72H42L20 100V72H0Z",
    plus: "M35 0H65V35H100V65H65V100H35V65H0V35H35Z",
    line: "M0 45H100V55H0Z",
};
const SHAPE_KINDS = ["rect", "roundRect", "circle", "triangle", "rightTri", "diamond", "pentagon", "hexagon", "star", "arrow", "heart", "bubble", "plus", "line"];
const FRAME_KINDS = ["frame", "frame2", "frameR", "frameD", "frameT"];
const isFrame = (k) => /^frame/.test(k);

// Début d'un point de liste : puce, tiret, « 1. », « a) », « iv. »
const BULLET = /^([•●▪■◦○‣∙·›▸◆➤✓✔\-–—*]|\d{1,3}[.)]|[a-zA-Z][.)]|[ivxIVX]{1,4}[.)])$/;
const MARK = /^\s*([•●▪■◦○‣∙·›▸◆➤✓✔\-–—*]|\d{1,3}[.)]|[a-zA-Z][.)]|[ivxIVX]{1,4}[.)]|[\uF000-\uF0FF\u25A0-\u25FF\u2022-\u2023])\s+/;

/**
 * Regroupe les lignes en rubriques : lignes voisines, même taille, même colonne (un titre plus grand reste seul ;
 * les lignes d'un tableau, qui ont des voisines sur la même hauteur, restent chacune seule).
 * Dans une rubrique, chaque paragraphe ou point de liste devient un « élément ».
 */
function blocksOf(lines, W) {
    const L = lines.map((l, j) => ({ ...l, j, right: l.x + l.w }));
    for (const l of L) l.solo = !L.some((o) => o !== l && Math.abs(o.base - l.base) < l.h * 0.5);
    const order = L.slice().sort((a, b) => a.top - b.top || a.x - b.x);
    const blocks = [];
    const allBold = (l) => l.runs.every((r) => r.bold || !r.str.trim());
    for (const l of order) {
        let B = null;
        for (let i = blocks.length - 1; i >= Math.max(0, blocks.length - 6) && !B; i--) {
            const b = blocks[i], prev = b.lines[b.lines.length - 1];
            const ok = l.solo && prev.solo
                && l.top > prev.top + prev.h * 0.5 && l.top - prev.base < Math.max(prev.h, l.h) * 0.95
                && Math.abs(l.h - prev.h) < Math.max(l.h, prev.h) * 0.18
                && l.x < b.x + b.w - l.h && l.right > b.x
                && !(b.lines.length === 1 && allBold(prev) && !allBold(l));
            if (ok) B = b;
        }
        if (B) { B.lines.push(l); const r = Math.max(B.x + B.w, l.right); B.x = Math.min(B.x, l.x); B.w = r - B.x; }
        else blocks.push({ lines: [l], x: l.x, w: l.w, top: l.top });
    }
    for (const B of blocks) {
        const ls = B.lines, last = ls[ls.length - 1];
        B.bottom = last.base + last.h * 0.3;
        const mids = ls.map((l) => l.x + l.w / 2);
        B.center = ls.length > 1 && Math.max(...mids) - Math.min(...mids) < ls[0].h * 0.8 && Math.max(...ls.map((l) => l.x)) - B.x > ls[0].h;
        if (ls.length === 1) B.center = Math.abs(ls[0].x + ls[0].w / 2 - W / 2) < W * 0.04 && ls[0].w < W * 0.7;
        // Éléments : un nouveau commence à chaque puce, après une ligne courte (fin de paragraphe) ou à un retrait
        B.items = [];
        let it = null;
        ls.forEach((l, i) => {
            const prev = ls[i - 1];
            const mark = MARK.test(l.text);
            const fresh = !it || mark || (!B.center && prev.right < B.x + B.w - l.h * 3 && !it.list) || (!B.center && !it.list && l.x - B.x > l.h * 0.8 && l.x - prev.x > l.h * 0.5);
            if (fresh) { it = { lines: [l], list: mark, x: l.x }; B.items.push(it); }
            else it.lines.push(l);
        });
        for (const it of B.items) {
            const gaps = it.lines.slice(1).map((l, i) => l.base - it.lines[i].base);
            it.lh = gaps.length ? gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)] : it.lines[0].h * 1.2;
            it.hang = it.list && it.lines[1] ? Math.max(0, it.lines[1].x - it.x) : 0;
        }
    }
    return blocks;
}

/** Regroupe des morceaux de texte { x, base, w, h, str, … } (en px) en lignes. */
function group(items) {
    items = items.filter((p) => p.str && p.h >= 2);
    // puces dessinées avec une police de symboles : leur hauteur annoncée est parfois énorme, on la ramène à celle du texte
    const hs = items.filter((p) => /[\p{L}\d]/u.test(p.str)).map((p) => p.h).sort((a, b) => a - b);
    const med = hs[Math.floor(hs.length / 2)] || 12;
    items = items.map((p) => (p.str.trim().length <= 2 && !/[\p{L}\d]/u.test(p.str) && p.h > med * 1.2 ? { ...p, h: med, w: Math.min(p.w, med) } : p));
    items.sort((a, b) => (Math.abs(a.base - b.base) < Math.min(a.h, b.h) * 0.35 ? a.x - b.x : a.base - b.base));
    const lines = [];
    for (const p of items) {
        const L = lines[lines.length - 1];
        const onlyMark = L && L.runs.length === 1 && (BULLET.test(L.runs[0].str.trim()) || (L.runs[0].str.trim().length === 1 && !/[\p{L}\d]/u.test(L.runs[0].str)));
        if (L && Math.abs(L.base - p.base) < Math.min(L.h, p.h) * 0.35 && p.x - (L.x + L.w) < L.h * (onlyMark ? 4 : 1.6) && p.x >= L.x + L.w - L.h * 0.6) {
            const gap = p.x - (L.x + L.w);
            if (gap > L.h * 0.15 && !/\s$/.test(L.runs[L.runs.length - 1].str) && !/^\s/.test(p.str)) L.runs.push({ ...p, str: " " });
            L.runs.push(p);
            L.w = Math.max(L.w, p.x + p.w - L.x);
            L.h = Math.max(L.h, p.h);
        } else if (p.str.trim()) lines.push({ x: p.x, base: p.base, h: p.h, w: p.w, runs: [p] });
    }
    return lines.map((l) => ({ ...l, text: l.runs.map((r) => r.str).join("").replace(/\s+$/, ""), top: l.base - l.h * 0.88 }));
}

/**
 * opts : { s, name, toast, notice, onBack, onChange(state), onSave(blob, name), onToWord(html, name), gate(fmt), mark, state }
 *   + bytes (fichier PDF)  ou  doc : { pages: [canvas], w, h (points), texts: [[…]], rerender(scale) }
 */
export async function openPdfEditor(host, opts) {
    const s = opts.s, toast = opts.toast || (() => {});
    const fromPdf = !!opts.bytes;
    let pdf = null, L = null;
    if (fromPdf) { L = await lib(); pdf = await L.getDocument({ data: opts.bytes.slice() }).promise; }
    const n = fromPdf ? Math.min(pdf.numPages, 80) : opts.doc.pages.length;
    let k = 1, selected = null;
    const pages = [], adds = [];

    const saves = [{ label: "PDF", sub: s("ed_save_pdf"), run: () => save("PDF") }];
    if (opts.onToWord) saves.push({ label: "Word", sub: s("pdf_to_word_sub"), run: () => save("DOCX") });
    const sh = shell(host, { s, name: opts.name, toast, notice: opts.notice, onBack: () => { flush(); opts.onBack(); }, saves });
    const wrapAll = el("div", { class: "pe-pages" });
    sh.stage.appendChild(wrapAll);

    const fit = () => {
        const maxW = Math.max(...pages.map((p) => p.W), 1);
        k = Math.min(1.25, (sh.stage.clientWidth - 24) / maxW);
        for (const p of pages) { p.el.style.transform = `scale(${k})`; p.box.style.width = p.W * k + "px"; p.box.style.height = p.H * k + "px"; }
    };

    // ---------- Pages et lignes
    for (let i = 0; i < n; i++) {
        let W, H, lines, vp = null, page = null;
        if (fromPdf) {
            page = await pdf.getPage(i + 1);
            vp = page.getViewport({ scale: K });
            W = vp.width; H = vp.height;
            const tc = await page.getTextContent();
            const items = [];
            for (const it of tc.items) {
                if (!it.str) continue;
                const tx = L.Util.transform(vp.transform, it.transform);
                if (Math.abs(tx[1]) > 0.01) continue;
                const st = tc.styles[it.fontName] || {};
                items.push({ x: tx[4], base: tx[5], h: Math.hypot(tx[2], tx[3]), w: it.width * vp.scale, str: it.str.replace(/^\s*[\uF000-\uF0FF]\s*$/, "•"), fontName: it.fontName, family: FAM(st.fontFamily || "") });
            }
            lines = group(items);
        } else {
            W = opts.doc.w * K; H = opts.doc.h * K;
            lines = group((opts.doc.texts[i] || []).map((t) => ({ ...t, x: t.x * K, base: t.base * K, w: t.w * K, h: t.h * K })));
        }
        const sheet = el("div", { class: "pe-page", style: { width: W + "px", height: H + "px" } });
        const bgLayer = el("div", { class: "pe-bg", hidden: true });
        const box = el("div", { class: "pe-box" }, sheet);
        sheet.appendChild(bgLayer);
        wrapAll.appendChild(box);
        const P = { i, el: sheet, box, W, H, vp, page, bgLayer, lines, blocks: [], bg: { kind: "orig" }, rendered: false };
        const solos = lines.filter((l) => !lines.some((o) => o !== l && Math.abs(o.base - l.base) < l.h * 0.5) && l.w > W * 0.3);
        P.textRight = solos.length ? Math.max(...solos.map((l) => l.x + l.w)) : 0;
        blocksOf(lines, W).forEach((B, j) => P.blocks.push(makeBlock(P, B, j)));
        pages.push(P);
    }

    // ---------- Rubriques : une zone modifiable par titre, paragraphe ou liste
    function runHtml(l) {
        // Document FAFIO : on connaît la police, la graisse et la couleur exactes de chaque morceau
        if (!fromPdf) return l.runs.map((r) => `<span style="font-family:${r.family.replace(/"/g, "'")};font-size:${r.h}px;font-weight:${r.bold ? 700 : 400};font-style:${r.italic ? "italic" : "normal"};--c:${r.color}">${esc(r.str)}</span>`).join("");
        return `<span style="font-size:${l.h}px">${esc(l.text)}</span>`;
    }
    function blockHtml(B) {
        let top = B.top;
        return B.items.map((it) => {
            const first = it.lines[0];
            const gap = Math.max(0, first.top - top);
            top = it.lines[it.lines.length - 1].base + it.lh - first.h * 0.88;
            const parts = it.lines.map((l, i) => {
                let h = `<span data-l="${l.j}">${runHtml(l)}</span>`;
                const next = it.lines[i + 1];
                if (next) h += /-$/.test(l.text) && /^[a-zà-ÿ]/.test(next.text) ? "" : " ";
                return h;
            }).join("");
            const style = `margin:${gap}px 0 0 ${it.x - B.x + it.hang}px;line-height:${it.lh}px;${it.hang ? `text-indent:-${it.hang}px;` : ""}`;
            return `<div class="pe-it" style="${style}">${parts}</div>`;
        }).join("");
    }
    function makeBlock(P, B, j) {
        const l0 = B.lines[0];
        const txtRun = B.lines.flatMap((l) => l.runs).find((r) => /[\p{L}\d]/u.test(r.str)) || l0.runs[0];
        const wrap = B.w > P.W * 0.45 || B.lines.length > 1 || B.items.some((it) => it.list);
        // une rubrique qui s'allonge se replie à la marge droite du texte de la page (comme dans Word)
        const width = B.center ? B.w : Math.max(B.w, (P.textRight || B.x + B.w) - B.x);
        const cover = el("div", { class: "pe-cover", hidden: true, style: { left: B.x - 2 + "px", top: B.top - 2 + "px", width: B.w + 5 + "px", height: B.bottom - B.top + 4 + "px" } });
        const node = el("div", { class: "pe-line pe-block" + (wrap ? "" : " nowrap"), contenteditable: "true", spellcheck: "false", "data-id": `${P.i}-${j}`,
            style: { left: B.x + "px", top: B.top + "px", [wrap ? "width" : "minWidth"]: (wrap ? width + l0.h * 0.4 : B.w) + "px", fontSize: l0.h + "px", fontFamily: txtRun.family, textAlign: B.center ? "center" : "" } });
        const html = blockHtml(B);
        node.innerHTML = html;
        const b = { ...B, P, home: P, j, node, cover, edited: false, dx: 0, dy: 0, ord: null, color: l0.runs[0].color || "#000", bg: "#fff", orig: html, fixed: B.top > P.H * 0.93 || B.bottom < P.H * 0.07, fam: txtRun.family };
        node.addEventListener("focus", () => { if (!b.h0) b.h0 = node.offsetHeight; select(node); });
        node.addEventListener("input", (e) => {
            if (e.inputType === "insertParagraph") continueList(node);
            markEdited(b); relayout(); changed();
        });
        P.el.append(cover, node);
        return b;
    }
    // Entrée dans une liste : le nouveau point reçoit la puce ou le numéro suivant, dans le même style
    function continueList(node) {
        const sel = getSelection();
        let cur = sel.anchorNode;
        while (cur && cur.parentNode !== node) cur = cur.parentNode;
        const prev = cur && cur.previousElementSibling;
        if (!prev || (cur.textContent || "").trim()) return;
        const m = MARK.exec(prev.textContent || "");
        if (!m) return;
        const mk = m[1];
        let next = mk;
        if (/^\d+$/.test(mk.slice(0, -1))) next = +mk.slice(0, -1) + 1 + mk.slice(-1);
        else if (/^[a-y][.)]$/i.test(mk)) next = String.fromCharCode(mk.charCodeAt(0) + 1) + mk.slice(-1);
        document.execCommand("insertText", false, next + " ");
    }
    const allBlocks = () => pages.flatMap((P) => P.blocks);
    const shown = (b) => b.edited || b.dx || b.dy || b.P !== b.home;
    const inFlow = (b) => !b.fixed && !b.dx && !b.dy;

    // ---------- Texte qui grandit ou rétrécit : la suite de la page (texte, bandeaux, images) monte ou descend
    // par bandes ; document FAFIO : ce qui ne tient plus passe en haut de la page suivante (page ajoutée au besoin).
    function rowBlank(P, y) {
        if (!P.canvas) return false;
        try {
            const R = P.R, d = P.canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, Math.max(0, Math.round(y * R)), P.canvas.width, 1).data;
            let lo = 765, hi = 0;
            for (let i = 0; i < d.length; i += 12) { const v = d[i] + d[i + 1] + d[i + 2]; if (v < lo) lo = v; if (v > hi) hi = v; }
            return hi - lo < 45;
        } catch (e) { return false; }
    }
    function bandsOf(P) {
        if (P.bands) return P.bands;
        const geo = P.blocks.filter((b) => !b.fixed).sort((a, b) => a.top - b.top);
        const lowFixed = P.blocks.filter((b) => b.fixed && b.top > P.H / 2).map((b) => b.top - 6);
        P.limit = Math.min(P.H * 0.95, ...lowFixed);
        const bands = [];
        geo.forEach((b, i) => {
            const prev = geo[i - 1];
            const from = prev ? Math.max(prev.bottom + 1, prev.top + 2) : Math.max(0, b.top - 6);
            // coupe sur une rangée vide juste au-dessus de la rubrique (un bandeau de titre reste entier)
            let cut = from;
            for (let y = Math.floor(b.top) - 1; y > from; y--) if (rowBlank(P, y)) { cut = y; break; }
            if (bands.length) bands[bands.length - 1].y1 = cut;
            bands.push({ b, y0: cut, y1: b.bottom + 2, home: P, i });
        });
        for (const bd of bands) bd.h = Math.max(1, bd.y1 - bd.y0);
        P.flowTop = bands.length ? bands[0].y0 : P.H * 0.08;
        if (P.canvas) P.bands = bands;
        return bands;
    }
    let warned = false;
    function relayout() {
        let carry = [];
        for (let pi = 0; pi < pages.length || carry.length; pi++) {
            if (pi >= pages.length) { if (fromPdf) break; addPage(); }
            const P = pages[pi];
            const own = bandsOf(P).slice().sort((a, b) => (a.b.ord ?? a.i) - (b.b.ord ?? b.i));
            const list = [...carry, ...own];
            carry = [];
            const limit = P.limit || P.H * 0.95;
            let y = own.length ? P.flowTop : Math.max(P.flowTop || 0, P.H * 0.08);
            const placed = [];
            for (let i = 0; i < list.length; i++) {
                const bd = list[i], b = bd.b;
                const grow = b.edited && b.h0 && inFlow(b) ? b.node.offsetHeight - b.h0 : 0;
                const h = Math.max(2, bd.h + grow);
                if (!fromPdf && placed.length && y + h > limit + 1) { carry = list.slice(i); break; }
                if (fromPdf && y + h > limit + 1 && grow > 0 && !warned) { warned = true; toast(s("pe_no_room")); }
                placed.push({ bd, y });
                y += h;
            }
            const same = placed.every((x) => x.bd.home === P && Math.abs(x.y - x.bd.y0) < 0.5) && placed.length === own.length;
            P.comp = same ? null : placed;
            for (const { bd, y: yy } of placed) if (inFlow(bd.b)) place(bd.b, P, yy + (bd.b.top - bd.y0));
            for (const b of P.blocks) if (!inFlow(b)) place(b, P, b.top + b.dy);
            drawComp(P);
        }
        // pages ajoutées devenues vides
        for (let i = pages.length - 1; i >= 0 && pages[i].extra; i--) {
            const P = pages[i];
            if (allBlocks().some((b) => b.P === P) || adds.some((a) => a.page === i)) break;
            P.box.remove(); pages.pop();
        }
        for (const b of allBlocks()) show(b);
        if (selected) showBar();
    }
    function place(b, P, top) {
        if (b.P !== P) { b.P = P; P.el.appendChild(b.node); }
        b.node.style.left = b.x + b.dx + "px";
        b.node.style.top = top + "px";
    }
    // La page recomposée : bandes copiées de la page d'origine à leur nouvelle place, anciens textes recouverts
    function composeInto(c, P, srcOf, R) {
        const bgc = P.compBg || "#fff";
        c.fillStyle = bgc;
        c.fillRect(0, P.flowTop * R, P.W * R, ((P.limit || P.H) - P.flowTop) * R);
        for (const { bd, y } of P.comp) {
            const src = srcOf(bd.home);
            if (!src) continue;
            const Rs = src.width / bd.home.W;
            c.drawImage(src, 0, bd.y0 * Rs, bd.home.W * Rs, bd.h * Rs, 0, y * R, P.W * R, bd.h * R);
            for (const o of bd.home.blocks) if (shown(o) && o.top >= bd.y0 - 1 && o.bottom <= bd.y1 + 1) {
                c.fillStyle = o.bg; c.fillRect((o.x - 2) * R, (y + o.top - bd.y0 - 2) * R, (o.w + 5) * R, (o.bottom - o.top + 4) * R);
            }
        }
    }
    function drawComp(P) {
        if (!P.comp) { if (P.compCv) P.compCv.hidden = true; return; }
        const base = P.canvas;
        const R = base ? base.width / P.W : 2;
        if (!P.compCv) { P.compCv = el("canvas", { class: "pe-canvas pe-comp" }); P.el.insertBefore(P.compCv, P.bgLayer.nextSibling); }
        const cv = P.compCv;
        cv.hidden = false;
        cv.width = Math.round(P.W * R); cv.height = Math.round(P.H * R);
        const c = cv.getContext("2d");
        if (base) c.drawImage(base, 0, 0); else { c.fillStyle = "#fff"; c.fillRect(0, 0, cv.width, cv.height); }
        if (base && !P.compBg) {
            // couleur du papier : la plus fréquente de la page
            const d = base.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, base.width, base.height).data;
            const hist = new Map(); let best = 0, key = 0;
            for (let i = 0; i < d.length; i += 4 * 97) { const kk = (d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | d[i + 2] >> 3; const v = (hist.get(kk) || 0) + 1; hist.set(kk, v); if (v > best) { best = v; key = kk; } }
            P.compBg = `rgb(${(key >> 10 & 31) * 8 + 4},${(key >> 5 & 31) * 8 + 4},${(key & 31) * 8 + 4})`;
        }
        composeInto(c, P, (H) => H.canvas, R);
        cv.style.visibility = P.bg.kind === "orig" ? "" : "hidden";
    }
    function addPage() {
        const W = pages[0].W, H = pages[0].H;
        const sheet = el("div", { class: "pe-page", style: { width: W + "px", height: H + "px", background: "#fff" } });
        const bgLayer = el("div", { class: "pe-bg", hidden: true });
        sheet.appendChild(bgLayer);
        const box = el("div", { class: "pe-box" }, sheet);
        wrapAll.appendChild(box);
        const P = { i: pages.length, el: sheet, box, W, H, bgLayer, lines: [], blocks: [], bands: [], flowTop: Math.min(...pages.filter((q) => q.i > 0 && q.flowTop).map((q) => q.flowTop), H * 0.12), limit: pages[pages.length - 1].limit || H * 0.93, bg: { kind: "orig" }, rendered: true, extra: true };
        pages.push(P);
        fit();
        return P;
    }

    // ---------- Petite barre d'une rubrique : ✥ glisser, ↑ ↓ échanger avec la rubrique voisine
    const bar = el("div", { class: "pe-bbar", contenteditable: "false" });
    const barBtn = (txt, label, fn) => el("button", { type: "button", class: "pe-bb", "aria-label": label, title: label, onPointerdown: (e) => { e.preventDefault(); fn(e); } }, txt);
    const selBlock = () => allBlocks().find((b) => b.node === selected);
    bar.append(
        barBtn("✥", s("ed_move"), (e) => dragBlock(e)),
        barBtn("↑", s("pe_up"), () => swapBlock(-1)),
        barBtn("↓", s("pe_down"), () => swapBlock(1)));
    function showBar() {
        const b = selBlock();
        if (!b) { bar.remove(); return; }
        b.P.el.appendChild(bar);
        bar.style.left = b.node.offsetLeft + "px";
        bar.style.top = b.node.offsetTop + "px";
        bar.style.transform = `translateY(-100%) scale(${1 / k})`;
    }
    function dragBlock(e) {
        const b = selBlock(); if (!b) return;
        const x0 = e.clientX, y0 = e.clientY, dx0 = b.dx, t0 = parseFloat(b.node.style.top) - b.top;
        const home = b.P === b.home; // une rubrique passée à la page suivante ne se glisse que de côté
        markEdited(b);
        const move = (ev) => { b.dx = dx0 + (ev.clientX - x0) / k; if (home) b.dy = t0 + (ev.clientY - y0) / k; if (!b.dy && !b.dx) b.dy = 0.01; relayout(); };
        const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); changed(); };
        addEventListener("pointermove", move); addEventListener("pointerup", up);
    }
    function swapBlock(dir) {
        const a = selBlock(); if (!a) return;
        const P = a.home;
        if (!inFlow(a) || a.P !== P) { toast(s(dir < 0 ? "pe_top" : "pe_bottom")); return; }
        const own = bandsOf(P).slice().sort((x, y) => (x.b.ord ?? x.i) - (y.b.ord ?? y.i));
        own.forEach((bd, i) => { bd.b.ord = i; });
        const i = own.findIndex((bd) => bd.b === a), o = own[i + dir];
        if (!o) { toast(s(dir < 0 ? "pe_top" : "pe_bottom")); return; }
        [a.ord, o.b.ord] = [o.b.ord, a.ord];
        relayout(); changed();
    }

    // Rendu des pages (PDF : à l'approche, pour économiser la mémoire ; FAFIO : déjà dessinées)
    const io = new IntersectionObserver((entries) => entries.forEach((en) => { if (en.isIntersecting) render(pages.find((p) => p.box === en.target)); }), { root: sh.stage, rootMargin: "600px" });
    pages.forEach((p) => io.observe(p.box));
    async function render(P) {
        if (!P || P.rendered) return;
        P.rendered = true;
        let cv;
        if (fromPdf) {
            const R = Math.min(2, (window.devicePixelRatio || 1) * 1.25);
            const vp2 = P.page.getViewport({ scale: K * R });
            cv = el("canvas", { class: "pe-canvas", width: Math.round(vp2.width), height: Math.round(vp2.height) });
            await P.page.render({ canvasContext: cv.getContext("2d"), viewport: vp2 }).promise;
            for (const b of P.blocks) for (const ln of b.lines) {
                try {
                    const fn = ln.runs[0].fontName;
                    const f = P.page.commonObjs.has(fn) ? P.page.commonObjs.get(fn) : null;
                    const nm = (f && (f.name || f.loadedName)) || "";
                    const bold = !!(f && f.bold) || /bold|black|heavy|semibold/i.test(nm);
                    const italic = !!(f && f.italic) || /italic|oblique/i.test(nm);
                    const span = !b.edited && b.node.querySelector(`[data-l="${ln.j}"]`);
                    if (span) { span.style.fontWeight = bold ? "700" : "400"; span.style.fontStyle = italic ? "italic" : "normal"; }
                } catch (e) { /* police inconnue */ }
                if (!b.edited) b.orig = b.node.innerHTML;
            }
        } else {
            cv = opts.doc.pages[P.i];
            cv.classList.add("pe-canvas");
        }
        P.canvas = cv; P.R = cv.width / P.W;
        P.el.prepend(cv);
        P.bands = null;
        applyBg(P);
        if (P.comp || P.blocks.some((b) => shown(b) || b.ord != null)) relayout();
    }

    function sample(P, b) {
        if (!P.canvas) return;
        const c = P.canvas.getContext("2d", { willReadFrequently: true });
        const R = P.R;
        const x = Math.max(0, Math.floor((b.x - 2) * R)), y = Math.max(0, Math.floor(b.top * R));
        const w = Math.max(2, Math.floor((b.w + 4) * R)), h = Math.max(2, Math.floor((b.bottom - b.top) * R));
        const d = c.getImageData(x, y, Math.min(w, P.canvas.width - x), Math.min(h, P.canvas.height - y)).data;
        let light = [0, 0, 0, -1], dark = [0, 0, 0, 999];
        const hist = new Map();
        for (let i = 0; i < d.length; i += 4) {
            const lum = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
            const key = (d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | d[i + 2] >> 3;
            hist.set(key, (hist.get(key) || 0) + 1);
            if (lum < dark[3]) dark = [d[i], d[i + 1], d[i + 2], lum];
            if (lum > light[3]) light = [d[i], d[i + 1], d[i + 2], lum];
        }
        let best = 0, bgKey = 0;
        for (const [key, v] of hist) if (v > best) { best = v; bgKey = key; }
        const bg = [(bgKey >> 10 & 31) * 8 + 4, (bgKey >> 5 & 31) * 8 + 4, (bgKey & 31) * 8 + 4];
        const hex = (r, g, b2) => "#" + [r, g, b2].map((v) => Math.min(255, Math.max(0, v)).toString(16).padStart(2, "0")).join("");
        b.bg = hex(...bg);
        if (fromPdf) { const fg = bg[0] * 0.299 + bg[1] * 0.587 + bg[2] * 0.114 > 128 ? dark : light; b.color = hex(fg[0], fg[1], fg[2]); }
        b.sampled = true;
    }
    // Rubrique affichée par-dessus la page : sa place d'origine est recouverte, le texte est visible (où qu'il soit)
    function show(b) {
        const orig = b.home.bg.kind === "orig";
        const on = shown(b) || !orig;
        if (on && orig && !b.sampled) sample(b.home, b);
        b.node.classList.toggle("edited", on);
        if (fromPdf) b.node.style.color = on ? b.color : "";
        const inComp = !!b.home.comp && !b.fixed;
        const opaque = on && orig && !b.dx && !b.dy && b.P === b.home && !inComp;
        b.node.style.background = opaque ? b.bg : "transparent";
        b.cover.hidden = !(on && orig) || inComp;
        if (on && orig) b.cover.style.background = b.bg;
    }
    function markEdited(b) {
        if (b.edited) return;
        b.edited = true;
        show(b);
    }
    function select(node) {
        sh.screen.querySelectorAll(".pe-sel").forEach((x) => x.classList.remove("pe-sel"));
        selected = node;
        if (node) (node.closest(".pe-add") || node).classList.add("pe-sel");
        if (node && node.closest(".pe-add-shape") && sh.bar.querySelector('[data-p="shape"]')) shapePanel(true);
        showBar();
    }

    // ---------- Fond de page : l'original, blanc, une couleur ou sa photo (les textes restent par-dessus)
    function applyBg(P) {
        const orig = P.bg.kind === "orig";
        if (P.canvas) P.canvas.style.visibility = orig ? "" : "hidden";
        if (P.compCv) P.compCv.style.visibility = orig ? "" : "hidden";
        P.bgLayer.hidden = orig;
        P.bgLayer.style.background = P.bg.kind === "color" ? P.bg.color : "#fff";
        P.bgLayer.style.backgroundImage = P.bg.kind === "image" ? `url("${P.bg.src}")` : "";
        for (const b of P.blocks) { if (!orig && fromPdf && !b.sampled) sample(P, b); show(b); }
    }
    const bgInput = el("input", { type: "file", accept: "image/*", hidden: true, onChange: async (e) => {
        const f = e.target.files[0]; e.target.value = "";
        if (!f) return;
        const P = visiblePage();
        P.bg = { kind: "image", src: await shrink(f, 1800) };
        applyBg(P); changed();
    } });
    function bgPanel() {
        const P = visiblePage();
        const set = (bg) => { P.bg = bg; applyBg(P); changed(); };
        sh.showPanel("bg", el("div", { class: "stack-s" },
            el("div", { class: "ed-lbl" }, s("pe_bg_for", P.i + 1)),
            el("div", { class: "ed-row", style: { flexWrap: "wrap" } },
                el("button", { type: "button", class: "ed-item", onClick: () => set({ kind: "orig" }) }, s("pe_bg_orig")),
                el("button", { type: "button", class: "ed-item", onClick: () => set({ kind: "color", color: "#ffffff" }) }, s("pe_bg_white")),
                el("button", { type: "button", class: "ed-item", onClick: () => bgInput.click() }, s("pe_bg_photo"))),
            colorChoices((c) => set({ kind: "color", color: c }), s, P.bg.color || "")));
    }

    // ---------- Ajouts : texte, images, formes et cadres
    function visiblePage() {
        const top = sh.stage.getBoundingClientRect().top + 80;
        return pages.find((p) => p.box.getBoundingClientRect().bottom > top) || pages[0];
    }
    function styleShape(inner, d) {
        const w = Math.max(1, d.width || 3);
        Object.assign(inner.style, { border: "none", borderRadius: "0", background: "transparent" });
        inner.replaceChildren();
        if (d.kind === "frame") inner.style.border = `${w}px solid ${d.color}`;
        else if (d.kind === "frame2") inner.style.border = `${Math.max(5, w * 2)}px double ${d.color}`;
        else if (d.kind === "frameR") { inner.style.border = `${w}px solid ${d.color}`; inner.style.borderRadius = "22px"; }
        else if (d.kind === "frameD") inner.style.border = `${w}px dashed ${d.color}`;
        else if (d.kind === "frameT") inner.style.border = `${w * 3}px solid ${d.color}`;
        else {
            const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            svg.setAttribute("viewBox", "0 0 100 100"); svg.setAttribute("preserveAspectRatio", "none");
            svg.style.cssText = "width:100%;height:100%;display:block;overflow:visible";
            const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
            p.setAttribute("d", PATHS[d.kind] || PATHS.rect);
            if (d.outline && d.kind !== "line") { p.setAttribute("fill", "none"); p.setAttribute("stroke", d.color); p.setAttribute("stroke-width", w); p.setAttribute("vector-effect", "non-scaling-stroke"); p.setAttribute("stroke-linejoin", "round"); }
            else p.setAttribute("fill", d.color);
            svg.appendChild(p); inner.appendChild(svg);
        }
    }
    function addBox(P, kind, st) {
        const handle = el("span", { class: "pe-handle", title: s("ed_move") }, "✥");
        const resize = el("span", { class: "pe-resize" });
        let content;
        if (kind === "text") { content = el("div", { class: "pe-add-text", contenteditable: "true" }); content.innerHTML = st.html || esc(s("pdf_new_text")); }
        else if (kind === "image") content = el("img", { src: st.src, alt: "" });
        else { content = el("div", { class: "pe-shape" }); styleShape(content, st.shape); }
        const frame = kind === "shape" && isFrame(st.shape.kind);
        const node = el("div", { class: "pe-add pe-add-" + (kind === "shape" ? "shape" : kind) + (frame ? " pe-frame" : ""), style: { left: st.x + "px", top: st.y + "px", width: st.w + "px", height: st.h ? st.h + "px" : "auto" } }, content, handle, resize);
        node.addEventListener("pointerdown", () => select(kind === "text" ? content : node));
        // Cadre : le toucher passe au travers (on peut modifier le texte dessous) ; on le prend par ses poignées
        if (frame) [handle, resize].forEach((hd) => hd.addEventListener("pointerdown", () => select(node)));
        if (kind === "text") content.addEventListener("input", changed);
        draggable(node, { handle, resize, scale: () => k, onEnd: changed, keepRatio: kind === "image" || (kind === "shape" && st.shape.kind === "circle" && false) });
        P.el.appendChild(node);
        const a = { page: P.i, kind, node, content, shape: kind === "shape" ? { ...st.shape } : null };
        adds.push(a);
        return a;
    }
    const imgInput = el("input", { type: "file", accept: "image/*", hidden: true, onChange: async (e) => {
        const f = e.target.files[0]; e.target.value = "";
        if (!f) return;
        const src = await shrink(f, 1400);
        const im = new Image(); im.src = src; await im.decode().catch(() => {});
        const P = visiblePage();
        const w = Math.min(P.W * 0.5, im.naturalWidth || 300);
        select(addBox(P, "image", { x: (P.W - w) / 2, y: P.H * 0.3, w, h: w * ((im.naturalHeight || 1) / (im.naturalWidth || 1)), src }).node);
        changed();
    } });
    let shapeColor = "#2341E6", shapeWidth = 3, shapeOutline = false;
    const mini = (kind) => {
        const box = el("span", { class: "pe-shape-ico" });
        if (isFrame(kind)) { const f = el("span", { class: "pe-mini-frame" }); styleShape(f, { kind, color: "#374151", width: 2 }); box.appendChild(f); }
        else { const f = el("span", { class: "pe-mini-shape" }); styleShape(f, { kind, color: "#374151" }); box.appendChild(f); }
        return box;
    };
    function shapePanel(keepOpen) {
        const cur = () => adds.find((x) => x.node === selected && x.kind === "shape");
        const a = cur();
        // La couleur, l'épaisseur et l'aspect s'appliquent à la forme choisie à ce moment-là
        const update = () => { const b = cur(); if (b) { Object.assign(b.shape, { color: shapeColor, width: shapeWidth, outline: shapeOutline }); styleShape(b.content, b.shape); changed(); } };
        if (a) { shapeColor = a.shape.color; shapeWidth = a.shape.width; shapeOutline = !!a.shape.outline; }
        const place = (kind) => {
            const P = visiblePage();
            const m = 36;
            const st = isFrame(kind) ? { x: m, y: m, w: P.W - 2 * m, h: P.H - 2 * m } : kind === "line" ? { x: P.W * 0.2, y: P.H * 0.5, w: P.W * 0.6, h: 12 } : { x: P.W * 0.35, y: P.H * 0.35, w: P.W * 0.3, h: P.W * 0.3 };
            const b = addBox(P, "shape", { ...st, shape: { kind, color: shapeColor, width: shapeWidth, outline: shapeOutline } });
            select(b.node); changed();
        };
        const pick = (kinds) => el("div", { class: "ed-grid pe-shape-grid" }, kinds.map((kind) => el("button", { type: "button", class: "ed-item pe-shape-pick", title: s("pe_shape_" + kind), "aria-label": s("pe_shape_" + kind), onClick: () => place(kind) }, mini(kind), el("small", {}, s("pe_shape_" + kind)))));
        const outlineBtn = el("button", { type: "button", class: "ed-item" + (shapeOutline ? " on" : ""), onClick: () => { shapeOutline = !shapeOutline; outlineBtn.classList.toggle("on", shapeOutline); outlineBtn.textContent = s(shapeOutline ? "pe_outline" : "pe_filled"); update(); } }, s(shapeOutline ? "pe_outline" : "pe_filled"));
        const content = el("div", { class: "stack-s" },
            el("div", { class: "ed-lbl" }, s("pe_shapes")), pick(SHAPE_KINDS),
            el("div", { class: "ed-lbl" }, s("pe_frames")), pick(FRAME_KINDS),
            el("div", { class: "ed-row" }, el("span", { class: "ed-lbl" }, s("pe_shape_style")), outlineBtn),
            el("div", { class: "ed-lbl" }, s("pe_shape_color")),
            colorChoices((c) => { shapeColor = c; update(); }, s, shapeColor),
            el("div", { class: "ed-row" }, el("span", { class: "ed-lbl" }, s("pe_shape_width")),
                el("input", { type: "range", min: 1, max: 16, value: shapeWidth, class: "grow", onInput: (e) => { shapeWidth = +e.target.value; update(); } })));
        if (keepOpen) sh.hidePanel();
        sh.showPanel("shape", content);
    }

    function removeSelected() {
        if (!selected) { toast(s("pdf_pick_first")); return; }
        const add = adds.find((a) => a.node === selected || a.content === selected);
        if (add) { add.node.remove(); adds.splice(adds.indexOf(add), 1); select(null); changed(); return; }
        const b = allBlocks().find((x) => x.node === selected);
        if (b) { markEdited(b); b.node.innerHTML = ""; relayout(); changed(); }
    }

    // ---------- État : sauvegarde automatique, annuler / rétablir
    const serialize = () => ({
        v: 3,
        edits: allBlocks().filter((b) => b.edited || b.dx || b.dy || b.ord != null).map((b) => ({ id: b.node.dataset.id, html: b.edited ? b.node.innerHTML : null, bg: b.bg, color: b.color, align: b.node.style.textAlign || "", dx: b.dx, dy: b.dy, ord: b.ord })),
        adds: adds.map((a) => ({ page: a.page, kind: a.kind, x: a.node.offsetLeft, y: a.node.offsetTop, w: a.node.offsetWidth, h: a.node.offsetHeight, html: a.kind === "text" ? a.content.innerHTML : null, src: a.kind === "image" ? a.content.src : null, shape: a.shape })),
        bgs: pages.map((P) => (P.bg.kind === "orig" ? null : P.bg)),
    });
    function apply(st) {
        for (const b of allBlocks()) {
            Object.assign(b, { edited: false, dx: 0, dy: 0, ord: null });
            b.node.innerHTML = b.orig; b.node.style.textAlign = b.center ? "center" : "";
        }
        adds.splice(0).forEach((a) => a.node.remove());
        pages.forEach((P, i) => { P.bg = (st.bgs && st.bgs[i]) || { kind: "orig" }; });
        for (const e of st.edits || []) {
            const [pi, li] = e.id.split("-").map(Number);
            const P = pages[pi];
            if (!P) continue;
            if ((st.v || 2) < 3) {
                // ancienne version (une zone par ligne) : la ligne retouchée est reprise dans sa rubrique
                const b = P.blocks.find((x) => x.lines.some((l) => l.j === li));
                const span = b && b.node.querySelector(`[data-l="${li}"]`);
                if (!span) continue;
                span.innerHTML = e.html; b.edited = true; b.bg = e.bg; b.color = e.color || b.color; b.sampled = !!e.bg;
                continue;
            }
            const b = P.blocks[li];
            if (!b) continue;
            Object.assign(b, { edited: e.html != null, bg: e.bg, color: e.color || b.color, dx: e.dx || 0, dy: e.dy || 0, ord: e.ord ?? null, sampled: !!e.bg });
            if (e.html != null) { b.node.innerHTML = e.html; b.node.style.textAlign = e.align || ""; }
        }
        pages.forEach((P) => { if (P.rendered || !fromPdf) applyBg(P); });
        relayout();
        for (const a of st.adds || []) if (pages[a.page]) addBox(pages[a.page], a.kind, a);
    }
    const past = [], future = [];
    let last = "", timer = 0, snapT = 0;
    const snap = () => { const now = JSON.stringify(serialize()); if (now !== last) { past.push(last); if (past.length > 40) past.shift(); future.length = 0; last = now; } };
    function changed() { clearTimeout(snapT); snapT = setTimeout(snap, 500); clearTimeout(timer); timer = setTimeout(flush, 700); }
    function flush() { clearTimeout(timer); opts.onChange && opts.onChange(serialize()); }
    const jump = (from, to) => { snap(); if (!from.length) return; to.push(last); last = from.pop(); apply(JSON.parse(last)); flush(); };

    // ---------- Barre d'outils (les outils de Word, sur la vraie page)
    const fmt = formatTools(sh, s, (ed) => { const b = allBlocks().find((x) => x.node === ed || x.node.contains(ed)); if (b) { markEdited(b); relayout(); } changed(); });
    sh.setTools([
        sh.btn("undo", s("ed_undo"), () => jump(past, future)), sh.btn("redo", s("ed_redo"), () => jump(future, past)), el("span", { class: "ed-sep" }),
        sh.btn("text", s("pdf_add_text"), () => { const P = visiblePage(); const a = addBox(P, "text", { x: P.W * 0.2, y: P.H * 0.4, w: P.W * 0.6 }); select(a.content); a.content.focus(); document.execCommand("selectAll"); changed(); }),
        sh.btn("image", s("ed_image"), () => imgInput.click()),
        sh.btn(s("pe_shapes"), s("pe_shapes"), () => shapePanel(false), { "data-p": "shape", class: "ed-btn ed-wide" }),
        sh.btn(s("pe_bg"), s("pe_bg"), bgPanel, { "data-p": "bg", class: "ed-btn ed-wide" }),
        sh.btn("del", s("pdf_delete"), removeSelected), el("span", { class: "ed-sep" }),
        ...fmt, imgInput, bgInput,
    ]);

    // ---------- Enregistrer
    const cssHex = (c) => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c || ""); return m ? "#" + [m[1], m[2], m[3]].map((x) => (+x).toString(16).padStart(2, "0")).join("") : /^#/.test(c || "") ? c : "#000000"; };
    const runsOf = (node) => {
        const runs = [];
        const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
        for (let t = w.nextNode(); t; t = w.nextNode()) {
            if (t.nodeType === 1) { if (t.tagName === "BR" || (t.tagName === "DIV" && t !== node && runs.length)) runs.push({ br: true }); continue; }
            if (!t.nodeValue) continue;
            const cs = getComputedStyle(t.parentElement);
            runs.push({ text: t.nodeValue.replace(/\u00a0/g, " "), fam: cs.fontFamily, bold: parseInt(cs.fontWeight, 10) >= 600, italic: cs.fontStyle === "italic", size: parseFloat(cs.fontSize), color: cssHex(cs.color), u: /underline/.test(cs.textDecorationLine) });
        }
        return runs;
    };
    const visible = (b) => shown(b) || b.home.bg.kind !== "orig";
    const fontOf = (r) => `${r.italic ? "italic " : ""}${r.bold ? "700 " : "400 "}${r.size}px ${r.fam}`;
    // Morceaux de texte tels qu'ils s'affichent à l'écran (retours à la ligne compris), en px de page
    function fragments(node, sheetEl) {
        const sr = sheetEl.getBoundingClientRect(), out = [], range = document.createRange();
        const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        for (let t = w.nextNode(); t; t = w.nextNode()) {
            const txt = t.nodeValue;
            if (!txt || !txt.trim()) continue;
            const cs = getComputedStyle(t.parentElement);
            const st = { fam: cs.fontFamily, bold: parseInt(cs.fontWeight, 10) >= 600, italic: cs.fontStyle === "italic", size: parseFloat(cs.fontSize), color: cssHex(cs.color), u: /underline/.test(cs.textDecorationLine) };
            const re = /\S+\s*|\s+/g;
            let m, cur = null;
            while ((m = re.exec(txt))) {
                range.setStart(t, m.index); range.setEnd(t, m.index + m[0].length);
                const r = range.getClientRects()[0];
                if (!r) continue;
                const top = (r.top - sr.top) / k, left = (r.left - sr.left) / k;
                if (cur && Math.abs(cur.top - top) < 1) cur.text += m[0];
                else { cur = { ...st, text: m[0], x: left, top, h: r.height / k }; out.push(cur); }
            }
        }
        const c = document.createElement("canvas").getContext("2d");
        for (const f of out) {
            c.font = fontOf(f);
            const mm = c.measureText("Hg");
            const asc = mm.fontBoundingBoxAscent || f.size * 0.8, desc = mm.fontBoundingBoxDescent || f.size * 0.2;
            f.base = f.top + (f.h - (asc + desc)) / 2 + asc;
            f.text = f.text.replace(/\u00a0/g, " ").replace(/\s+$/, "");
        }
        return out.filter((f) => f.text);
    }
    function drawFragsCanvas(c, frags) {
        c.textBaseline = "alphabetic"; c.textAlign = "left";
        for (const f of frags) {
            c.font = fontOf(f); c.fillStyle = f.color;
            c.fillText(f.text, f.x, f.base);
            if (f.u) c.fillRect(f.x, f.base + f.size * 0.12, c.measureText(f.text).width, Math.max(0.8, f.size / 16));
        }
    }
    async function save(fmt) {
        flush();
        if (opts.gate && !(await opts.gate(fmt, pages.length))) return;
        await sh.busy(async () => {
            select(null);
            if (fmt === "DOCX") return toWord();
            const blob = fromPdf ? await savePdfFile() : await saveDocPdf();
            await opts.onSave(blob, opts.name.replace(/\.(pdf|docx|pptx)$/i, "") + ".pdf");
        });
    }

    // — Document FAFIO : pages redessinées en haute qualité, retouches dessinées par-dessus
    async function saveDocPdf() {
        const S2 = 2.5;
        const hi = await opts.doc.rerender(S2);
        const out = [];
        const sc = S2 / K; // pixels du canevas par px de page
        for (const P of pages) {
            const src = hi.pages[P.i];
            const cv = document.createElement("canvas");
            cv.width = src ? src.width : Math.round(P.W * sc); cv.height = src ? src.height : Math.round(P.H * sc);
            const c = cv.getContext("2d");
            if (!src) { c.fillStyle = "#fff"; c.fillRect(0, 0, cv.width, cv.height); }
            if (P.bg.kind === "orig") { if (src) c.drawImage(src, 0, 0); if (P.comp) composeInto(c, P, (H) => hi.pages[H.i], sc); }
            else {
                c.fillStyle = P.bg.kind === "color" ? P.bg.color : "#fff";
                c.fillRect(0, 0, cv.width, cv.height);
                if (P.bg.kind === "image") await drawCover(c, P.bg.src, cv.width, cv.height);
            }
            c.save(); c.scale(sc, sc);
            for (const b of P.blocks) if (visible(b) && P.bg.kind === "orig" && !(P.comp && !b.fixed)) { c.fillStyle = b.bg; c.fillRect(b.x - 1.5, b.top - 1, b.w + 4, b.bottom - b.top + 2.5); }
            for (const b of allBlocks()) if (b.P === P && visible(b)) drawFragsCanvas(c, fragments(b.node, P.el));
            for (const a of adds.filter((x) => x.page === P.i)) await drawAddCanvas(c, a);
            c.restore();
            if (opts.mark) {
                c.font = `${7.5 * S2}px "Helvetica Neue", Arial, sans-serif`; c.fillStyle = "rgba(107,114,128,0.85)"; c.textAlign = "center"; c.textBaseline = "bottom";
                c.fillText(opts.mark, cv.width / 2, cv.height - 7 * S2);
            }
            out.push(cv);
        }
        const { toPdf } = await import("../export/pdf.js");
        const bytes = await toPdf({ pages: out, w: opts.doc.w, h: opts.doc.h }, opts.name);
        return new Blob([bytes], { type: "application/pdf" });
    }
    async function drawCover(c, src, w, h) {
        const im = new Image(); im.src = src; await im.decode().catch(() => {});
        const r = Math.max(w / im.naturalWidth, h / im.naturalHeight);
        const iw = im.naturalWidth * r, ih = im.naturalHeight * r;
        c.drawImage(im, (w - iw) / 2, (h - ih) / 2, iw, ih);
    }
    function drawRunsCanvas(c, runs, x0, base, maxW, align, lineGap) {
        const lines = [[]];
        for (const r of runs) if (r.br) lines.push([]); else lines[lines.length - 1].push(r);
        let y = base;
        for (const ln of lines) {
            const fontOf = (r) => `${r.italic ? "italic " : ""}${r.bold ? "700 " : "400 "}${r.size}px ${r.fam}`;
            let width = 0;
            for (const r of ln) { c.font = fontOf(r); width += c.measureText(r.text).width; }
            let x = x0 + (align === "center" ? (maxW - width) / 2 : align === "right" ? maxW - width : 0);
            c.textBaseline = "alphabetic"; c.textAlign = "left";
            for (const r of ln) {
                c.font = fontOf(r); c.fillStyle = r.color;
                c.fillText(r.text, x, y);
                const w = c.measureText(r.text).width;
                if (r.u) c.fillRect(x, y + r.size * 0.12, w, Math.max(0.8, r.size / 16));
                x += w;
            }
            y += lineGap || Math.max(...ln.map((r) => r.size), 12) * 1.25;
        }
    }
    async function drawAddCanvas(c, a) {
        const x = a.node.offsetLeft, y = a.node.offsetTop, w = a.node.offsetWidth, h = a.node.offsetHeight;
        if (a.kind === "image") { const im = new Image(); im.src = a.content.src; await im.decode().catch(() => {}); c.drawImage(im, x, y, w, h); }
        else if (a.kind === "text") {
            const runs = runsOf(a.content); const first = runs.find((r) => !r.br); const size = first ? first.size : 16;
            drawRunsCanvas(c, runs, x + 4, y + 4 + size * 0.95, w - 8, a.content.style.textAlign, size * 1.25);
        } else {
            const d = a.shape, lw = Math.max(1, d.width || 3);
            c.strokeStyle = d.color; c.fillStyle = d.color; c.lineWidth = lw; c.setLineDash([]);
            const rr = (x1, y1, w1, h1, r) => { c.beginPath(); c.roundRect ? c.roundRect(x1, y1, w1, h1, r) : c.rect(x1, y1, w1, h1); };
            if (d.kind === "frame") c.strokeRect(x + lw / 2, y + lw / 2, w - lw, h - lw);
            else if (d.kind === "frameT") { c.lineWidth = lw * 3; c.strokeRect(x + lw * 1.5, y + lw * 1.5, w - lw * 3, h - lw * 3); }
            else if (d.kind === "frameD") { c.setLineDash([lw * 3, lw * 2]); c.strokeRect(x + lw / 2, y + lw / 2, w - lw, h - lw); c.setLineDash([]); }
            else if (d.kind === "frame2") { const t = Math.max(5, lw * 2) / 3; c.lineWidth = t; c.strokeRect(x + t / 2, y + t / 2, w - t, h - t); c.strokeRect(x + t * 2.5, y + t * 2.5, w - t * 5, h - t * 5); }
            else if (d.kind === "frameR") { rr(x + lw / 2, y + lw / 2, w - lw, h - lw, 22); c.stroke(); }
            else {
                const p = new Path2D();
                p.addPath(new Path2D(PATHS[d.kind] || PATHS.rect), new DOMMatrix([w / 100, 0, 0, h / 100, x, y]));
                c.lineJoin = "round";
                if (d.outline && d.kind !== "line") c.stroke(p); else c.fill(p);
            }
        }
    }

    // — Fichier PDF : le fichier d'origine est gardé, les retouches sont ajoutées par-dessus
    async function savePdfFile() {
        const PL = await import("../vendor/pdf-lib.esm.min.js");
        const doc = await PL.PDFDocument.load(opts.bytes, { ignoreEncryption: true });
        const fonts = {};
        const fontFor = async (fam, bold, italic) => {
            const base = /times|serif|georgia|garamond|cambria/i.test(fam) && !/sans/i.test(fam) ? "Times" : /courier|mono/i.test(fam) ? "Courier" : "Helvetica";
            const name = { Helvetica: ["Helvetica", "HelveticaBold", "HelveticaOblique", "HelveticaBoldOblique"], Times: ["TimesRoman", "TimesRomanBold", "TimesRomanItalic", "TimesRomanBoldItalic"], Courier: ["Courier", "CourierBold", "CourierOblique", "CourierBoldOblique"] }[base][(bold ? 1 : 0) + (italic ? 2 : 0)];
            return fonts[name] || (fonts[name] = await doc.embedFont(PL.StandardFonts[name]));
        };
        const col = (hex) => { const v = parseInt((hex || "#000000").replace("#", "").slice(0, 6), 16); return PL.rgb((v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255); };
        const pngOf = async (cv) => doc.embedPng(cv.toDataURL("image/png"));
        const textImage = async (text, r) => {
            const cv = document.createElement("canvas"), sc = 4;
            const c0 = cv.getContext("2d");
            const f = `${r.italic ? "italic " : ""}${r.bold ? "700 " : ""}${r.size * sc}px ${r.fam}`;
            c0.font = f;
            cv.width = Math.ceil(c0.measureText(text).width) + 4; cv.height = Math.ceil(r.size * sc * 1.3);
            const c = cv.getContext("2d"); c.font = f; c.fillStyle = r.color; c.fillText(text, 2, r.size * sc);
            return { png: await pngOf(cv), w: (cv.width / sc) * 0.75, h: (cv.height / sc) * 0.75, asc: r.size * 0.75 };
        };
        async function drawRuns(page, runs, startX, baseY, maxW, align, lineGap) {
            const lines = [[]];
            for (const r of runs) if (r.br) lines.push([]); else lines[lines.length - 1].push(r);
            let y = baseY;
            for (const ln of lines) {
                const parts = []; let width = 0;
                for (const r of ln) {
                    const sizePt = r.size * 0.75;
                    const font = await fontFor(r.fam, r.bold, r.italic);
                    let ok = true;
                    try { font.encodeText(r.text); } catch (e) { ok = false; }
                    if (ok) { const w = font.widthOfTextAtSize(r.text, sizePt); parts.push({ r, font, sizePt, w }); width += w; }
                    else { const im = await textImage(r.text, r); parts.push({ r, im, sizePt, w: im.w }); width += im.w; }
                }
                let x = startX + (align === "center" ? (maxW - width) / 2 : align === "right" ? maxW - width : 0);
                for (const p of parts) {
                    if (p.font) page.drawText(p.r.text, { x, y, size: p.sizePt, font: p.font, color: col(p.r.color) });
                    else page.drawImage(p.im.png, { x, y: y - (p.im.h - p.im.asc), width: p.im.w, height: p.im.h });
                    if (p.r.u) page.drawLine({ start: { x, y: y - p.sizePt * 0.12 }, end: { x: x + p.w, y: y - p.sizePt * 0.12 }, thickness: Math.max(0.5, p.sizePt / 16), color: col(p.r.color) });
                    x += p.w;
                }
                y -= lineGap || (Math.max(...ln.map((r) => r.size), 12) * 0.75 * 1.25);
            }
        }
        const pt = (P, x, y) => P.vp.convertToPdfPoint(x, y);
        const rect = (P, x, y, w, h) => { const [x1, y1] = pt(P, x, y + h), [x2, y2] = pt(P, x + w, y); return { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) }; };
        for (const P of pages) {
            const pageAdds = adds.filter((a) => a.page === P.i);
            const here = allBlocks().filter((b) => (b.P === P || b.home === P) && visible(b));
            if (!here.length && !pageAdds.length && P.bg.kind === "orig") continue;
            const pg = doc.getPage(P.i);
            if (P.bg.kind !== "orig") {
                const full = rect(P, 0, 0, P.W, P.H);
                pg.drawRectangle({ ...full, color: col(P.bg.kind === "color" ? P.bg.color : "#ffffff") });
                if (P.bg.kind === "image") {
                    const cv = document.createElement("canvas"); cv.width = Math.round(P.W * 2); cv.height = Math.round(P.H * 2);
                    await drawCover(cv.getContext("2d"), P.bg.src, cv.width, cv.height);
                    pg.drawImage(await doc.embedJpg(cv.toDataURL("image/jpeg", 0.9)), full);
                }
            }
            if (P.comp && P.bg.kind === "orig") {
                // page recomposée (texte qui a poussé la suite) : la page est redessinée en image nette
                const R2 = 2.5, vp2 = P.page.getViewport({ scale: K * R2 });
                const src = el("canvas", { width: Math.round(vp2.width), height: Math.round(vp2.height) });
                await P.page.render({ canvasContext: src.getContext("2d"), viewport: vp2 }).promise;
                const cv = el("canvas", { width: src.width, height: src.height });
                const c = cv.getContext("2d"); c.drawImage(src, 0, 0);
                composeInto(c, P, () => src, src.width / P.W);
                pg.drawImage(await doc.embedJpg(cv.toDataURL("image/jpeg", 0.92)), rect(P, 0, 0, P.W, P.H));
            }
            for (const b of here) if (b.home === P && P.bg.kind === "orig" && !(P.comp && !b.fixed)) pg.drawRectangle({ ...rect(P, b.x - 1.5, b.top - 1, b.w + 4, b.bottom - b.top + 2.5), color: col(b.bg) });
            for (const b of here) if (b.P === P) for (const f of fragments(b.node, P.el)) {
                const [bx, by] = pt(P, f.x, f.base);
                await drawRuns(pg, [{ text: f.text, fam: f.fam, bold: f.bold, italic: f.italic, size: f.size, color: f.color, u: f.u }], bx, by, 0, "");
            }
            for (const a of pageAdds) {
                const x = a.node.offsetLeft, y = a.node.offsetTop, w = a.node.offsetWidth, h = a.node.offsetHeight;
                if (a.kind === "image") {
                    const src = a.content.src;
                    pg.drawImage(/^data:image\/png/.test(src) ? await doc.embedPng(src) : await doc.embedJpg(src), rect(P, x, y, w, h));
                } else if (a.kind === "text") {
                    const runs = runsOf(a.content); const first = runs.find((r) => !r.br); const size = first ? first.size : 16;
                    const [bx, by] = pt(P, x + 4, y + 4 + size * 0.95); const [ex] = pt(P, x + w - 4, y);
                    await drawRuns(pg, runs, bx, by, Math.abs(ex - bx), a.content.style.textAlign, size * 1.25 * 0.75);
                } else {
                    // Formes et cadres : dessinés sur une image transparente nette, posée à leur place
                    const sc = 3, cv = document.createElement("canvas");
                    cv.width = Math.max(2, Math.round(w * sc)); cv.height = Math.max(2, Math.round(h * sc));
                    const c = cv.getContext("2d"); c.scale(sc, sc);
                    await drawAddCanvas(c, { ...a, node: { offsetLeft: 0, offsetTop: 0, offsetWidth: w, offsetHeight: h } });
                    pg.drawImage(await pngOf(cv), rect(P, x, y, w, h));
                }
            }
        }
        return new Blob([await doc.save()], { type: "application/pdf" });
    }

    // — Word : paragraphes reconstitués, ouverts dans l'éditeur « comme Word »
    async function toWord() {
        let html = "";
        for (const P of pages) {
            if (P.i) html += '<hr class="pb">';
            const bl = allBlocks().filter((b) => b.P === P && b.node.textContent.trim()).sort((a, b) => parseFloat(a.node.style.top) - parseFloat(b.node.style.top));
            const sizes = bl.map((b) => b.lines[0].h).sort((a, b) => a - b);
            const med = sizes[Math.floor(sizes.length / 2)] || 12;
            for (const b of bl) {
                const h = b.lines[0].h;
                const tag = h > med * 1.35 ? "h2" : "p";
                const align = b.node.style.textAlign || (b.center ? "center" : "");
                const fam = fromPdf ? `font-family:${b.fam.split(",")[0]};` : "";
                for (const it of b.node.querySelectorAll(":scope > div, :scope > p")) {
                    if (!it.textContent.trim()) continue;
                    html += `<${tag} style="margin:0 0 ${Math.round(med * 0.5)}px;${align ? "text-align:" + align : ""}"><span style="${fam}">${it.innerHTML.replace(/--c:([^;"]+)/g, "color:$1")}</span></${tag}>`;
                }
                const loose = [...b.node.childNodes].filter((x) => x.nodeType === 3 && x.nodeValue.trim());
                if (loose.length) html += `<p>${esc(loose.map((x) => x.nodeValue).join(" "))}</p>`;
            }
        }
        await opts.onToWord(html.replace(/font-size:([\d.]+)px/g, (m, v) => `font-size:${Math.round((v / K) * 2) / 2}pt`), opts.name.replace(/\.(pdf|docx|pptx)$/i, "") + ".docx");
    }

    const ro = new ResizeObserver(fit);
    ro.observe(sh.stage);
    fit();
    if (!fromPdf) pages.forEach((P) => render(P));
    for (const b of allBlocks()) b.h0 = b.node.offsetHeight;
    if (opts.state) apply(opts.state);
    last = JSON.stringify(serialize());
    if (pages[0]) render(pages[0]);
    return { flush, destroy: () => { ro.disconnect(); io.disconnect(); pdf && pdf.destroy(); } };
}
