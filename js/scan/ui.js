// Écran « Scanner un document » : photo ou image → recadrage aux 4 coins → filtre → PDF, Word ou images JPG.
// Gratuit et entièrement sur l'appareil (fonctionne hors ligne).
import { loadImage, detectCorners, warp, rotate, applyFilter, FILTERS } from "./engine.js";
import { toPdf } from "../export/pdf.js";
import { imagesToDocx } from "../file/convert.js";

// Pages gardées le temps de la session (on peut aller voir un autre écran et revenir)
const state = { pages: [], filter: "document", format: "PDF" };

export function scanScreen(ui) {
    const { h, s, icon, topbar, toast, mount, go } = ui;
    const queue = [];
    let busy = false;

    const pick = (camera) => {
        const input = h("input", { type: "file", accept: "image/*", style: { display: "none" }, ...(camera ? { capture: "environment" } : { multiple: true }) });
        input.addEventListener("change", async () => {
            const files = [...(input.files || [])];
            input.remove();
            if (!files.length) return;
            queue.push(...files);
            next();
        });
        document.body.appendChild(input);
        input.click();
    };

    async function next() {
        const file = queue.shift();
        if (!file) return draw();
        let cv;
        try { cv = await loadImage(file); } catch (e) { toast(s("scan_bad_image")); return next(); }
        cropper(cv, detectCorners(cv), (q) => {
            if (q) state.pages.push(page(cv, q));
            next();
        });
    }

    function page(src, q) {
        const p = { src, q, turns: 0, base: null, view: null, filter: null };
        p.base = warp(src, q);
        return p;
    }

    const viewOf = (p) => {
        if (!p.view || p.filter !== state.filter) { p.view = applyFilter(p.base, state.filter); p.filter = state.filter; }
        return p.view;
    };

    // ---- Recadrage : 4 poignées à glisser du doigt
    function cropper(cv, q0, done) {
        const q = q0.map((p) => p.slice());
        // Largeur limitée pour que toute la photo tienne à l'écran (les coins restent alignés sur l'image)
        const view = h("div", { class: "crop-wrap", style: { maxWidth: `min(560px, calc(66vh * ${cv.width / cv.height}))` } });
        const img = h("canvas", { class: "crop-img" });
        img.width = cv.width; img.height = cv.height;
        img.getContext("2d").drawImage(cv, 0, 0);
        const NS = "http://www.w3.org/2000/svg";
        const svg = document.createElementNS(NS, "svg");
        svg.setAttribute("class", "crop-svg");
        svg.setAttribute("viewBox", `0 0 ${cv.width} ${cv.height}`);
        svg.setAttribute("preserveAspectRatio", "none");
        const shade = document.createElementNS(NS, "path");
        shade.setAttribute("class", "crop-shade");
        shade.setAttribute("fill-rule", "evenodd");
        const poly = document.createElementNS(NS, "polygon");
        poly.setAttribute("class", "crop-line");
        svg.append(shade, poly);
        const handles = q.map((_, i) => {
            const b = h("button", { class: "crop-handle", "aria-label": s("scan_corner", i + 1) });
            b.addEventListener("pointerdown", (e) => {
                e.preventDefault();
                b.setPointerCapture(e.pointerId);
                const r = img.getBoundingClientRect();
                const move = (ev) => {
                    q[i] = [Math.max(0, Math.min(cv.width, (ev.clientX - r.left) / r.width * cv.width)),
                        Math.max(0, Math.min(cv.height, (ev.clientY - r.top) / r.height * cv.height))];
                    place();
                };
                const up = () => { b.removeEventListener("pointermove", move); b.removeEventListener("pointerup", up); b.removeEventListener("pointercancel", up); b.classList.remove("on"); };
                b.classList.add("on");
                b.addEventListener("pointermove", move);
                b.addEventListener("pointerup", up);
                b.addEventListener("pointercancel", up);
            });
            return b;
        });
        function place() {
            const pts = q.map(([x, y]) => `${x},${y}`).join(" ");
            poly.setAttribute("points", pts);
            shade.setAttribute("d", `M0 0H${cv.width}V${cv.height}H0Z M${q.map(([x, y]) => `${x} ${y}`).join(" L")}Z`);
            handles.forEach((b, i) => { b.style.left = (q[i][0] / cv.width * 100) + "%"; b.style.top = (q[i][1] / cv.height * 100) + "%"; });
        }
        view.append(img, svg, ...handles);
        place();
        const full = () => { q.splice(0, 4, [0, 0], [cv.width, 0], [cv.width, cv.height], [0, cv.height]); place(); };
        const auto = () => { q.splice(0, 4, ...detectCorners(cv)); place(); };
        mount(h("div", { class: "screen" },
            topbar(s("scan_crop"), () => { queue.length = 0; done(null); }),
            h("div", { class: "scroll stack scan" },
                h("p", { class: "small muted" }, s("scan_crop_help")),
                view,
                h("div", { class: "chips" },
                    h("button", { class: "chip", onClick: auto }, s("scan_auto")),
                    h("button", { class: "chip", onClick: full }, s("scan_full"))),
                h("div", { class: "row" },
                    h("button", { class: "btn ghost", onClick: () => done(null) }, s("cancel")),
                    h("button", { class: "btn", onClick: async (e) => { e.target.disabled = true; await new Promise((r) => setTimeout(r, 30)); done(q); } }, icon("crop"), s("scan_use"))))));
    }

    // ---- Liste des pages, filtres et enregistrement
    function draw() {
        const P = state.pages;
        const add = h("div", { class: "row scan-add" },
            h("button", { class: "btn", onClick: () => pick(true) }, icon("camera"), s(P.length ? "scan_add_photo" : "scan_take_photo")),
            h("button", { class: "btn soft", onClick: () => pick(false) }, icon("photo"), s("scan_import")));
        const body = [];
        if (!P.length) {
            body.push(h("div", { class: "scan-empty" },
                h("div", { class: "bubble" }, icon("scan")),
                h("h2", {}, s("scan_title")),
                h("p", { class: "muted" }, s("scan_intro"))), add);
        } else {
            const filters = h("div", { class: "chips" }, FILTERS.map((f) => h("button", { class: "chip" + (state.filter === f ? " on" : ""),
                onClick: () => { state.filter = f; draw(); } }, s("scan_f_" + f))));
            const grid = h("div", { class: "scan-pages" }, P.map((p, i) => {
                const cv = viewOf(p);
                const thumb = h("canvas", { class: "scan-thumb" });
                const k = Math.min(1, 520 / Math.max(cv.width, cv.height));
                thumb.width = Math.round(cv.width * k); thumb.height = Math.round(cv.height * k);
                thumb.getContext("2d").drawImage(cv, 0, 0, thumb.width, thumb.height);
                return h("div", { class: "scan-page" },
                    thumb,
                    h("div", { class: "scan-tools" },
                        h("b", { class: "small" }, String(i + 1)),
                        h("button", { class: "icon-btn", "aria-label": s("scan_rotate"), onClick: () => { p.base = rotate(p.base); p.turns = (p.turns + 1) % 4; p.view = null; draw(); } }, icon("rotate")),
                        h("button", { class: "icon-btn", "aria-label": s("scan_recrop"), onClick: () => cropper(p.src, p.q, (q) => {
                            if (q) { p.q = q; p.base = warp(p.src, q); for (let t = 0; t < p.turns; t++) p.base = rotate(p.base); p.view = null; }
                            draw();
                        }) }, icon("crop")),
                        i > 0 ? h("button", { class: "icon-btn", "aria-label": s("scan_move_up"), onClick: () => { P.splice(i - 1, 0, P.splice(i, 1)[0]); draw(); } }, icon("up")) : null,
                        h("button", { class: "icon-btn", "aria-label": s("delete"), onClick: () => { P.splice(i, 1); draw(); } }, icon("delete"))));
            }));
            const fmts = h("div", { class: "chips" }, ["PDF", "DOCX", "JPG"].map((f) => h("button", { class: "chip" + (state.format === f ? " on" : ""),
                onClick: () => { state.format = f; draw(); } }, f === "PDF" ? "PDF" : f === "DOCX" ? "Word" : s("scan_jpg"))));
            body.push(
                h("div", { class: "title-m" }, s("scan_filter")), filters,
                grid, add,
                h("div", { class: "title-m", style: { marginTop: "6px" } }, s("download_as")), fmts,
                h("div", { class: "row" },
                    h("button", { class: "btn", onClick: () => out(false) }, icon("download"), s("save_to_phone")),
                    h("button", { class: "btn soft", onClick: () => out(true) }, icon("share"), s("share"))),
                h("button", { class: "btn ghost", style: { width: "100%" }, onClick: async () => {
                    if (await ui.confirm(s("scan_clear"), s("scan_clear_sub"), s("delete"))) { state.pages = []; draw(); }
                } }, s("scan_clear")));
        }
        mount(h("div", { class: "screen" }, topbar(s("scan_title"), () => go("home")), h("div", { class: "scroll stack scan" }, ...body)));
    }

    async function files() {
        const d = new Date();
        const base = `Scan_${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}_${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
        const views = state.pages.map(viewOf);
        if (state.format === "PDF") {
            // Largeur A4 (595 pt), hauteur selon la page : une carte ou un ticket gardent leurs proportions
            const sizes = views.map((cv) => [595, Math.round(595 * cv.height / cv.width)]);
            const bytes = await toPdf({ pages: views, w: 595, h: 842, sizes }, base, 0.85);
            return [new File([bytes], base + ".pdf", { type: "application/pdf" })];
        }
        if (state.format === "DOCX") {
            const blob = await imagesToDocx(views);
            return [new File([blob], base + ".docx", { type: blob.type })];
        }
        const list = [];
        for (let i = 0; i < views.length; i++) {
            const blob = await new Promise((r) => views[i].toBlob(r, "image/jpeg", 0.9));
            list.push(new File([blob], views.length > 1 ? `${base}-page${i + 1}.jpg` : base + ".jpg", { type: "image/jpeg" }));
        }
        return list;
    }

    async function out(share) {
        if (busy || !state.pages.length) return;
        busy = true;
        try {
            const list = await files();
            if (share && navigator.canShare && navigator.canShare({ files: list })) {
                try { await navigator.share({ files: list, title: list[0].name }); } catch (e) { if (e && e.name !== "AbortError") throw e; }
            } else {
                for (const f of list) {
                    const url = URL.createObjectURL(f);
                    const a = h("a", { href: url, download: f.name });
                    document.body.appendChild(a); a.click(); a.remove();
                    setTimeout(() => URL.revokeObjectURL(url), 60000);
                    if (list.length > 1) await new Promise((r) => setTimeout(r, 400));
                }
                toast(list.length > 1 ? s("images_saved", list.length) : s("file_saved"));
            }
        } catch (e) { console.error(e); toast(s("export_error")); }
        busy = false;
    }

    draw();
}
