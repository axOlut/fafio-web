// Éditeur de pages : le document s'affiche exactement comme il sera imprimé, et chaque ligne de texte se touche
// pour la modifier (effacer, remplacer, gras, taille, couleur…). On ajoute du texte, des images, des formes et des
// cadres, on les déplace et on les agrandit au doigt ; on change le fond d'une page (blanc, couleur, sa photo).
// Deux sources : un fichier PDF (le fichier d'origine est gardé, seules les retouches sont ajoutées),
// ou un document FAFIO dessiné par l'application (même rendu que l'aperçu).
import { lib } from "../file/convert.js";
import { el, shell, formatTools, draggable, COLORS, spectrum } from "./shell.js";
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

/** Regroupe des morceaux de texte { x, base, w, h, str, … } (en px) en lignes. */
function group(items) {
    items = items.filter((p) => p.str && p.h >= 2);
    items.sort((a, b) => (Math.abs(a.base - b.base) < Math.min(a.h, b.h) * 0.35 ? a.x - b.x : a.base - b.base));
    const lines = [];
    for (const p of items) {
        const L = lines[lines.length - 1];
        if (L && Math.abs(L.base - p.base) < Math.min(L.h, p.h) * 0.35 && p.x - (L.x + L.w) < L.h * 1.6 && p.x >= L.x + L.w - L.h * 0.6) {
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
                items.push({ x: tx[4], base: tx[5], h: Math.hypot(tx[2], tx[3]), w: it.width * vp.scale, str: it.str, fontName: it.fontName, family: FAM(st.fontFamily || "") });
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
        const P = { i, el: sheet, box, W, H, vp, page, bgLayer, lines: [], bg: { kind: "orig" }, rendered: false };
        lines.forEach((ln, j) => {
            const fam = fromPdf ? ln.runs[0].family : ln.runs[0].family;
            const cover = el("div", { class: "pe-cover", hidden: true, style: { left: ln.x - 1 + "px", top: ln.top - 1 + "px", width: ln.w + 3 + "px", height: ln.h * 1.18 + 2 + "px" } });
            const node = el("div", { class: "pe-line", contenteditable: "true", spellcheck: "false", "data-id": `${i}-${j}`,
                style: { left: ln.x + "px", top: ln.top + "px", minWidth: ln.w + "px", height: ln.h * 1.18 + "px", fontSize: ln.h + "px", lineHeight: ln.h * 1.18 + "px", fontFamily: fam } });
            // Document FAFIO : on connaît la police, la graisse et la couleur exactes de chaque morceau
            const html = fromPdf ? esc(ln.text) : ln.runs.map((r) => `<span style="font-family:${r.family.replace(/"/g, "'")};font-size:${r.h}px;font-weight:${r.bold ? 700 : 400};font-style:${r.italic ? "italic" : "normal"};--c:${r.color}">${esc(r.str)}</span>`).join("");
            node.innerHTML = html;
            const line = { ...ln, fam, node, cover, edited: false, bold: !!ln.runs[0].bold, italic: !!ln.runs[0].italic, color: ln.runs[0].color || "#000", bg: "#fff", orig: html, fontName: ln.runs[0].fontName };
            node.addEventListener("input", () => { markEdited(P, line); changed(); });
            node.addEventListener("focus", () => select(node));
            node.addEventListener("keydown", (e) => { if (e.key === "Enter") e.preventDefault(); });
            sheet.append(cover, node);
            P.lines.push(line);
        });
        pages.push(P);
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
            for (const ln of P.lines) {
                try {
                    const f = P.page.commonObjs.has(ln.fontName) ? P.page.commonObjs.get(ln.fontName) : null;
                    const nm = (f && (f.name || f.loadedName)) || "";
                    ln.bold = !!(f && f.bold) || /bold|black|heavy|semibold/i.test(nm);
                    ln.italic = !!(f && f.italic) || /italic|oblique/i.test(nm);
                    if (!ln.edited) { ln.node.style.fontWeight = ln.bold ? "700" : "400"; ln.node.style.fontStyle = ln.italic ? "italic" : "normal"; }
                } catch (e) { /* police inconnue */ }
            }
        } else {
            cv = opts.doc.pages[P.i];
            cv.classList.add("pe-canvas");
        }
        P.canvas = cv; P.R = cv.width / P.W;
        P.el.prepend(cv);
        applyBg(P);
    }

    function sample(P, ln) {
        if (!P.canvas) return;
        const c = P.canvas.getContext("2d", { willReadFrequently: true });
        const R = P.R;
        const x = Math.max(0, Math.floor((ln.x - 2) * R)), y = Math.max(0, Math.floor(ln.top * R));
        const w = Math.max(2, Math.floor((ln.w + 4) * R)), h = Math.max(2, Math.floor(ln.h * 1.1 * R));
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
        const hex = (r, g, b) => "#" + [r, g, b].map((v) => Math.min(255, Math.max(0, v)).toString(16).padStart(2, "0")).join("");
        ln.bg = hex(...bg);
        if (fromPdf) { const fg = bg[0] * 0.299 + bg[1] * 0.587 + bg[2] * 0.114 > 128 ? dark : light; ln.color = hex(fg[0], fg[1], fg[2]); }
    }
    function showLine(ln, withCover) {
        ln.node.classList.add("edited");
        if (fromPdf) ln.node.style.color = ln.color;
        ln.node.style.background = withCover ? ln.bg : "transparent";
        ln.cover.hidden = !withCover;
        if (withCover) ln.cover.style.background = ln.bg;
    }
    function markEdited(P, ln) {
        if (ln.edited) return;
        ln.edited = true;
        if (P.bg.kind === "orig") { sample(P, ln); showLine(ln, true); }
    }
    function select(node) {
        sh.screen.querySelectorAll(".pe-sel").forEach((x) => x.classList.remove("pe-sel"));
        selected = node;
        if (node) (node.closest(".pe-add") || node).classList.add("pe-sel");
        if (node && node.closest(".pe-add-shape") && sh.bar.querySelector('[data-p="shape"]')) shapePanel(true);
    }

    // ---------- Fond de page : l'original, blanc, une couleur ou sa photo (les textes restent par-dessus)
    function applyBg(P) {
        const orig = P.bg.kind === "orig";
        if (P.canvas) P.canvas.style.visibility = orig ? "" : "hidden";
        P.bgLayer.hidden = orig;
        P.bgLayer.style.background = P.bg.kind === "color" ? P.bg.color : "#fff";
        P.bgLayer.style.backgroundImage = P.bg.kind === "image" ? `url("${P.bg.src}")` : "";
        for (const ln of P.lines) {
            if (orig) {
                if (ln.edited) showLine(ln, true);
                else { ln.node.classList.remove("edited"); ln.node.style.background = ""; ln.cover.hidden = true; if (fromPdf) ln.node.style.color = ""; }
            } else {
                if (fromPdf && !ln.edited) sample(P, ln);
                showLine(ln, false);
            }
        }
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
            el("div", { class: "ed-swatches" }, COLORS.map((c) => el("button", { type: "button", class: "ed-swatch", style: { background: c }, "aria-label": c, onClick: () => set({ kind: "color", color: c }) }))),
            spectrum((c) => set({ kind: "color", color: c }), s, P.bg.color || "#2341E6")));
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
            el("div", { class: "ed-swatches" }, COLORS.map((c) => el("button", { type: "button", class: "ed-swatch", style: { background: c }, "aria-label": c, onClick: () => { shapeColor = c; update(); } }))),
            spectrum((c) => { shapeColor = c; update(); }, s, shapeColor),
            el("div", { class: "ed-row" }, el("span", { class: "ed-lbl" }, s("pe_shape_width")),
                el("input", { type: "range", min: 1, max: 16, value: shapeWidth, class: "grow", onInput: (e) => { shapeWidth = +e.target.value; update(); } })));
        if (keepOpen) sh.hidePanel();
        sh.showPanel("shape", content);
    }

    function removeSelected() {
        if (!selected) { toast(s("pdf_pick_first")); return; }
        const add = adds.find((a) => a.node === selected || a.content === selected);
        if (add) { add.node.remove(); adds.splice(adds.indexOf(add), 1); select(null); changed(); return; }
        for (const P of pages) for (const ln of P.lines) if (ln.node === selected) { markEdited(P, ln); ln.node.innerHTML = ""; changed(); return; }
    }

    // ---------- État : sauvegarde automatique, annuler / rétablir
    const serialize = () => ({
        v: 2,
        edits: pages.flatMap((P) => P.lines.filter((l) => l.edited).map((l) => ({ id: l.node.dataset.id, html: l.node.innerHTML, bg: l.bg, color: l.color, align: l.node.style.textAlign || "" }))),
        adds: adds.map((a) => ({ page: a.page, kind: a.kind, x: a.node.offsetLeft, y: a.node.offsetTop, w: a.node.offsetWidth, h: a.node.offsetHeight, html: a.kind === "text" ? a.content.innerHTML : null, src: a.kind === "image" ? a.content.src : null, shape: a.shape })),
        bgs: pages.map((P) => (P.bg.kind === "orig" ? null : P.bg)),
    });
    function apply(st) {
        for (const P of pages) for (const ln of P.lines) {
            ln.edited = false; ln.cover.hidden = true; ln.node.classList.remove("edited");
            ln.node.style.color = ""; ln.node.style.background = ""; ln.node.style.textAlign = ""; ln.node.innerHTML = ln.orig;
        }
        adds.splice(0).forEach((a) => a.node.remove());
        pages.forEach((P, i) => { P.bg = (st.bgs && st.bgs[i]) || { kind: "orig" }; });
        for (const e of st.edits || []) {
            const [pi, li] = e.id.split("-").map(Number);
            const P = pages[pi], ln = P && P.lines[li];
            if (!ln) continue;
            ln.edited = true; ln.bg = e.bg; ln.color = e.color;
            ln.node.innerHTML = e.html; ln.node.style.textAlign = e.align || "";
        }
        pages.forEach((P) => { if (P.rendered || !fromPdf) applyBg(P); });
        for (const a of st.adds || []) if (pages[a.page]) addBox(pages[a.page], a.kind, a);
    }
    const past = [], future = [];
    let last = "", timer = 0, snapT = 0;
    const snap = () => { const now = JSON.stringify(serialize()); if (now !== last) { past.push(last); if (past.length > 40) past.shift(); future.length = 0; last = now; } };
    function changed() { clearTimeout(snapT); snapT = setTimeout(snap, 500); clearTimeout(timer); timer = setTimeout(flush, 700); }
    function flush() { clearTimeout(timer); opts.onChange && opts.onChange(serialize()); }
    const jump = (from, to) => { snap(); if (!from.length) return; to.push(last); last = from.pop(); apply(JSON.parse(last)); flush(); };

    // ---------- Barre d'outils (les outils de Word, sur la vraie page)
    const fmt = formatTools(sh, s, (ed) => { for (const P of pages) for (const ln of P.lines) if (ln.node === ed) markEdited(P, ln); changed(); });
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
    const visibleLines = (P) => P.lines.filter((l) => P.bg.kind !== "orig" || l.edited);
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
            cv.width = src.width; cv.height = src.height;
            const c = cv.getContext("2d");
            if (P.bg.kind === "orig") c.drawImage(src, 0, 0);
            else {
                c.fillStyle = P.bg.kind === "color" ? P.bg.color : "#fff";
                c.fillRect(0, 0, cv.width, cv.height);
                if (P.bg.kind === "image") await drawCover(c, P.bg.src, cv.width, cv.height);
            }
            c.save(); c.scale(sc, sc);
            for (const ln of visibleLines(P)) {
                if (P.bg.kind === "orig") { c.fillStyle = ln.bg; c.fillRect(ln.x - 1.5, ln.top - 1, ln.w + 4, ln.h * 1.18 + 2.5); }
                drawRunsCanvas(c, runsOf(ln.node), ln.x, ln.base, Math.max(ln.w, ln.node.offsetWidth), ln.node.style.textAlign);
            }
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
            const lines = visibleLines(P);
            if (!lines.length && !pageAdds.length && P.bg.kind === "orig") continue;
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
            for (const ln of lines) {
                if (P.bg.kind === "orig") pg.drawRectangle({ ...rect(P, ln.x - 1.5, ln.top - 1, ln.w + 4, ln.h * 1.18 + 2.5), color: col(ln.bg) });
                const [bx, by] = pt(P, ln.x, ln.base);
                const [ex] = pt(P, ln.x + Math.max(ln.w, ln.node.offsetWidth), ln.base);
                await drawRuns(pg, runsOf(ln.node), bx, by, Math.abs(ex - bx), ln.node.style.textAlign);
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
            const lines = P.lines.filter((l) => l.node.textContent.trim());
            const sizes = lines.map((l) => l.h).sort((a, b) => a - b);
            const med = sizes[Math.floor(sizes.length / 2)] || 12;
            let para = null;
            const close = () => { if (para) { html += `<${para.tag} style="margin:0 0 ${Math.round(med * 0.5)}px;${para.align}">${para.html}</${para.tag}>`; para = null; } };
            for (let j = 0; j < lines.length; j++) {
                const l = lines[j];
                const inner = l.edited || !fromPdf ? l.node.innerHTML.replace(/--c:([^;"]+)/g, "color:$1") : esc(l.text);
                const tag = l.h > med * 1.35 ? "h2" : "p";
                const styleRun = fromPdf ? `font-size:${Math.round((l.h / K) * 2) / 2}pt;${l.bold ? "font-weight:700;" : ""}${l.italic ? "font-style:italic;" : ""}font-family:${l.fam.split(",")[0]}` : "";
                const centered = Math.abs(l.x + l.w / 2 - P.W / 2) < P.W * 0.06 && l.w < P.W * 0.7;
                const prev = lines[j - 1];
                const join = para && prev && para.tag === tag && Math.abs(prev.x - l.x) < l.h * 1.2 && l.top - prev.base < l.h * 1.1 && Math.abs(prev.h - l.h) < l.h * 0.2 && !centered;
                if (!join) { close(); para = { tag, html: "", align: centered ? "text-align:center" : "" }; }
                else para.html += " ";
                para.html += `<span style="${styleRun}">${inner}</span>`;
            }
            close();
        }
        await opts.onToWord(html.replace(/font-size:([\d.]+)px/g, (m, v) => `font-size:${Math.round((v / K) * 2) / 2}pt`), opts.name.replace(/\.(pdf|docx|pptx)$/i, "") + ".docx");
    }

    const ro = new ResizeObserver(fit);
    ro.observe(sh.stage);
    fit();
    if (!fromPdf) pages.forEach((P) => render(P));
    if (opts.state) apply(opts.state);
    last = JSON.stringify(serialize());
    if (pages[0]) render(pages[0]);
    return { flush, destroy: () => { ro.disconnect(); io.disconnect(); pdf && pdf.destroy(); } };
}
