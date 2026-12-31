// Outils de fichiers : lire un .docx / .pptx (archives zip), ouvrir un PDF, écrire un Word fait d'images.
// Tout se passe sur l'appareil, même hors ligne.
import { makeZip } from "../export/zip.js";

// ---------------------------------------------------------------- Lecture d'une archive zip

async function inflate(data) {
    const ds = new DecompressionStream("deflate-raw");
    return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(ds)).arrayBuffer());
}

/** bytes → Map(nom → () => Promise<Uint8Array>) */
export function readZip(bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let e = bytes.length - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error("zip");
    const count = v.getUint16(e + 10, true);
    let p = v.getUint32(e + 16, true);
    const dec = new TextDecoder();
    const out = new Map();
    for (let i = 0; i < count && v.getUint32(p, true) === 0x02014b50; i++) {
        const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
        const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
        const local = v.getUint32(p + 42, true);
        const name = dec.decode(bytes.subarray(p + 46, p + 46 + nl));
        out.set(name, async () => {
            const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
            const raw = bytes.subarray(start, start + size);
            return method === 8 ? inflate(raw) : raw.slice();
        });
        p += 46 + nl + xl + cl;
    }
    return out;
}

const IMG_EXT = /\.(png|jpe?g|gif|bmp|webp|tiff?)$/i;

/** Images d'un Word ou d'un PowerPoint : [{ name, data, type }] */
export async function officeImages(bytes) {
    const zip = readZip(bytes);
    const list = [];
    for (const [name, get] of zip) {
        if (!/^(word|ppt|xl)\/media\//.test(name) || !IMG_EXT.test(name)) continue;
        const ext = name.split(".").pop().toLowerCase();
        list.push({ name: name.split("/").pop(), data: await get(), type: ext === "jpg" || ext === "jpeg" ? "image/jpeg" : "image/" + ext });
    }
    return list;
}

/** Texte d'un PowerPoint, diapo par diapo (pour que l'IA le reprenne). */
export async function pptxText(bytes) {
    const zip = readZip(bytes);
    const slides = [...zip.keys()].filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
        .sort((a, b) => parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0]));
    const dec = new TextDecoder();
    const parts = [];
    for (let i = 0; i < slides.length; i++) {
        const xml = dec.decode(await zip.get(slides[i])());
        const paras = xml.split(/<\/a:p>/).map((pp) => [...pp.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join("")).filter((t) => t.trim());
        if (paras.length) parts.push(`Diapo ${i + 1}\n` + paras.map(unxml).join("\n"));
    }
    return parts.join("\n\n");
}
const unxml = (t) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

// ---------------------------------------------------------------- PDF (pdf.js, chargé à la demande)

// pdf.js est fourni avec FAFIO (js/vendor) : fonctionne hors ligne, sur le site comme dans l'application
let pdfjs = null;
export async function lib() {
    if (!pdfjs) {
        pdfjs = await import("../vendor/pdf.min.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdf.worker.min.mjs", import.meta.url).href;
    }
    return pdfjs;
}

/** Chaque page d'un PDF en image (canvas), largeur ~1600 px. */
export async function pdfPages(bytes, onPage) {
    const L = await lib();
    const pdf = await L.getDocument({ data: bytes.slice() }).promise;
    const pages = [];
    for (let i = 1; i <= Math.min(pdf.numPages, 60); i++) {
        const page = await pdf.getPage(i);
        const v1 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: Math.min(3, 1600 / v1.width) });
        const cv = document.createElement("canvas");
        cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
        const c = cv.getContext("2d");
        c.fillStyle = "#fff"; c.fillRect(0, 0, cv.width, cv.height);
        await page.render({ canvasContext: c, viewport: vp }).promise;
        pages.push(cv);
        if (onPage) onPage(i, pdf.numPages);
    }
    return pages;
}

/** Images contenues dans un PDF (photos, logos…) : [canvas]. Vide si le PDF n'en a pas. */
export async function pdfImages(bytes) {
    const L = await lib();
    const pdf = await L.getDocument({ data: bytes.slice() }).promise;
    const out = [];
    const seen = new Set();
    for (let i = 1; i <= Math.min(pdf.numPages, 60); i++) {
        const page = await pdf.getPage(i);
        const ops = await page.getOperatorList();
        for (let k = 0; k < ops.fnArray.length; k++) {
            if (ops.fnArray[k] !== L.OPS.paintImageXObject) continue;
            const id = ops.argsArray[k][0];
            if (seen.has(id)) continue;
            seen.add(id);
            const img = await new Promise((res) => {
                const store = id.startsWith("g_") ? page.commonObjs : page.objs;
                try { store.get(id, res); } catch (e) { res(null); }
                setTimeout(() => res(null), 4000);
            });
            const cv = imageToCanvas(img);
            if (cv && cv.width >= 40 && cv.height >= 40) out.push(cv);
        }
    }
    return out;
}

function imageToCanvas(img) {
    if (!img) return null;
    const cv = document.createElement("canvas");
    if (img.bitmap) {
        cv.width = img.bitmap.width; cv.height = img.bitmap.height;
        cv.getContext("2d").drawImage(img.bitmap, 0, 0);
        return cv;
    }
    if (!img.data || !img.width) return null;
    cv.width = img.width; cv.height = img.height;
    const c = cv.getContext("2d");
    const id = c.createImageData(img.width, img.height);
    const n = img.width * img.height, d = img.data;
    if (d.length === n * 4) id.data.set(d);
    else if (d.length === n * 3) for (let i = 0; i < n; i++) { id.data[i * 4] = d[i * 3]; id.data[i * 4 + 1] = d[i * 3 + 1]; id.data[i * 4 + 2] = d[i * 3 + 2]; id.data[i * 4 + 3] = 255; }
    else return null;
    c.putImageData(id, 0, 0);
    return cv;
}

// ---------------------------------------------------------------- Écriture

export const jpegOf = (cv, q = 0.9) => new Promise((r) => cv.toBlob(r, "image/jpeg", q)).then((b) => b.arrayBuffer()).then((a) => new Uint8Array(a));

/** Document Word : une image par page, sur toute la largeur. pages : [canvas] */
export async function imagesToDocx(pages) {
    const enc = new TextEncoder();
    const EMU_W = 6840000; // ~19 cm utiles (marges de 1 cm)
    const files = [], rels = [], body = [];
    for (let i = 0; i < pages.length; i++) {
        const cv = pages[i];
        const w = EMU_W, hgt = Math.min(Math.round(EMU_W * cv.height / cv.width), 9900000);
        const ww = Math.round(hgt * cv.width / cv.height) < w ? Math.round(hgt * cv.width / cv.height) : w;
        files.push({ name: `word/media/image${i + 1}.jpeg`, data: await jpegOf(cv, 0.88) });
        rels.push(`<Relationship Id="rId${i + 10}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${i + 1}.jpeg"/>`);
        body.push(`<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r>${i ? '<w:br w:type="page"/>' : ""}<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${ww}" cy="${hgt}"/><wp:docPr id="${i + 1}" name="Page ${i + 1}"/>`
            + `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">`
            + `<pic:nvPicPr><pic:cNvPr id="${i + 1}" name="image${i + 1}.jpeg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId${i + 10}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
            + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${ww}" cy="${hgt}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`);
    }
    const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    const doc = head + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>'
        + body.join("") + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="567" w:right="567" w:bottom="567" w:left="567" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>';
    const all = [
        { name: "[Content_Types].xml", data: enc.encode(head + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>') },
        { name: "_rels/.rels", data: enc.encode(head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>') },
        { name: "word/_rels/document.xml.rels", data: enc.encode(head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + rels.join("") + "</Relationships>") },
        { name: "word/document.xml", data: enc.encode(doc) },
        ...files,
    ];
    return new Blob([await makeZip(all).arrayBuffer()], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}

/** Nom de base daté : Prefixe_2026-12-30_0215 */
export function stamp(prefix) {
    const d = new Date(), z = (n) => String(n).padStart(2, "0");
    return `${prefix}_${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}`;
}
