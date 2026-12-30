// Page de l'éditeur → Word (.docx). On lit la mise en forme telle que le navigateur l'affiche
// (police, taille, couleur, gras…), donc tout ce que la personne voit se retrouve dans Word.
import { makeZip } from "../export/zip.js";
import { compressZip } from "../util.js";

const BLOCK = new Set(["P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "PRE", "SECTION"]);
const x = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const px = (v) => parseFloat(v) || 0;
const twip = (p) => Math.round(p * 15);

function hex(c) {
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(c || "");
    if (!m || (m[4] !== undefined && parseFloat(m[4]) === 0)) return null;
    return [m[1], m[2], m[3]].map((n) => (+n).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** root : l'élément modifiable (dans la page, pour lire les styles calculés). page : { w, h, top, right, bottom, left } en px */
export async function htmlToDocx(root, page) {
    const media = [];
    const rels = [];
    const addImage = (src) => {
        const m = /^data:image\/(png|jpe?g|gif|bmp|webp);base64,(.*)$/i.exec(src || "");
        if (!m) return null;
        let ext = m[1].toLowerCase(); if (ext === "jpg") ext = "jpeg";
        const bin = atob(m[2]);
        const data = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
        const n = media.length + 1;
        media.push({ name: `word/media/image${n}.${ext}`, data });
        const id = "rIdImg" + n;
        rels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${n}.${ext}"/>`);
        return id;
    };
    let drawId = 1;
    const imageRun = (img) => {
        const id = addImage(img.src);
        if (!id) return "";
        const w = Math.max(1, Math.round((img.getBoundingClientRect().width / zoomOf(root)) * 9525));
        const h = Math.max(1, Math.round((img.getBoundingClientRect().height / zoomOf(root)) * 9525));
        const d = drawId++;
        return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${w}" cy="${h}"/><wp:docPr id="${d}" name="Image ${d}"/>`
            + `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">`
            + `<pic:nvPicPr><pic:cNvPr id="${d}" name="image${d}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
            + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    };

    /** Propriétés d'un morceau de texte, en remontant jusqu'au bloc (soulignement et fond ne s'héritent pas en CSS). */
    function rPr(el, block) {
        const cs = getComputedStyle(el);
        let underline = false, strike = false, bg = null, va = null;
        for (let e = el; e && e !== block.parentNode; e = e.parentElement) {
            const c = getComputedStyle(e);
            const line = c.textDecorationLine || c.textDecoration || "";
            if (/underline/.test(line)) underline = true;
            if (/line-through/.test(line)) strike = true;
            if (!bg && e !== block) bg = hex(c.backgroundColor);
            if (!va && (e.tagName === "SUP" || e.tagName === "SUB")) va = e.tagName === "SUP" ? "superscript" : "subscript";
            if (e === block) break;
        }
        const font = (cs.fontFamily.split(",")[0] || "").replace(/["']/g, "").trim();
        const size = Math.round(px(cs.fontSize) * 0.75 * 2 / (va ? 0.75 : 1)); // demi-points
        const color = hex(cs.color);
        return "<w:rPr>"
            + (font ? `<w:rFonts w:ascii="${x(font)}" w:hAnsi="${x(font)}" w:cs="${x(font)}" w:eastAsia="${x(font)}"/>` : "")
            + (parseInt(cs.fontWeight, 10) >= 600 ? "<w:b/><w:bCs/>" : "")
            + (cs.fontStyle === "italic" ? "<w:i/><w:iCs/>" : "")
            + (cs.textTransform === "uppercase" ? "<w:caps/>" : "")
            + (strike ? "<w:strike/>" : "")
            + (color && color !== "000000" ? `<w:color w:val="${color}"/>` : "")
            + `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`
            + (underline ? '<w:u w:val="single"/>' : "")
            + (bg ? `<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>` : "")
            + (va ? `<w:vertAlign w:val="${va}"/>` : "")
            + "</w:rPr>";
    }

    /** Contenu en ligne d'un bloc → runs Word */
    function runs(block) {
        let out = "";
        const walk = (node) => {
            for (const n of node.childNodes) {
                if (n.nodeType === 3) {
                    const t = n.nodeValue.replace(/[\n\r]+/g, " ");
                    if (!t) continue;
                    const parts = t.split("\u2003");
                    const pr = rPr(n.parentElement, block);
                    parts.forEach((p, i) => {
                        if (i) out += `<w:r>${pr}<w:tab/></w:r>`;
                        if (p) out += `<w:r>${pr}<w:t xml:space="preserve">${x(p)}</w:t></w:r>`;
                    });
                } else if (n.nodeType === 1) {
                    if (n.tagName === "BR") out += "<w:r><w:br/></w:r>";
                    else if (n.tagName === "IMG") out += imageRun(n);
                    else if (n.tagName === "HR") out += '<w:r><w:br w:type="page"/></w:r>';
                    else if (!BLOCK.has(n.tagName) && n.tagName !== "TABLE" && n.tagName !== "UL" && n.tagName !== "OL") walk(n);
                }
            }
        };
        walk(block);
        return out;
    }

    function pPr(block, extra = "") {
        const cs = getComputedStyle(block);
        const z = 1;
        const al = cs.textAlign;
        const jc = al === "center" ? "center" : al === "right" || al === "end" ? "right" : al === "justify" ? "both" : "left";
        const before = twip(px(cs.marginTop) / z), after = twip(px(cs.marginBottom) / z);
        const fs = px(cs.fontSize) || 16;
        const lh = cs.lineHeight === "normal" ? null : px(cs.lineHeight);
        const line = lh ? Math.round(lh / fs / 1.15 * 240) : null;
        const left = twip((px(cs.marginLeft) + px(cs.paddingLeft)) / z), right = twip((px(cs.marginRight) + px(cs.paddingRight)) / z);
        const ti = twip(px(cs.textIndent) / z);
        const heading = /^H([1-6])$/.exec(block.tagName);
        const bg = hex(cs.backgroundColor);
        return "<w:pPr>" + extra
            + (heading ? `<w:outlineLvl w:val="${heading[1] - 1}"/>` : "")
            + `<w:spacing w:before="${before}" w:after="${after}"${line ? ` w:line="${Math.max(120, line)}" w:lineRule="auto"` : ""}/>`
            + (left || right || ti ? `<w:ind w:left="${left}" w:right="${right}"${ti > 0 ? ` w:firstLine="${ti}"` : ti < 0 ? ` w:hanging="${-ti}"` : ""}/>` : "")
            + (bg ? `<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>` : "")
            + `<w:jc w:val="${jc}"/></w:pPr>`;
    }

    function blocks(container) {
        let out = "";
        let inline = null; // texte « libre » à envelopper dans un paragraphe
        const flush = () => {
            if (!inline) return;
            const span = document.createElement("span");
            inline.forEach((n) => span.appendChild(n.cloneNode(true)));
            container.appendChild(span); // le temps de lire les styles
            const r = runs(span);
            span.remove();
            out += `<w:p>${pPr(container)}${r}</w:p>`;
            inline = null;
        };
        for (const n of container.childNodes) {
            const tag = n.nodeType === 1 ? n.tagName : "";
            if (n.nodeType === 3 || (n.nodeType === 1 && !BLOCK.has(tag) && !["TABLE", "UL", "OL", "HR"].includes(tag))) {
                if (n.nodeType === 3 && !n.nodeValue.trim() && !inline) continue;
                (inline = inline || []).push(n);
                continue;
            }
            flush();
            if (tag === "HR") out += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
            else if (tag === "UL" || tag === "OL") out += list(n, 0);
            else if (tag === "TABLE") out += table(n);
            else if (BLOCK.has(tag)) {
                if ([...n.children].some((c) => BLOCK.has(c.tagName) || c.tagName === "TABLE" || c.tagName === "UL" || c.tagName === "OL")) out += blocks(n);
                else out += `<w:p>${pPr(n)}${runs(n)}</w:p>`;
            }
        }
        flush();
        return out;
    }

    function list(el, lvl) {
        let out = "";
        const num = el.tagName === "OL" ? 2 : 1;
        for (const li of el.children) {
            if (li.tagName !== "LI") continue;
            const level = Math.min(8, lvl + Math.round(px(li.style.marginLeft) / 24));
            out += `<w:p>${pPr(li, `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${num}"/></w:numPr>`).replace(/<w:ind [^>]*\/>/, "")}${runs(li)}</w:p>`;
            for (const sub of li.children) if (sub.tagName === "UL" || sub.tagName === "OL") out += list(sub, lvl + 1);
        }
        return out;
    }

    function table(t) {
        const rows = [...t.rows];
        const cols = Math.max(1, ...rows.map((r) => [...r.cells].reduce((s, c) => s + (c.colSpan || 1), 0)));
        const width = t.getBoundingClientRect().width / zoomOf(root);
        const first = rows[0] ? [...rows[0].cells] : [];
        const grid = first.length === cols ? first.map((c) => twip(c.getBoundingClientRect().width / zoomOf(root))) : Array(cols).fill(twip(width / cols));
        let out = '<w:tbl><w:tblPr><w:tblW w:w="' + twip(width) + '" w:type="dxa"/><w:tblBorders>'
            + ["top", "left", "bottom", "right", "insideH", "insideV"].map((b) => `<w:${b} w:val="nil"/>`).join("")
            + '</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>'
            + grid.map((g) => `<w:gridCol w:w="${g}"/>`).join("") + "</w:tblGrid>";
        for (const r of rows) {
            out += "<w:tr>";
            for (const c of r.cells) {
                const ccs = getComputedStyle(c);
                const bg = hex(ccs.backgroundColor);
                const borders = ["Top", "Left", "Bottom", "Right"].map((sd) => {
                    const st = ccs["border" + sd + "Style"], w = px(ccs["border" + sd + "Width"]);
                    if (st === "none" || st === "hidden" || !w) return `<w:${sd.toLowerCase()} w:val="nil"/>`;
                    const val = st === "double" ? "double" : st === "dotted" ? "dotted" : st === "dashed" ? "dashed" : "single";
                    return `<w:${sd.toLowerCase()} w:val="${val}" w:sz="${Math.max(2, Math.round(w / 1.333 * 8))}" w:space="0" w:color="${hex(ccs["border" + sd + "Color"]) || "000000"}"/>`;
                }).join("");
                let inner = blocks(c);
                if (!inner) inner = "<w:p/>";
                out += `<w:tc><w:tcPr><w:tcW w:w="${twip(c.getBoundingClientRect().width / zoomOf(root))}" w:type="dxa"/><w:tcBorders>${borders}</w:tcBorders>${c.colSpan > 1 ? `<w:gridSpan w:val="${c.colSpan}"/>` : ""}${bg ? `<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>` : ""}</w:tcPr>${inner}</w:tc>`;
            }
            out += "</w:tr>";
        }
        return out + "</w:tbl><w:p/>";
    }

    const body = blocks(root);
    const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';
    const sect = `<w:sectPr><w:pgSz w:w="${twip(page.w)}" w:h="${twip(page.h)}"${page.w > page.h ? ' w:orient="landscape"' : ""}/><w:pgMar w:top="${twip(page.top)}" w:right="${twip(page.right)}" w:bottom="${twip(page.bottom)}" w:left="${twip(page.left)}" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>`;
    const doc = `${head}<w:document ${ns}><w:body>${body}${sect}</w:body></w:document>`;
    const lvls = (fmt) => Array.from({ length: 9 }, (_, l) => `<w:lvl w:ilvl="${l}"><w:start w:val="1"/><w:numFmt w:val="${fmt === "bullet" ? "bullet" : l % 3 === 1 ? "lowerLetter" : l % 3 === 2 ? "lowerRoman" : "decimal"}"/><w:lvlText w:val="${fmt === "bullet" ? ["•", "◦", "▪"][l % 3] : `%${l + 1}.`}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 + l * 360}" w:hanging="360"/></w:pPr></w:lvl>`).join("");
    const numbering = `${head}<w:numbering ${ns}><w:abstractNum w:abstractNumId="0">${lvls("bullet")}</w:abstractNum><w:abstractNum w:abstractNumId="1">${lvls("decimal")}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`;
    const cs = getComputedStyle(root);
    const defFont = x((cs.fontFamily.split(",")[0] || "Calibri").replace(/["']/g, "").trim());
    const styles = `${head}<w:styles ${ns}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${defFont}" w:hAnsi="${defFont}" w:cs="${defFont}"/><w:sz w:val="22"/><w:lang w:val="fr-FR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;
    const enc = new TextEncoder();
    const exts = [...new Set(media.map((m) => m.name.split(".").pop()))];
    const files = [
        { name: "[Content_Types].xml", data: enc.encode(head + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
            + exts.map((e) => `<Default Extension="${e}" ContentType="image/${e}"/>`).join("")
            + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>') },
        { name: "_rels/.rels", data: enc.encode(head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>') },
        { name: "word/_rels/document.xml.rels", data: enc.encode(head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdNum" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' + rels.join("") + "</Relationships>") },
        { name: "word/document.xml", data: enc.encode(doc) },
        { name: "word/styles.xml", data: enc.encode(styles) },
        { name: "word/numbering.xml", data: enc.encode(numbering) },
        ...media,
    ];
    const stored = new Uint8Array(await makeZip(files).arrayBuffer());
    return new Blob([await compressZip(stored)], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}

/** Zoom d'affichage de la page (CSS zoom), pour retrouver les tailles réelles. */
export function zoomOf(el) {
    const z = parseFloat(getComputedStyle(el.closest(".ed-sheet") || el).zoom || "1");
    // Chrome récent renvoie déjà des dimensions « réelles » avec zoom ; on compare à la largeur CSS
    const sheet = el.closest(".ed-sheet");
    if (sheet) {
        const r = sheet.getBoundingClientRect().width, w = sheet.offsetWidth;
        if (w && r) return r / w;
    }
    return z || 1;
}
