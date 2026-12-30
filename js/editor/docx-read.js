// Lecture d'un Word (.docx) → page modifiable (HTML) qui garde police, taille, couleurs, gras/italique/souligné,
// alignement, retraits, interlignes, titres, listes, tableaux, images et sauts de page.
import { readZip } from "../file/convert.js";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const WP = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
const VML = "urn:schemas-microsoft-com:vml";

const kids = (el, name, ns = W) => (el ? [...el.childNodes].filter((n) => n.nodeType === 1 && n.localName === name && n.namespaceURI === ns) : []);
const kid = (el, name, ns = W) => kids(el, name, ns)[0] || null;
const att = (el, name, ns = W) => (el ? el.getAttributeNS(ns, name) || el.getAttribute("w:" + name) || null : null);
const on = (el) => { if (!el) return null; const v = att(el, "val"); return !(v === "0" || v === "false" || v === "none"); };
const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const tw = (v) => (v == null ? null : Math.round(parseInt(v, 10) / 15)); // twips → px (96 px/pouce)

const HIGHLIGHT = { yellow: "#FFFF00", green: "#00FF00", cyan: "#00FFFF", magenta: "#FF00FF", blue: "#0000FF", red: "#FF0000", darkBlue: "#000080", darkCyan: "#008080", darkGreen: "#008000", darkMagenta: "#800080", darkRed: "#800000", darkYellow: "#808000", darkGray: "#808080", lightGray: "#C0C0C0", black: "#000000", white: "#FFFFFF" };

/** Propriétés de caractère (w:rPr) → objet fusionnable */
function runProps(rPr, theme) {
    const p = {};
    if (!rPr) return p;
    const b = kid(rPr, "b"); if (b) p.bold = on(b);
    const i = kid(rPr, "i"); if (i) p.italic = on(i);
    const u = kid(rPr, "u"); if (u) p.underline = on(u);
    const st = kid(rPr, "strike"); if (st) p.strike = on(st);
    const sz = kid(rPr, "sz"); if (sz && att(sz, "val")) p.size = parseInt(att(sz, "val"), 10) / 2;
    const c = kid(rPr, "color"); if (c && att(c, "val") && att(c, "val") !== "auto") p.color = "#" + att(c, "val");
    const f = kid(rPr, "rFonts");
    if (f) { const fam = att(f, "ascii") || att(f, "hAnsi") || att(f, "cs"); if (fam) p.font = fam; else if (att(f, "asciiTheme")) p.font = /major/.test(att(f, "asciiTheme")) ? theme.major : theme.minor; }
    const hl = kid(rPr, "highlight"); if (hl && HIGHLIGHT[att(hl, "val")]) p.bg = HIGHLIGHT[att(hl, "val")];
    const shd = kid(rPr, "shd"); if (shd && att(shd, "fill") && /^[0-9A-F]{6}$/i.test(att(shd, "fill"))) p.bg = "#" + att(shd, "fill");
    const va = kid(rPr, "vertAlign"); if (va) p.va = att(va, "val");
    const caps = kid(rPr, "caps"); if (caps) p.caps = on(caps);
    return p;
}

/** Propriétés de paragraphe (w:pPr) */
function paraProps(pPr) {
    const p = {};
    if (!pPr) return p;
    const jc = kid(pPr, "jc");
    if (jc) { const v = att(jc, "val"); p.align = v === "center" ? "center" : v === "right" || v === "end" ? "right" : v === "both" || v === "distribute" ? "justify" : "left"; }
    const sp = kid(pPr, "spacing");
    if (sp) {
        if (att(sp, "before") != null) p.before = tw(att(sp, "before"));
        if (att(sp, "after") != null) p.after = tw(att(sp, "after"));
        const line = att(sp, "line"), rule = att(sp, "lineRule");
        if (line) p.line = rule === "exact" || rule === "atLeast" ? tw(line) + "px" : String(Math.round(parseInt(line, 10) / 240 * 100) / 100 * 1.15);
    }
    const ind = kid(pPr, "ind");
    if (ind) {
        const l = att(ind, "left") ?? att(ind, "start"); if (l != null) p.left = tw(l);
        const r = att(ind, "right") ?? att(ind, "end"); if (r != null) p.right = tw(r);
        if (att(ind, "firstLine") != null) p.first = tw(att(ind, "firstLine"));
        if (att(ind, "hanging") != null) p.first = -tw(att(ind, "hanging"));
    }
    const shd = kid(pPr, "shd"); if (shd && att(shd, "fill") && /^[0-9A-F]{6}$/i.test(att(shd, "fill"))) p.bg = "#" + att(shd, "fill");
    const ps = kid(pPr, "pStyle"); if (ps) p.style = att(ps, "val");
    const num = kid(pPr, "numPr");
    if (num) { const id = att(kid(num, "numId"), "val"), lvl = att(kid(num, "ilvl"), "val"); if (id && id !== "0") p.num = { id, lvl: parseInt(lvl || "0", 10) }; }
    if (kid(pPr, "pageBreakBefore") && on(kid(pPr, "pageBreakBefore"))) p.pageBreak = true;
    return p;
}

/** Bordures Word (w:tblBorders / w:tcBorders) → { top: "1px solid #000" | "" … } ; "" = sans bordure */
function bordersOf(el) {
    const out = {};
    if (!el) return out;
    for (const n of el.childNodes) {
        if (n.nodeType !== 1) continue;
        const name = { start: "left", end: "right" }[n.localName] || n.localName;
        const v = att(n, "val");
        if (!v) continue;
        if (v === "nil" || v === "none") { out[name] = ""; continue; }
        const w = Math.max(1, Math.round((parseInt(att(n, "sz") || "4", 10) / 8) * 1.333));
        const c = att(n, "color");
        out[name] = `${w}px ${v === "double" ? "double" : v === "dotted" ? "dotted" : v === "dashed" ? "dashed" : "solid"} ${c && c !== "auto" ? "#" + c : "#000"}`;
    }
    return out;
}

function styleCss(r) {
    const css = [];
    if (r.font) css.push(`font-family:'${r.font.replace(/'/g, "")}'`);
    if (r.size) css.push(`font-size:${r.size}pt`);
    if (r.bold) css.push("font-weight:700");
    if (r.italic) css.push("font-style:italic");
    const deco = [r.underline ? "underline" : "", r.strike ? "line-through" : ""].filter(Boolean).join(" ");
    if (deco) css.push("text-decoration:" + deco);
    if (r.color) css.push("color:" + r.color);
    if (r.bg) css.push("background-color:" + r.bg);
    if (r.caps) css.push("text-transform:uppercase");
    return css.join(";");
}

function paraCss(p) {
    const css = [];
    if (p.align && p.align !== "left") css.push("text-align:" + p.align);
    css.push(`margin:${p.before ?? 0}px ${p.right ?? 0}px ${p.after ?? 0}px ${p.left ?? 0}px`);
    if (p.first) css.push("text-indent:" + p.first + "px");
    if (p.line) css.push("line-height:" + p.line);
    if (p.bg) css.push("background-color:" + p.bg);
    return css.join(";");
}

/** Lit un .docx → { html, page: { w, h, top, right, bottom, left } (px), warnings } */
export async function docxToHtml(bytes) {
    const zip = readZip(bytes);
    const parse = async (name) => {
        const get = zip.get(name);
        if (!get) return null;
        return new DOMParser().parseFromString(new TextDecoder().decode(await get()), "application/xml");
    };
    const doc = await parse("word/document.xml");
    if (!doc) throw new Error("docx");
    const relsDoc = await parse("word/_rels/document.xml.rels");
    const rels = {};
    if (relsDoc) for (const r of relsDoc.getElementsByTagName("Relationship")) rels[r.getAttribute("Id")] = r.getAttribute("Target");

    // Polices du thème
    const theme = { major: "Calibri Light", minor: "Calibri" };
    const th = await parse("word/theme/theme1.xml");
    if (th) {
        const mj = th.getElementsByTagNameNS(A, "majorFont")[0], mn = th.getElementsByTagNameNS(A, "minorFont")[0];
        const lat = (e) => e && e.getElementsByTagNameNS(A, "latin")[0]?.getAttribute("typeface");
        theme.major = lat(mj) || theme.major; theme.minor = lat(mn) || theme.minor;
    }

    // Styles (avec héritage basedOn) et valeurs par défaut
    const styles = {};
    let defR = { font: theme.minor, size: 11 }, defP = {};
    const st = await parse("word/styles.xml");
    if (st) {
        const dd = st.getElementsByTagNameNS(W, "docDefaults")[0];
        if (dd) {
            defR = { ...defR, ...runProps(dd.getElementsByTagNameNS(W, "rPr")[0], theme) };
            defP = paraProps(dd.getElementsByTagNameNS(W, "pPr")[0]);
        }
        for (const s of st.getElementsByTagNameNS(W, "style")) {
            styles[att(s, "styleId")] = { type: att(s, "type"), based: att(kid(s, "basedOn"), "val"), name: att(kid(s, "name"), "val") || "", r: runProps(kid(s, "rPr"), theme), p: paraProps(kid(s, "pPr")), b: bordersOf(kid(kid(s, "tblPr"), "tblBorders")) };
        }
    }
    const styleChain = (id, seen = new Set()) => {
        const s = styles[id];
        if (!s || seen.has(id)) return { r: {}, p: {}, name: "" };
        seen.add(id);
        const b = s.based ? styleChain(s.based, seen) : { r: {}, p: {} };
        return { r: { ...b.r, ...s.r }, p: { ...b.p, ...s.p }, name: s.name || b.name || "" };
    };
    const normal = styleChain(Object.keys(styles).find((k) => styles[k].type === "paragraph" && /^normal$/i.test(styles[k].name)) || "Normal");

    // Listes : puce ou numéro selon numbering.xml
    const numFmt = {};
    const nb = await parse("word/numbering.xml");
    if (nb) {
        const abs = {};
        for (const a of nb.getElementsByTagNameNS(W, "abstractNum")) {
            abs[att(a, "abstractNumId")] = kids(a, "lvl").map((l) => att(kid(l, "numFmt"), "val") || "bullet");
        }
        for (const n of nb.getElementsByTagNameNS(W, "num")) numFmt[att(n, "numId")] = abs[att(kid(n, "abstractNumId"), "val")] || ["bullet"];
    }

    const images = {};
    const imageUrl = async (rid) => {
        if (images[rid] !== undefined) return images[rid];
        const target = rels[rid];
        if (!target) return (images[rid] = null);
        const path = target.startsWith("/") ? target.slice(1) : "word/" + target.replace(/^\.\//, "");
        const get = zip.get(path.replace(/[^/]+\/\.\.\//g, ""));
        if (!get) return (images[rid] = null);
        const ext = path.split(".").pop().toLowerCase();
        if (!/^(png|jpe?g|gif|bmp|webp)$/.test(ext)) return (images[rid] = null); // emf/wmf : non affichables
        const data = await get();
        let bin = "";
        for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode.apply(null, data.subarray(i, i + 0x8000));
        return (images[rid] = `data:image/${ext === "jpg" ? "jpeg" : ext};base64,${btoa(bin)}`);
    };

    let lost = 0;
    async function runsHtml(p, base) {
        let out = "";
        for (const n of p.childNodes) {
            if (n.nodeType !== 1) continue;
            const ln = n.localName;
            if (ln === "r") out += await runHtml(n, base);
            else if (ln === "hyperlink" || ln === "smartTag" || ln === "ins" || ln === "fldSimple" || ln === "customXml") out += await runsHtml(n, base);
            else if (ln === "sdt") out += await runsHtml(kid(n, "sdtContent") || n, base);
        }
        return out;
    }
    async function runHtml(r, base) {
        const cs = kid(kid(r, "rPr"), "rStyle");
        const props = { ...base, ...(cs ? styleChain(att(cs, "val")).r : {}), ...runProps(kid(r, "rPr"), theme) };
        let text = "";
        for (const c of r.childNodes) {
            if (c.nodeType !== 1) continue;
            const ln = c.localName;
            if (ln === "t") text += esc(c.textContent);
            else if (ln === "tab") text += "\u2003";
            else if (ln === "br") text += att(c, "type") === "page" ? '</span><hr class="pb"><span>' : "<br>";
            else if (ln === "noBreakHyphen") text += "‑";
            else if (ln === "drawing" || ln === "pict" || ln === "object") {
                const blip = c.getElementsByTagNameNS(A, "blip")[0];
                const vimg = c.getElementsByTagNameNS(VML, "imagedata")[0];
                const rid = blip ? blip.getAttributeNS(R, "embed") || blip.getAttribute("r:embed") : vimg ? vimg.getAttributeNS(R, "id") || vimg.getAttribute("r:id") : null;
                const ext = c.getElementsByTagNameNS(WP, "extent")[0];
                const url = rid ? await imageUrl(rid) : null;
                if (url) {
                    const w = ext ? Math.round(parseInt(ext.getAttribute("cx"), 10) / 9525) : null;
                    text += `<img src="${url}" alt=""${w ? ` style="width:${w}px"` : ""}>`;
                } else lost++;
            }
        }
        if (!text) return "";
        const tag = props.va === "superscript" ? "sup" : props.va === "subscript" ? "sub" : "span";
        return `<${tag} style="${styleCss(props)}">${text}</${tag}>`;
    }

    async function paraHtml(p) {
        const pPr = kid(p, "pPr");
        const own = paraProps(pPr);
        const chain = own.style ? styleChain(own.style) : normal;
        const props = { ...defP, ...normal.p, ...chain.p, ...own };
        const base = { ...defR, ...normal.r, ...chain.r, ...runProps(kid(pPr, "rPr"), theme) };
        let inner = await runsHtml(p, base);
        if (!inner.replace(/<[^>]+>/g, "").trim() && !/<img|<hr/.test(inner)) inner = `<span style="${styleCss(base)}"><br></span>`;
        const name = chain.name.toLowerCase();
        const tag = /^heading 1$|^title$/.test(name) ? "h1" : /^heading 2$/.test(name) ? "h2" : /^heading [3-9]$|^subtitle$/.test(name) ? "h3" : "p";
        const html = `<${tag} style="${paraCss(props)}">${inner}</${tag}>`;
        return { html: (props.pageBreak ? '<hr class="pb">' : "") + html, num: own.num || chain.p.num || null };
    }

    const styleBorders = (id, seen = new Set()) => {
        const s = styles[id];
        if (!s || seen.has(id)) return {};
        seen.add(id);
        return { ...(s.based ? styleBorders(s.based, seen) : {}), ...s.b };
    };
    async function tableHtml(t) {
        const tblPr = kid(t, "tblPr");
        const tb = { ...styleBorders(att(kid(tblPr, "tblStyle"), "val")), ...bordersOf(kid(tblPr, "tblBorders")) };
        const rows = kids(t, "tr");
        const grid = kids(kid(t, "tblGrid"), "gridCol").map((g) => tw(att(g, "w")));
        let out = `<table>${grid.length ? "<colgroup>" + grid.map((w) => `<col style="width:${w}px">`).join("") + "</colgroup>" : ""}<tbody>`;
        for (let ri = 0; ri < rows.length; ri++) {
            const tr = rows[ri];
            out += "<tr>";
            const cells = kids(tr, "tc");
            for (let ci = 0; ci < cells.length; ci++) {
                const tc = cells[ci];
                const pr = kid(tc, "tcPr");
                const own = bordersOf(kid(pr, "tcBorders"));
                const side = (name, outer, inner, first, lastOne) => own[name] ?? (first || lastOne ? tb[outer] : tb[inner] ?? tb[outer]);
                const bd = {
                    top: side("top", "top", "insideH", ri === 0, false), bottom: side("bottom", "bottom", "insideH", false, ri === rows.length - 1),
                    left: side("left", "left", "insideV", ci === 0, false), right: side("right", "right", "insideV", false, ci === cells.length - 1),
                };
                const bcss = Object.entries(bd).map(([k, v]) => `border-${k}:${v || "0"}`).join(";");
                const span = parseInt(att(kid(pr, "gridSpan"), "val") || "1", 10);
                const vm = kid(pr, "vMerge");
                if (vm && att(vm, "val") !== "restart") continue; // cellule fusionnée vers le haut
                const shd = kid(pr, "shd");
                const bg = shd && /^[0-9A-F]{6}$/i.test(att(shd, "fill") || "") ? `background-color:#${att(shd, "fill")}` : "";
                out += `<td${span > 1 ? ` colspan="${span}"` : ""} style="${bcss}${bg ? ";" + bg : ""}">${await blocksHtml(tc)}</td>`;
            }
            out += "</tr>";
        }
        return out + "</tbody></table>";
    }

    async function blocksHtml(container) {
        let out = "", list = null; // { tag, lvl }
        const closeList = () => { if (list) { out += `</${list.tag}>`; list = null; } };
        for (const n of container.childNodes) {
            if (n.nodeType !== 1) continue;
            if (n.localName === "p") {
                const { html, num } = await paraHtml(n);
                if (num) {
                    const fmt = (numFmt[num.id] || ["bullet"])[num.lvl] || "bullet";
                    const tag = fmt === "bullet" || fmt === "none" ? "ul" : "ol";
                    if (!list || list.tag !== tag) { closeList(); out += `<${tag}>`; list = { tag }; }
                    out += `<li style="margin-left:${num.lvl * 24}px">${html.replace(/^<(p|h[1-3]) style="[^"]*">/, "").replace(/<\/(p|h[1-3])>$/, "")}</li>`;
                } else { closeList(); out += html; }
            } else if (n.localName === "tbl") { closeList(); out += await tableHtml(n); }
            else if (n.localName === "sdt") { closeList(); out += await blocksHtml(kid(n, "sdtContent") || n); }
        }
        closeList();
        return out;
    }

    const body = doc.getElementsByTagNameNS(W, "body")[0];
    const html = await blocksHtml(body);
    const sect = [...body.getElementsByTagNameNS(W, "sectPr")].pop();
    const pg = kid(sect, "pgSz"), mar = kid(sect, "pgMar");
    const page = {
        w: tw(att(pg, "w")) || 794, h: tw(att(pg, "h")) || 1123,
        top: tw(att(mar, "top")) ?? 96, right: tw(att(mar, "right")) ?? 96, bottom: tw(att(mar, "bottom")) ?? 96, left: tw(att(mar, "left")) ?? 96,
    };
    const hasHeaders = sect && (kids(sect, "headerReference").length || kids(sect, "footerReference").length);
    return { html, page, font: defR.font, size: defR.size, lost, hasHeaders: !!hasHeaders };
}
