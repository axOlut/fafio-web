// Pièces communes aux éditeurs PDF et PowerPoint : écran (en-tête, zone, barre d'outils, panneaux),
// mise en forme du texte choisi (le style le plus intérieur gagne), attente pendant l'enregistrement.

export function el(tag, attrs = {}, ...kids) {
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

export const SVG = {
    back: "M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z",
    undo: "M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z",
    redo: "M18.4 10.6C16.55 8.99 14.15 8 11.5 8c-4.65 0-8.58 3.03-9.96 7.22L3.9 16c1.05-3.19 4.05-5.5 7.6-5.5 1.95 0 3.73.72 5.12 1.88L13 16h9V7l-3.6 3.6z",
    text: "M5 4v3h5.5v12h3V7H19V4z",
    image: "M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z",
    del: "M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z",
    color: "M11 2 5.5 16h2.25l1.12-3h6.25l1.12 3h2.25L13 2h-2zm-1.38 9L12 4.67 14.38 11H9.62z",
    left: "M15 15H3v2h12v-2zm0-8H3v2h12V7zM3 13h18v-2H3v2zm0 8h18v-2H3v2zM3 3v2h18V3H3z",
    center: "M7 15v2h10v-2H7zm-4 6h18v-2H3v2zm0-8h18v-2H3v2zm4-6v2h10V7H7zM3 3v2h18V3H3z",
    right: "M3 21h18v-2H3v2zm6-4h12v-2H9v2zm-6-4h18v-2H3v2zm6-4h12V7H9v2zM3 3v2h18V3H3z",
    move: "M10 9h4V6h3l-5-5-5 5h3v3zm-1 1H6V7l-5 5 5 5v-3h3v-4zm14 2-5-5v3h-3v4h3v3l5-5zm-9 3h-4v3H7l5 5 5-5h-3v-3z",
};
export const ico = (n) => {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true");
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", SVG[n]); s.appendChild(p);
    return s;
};
const keep = (e) => e.preventDefault();

/**
 * Sélecteur de couleur en dégradé : une bande avec toutes les teintes, puis une bande du noir au blanc
 * pour la teinte choisie. On pose le doigt (ou la souris) exactement sur la couleur voulue.
 */
export function spectrum(onPick, s, initial = "#2341E6") {
    let hue = 230, light = 0.5;
    const m = /^#?([0-9a-f]{6})$/i.exec(initial || "");
    if (m) {
        const v = parseInt(m[1], 16), r = (v >> 16 & 255) / 255, g = (v >> 8 & 255) / 255, b = (v & 255) / 255;
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
        light = (mx + mn) / 2;
        if (d) hue = Math.round(60 * (mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4));
    }
    const hex = () => {
        const a = Math.min(light, 1 - light), f = (n) => { const k = (n + hue / 30) % 12; return Math.round(255 * (light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
        return "#" + [f(0), f(8), f(4)].map((x) => x.toString(16).padStart(2, "0")).join("").toUpperCase();
    };
    const hueBar = el("div", { class: "sp-bar sp-hue", role: "slider", "aria-label": s ? s("ed_hue") : "Teinte" }, el("span", { class: "sp-knob" }));
    const shadeBar = el("div", { class: "sp-bar sp-shade", role: "slider", "aria-label": s ? s("ed_shade") : "Nuance" }, el("span", { class: "sp-knob" }));
    const chip = el("span", { class: "sp-chip" });
    const code = el("span", { class: "sp-code" });
    const draw = () => {
        shadeBar.style.background = `linear-gradient(to right, #000, hsl(${hue},100%,50%), #fff)`;
        hueBar.firstChild.style.left = (hue / 360) * 100 + "%";
        shadeBar.firstChild.style.left = light * 100 + "%";
        chip.style.background = hex(); code.textContent = hex();
    };
    const drag = (bar, set) => bar.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        const go = (ev) => { const r = bar.getBoundingClientRect(); set(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width))); draw(); };
        go(e);
        const up = () => { removeEventListener("pointermove", go); removeEventListener("pointerup", up); onPick(hex()); };
        addEventListener("pointermove", go); addEventListener("pointerup", up);
    });
    drag(hueBar, (p) => { hue = Math.round(p * 359); if (light < 0.08 || light > 0.92) light = 0.5; });
    drag(shadeBar, (p) => { light = p; });
    draw();
    return el("div", { class: "sp" }, el("div", { class: "sp-head" }, el("span", { class: "ed-lbl" }, s ? s("ed_spectrum") : "Toutes les couleurs"), chip, code), hueBar, shadeBar);
}

/** Couleurs de base (5 ou 6) + un rond arc-en-ciel qui ouvre le sélecteur en dégradé. */
export const BASIC = ["#000000", "#FFFFFF", "#C62828", "#1E5AA8", "#2E7D32", "#EF6C00"];
export function colorChoices(pick, s, current = "", list = BASIC, extra = null) {
    const sp = el("div", { class: "cc-spec", hidden: true });
    const rainbow = el("button", { type: "button", class: "ed-swatch cc-rainbow", title: s("ed_spectrum"), "aria-label": s("ed_spectrum"), "aria-expanded": "false",
        onPointerdown: keep, onMousedown: keep,
        onClick: () => {
            if (!sp.firstChild) sp.appendChild(spectrum(pick, s, current || "#2341E6"));
            sp.hidden = !sp.hidden;
            rainbow.classList.toggle("on", !sp.hidden); rainbow.setAttribute("aria-expanded", String(!sp.hidden));
        } });
    const row = el("div", { class: "cc-row" }, list.map((c) => el("button", { type: "button", class: "ed-swatch", style: { background: c }, "aria-label": c,
        onPointerdown: keep, onMousedown: keep, onClick: () => pick(c) })), extra, rainbow);
    return el("div", { class: "stack-s" }, row, sp);
}

export const FONTS = ["Arial", "Calibri", "Times New Roman", "Georgia", "Verdana", "Tahoma", "Garamond", "Courier New"];
export const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 44, 54, 66];
export const COLORS = ["#000000", "#434343", "#7F7F7F", "#FFFFFF", "#C00000", "#FF0000", "#FFC000", "#FFFF00", "#92D050", "#00B050", "#00B0F0", "#0070C0", "#002060", "#7030A0"];

/**
 * Écran d'éditeur. opts : { s, name, notice, onBack, saves: [{ label, sub, run }] }
 * → { screen, stage, setTools(nodes), showPanel(id, ...nodes), hidePanel(), btn(icon, label, onClick, extra), busy(fn) }
 */
export function shell(host, opts) {
    const s = opts.s;
    const panel = el("div", { class: "ed-panel", hidden: true });
    const bar = el("div", { class: "ed-bar", role: "toolbar", "aria-label": s("ed_tools") });
    let open = "";
    const showPanel = (id, ...content) => {
        if (open === id) { hidePanel(); return; }
        open = id; panel.replaceChildren(...content); panel.hidden = false;
        bar.querySelectorAll("[data-p]").forEach((b) => b.classList.toggle("on", b.dataset.p === id));
    };
    const hidePanel = () => { open = ""; panel.hidden = true; bar.querySelectorAll("[data-p]").forEach((b) => b.classList.remove("on")); };
    const btn = (icon, label, onClick, extra = {}) => el("button", { type: "button", class: "ed-btn", title: label, "aria-label": label, onPointerdown: keep, onMousedown: keep, onClick, ...extra },
        SVG[icon] ? ico(icon) : el("span", { class: "ed-txt" }, icon));
    const menu = el("div", { class: "ed-menu", hidden: true }, opts.saves.map((o) =>
        el("button", { type: "button", class: "ed-item", onClick: () => { menu.hidden = true; o.run(); } }, el("b", {}, o.label), el("small", {}, o.sub))));
    const stage = el("div", { class: "ed-stage" });
    const head = el("div", { class: "ed-head" },
        el("button", { type: "button", class: "ed-icon", "aria-label": s("back"), onClick: opts.onBack }, ico("back")),
        el("div", { class: "ed-name", title: opts.name }, opts.name),
        opts.headExtra || null,
        el("button", { type: "button", class: "ed-save", onClick: () => { menu.hidden = !menu.hidden; } }, s("ed_save")),
        menu);
    // Flèche pour replier / déplier la barre du bas (on voit mieux le document)
    const fold = el("button", { type: "button", class: "ed-fold", "aria-label": s("ed_fold"), "aria-expanded": "true" }, "▾");
    const foot = el("div", { class: "ed-foot" }, fold, panel, bar);
    fold.addEventListener("click", () => { const c = foot.classList.toggle("folded"); fold.textContent = c ? "▴" : "▾"; fold.setAttribute("aria-expanded", c ? "false" : "true"); fold.setAttribute("aria-label", s(c ? "ed_unfold" : "ed_fold")); });
    const vv = window.visualViewport;
    const place = () => { if (!vv) return; const off = Math.max(0, window.innerHeight - vv.height - vv.offsetTop); foot.style.transform = off ? `translateY(${-off}px)` : ""; };
    vv && vv.addEventListener("resize", place);
    const screen = el("div", { class: "ed-screen" }, head, opts.notice ? el("div", { class: "ed-notice" }, opts.notice) : null, stage, foot);
    host.replaceChildren(screen);
    let working = false;
    async function busy(fn) {
        if (working) return;
        working = true;
        const wait = el("div", { class: "ed-wait" }, el("span", { class: "spinner" }), s("ed_saving"));
        host.appendChild(wait);
        try { await fn(); } catch (e) { console.error(e); opts.toast && opts.toast(s("export_error")); }
        wait.remove();
        working = false;
    }
    return { screen, stage, bar, setTools: (nodes) => bar.replaceChildren(...nodes), showPanel, hidePanel, btn, busy, keep };
}

// ---------------------------------------------------------------- Mise en forme du texte choisi

let savedRange = null;
document.addEventListener("selectionchange", () => {
    const sel = getSelection();
    if (sel.rangeCount && sel.anchorNode && sel.anchorNode.parentElement?.closest("[contenteditable=true]")) savedRange = sel.getRangeAt(0).cloneRange();
});
export function editableOfSelection() {
    const r = savedRange;
    if (!r) return null;
    const n = r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer;
    return n && n.closest ? n.closest("[contenteditable=true]") : null;
}
function restore() {
    if (!savedRange) return null;
    const ed = editableOfSelection();
    if (!ed || !ed.isConnected) return null;
    ed.focus({ preventScroll: true });
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(savedRange);
    return ed;
}
function selectedTexts(ed) {
    const sel = getSelection();
    if (!sel.rangeCount) return [];
    const r = sel.getRangeAt(0);
    let out = [];
    if (r.collapsed) {
        // Rien de choisi : toute la zone (la ligne ou le bloc touché)
        const w = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeValue.length) out.push(n);
        return out;
    }
    const anc = r.commonAncestorContainer.nodeType === 3 ? r.commonAncestorContainer.parentNode : r.commonAncestorContainer;
    const w = document.createTreeWalker(anc, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (r.intersectsNode(n) && n.nodeValue.length) out.push(n);
    if (!out.length && r.startContainer.nodeType === 3) out.push(r.startContainer);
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
function wrap(texts, styler) {
    const spans = texts.map((t) => { const sp = document.createElement("span"); t.parentNode.insertBefore(sp, t); sp.appendChild(t); styler(sp); return sp; });
    if (spans.length) {
        const r = document.createRange();
        r.setStartBefore(spans[0]); r.setEndAfter(spans[spans.length - 1]);
        const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); savedRange = r.cloneRange();
    }
}
/** Applique une propriété CSS (texte choisi, ou toute la zone si rien n'est choisi). Renvoie la zone modifiée. */
export function applyStyle(prop, value) {
    const ed = restore();
    if (!ed) return null;
    const texts = selectedTexts(ed);
    if (!texts.length) { ed.style.setProperty(prop, value); return ed; }
    wrap(texts, (sp) => sp.style.setProperty(prop, value));
    return ed;
}
export function toggleStyle(kind) {
    const ed = restore();
    if (!ed) return null;
    const texts = selectedTexts(ed);
    if (!texts.length) return ed;
    const cs = (t) => getComputedStyle(t.parentElement);
    if (kind === "bold") { const on = texts.every((t) => parseInt(cs(t).fontWeight, 10) >= 600); wrap(texts, (sp) => { sp.style.fontWeight = on ? "400" : "700"; }); }
    else if (kind === "italic") { const on = texts.every((t) => cs(t).fontStyle === "italic"); wrap(texts, (sp) => { sp.style.fontStyle = on ? "normal" : "italic"; }); }
    else if (kind === "underline") { const on = texts.every((t) => /underline/.test(cs(t).textDecorationLine)); wrap(texts, (sp) => { sp.style.textDecoration = on ? "none" : "underline"; }); }
    return ed;
}
export function alignEditable(align) {
    const ed = restore();
    if (ed) ed.style.textAlign = align;
    return ed;
}

/** Boutons de mise en forme communs ; onChange(zone) après chaque modification. */
export function formatTools(sh, s, onChange) {
    const { btn, showPanel, hidePanel, keep: k } = sh;
    const after = (ed) => { if (ed) onChange(ed); };
    const list = (items, render, pick) => el("div", { class: items.length > 10 ? "ed-grid" : "ed-list" }, items.map((v) =>
        el("button", { type: "button", class: "ed-item", onPointerdown: k, onMousedown: k, onClick: () => { pick(v); hidePanel(); }, ...render(v) }, String(v))));
    const swatches = (pick) => el("div", { class: "ed-swatches" }, COLORS.map((c) => el("button", { type: "button", class: "ed-swatch", style: { background: c }, "aria-label": c, onPointerdown: k, onMousedown: k, onClick: () => { pick(c); hidePanel(); } })),
        el("label", { class: "ed-swatch custom", "aria-label": s("ed_more") }, "+", el("input", { type: "color", onChange: (e) => { pick(e.target.value); hidePanel(); } })));
    return [
        btn("B", s("ed_bold"), () => after(toggleStyle("bold")), { style: { fontWeight: 800 } }),
        btn("I", s("ed_italic"), () => after(toggleStyle("italic")), { style: { fontStyle: "italic", fontFamily: "Georgia, serif" } }),
        btn("U", s("ed_underline"), () => after(toggleStyle("underline")), { style: { textDecoration: "underline" } }),
        btn(s("ed_font"), s("ed_font"), () => showPanel("font", list(FONTS, (f) => ({ style: { fontFamily: `'${f}'` } }), (f) => after(applyStyle("font-family", `'${f}'`)))), { "data-p": "font", class: "ed-btn ed-wide" }),
        btn(s("ed_size"), s("ed_size"), () => showPanel("size", list(SIZES, () => ({}), (z) => after(applyStyle("font-size", z + "pt")))), { "data-p": "size", class: "ed-btn ed-wide" }),
        btn("color", s("ed_color"), () => showPanel("color", colorChoices((c) => after(applyStyle("color", c)), s)), { "data-p": "color" }),
        btn("left", s("ed_align"), () => showPanel("align", el("div", { class: "ed-row" },
            [["left", "left", "ed_left"], ["center", "center", "ed_center"], ["right", "right", "ed_right"]].map(([i, a, l]) => btn(i, s(l), () => { after(alignEditable(a)); hidePanel(); })))), { "data-p": "align" }),
    ];
}

/** Rend un élément déplaçable (par sa poignée) et redimensionnable (coin) dans un parent mis à l'échelle. */
export function draggable(box, { handle, resize, scale, onEnd, keepRatio = false }) {
    const startDrag = (e, mode) => {
        e.preventDefault(); e.stopPropagation();
        const k = scale();
        const x0 = e.clientX, y0 = e.clientY;
        const l0 = box.offsetLeft, t0 = box.offsetTop, w0 = box.offsetWidth, h0 = box.offsetHeight;
        const move = (ev) => {
            const dx = (ev.clientX - x0) / k, dy = (ev.clientY - y0) / k;
            if (mode === "move") { box.style.left = l0 + dx + "px"; box.style.top = t0 + dy + "px"; }
            else {
                const w = Math.max(24, w0 + dx);
                box.style.width = w + "px";
                box.style.height = keepRatio ? (w * h0) / w0 + "px" : Math.max(16, h0 + dy) + "px";
            }
        };
        const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); onEnd && onEnd(); };
        addEventListener("pointermove", move); addEventListener("pointerup", up);
    };
    handle && handle.addEventListener("pointerdown", (e) => startDrag(e, "move"));
    resize && resize.addEventListener("pointerdown", (e) => startDrag(e, "size"));
}

export function b64(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
}
export function unb64(str) {
    const bin = atob(str); const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}
