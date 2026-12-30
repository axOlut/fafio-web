// Page de l'éditeur → images de pages → PDF. Les positions viennent de la mise en page du navigateur :
// le PDF est exactement ce qu'on voit à l'écran, découpé en pages sans couper de ligne.

const px = (v) => parseFloat(v) || 0;
const clear = (c) => !c || c === "transparent" || /rgba\([^)]*,\s*0\)$/.test(c);

/** root : élément modifiable ; page : { w, h, top, right, bottom, left } (px). → [canvas] */
export async function paintPages(root, page, { scale = 2, mark = null } = {}) {
    const sheet = root.closest(".ed-sheet") || root;
    const sr = sheet.getBoundingClientRect();
    const k = sr.width / (sheet.offsetWidth || sr.width) || 1;
    const rel = (r) => ({ x: (r.left - sr.left) / k, y: (r.top - sr.top) / k, w: r.width / k, h: r.height / k });
    const top0 = page.top;
    const items = [];  // { y, h, draw(ctx, dy) }
    const breaks = []; // sauts de page forcés (y)
    const lines = [];  // [y, h] des lignes de texte, pour ne pas les couper

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n = walker.currentNode; n; n = walker.nextNode()) {
        if (n.nodeType === 3) {
            const el = n.parentElement;
            if (!el || !n.nodeValue.trim()) continue;
            const cs = getComputedStyle(el);
            if (cs.visibility === "hidden" || cs.display === "none") continue;
            let deco = "", bg = null;
            for (let e = el; e && e !== root.parentElement; e = e.parentElement) {
                const c = getComputedStyle(e);
                const l = c.textDecorationLine || "";
                if (/underline/.test(l) && !deco.includes("u")) deco += "u";
                if (/line-through/.test(l) && !deco.includes("s")) deco += "s";
                if (e === root) break;
            }
            const font = `${cs.fontStyle} ${cs.fontWeight} ${px(cs.fontSize)}px ${cs.fontFamily}`;
            const color = cs.color, upper = cs.textTransform === "uppercase";
            const re = /\S+/g;
            let m;
            while ((m = re.exec(n.nodeValue))) {
                const range = document.createRange();
                range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
                const rects = [...range.getClientRects()].filter((r) => r.width > 0);
                if (!rects.length) continue;
                const r = rel(rects[0]);
                const txt = upper ? m[0].toUpperCase() : m[0];
                lines.push([r.y, r.h]);
                items.push({ y: r.y, h: r.h, draw(c, dy) {
                    c.font = font; c.fillStyle = color; c.textBaseline = "alphabetic";
                    const mt = c.measureText(txt);
                    const asc = mt.fontBoundingBoxAscent ?? px(cs.fontSize) * 0.8, desc = mt.fontBoundingBoxDescent ?? px(cs.fontSize) * 0.2;
                    const base = r.y + dy + (r.h - (asc + desc)) / 2 + asc;
                    // Largeur imposée : le mot occupe exactement sa place à l'écran
                    const sx = mt.width ? Math.min(1.15, Math.max(0.85, r.w / mt.width)) : 1;
                    c.save(); c.translate(r.x, base); c.scale(sx, 1); c.fillText(txt, 0, 0); c.restore();
                    if (deco) {
                        const t = Math.max(1, px(cs.fontSize) / 16);
                        c.fillStyle = color;
                        if (deco.includes("u")) c.fillRect(r.x, base + t * 1.5, r.w, t);
                        if (deco.includes("s")) c.fillRect(r.x, base - px(cs.fontSize) * 0.3, r.w, t);
                    }
                } });
            }
            continue;
        }
        const el = n;
        if (el === root) continue;
        const cs = getComputedStyle(el);
        if (cs.display === "none") continue;
        if (el.tagName === "HR" && el.classList.contains("pb")) { breaks.push(rel(el.getBoundingClientRect()).y); continue; }
        // Fonds (surlignage, cellules, paragraphes)
        if (!clear(cs.backgroundColor)) {
            for (const rr of (cs.display === "inline" ? [...el.getClientRects()] : [el.getBoundingClientRect()])) {
                const r = rel(rr);
                const col = cs.backgroundColor;
                items.unshift({ y: r.y, h: r.h, bg: true, draw(c, dy) { c.fillStyle = col; c.fillRect(r.x, r.y + dy, r.w, r.h); } });
            }
        }
        // Bordures (tableaux, cadres)
        const bw = ["Top", "Right", "Bottom", "Left"].map((s) => (cs["border" + s + "Style"] !== "none" ? px(cs["border" + s + "Width"]) : 0));
        if (bw.some(Boolean) && cs.display !== "inline") {
            const r = rel(el.getBoundingClientRect());
            const cols = ["Top", "Right", "Bottom", "Left"].map((s) => cs["border" + s + "Color"]);
            items.push({ y: r.y, h: r.h, box: true, draw(c, dy) {
                const y = r.y + dy;
                if (bw[0]) { c.fillStyle = cols[0]; c.fillRect(r.x, y, r.w, bw[0]); }
                if (bw[2]) { c.fillStyle = cols[2]; c.fillRect(r.x, y + r.h - bw[2], r.w, bw[2]); }
                if (bw[3]) { c.fillStyle = cols[3]; c.fillRect(r.x, y, bw[3], r.h); }
                if (bw[1]) { c.fillStyle = cols[1]; c.fillRect(r.x + r.w - bw[1], y, bw[1], r.h); }
            } });
        }
        if (el.tagName === "IMG" && el.complete && el.naturalWidth) {
            const r = rel(el.getBoundingClientRect());
            lines.push([r.y, r.h]);
            items.push({ y: r.y, h: r.h, draw(c, dy) { c.drawImage(el, r.x, r.y + dy, r.w, r.h); } });
        }
        // Puces et numéros de listes
        if (el.tagName === "LI") {
            const list = el.parentElement;
            const idx = [...list.children].filter((c) => c.tagName === "LI").indexOf(el) + 1;
            const marker = list.tagName === "OL" ? idx + "." : "•";
            const first = document.createRange();
            first.selectNodeContents(el);
            const fr = [...first.getClientRects()][0] || el.getBoundingClientRect();
            const r = rel(fr), lr = rel(el.getBoundingClientRect());
            const font = `${cs.fontWeight} ${px(cs.fontSize)}px ${cs.fontFamily}`, color = cs.color;
            items.push({ y: r.y, h: r.h, draw(c, dy) {
                c.font = font; c.fillStyle = color; c.textAlign = "right";
                c.fillText(marker, lr.x - 8, r.y + dy + r.h * 0.78);
                c.textAlign = "left";
            } });
        }
    }

    // Découpage en pages
    const contentH = Math.max(1, page.h - page.top - page.bottom);
    const total = Math.max(...items.map((i) => i.y + i.h), top0 + 1) - top0;
    const cuts = [];
    let start = 0;
    const forced = breaks.map((b) => b - top0).sort((a, b) => a - b);
    while (start < total - 1) {
        let end = start + contentH;
        const f = forced.find((b) => b > start + 1 && b < end);
        if (f !== undefined) end = f;
        else for (const [y, h] of lines) { const ly = y - top0; if (ly < end && ly + h > end && ly > start) end = Math.min(end, ly); }
        if (end <= start + 1) end = start + contentH;
        cuts.push([start, end]);
        start = end;
        while (forced.length && forced[0] <= start + 1) forced.shift();
    }
    if (!cuts.length) cuts.push([0, contentH]);

    const pages = [];
    for (const [a, b] of cuts) {
        const cv = document.createElement("canvas");
        cv.width = Math.round(page.w * scale); cv.height = Math.round(page.h * scale);
        const c = cv.getContext("2d");
        c.scale(scale, scale);
        c.fillStyle = "#fff"; c.fillRect(0, 0, page.w, page.h);
        c.save();
        c.beginPath(); c.rect(0, page.top - 14, page.w, b - a + 28); c.clip();
        const dy = -(a + top0) + page.top;
        for (const it of items) {
            const y = it.y - top0, mid = y + it.h / 2;
            if (y + it.h <= a || y >= b) continue;
            // Texte et images : sur la page où tombe leur milieu (une ligne n'est jamais coupée en deux)
            if (!it.bg && !it.box && (mid < a || mid >= b)) continue;
            it.draw(c, dy);
        }
        c.restore();
        if (mark) {
            c.font = "10px Arial, sans-serif"; c.fillStyle = "#9CA3AF"; c.textAlign = "center";
            c.fillText(mark, page.w / 2, page.h - Math.max(14, page.bottom / 2));
            c.textAlign = "left";
        }
        pages.push(cv);
    }
    return pages;
}

/** Pages (canvas) → PDF (une image JPEG par page). page en px CSS → points (×0,75). */
export async function pagesToPdf(pages, page) {
    const enc = new TextEncoder();
    const jpegs = await Promise.all(pages.map((cv) => new Promise((r) => cv.toBlob(r, "image/jpeg", 0.92)).then((b) => b.arrayBuffer()).then((a) => new Uint8Array(a))));
    const W = +(page.w * 0.75).toFixed(2), H = +(page.h * 0.75).toFixed(2);
    const parts = [], offsets = [];
    let len = 0;
    const push = (d) => { const b = typeof d === "string" ? enc.encode(d) : d; parts.push(b); len += b.length; };
    push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    const n = pages.length;
    // 1 catalogue, 2 pages, puis pour chaque page : page, contenu, image
    const obj = (id, body) => { offsets[id] = len; push(`${id} 0 obj\n`); for (const b of [].concat(body)) push(b); push("\nendobj\n"); };
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    obj(2, `<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`);
    jpegs.forEach((j, i) => {
        const p = 3 + i * 3;
        obj(p, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${p + 2} 0 R >> >> /Contents ${p + 1} 0 R >>`);
        const content = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
        obj(p + 1, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
        obj(p + 2, [`<< /Type /XObject /Subtype /Image /Width ${pages[i].width} /Height ${pages[i].height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${j.length} >>\nstream\n`, j, "\nendstream"]);
    });
    const count = 3 + n * 3;
    const xref = len;
    let t = `xref\n0 ${count}\n0000000000 65535 f \n`;
    for (let i = 1; i < count; i++) t += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
    push(t + `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
    return new Blob(parts, { type: "application/pdf" });
}
