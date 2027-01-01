// Éditeur « mini Word » dans l'application Android (WebView). Le pont « FafioAndroid » fourni par l'application
// donne le fichier à ouvrir, enregistre les retouches, écrit les fichiers et gère les crédits.
import { openEditor } from "./editor.js";
import { docxToHtml } from "./docx-read.js";
import { openPdfEditor } from "./pdf-edit.js";
import { openPptxEditor } from "./pptx-edit.js";
import STR from "../i18n.js";

const A = window.FafioAndroid;
const init = JSON.parse(A.init());
const lang = STR[init.lang] ? init.lang : "fr";
document.documentElement.lang = lang;
if (lang === "ar") document.documentElement.dir = "rtl";
const s = (key, ...args) => {
    let v = (STR[lang] && STR[lang][key]) || STR.fr[key] || key;
    args.forEach((a, i) => { v = v.replace(`%${i + 1}$s`, a).replace(`%${i + 1}$d`, a); });
    return v;
};

const pending = {};
let seq = 0;
window.__gateDone = (id, ok) => { const f = pending[id]; delete pending[id]; if (f) f(!!ok); };

const b64ToBytes = (b64) => { const bin = atob(b64); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
const blobToB64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).replace(/^data:[^,]*,/, "")); r.onerror = rej; r.readAsDataURL(blob); });

async function start() {
    const app = document.getElementById("app");
    const kind = init.kind || "docx";
    if (kind === "pdf" || kind === "pptx") {
        // PDF et PowerPoint : lecteur-éditeur (le fichier d'origine reste dans l'application)
        const open = kind === "pdf" ? openPdfEditor : openPptxEditor;
        const ed = await open(app, {
            s, name: init.name, bytes: b64ToBytes(A.src()), state: init.state ? JSON.parse(init.state) : null,
            notice: s(init.fafio ? "pe_doc_notice" : kind === "pdf" ? "pdf_notice" : "pptx_notice"),
            toast: (m) => A.toast(m),
            onBack: () => A.back(),
            onChange: (st) => A.autosave(JSON.stringify(st)),
            onSave: async (blob, name) => { A.save(name, blob.type, await blobToB64(blob)); },
            onToWord: init.word === false ? null : (html, name) => A.openWord(name, JSON.stringify({ html, page: { w: 794, h: 1123, top: 76, right: 76, bottom: 76, left: 76 }, font: "Arial" })),
            // Document FAFIO : le Word se paie en crédits, comme depuis l'aperçu
            gate: (fmt, pages) => (init.fafio && fmt === "DOCX" ? new Promise((r) => { const id = ++seq; pending[id] = r; A.gate(fmt, pages, id); }) : true),
        });
        window.__flush = () => { ed.flush(); A.back(); };
        return;
    }
    let state = init.state ? JSON.parse(init.state) : null;
    if (!state) {
        const r = await docxToHtml(b64ToBytes(A.docx()));
        state = { html: r.html, page: r.page, font: r.font, lost: r.lost > 0 || r.hasHeaders };
        A.autosave(JSON.stringify(state));
    }
    const ed = openEditor(app, {
        s, name: init.name, html: state.html, page: state.page, font: state.font,
        notice: init.fafio ? s("ed_from_form") : state.lost ? s("ed_lost") : null,
        mark: init.fafio ? s("made_with") : null,
        toast: (m) => A.toast(m),
        onBack: () => A.back(),
        onChange: (st) => A.autosave(JSON.stringify({ ...state, html: st.html, page: st.page })),
        gate: (fmt, pages) => (init.fafio && fmt === "DOCX" ? new Promise((r) => { const id = ++seq; pending[id] = r; A.gate(fmt, pages, id); }) : true),
        onSave: async (blob, name) => { A.save(name, blob.type, await blobToB64(blob)); },
    });
    // Retour système : on enregistre tout de suite puis on ferme
    window.__flush = () => { A.autosave(JSON.stringify({ ...state, ...ed.state() })); A.back(); };
}
start().catch((e) => { console.error(e); A.toast(s("file_bad")); A.back(); });
