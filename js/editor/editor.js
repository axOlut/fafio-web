// Éditeur « mini Word » : la page telle qu'elle sera, modifiable directement (écrire, effacer, police, taille,
// couleur, alignement, listes, titres, images, tableaux), enregistrée en Word ou en PDF.
// Utilisé par le site (écran #/edit) et par l'application Android (editor.html dans une WebView).
import { htmlToDocx } from "./docx-write.js";
import { paintPages, pagesToPdf } from "./paint.js";
import { colorChoices } from "./shell.js";

export const A4 = { w: 794, h: 1123, top: 76, right: 76, bottom: 76, left: 76 };
const FONTS = ["Arial", "Calibri", "Cambria", "Times New Roman", "Georgia", "Garamond", "Verdana", "Tahoma", "Trebuchet MS", "Century Gothic", "Courier New", "Comic Sans MS"];
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72];
const COLORS = ["#000000", "#434343", "#7F7F7F", "#FFFFFF", "#C00000", "#FF0000", "#FFC000", "#FFFF00", "#92D050", "#00B050", "#00B0F0", "#0070C0", "#002060", "#7030A0", "#E36C09", "#996633"];
const MARKS = ["#FFFF00", "#00FF00", "#00FFFF", "#FF00FF", "#FFC000", "#D9D9D9", "transparent"];

const SVG = {
    undo: "M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z",
    redo: "M18.4 10.6C16.55 8.99 14.15 8 11.5 8c-4.65 0-8.58 3.03-9.96 7.22L3.9 16c1.05-3.19 4.05-5.5 7.6-5.5 1.95 0 3.73.72 5.12 1.88L13 16h9V7l-3.6 3.6z",
    left: "M15 15H3v2h12v-2zm0-8H3v2h12V7zM3 13h18v-2H3v2zm0 8h18v-2H3v2zM3 3v2h18V3H3z",
    center: "M7 15v2h10v-2H7zm-4 6h18v-2H3v2zm0-8h18v-2H3v2zm4-6v2h10V7H7zM3 3v2h18V3H3z",
    right: "M3 21h18v-2H3v2zm6-4h12v-2H9v2zm-6-4h18v-2H3v2zm6-4h12V7H9v2zM3 3v2h18V3H3z",
    justify: "M3 21h18v-2H3v2zm0-4h18v-2H3v2zm0-4h18v-2H3v2zm0-4h18V7H3v2zm0-6v2h18V3H3z",
    ul: "M4 10.5c-.83 0-1.5.67-1.5 1.5s.67 1.5 1.5 1.5 1.5-.67 1.5-1.5-.67-1.5-1.5-1.5zm0-6c-.83 0-1.5.67-1.5 1.5S3.17 7.5 4 7.5 5.5 6.83 5.5 6 4.83 4.5 4 4.5zm0 12c-.83 0-1.5.68-1.5 1.5s.68 1.5 1.5 1.5 1.5-.68 1.5-1.5-.67-1.5-1.5-1.5zM7 19h14v-2H7v2zm0-6h14v-2H7v2zm0-8v2h14V5H7z",
    ol: "M2 17h2v.5H3v1h1v.5H2v1h3v-4H2v1zm1-9h1V4H2v1h1v3zm-1 3h1.8L2 13.1v.9h3v-1H3.2L5 10.9V10H2v1zm5-6v2h14V5H7zm0 14h14v-2H7v2zm0-6h14v-2H7v2z",
    image: "M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z",
    table: "M3 3v18h18V3H3zm8 16H5v-6h6v6zm0-8H5V5h6v6zm8 8h-6v-6h6v6zm0-8h-6V5h6v6z",
    color: "M11 2 5.5 16h2.25l1.12-3h6.25l1.12 3h2.25L13 2h-2zm-1.38 9L12 4.67 14.38 11H9.62z",
    mark: "M6 14l3 3v5h6v-5l3-3V9H6v5zm5-12h2v3h-2V2zM3.5 5.88l1.41-1.41 2.12 2.12L5.62 8 3.5 5.88zm13.46.71l2.12-2.12 1.41 1.41L18.38 8l-1.42-1.41z",
    clear: "M3.27 5 2 6.27l6.97 6.97L6.5 19h3l1.57-3.66L16.73 21 18 19.73 3.55 5.27 3.27 5zM6 5v.18L8.82 8h2.4l-.72 1.68 2.1 2.1L14.21 8H20V5H6z",
    pb: "M9 12H5v-2h4v2zm6-2h-4v2h4v-2zm4 0h-2v2h4v-2h-2zM6 3v5h12V3h2v6H4V3h2zm12 18v-5H6v5H4v-6h16v6h-2z",
    del: "M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z",
    back: "M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z",
};
const ico = (n) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", SVG[n]); s.appendChild(p); return s; };

function el(tag, attrs = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k.startsWith("on")) e.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === "style" && typeof v === "object") Object.assign(e.style, v);
        else e.setAttribute(k, v === true ? "" : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : String(c));
    return e;
}

/**
 * host : élément qui reçoit l'éditeur (plein écran).
 * opts : { s, name, html, page, font, onBack, onSave(blob, fileName, fmt), onChange({ html, page, name }), gate(fmt), mark, toast, notice }
 */
export function openEditor(host, opts) {
    const s = opts.s;
    const page = { ...A4, ...(opts.page || {}) };
    let name = opts.name || "Document";
    const toast = opts.toast || ((m) => console.log(m));

    const root = el("div", { class: "ed-doc", contenteditable: "true", spellcheck: "true", "aria-label": s("ed_title") });
    root.innerHTML = opts.html && opts.html.trim() ? opts.html : "<p><br></p>";
    if (opts.font) root.style.fontFamily = `'${opts.font}', Arial, sans-serif`;
    const sheet = el("div", { class: "ed-sheet", style: { width: page.w + "px", minHeight: page.h + "px", padding: `${page.top}px ${page.right}px ${page.bottom}px ${page.left}px`,
        backgroundSize: `100% ${page.h}px` } }, root);
    const zoomBox = el("div", { class: "ed-zoom" }, sheet);
    const stage = el("div", { class: "ed-stage" }, zoomBox);

    // ---------- Échelle : la page tient dans la largeur de l'écran
    let k = 1, zoom = 0; // 0 = page entière en largeur
    const fit = () => {
        const avail = stage.clientWidth - 24;
        k = zoom || Math.min(1, avail / page.w);
        sheet.style.transform = `scale(${k})`;
        zoomBox.style.width = page.w * k + "px";
        zoomBox.style.height = sheet.offsetHeight * k + "px";
    };
    const ro = new ResizeObserver(fit);
    ro.observe(stage); ro.observe(sheet);

    // ---------- Sélection gardée quand on touche la barre d'outils
    let saved = null;
    const inRoot = (n) => n && (n === root || root.contains(n));
    document.addEventListener("selectionchange", () => {
        const sel = getSelection();
        if (sel.rangeCount && inRoot(sel.anchorNode)) { saved = sel.getRangeAt(0).cloneRange(); refresh(); }
    });
    const restore = () => {
        root.focus({ preventScroll: true });
        if (saved) { const sel = getSelection(); sel.removeAllRanges(); sel.addRange(saved); }
    };
    const exec = (cmd, val = null, css = true) => {
        restore();
        snap();
        document.execCommand("styleWithCSS", false, css);
        document.execCommand(cmd, false, val);
        changed();
    };

    // ---------- Historique (annuler / rétablir) : instantanés de la page
    const past = [], future = [];
    let last = root.innerHTML;
    const snap = () => {
        const now = root.innerHTML;
        if (now === last) return;
        past.push(last);
        const cap = now.length > 3e6 ? 8 : 40;
        while (past.length > cap) past.shift();
        future.length = 0;
        last = now;
    };
    const jump = (from, to) => {
        snap();
        if (!from.length) return;
        to.push(root.innerHTML);
        root.innerHTML = last = from.pop();
        saved = null;
        changed(false);
    };
    const undo = () => jump(past, future), redo = () => jump(future, past);
    root.addEventListener("beforeinput", (e) => {
        if (e.inputType === "historyUndo") { e.preventDefault(); undo(); }
        else if (e.inputType === "historyRedo") { e.preventDefault(); redo(); }
    });
    root.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && !e.altKey) {
            const k = e.key.toLowerCase();
            if (k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
            else if (k === "y") { e.preventDefault(); redo(); }
            else if (k === "b") { e.preventDefault(); toggle("bold"); }
            else if (k === "i") { e.preventDefault(); toggle("italic"); }
            else if (k === "u") { e.preventDefault(); toggle("underline"); }
        }
    });

    // ---------- Mise en forme du texte choisi : chaque morceau reçoit son propre style (le plus intérieur gagne,
    // même si le Word d'origine avait déjà une police ou une couleur sur ce texte)
    function selectedTexts() {
        const sel = getSelection();
        if (!sel.rangeCount) return [];
        const r = sel.getRangeAt(0);
        if (r.collapsed || !inRoot(r.commonAncestorContainer)) return [];
        const out = [];
        const anc = r.commonAncestorContainer.nodeType === 3 ? r.commonAncestorContainer.parentNode : r.commonAncestorContainer;
        const w = document.createTreeWalker(anc, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) if (r.intersectsNode(n) && n.nodeValue.length) out.push(n);
        if (!out.length && r.startContainer.nodeType === 3) out.push(r.startContainer);
        // Découpe aux bornes de la sélection (la fin d'abord, pour garder les positions valables)
        const sc = r.startContainer, so = r.startOffset, ec = r.endContainer, eo = r.endOffset;
        return out.map((n) => {
            const start = n === sc ? so : 0, end = n === ec ? eo : n.nodeValue.length;
            if (start >= end) return null;
            let t = n;
            if (end < t.nodeValue.length) t.splitText(end);
            if (start > 0) t = t.splitText(start);
            return t;
        }).filter(Boolean);
    }
    function wrapTexts(texts, styler) {
        const spans = texts.map((t) => {
            const sp = document.createElement("span");
            t.parentNode.insertBefore(sp, t);
            sp.appendChild(t);
            styler(sp);
            return sp;
        });
        if (spans.length) {
            const r = document.createRange();
            r.setStartBefore(spans[0]); r.setEndAfter(spans[spans.length - 1]);
            const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
            saved = r.cloneRange();
        }
        return spans;
    }
    /** Applique une propriété CSS au texte choisi ; renvoie false s'il n'y a pas de texte choisi. */
    function styleSel(prop, value) {
        restore();
        snap();
        const texts = selectedTexts();
        if (!texts.length) return false;
        wrapTexts(texts, (sp) => { sp.style.setProperty(prop, value); });
        changed();
        return true;
    }
    function toggle(kind) {
        restore();
        snap();
        const texts = selectedTexts();
        if (!texts.length) { exec(kind === "strike" ? "strikeThrough" : kind); return; }
        const cs = (t) => getComputedStyle(t.parentElement);
        const decoOf = (t) => { let d = ""; for (let e = t.parentElement; e && e !== root.parentElement; e = e.parentElement) { d += getComputedStyle(e).textDecorationLine + " "; if (e === root) break; } return d; };
        if (kind === "bold") { const allOn = texts.every((t) => parseInt(cs(t).fontWeight, 10) >= 600); wrapTexts(texts, (sp) => { sp.style.fontWeight = allOn ? "400" : "700"; }); }
        else if (kind === "italic") { const allOn = texts.every((t) => cs(t).fontStyle === "italic"); wrapTexts(texts, (sp) => { sp.style.fontStyle = allOn ? "normal" : "italic"; }); }
        else {
            const word = kind === "underline" ? "underline" : "line-through";
            const allOn = texts.every((t) => decoOf(t).includes(word));
            if (allOn) {
                // Retirer : on enlève la décoration des éléments qui la portent (jusqu'au paragraphe)
                for (const t of texts) for (let e = t.parentElement; e && e !== root; e = e.parentElement) {
                    if (e.style && e.style.textDecoration.includes(word)) e.style.textDecoration = e.style.textDecoration.replace(word, "").trim();
                    if (e.tagName === (kind === "underline" ? "U" : "S") || (kind !== "underline" && e.tagName === "STRIKE")) { e.replaceWith(...e.childNodes); break; }
                    if (blockOf(e) === e) break;
                }
                wrapTexts(texts, () => {});
            } else wrapTexts(texts, (sp) => { const cur = cs(sp.firstChild).textDecorationLine; sp.style.textDecoration = (cur && cur !== "none" ? cur + " " : "") + word; });
        }
        changed();
    }

    // ---------- Taille (texte choisi, ou paragraphe entier si rien n'est choisi)
    function setSize(pt) {
        restore();
        const sel = getSelection();
        if (sel.isCollapsed) {
            // Aucun texte choisi : le paragraphe entier
            const b = blockOf(sel.anchorNode);
            if (b) { snap(); b.querySelectorAll("*").forEach((e) => { if (e.style) e.style.fontSize = ""; }); b.style.fontSize = pt + "pt"; changed(); }
            return;
        }
        styleSel("font-size", pt + "pt");
    }
    function setFont(fam) {
        restore();
        const sel = getSelection();
        if (sel.isCollapsed) {
            const b = blockOf(sel.anchorNode);
            if (b) { snap(); b.querySelectorAll("*").forEach((e) => { if (e.style) e.style.fontFamily = ""; }); b.style.fontFamily = `'${fam}'`; changed(); }
            return;
        }
        styleSel("font-family", `'${fam}'`);
    }
    const blockOf = (n) => {
        for (let e = n && (n.nodeType === 1 ? n : n.parentElement); e && e !== root; e = e.parentElement)
            if (/^(P|H[1-6]|LI|DIV|TD|TH|BLOCKQUOTE)$/.test(e.tagName)) return e;
        return null;
    };

    // ---------- Panneaux
    const panel = el("div", { class: "ed-panel", hidden: true });
    let open = "";
    const showPanel = (id, ...content) => {
        if (open === id) { hidePanel(); return; }
        open = id;
        panel.replaceChildren(...content);
        panel.hidden = false;
        bar.querySelectorAll("[data-p]").forEach((b) => b.classList.toggle("on", b.dataset.p === id));
    };
    const hidePanel = () => { open = ""; panel.hidden = true; bar.querySelectorAll("[data-p]").forEach((b) => b.classList.remove("on")); };
    const keep = (e) => e.preventDefault(); // ne pas perdre la sélection

    const btn = (icon, label, onClick, extra = {}) => el("button", { type: "button", class: "ed-btn", title: label, "aria-label": label, onPointerdown: keep, onMousedown: keep, onClick, ...extra },
        typeof icon === "string" && SVG[icon] ? ico(icon) : el("span", { class: "ed-txt" }, icon));
    const B = btn("B", s("ed_bold"), () => toggle("bold"), { style: { fontWeight: 800 } });
    const I = btn("I", s("ed_italic"), () => toggle("italic"), { style: { fontStyle: "italic", fontFamily: "Georgia, serif" } });
    const U = btn("U", s("ed_underline"), () => toggle("underline"), { style: { textDecoration: "underline" } });
    const S = btn("S", s("ed_strike"), () => toggle("strike"), { style: { textDecoration: "line-through" } });
    const fontBtn = btn("Arial", s("ed_font"), () => showPanel("font", el("div", { class: "ed-list" }, FONTS.map((f) =>
        el("button", { type: "button", class: "ed-item", style: { fontFamily: `'${f}'` }, onPointerdown: keep, onMousedown: keep, onClick: () => { setFont(f); hidePanel(); } }, f)))), { "data-p": "font", class: "ed-btn ed-wide" });
    const sizeBtn = btn("11", s("ed_size"), () => showPanel("size", el("div", { class: "ed-grid" }, SIZES.map((z) =>
        el("button", { type: "button", class: "ed-item", onPointerdown: keep, onMousedown: keep, onClick: () => { setSize(z); hidePanel(); } }, String(z))))), { "data-p": "size" });
    const swatches = (list, cmd) => el("div", { class: "ed-swatches" }, list.map((c) => el("button", { type: "button", class: "ed-swatch" + (c === "transparent" ? " none" : ""), style: { background: c === "transparent" ? "" : c }, "aria-label": c === "transparent" ? s("ed_none") : c,
        onPointerdown: keep, onMousedown: keep, onClick: () => { paintColor(cmd, c); hidePanel(); } })),
        el("label", { class: "ed-swatch custom", "aria-label": s("ed_more") }, "+", el("input", { type: "color", onChange: (e) => { paintColor(cmd, e.target.value); hidePanel(); } })));
    const paintColor = (cmd, c) => { if (!styleSel(cmd === "foreColor" ? "color" : "background-color", c)) exec(cmd, c); };
    const colorBtn = btn("color", s("ed_color"), () => showPanel("color", colorChoices((c) => paintColor("foreColor", c), s)), { "data-p": "color" });
    const noMark = el("button", { type: "button", class: "ed-swatch none", "aria-label": s("ed_none"), onPointerdown: keep, onMousedown: keep, onClick: () => { paintColor("hiliteColor", "transparent"); hidePanel(); } });
    const markBtn = btn("mark", s("ed_highlight"), () => showPanel("mark", colorChoices((c) => paintColor("hiliteColor", c), s, "#FFFF00", ["#FFFF00", "#00FF00", "#00FFFF", "#FF00FF", "#FFC000"], noMark)), { "data-p": "mark" });
    const alignBtn = btn("left", s("ed_align"), () => showPanel("align", el("div", { class: "ed-row" },
        [["left", "justifyLeft", "ed_left"], ["center", "justifyCenter", "ed_center"], ["right", "justifyRight", "ed_right"], ["justify", "justifyFull", "ed_justify"]].map(([i, c, l]) =>
            btn(i, s(l), () => { exec(c); hidePanel(); })))), { "data-p": "align" });
    const styleBtn = btn(s("ed_styles"), s("ed_styles"), () => showPanel("style", el("div", { class: "ed-list" },
        [["h1", "ed_h1", "font-size:20pt;font-weight:700"], ["h2", "ed_h2", "font-size:16pt;font-weight:700"], ["h3", "ed_h3", "font-size:13pt;font-weight:700"], ["p", "ed_normal", ""]].map(([t, l, css]) =>
            el("button", { type: "button", class: "ed-item", style: css, onPointerdown: keep, onMousedown: keep, onClick: () => { exec("formatBlock", t); hidePanel(); } }, s(l))))), { "data-p": "style", class: "ed-btn ed-wide" });
    const imgInput = el("input", { type: "file", accept: "image/*", hidden: true, onChange: async (e) => {
        const f = e.target.files[0]; e.target.value = "";
        if (!f) return;
        const url = await shrink(f, Math.min(1600, page.w * 2));
        exec("insertHTML", `<img src="${url}" alt="" style="width:${Math.round((page.w - page.left - page.right) * 0.6)}px">`, false);
    } });
    const tools = [
        btn("undo", s("ed_undo"), undo), btn("redo", s("ed_redo"), redo), el("span", { class: "ed-sep" }),
        styleBtn, fontBtn, sizeBtn, el("span", { class: "ed-sep" }),
        B, I, U, S, colorBtn, markBtn, el("span", { class: "ed-sep" }),
        alignBtn, btn("ul", s("ed_bullets"), () => exec("insertUnorderedList")), btn("ol", s("ed_numbers"), () => exec("insertOrderedList")), el("span", { class: "ed-sep" }),
        btn("image", s("ed_image"), () => imgInput.click()),
        btn("table", s("ed_table"), () => showPanel("table", el("div", { class: "ed-grid" }, [[2, 2], [2, 3], [3, 3], [3, 4], [4, 4], [4, 6], [5, 5], [6, 3]].map(([c, r]) =>
            el("button", { type: "button", class: "ed-item", onPointerdown: keep, onMousedown: keep, onClick: () => {
                const cells = "<td><br></td>".repeat(c);
                exec("insertHTML", `<table><tbody>${`<tr>${cells}</tr>`.repeat(r)}</tbody></table><p><br></p>`, false);
                hidePanel();
            } }, `${c} × ${r}`)))), { "data-p": "table" }),
        btn("pb", s("ed_pagebreak"), () => exec("insertHTML", '<hr class="pb"><p><br></p>', false)),
        btn("clear", s("ed_clear"), () => exec("removeFormat")),
    ];
    const bar = el("div", { class: "ed-bar", role: "toolbar", "aria-label": s("ed_tools") }, tools, imgInput);

    // ---------- Image choisie : taille et suppression
    let picked = null;
    root.addEventListener("click", (e) => {
        if (e.target.tagName === "IMG") {
            picked?.classList.remove("ed-picked");
            picked = e.target; picked.classList.add("ed-picked");
            const max = page.w - page.left - page.right;
            const cur = Math.round(picked.getBoundingClientRect().width / k);
            showPanel("img", el("div", { class: "ed-row" }, el("span", { class: "ed-lbl" }, s("ed_img_size")),
                el("input", { type: "range", min: 40, max, value: Math.min(max, cur), class: "grow", onInput: (ev) => { picked.style.width = ev.target.value + "px"; picked.style.height = "auto"; changed(); } }),
                btn("del", s("ed_delete"), () => { picked.remove(); picked = null; hidePanel(); changed(); })));
        } else if (picked) { picked.classList.remove("ed-picked"); picked = null; if (open === "img") hidePanel(); }
    });

    // ---------- État des boutons
    function refresh() {
        const sel = getSelection();
        const n = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
        if (n && inRoot(n)) {
            const cs = getComputedStyle(n);
            let deco = "";
            for (let e = n; e && e !== root.parentElement; e = e.parentElement) { deco += getComputedStyle(e).textDecorationLine + " "; if (e === root) break; }
            B.classList.toggle("on", parseInt(cs.fontWeight, 10) >= 600); I.classList.toggle("on", cs.fontStyle === "italic");
            U.classList.toggle("on", deco.includes("underline")); S.classList.toggle("on", deco.includes("line-through"));
            fontBtn.firstChild.textContent = (cs.fontFamily.split(",")[0] || "").replace(/["']/g, "");
            sizeBtn.firstChild.textContent = String(Math.round(parseFloat(cs.fontSize) * 0.75 * 2) / 2);
            colorBtn.style.setProperty("--c", cs.color);
        }
    }

    // ---------- Modifications : sauvegarde automatique
    let timer = 0;
    let snapTimer = 0;
    function changed(record = true) {
        clearTimeout(timer);
        if (record) { clearTimeout(snapTimer); snapTimer = setTimeout(snap, 600); }
        timer = setTimeout(() => opts.onChange && opts.onChange({ html: root.innerHTML, page, name }), 700);
        requestAnimationFrame(fit);
    }
    root.addEventListener("input", changed);
    root.addEventListener("paste", (e) => {
        // Collage : on garde le texte et la mise en forme simple, pas les scripts ni les styles de page
        const html = e.clipboardData && e.clipboardData.getData("text/html");
        if (!html) return;
        e.preventDefault();
        const doc = new DOMParser().parseFromString(html, "text/html");
        doc.querySelectorAll("script,style,meta,link,iframe,object").forEach((n) => n.remove());
        doc.body.querySelectorAll("*").forEach((n) => { [...n.attributes].forEach((a) => { if (!/^(style|src|colspan|rowspan|href)$/.test(a.name)) n.removeAttribute(a.name); }); });
        document.execCommand("insertHTML", false, doc.body.innerHTML);
    });

    // ---------- Enregistrer
    let busy = false;
    async function save(fmt) {
        hidePanel();
        if (busy) return;
        if (opts.gate && !(await opts.gate(fmt, Math.max(1, Math.ceil(sheet.offsetHeight / page.h))))) return;
        busy = true;
        const wait = el("div", { class: "ed-wait" }, el("span", { class: "spinner" }), s("ed_saving"));
        host.appendChild(wait);
        try {
            picked?.classList.remove("ed-picked");
            await Promise.all([...root.querySelectorAll("img")].map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; }))));
            const base = name.replace(/\.(docx|pdf)$/i, "");
            if (fmt === "DOCX") await opts.onSave(await htmlToDocx(root, page), base + ".docx", fmt);
            else {
                const pages = await paintPages(root, page, { scale: 2, mark: opts.mark || null });
                await opts.onSave(await pagesToPdf(pages, page), base + ".pdf", fmt);
            }
        } catch (e) { console.error(e); toast(s("export_error")); }
        wait.remove();
        busy = false;
    }
    const saveMenu = el("div", { class: "ed-menu", hidden: true },
        el("button", { type: "button", class: "ed-item", onClick: () => { saveMenu.hidden = true; save("DOCX"); } }, el("b", {}, "Word"), el("small", {}, s("ed_save_word"))),
        el("button", { type: "button", class: "ed-item", onClick: () => { saveMenu.hidden = true; save("PDF"); } }, el("b", {}, "PDF"), el("small", {}, s("ed_save_pdf"))));
    const head = el("div", { class: "ed-head" },
        el("button", { type: "button", class: "ed-icon", "aria-label": s("back"), onClick: () => { clearTimeout(timer); opts.onChange && opts.onChange({ html: root.innerHTML, page, name }); opts.onBack(); } }, ico("back")),
        el("div", { class: "ed-name", title: name }, name),
        el("button", { type: "button", class: "ed-icon ed-z", "aria-label": s("ed_zoom_out"), onClick: () => setZoom(-1) }, "−"),
        el("button", { type: "button", class: "ed-icon ed-z", "aria-label": s("ed_zoom_in"), onClick: () => setZoom(1) }, "+"),
        el("button", { type: "button", class: "ed-save", onClick: () => { saveMenu.hidden = !saveMenu.hidden; } }, s("ed_save")),
        saveMenu);

    function setZoom(dir) {
        const fitK = Math.min(1, (stage.clientWidth - 24) / page.w);
        const steps = [...new Set([fitK, 0.5, 0.75, 1, 1.25, 1.5, 2].map((v) => Math.round(v * 100) / 100))].filter((v) => v >= Math.min(fitK, 0.5)).sort((a, b) => a - b);
        const cur = Math.round(k * 100) / 100;
        const i = steps.findIndex((v) => v >= cur - 0.001);
        const next = steps[Math.max(0, Math.min(steps.length - 1, (i < 0 ? steps.length - 1 : i) + dir))];
        zoom = Math.abs(next - fitK) < 0.01 ? 0 : next;
        fit();
    }

    // ---------- Barre au-dessus du clavier (téléphone)
    const fold = el("button", { type: "button", class: "ed-fold", "aria-label": s("ed_fold"), "aria-expanded": "true" }, "▾");
    const foot = el("div", { class: "ed-foot" }, fold, panel, bar);
    fold.addEventListener("click", () => { const c = foot.classList.toggle("folded"); fold.textContent = c ? "▴" : "▾"; fold.setAttribute("aria-expanded", c ? "false" : "true"); fold.setAttribute("aria-label", s(c ? "ed_unfold" : "ed_fold")); });
    const vv = window.visualViewport;
    const place = () => { if (!vv) return; const off = Math.max(0, window.innerHeight - vv.height - vv.offsetTop); foot.style.transform = off ? `translateY(${-off}px)` : ""; };
    vv && vv.addEventListener("resize", place);
    vv && vv.addEventListener("scroll", place);

    const screen = el("div", { class: "ed-screen" }, head, opts.notice ? el("div", { class: "ed-notice" }, opts.notice) : null, stage, foot);
    host.replaceChildren(screen);
    fit();
    refresh();
    return {
        root,
        state: () => ({ html: root.innerHTML, page, name }),
        destroy: () => { ro.disconnect(); vv && vv.removeEventListener("resize", place); vv && vv.removeEventListener("scroll", place); },
    };
}

/** Image réduite (data URL JPEG/PNG) */
export function shrink(file, max = 1600) {
    return new Promise((res, rej) => {
        const img = new Image();
        img.onload = () => {
            const k = Math.min(1, max / Math.max(img.width, img.height));
            const cv = document.createElement("canvas");
            cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
            cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
            res(cv.toDataURL(/png/.test(file.type) ? "image/png" : "image/jpeg", 0.88));
            URL.revokeObjectURL(img.src);
        };
        img.onerror = rej;
        img.src = URL.createObjectURL(file);
    });
}
