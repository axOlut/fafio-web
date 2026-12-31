// Lecteur-éditeur PDF : les pages s'affichent telles quelles ; chaque ligne de texte se touche et se modifie
// (effacer, remplacer, gras, taille, couleur…), on ajoute du texte et des images, on supprime des lignes.
// À l'enregistrement, le PDF d'origine est gardé : seules les lignes modifiées sont recouvertes et réécrites.
import { lib } from "../file/convert.js";
import { el, shell, formatTools, draggable, b64 } from "./shell.js";
import { shrink } from "./editor.js";

const K = 96 / 72; // 1 point PDF = 1,333 px à l'écran
const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Lignes de texte d'une page (morceaux sur la même ligne de base, rapprochés). */
function linesOf(items, styles, vp, Util) {
    const out = [];
    for (const it of items) {
        if (!it.str || !it.str.trim() && !it.str.length) continue;
        const tx = Util.transform(vp.transform, it.transform);
        if (Math.abs(tx[1]) > 0.01 || Math.abs(tx[2]) > 0.01 && Math.abs(tx[1]) > 0.01) continue; // texte tourné : laissé tel quel
        const h = Math.hypot(tx[2], tx[3]);
        if (h < 2) continue;
        const st = styles[it.fontName] || {};
        out.push({ x: tx[4], base: tx[5], h, w: it.width * vp.scale, str: it.str, fontName: it.fontName, family: st.fontFamily || "sans-serif", asc: st.ascent || 0.8 });
    }
    out.sort((a, b) => (Math.abs(a.base - b.base) < Math.min(a.h, b.h) * 0.35 ? a.x - b.x : a.base - b.base));
    const lines = [];
    for (const p of out) {
        const L = lines[lines.length - 1];
        if (L && Math.abs(L.base - p.base) < Math.min(L.h, p.h) * 0.35 && p.x - (L.x + L.w) < L.h * 1.6 && p.x >= L.x + L.w - L.h) {
            const gap = p.x - (L.x + L.w);
            if (gap > L.h * 0.15 && !/\s$/.test(L.text) && !/^\s/.test(p.str)) L.text += " ";
            L.text += p.str;
            L.w = Math.max(L.w, p.x + p.w - L.x);
            L.h = Math.max(L.h, p.h);
        } else if (p.str.trim()) lines.push({ x: p.x, base: p.base, h: p.h, w: p.w, text: p.str, fontName: p.fontName, family: p.family, asc: p.asc });
    }
    return lines.map((l) => ({ ...l, text: l.text.replace(/\s+$/, ""), top: l.base - l.h * Math.min(0.95, Math.max(0.7, l.asc)) }));
}

/**
 * opts : { s, name, bytes, state, onChange(state), onSave(blob, name), onToWord(html, name), onBack, toast }
 */
export async function openPdfEditor(host, opts) {
    const s = opts.s, toast = opts.toast || (() => {});
    const L = await lib();
    const pdf = await L.getDocument({ data: opts.bytes.slice() }).promise;
    const n = Math.min(pdf.numPages, 80);
    let k = 1;
    const pages = [];   // { el, vp, page, canvas, lines: [{…, node, cover}], rendered }
    const adds = [];    // éléments ajoutés : { page, kind: "text"|"image", node }
    let selected = null;

    const sh = shell(host, {
        s, name: opts.name, toast,
        onBack: () => { flush(); opts.onBack(); },
        saves: [
            { label: "PDF", sub: s("ed_save_pdf"), run: () => sh.busy(savePdf) },
            { label: "Word", sub: s("pdf_to_word_sub"), run: () => sh.busy(toWord) },
        ],
    });
    const wrapAll = el("div", { class: "pe-pages" });
    sh.stage.appendChild(wrapAll);

    // ---------- Échelle : la page tient dans la largeur
    const fit = () => {
        const maxW = Math.max(...pages.map((p) => p.vp.width), 1);
        k = Math.min(1.25, (sh.stage.clientWidth - 24) / maxW);
        for (const p of pages) {
            p.el.style.transform = `scale(${k})`;
            p.box.style.width = p.vp.width * k + "px";
            p.box.style.height = p.vp.height * k + "px";
        }
    };

    // ---------- Pages et lignes
    for (let i = 1; i <= n; i++) {
        const page = await pdf.getPage(i);
        const vp = page.getViewport({ scale: K });
        const tc = await page.getTextContent();
        const sheet = el("div", { class: "pe-page", style: { width: vp.width + "px", height: vp.height + "px" } });
        const box = el("div", { class: "pe-box" }, sheet);
        wrapAll.appendChild(box);
        const P = { i: i - 1, el: sheet, box, vp, page, lines: [], rendered: false };
        linesOf(tc.items, tc.styles, vp, L.Util).forEach((ln, j) => {
            const fam = /serif/i.test(ln.family) && !/sans/i.test(ln.family) ? "Times New Roman, serif" : /mono/i.test(ln.family) ? "Courier New, monospace" : "Arial, Helvetica, sans-serif";
            const cover = el("div", { class: "pe-cover", hidden: true, style: { left: ln.x - 1 + "px", top: ln.top - 1 + "px", width: ln.w + 3 + "px", height: ln.h * 1.18 + 2 + "px" } });
            const node = el("div", { class: "pe-line", contenteditable: "true", spellcheck: "false", "data-id": `${i - 1}-${j}`,
                style: { left: ln.x + "px", top: ln.top + "px", minWidth: ln.w + "px", height: ln.h * 1.18 + "px", fontSize: ln.h * 0.98 + "px", lineHeight: ln.h * 1.18 + "px", fontFamily: fam } });
            node.textContent = ln.text;
            const line = { ...ln, fam, node, cover, edited: false, bold: false, italic: false, color: "#000", bg: "#fff", orig: ln.text };
            node.addEventListener("input", () => { markEdited(P, line); changed(); });
            node.addEventListener("focus", () => select(line.node));
            node.addEventListener("keydown", (e) => { if (e.key === "Enter") e.preventDefault(); });
            sheet.append(cover, node);
            P.lines.push(line);
        });
        pages.push(P);
    }

    // Rendu des pages à l'approche (économise la mémoire du téléphone)
    const io = new IntersectionObserver((entries) => entries.forEach((en) => { if (en.isIntersecting) render(pages.find((p) => p.box === en.target)); }), { root: sh.stage, rootMargin: "600px" });
    pages.forEach((p) => io.observe(p.box));
    async function render(P) {
        if (!P || P.rendered) return;
        P.rendered = true;
        const R = Math.min(2, (window.devicePixelRatio || 1) * 1.25);
        const vp2 = P.page.getViewport({ scale: K * R });
        const cv = el("canvas", { class: "pe-canvas", width: Math.round(vp2.width), height: Math.round(vp2.height) });
        await P.page.render({ canvasContext: cv.getContext("2d"), viewport: vp2 }).promise;
        P.canvas = cv; P.R = R;
        P.el.prepend(cv);
        // Gras / italique d'après la police du PDF (connue après le rendu)
        for (const ln of P.lines) {
            try {
                const f = P.page.commonObjs.has(ln.fontName) ? P.page.commonObjs.get(ln.fontName) : null;
                const nm = (f && (f.name || f.loadedName)) || "";
                ln.bold = !!(f && f.bold) || /bold|black|heavy|semibold/i.test(nm);
                ln.italic = !!(f && f.italic) || /italic|oblique/i.test(nm);
                if (!ln.edited) { ln.node.style.fontWeight = ln.bold ? "700" : "400"; ln.node.style.fontStyle = ln.italic ? "italic" : "normal"; }
            } catch (e) { /* police inconnue : réglages par défaut */ }
        }
    }

    /** Couleur du fond et du texte à l'endroit de la ligne (lues sur la page affichée). */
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
        // Fond = couleur la plus fréquente ; texte = la plus éloignée du fond
        let best = 0, bgKey = 0;
        for (const [key, v] of hist) if (v > best) { best = v; bgKey = key; }
        const bg = [(bgKey >> 10 & 31) * 8 + 4, (bgKey >> 5 & 31) * 8 + 4, (bgKey & 31) * 8 + 4];
        const bgLum = bg[0] * 0.299 + bg[1] * 0.587 + bg[2] * 0.114;
        const fg = bgLum > 128 ? dark : light;
        const hex = (r, g, b) => "#" + [r, g, b].map((v) => Math.min(255, Math.max(0, v)).toString(16).padStart(2, "0")).join("");
        ln.bg = hex(...bg); ln.color = hex(fg[0], fg[1], fg[2]);
    }
    function markEdited(P, ln) {
        if (ln.edited) return;
        ln.edited = true;
        sample(P, ln);
        ln.cover.hidden = false;
        ln.cover.style.background = ln.bg;
        ln.node.classList.add("edited");
        ln.node.style.color = ln.color;
        ln.node.style.background = ln.bg;
    }
    function select(node) {
        sh.screen.querySelectorAll(".pe-sel").forEach((x) => x.classList.remove("pe-sel"));
        selected = node;
        if (node) (node.closest(".pe-add") || node).classList.add("pe-sel");
    }

    // ---------- Ajouts : texte et images
    function visiblePage() {
        const top = sh.stage.getBoundingClientRect().top + 80;
        return pages.find((p) => p.box.getBoundingClientRect().bottom > top) || pages[0];
    }
    function addBox(P, kind, { x, y, w, h, html, src }) {
        const handle = el("span", { class: "pe-handle", title: s("ed_move") }, "✥");
        const resize = el("span", { class: "pe-resize" });
        const content = kind === "text"
            ? el("div", { class: "pe-add-text", contenteditable: "true" })
            : el("img", { src, alt: "" });
        if (kind === "text") content.innerHTML = html || esc(s("pdf_new_text"));
        const node = el("div", { class: "pe-add pe-add-" + kind, style: { left: x + "px", top: y + "px", width: w + "px", height: h ? h + "px" : "auto" } }, content, handle, resize);
        node.addEventListener("pointerdown", () => select(kind === "text" ? content : node));
        content.addEventListener("input", changed);
        draggable(node, { handle, resize, scale: () => k, onEnd: changed, keepRatio: kind === "image" });
        P.el.appendChild(node);
        const a = { page: P.i, kind, node, content };
        adds.push(a);
        return a;
    }
    const imgInput = el("input", { type: "file", accept: "image/*", hidden: true, onChange: async (e) => {
        const f = e.target.files[0]; e.target.value = "";
        if (!f) return;
        const src = await shrink(f, 1400);
        const im = new Image(); im.src = src; await im.decode().catch(() => {});
        const P = visiblePage();
        const w = Math.min(P.vp.width * 0.5, im.naturalWidth || 300);
        addBox(P, "image", { x: (P.vp.width - w) / 2, y: P.vp.height * 0.3, w, h: w * ((im.naturalHeight || 1) / (im.naturalWidth || 1)), src });
        changed();
    } });

    function removeSelected() {
        if (!selected) { toast(s("pdf_pick_first")); return; }
        const add = adds.find((a) => a.node === selected || a.content === selected);
        if (add) { add.node.remove(); adds.splice(adds.indexOf(add), 1); select(null); changed(); return; }
        for (const P of pages) for (const ln of P.lines) if (ln.node === selected) { markEdited(P, ln); ln.node.innerHTML = ""; changed(); return; }
    }

    // ---------- Historique et sauvegarde automatique
    const serialize = () => ({
        v: 1,
        edits: pages.flatMap((P) => P.lines.filter((l) => l.edited).map((l) => ({ id: l.node.dataset.id, html: l.node.innerHTML, bg: l.bg, color: l.color, align: l.node.style.textAlign || "" }))),
        adds: adds.map((a) => ({ page: a.page, kind: a.kind, x: a.node.offsetLeft, y: a.node.offsetTop, w: a.node.offsetWidth, h: a.node.offsetHeight, html: a.kind === "text" ? a.content.innerHTML : null, src: a.kind === "image" ? a.content.src : null })),
    });
    function apply(st) {
        for (const P of pages) for (const ln of P.lines) {
            ln.edited = false; ln.cover.hidden = true; ln.node.classList.remove("edited");
            ln.node.style.color = ""; ln.node.style.background = ""; ln.node.style.textAlign = ""; ln.node.textContent = ln.orig;
        }
        adds.splice(0).forEach((a) => a.node.remove());
        for (const e of st.edits || []) {
            const [pi, li] = e.id.split("-").map(Number);
            const P = pages[pi], ln = P && P.lines[li];
            if (!ln) continue;
            ln.edited = true; ln.bg = e.bg; ln.color = e.color;
            ln.cover.hidden = false; ln.cover.style.background = e.bg;
            ln.node.classList.add("edited"); ln.node.style.color = e.color; ln.node.style.background = e.bg; ln.node.style.textAlign = e.align || "";
            ln.node.innerHTML = e.html;
        }
        for (const a of st.adds || []) if (pages[a.page]) addBox(pages[a.page], a.kind, a);
    }
    const past = [], future = [];
    let last = JSON.stringify(serialize()), timer = 0, snapT = 0;
    const snap = () => { const now = JSON.stringify(serialize()); if (now !== last) { past.push(last); if (past.length > 40) past.shift(); future.length = 0; last = now; } };
    function changed() {
        clearTimeout(snapT); snapT = setTimeout(snap, 500);
        clearTimeout(timer); timer = setTimeout(flush, 700);
    }
    function flush() { clearTimeout(timer); opts.onChange && opts.onChange(serialize()); }
    const jump = (from, to) => { snap(); if (!from.length) return; to.push(last); last = from.pop(); apply(JSON.parse(last)); flush(); };

    // ---------- Barre d'outils
    const fmt = formatTools(sh, s, (ed) => {
        for (const P of pages) for (const ln of P.lines) if (ln.node === ed) markEdited(P, ln);
        changed();
    });
    sh.setTools([
        sh.btn("undo", s("ed_undo"), () => jump(past, future)), sh.btn("redo", s("ed_redo"), () => jump(future, past)), el("span", { class: "ed-sep" }),
        sh.btn("text", s("pdf_add_text"), () => { const P = visiblePage(); const a = addBox(P, "text", { x: P.vp.width * 0.2, y: P.vp.height * 0.4, w: P.vp.width * 0.6 }); a.content.focus(); document.execCommand("selectAll"); changed(); }),
        sh.btn("image", s("ed_image"), () => imgInput.click()),
        sh.btn("del", s("pdf_delete"), removeSelected), el("span", { class: "ed-sep" }),
        ...fmt, imgInput,
    ]);

    // ---------- Enregistrer en PDF (le fichier d'origine est gardé)
    async function savePdf() {
        flush();
        const PL = await import("../vendor/pdf-lib.esm.min.js");
        const doc = await PL.PDFDocument.load(opts.bytes, { ignoreEncryption: true });
        const fonts = {};
        const fontFor = async (fam, bold, italic) => {
            const base = /times|serif|georgia|garamond|cambria/i.test(fam) && !/sans/i.test(fam) ? "Times" : /courier|mono/i.test(fam) ? "Courier" : "Helvetica";
            const name = { Helvetica: ["Helvetica", "HelveticaBold", "HelveticaOblique", "HelveticaBoldOblique"], Times: ["TimesRoman", "TimesRomanBold", "TimesRomanItalic", "TimesRomanBoldItalic"], Courier: ["Courier", "CourierBold", "CourierOblique", "CourierBoldOblique"] }[base][(bold ? 1 : 0) + (italic ? 2 : 0)];
            return fonts[name] || (fonts[name] = await doc.embedFont(PL.StandardFonts[name]));
        };
        const col = (hex) => { const v = parseInt((hex || "#000000").replace("#", "").slice(0, 6), 16); return PL.rgb((v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255); };
        const cssCol = (c) => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c || ""); return m ? "#" + [m[1], m[2], m[3]].map((x) => (+x).toString(16).padStart(2, "0")).join("") : "#000000"; };
        /** Morceaux de texte d'une zone, avec leur style tel qu'affiché */
        const runsOf = (node) => {
            const runs = [];
            const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
            for (let t = w.nextNode(); t; t = w.nextNode()) {
                if (t.nodeType === 1) { if (t.tagName === "BR" || (t.tagName === "DIV" && t !== node && runs.length)) runs.push({ br: true }); continue; }
                if (!t.nodeValue) continue;
                const cs = getComputedStyle(t.parentElement);
                runs.push({ text: t.nodeValue.replace(/\u00a0/g, " "), fam: cs.fontFamily, bold: parseInt(cs.fontWeight, 10) >= 600, italic: cs.fontStyle === "italic", size: parseFloat(cs.fontSize), color: cssCol(cs.color), u: /underline/.test(cs.textDecorationLine) });
            }
            return runs;
        };
        const textImage = async (text, r, sizePt) => {
            // Caractères hors des polices standard (arabe…) : dessinés en image nette
            const cv = document.createElement("canvas"), sc = 4;
            const c0 = cv.getContext("2d");
            c0.font = `${r.italic ? "italic " : ""}${r.bold ? "700 " : ""}${r.size * sc}px ${r.fam}`;
            cv.width = Math.ceil(c0.measureText(text).width) + 4; cv.height = Math.ceil(r.size * sc * 1.3);
            const c = cv.getContext("2d");
            c.font = `${r.italic ? "italic " : ""}${r.bold ? "700 " : ""}${r.size * sc}px ${r.fam}`;
            c.fillStyle = r.color; c.textBaseline = "alphabetic"; c.direction = "auto";
            c.fillText(text, 2, r.size * sc);
            const png = await doc.embedPng(cv.toDataURL("image/png"));
            return { png, w: (cv.width / sc) * 0.75, h: (cv.height / sc) * 0.75, asc: (r.size) * 0.75 };
        };
        async function drawRuns(page, runs, startX, baseY, maxW, align, lineGap) {
            // Une ligne à la fois (les retours à la ligne des zones ajoutées)
            const lines = [[]];
            for (const r of runs) if (r.br) lines.push([]); else lines[lines.length - 1].push(r);
            let y = baseY;
            for (const ln of lines) {
                const parts = [];
                let width = 0;
                for (const r of ln) {
                    const sizePt = r.size * 0.75;
                    const font = await fontFor(r.fam, r.bold, r.italic);
                    let ok = true;
                    try { font.encodeText(r.text); } catch (e) { ok = false; }
                    if (ok) { const w = font.widthOfTextAtSize(r.text, sizePt); parts.push({ r, font, sizePt, w }); width += w; }
                    else { const im = await textImage(r.text, r, sizePt); parts.push({ r, im, sizePt, w: im.w }); width += im.w; }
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
        const pdfPt = (P, x, y) => P.vp.convertToPdfPoint(x, y);
        for (const P of pages) {
            const edits = P.lines.filter((l) => l.edited);
            const pageAdds = adds.filter((a) => a.page === P.i);
            if (!edits.length && !pageAdds.length) continue;
            const pg = doc.getPage(P.i);
            for (const ln of edits) {
                const [x1, y1] = pdfPt(P, ln.x - 1.5, ln.top - 1);
                const [x2, y2] = pdfPt(P, ln.x + ln.w + 2.5, ln.top + ln.h * 1.18 + 1.5);
                pg.drawRectangle({ x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1), color: col(ln.bg) });
                const [bx, by] = pdfPt(P, ln.x, ln.base);
                const [ex] = pdfPt(P, ln.x + Math.max(ln.w, ln.node.offsetWidth), ln.base);
                await drawRuns(pg, runsOf(ln.node), bx, by, Math.abs(ex - bx), ln.node.style.textAlign);
            }
            for (const a of pageAdds) {
                const x = a.node.offsetLeft, y = a.node.offsetTop, w = a.node.offsetWidth, h = a.node.offsetHeight;
                if (a.kind === "image") {
                    const src = a.content.src;
                    const img = /^data:image\/png/.test(src) ? await doc.embedPng(src) : await doc.embedJpg(src);
                    const [x1, y1] = pdfPt(P, x, y + h), [x2, y2] = pdfPt(P, x + w, y);
                    pg.drawImage(img, { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) });
                } else {
                    const runs = runsOf(a.content);
                    const first = runs.find((r) => !r.br);
                    const size = first ? first.size : 16;
                    const [bx, by] = pdfPt(P, x + 4, y + 4 + size * 0.95);
                    const [ex] = pdfPt(P, x + w - 4, y);
                    await drawRuns(pg, runs, bx, by, Math.abs(ex - bx), a.content.style.textAlign, size * 1.25 * 0.75);
                }
            }
        }
        const out = await doc.save();
        await opts.onSave(new Blob([out], { type: "application/pdf" }), opts.name.replace(/\.pdf$/i, "") + ".pdf");
    }

    // ---------- PDF → Word : paragraphes reconstitués, ouverts dans l'éditeur « comme Word »
    async function toWord() {
        flush();
        let html = "";
        for (const P of pages) {
            if (P.i) html += '<hr class="pb">';
            const lines = P.lines.filter((l) => (l.edited ? l.node.textContent.trim() : l.orig.trim()));
            const sizes = lines.map((l) => l.h).sort((a, b) => a - b);
            const med = sizes[Math.floor(sizes.length / 2)] || 12;
            let para = null;
            const close = () => { if (para) { html += `<${para.tag} style="margin:0 0 ${Math.round(med * 0.5)}px;${para.align}">${para.html}</${para.tag}>`; para = null; } };
            for (let j = 0; j < lines.length; j++) {
                const l = lines[j];
                const inner = l.edited ? l.node.innerHTML : esc(l.orig);
                const tag = l.h > med * 1.35 ? "h2" : "p";
                const styleRun = `font-size:${Math.round((l.h / K) * 0.98 * 2) / 2}pt;${l.bold ? "font-weight:700;" : ""}${l.italic ? "font-style:italic;" : ""}font-family:${l.fam.split(",")[0]}`;
                const centered = Math.abs(l.x + l.w / 2 - P.vp.width / 2) < P.vp.width * 0.06 && l.w < P.vp.width * 0.7;
                const prev = lines[j - 1];
                const join = para && prev && para.tag === tag && Math.abs(prev.x - l.x) < l.h * 1.2 && l.top - prev.base < l.h * 1.1 && Math.abs(prev.h - l.h) < l.h * 0.2 && !centered;
                if (!join) { close(); para = { tag, html: "", align: centered ? "text-align:center" : "" }; }
                else para.html += " ";
                para.html += `<span style="${styleRun}">${inner}</span>`;
            }
            close();
        }
        await opts.onToWord(html, opts.name.replace(/\.pdf$/i, "") + ".docx");
    }

    // ---------- Démarrage
    const ro = new ResizeObserver(fit);
    ro.observe(sh.stage);
    fit();
    if (opts.state) apply(opts.state);
    last = JSON.stringify(serialize());
    if (pages[0]) render(pages[0]);
    return { flush, destroy: () => { ro.disconnect(); io.disconnect(); pdf.destroy(); } };
}
