// Lecteur-éditeur PowerPoint : chaque diapo s'affiche (fond, formes, zones de texte, images) ; chaque ligne
// de texte se touche et se modifie, on déplace et redimensionne, on ajoute du texte et des images.
// À l'enregistrement, le fichier d'origine est gardé : seuls les éléments modifiés sont réécrits.
import { readZip } from "../file/convert.js";
import { makeZip } from "../export/zip.js";
import { compressZip } from "../util.js";
import { el, shell, formatTools, draggable } from "./shell.js";
import { shrink } from "./editor.js";
import { paintPages, pagesToPdf } from "./paint.js";

const PN = "http://schemas.openxmlformats.org/presentationml/2006/main";
const AN = "http://schemas.openxmlformats.org/drawingml/2006/main";
const RN = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const EMU = 9525;
const kids = (e, name, ns = AN) => (e ? [...e.childNodes].filter((n) => n.nodeType === 1 && n.localName === name && n.namespaceURI === ns) : []);
const kid = (e, name, ns = AN) => kids(e, name, ns)[0] || null;
const deep = (e, name, ns = AN) => (e ? e.getElementsByTagNameNS(ns, name)[0] || null : null);
const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const xesc = (t) => esc(t).replace(/"/g, "&quot;");
const resolvePath = (base, target) => {
    if (target.startsWith("/")) return target.slice(1);
    const parts = base.split("/"); parts.pop();
    for (const seg of target.split("/")) { if (seg === "..") parts.pop(); else if (seg !== ".") parts.push(seg); }
    return parts.join("/");
};

/** opts : { s, name, bytes, state, onChange(state), onSave(blob, name), onBack, toast } */
export async function openPptxEditor(host, opts) {
    const s = opts.s, toast = opts.toast || (() => {});
    const zip = readZip(opts.bytes);
    const files = new Map();
    for (const [name, get] of zip) files.set(name, await get());
    const dec = new TextDecoder();
    const parse = (name) => (files.has(name) ? new DOMParser().parseFromString(dec.decode(files.get(name)), "application/xml") : null);
    const relsOf = (part) => {
        const p = part.replace(/([^/]+)$/, "_rels/$1.rels");
        const d = parse(p);
        const map = {};
        if (d) for (const r of d.getElementsByTagName("Relationship")) map[r.getAttribute("Id")] = { target: resolvePath(part, r.getAttribute("Target")), type: r.getAttribute("Type") || "", ext: r.getAttribute("TargetMode") === "External" };
        return { path: p, doc: d, map };
    };
    const dataUrl = (path) => {
        const b = files.get(path); if (!b) return null;
        const ext = path.split(".").pop().toLowerCase();
        if (!/^(png|jpe?g|gif|bmp|webp|svg)$/.test(ext)) return null;
        let bin = ""; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
        return `data:image/${ext === "jpg" ? "jpeg" : ext === "svg" ? "svg+xml" : ext};base64,${btoa(bin)}`;
    };

    const pres = parse("ppt/presentation.xml");
    if (!pres) throw new Error("pptx");
    const sz = deep(pres, "sldSz", PN);
    const W = Math.round(parseInt(sz?.getAttribute("cx") || "12192000", 10) / EMU), H = Math.round(parseInt(sz?.getAttribute("cy") || "6858000", 10) / EMU);
    const presRels = relsOf("ppt/presentation.xml");
    const slidePaths = [...pres.getElementsByTagNameNS(PN, "sldId")].map((n) => presRels.map[n.getAttributeNS(RN, "id") || n.getAttribute("r:id")]?.target).filter(Boolean).slice(0, 100);

    // ---------- Thème : couleurs et polices
    let scheme = {}, fonts = { major: "Calibri Light", minor: "Calibri" };
    function loadTheme(masterPath) {
        const r = relsOf(masterPath);
        const t = Object.values(r.map).find((x) => /theme$/.test(x.type));
        const th = t && parse(t.target);
        if (!th) return;
        const cs = deep(th, "clrScheme");
        if (cs) for (const c of cs.children) { const v = deep(c, "srgbClr")?.getAttribute("val") || deep(c, "sysClr")?.getAttribute("lastClr"); if (v) scheme[c.localName] = v; }
        fonts.major = deep(deep(th, "majorFont"), "latin")?.getAttribute("typeface") || fonts.major;
        fonts.minor = deep(deep(th, "minorFont"), "latin")?.getAttribute("typeface") || fonts.minor;
    }
    const MAP = { tx1: "dk1", bg1: "lt1", tx2: "dk2", bg2: "lt2" };
    function color(holder) {
        if (!holder) return null;
        const c = kid(holder, "srgbClr") || kid(holder, "schemeClr") || kid(holder, "sysClr") || kid(holder, "prstClr");
        if (!c) return null;
        let hex = c.localName === "srgbClr" ? c.getAttribute("val") : c.localName === "schemeClr" ? scheme[MAP[c.getAttribute("val")] || c.getAttribute("val")] : c.localName === "sysClr" ? c.getAttribute("lastClr") : { black: "000000", white: "FFFFFF", red: "FF0000" }[c.getAttribute("val")];
        if (!hex) return null;
        let [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
        const mod = (n) => { const e = kid(c, n); return e ? parseInt(e.getAttribute("val"), 10) / 100000 : null; };
        const lm = mod("lumMod"), lo = mod("lumOff"), sh = mod("shade"), ti = mod("tint");
        if (lm != null || lo != null) [r, g, b] = [r, g, b].map((v) => v * (lm ?? 1) + 255 * (lo ?? 0));
        if (sh != null) [r, g, b] = [r, g, b].map((v) => v * sh);
        if (ti != null) [r, g, b] = [r, g, b].map((v) => v + (255 - v) * (1 - ti));
        const a = mod("alpha");
        const h2 = (v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0");
        return a != null && a < 1 ? `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})` : "#" + h2(r) + h2(g) + h2(b);
    }

    // ---------- Placeholders hérités (disposition puis masque)
    const phOf = (sp) => { const ph = deep(sp, "ph", PN); return ph ? { type: ph.getAttribute("type") || "body", idx: ph.getAttribute("idx") } : null; };
    function findPh(tree, ph) {
        if (!tree) return null;
        const all = [...tree.getElementsByTagNameNS(PN, "sp")];
        return all.find((sp) => { const p = phOf(sp); return p && ph.idx != null && p.idx === ph.idx; })
            || all.find((sp) => { const p = phOf(sp); return p && p.type === ph.type; })
            || (/(ctrTitle|title)/.test(ph.type) ? all.find((sp) => /title/i.test(phOf(sp)?.type || "")) : null)
            || (/(body|obj|subTitle)/.test(ph.type) ? all.find((sp) => phOf(sp)?.type === "body") : null);
    }
    const xfrmOf = (sp) => { const x = deep(kid(sp, "spPr", PN) || sp, "xfrm"); const off = kid(x, "off"), ext = kid(x, "ext"); return off && ext ? { x: +off.getAttribute("x"), y: +off.getAttribute("y"), cx: +ext.getAttribute("cx"), cy: +ext.getAttribute("cy"), rot: +(x.getAttribute("rot") || 0) } : null; };
    function lvlDefaults(lst, lvl) {
        const p = lst && kid(lst, `lvl${lvl + 1}pPr`);
        const r = p && kid(p, "defRPr");
        if (!p) return {};
        return { size: r?.getAttribute("sz") ? +r.getAttribute("sz") / 100 : null, bold: r?.getAttribute("b") === "1" ? true : null, color: color(kid(r, "solidFill")), font: deep(r, "latin")?.getAttribute("typeface"), algn: p.getAttribute("algn"), bullet: !!kid(p, "buChar") || !!kid(p, "buAutoNum"), noBullet: !!kid(p, "buNone") };
    }

    // ---------- Lecture des diapos
    const slides = []; // { path, doc, rels, el, shapes: [{ node, xml, kind, dirty }] }
    let k = 1, selected = null, idSeq = 10000;
    const sh = shell(host, {
        s, name: opts.name, toast,
        onBack: () => { flush(); opts.onBack(); },
        saves: [
            { label: "PowerPoint", sub: s("pptx_save_sub"), run: () => sh.busy(savePptx) },
            { label: "PDF", sub: s("ed_save_pdf"), run: () => sh.busy(savePdf) },
        ],
    });
    const wrapAll = el("div", { class: "pe-pages" });
    sh.stage.appendChild(wrapAll);

    function bgOf(doc, rels) {
        const bg = deep(doc, "bg", PN);
        if (!bg) return null;
        const pr = kid(bg, "bgPr", PN);
        if (pr) {
            const fill = kid(pr, "solidFill"); if (fill) return { color: color(fill) };
            const blip = deep(pr, "blip"); if (blip) { const r = rels.map[blip.getAttributeNS(RN, "embed")]; if (r) return { img: dataUrl(r.target) }; }
            const grad = deep(pr, "gs"); if (grad) return { color: color(grad) };
        }
        const ref = kid(bg, "bgRef", PN); if (ref) return { color: color(ref) };
        return null;
    }

    for (let si = 0; si < slidePaths.length; si++) {
        const path = slidePaths[si];
        const doc = parse(path);
        if (!doc) continue;
        const rels = relsOf(path);
        const layoutRel = Object.values(rels.map).find((r) => /slideLayout$/.test(r.type));
        const layout = layoutRel ? parse(layoutRel.target) : null;
        const lrels = layoutRel ? relsOf(layoutRel.target) : null;
        const masterRel = lrels && Object.values(lrels.map).find((r) => /slideMaster$/.test(r.type));
        const master = masterRel ? parse(masterRel.target) : null;
        const mrels = masterRel ? relsOf(masterRel.target) : null;
        if (si === 0 && masterRel) loadTheme(masterRel.target);
        const txStyles = master && deep(master, "txStyles", PN);

        const slide = el("div", { class: "ps-slide", style: { width: W + "px", height: H + "px" } });
        const box = el("div", { class: "pe-box" }, slide);
        wrapAll.appendChild(box);
        const bg = bgOf(doc, rels) || (layout && bgOf(layout, lrels)) || (master && bgOf(master, mrels)) || { color: "#FFFFFF" };
        slide.appendChild(bg.img ? el("img", { class: "ps-bg", src: bg.img, alt: "", style: { width: "100%", height: "100%", objectFit: "cover" } }) : el("div", { class: "ps-bg", style: { background: bg.color } }));
        const S = { i: si, path, doc, rels, el: slide, box, shapes: [] };
        slides.push(S);

        const tree = deep(deep(doc, "cSld", PN), "spTree", PN);
        const walk = (parent, tf) => {
            for (const node of parent.children) {
                const ln = node.localName;
                if (ln === "grpSp") {
                    const gx = deep(kid(node, "grpSpPr", PN), "xfrm");
                    const off = kid(gx, "off"), ext = kid(gx, "ext"), choff = kid(gx, "chOff"), chext = kid(gx, "chExt");
                    let t2 = tf;
                    if (off && ext && choff && chext) {
                        const sx = (+ext.getAttribute("cx") || 1) / (+chext.getAttribute("cx") || 1), sy = (+ext.getAttribute("cy") || 1) / (+chext.getAttribute("cy") || 1);
                        const ox = +off.getAttribute("x") - +choff.getAttribute("x") * sx, oy = +off.getAttribute("y") - +choff.getAttribute("y") * sy;
                        t2 = { sx: tf.sx * sx, sy: tf.sy * sy, ox: tf.ox + ox * tf.sx, oy: tf.oy + oy * tf.sy, group: true };
                    }
                    walk(node, t2);
                } else if (ln === "sp" || ln === "pic" || ln === "graphicFrame" || ln === "cxnSp") addShape(S, node, tf, { layout, master, txStyles });
            }
        };
        if (tree) walk(tree, { sx: 1, sy: 1, ox: 0, oy: 0, group: false });
    }

    function addShape(S, node, tf, ctx) {
        const ln = node.localName;
        const ph = ln === "sp" ? phOf(node) : null;
        let xf = ln === "graphicFrame" ? (() => { const x = kid(node, "xfrm", PN); const off = kid(x, "off"), ext = kid(x, "ext"); return off && ext ? { x: +off.getAttribute("x"), y: +off.getAttribute("y"), cx: +ext.getAttribute("cx"), cy: +ext.getAttribute("cy"), rot: 0 } : null; })() : xfrmOf(node);
        const lph = ph ? findPh(deep(ctx.layout, "spTree", PN), ph) : null;
        const mph = ph ? findPh(deep(ctx.master, "spTree", PN), ph) : null;
        if (!xf && lph) xf = xfrmOf(lph);
        if (!xf && mph) xf = xfrmOf(mph);
        if (!xf) return;
        const x = (tf.ox + xf.x * tf.sx) / EMU, y = (tf.oy + xf.y * tf.sy) / EMU, w = (xf.cx * tf.sx) / EMU, h = (xf.cy * tf.sy) / EMU;
        const div = el("div", { class: "ps-shape", style: { left: x + "px", top: y + "px", width: Math.max(4, w) + "px", height: Math.max(4, h) + "px", transform: xf.rot ? `rotate(${xf.rot / 60000}deg)` : "" } });
        const shp = { node: div, xml: node, kind: ln, dirty: false, moved: false, ph, grouped: tf.group, key: `${S.i}-${S.shapes.length}` };
        const spPr = kid(node, "spPr", PN);
        if (ln === "sp" || ln === "cxnSp") {
            if (spPr) {
                const fill = kid(spPr, "solidFill"); if (fill) div.style.background = color(fill) || "";
                const lnEl = kid(spPr, "ln");
                if (lnEl && !kid(lnEl, "noFill")) { const c = color(kid(lnEl, "solidFill")); if (c) div.style.border = `${Math.max(1, Math.round((+(lnEl.getAttribute("w") || 12700)) / EMU))}px solid ${c}`; }
                const geom = kid(spPr, "prstGeom")?.getAttribute("prst");
                if (geom === "ellipse") div.style.borderRadius = "50%";
                else if (geom === "roundRect") div.style.borderRadius = Math.min(w, h) * 0.16 + "px";
            }
            const tx = kid(node, "txBody", PN);
            if (tx && [...tx.getElementsByTagNameNS(AN, "t")].length || ph) renderText(S, shp, tx, ctx, lph, mph);
        } else if (ln === "pic") {
            const blip = deep(node, "blip");
            const r = blip && S.rels.map[blip.getAttributeNS(RN, "embed") || blip.getAttribute("r:embed")];
            const src = r && dataUrl(r.target);
            if (src) div.appendChild(el("img", { src, alt: "" }));
            else { div.classList.add("ps-other"); div.textContent = s("pptx_other"); }
        } else {
            const tbl = deep(node, "tbl");
            if (tbl) {
                const t = el("table", { style: { width: "100%", height: "100%", borderCollapse: "collapse", fontSize: "14px" } });
                for (const tr of kids(tbl, "tr")) t.appendChild(el("tr", {}, kids(tr, "tc").map((tc) => el("td", { style: { border: "1px solid #9AA3B8", padding: "4px 6px" } }, [...tc.getElementsByTagNameNS(AN, "t")].map((x) => x.textContent).join(" ")))));
                div.appendChild(t);
                div.title = s("pptx_other");
            } else { div.classList.add("ps-other"); div.textContent = s("pptx_other"); }
        }
        div.addEventListener("pointerdown", () => select(shp));
        if (!shp.grouped && ln !== "graphicFrame") {
            const handle = el("span", { class: "pe-handle", title: s("ed_move") }, "✥");
            const resize = el("span", { class: "pe-resize" });
            div.append(handle, resize);
            draggable(div, { handle, resize, scale: () => k, keepRatio: ln === "pic", onEnd: () => { shp.moved = true; changed(); } });
        }
        S.el.appendChild(div);
        S.shapes.push(shp);
        return shp;
    }

    function renderText(S, shp, tx, ctx, lph, mph) {
        const type = shp.ph?.type || "";
        const isTitle = /title/i.test(type);
        const styleRoot = ctx.txStyles ? kid(ctx.txStyles, isTitle ? "titleStyle" : shp.ph ? "bodyStyle" : "otherStyle", PN) : null;
        const lstOf = (sp) => sp && deep(kid(sp, "txBody", PN), "lstStyle");
        const body = tx ? kid(tx, "bodyPr") : deep(lph, "bodyPr") || deep(mph, "bodyPr");
        const scale = (() => { const a = body && kid(body, "normAutofit"); return a && a.getAttribute("fontScale") ? +a.getAttribute("fontScale") / 100000 : 1; })();
        const anchor = body?.getAttribute("anchor") || (deep(lph, "bodyPr")?.getAttribute("anchor")) || (isTitle ? "ctr" : "t");
        const ins = (n, d) => (body && body.getAttribute(n) != null ? +body.getAttribute(n) / EMU : d);
        const t = el("div", { class: "ps-text", contenteditable: "true", spellcheck: "true", style: {
            justifyContent: anchor === "ctr" ? "center" : anchor === "b" ? "flex-end" : "flex-start",
            padding: `${ins("tIns", 4.8)}px ${ins("rIns", 9.6)}px ${ins("bIns", 4.8)}px ${ins("lIns", 9.6)}px`,
        } });
        const paras = tx ? kids(tx, "p") : [];
        const html = [];
        for (const p of paras) {
            const pPr = kid(p, "pPr");
            const lvl = +(pPr?.getAttribute("lvl") || 0);
            const d = { ...lvlDefaults(styleRoot, lvl), ...Object.fromEntries(Object.entries(lvlDefaults(lstOf(mph), lvl)).filter(([, v]) => v != null)), ...Object.fromEntries(Object.entries(lvlDefaults(lstOf(lph), lvl)).filter(([, v]) => v != null)), ...Object.fromEntries(Object.entries(lvlDefaults(tx && kid(tx, "lstStyle"), lvl)).filter(([, v]) => v != null)) };
            const algn = pPr?.getAttribute("algn") || d.algn || "l";
            const bullet = (shp.ph && !isTitle && /body|obj/.test(type || "body") && d.bullet !== false && !(pPr && kid(pPr, "buNone")) && !d.noBullet) || (pPr && (kid(pPr, "buChar") || kid(pPr, "buAutoNum")));
            let inner = "", firstCss = "";
            for (const r of p.children) {
                if (r.localName === "br") { inner += "<br>"; continue; }
                if (r.localName !== "r" && r.localName !== "fld") continue;
                const rPr = kid(r, "rPr");
                const text = kid(r, "t")?.textContent || "";
                const size = ((rPr?.getAttribute("sz") ? +rPr.getAttribute("sz") / 100 : d.size || (isTitle ? 44 : shp.ph ? 28 - lvl * 4 : 18)) * scale);
                const bold = rPr?.getAttribute("b") === "1" || (rPr?.getAttribute("b") == null && d.bold);
                const css = [`font-size:${size}pt`, `font-family:'${deep(rPr, "latin")?.getAttribute("typeface")?.replace(/^\+mj.*/, fonts.major).replace(/^\+mn.*/, fonts.minor) || d.font?.replace(/^\+mj.*/, fonts.major).replace(/^\+mn.*/, fonts.minor) || (isTitle ? fonts.major : fonts.minor)}'`,
                    `color:${color(kid(rPr, "solidFill")) || d.color || "#" + (scheme.dk1 || "000000")}`];
                if (bold) css.push("font-weight:700");
                if (rPr?.getAttribute("i") === "1") css.push("font-style:italic");
                if (rPr?.getAttribute("u") && rPr.getAttribute("u") !== "none") css.push("text-decoration:underline");
                if (!firstCss) firstCss = css.slice(0, 3).join(";");
                inner += `<span style="${css.join(";")}">${esc(text)}</span>`;
            }
            if (!inner) {
                const end = kid(p, "endParaRPr");
                const size = ((end?.getAttribute("sz") ? +end.getAttribute("sz") / 100 : d.size || (isTitle ? 44 : 18)) * scale);
                inner = `<span style="font-size:${size}pt"><br></span>`;
            }
            const ta = algn === "ctr" ? "center" : algn === "r" ? "right" : algn === "just" ? "justify" : "left";
            html.push(`<p style="text-align:${ta};line-height:1.12;${bullet ? `padding-left:${18 + lvl * 24}px;text-indent:-14px;` : lvl ? `padding-left:${lvl * 24}px;` : ""}">${bullet ? `<span class="ps-bu" contenteditable="false" style="${firstCss}">•&nbsp;</span>` : ""}${inner}</p>`);
        }
        t.innerHTML = html.join("") || `<p style="line-height:1.12"><span style="font-size:${isTitle ? 44 : 18}pt;color:#999"><br></span></p>`;
        t.addEventListener("input", () => { shp.dirty = true; changed(); });
        t.addEventListener("focus", () => select(shp));
        shp.text = t;
        shp.node.appendChild(t);
    }

    function select(shp) {
        sh.screen.querySelectorAll(".pe-sel").forEach((x) => x.classList.remove("pe-sel"));
        selected = shp;
        if (shp) shp.node.classList.add("pe-sel");
    }

    // ---------- Échelle
    const fit = () => {
        k = Math.min(1, (sh.stage.clientWidth - 24) / W);
        for (const S of slides) { S.el.style.transform = `scale(${k})`; S.box.style.width = W * k + "px"; S.box.style.height = H * k + "px"; }
    };
    const visible = () => { const top = sh.stage.getBoundingClientRect().top + 60; return slides.find((S) => S.box.getBoundingClientRect().bottom > top) || slides[0]; };

    // ---------- Ajouts
    function addText(S, st = {}) {
        const id = ++idSeq;
        const div = el("div", { class: "ps-shape", style: { left: (st.x ?? W * 0.25) + "px", top: (st.y ?? H * 0.4) + "px", width: (st.w ?? W * 0.5) + "px", height: (st.h ?? 60) + "px" } });
        const shp = { node: div, xml: null, kind: "addText", dirty: true, moved: true, key: "a" + id, slide: S.i };
        const t = el("div", { class: "ps-text", contenteditable: "true", style: { padding: "4.8px 9.6px" } });
        t.innerHTML = st.html || `<p style="text-align:left;line-height:1.12"><span style="font-size:24pt;color:#${scheme.dk1 || "000000"};font-family:'${fonts.minor}'">${esc(s("pdf_new_text"))}</span></p>`;
        t.addEventListener("input", changed);
        shp.text = t;
        const handle = el("span", { class: "pe-handle" }, "✥"), resize = el("span", { class: "pe-resize" });
        div.append(t, handle, resize);
        div.addEventListener("pointerdown", () => select(shp));
        draggable(div, { handle, resize, scale: () => k, onEnd: changed });
        S.el.appendChild(div); S.shapes.push(shp);
        return shp;
    }
    function addImage(S, st) {
        const id = ++idSeq;
        const div = el("div", { class: "ps-shape", style: { left: st.x + "px", top: st.y + "px", width: st.w + "px", height: st.h + "px" } }, el("img", { src: st.src, alt: "" }));
        const shp = { node: div, xml: null, kind: "addImage", src: st.src, key: "a" + id, slide: S.i };
        const handle = el("span", { class: "pe-handle" }, "✥"), resize = el("span", { class: "pe-resize" });
        div.append(handle, resize);
        div.addEventListener("pointerdown", () => select(shp));
        draggable(div, { handle, resize, scale: () => k, keepRatio: true, onEnd: changed });
        S.el.appendChild(div); S.shapes.push(shp);
        return shp;
    }
    const imgInput = el("input", { type: "file", accept: "image/*", hidden: true, onChange: async (e) => {
        const f = e.target.files[0]; e.target.value = "";
        if (!f) return;
        const src = await shrink(f, 1600);
        const im = new Image(); im.src = src; await im.decode().catch(() => {});
        const w = Math.min(W * 0.45, im.naturalWidth || 400), h = w * ((im.naturalHeight || 1) / (im.naturalWidth || 1));
        select(addImage(visible(), { x: (W - w) / 2, y: (H - h) / 2, w, h, src }));
        changed();
    } });
    function removeSelected() {
        if (!selected) { toast(s("pdf_pick_first")); return; }
        if (selected.grouped) { toast(s("pptx_group")); return; }
        selected.node.remove();
        selected.deleted = true;
        select(null);
        changed();
    }

    // ---------- État (sauvegarde automatique, annuler)
    const serialize = () => ({
        v: 1,
        shapes: slides.flatMap((S) => S.shapes.filter((x) => x.xml && (x.dirty || x.moved || x.deleted)).map((x) => ({ key: x.key, html: x.dirty && x.text ? x.text.innerHTML : null, deleted: !!x.deleted,
            box: x.moved ? { x: x.node.offsetLeft, y: x.node.offsetTop, w: x.node.offsetWidth, h: x.node.offsetHeight } : null }))),
        adds: slides.flatMap((S) => S.shapes.filter((x) => !x.xml && !x.deleted).map((x) => ({ slide: S.i, kind: x.kind, x: x.node.offsetLeft, y: x.node.offsetTop, w: x.node.offsetWidth, h: x.node.offsetHeight, html: x.text ? x.text.innerHTML : null, src: x.src || null }))),
    });
    const original = new Map();
    for (const S of slides) for (const x of S.shapes) original.set(x.key, { html: x.text ? x.text.innerHTML : null, style: x.node.getAttribute("style") });
    function apply(st) {
        for (const S of slides) {
            S.shapes = S.shapes.filter((x) => { if (!x.xml) { x.node.remove(); return false; } return true; });
            for (const x of S.shapes) {
                const o = original.get(x.key);
                x.dirty = false; x.moved = false; x.deleted = false;
                x.node.setAttribute("style", o.style);
                if (x.text) x.text.innerHTML = o.html;
                if (!x.node.isConnected) S.el.appendChild(x.node);
            }
        }
        const byKey = new Map(slides.flatMap((S) => S.shapes.map((x) => [x.key, x])));
        for (const e of st.shapes || []) {
            const x = byKey.get(e.key); if (!x) continue;
            if (e.deleted) { x.deleted = true; x.node.remove(); continue; }
            if (e.html != null && x.text) { x.text.innerHTML = e.html; x.dirty = true; }
            if (e.box) { Object.assign(x.node.style, { left: e.box.x + "px", top: e.box.y + "px", width: e.box.w + "px", height: e.box.h + "px" }); x.moved = true; }
        }
        for (const a of st.adds || []) { const S = slides[a.slide]; if (!S) continue; if (a.kind === "addText") addText(S, a); else addImage(S, a); }
    }
    const past = [], future = [];
    let last = "", timer = 0, snapT = 0;
    const snap = () => { const now = JSON.stringify(serialize()); if (now !== last) { past.push(last); if (past.length > 40) past.shift(); future.length = 0; last = now; } };
    function changed() { clearTimeout(snapT); snapT = setTimeout(snap, 500); clearTimeout(timer); timer = setTimeout(flush, 700); }
    function flush() { clearTimeout(timer); opts.onChange && opts.onChange(serialize()); }
    const jump = (from, to) => { snap(); if (!from.length) return; to.push(last); last = from.pop(); apply(JSON.parse(last)); flush(); };

    const fmt = formatTools(sh, s, (ed) => { for (const S of slides) for (const x of S.shapes) if (x.text === ed) x.dirty = true; changed(); });
    sh.setTools([
        sh.btn("undo", s("ed_undo"), () => jump(past, future)), sh.btn("redo", s("ed_redo"), () => jump(future, past)), el("span", { class: "ed-sep" }),
        sh.btn("text", s("pdf_add_text"), () => { const x = addText(visible()); select(x); x.text.focus(); document.execCommand("selectAll"); changed(); }),
        sh.btn("image", s("ed_image"), () => imgInput.click()),
        sh.btn("del", s("pptx_delete"), removeSelected), el("span", { class: "ed-sep" }),
        ...fmt, imgInput,
    ]);

    // ---------- Enregistrer en PowerPoint : seules les parties modifiées sont réécrites
    const NSDECL = `xmlns:a="${AN}" xmlns:p="${PN}" xmlns:r="${RN}"`;
    const frag = (doc, xml) => { const d = new DOMParser().parseFromString(`<x ${NSDECL}>${xml}</x>`, "application/xml"); return [...d.documentElement.children].map((n) => doc.importNode(n, true)); };
    const cssHex = (c) => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c || ""); return m ? [m[1], m[2], m[3]].map((v) => (+v).toString(16).padStart(2, "0")).join("").toUpperCase() : "000000"; };
    function parasXml(t) {
        let out = "";
        for (const p of t.querySelectorAll(":scope > p, :scope > div")) {
            const algn = { center: "ctr", right: "r", justify: "just" }[p.style.textAlign] || "l";
            let runs = "";
            const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
            for (let n = w.nextNode(); n; n = w.nextNode()) {
                if (n.nodeType === 1) { if (n.tagName === "BR" && n.parentElement.childNodes.length > 1) runs += "<a:br/>"; continue; }
                if (n.parentElement.closest(".ps-bu")) continue;
                const text = n.nodeValue.replace(/\u00a0/g, " ");
                if (!text) continue;
                const cs = getComputedStyle(n.parentElement);
                const fam = cs.fontFamily.split(",")[0].replace(/["']/g, "").trim();
                runs += `<a:r><a:rPr lang="fr-FR" sz="${Math.round(parseFloat(cs.fontSize) * 0.75 * 100)}" b="${parseInt(cs.fontWeight, 10) >= 600 ? 1 : 0}" i="${cs.fontStyle === "italic" ? 1 : 0}"${/underline/.test(cs.textDecorationLine) ? ' u="sng"' : ""} dirty="0"><a:solidFill><a:srgbClr val="${cssHex(cs.color)}"/></a:solidFill>${fam ? `<a:latin typeface="${xesc(fam)}"/><a:cs typeface="${xesc(fam)}"/>` : ""}</a:rPr><a:t>${esc(text)}</a:t></a:r>`;
            }
            out += `<a:p><a:pPr algn="${algn}"/>${runs}</a:p>`;
        }
        return out || "<a:p/>";
    }
    const xfrmXml = (b) => `<a:xfrm><a:off x="${Math.round(b.x * EMU)}" y="${Math.round(b.y * EMU)}"/><a:ext cx="${Math.round(b.w * EMU)}" cy="${Math.round(b.h * EMU)}"/></a:xfrm>`;
    const boxOf = (node) => ({ x: node.offsetLeft, y: node.offsetTop, w: node.offsetWidth, h: node.offsetHeight });

    async function savePptx() {
        flush();
        const enc = new TextEncoder();
        const out = new Map(files);
        let ct = dec.decode(out.get("[Content_Types].xml"));
        let media = 0;
        for (const S of slides) {
            const touched = S.shapes.some((x) => x.dirty || x.moved || x.deleted || !x.xml);
            if (!touched) continue;
            const doc = S.doc.cloneNode(true);
            // retrouver les éléments correspondants dans la copie (même ordre de parcours)
            const map = new Map();
            const origList = S.shapes.filter((x) => x.xml).map((x) => x.xml);
            const all = (d) => [...deep(deep(d, "cSld", PN), "spTree", PN).getElementsByTagName("*")].filter((n) => ["sp", "pic", "graphicFrame", "cxnSp"].includes(n.localName) && n.namespaceURI === PN);
            const o = all(S.doc), c = all(doc);
            o.forEach((n, i) => map.set(n, c[i]));
            const tree = deep(deep(doc, "cSld", PN), "spTree", PN);
            let relsDoc = S.rels.doc;
            for (const x of S.shapes) {
                if (x.xml) {
                    const node = map.get(x.xml);
                    if (!node) continue;
                    if (x.deleted) { node.remove(); continue; }
                    if (x.dirty && x.text) {
                        let tx = kid(node, "txBody", PN);
                        if (!tx) { tx = frag(doc, '<p:txBody><a:bodyPr/><a:lstStyle/></p:txBody>')[0]; node.appendChild(tx); }
                        kids(tx, "p").forEach((p) => p.remove());
                        frag(doc, parasXml(x.text)).forEach((p) => tx.appendChild(p));
                    }
                    if (x.moved) {
                        let spPr = kid(node, "spPr", PN);
                        if (!spPr) { spPr = frag(doc, "<p:spPr/>")[0]; node.insertBefore(spPr, node.children[1] || null); }
                        const old = kid(spPr, "xfrm"); const nx = frag(doc, xfrmXml(boxOf(x.node)))[0];
                        if (old) { if (old.getAttribute("rot")) nx.setAttribute("rot", old.getAttribute("rot")); old.replaceWith(nx); } else spPr.insertBefore(nx, spPr.firstChild);
                    }
                } else if (!x.deleted) {
                    const id = ++idSeq;
                    if (x.kind === "addText") {
                        tree.appendChild(frag(doc, `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Texte ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xfrmXml(boxOf(x.node))}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" rtlCol="0"><a:spAutoFit/></a:bodyPr><a:lstStyle/>${parasXml(x.text)}</p:txBody></p:sp>`)[0]);
                    } else {
                        const m = /^data:image\/(png|jpe?g);base64,(.*)$/.exec(x.src);
                        if (!m) continue;
                        const ext = m[1] === "png" ? "png" : "jpeg";
                        const name = `ppt/media/fafio${Date.now().toString(36)}${++media}.${ext}`;
                        const bin = atob(m[2]); const data = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
                        out.set(name, data);
                        if (!new RegExp(`Extension="${ext}"`, "i").test(ct)) ct = ct.replace("<Default ", `<Default Extension="${ext}" ContentType="image/${ext}"/><Default `);
                        if (!relsDoc) relsDoc = new DOMParser().parseFromString('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>', "application/xml");
                        relsDoc = relsDoc.cloneNode(true);
                        const rid = "rIdF" + id;
                        const rel = relsDoc.createElementNS("http://schemas.openxmlformats.org/package/2006/relationships", "Relationship");
                        rel.setAttribute("Id", rid); rel.setAttribute("Type", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image"); rel.setAttribute("Target", "../media/" + name.split("/").pop());
                        relsDoc.documentElement.appendChild(rel);
                        tree.appendChild(frag(doc, `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Image ${id}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrmXml(boxOf(x.node))}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`)[0]);
                    }
                }
            }
            out.set(S.path, enc.encode(new XMLSerializer().serializeToString(doc)));
            if (relsDoc && relsDoc !== S.rels.doc) out.set(S.rels.path, enc.encode(new XMLSerializer().serializeToString(relsDoc)));
        }
        out.set("[Content_Types].xml", enc.encode(ct));
        const stored = new Uint8Array(await makeZip([...out].map(([name, data]) => ({ name, data }))).arrayBuffer());
        const blob = new Blob([await compressZip(stored)], { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" });
        await opts.onSave(blob, opts.name.replace(/\.pptx$/i, "") + ".pptx");
    }

    async function savePdf() {
        flush();
        select(null);
        const canv = [];
        for (const S of slides) {
            const pages = await paintPages(S.el, { w: W, h: H, top: 0, right: 0, bottom: 0, left: 0 }, { scale: Math.min(2, 1920 / W) });
            canv.push(pages[0]);
        }
        await opts.onSave(await pagesToPdf(canv, { w: W, h: H }), opts.name.replace(/\.pptx$/i, "") + ".pdf");
    }

    const ro = new ResizeObserver(fit);
    ro.observe(sh.stage);
    fit();
    if (opts.state) apply(opts.state);
    last = JSON.stringify(serialize());
    return { flush, destroy: () => ro.disconnect() };
}
