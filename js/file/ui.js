// Écran « Modifier un fichier » : ouvrir un PDF, un Word, un PowerPoint ou une photo, puis
//  - modifier son contenu (l'IA le reprend dans un document FAFIO, enregistrable en PDF, Word ou PowerPoint),
//  - l'enregistrer dans un autre format sans y toucher,
//  - en extraire les images.
import { officeImages, pptxText, pdfPages, pdfImages, imagesToDocx, jpegOf, stamp } from "./convert.js";
import { toPdf } from "../export/pdf.js";
import { makeZip } from "../export/zip.js";

const MAX = 8 * 1024 * 1024;
const MIME = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
// Types proposés pour « Modifier le contenu », les plus courants d'abord
const EDIT_AS = ["cv", "lettre", "stage", "expose", "memoire", "reunion", "tp", "tpe", "motivation", "attestation", "note", "activites", "pitch", "questionnaire", "fiche"];

let current = null; // { file, kind, bytes } gardé le temps de la session

const kindOf = (f) => {
    const ext = (f.name.split(".").pop() || "").toLowerCase();
    if (f.type.startsWith("image/")) return "img";
    if (ext === "pdf" || f.type === "application/pdf") return "pdf";
    if (ext === "docx") return "docx";
    if (ext === "pptx") return "pptx";
    return "";
};
const BADGE = { pdf: ["PDF", "#FDECEC", "#B42318"], docx: ["W", "#E9ECFF", "#2341E6"], pptx: ["PPT", "#FFF1EB", "#C2410C"], img: ["IMG", "#EFE8FF", "#6D28D9"] };

/** ui : { h, s, tr, icon, topbar, toast, mount, go, typeById, editAs(type, preset) } */
export function fileScreen(ui) {
    const { h, s, tr, icon, topbar, toast, mount, go } = ui;
    let busy = false;

    const pick = () => {
        const input = h("input", { type: "file", accept: ".pdf,.docx,.pptx,image/*,application/pdf", style: { display: "none" } });
        input.addEventListener("change", async () => {
            const f = input.files && input.files[0];
            input.remove();
            if (!f) return;
            const kind = kindOf(f);
            if (!kind) { toast(s("file_bad")); return; }
            current = { file: f, kind, bytes: new Uint8Array(await f.arrayBuffer()) };
            draw();
        });
        document.body.appendChild(input);
        input.click();
    };

    const action = (ic, color, title, sub, onClick) => h("button", { class: "list-item", onClick },
        h("div", { class: "bubble", style: { background: color + "1F", color } }, icon(ic)),
        h("div", { class: "grow" }, h("div", { class: "title-m" }, title), h("div", { class: "small muted" }, sub)),
        icon("chevron", "chev"));

    async function run(label, job) {
        if (busy) return;
        busy = true;
        const wait = h("div", { class: "toast", role: "status" }, h("span", { class: "row", style: { gap: "10px" } }, h("span", { class: "spinner" }), label || s("file_working")));
        document.body.appendChild(wait);
        try { await job(); } catch (e) {
            console.error(e);
            toast(e && e.offline ? s("file_online") : s("file_bad"));
        }
        wait.remove();
        busy = false;
    }

    async function save(list) {
        if (list.length > 1) {
            const zip = makeZip(await Promise.all(list.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))));
            list = [new File([zip], stamp("Images") + ".zip", { type: "application/zip" })];
        }
        const f = list[0];
        if (navigator.canShare && navigator.canShare({ files: [f] }) && /android|iphone|ipad/i.test(navigator.userAgent)) {
            try { await navigator.share({ files: [f], title: f.name }); return; } catch (e) { if (e && e.name === "AbortError") return; }
        }
        const url = URL.createObjectURL(f);
        const a = h("a", { href: url, download: f.name });
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        toast(s("file_saved"));
    }

    const base = () => current.file.name.replace(/\.[^.]+$/, "") || stamp("FAFIO");

    async function pagesOf() {
        if (current.kind === "img") {
            const bmp = await createImageBitmap(current.file);
            const cv = document.createElement("canvas");
            cv.width = bmp.width; cv.height = bmp.height;
            const c = cv.getContext("2d");
            c.fillStyle = "#fff"; c.fillRect(0, 0, cv.width, cv.height);
            c.drawImage(bmp, 0, 0);
            return [cv];
        }
        try { return await pdfPages(current.bytes); } catch (e) { if (!navigator.onLine) e.offline = true; throw e; }
    }

    const convert = (fmt) => run(null, async () => {
        const pages = await pagesOf();
        if (fmt === "PDF") {
            const sizes = pages.map((cv) => [595, Math.round(595 * cv.height / cv.width)]);
            const bytes = await toPdf({ pages, w: 595, h: 842, sizes }, base(), 0.9);
            return save([new File([bytes], base() + ".pdf", { type: "application/pdf" })]);
        }
        if (fmt === "DOCX") {
            const blob = await imagesToDocx(pages);
            return save([new File([blob], base() + ".docx", { type: blob.type })]);
        }
        const list = [];
        for (let i = 0; i < pages.length; i++) list.push(new File([await jpegOf(pages[i])], pages.length > 1 ? `${base()}-page${i + 1}.jpg` : base() + ".jpg", { type: "image/jpeg" }));
        return save(list);
    });

    const extract = () => run(null, async () => {
        let list = [];
        if (current.kind === "docx" || current.kind === "pptx") {
            list = (await officeImages(current.bytes)).map((im, i) => new File([im.data], `${base()}-image${i + 1}.${im.name.split(".").pop()}`, { type: im.type }));
        } else if (current.kind === "pdf") {
            let imgs;
            try { imgs = await pdfImages(current.bytes); } catch (e) { if (!navigator.onLine) e.offline = true; throw e; }
            for (let i = 0; i < imgs.length; i++) list.push(new File([await jpegOf(imgs[i], 0.92)], `${base()}-image${i + 1}.jpg`, { type: "image/jpeg" }));
        }
        if (!list.length) { toast(s("file_no_images")); return; }
        return save(list);
    });

    async function presetOf() {
        const f = current.file;
        if (current.kind === "pptx") return { text: await pptxText(current.bytes), files: [] };
        if (f.size > MAX) throw Object.assign(new Error("big"), { big: true });
        if (current.kind === "img") {
            const pages = await pagesOf();
            const cv = pages[0], k = Math.min(1, 1600 / Math.max(cv.width, cv.height));
            const small = document.createElement("canvas");
            small.width = Math.round(cv.width * k); small.height = Math.round(cv.height * k);
            small.getContext("2d").drawImage(cv, 0, 0, small.width, small.height);
            return { text: "", files: [{ name: f.name, data: small.toDataURL("image/jpeg", 0.85) }] };
        }
        const b64 = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(f); });
        return { text: "", files: [{ name: f.name, data: b64.replace(/^data:[^;,]*/, "data:" + MIME[current.kind]) }] };
    }

    function editAs() {
        const back = h("div", { class: "dialog-back" });
        const close = () => back.remove();
        const opts = EDIT_AS.map(ui.typeById).filter(Boolean).map((t) => h("button", { class: "chip", style: { width: "100%", textAlign: "start" }, onClick: async () => {
            close();
            await run(null, async () => {
                let p;
                try { p = await presetOf(); } catch (e) { if (e.big) { toast(s("file_too_big")); return; } throw e; }
                ui.editAs(t, { ...p, mode: "info", replace: true });
            });
        } }, tr(t.title)));
        back.appendChild(h("div", { class: "dialog" }, h("h3", {}, s("file_edit_as")), h("div", { class: "stack" }, opts),
            h("div", { class: "actions" }, h("button", { onClick: close }, s("cancel")))));
        back.addEventListener("click", (e) => { if (e.target === back) close(); });
        document.body.appendChild(back);
    }

    function convertDialog() {
        if (current.kind === "docx" || current.kind === "pptx") { toast(s("file_office_convert"), 7000); return; }
        const back = h("div", { class: "dialog-back" });
        const close = () => back.remove();
        const opt = (fmt, label) => h("button", { class: "chip", style: { width: "100%", textAlign: "start" }, onClick: () => { close(); convert(fmt); } }, label);
        back.appendChild(h("div", { class: "dialog" }, h("h3", {}, s("file_convert")), h("div", { class: "stack" },
            current.kind === "img" ? opt("PDF", s("file_to_pdf")) : opt("JPG", s("file_to_jpg")),
            opt("DOCX", s("file_to_word"))),
            h("div", { class: "actions" }, h("button", { onClick: close }, s("cancel")))));
        back.addEventListener("click", (e) => { if (e.target === back) close(); });
        document.body.appendChild(back);
    }

    function draw() {
        const body = [];
        if (!current) {
            body.push(h("div", { class: "scan-empty" },
                h("div", { class: "file-fan", "aria-hidden": "true" }, h("span", {}, "PPT"), h("span", {}, "W"), h("span", {}, "PDF")),
                h("h2", {}, s("file_title")),
                h("p", { class: "muted" }, s("file_intro"))),
                h("button", { class: "btn", onClick: pick }, icon("folder"), s("file_pick")));
            ui.recent().then((d) => {
                if (!d || current) return;
                const card = action("file", "#2341E6", s("ed_resume_file", d.name), new Date(d.updated).toLocaleString(), () => go("edit/" + d.id));
                document.querySelector(".scan")?.appendChild(card);
            });
        } else {
            const [tag, bg, fg] = BADGE[current.kind];
            const kb = current.file.size / 1024;
            body.push(
                h("div", { class: "card row", style: { gap: "12px" } },
                    h("span", { class: "file-badge", style: { background: bg, color: fg } }, tag),
                    h("div", { class: "grow", style: { minWidth: 0 } },
                        h("div", { class: "title-m", style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, current.file.name),
                        h("div", { class: "small muted" }, kb > 1024 ? (kb / 1024).toFixed(1) + " Mo" : Math.max(1, Math.round(kb)) + " Ko"))),
                current.kind === "docx" ? action("edit", "#2341E6", s("file_open_edit"), s("file_open_edit_sub"), () => run(null, () => ui.openDocx(current.file, current.bytes))) : null,
                current.kind === "pdf" || current.kind === "pptx" ? action("edit", "#2341E6", s("file_open_view"), s("file_open_view_sub"), () => run(null, () => ui.openOther(current.file, current.bytes, current.kind))) : null,
                action("report", "#7C3AED", s("file_edit"), s("file_edit_sub"), editAs),
                current.kind !== "docx" && current.kind !== "pptx" ? action("download", "#0B6E5B", s("file_convert"), s("file_convert_sub"), convertDialog) : null,
                current.kind !== "img" ? action("photo", "#EE5A2F", s("file_extract"), s("file_extract_sub"), extract) : null,
                h("button", { class: "btn ghost", onClick: pick }, s("file_change")));
        }
        mount(h("div", { class: "screen" }, topbar(s("file_title"), () => go("home")), h("div", { class: "scroll stack scan" }, ...body)));
    }

    draw();
}
