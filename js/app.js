// FAFIO — version web (PWA) pour iPhone et tous les navigateurs. Mêmes écrans que l'application Android.
import { banner } from "./ads.js";
import "./util.js";
import { icon } from "./ui/icons.js";
import STR from "./i18n.js";
import { TYPES, MODULES, typeById, forModule, allowsImage, CHART_TYPES, CHART_TYPES_ALL, COVER_INSTS, seedInsts } from "./forms/catalog.js";
import { richTools, aiButton, cleanOffer } from "./ui/rich.js";
import { micButton } from "./ui/dictate.js";
import { checkDoc } from "./forms/check.js";
import { themeRow, colorRow, sizeRow, tableRow } from "./ui/style.js";
import * as Pro from "./data/pro.js";
import { blank, isVisible, imgKey, capKey, Form } from "./forms/model.js";
import { example } from "./forms/examples.js";
import { THEMES, FONTS, themeOf, themeFor } from "./forms/themes.js";
import { CV_MOVABLE } from "./export/cv.js";
import { columnsOn } from "./forms/science.js";
import { Drafts, Images, Settings, backupOf, backupOfMany, restoreBackup, restoreAll } from "./data/storage.js";
import { makeZip } from "./export/zip.js";
import { exportFile, preview, sections, fileName, EXT, MIME, editablePages, isA4 } from "./export/exporter.js";
import { css } from "./export/canvasutil.js";
import { ensureFont } from "./export/fonts.js";
import { scanScreen } from "./scan/ui.js";
import { fileScreen } from "./file/ui.js";
import { openEditor } from "./editor/editor.js";
import { docxToHtml } from "./editor/docx-read.js";
import { openPdfEditor } from "./editor/pdf-edit.js";
import { openPptxEditor } from "./editor/pptx-edit.js";
import { hintOf } from "./forms/hints.js";

const VERSION = "1.0.0";
const CONTACT = { email: "contact@axolut.net", whatsapp: "237621659927", phone: "+237658809331" };
const ACCENT = { REPORTS: "#4F46E5", CV: "#0EA5E9", SLIDES: "#F97316", LETTERS: "#10B981", FORMS: "#A855F7", CHARTS: "#EF4444" };
const MOD_STR = { REPORTS: "reports", CV: "cv", SLIDES: "slides", LETTERS: "letters", FORMS: "forms", CHARTS: "charts" };

// ---------------------------------------------------------------- Langue et thème

function systemLang() {
    const l = (navigator.language || "fr").slice(0, 2);
    return l === "en" || l === "ar" ? l : "fr";
}
let lang = "fr";
function applyPrefs() {
    const pref = Settings.get("lang", "system");
    lang = pref === "system" ? systemLang() : pref;
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.documentElement.dataset.theme = Settings.get("theme", "system");
}
const s = (key, ...args) => {
    let v = (STR[lang] && STR[lang][key]) || STR.fr[key] || key;
    args.forEach((a, i) => { v = v.replace(`%${i + 1}$s`, a).replace(`%${i + 1}$d`, a); });
    return v;
};
const tr = (t) => (t ? t.get(lang) : "");

// ---------------------------------------------------------------- Petit outil de rendu

function h(tag, attrs = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
        if (v == null || v === false) continue;
        if (k === "class") el.className = v;
        else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
        else if (k.startsWith("on")) el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === "html") el.innerHTML = v;
        else el.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat()) {
        if (c == null || c === false) continue;
        el.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
    }
    return el;
}

function topbar(title, onBack, extra) {
    return h("div", { class: "topbar" },
        onBack ? h("button", { class: "icon-btn flip", "aria-label": s("back"), onClick: onBack }, icon("back")) : null,
        h("h1", {}, title), extra || null);
}

function toast(msg, ms = 3200) {
    const t = h("div", { class: "toast", role: "status" }, msg);
    document.body.appendChild(t);
    setTimeout(() => t.remove(), ms);
}

function confirmDialog(title, text, okLabel) {
    return new Promise((resolve) => {
        const back = h("div", { class: "dialog-back" });
        const close = (v) => { back.remove(); resolve(v); };
        back.appendChild(h("div", { class: "dialog", role: "dialog" },
            h("h3", {}, title), h("div", { class: "muted" }, text),
            h("div", { class: "actions" },
                h("button", { onClick: () => close(false) }, s("cancel")),
                h("button", { class: "danger", onClick: () => close(true) }, okLabel))));
        back.addEventListener("click", (e) => { if (e.target === back) close(false); });
        document.body.appendChild(back);
    });
}

const app = document.getElementById("app");

/** Menu fixe à gauche, visible seulement sur grand écran (ordinateur, tablette en paysage). */
function sidebar() {
    const cur = location.hash.replace(/^#\/?/, "") || "home";
    const item = (path, ic, label, color) => h("a", { class: "side-item" + (cur === path || cur.startsWith(path + "/") ? " on" : ""), href: "#/" + path },
        h("span", { class: "side-ic", style: color ? { color } : null }, icon(ic)), h("span", {}, label));
    return h("nav", { class: "side", "aria-label": "FAFIO" },
        h("a", { class: "side-brand", href: "#/home" },
            h("div", {}, h("div", { class: "name" }, "FAFIO"), h("div", { class: "small muted" }, s("tagline")))),
        item("home", "report", s("tab_home")),
        item("create", "add", s("home_create")),
        item("file", "file", s("file_title")),
        item("scan", "scan", s("scan_title")),
        item("documents", "folder", s("my_documents")),
        h("div", { class: "side-grow" }),
        installButton(true),
        item("settings", "settings", s("settings")));
}

function mount(node, withSide = true) {
    // Même mise en page sur téléphone, tablette, ordinateur et télévision : une colonne centrée
    app.replaceChildren(node);
    window.scrollTo(0, 0);
}

/** Barre du bas (téléphone) : Accueil, Documents, Réglages */
function tabBar(cur) {
    const tab = (path, ic, label) => h("a", { class: "tab" + (cur === path ? " on" : ""), href: "#/" + path, "aria-current": cur === path ? "page" : null },
        icon(ic), h("span", {}, label));
    return h("nav", { class: "tabbar", "aria-label": "FAFIO" },
        tab("home", "report", s("tab_home")), tab("documents", "folder", s("tab_docs")), tab("settings", "settings", s("tab_settings")));
}

// ---------------------------------------------------------------- Installation (Android, Windows, Mac, iPhone)

let installEvt = null;
window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installEvt = e;
    document.querySelectorAll(".install-slot").forEach((el) => el.replaceWith(installButton(el.dataset.side === "1")));
});
window.addEventListener("appinstalled", () => {
    installEvt = null;
    document.querySelectorAll(".install-btn, .install-tip").forEach((el) => el.remove());
    toast(s("installed_ok"));
});

async function promptInstall() {
    if (!installEvt) return;
    installEvt.prompt();
    try { await installEvt.userChoice; } catch (e) { /* rien */ }
    installEvt = null;
}

/** Bouton « Installer FAFIO » quand le navigateur le permet (Chrome, Edge sur Android et ordinateur). */
function installButton(side = false) {
    if (isStandalone() || !installEvt) return h("span", { class: "install-slot", "data-side": side ? "1" : "0" });
    return h("button", { class: side ? "side-install install-btn" : "btn install-btn", onClick: promptInstall }, icon("download"), s("install_app"));
}
const go = (path) => { location.hash = "#/" + path; };
/** Change d'écran sans ajouter d'étape à l'historique (formulaire ↔ aperçu : le retour ne tourne plus en boucle). */
const swap = (path) => { location.replace("#/" + path); };

// ---------------------------------------------------------------- Écrans

function welcome() {
    mount(h("div", { class: "welcome" },
        h("div", { class: "bg" }), h("div", { class: "veil" }),
        h("div", { class: "content" },
            h("div", { class: "w-title appear", style: { animationDelay: ".15s" } }, s("welcome_title")),
            h("div", { class: "w-brand appear", style: { animationDelay: ".35s" } }, "FAFIO"),
            h("div", { class: "w-slogan appear", style: { animationDelay: ".6s" } }, s("welcome_slogan")),
            h("div", { class: "spacer" }),
            h("button", { class: "btn big appear", style: { animationDelay: ".9s" }, onClick: async () => {
                if (!hasConsent() && !(await consentDialog())) return;
                Settings.set("seen", "1"); go("home");
            } }, s("welcome_start")))), false);
}

/** Version des conditions acceptées : la changer redemande l'accord à tous les appareils. */
const CONSENT_VERSION = "2026-11-30";
const hasConsent = () => Settings.get("consent", "") === CONSENT_VERSION;

/** Première ouverture sur un appareil : accepter les conditions d'utilisation et la politique de confidentialité. */
function consentDialog() {
    return new Promise((resolve) => {
        const back = h("div", { class: "dialog-back" });
        const done = (ok) => { back.remove(); resolve(ok); };
        const box = h("input", { type: "checkbox", id: "consent-box" });
        const ok = h("button", { class: "btn", disabled: true, style: { width: "100%" }, onClick: () => { Settings.set("consent", CONSENT_VERSION); done(true); } }, s("consent_accept"));
        box.addEventListener("change", () => { ok.disabled = !box.checked; });
        const link = (href, label) => h("a", { href, target: "_blank", rel: "noopener" }, label);
        back.appendChild(h("div", { class: "dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": "consent-title" },
            h("h3", { id: "consent-title" }, s("consent_title")),
            h("div", { class: "stack-s" },
                h("p", { class: "muted", style: { margin: 0 } }, s("consent_text")),
                h("div", { class: "consent-links" }, link(termsUrl(), "📄 " + s("terms")), link(privacyUrl(), "🔒 " + s("privacy"))),
                h("label", { class: "row consent-check", for: "consent-box" }, box, h("span", {}, s("consent_check"))),
                ok),
            h("div", { class: "actions" }, h("button", { onClick: () => done(false) }, s("cancel")))));
        document.body.appendChild(back);
    });
}

function isStandalone() {
    return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

const isMobile = () => /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function installTip() {
    if (isStandalone() || Settings.get("tipClosed", "") === "1") return null;
    if (!isIos()) {
        const pc = !isMobile();
        const t = pc
            ? { fr: ["Installer FAFIO sur ton ordinateur", "FAFIO s'ouvrira dans sa propre fenêtre et marchera même sans Internet. Dans Chrome ou Edge : clique sur l'icône d'installation à droite de la barre d'adresse (ou menu ⋮ › « Installer FAFIO »)."],
                en: ["Install FAFIO on your computer", "FAFIO will open in its own window and work even offline. In Chrome or Edge: click the install icon at the right of the address bar (or menu ⋮ › “Install FAFIO”)."],
                ar: ["ثبّت FAFIO على حاسوبك", "سيفتح FAFIO في نافذته الخاصة ويعمل دون إنترنت. في كروم أو إيدج: انقر على أيقونة التثبيت يمين شريط العنوان (أو القائمة ⋮ › « تثبيت FAFIO »)."] }[lang]
            : { fr: ["Installer FAFIO sur ton téléphone", "FAFIO marchera comme une vraie application, même hors ligne. Menu du navigateur ⋮ › « Installer l'application » (ou « Ajouter à l'écran d'accueil »)."],
                en: ["Install FAFIO on your phone", "FAFIO will work like a real app, even offline. Browser menu ⋮ › “Install app” (or “Add to Home screen”)."],
                ar: ["ثبّت FAFIO على هاتفك", "سيعمل FAFIO كتطبيق حقيقي حتى دون اتصال. قائمة المتصفح ⋮ › « تثبيت التطبيق »."] }[lang];
        const tip = h("div", { class: "install-tip row" },
            h("div", { class: "grow" }, h("b", {}, t[0]), h("br"), t[1], h("div", { style: { marginTop: "10px" } }, installButton())),
            h("button", { class: "icon-btn", "aria-label": s("close"), onClick: () => { Settings.set("tipClosed", "1"); tip.remove(); } }, icon("close")));
        return tip;
    }
    const txt = {
        fr: ["Installer FAFIO sur ton iPhone", "Dans Safari, touche le bouton Partager", "puis « Sur l'écran d'accueil ». FAFIO marchera alors comme une vraie application, même hors ligne."],
        en: ["Install FAFIO on your iPhone", "In Safari, tap the Share button", "then “Add to Home Screen”. FAFIO will then work like a real app, even offline."],
        ar: ["ثبّت FAFIO على هاتفك", "في سفاري، اضغط زر المشاركة", "ثم « إضافة إلى الشاشة الرئيسية ». سيعمل FAFIO كتطبيق حقيقي حتى دون اتصال."],
    }[lang];
    const androidTxt = { fr: "Menu du navigateur ⋮ puis « Installer l'application ».", en: "Browser menu ⋮ then “Install app”.", ar: "قائمة المتصفح ⋮ ثم « تثبيت التطبيق »." }[lang];
    const tip = h("div", { class: "install-tip row" },
        h("div", { class: "grow" }, h("b", {}, txt[0]), h("br"),
            isIos() ? [txt[1], " ", h("span", { style: { display: "inline-block", width: "18px", verticalAlign: "-4px" } }, icon("share")), " ", txt[2]] : androidTxt),
        h("button", { class: "icon-btn", "aria-label": s("close"), onClick: () => { Settings.set("tipClosed", "1"); tip.remove(); } }, icon("close")));
    return tip;
}

// Idée tapée sur l'accueil → type de document le plus probable
const IDEA_MATCH = [
    [/\bcv\b|curriculum|resume\b|سيرة/i, "cv"], [/motivation|cover letter/i, "motivation"], [/m[ée]moire|thesis|مذكرة/i, "memoire"],
    [/stage|internship|تدريب/i, "stage"], [/\btpe\b/i, "tpe"], [/\btp\b|travaux pratiques|lab report/i, "tp"], [/pitch/i, "pitch"],
    [/expos[ée]|pr[ée]sentation|powerpoint|diapo|slides?|عرض/i, "expose"], [/r[ée]union|compte[- ]rendu|proc[eè]s[- ]verbal|minutes|meeting|اجتماع/i, "reunion"],
    [/attestation|certificate|شهادة/i, "attestation"], [/note de service|memo\b/i, "note"], [/questionnaire|sondage|survey|استبيان/i, "questionnaire"],
    [/graphique|courbe|diagramme|chart|graph/i, "graphique"], [/tableau|table\b|جدول/i, "tableau"], [/fiche|sheet/i, "fiche"],
    [/lettre|demande|courrier|letter|رسالة|طلب/i, "lettre"], [/rapport|report|تقرير/i, "activites"],
];
const PICK_TYPES = ["cv", "lettre", "stage", "expose", "memoire", "reunion", "tp", "tpe", "motivation", "attestation", "note", "activites", "pitch", "questionnaire", "fiche", "graphique", "tableau"];
/** Réglages à passer au formulaire qui s'ouvre (texte de l'idée, fichier à reprendre). */
let fillPreset = null;

async function newDraftWith(type, preset) {
    const d = { id: Drafts.newId(), typeId: type.id, name: "", data: blank(type, lang), created: Date.now() };
    // « exposé en A4 », « exposé écrit », « dossier »… : on part directement sur des pages A4
    if (type.module === "SLIDES" && preset && /\bA4\b|écrit|rédig|dossier|word|pages?\b/i.test(preset.text || "")) { d.data.values = d.data.values || {}; d.data.values._format = "a4"; }
    await Drafts.save(d);
    fillPreset = preset ? { id: d.id, ...preset } : null;
    go("form/" + d.id);
}

function startFromIdea(text, type) {
    if (!type && text) for (const [re, id] of IDEA_MATCH) if (re.test(text)) { type = typeById(id); break; }
    if (!type) {
        return choiceDialog(s("ask_pick"), PICK_TYPES.map(typeById).filter(Boolean).map((t) => [t.id, tr(t.title)]), null, (id) => startFromIdea(text, typeById(id)));
    }
    return newDraftWith(type, text ? { text, files: [], mode: IDEA_RULE[type.id] ? "idea" : "info", replace: false } : null);
}

function home() {
    const ask = h("textarea", { class: "ask-input", rows: 3, dir: "auto", placeholder: s("ask_ph"), "aria-label": s("ask_ph") });
    const create = () => { const t = ask.value.trim(); if (!t) { ask.focus(); return; } startFromIdea(t); };
    ask.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); create(); } });
    const card = (cls, ic, title, path) => h("button", { class: "home-card " + cls, onClick: () => go(path) },
        h("span", { class: "hc-ic", "aria-hidden": "true" }, icon(ic)), h("span", { class: "hc-t" }, title));
    mount(h("div", { class: "screen home4" },
        h("div", { class: "home-top" }, creditChip(),
            h("button", { class: "icon-btn", "aria-label": s("settings"), onClick: () => go("settings") }, icon("settings"))),
        h("div", { class: "home-mid" },
            h("h1", { class: "home-q" }, s("home_q")),
            h("div", { class: "ask-card" }, ask,
                h("div", { class: "ask-row" }, micButton(ask, { s, lang, toast, onDone: null }), h("span", { class: "grow" }),
                    h("button", { class: "ask-go", onClick: create }, s("ask_go"), h("span", { class: "flip", "aria-hidden": "true" }, icon("back"))))),
            h("div", { class: "home-cards" },
                card("c-create", "add", s("home_create"), "create"),
                card("c-edit", "edit", s("file_title"), "file"),
                card("c-scan", "scan", s("scan_title"), "scan"))),
        banner()));
}

/** Page « Créer un document » : l'idée, les raccourcis, puis les catégories. */
function createScreen() {
    const ask = h("textarea", { class: "ask-input", rows: 2, dir: "auto", placeholder: s("ask_ph"), "aria-label": s("ask_ph") });
    const create = () => { const t = ask.value.trim(); if (!t) { ask.focus(); return; } startFromIdea(t); };
    ask.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); create(); } });
    const quick = ["cv", "stage", "expose", "lettre", "memoire", "reunion"].map(typeById).filter(Boolean)
        .map((t) => h("button", { class: "chip", onClick: () => startFromIdea(ask.value.trim(), t) }, tr(t.title)));
    const grid = h("div", { class: "grid" }, MODULES.map((m) => h("button", { class: "tile", onClick: () => go("module/" + m.id) },
        h("div", { class: "bubble", style: { background: ACCENT[m.id] + "1F", color: ACCENT[m.id] } }, icon(m.icon)),
        h("div", {}, h("div", { class: "t" }, s("mod_" + MOD_STR[m.id])), h("div", { class: "small muted" }, s("mod_" + MOD_STR[m.id] + "_sub"))))));
    mount(h("div", { class: "screen" }, topbar(s("home_create"), () => go("home")), h("div", { class: "scroll stack home2" },
        h("button", { class: "list-item", onClick: () => go("documents") },
            h("div", { class: "bubble", style: { background: "var(--primary-soft)", color: "var(--on-primary-soft)" } }, icon("folder")),
            h("div", { class: "grow" }, h("div", { class: "title-m" }, s("my_documents")), h("div", { class: "small muted" }, s("my_documents_sub"))),
            icon("chevron", "chev")),
        h("div", { class: "ask-card" }, ask,
            h("div", { class: "ask-row" }, micButton(ask, { s, lang, toast, onDone: null }), h("span", { class: "grow" }),
                h("button", { class: "ask-go", onClick: create }, s("ask_go"), h("span", { class: "flip", "aria-hidden": "true" }, icon("back"))))),
        h("div", { class: "chips ask-chips" }, quick),
        h("div", { class: "title-l" }, s("what_to_create")),
        grid, banner())));
}

function moduleScreen(id) {
    const m = MODULES.find((x) => x.id === id);
    if (!m) return go("home");
    const list = forModule(id).map((t) => h("button", { class: "list-item", onClick: () => startDraft(t) },
        h("div", { class: "bubble", style: { background: ACCENT[id] + "1F", color: ACCENT[id], width: "48px", height: "48px" } }, icon(m.icon)),
        h("div", { class: "grow" },
            h("div", { class: "title-m" }, tr(t.title)),
            h("div", { class: "small muted" }, tr(t.description)),
            h("div", { class: "small", style: { color: ACCENT[id], marginTop: "2px" } }, s("export_formats", t.formats.map((f) => EXT[f].toUpperCase()).join(" · ")))),
        icon("chevron", "chev")));
    mount(h("div", { class: "screen" }, topbar(s("mod_" + MOD_STR[id]), () => go("create")),
        h("div", { class: "scroll stack" }, h("div", { class: "muted" }, s("choose_doc_type")), list, banner())));
}

async function startDraft(type) { return newDraftWith(type, null); }

/** Mes documents : appui long (ou case à cocher) pour sélectionner plusieurs documents, puis supprimer ou exporter. */
async function documents(keep) {
    const drafts = (await Drafts.list()).filter((d) => typeById(d.typeId));
    const sel = new Set(keep ? [...keep].filter((id) => drafts.some((d) => d.id === id)) : []);
    let selecting = sel.size > 0;
    const body = h("div", { class: "scroll stack" });
    const bar = h("div", { class: "selbar" });
    const rows = new Map();
    const drawBar = () => {
        bar.classList.toggle("on", selecting);
        bar.replaceChildren(...(selecting ? [
            h("button", { class: "icon-btn", "aria-label": s("cancel"), onClick: () => { sel.clear(); selecting = false; refresh(); } }, "✕"),
            h("b", { class: "grow" }, s("selected_n", sel.size)),
            h("button", { class: "chip", onClick: () => { if (sel.size === drafts.length) sel.clear(); else drafts.forEach((d) => sel.add(d.id)); refresh(); } }, sel.size === drafts.length ? s("select_none") : s("select_all")),
            h("button", { class: "icon-btn", "aria-label": s("export_sel"), disabled: !sel.size, onClick: exportSel }, icon("download")),
            h("button", { class: "icon-btn danger", "aria-label": s("delete"), disabled: !sel.size, onClick: deleteSel }, icon("delete")),
        ] : []));
    };
    const refresh = () => {
        for (const [id, el] of rows) {
            el.classList.toggle("selected", sel.has(id));
            el.classList.toggle("selecting", selecting);
            const box = el.querySelector(".selbox");
            if (box) box.checked = sel.has(id);
        }
        drawBar();
    };
    const toggle = (id) => { if (sel.has(id)) sel.delete(id); else sel.add(id); selecting = sel.size > 0 || selecting; if (!sel.size) selecting = false; refresh(); };
    async function deleteSel() {
        const n = sel.size; if (!n) return;
        if (!(await confirmDialog(s("delete_many", n), s("delete_many_text"), s("delete")))) return;
        for (const id of sel) await Drafts.remove(id);
        toast(s("deleted_n", n));
        documents();
    }
    async function exportSel() {
        const list = drafts.filter((d) => sel.has(d.id)); if (!list.length) return;
        const how = await new Promise((res) => {
            const close = sheetBox(s("export_sel_title", list.length), [
                h("button", { class: "list-item", onClick: () => { close(); res("backup"); } }, h("div", { class: "grow" }, h("div", { class: "title-m" }, s("export_backup")), h("div", { class: "small muted" }, s("export_backup_sub")))),
                h("button", { class: "list-item", onClick: () => { close(); res("pdf"); } }, h("div", { class: "grow" }, h("div", { class: "title-m" }, s("export_pdf")), h("div", { class: "small muted" }, s("export_pdf_sub")))),
            ], () => res(null));
        });
        if (!how) return;
        const day = new Date().toISOString().slice(0, 10);
        try {
            if (how === "backup") {
                await saveOrShare(new Blob([await backupOfMany(list)], { type: "application/json" }), `FAFIO-${list.length}-documents-${day}.fafio`);
            } else {
                const files = [];
                for (let i = 0; i < list.length; i++) {
                    toast(s("exporting_n", i + 1, list.length));
                    const d = list[i], type = typeById(d.typeId);
                    const b = await exportFile(type, d.data, lang, "PDF", { mark: s("made_with") });
                    const blob = Array.isArray(b) ? b[0] : b;
                    files.push({ name: fileName(type, d.data, lang, "PDF"), data: new Uint8Array(await blob.arrayBuffer()) });
                }
                if (files.length === 1) await saveOrShare(new Blob([files[0].data], { type: "application/pdf" }), files[0].name);
                else await saveOrShare(makeZip(files), `FAFIO-${files.length}-PDF-${day}.zip`);
            }
        } catch (e) { console.error(e); toast(s("export_error")); }
    }
    if (!drafts.length) body.appendChild(h("div", { class: "muted", style: { textAlign: "center", marginTop: "40px" } }, s("no_documents")));
    else body.appendChild(h("div", { class: "small muted" }, s("select_hint")));
    for (const d of drafts) {
        const type = typeById(d.typeId);
        const color = ACCENT[type.module];
        const m = MODULES.find((x) => x.id === type.module);
        const when = new Date(d.updated).toLocaleString(lang === "ar" ? "ar" : lang === "en" ? "en-GB" : "fr-FR", { dateStyle: "medium", timeStyle: "short" });
        const box = h("input", { type: "checkbox", class: "selbox", "aria-label": s("select"), onClick: (e) => { e.stopPropagation(); selecting = true; toggle(d.id); } });
        let timer = null, longDone = false;
        const row = h("div", { class: "list-item docrow", role: "button", tabindex: "0",
            onPointerDown: () => { longDone = false; clearTimeout(timer); timer = setTimeout(() => { longDone = true; selecting = true; if (navigator.vibrate) navigator.vibrate(20); toggle(d.id); }, 480); },
            onPointerUp: () => clearTimeout(timer), onPointerLeave: () => clearTimeout(timer), onPointerCancel: () => clearTimeout(timer),
            onContextMenu: (e) => e.preventDefault(),
            onClick: () => { if (longDone) { longDone = false; return; } if (selecting) toggle(d.id); else go("form/" + d.id); } },
            box,
            h("div", { class: "bubble", style: { background: color + "1F", color } }, icon(m ? m.icon : "report")),
            h("div", { class: "grow" },
                h("div", { class: "title-m" }, d.name || s("untitled")),
                h("div", { class: "small muted" }, tr(type.title) + " · " + s("edited_on", when))),
            h("button", { class: "icon-btn rowdel", "aria-label": s("delete"), onClick: async (e) => {
                e.stopPropagation();
                if (await confirmDialog(s("delete_confirm"), s("delete_confirm_text"), s("delete"))) { await Drafts.remove(d.id); documents(sel); }
            } }, icon("delete")));
        rows.set(d.id, row);
        body.appendChild(row);
    }
    // Reprendre des documents sauvegardés dans un fichier (.fafio), venant du web ou d'Android (un ou plusieurs)
    const picker = h("input", { type: "file", accept: ".fafio,application/json", style: { display: "none" } });
    picker.addEventListener("change", async () => {
        const f = picker.files && picker.files[0];
        picker.value = "";
        if (!f) return;
        try {
            const list = await restoreAll(await f.text());
            if (list.length === 1) { toast(s("backup_restored")); go("form/" + list[0].id); }
            else { toast(s("backups_restored", list.length)); documents(); }
        } catch (e) { toast(s("backup_bad")); }
    });
    body.prepend(h("button", { class: "btn soft", style: { width: "100%" }, onClick: () => picker.click() }, s("backup_import")), picker);
    mount(h("div", { class: "screen" }, topbar(s("my_documents"), () => go("home")), bar, body));
    refresh();
}

/** Petite fenêtre de choix (liste d'options). */
function sheetBox(title, items, onCancel) {
    const back = h("div", { class: "dialog-back" });
    const close = () => back.remove();
    back.addEventListener("click", (e) => { if (e.target === back) { close(); onCancel(); } });
    back.appendChild(h("div", { class: "dialog stack" }, h("h3", {}, title), ...items,
        h("button", { class: "btn ghost", onClick: () => { close(); onCancel(); } }, s("cancel"))));
    document.body.appendChild(back);
    return close;
}

/** Enregistre un fichier (ou le partage si l'appareil le propose et que le téléchargement n'est pas possible). */
async function saveOrShare(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = h("a", { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast(s("file_saved"));
}

// ---------------------------------------------------------------- Remplir avec l'IA : règles par document
// Même tableau dans l'application Android (AiFill.kt). « full » : rédaction complète à partir d'une idée ;
// « facts » : rédaction, mais les faits réels restent [à compléter] ; absent : uniquement à partir des informations fournies.
const IDEA_RULE = {
    tpe: "full", expose: "full", questionnaire: "full", fiche: "full", suivi: "full",
    tp: "facts", memoire: "facts", stage: "facts", activites: "facts", motivation: "facts", pitch: "facts", lettre: "facts", note: "facts",
};
const IDEA_WIKI = ["tpe", "expose", "tp", "memoire"];
/** Champs d'identité et d'administration que l'IA ne remplit jamais à partir d'une idée (et références : on y met les vraies sources). */
const IDEA_SKIP = new Set(["institution", "org", "org_details", "faculty", "degree", "teacher", "supervisor", "supervisor_role", "supervisors", "tutor",
    "author", "author_info", "director", "jury", "date", "defense_date", "period", "city", "place", "sender", "sender_function", "sender_address",
    "sender_phone", "sender_email", "recipient", "company", "signatory", "signatory_function", "number", "reference", "copies", "attachments",
    "contact", "course", "chair", "secretary", "attendees", "absents", "references", "signature",
    "birth", "nationality", "marital", "license", "website"]);
const IDEA_SKIP_GROUPS = new Set(["members", "figures", "tables"]);
const TODO_RE = /\[(à compléter|to be completed|يُستكمل)\]/g;
const countTodo = (data) => {
    let n = 0;
    const scan = (v) => { const m = String(v || "").match(TODO_RE); if (m) n += m.length; };
    Object.values(data.values || {}).forEach(scan);
    Object.values(data.groups || {}).forEach((items) => (items || []).forEach((it) => Object.values(it).forEach(scan)));
    return n;
};

// ---------------------------------------------------------------- CV à barre latérale : disposition des rubriques
/** Modèle de CV avec colonne de côté (« Barre latérale foncée » ou « claire ») ? */
const sidebarCv = (type, data) => type.id === "cv" && /^cv_(dark|light)$/.test(themeFor(type, data).id);

/** Pour chaque rubrique déplaçable : Auto / Côté / Principal (valeurs place_<rubrique> du formulaire). */
function layoutRows(data, onChange) {
    const box = h("div", { class: "layout-rows" });
    const draw = () => box.replaceChildren(...CV_MOVABLE.map((sec) => {
        const cur = (data.values || {})["place_" + sec] || "auto";
        return h("div", { class: "layout-row" }, h("span", { class: "small" }, s("sec_" + sec)),
            h("div", { class: "chips seg3" }, ...[["auto", "place_auto"], ["side", "place_side"], ["main", "place_main"]].map(([v, k]) =>
                h("button", { type: "button", class: "chip" + (cur === v ? " on" : ""), onClick: () => {
                    data.values = data.values || {};
                    if (v === "auto") delete data.values["place_" + sec]; else data.values["place_" + sec] = v;
                    draw(); onChange();
                } }, s(k)))));
    }));
    draw();
    return box;
}

/** Choix de la police (formulaire et aperçu) : « police du thème » puis chaque police, écrite dans sa propre police. */
function fontRow(cur, onPick, oneLine = false) {
    const chips = [h("button", { type: "button", class: "chip" + (cur === "" ? " on" : ""), onClick: () => onPick("") }, s("font_theme"))];
    for (const f of FONTS) {
        const fam = f.file ? `"F-${f.id}", sans-serif` : f.id === "times" ? '"Times New Roman", serif' : "Arial, sans-serif";
        if (f.file) ensureFont(f.id);
        chips.push(h("button", { type: "button", class: "chip" + (cur === f.id ? " on" : ""), style: { fontFamily: fam }, onClick: () => onPick(f.id) }, f.label));
    }
    return h("div", { class: "chips" + (oneLine ? " one-line" : "") }, chips);
}

// ---------------------------------------------------------------- Formulaire

async function formScreen(id) {
    const draft = await Drafts.get(id);
    const type = draft && typeById(draft.typeId);
    if (!type) return go("home");
    let data = draft.data;
    data.groups = data.groups || {};
    data.values = data.values || {};
    let timer = null;
    const nameOf = () => { const f = type.fields.find((x) => x.required); return f ? String(data.values[f.id] || "").trim() : ""; };
    const persist = () => { draft.data = data; draft.name = nameOf(); return Drafts.save(draft); };
    const changed = () => { clearTimeout(timer); timer = setTimeout(persist, 600); };
    const setValue = (fid, v) => { data.values[fid] = v; changed(); };

    const root = h("div", { class: "screen" });
    const list = h("div", { class: "scroll stack" });
    let sectionsCache = null;
    const getSections = () => (sectionsCache = sectionsCache || sections(type, data, lang));

    function rerender() {
        const y = window.scrollY;
        sectionsCache = null;
        drawStep();
        window.scrollTo(0, y);
    }

    // --- aide de l'IA, rubrique par rubrique
    const clip = (v, n) => { const x = String(v || "").replace(/\[\[[^\]]*\]\]/g, "").replace(/\s*\n\s*/g, " / ").trim(); return x.length > n ? x.slice(0, n) + "…" : x; };
    const TEXTY = ["TEXT", "MULTILINE", "LIST", "CHOICE", "NUMBER", "DATE"];
    /** Résumé de ce qui est déjà rempli, pour que l'IA reste cohérente avec le document. */
    function aiContext(fid, item, gid) {
        const out = [];
        const one = (f, v) => {
            if (!TEXTY.includes(f.type) || f.id === fid || /^cv_(header|logo)/.test(f.id)) return;
            const val = f.type === "CHOICE" ? (f.options[parseInt(v, 10) || 0] ? tr(f.options[parseInt(v, 10) || 0]) : "") : v;
            if (String(val || "").trim()) out.push(`${tr(f.label)} : ${clip(val, 300)}`);
        };
        const top = [...type.fields, ...(type.supportsCover && data.cover ? type.coverFields || [] : [])];
        for (const f of top) one(f, data.values[f.id]);
        for (const g of type.groups) {
            const items = (data.groups[g.id] || []);
            if (g.id === gid && item) {
                for (const f of g.fields) one(f, item[f.id]);
                continue;
            }
            const rows = items.map((it) => g.fields.filter((f) => TEXTY.includes(f.type) && String(it[f.id] || "").trim()).map((f) => clip(it[f.id], 120)).join(" – ")).filter((x) => x);
            if (rows.length) out.push(`${tr(g.label)} : ${clip(rows.join(" | "), 400)}`);
        }
        return out.join("\n").slice(0, 3800);
    }
    /** Rubriques d'une ligne où l'IA a du sens (pas les noms, numéros, dates, adresses…). */
    const AI_LINE = new Set(["title", "doc_title", "subject", "theme", "caption", "closing", "salutation", "thanks", "note", "task", "q", "next", "job", "role", "speciality", "degree", "x_label", "y_label"]);
    /** Listes de noms, données de tableaux et adresses : l'IA n'y a rien à inventer. */
    const AI_SKIP = new Set(["absents", "attendees", "supervisors", "indicators", "data", "data_cols", "columns", "fields", "recipient", "sender_address", "director", "model", "attachments", "inst_top", "inst_bottom", "visas"]);
    const aiOk = (f) => (f.type === "MULTILINE" || f.type === "LIST" ? !f.id.startsWith("cv_") && !AI_SKIP.has(f.id) : f.type === "TEXT" && AI_LINE.has(f.id));
    const aiEnv = (f, item, gid) => ({
        s, lang, pro: Pro, onCredits: creditsDialog,
        aiCtx: () => ({ doc: tr(type.title), docId: id, field: tr(f.label), hint: f.hint ? tr(f.hint) : "", kind: f.type === "LIST" ? "list" : f.type === "MULTILINE" ? "text" : "line", context: aiContext(f.id, item, gid) }),
    });

    // --- champs
    function fieldInput(f, value, onChange, ex, onStructure, gid = null, item = null) {
        const label = tr(f.label) + (f.required ? " *" : "");
        const exText = ex ? tr(ex) : "";
        const help = [];
        if (f.hint) help.push(tr(f.hint));
        const short = ["TEXT", "PHONE", "EMAIL", "NUMBER", "DATE"].includes(f.type);
        const wrap = h("div", { class: "field" + (short ? " short" : "") });
        const helpEl = () => {
            if (!help.length && !exText) return null;
            return h("div", { class: "help" }, help.join("\n"), help.length && exText ? "\n" : "", exText ? [h("b", {}, s("example_prefix")), " " + exText.replace(/\n/g, " · ")] : "");
        };
        switch (f.type) {
            case "CHOICE": {
                const cur = parseInt(value, 10) || 0;
                wrap.append(h("span", { class: "label" }, label),
                    h("div", { class: "chips" }, f.options.map((o, i) => h("button", { type: "button", class: "chip" + (i === cur ? " on" : ""), onClick: () => { onChange(String(i)); onStructure(); } }, tr(o)))));
                return wrap;
            }
            case "IMAGE":
                wrap.append(h("span", { class: "label" }, label), imageInput(value, (v) => { onChange(v); onStructure(); }));
                return wrap;
            case "SECTION": {
                const sel = h("select", { class: "input" });
                const fill = () => {
                    const opts = getSections();
                    sel.replaceChildren(h("option", { value: "" }, "—"), ...opts.map((o) => h("option", { value: o, selected: o === value }, o)));
                    if (value && !opts.includes(value)) sel.appendChild(h("option", { value, selected: true }, value));
                };
                fill();
                sel.addEventListener("focus", () => { sectionsCache = null; fill(); });
                sel.addEventListener("change", () => { value = sel.value; onChange(sel.value); });
                wrap.append(h("label", {}, label), sel);
                return wrap;
            }
            default: {
                const multi = f.type === "MULTILINE" || f.type === "LIST";
                const attrs = { class: "input", placeholder: multi ? "" : exText.split("\n")[0], dir: "auto" };
                if (f.type === "PHONE") Object.assign(attrs, { type: "tel", inputmode: "tel", autocomplete: "tel" });
                else if (f.type === "EMAIL") Object.assign(attrs, { type: "email", inputmode: "email", autocomplete: "email" });
                else if (f.type === "NUMBER") Object.assign(attrs, { inputmode: "decimal" });
                const el = multi ? h("textarea", attrs) : h("input", attrs);
                el.value = value || "";
                if (multi) { el.placeholder = exText; el.rows = Math.min(10, Math.max(3, String(value || "").split("\n").length + 1)); }
                el.addEventListener("input", () => onChange(el.value));
                const withAi = aiOk(f);
                const env = aiEnv(f, item, gid);
                // Dictée vocale sur toutes les rubriques de texte ; mise au propre par l'IA là où l'IA est proposée
                const mic = ["PHONE", "EMAIL", "NUMBER", "DATE"].includes(f.type) ? null
                    : micButton(el, { s, lang, toast, onDone: withAi ? (a, b, said) => cleanOffer(el, a, b, said, env) : null });
                wrap.append(withAi || mic ? h("div", { class: "label-row" }, h("label", {}, label),
                    h("div", { class: "label-tools" }, mic, withAi ? aiButton(el, env) : null)) : h("label", {}, label), el);
                const he = helpEl();
                if (he) wrap.append(he);
                if (multi && gid !== "figures" && !f.id.startsWith("cv_") && !f.id.startsWith("inst_")) {
                    wrap.classList.add("wide-field");
                    wrap.append(richTools(el, {
                        rich: allowsImage(type, f), values: data.values, setValue: (k, v) => { data.values[k] = v; changed(); },
                        s, tr, chartTypes: CHART_TYPES_ALL, Images, toast, lang, pro: Pro, noAi: withAi, ...aiEnv(f, item, gid),
                    }));
                }
                return wrap;
            }
        }
    }

    function imageInput(ref, onChange) {
        const box = h("div");
        const file = h("input", { type: "file", accept: "image/*", class: "hidden" });
        file.addEventListener("change", async () => {
            const f = file.files && file.files[0];
            if (!f) return;
            toast(s("importing"), 1500);
            try { const id = await Images.importFile(f); if (ref) Images.remove(ref); onChange(id); }
            catch (e) { toast(s("image_error")); }
        });
        const pick = () => file.click();
        if (!ref) {
            box.append(h("button", { type: "button", class: "img-add", onClick: pick }, icon("photo"), s("choose_image")), file);
        } else {
            const img = h("img", { alt: "" });
            Images.url(ref).then((u) => { if (u) img.src = u; });
            box.append(h("div", { class: "img-box" }, img,
                h("div", { class: "img-actions" },
                    h("button", { type: "button", class: "btn soft", onClick: pick }, s("change_image")),
                    h("button", { type: "button", class: "btn ghost", onClick: () => { Images.remove(ref); onChange(""); } }, s("remove")))), file);
        }
        return box;
    }

    function rubricImage(values, fid, onSet) {
        const ref = values[imgKey(fid)] || "";
        const wrap = h("div", { class: "rubric-img" });
        if (!ref) {
            const file = h("input", { type: "file", accept: "image/*", class: "hidden" });
            file.addEventListener("change", async () => {
                const f = file.files && file.files[0];
                if (!f) return;
                toast(s("importing"), 1500);
                try { onSet(imgKey(fid), await Images.importFile(f)); rerender(); } catch (e) { toast(s("image_error")); }
            });
            wrap.append(h("button", { type: "button", class: "img-add", onClick: () => file.click() }, icon("photo"), s("add_section_image")), file);
        } else {
            const cap = h("input", { class: "input", placeholder: s("image_caption"), dir: "auto" });
            cap.value = values[capKey(fid)] || "";
            cap.addEventListener("input", () => onSet(capKey(fid), cap.value));
            wrap.append(h("div", { class: "label" }, s("section_image")),
                imageInput(ref, (v) => { onSet(imgKey(fid), v); rerender(); }),
                h("div", { style: { marginTop: "8px" } }, cap));
        }
        return wrap;
    }

    // --- remplissage automatique par l'IA (texte, photo, PDF ou Word)
    const FILL_TYPES = ["TEXT", "MULTILINE", "LIST", "DATE", "NUMBER", "PHONE", "EMAIL", "CHOICE"];
    function fillSchema(idea) {
        const field = (f) => {
            const o = { id: f.id, label: tr(f.label), type: f.type };
            if (f.required) o.required = true;
            if (f.hint) o.hint = tr(f.hint);
            if (f.type === "CHOICE") o.options = f.options.map(tr);
            return o;
        };
        const keep = (f) => FILL_TYPES.includes(f.type) && !(idea && (IDEA_SKIP.has(f.id) || f.id.startsWith("cv_")));
        const main = [...type.fields, ...(type.supportsCover && data.cover ? type.coverFields || [] : [])].filter(keep);
        return {
            document: tr(type.title),
            fields: main.map(field),
            groups: type.groups.filter((g) => !(idea && IDEA_SKIP_GROUPS.has(g.id)))
                .map((g) => ({ id: g.id, label: tr(g.label), fields: g.fields.filter(keep).map(field) })),
        };
    }

    /** Ajoute les vraies sources (Wikipédia) : dans le champ Références, ou en dernière diapositive. */
    function addSources(sources, replace) {
        if (!sources || !sources.length) return 0;
        const lines = sources.map((x) => `${x.title} — ${x.url}`);
        if (type.fields.some((f) => f.id === "references")) {
            const cur = replace ? "" : String(data.values.references || "").trim();
            data.values.references = [cur, ...lines.filter((l) => !cur.includes(l))].filter((x) => x).join("\n");
            return lines.length;
        }
        const g = type.groups.find((x) => x.id === "slides");
        if (g) {
            const items = data.groups.slides || (data.groups.slides = []);
            items.push({ title: s("fill_sources_title"), points: lines.join("\n") });
            return lines.length;
        }
        return 0;
    }

    /** Photo réduite à 1600 px (JPEG) pour un envoi rapide, même avec une connexion moyenne. */
    function shrinkImage(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
                const c = document.createElement("canvas");
                c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
                const ctx = c.getContext("2d");
                ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
                ctx.drawImage(img, 0, 0, c.width, c.height);
                URL.revokeObjectURL(url);
                resolve(c.toDataURL("image/jpeg", 0.85));
            };
            img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("image")); };
            img.src = url;
        });
    }
    const readDataUrl = (file) => new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result); r.onerror = () => reject(r.error);
        r.readAsDataURL(file);
    });
    const DOC_MIME = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };

    /** Place les réponses de l'IA dans le formulaire. Renvoie le nombre de champs remplis. */
    function applyFill(res, replace) {
        let n = 0;
        const choiceOk = (f, v) => f.type !== "CHOICE" || (/^\d+$/.test(v) && +v < f.options.length);
        const all = [...type.fields, ...(type.coverFields || [])];
        for (const [id, v] of Object.entries(res.values || {})) {
            const f = all.find((x) => x.id === id);
            if (!f || !choiceOk(f, v)) continue;
            if (!replace && String(data.values[id] || "").trim()) continue;
            data.values[id] = v; n++;
        }
        for (const g of type.groups) {
            const got = ((res.groups || {})[g.id] || []).map((it) => {
                const o = {};
                for (const f of g.fields) if (it[f.id] != null && choiceOk(f, it[f.id])) o[f.id] = it[f.id];
                return o;
            }).filter((o) => Object.keys(o).length && g.fields.every((f) => !f.required || String(o[f.id] || "").trim()));
            if (!got.length) continue;
            const kept = replace ? [] : (data.groups[g.id] || []).filter((it) => Object.values(it).some((x) => String(x || "").trim()));
            data.groups[g.id] = [...kept, ...got];
            n += got.reduce((a, o) => a + Object.keys(o).length, 0);
        }
        return n;
    }

    function fillDialog(preset) {
        if (!preset || !preset.mode) preset = null; // appelé aussi comme gestionnaire de clic
        if (!Pro.online()) { toast(s("pro_offline")); return; }
        const rule = IDEA_RULE[type.id] || "";
        let mode = preset && preset.mode === "idea" && rule ? "idea" : "info", level = "lycee", length = "moyen";
        const files = [];
        const back = h("div", { class: "dialog-back" });
        const close = () => back.remove();
        const text = h("textarea", { class: "input", rows: 6, dir: "auto" });
        const textLabel = h("label", { class: "label" });
        const picker = h("input", { type: "file", multiple: true, class: "hidden", accept: "image/*,.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
        const chips = h("div", { class: "chips" });
        const replace = h("input", { type: "checkbox" });
        const wiki = h("input", { type: "checkbox" });
        wiki.checked = IDEA_WIKI.includes(type.id);
        const err = h("div", { class: "small danger-t" });
        const drawChips = () => chips.replaceChildren(...files.map((f, i) => h("button", { type: "button", class: "chip on", onClick: () => { files.splice(i, 1); drawChips(); } }, "✕ " + f.name)));
        picker.addEventListener("change", async () => {
            err.textContent = "";
            for (const f of [...(picker.files || [])]) {
                if (files.length >= 4) break;
                const ext = (f.name.split(".").pop() || "").toLowerCase();
                try {
                    if (f.type.startsWith("image/")) files.push({ name: f.name, data: await shrinkImage(f) });
                    else if (DOC_MIME[ext]) {
                        if (f.size > 8 * 1024 * 1024) { err.textContent = s("fill_too_big", f.name); continue; }
                        const d = await readDataUrl(f);
                        files.push({ name: f.name, data: d.replace(/^data:[^;,]*/, "data:" + DOC_MIME[ext]) });
                    } else err.textContent = s("fill_bad_type", f.name);
                } catch (e) { err.textContent = s("fill_bad_type", f.name); }
            }
            picker.value = "";
            drawChips();
        });
        const choiceRow = (opts, get, set) => {
            const row = h("div", { class: "chips" });
            const draw = () => row.replaceChildren(...opts.map(([v, k]) => h("button", { type: "button", class: "chip" + (get() === v ? " on" : ""), onClick: () => { set(v); draw(); } }, s(k))));
            draw();
            return row;
        };
        const ideaBox = h("div", { class: "stack-s" },
            h("div", { class: "label" }, s("fill_level")),
            choiceRow([["college", "fill_level_college"], ["lycee", "fill_level_lycee"], ["universite", "fill_level_univ"], ["pro", "fill_level_pro"]], () => level, (v) => { level = v; }),
            h("div", { class: "label" }, s("fill_length")),
            choiceRow([["court", "fill_length_short"], ["moyen", "fill_length_medium"], ["long", "fill_length_long"]], () => length, (v) => { length = v; }),
            h("label", { class: "row", style: { gap: "10px" } }, wiki, h("span", { class: "small" }, s("fill_wiki"))));
        const sub = h("div", { class: "small muted" });
        const filesBtnLabel = h("span");
        const filesHint = h("div", { class: "small muted" });
        const tabs = h("div", { class: "chips seg" });
        let drawGo = () => {};
        const drawMode = () => {
            const idea = mode === "idea";
            tabs.replaceChildren(...[["info", "fill_tab_info"], ["idea", "fill_tab_idea"]].map(([m, k]) => h("button", { type: "button", class: "chip" + (mode === m ? " on" : ""), onClick: () => { mode = m; drawMode(); } }, s(k))));
            sub.textContent = idea ? s(rule === "full" ? "fill_idea_sub_full" : "fill_idea_sub_facts") : s("fill_sub");
            textLabel.textContent = idea ? s("fill_idea_label") : s("fill_text_label");
            text.placeholder = hintOf(type.id, lang, idea ? "idea" : "info") || (idea ? s("fill_idea_ph") : s("fill_text_ph"));
            filesBtnLabel.textContent = idea ? s("fill_idea_files") : s("fill_files");
            filesHint.textContent = s("fill_files_hint");
            ideaBox.style.display = idea ? "" : "none";
            err.textContent = "";
            drawGo();
        };
        const body = h("div", { class: "stack-s" },
            rule ? tabs : null,
            sub, h("div", { class: "label-row" }, textLabel, h("div", { class: "label-tools" }, micButton(text, { s, lang, toast, onDone: null }))), text, ideaBox,
            h("button", { type: "button", class: "img-add", onClick: () => picker.click() }, icon("photo"), filesBtnLabel), picker,
            filesHint, chips,
            h("label", { class: "row", style: { gap: "10px", marginTop: "6px" } }, replace, h("span", { class: "small" }, s("fill_replace"))),
            err);
        drawMode();
        const go = h("button", {}, s("fill_go"));
        const longNote = h("div", { class: "small long-note" });
        err.before(longNote);
        drawGo = () => {
            const lt = mode === "idea" ? Pro.longTarget(text.value) : { extra: 0, words: 0, pages: 0 };
            go.textContent = s("fill_go") + " · " + (Pro.hasPass(id) ? s("memo_included") : s("cost_n", (mode === "idea" ? Pro.FILL_COST.idea : Pro.FILL_COST.info) + lt.extra));
            longNote.textContent = lt.words > Pro.FREE_WORDS ? s("long_note", lt.pages ? s("long_pages", lt.pages) : s("long_words", lt.words)) : "";
        };
        text.addEventListener("input", () => drawGo());
        go.addEventListener("click", async () => {
            const idea = mode === "idea";
            if (idea && !text.value.trim()) { err.textContent = s("fill_idea_empty"); return; }
            if (!text.value.trim() && !files.length) { err.textContent = s("fill_empty"); return; }
            err.textContent = "";
            go.disabled = true;
            const wait = h("div", { class: "row" }, h("div", { class: "spinner" }), h("span", {}, s(idea ? "fill_idea_working" : "fill_working")));
            body.appendChild(wait);
            try {
                const opts = { docId: id, ...(idea ? { mode: "idea", rule, level, length, wiki: wiki.checked } : {}) };
                const res = await Pro.fill(fillSchema(idea), text.value.trim(), files, lang, opts);
                let n = applyFill(res, replace.checked);
                if (idea) n += addSources(res.sources, replace.checked);
                if (!n) { wait.remove(); go.disabled = false; err.textContent = s("fill_none"); return; }
                if (res.expand) {
                    // Long document : la suite est rédigée partie par partie, avec la progression à l'écran
                    data.longJob = { ...res.expand, topic: text.value.trim().slice(0, 1200) };
                    changed();
                    wait.remove();
                    await longWrite(body);
                }
                changed(); close();
                if (stepKey === "start") move(1); else rerender();
                const todo = countTodo(data);
                toast(todo ? s("fill_done_todo", n, todo) : s("fill_done", n), 6000);
            } catch (e) {
                wait.remove(); go.disabled = false;
                if (e.status === 402) { err.textContent = s("credits_need", e.data.need, e.data.credits, Math.max(1, e.data.need - e.data.credits)); creditsDialog(e.data.need, e.data.credits); }
                else err.textContent = s("ai_error", e.message);
            }
        });
        if (preset) {
            text.value = preset.text || "";
            files.push(...(preset.files || []).slice(0, 4));
            drawChips();
            replace.checked = !!preset.replace;
        }
        drawGo();
        back.appendChild(h("div", { class: "dialog wide", role: "dialog" }, h("h3", {}, s("fill_title")), body,
            h("div", { class: "actions" }, h("button", { onClick: close }, s("cancel")), go)));
        back.addEventListener("click", (e) => { if (e.target === back) close(); });
        document.body.appendChild(back);
        text.focus();
    }

    // --- Pack Mémoire, accompagnement (sujet, problématique, plan) et kit soutenance
    function memoCard() {
        const box = h("div", { class: "card memo-card stack-s" });
        const draw = () => {
            if (Pro.hasPass(id)) {
                box.replaceChildren(h("div", { class: "title-m" }, "✓ ", s("memo_active")), h("div", { class: "small muted" }, s("memo_active_sub")));
                return;
            }
            const use = Pro.memoLeft() > 0;
            box.replaceChildren(
                h("div", { class: "row", style: { alignItems: "baseline", gap: "8px" } }, h("div", { class: "title-m grow" }, s("memo_title")), h("b", { class: "memo-price" }, s("memo_price"))),
                h("ul", { class: "small memo-list" }, ...["memo_f1", "memo_f2", "memo_f3", "memo_f4"].map((k) => h("li", {}, s(k)))),
                h("button", { class: "btn", style: { width: "100%" }, onClick: async () => {
                    if (!Pro.online()) { toast(s("pro_offline")); return; }
                    try {
                        if (use) { await Pro.passUse(id); toast(s("memo_ok")); draw(); rerender(); }
                        else { await persist(); await Pro.buyMemo(id); }
                    } catch (e) { toast(s("net_error", e.message)); }
                } }, s(use ? "memo_use" : "memo_buy")));
        };
        draw();
        return box;
    }

    /** Petite fenêtre d'IA : envoie un texte, montre le résultat avec « Copier » et une action. */
    async function memoAi(title, task, text, onUse, useLabel) {
        const body = h("div", { class: "stack-s" }, h("div", { class: "row" }, h("div", { class: "spinner" }), h("span", {}, s("ai_working"))));
        const back = h("div", { class: "dialog-back" });
        const close = () => back.remove();
        back.appendChild(h("div", { class: "dialog wide", role: "dialog" }, h("h3", {}, title), body, h("div", { class: "actions" }, h("button", { onClick: close }, s("cancel")))));
        document.body.appendChild(back);
        try {
            const r = await Pro.aiField(task, text, lang, { docId: id, doc: tr(type.title) });
            const out = String(r.text || "").trim();
            body.replaceChildren(h("div", { class: "rich-ai memo-out" }, out),
                r.charged ? h("div", { class: "small muted" }, s("ai_charged", r.charged)) : null,
                h("div", { class: "row", style: { flexWrap: "wrap", gap: "8px" } },
                    onUse ? h("button", { class: "btn", onClick: () => { onUse(out); close(); } }, useLabel) : null,
                    h("button", { class: "btn soft", onClick: async () => { try { await navigator.clipboard.writeText(out); toast(s("copied")); } catch (e) { /* copie refusée */ } } }, s("copy"))));
        } catch (e) {
            body.replaceChildren(h("div", { class: "small danger-t" }, e.status === 402 && e.data ? s("ai_need", e.data.need) : s("ai_error", e.message)));
            if (e.status === 402 && e.data) creditsDialog(e.data.need, e.data.credits);
        }
    }

    /** Résumé du mémoire envoyé à l'IA pour le kit soutenance. */
    function memoSummary() {
        const v = data.values, out = [];
        const add = (label, x, n = 600) => { const t = String(x || "").replace(/\[\[[^\]]*\]\]/g, "").trim(); if (t) out.push(label + " : " + t.slice(0, n)); };
        add("Titre", v.title, 300); add("Diplôme", [v.degree, v.speciality].filter(Boolean).join(", "), 200);
        add("Résumé", v.resume, 1500); add("Introduction", v.intro, 1200);
        (data.groups.chapters || []).forEach((c, i) => add(`Chapitre ${i + 1}`, (c.title || "") + " — " + String(c.content || "").replace(/\s+/g, " "), 500));
        add("Conclusion", v.conclusion, 1000);
        return out.join("\n").slice(0, 5800);
    }

    let memoOpen = false;
    function memoHelper() {
        const field = h("input", { class: "input", placeholder: s("memo_topic_ph") });
        const step = (label, sub, onClick) => h("button", { type: "button", class: "ai-choice", onClick }, h("b", {}, label), h("span", { class: "small muted" }, sub));
        const applyPlan = (txt) => {
            const chapters = [];
            for (const line of txt.split("\n")) {
                const l = line.trim();
                if (/^##\s+/.test(l)) chapters.push({ title: l.replace(/^##\s+/, "").replace(/^(chapitre|chapter)\s*\d*\s*[:.–-]\s*/i, ""), content: "" });
                else if (/^#\s+/.test(l) && chapters.length) chapters[chapters.length - 1].content += (chapters[chapters.length - 1].content ? "\n\n" : "") + l;
            }
            if (!chapters.length) { toast(s("ai_error", "plan")); return; }
            data.groups.chapters = chapters; changed(); rerender(); toast(s("memo_plan_ok", chapters.length));
        };
        const det = h("details", { class: "card memo-helper", open: memoOpen },
            h("summary", { class: "title-m" }, s("memo_helper")),
            h("div", { class: "stack-s", style: { marginTop: "10px" } },
                h("div", { class: "small muted" }, s("memo_helper_sub")),
                h("div", { class: "label" }, s("memo_topic_label")), field,
                step(s("memo_s1"), s("memo_s1_sub"), () => {
                    if (!field.value.trim()) { toast(s("memo_topic_empty")); field.focus(); return; }
                    memoAi(s("memo_s1"), "topics", field.value.trim(), (t) => { const first = t.split("\n").map((x) => x.trim()).filter(Boolean)[0]; if (first && !data.values.title) { data.values.title = first; changed(); rerender(); } }, s("memo_use_first"));
                }),
                step(s("memo_s2"), s("memo_s2_sub"), () => {
                    const subj = data.values.title || field.value.trim();
                    if (!subj) { toast(s("memo_title_empty")); return; }
                    memoAi(s("memo_s2"), "problem", subj, (t) => { data.values.intro = [String(data.values.intro || "").trim(), t].filter(Boolean).join("\n\n"); changed(); rerender(); }, s("memo_put_intro"));
                }),
                step(s("memo_s3"), s("memo_s3_sub"), () => {
                    const subj = data.values.title || field.value.trim();
                    if (!subj) { toast(s("memo_title_empty")); return; }
                    memoAi(s("memo_s3"), "plan", subj + (data.values.intro ? "\n\n" + String(data.values.intro).slice(0, 2000) : ""), applyPlan, s("memo_put_plan"));
                }),
                step(s("memo_s4"), s("memo_s4_sub"), () => ((data.groups.chapters || []).some((c) => /^#\s/m.test(c.content || "")) ? writePlanned() : fillDialog())),
                h("div", { class: "title-m", style: { marginTop: "8px" } }, s("kit_title")),
                h("div", { class: "small muted" }, s("kit_sub")),
                step(s("kit_jury"), s("kit_jury_sub"), () => memoAi(s("kit_jury"), "jury", memoSummary())),
                step(s("kit_speech"), s("kit_speech_sub"), () => memoAi(s("kit_speech"), "speech", "Durée : 15 minutes\n\n" + memoSummary())),
                step(s("kit_slides"), s("kit_slides_sub"), () => kitSlides())));
        det.addEventListener("toggle", () => { memoOpen = det.open; });
        return det;
    }

    /** Rédaction du mémoire à partir du plan déjà créé : le nombre de pages, puis chaque sous-partie à sa place. */
    function writePlanned() {
        const pagesIn = h("input", { class: "input", type: "number", min: "10", max: "400", value: "50", inputmode: "numeric" });
        const note = h("div", { class: "small long-note" });
        const body = h("div", { class: "stack-s" }, h("div", { class: "small muted" }, s("memo_pages_sub")), h("div", { class: "label" }, s("memo_pages")), pagesIn, note);
        const back = h("div", { class: "dialog-back" });
        const close = () => back.remove();
        const go = h("button", {}, s("fill_go"));
        const draw = () => {
            const lt = Pro.longTarget(`${pagesIn.value} pages`);
            go.textContent = s("fill_go") + " · " + (Pro.hasPass(id) ? s("memo_included") : s("cost_n", Pro.FILL_COST.idea + lt.extra));
        };
        pagesIn.addEventListener("input", draw); draw();
        go.addEventListener("click", async () => {
            const n = Math.max(5, Math.min(400, parseInt(pagesIn.value, 10) || 0));
            if (!Pro.online()) { toast(s("pro_offline")); return; }
            go.disabled = true;
            const wait = h("div", { class: "row" }, h("div", { class: "spinner" }), h("span", {}, s("fill_idea_working")));
            body.appendChild(wait);
            const plan = (data.groups.chapters || []).map((c, i) => `Chapitre ${i + 1} : ${c.title || ""}\n${String(c.content || "").split("\n").filter((l) => /^#\s/.test(l)).join("\n")}`).join("\n");
            const keepIds = ["resume", "abstract", "keywords", "keywords_en", "intro", "conclusion", "perspectives", "dedication", "thanks"];
            const schema = { document: tr(type.title), fields: type.fields.filter((f) => keepIds.includes(f.id) && !String(data.values[f.id] || "").trim()).map((f) => ({ id: f.id, label: tr(f.label), type: f.type })), groups: [] };
            const idea = `Mémoire de ${n} pages.\nTitre : ${data.values.title || ""}\n${String(data.values.intro || "").slice(0, 1500)}\nPlan :\n${plan}`;
            try {
                const res = await Pro.fill(schema, idea, [], lang, { mode: "idea", rule: IDEA_RULE[type.id] || "facts", level: "universite", length: "long", docId: id });
                applyFill(res, false);
                data.longJob = res.expand ? { ...res.expand, topic: idea.slice(0, 1200) } : null;
                if (!data.longJob) delete data.longJob;
                changed();
                wait.remove();
                if (data.longJob) await longWrite(body);
                close(); rerender();
                toast(s("memo_written"), 6000);
            } catch (e) {
                wait.remove(); go.disabled = false;
                if (e.status === 402 && e.data) creditsDialog(e.data.need, e.data.credits); else toast(s("ai_error", e.message));
            }
        });
        back.appendChild(h("div", { class: "dialog", role: "dialog" }, h("h3", {}, s("memo_s4")), body, h("div", { class: "actions" }, h("button", { onClick: close }, s("cancel")), go)));
        document.body.appendChild(back);
        pagesIn.focus();
    }

    /** Diapositives de soutenance : nouveau document « exposé » rempli par l'IA à partir du mémoire. */
    async function kitSlides() {
        const slidesType = typeById("expose");
        if (!slidesType || !String(data.values.title || "").trim()) { toast(s("memo_title_empty")); return; }
        const d = { id: Drafts.newId(), typeId: slidesType.id, name: "", data: blank(slidesType, lang), created: Date.now() };
        const back = h("div", { class: "dialog-back" });
        back.appendChild(h("div", { class: "dialog", role: "dialog" }, h("h3", {}, s("kit_slides")), h("div", { class: "row" }, h("div", { class: "spinner" }), h("span", {}, s("fill_idea_working")))));
        document.body.appendChild(back);
        try {
            if (Pro.hasPass(id)) await Pro.passLink(id, d.id).catch(() => {});
            const schema = { document: tr(slidesType.title), fields: slidesType.fields.filter((f) => ["TEXT", "MULTILINE", "LIST"].includes(f.type)).map((f) => ({ id: f.id, label: tr(f.label), type: f.type })),
                groups: slidesType.groups.map((g) => ({ id: g.id, label: tr(g.label), fields: g.fields.filter((f) => ["TEXT", "MULTILINE", "LIST"].includes(f.type)).map((f) => ({ id: f.id, label: tr(f.label), type: f.type })) })) };
            const res = await Pro.fill(schema, "Diapositives de soutenance de mémoire, 12 diapositives, pour présenter ce mémoire au jury en 15 minutes :\n" + memoSummary(), [], lang, { mode: "idea", rule: "full", level: "universite", length: "moyen", docId: d.id });
            Object.assign(d.data.values, res.values || {});
            for (const [g, items] of Object.entries(res.groups || {})) d.data.groups[g] = items;
            d.name = String(d.data.values.title || data.values.title || "").slice(0, 80);
            await Drafts.save(d);
            back.remove();
            toast(s("kit_slides_ok"));
            go("form/" + d.id);
        } catch (e) {
            back.remove();
            if (e.status === 402 && e.data) creditsDialog(e.data.need, e.data.credits); else toast(s("ai_error", e.message));
        }
    }

    // --- rédaction par étapes des longs documents (mémoire de 200 pages…)
    const LONG_SMALL = /intro|conclu|resume|abstract|dedica|remerc|thanks|summary/;
    function longParts() {
        const parts = [];
        for (const f of type.fields) if (f.type === "MULTILINE" && !f.id.startsWith("cv_")) {
            parts.push({ label: tr(f.label), small: LONG_SMALL.test(f.id), get: () => String(data.values[f.id] || ""), set: (v) => { data.values[f.id] = v; } });
        }
        for (const g of type.groups) if (g.id !== "figures") for (const f of g.fields.filter((x) => x.type === "MULTILINE")) {
            (data.groups[g.id] || []).forEach((it, i) => {
                const name = `${tr(g.itemLabel)} ${i + 1}${it.title ? " : " + it.title : ""}`;
                const heads = String(it[f.id] || "").split("\n").filter((l) => /^#\s/.test(l)).length;
                if (heads < 2) {
                    parts.push({ label: `${name} — ${tr(f.label)}`, small: false, get: () => String(it[f.id] || ""), set: (v) => { it[f.id] = v; } });
                    return;
                }
                // Chapitre déjà découpé (plan) : chaque sous-partie « # Titre » est rédigée à sa place
                const split = () => String(it[f.id] || "").split(/\n(?=#\s)/);
                for (let k = 0; k < split().length; k++) {
                    parts.push({
                        label: `${name} — ${(split()[k] || "").split("\n")[0].replace(/^#\s+/, "")}`, small: false, section: true,
                        get: () => split()[k] || "",
                        set: (v) => { const all = split(); all[k] = v.replace(/\s+$/, "") + "\n"; it[f.id] = all.join("\n"); },
                    });
                }
            });
        }
        // On n'allonge que ce qui est commencé (texte ou titre de sous-partie)
        return parts.filter((p) => p.get().trim());
    }
    const countWords = (x) => (String(x || "").match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || []).length;

    /** Rédige la suite du long document jusqu'au nombre de mots visé. box : là où afficher la progression. */
    async function longWrite(box) {
        const job = data.longJob;
        if (!job) return;
        const bar = h("div", { class: "long-bar" }, h("span"));
        const label = h("div", { class: "small" });
        const panel = h("div", { class: "long-panel stack-s" }, h("div", { class: "title-m" }, s("long_title")), bar, label, h("div", { class: "small muted" }, s("long_keep_open")));
        box.appendChild(panel);
        const total = () => longParts().reduce((a, p) => a + countWords(p.get()), 0);
        const show = (part) => {
            const pct = Math.min(100, Math.round((total() / job.words) * 100));
            bar.firstChild.style.width = pct + "%";
            label.textContent = s("long_progress", pct) + (part ? " — " + part : "");
        };
        let fails = 0, rounds = 0, left = 1;
        const pagesNow = async () => { try { return (await preview(type, data, lang)).pages.length; } catch (e) { return 0; } };
        for (;;) {
        while (left > 0 && total() < job.words * 0.97) {
            const parts = longParts();
            if (!parts.length) break;
            const weight = parts.reduce((a, p) => a + (p.small ? 0.4 : 1), 0);
            const goal = (p) => (job.words * (p.small ? 0.4 : 1)) / weight;
            // la partie la plus en retard sur sa part
            const p = parts.reduce((a, b) => (countWords(b.get()) / goal(b) < countWords(a.get()) / goal(a) ? b : a));
            const add = Math.max(200, Math.min(2500, Math.round(goal(p) - countWords(p.get())) || 600));
            show(p.label);
            try {
                const r = await Pro.expandPart(job.job, { doc: tr(type.title), topic: job.topic, label: p.label, text: p.get(), add, lang });
                if (!String(r.text || "").trim()) break;
                p.set(p.get().replace(/\s+$/, "") + "\n\n" + r.text.trim());
                fails = 0;
                changed();
                left = r.left;
            } catch (e) {
                if (e.status === 410) { left = 0; break; }
                if (++fails >= 3) { label.textContent = s("long_paused"); toast(s("long_paused"), 6000); return; }
                await new Promise((res) => setTimeout(res, 3000));
            }
        }
        // Nombre de pages demandé : on compte les vraies pages de l'aperçu et on complète s'il en manque
        if (!job.pages || left <= 0 || rounds++ >= 4) break;
        label.textContent = s("long_checking");
        const n = await pagesNow();
        if (!n || n >= job.pages * 0.97) break;
        const perPage = total() / Math.max(1, n);
        job.words = Math.round(total() + (job.pages - n) * perPage * 1.02);
        data.longJob = job; changed();
        }
        show("");
        delete data.longJob;
        changed();
        panel.remove();
    }

    // --- thème et police
    function themePicker() {
        const slides = type.module === "SLIDES", cv = type.id === "cv";
        const row = themeRow(type, data, (id) => { data.theme = id; changed(); rerender(); });
        return h("div", {}, h("div", { class: "title-m" }, s(cv ? "cv_model_title" : slides ? "slide_theme_title" : "theme_title")),
            h("div", { class: "small muted", style: { marginBottom: "8px" } }, s(cv ? "cv_model_sub" : slides ? "slide_theme_sub" : "theme_sub")), row);
    }

    function layoutPicker() {
        return h("div", {}, h("div", { class: "title-m", style: { marginTop: "14px" } }, s("layout_title")),
            h("div", { class: "small muted", style: { marginBottom: "8px" } }, s("layout_sub")),
            layoutRows(data, () => changed()));
    }

    function colorPicker() {
        return h("div", {}, h("div", { class: "title-m", style: { marginTop: "14px" } }, s("color_title")),
            h("div", { class: "small muted", style: { marginBottom: "8px" } }, s("color_sub")),
            colorRow(type, data, s("color_auto"), (hex) => { data.color = hex; changed(); rerender(); }));
    }

    function sizePicker() {
        return h("div", {}, h("div", { class: "title-m", style: { marginTop: "14px" } }, s("size_title")),
            h("div", { class: "small muted" }, s("size_sub")),
            sizeRow(data, null, (v) => { data.scale = v; changed(); }));
    }

    function tablePicker() {
        return h("div", {}, h("div", { class: "title-m", style: { marginTop: "14px" } }, s("tables_title")),
            h("div", { class: "small muted", style: { marginBottom: "8px" } }, s("tables_sub")),
            tableRow(data, [s("tables_color"), s("tables_academic"), s("tables_grid")], (id) => { data.tables = id; changed(); rerender(); }));
    }

    function fontPicker() {
        return h("div", {}, h("div", { class: "title-m", style: { marginTop: "14px" } }, s("font_title")),
            h("div", { class: "small muted", style: { marginBottom: "8px" } }, s("font_hint")),
            fontRow(data.font || "", (id) => { data.font = id; changed(); rerender(); }));
    }

    // --- groupes
    function groupInput(g) {
        const items = data.groups[g.id] || (data.groups[g.id] = []);
        const out = h("div", {}, h("div", { class: "group-title" }, tr(g.label)));
        if (g.columns && g.columns.length) {
            const on = columnsOn(data.values, g);
            out.appendChild(h("div", { class: "small muted", style: { marginBottom: "6px" } }, s("columns_shown")));
            out.appendChild(h("div", { class: "chips", style: { marginBottom: "12px" } }, g.columns.map((col, i) => h("button", {
                type: "button", class: "chip" + (on[i] ? " on" : ""),
                onClick: () => {
                    const next = on.slice(); next[i] = !next[i];
                    if (!next.some((x) => x)) return;
                    setValue(`${g.id}_cols`, next.map((x) => (x ? "1" : "0")).join("")); rerender();
                },
            }, (on[i] ? "✓ " : "") + tr(col)))));
        }
        items.forEach((item, index) => {
            const card = h("div", { class: "card", style: { marginBottom: "12px" } },
                h("div", { class: "item-head" },
                    h("div", { class: "title-m" }, `${tr(g.itemLabel)} ${index + 1}`),
                    index > 0 ? h("button", { class: "icon-btn", "aria-label": s("move_up"), onClick: () => { items.splice(index - 1, 0, items.splice(index, 1)[0]); changed(); rerender(); } }, icon("up")) : null,
                    index < items.length - 1 ? h("button", { class: "icon-btn", "aria-label": s("move_down"), onClick: () => { items.splice(index + 1, 0, items.splice(index, 1)[0]); changed(); rerender(); } }, icon("down")) : null,
                    h("button", { class: "icon-btn", "aria-label": s("remove"), onClick: () => { items.splice(index, 1); changed(); rerender(); } }, icon("close"))));
            for (const f of g.fields.filter((x) => isVisible(x, item))) {
                card.appendChild(fieldInput(f, item[f.id] || "", (v) => { item[f.id] = v; changed(); }, example(type.id, g.id, f.id), rerender, g.id, item));
                if (g.id !== "figures" && allowsImage(type, f)) card.appendChild(rubricImage(item, f.id, (k, v) => { item[k] = v; changed(); }));
            }
            out.appendChild(card);
        });
        out.appendChild(h("button", { class: "btn soft add-btn", onClick: () => { items.push({}); changed(); rerender(); } }, icon("add"), s("add_item", tr(g.itemLabel))));
        return out;
    }

    // --- formulaire étape par étape : une question à la fois
    function styleCard() {
        const style = h("div", { class: "stack" }, themePicker(), sidebarCv(type, data) ? layoutPicker() : null, colorPicker(), sizePicker(), type.id !== "cv" && type.module !== "SLIDES" ? tablePicker() : null, fontPicker());
        return style;
    }
    function buildSteps() {
        const steps = [];
        steps.push({ key: "start", title: s("wiz_start"), build: () => {
            const nodes = [h("h2", { class: "wiz-q" }, s("wiz_start"))];
            if (type.module === "SLIDES") nodes.push(formatChooser(data, () => changed()));
            if (data.longJob) {
                const box = h("div", { class: "card stack-s long-resume" });
                const btn = h("button", { class: "btn", onClick: async () => { btn.remove(); await longWrite(box); rerender(); } }, s("long_resume"));
                box.append(h("div", { class: "title-m" }, s("long_title")), h("div", { class: "small muted" }, s("long_resume_sub")), btn);
                nodes.push(box);
            }
            nodes.push(
                h("button", { type: "button", class: "wiz-choice ai", onClick: () => fillDialog() },
                    h("span", { class: "wc-ic", "aria-hidden": "true" }, "✨"),
                    h("span", { class: "grow" }, h("span", { class: "wc-t" }, s("wiz_ai")), h("span", { class: "wc-s" }, s("wiz_ai_sub")))),
                h("button", { type: "button", class: "wiz-choice", onClick: () => move(1) },
                    h("span", { class: "wc-ic", "aria-hidden": "true" }, icon("edit")),
                    h("span", { class: "grow" }, h("span", { class: "wc-t" }, s("wiz_self")), h("span", { class: "wc-s" }, s("wiz_self_sub")))));
            if (type.id === "memoire") nodes.push(memoCard(), memoHelper());
            return nodes;
        } });
        for (const f of type.fields.filter((x) => isVisible(x, data.values))) {
            steps.push({ key: "f:" + f.id, title: tr(f.label), optional: !f.required, done: () => String(data.values[f.id] || "").trim() !== "", build: () => [
                fieldInput(f, data.values[f.id] || "", (v) => setValue(f.id, v), example(type.id, null, f.id), rerender),
                allowsImage(type, f) ? rubricImage(data.values, f.id, (k, v) => setValue(k, v)) : null,
            ] });
        }
        for (const g of type.groups) {
            steps.push({ key: "g:" + g.id, title: tr(g.label), optional: !g.minItems, done: () => (data.groups[g.id] || []).length > 0, build: () => [groupInput(g)] });
        }
        if (type.supportsCover) {
            steps.push({ key: "cover", title: s("wiz_cover"), optional: true, done: () => !!data.cover, build: () => {
                const sw = h("input", { type: "checkbox" });
                sw.checked = !!data.cover;
                sw.addEventListener("change", () => { data.cover = sw.checked; changed(); rerender(); });
                return [h("div", { class: "row" },
                    h("div", { class: "grow" }, h("div", { class: "title-m" }, s("cover_page")), h("div", { class: "small muted" }, s("cover_sub"))),
                    h("label", { class: "switch" }, sw, h("span")))];
            } });
            if (data.cover) for (const f of type.coverFields.filter((x) => isVisible(x, data.values))) {
                steps.push({ key: "c:" + f.id, title: tr(f.label), optional: true, done: () => String(data.values[f.id] || "").trim() !== "", build: () => {
                    const out = [fieldInput(f, data.values[f.id] || "", (v) => setValue(f.id, v), example(type.id, null, f.id), rerender)];
                    if (f.id === "cv_inst_layout") {
                        if (!data.groups.cv_insts) { data.groups.cv_insts = seedInsts(lang); changed(); }
                        out.push(groupInput(COVER_INSTS));
                    }
                    return out;
                } });
            }
        }
        steps.push({ key: "look", title: s("wiz_look"), optional: true, build: () => [styleCard()] });
        return steps;
    }
    let stepKey = fillPreset && fillPreset.id === id ? "start" : (draft.stepKey || "start");
    let steps = [];
    const stepIndex = () => Math.max(0, steps.findIndex((x) => x.key === stepKey));
    function move(d) {
        const i = Math.min(steps.length - 1, Math.max(0, stepIndex() + d));
        stepKey = steps[i].key; draft.stepKey = stepKey; changed();
        drawStep();
        window.scrollTo(0, 0);
        setTimeout(() => { const el = list.querySelector(".wiz-card input:not([type=checkbox]), .wiz-card textarea, .wiz-card select"); if (el && d > 0 && stepKey !== "start") el.focus({ preventScroll: true }); }, 60);
    }
    function stepsDialog() {
        const back = h("div", { class: "dialog-back" });
        const close = () => back.remove();
        back.appendChild(h("div", { class: "dialog" }, h("h3", {}, s("wiz_steps")),
            h("div", { class: "stack-s", style: { maxHeight: "60vh", overflow: "auto" } }, steps.map((st, i) => h("button", { class: "chip wiz-jump" + (st.key === stepKey ? " on" : ""), onClick: () => { close(); stepKey = st.key; move(0); } },
                h("span", { class: "n" }, String(i + 1)), h("span", { class: "grow" }, st.title), st.done && st.done() ? "✓" : ""))),
            h("div", { class: "actions" }, h("button", { onClick: close }, s("close")))));
        back.addEventListener("click", (e) => { if (e.target === back) close(); });
        document.body.appendChild(back);
    }
    function drawStep() {
        steps = buildSteps();
        const i = stepIndex();
        stepKey = steps[i].key;
        const st = steps[i];
        const pct = Math.round(((i + 1) / steps.length) * 100);
        list.replaceChildren(
            h("button", { class: "wiz-progress", onClick: stepsDialog, "aria-label": s("wiz_steps") },
                h("span", { class: "wiz-bar" }, h("span", { style: { width: pct + "%" } })),
                h("span", { class: "small muted" }, s("wiz_step", i + 1, steps.length) + (st.optional && st.key !== "start" && st.key !== "look" ? " · " + s("wiz_optional") : ""))),
            h("div", { class: "wiz-card" }, st.build()));
        navBar.replaceChildren(
            i > 0 ? h("button", { class: "btn ghost", onClick: () => move(-1) }, s("wiz_prev")) : h("span"),
            i < steps.length - 1
                ? h("button", { class: "btn", onClick: () => move(1) }, s("wiz_next"))
                : h("button", { class: "btn", onClick: goPreview }, icon("eye"), s("wiz_finish")));
    }
    const navBar = h("div", { class: "wiz-nav" });
    async function goPreview() {
        // Rien ne bloque l'aperçu : ce qui manque est signalé en haut de l'aperçu (contrôle qualité)
        if (validate().length || countTodo(data)) toast(s("preview_with_gaps"), 4000);
        clearTimeout(timer); await persist(); swap("preview/" + id);
    }

    function validate() {
        const out = [];
        const fd = new Form(data);
        type.fields.filter((f) => f.required && isVisible(f, data.values) && !fd.v(f.id)).forEach((f) => out.push(tr(f.label)));
        for (const g of type.groups) {
            const items = fd.items(g.id);
            if (items.length < g.minItems) out.push(s("min_items", tr(g.label), g.minItems));
            items.forEach((item, i) => g.fields.filter((f) => f.required && isVisible(f, item) && !String(item[f.id] || "").trim())
                .forEach((f) => out.push(`${tr(g.itemLabel)} ${i + 1} : ${tr(f.label)}`)));
        }
        return [...new Set(out)];
    }

    drawStep();
    const saveBtn = h("button", { class: "save-btn", onClick: async () => {
        clearTimeout(timer); await persist(); toast(s("draft_saved")); swap("documents");
    } }, s("save_draft"));
    const eyeBtn = h("button", { class: "icon-btn", "aria-label": s("preview_export"), onClick: goPreview }, icon("eye"));
    root.append(topbar(tr(type.title), async () => { clearTimeout(timer); await persist(); history.length > 1 ? history.back() : go("home"); }, h("div", { class: "row", style: { gap: "4px" } }, eyeBtn, saveBtn)), list,
        h("div", { class: "bottom-bar" }, navBar));
    mount(root);
    if (fillPreset && fillPreset.id === id) { const p = fillPreset; fillPreset = null; fillDialog(p); }
    leaveHook = () => { clearTimeout(timer); return persist(); };
}

// ---------------------------------------------------------------- Aperçu et export

/** Contrôle qualité avant export : liste repliable des points à vérifier. */
function checkBox(type, data, id) {
    const list = checkDoc(type, data, lang);
    if (!list.length) return h("div", { class: "check ok small" }, "✓ ", s("check_ok"));
    return h("details", { class: "check" },
        h("summary", { class: "small" }, "⚠ ", s("check_title", list.length)),
        h("ul", { class: "small" }, ...list.map((x) => h("li", {}, x))),
        h("button", { class: "btn soft", style: { marginTop: "6px" }, onClick: () => swap("form/" + id) }, s("check_fix")));
}

/** Format d'un exposé ou d'une présentation : diapos (PowerPoint) ou pages A4. Gardé dans values._format. */
function formatChooser(data, onChange) {
    const cur = () => ((data.values || {})._format === "a4" ? "a4" : "slides");
    const box = h("div", { class: "fmt-choose" });
    const draw = () => box.replaceChildren(
        h("div", { class: "title-m" }, s("fmt_title")),
        h("div", { class: "fmt-opts" }, [["slides", "fmt_slides", "fmt_slides_sub", "▭"], ["a4", "fmt_a4", "fmt_a4_sub", "▯"]].map(([id, t, sub, ic]) =>
            h("button", { type: "button", class: "fmt-opt" + (cur() === id ? " on" : ""), "aria-pressed": String(cur() === id), onClick: () => {
                data.values = data.values || {};
                if (id === "a4") data.values._format = "a4"; else delete data.values._format;
                draw(); onChange();
            } }, h("span", { class: "fmt-ic", "aria-hidden": "true" }, ic), h("span", { class: "grow" }, h("b", {}, s(t)), h("small", {}, s(sub)))))));
    draw();
    return box;
}

/** Enregistrement d'un fichier fait dans l'éditeur : partage sur téléphone, téléchargement sinon. */
async function deliverBlob(blob, name) {
    const f = new File([blob], name, { type: blob.type });
    if (/android|iphone|ipad/i.test(navigator.userAgent) && navigator.canShare && navigator.canShare({ files: [f] })) {
        try { await navigator.share({ files: [f], title: name }); return; } catch (e) { if (e && e.name === "AbortError") return; }
    }
    const url = URL.createObjectURL(f);
    const a = h("a", { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast(s("file_saved"));
}

/** Un Word ouvert depuis « Modifier un fichier » → session d'édition (gardée comme brouillon caché). */
async function openDocxFile(file, bytes) {
    const r = await docxToHtml(bytes);
    const d = { id: Drafts.newId(), typeId: "_file", name: file.name, data: {}, created: Date.now(),
        edited: { html: r.html, page: r.page, font: r.font, lost: r.lost > 0 || r.hasHeaders } };
    await Drafts.save(d);
    go("edit/" + d.id);
}
/** PDF ou PowerPoint ouvert dans le lecteur-éditeur (le fichier d'origine est gardé avec les retouches). */
async function openOtherFile(file, bytes, kind) {
    const d = { id: Drafts.newId(), typeId: "_file", name: file.name, data: {}, created: Date.now(), edited: { kind, src: bytes, state: null } };
    await Drafts.save(d);
    go("edit/" + d.id);
}
/** Texte reconstitué (PDF → Word) ouvert dans l'éditeur « comme Word ». */
async function openHtmlAsWord(html, name) {
    const d = { id: Drafts.newId(), typeId: "_file", name, data: {}, created: Date.now(), edited: { html, page: { w: 794, h: 1123, top: 76, right: 76, bottom: 76, left: 76 }, font: "Arial" } };
    await Drafts.save(d);
    go("edit/" + d.id);
}
async function recentFile() {
    const all = await Drafts.all();
    return all.filter((d) => d.typeId === "_file").sort((a, b) => b.updated - a.updated)[0] || null;
}

/** Éditeur « mini Word » : un fichier ouvert, ou un document FAFIO à retoucher librement. */
async function editScreen(id) {
    const d = await Drafts.get(id);
    if (!d) return go("home");
    const fafio = d.typeId !== "_file";
    const type = fafio ? typeById(d.typeId) : null;
    if (fafio && !type) return go("home");
    const host = h("div", { class: "ed-host" });
    mount(h("div", { class: "screen" }, host));
    if (d.edited && (d.edited.kind === "pdf" || d.edited.kind === "pptx")) {
        host.replaceChildren(h("div", { class: "scan-empty" }, h("div", { class: "spinner" }), h("div", { class: "muted" }, s("file_working"))));
        const open = d.edited.kind === "pdf" ? openPdfEditor : openPptxEditor;
        try {
            await open(host, {
                s, toast, name: d.name, bytes: new Uint8Array(d.edited.src), state: d.edited.state,
                notice: s(d.edited.kind === "pdf" ? "pdf_notice" : "pptx_notice"),
                onBack: () => go("file"),
                onChange: async (st) => { d.edited = { ...d.edited, state: st }; await Drafts.save(d); },
                onSave: (blob, fname) => deliverBlob(blob, fname),
                onToWord: (html, fname) => openHtmlAsWord(html, fname),
            });
        } catch (e) { console.error(e); toast(s("file_bad")); go("file"); }
        return;
    }
    if (fafio && (!d.edited || d.edited.kind === "page")) {
        // Document FAFIO : modifié sur son rendu exact (même apparence que l'aperçu et le PDF)
        host.replaceChildren(h("div", { class: "scan-empty" }, h("div", { class: "spinner" }), h("div", { class: "muted" }, s("generating"))));
        try {
            const r = await editablePages(type, d.data, lang, 1.6);
            await openPdfEditor(host, {
                s, toast, name: fileName(type, d.data, lang, "PDF"),
                doc: { pages: r.pages, w: r.w, h: r.h, texts: r.texts || [], rerender: (sc) => editablePages(type, d.data, lang, sc) },
                state: d.edited && d.edited.state, mark: s("made_with"), notice: s("pe_doc_notice"),
                onBack: () => go("preview/" + id),
                onChange: async (st) => { d.edited = { kind: "page", state: st }; await Drafts.save(d); },
                onSave: (blob, fname) => deliverBlob(blob, fname),
                onToWord: type.formats.includes("DOCX") ? (html, fname) => openHtmlAsWord(html, fname) : null,
                gate: async (fmt, pages) => {
                    if (fmt !== "DOCX") return true;
                    if (!Pro.online()) { toast(s("pro_offline")); return false; }
                    try {
                        const r2 = await Pro.spend(id, Pro.costOf(type, pages, false));
                        if (r2.ok) { if (r2.charged) toast(s("credits_spent", r2.charged, r2.credits)); return true; }
                        await creditsDialog(r2.need, r2.credits);
                        return false;
                    } catch (e) { toast(s("net_error", e.message)); return false; }
                },
            });
        } catch (e) { console.error(e); toast(s("export_error")); go("preview/" + id); }
        return;
    }
    if (!d.edited) {
        host.replaceChildren(h("div", { class: "scan-empty" }, h("div", { class: "spinner" }), h("div", { class: "muted" }, s("generating"))));
        try {
            const blob = await exportFile(type, d.data, lang, "DOCX", {});
            const r = await docxToHtml(new Uint8Array(await blob.arrayBuffer()));
            d.edited = { html: r.html, page: r.page, font: r.font };
            await Drafts.save(d);
        } catch (e) { console.error(e); toast(s("export_error")); return go("preview/" + id); }
    }
    const name = fafio ? fileName(type, d.data, lang, "DOCX") : d.name;
    openEditor(host, {
        s, toast, name,
        html: d.edited.html, page: d.edited.page, font: d.edited.font,
        notice: fafio ? s("ed_from_form") : d.edited.lost ? s("ed_lost") : null,
        mark: fafio ? s("made_with") : null,
        onBack: () => go(fafio ? "preview/" + id : "file"),
        onChange: async (st) => { d.edited = { ...d.edited, html: st.html, page: st.page }; await Drafts.save(d); },
        gate: async (fmt, pages) => {
            if (!fafio || fmt === "PDF") return true;
            if (!Pro.online()) { toast(s("pro_offline")); return false; }
            try {
                const r = await Pro.spend(id, Pro.costOf(type, pages, false));
                if (r.ok) { if (r.charged) toast(s("credits_spent", r.charged, r.credits)); return true; }
                await creditsDialog(r.need, r.credits);
                return false;
            } catch (e) { toast(s("net_error", e.message)); return false; }
        },
        onSave: (blob, fname) => deliverBlob(blob, fname),
    });
}

async function previewScreen(id) {
    const draft = await Drafts.get(id);
    const type = draft && typeById(draft.typeId);
    if (!type) return go("home");
    const pagesBox = h("div", { class: "pages" }, h("div", { class: "spinner" }), h("div", { class: "muted" }, s("generating")));
    // Exposé en pages A4 : pas de PowerPoint dans les formats proposés
    const formats = () => (isA4(type, draft.data) ? type.formats.filter((f) => f !== "PPTX") : type.formats);
    let format = formats()[0], clean = false, pages = 1, slides = false;
    const chips = h("div", { class: "chips", style: { margin: "6px 0 8px" } });
    const cleanRow = h("div");
    const balance = h("div", { class: "small muted", style: { marginBottom: "10px" } });
    const label = { PDF: s("format_pdf"), DOCX: s("format_docx"), PPTX: s("format_pptx"), PNG: s("format_png") };
    const cost = () => Pro.costOf(type, pages, slides);
    /** PDF et image d'un document (pas d'un graphique) : gratuits avec la mention « Fait avec FAFIO », payants sans. */
    const markable = (f) => f === "PDF" || (f === "PNG" && type.id !== "graphique");
    const cleanNow = () => clean && markable(format);
    const price = () => (Pro.hasPass(id) ? s("memo_included") : Pro.paidFor(id) >= cost() ? s("paid_badge") : s("cost_n", cost()));
    const drawChips = () => {
        if (!formats().includes(format)) format = formats()[0];
        chips.replaceChildren(...formats().map((f) => h("button", { class: "chip" + (f === format ? " on" : ""), onClick: () => { format = f; drawChips(); } },
            label[f] + (markable(f) ? " · " + (clean ? price() : s("free_badge")) : f === "PNG" ? "" : " · " + price()))));
        cleanRow.replaceChildren(...(markable(format) ? [h("label", { class: "row", style: { gap: "10px", marginBottom: "6px" } },
            h("input", { type: "checkbox", checked: clean, onChange: (e) => { clean = e.target.checked; drawChips(); } }),
            h("span", { class: "small" }, s("pdf_clean", price())))] : []));
        balance.textContent = s("credits_have", Pro.credits());
    };
    drawChips();
    // --- Couverture ajustée au doigt : chaque bloc (en-tête, titre, photo, noms, date) se déplace et se redimensionne
    let zones = [], adjusting = false, picked = "";
    const adjustBtn = h("button", { class: "chip adjust-chip", style: { display: "none" }, onClick: () => { adjusting = !adjusting; picked = ""; adjustBtn.classList.toggle("on", adjusting); render(); } }, s("adjust_cover"));
    const lay = () => (draft.data.layout = draft.data.layout || {});
    const saveLay = async () => { await Drafts.save(draft); render(); };
    function adjustLayer(canvas, pw, ph) {
        const wrap = h("div", { class: "adjust-wrap" }, canvas);
        const help = h("div", { class: "adjust-help small" }, s("adjust_help"));
        const tools = h("div", { class: "adjust-tools" });
        const drawTools = () => {
            tools.replaceChildren(...(picked ? [
                h("b", { class: "small" }, s("zone_" + picked)),
                h("button", { class: "chip", onClick: () => scaleBy(picked, 1 / 1.1) }, "−"),
                h("button", { class: "chip", onClick: () => scaleBy(picked, 1.1) }, "+"),
                h("button", { class: "chip", onClick: () => { delete lay()[picked]; picked = ""; saveLay(); } }, s("adjust_reset_one")),
            ] : []), h("button", { class: "chip", onClick: () => { draft.data.layout = {}; picked = ""; saveLay(); } }, s("adjust_reset_all")),
            h("button", { class: "chip on", onClick: () => { adjusting = false; adjustBtn.classList.remove("on"); render(); } }, s("adjust_done")));
        };
        const scaleBy = (name, k) => {
            const z = zones.find((x) => x.name === name);
            const o = lay()[name] || (lay()[name] = {});
            if (o.ax == null && z) { o.ax = (z.x + z.w / 2 - (o.dx || 0) * pw) / pw; o.ay = (z.y + z.h / 2 - (o.dy || 0) * ph) / ph; }
            o.s = Math.max(0.4, Math.min(2.5, (o.s || 1) * k));
            saveLay();
        };
        for (const z of zones) {
            const box = h("div", { class: "zone-box" + (z.name === picked ? " on" : ""), title: s("zone_" + z.name) },
                h("span", { class: "zone-tag" }, s("zone_" + z.name)));
            Object.assign(box.style, { left: (z.x / pw) * 100 + "%", top: (z.y / ph) * 100 + "%", width: (z.w / pw) * 100 + "%", height: (z.h / ph) * 100 + "%" });
            // Aperçu du bloc pendant le déplacement : un morceau de la page suit le doigt
            const ghost = document.createElement("canvas");
            const k = canvas.width / pw;
            ghost.width = Math.max(1, Math.round(z.w * k)); ghost.height = Math.max(1, Math.round(z.h * k));
            ghost.getContext("2d").drawImage(canvas, z.x * k, z.y * k, z.w * k, z.h * k, 0, 0, ghost.width, ghost.height);
            ghost.className = "zone-ghost";
            box.appendChild(ghost);
            const pts = new Map();
            let start = null;
            box.addEventListener("pointerdown", (e) => {
                e.preventDefault();
                box.setPointerCapture(e.pointerId);
                pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
                if (picked !== z.name) { picked = z.name; wrap.querySelectorAll(".zone-box").forEach((b) => b.classList.toggle("on", b === box)); drawTools(); }
                const rect = wrap.getBoundingClientRect();
                const list = [...pts.values()];
                start = { rect, list, dist: list.length > 1 ? Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y) : 0, moved: false };
                box.classList.add("dragging");
            });
            box.addEventListener("pointermove", (e) => {
                if (!start || !pts.has(e.pointerId)) return;
                pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
                const list = [...pts.values()];
                if (list.length > 1 && start.dist) {
                    const d = Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y);
                    box.style.transform = `scale(${d / start.dist})`; start.scale = d / start.dist; start.moved = true;
                } else {
                    const dx = e.clientX - start.list[0].x, dy = e.clientY - start.list[0].y;
                    if (Math.abs(dx) + Math.abs(dy) > 3) start.moved = true;
                    box.style.transform = `translate(${dx}px, ${dy}px)`; start.dx = dx; start.dy = dy;
                }
            });
            const end = (e) => {
                if (!start) return;
                pts.delete(e.pointerId);
                if (pts.size) return;
                box.classList.remove("dragging");
                const st = start; start = null;
                if (!st.moved) return;
                const o = lay()[z.name] || (lay()[z.name] = {});
                if (st.scale) {
                    if (o.ax == null) { o.ax = (z.x + z.w / 2 - (o.dx || 0) * pw) / pw; o.ay = (z.y + z.h / 2 - (o.dy || 0) * ph) / ph; }
                    o.s = Math.max(0.4, Math.min(2.5, (o.s || 1) * st.scale));
                } else {
                    o.dx = (o.dx || 0) + (st.dx || 0) / st.rect.width;
                    o.dy = (o.dy || 0) + (st.dy || 0) / st.rect.height;
                }
                saveLay();
            };
            box.addEventListener("pointerup", end);
            box.addEventListener("pointercancel", end);
            wrap.appendChild(box);
        }
        drawTools();
        return h("div", { class: "adjust" }, help, wrap, tools);
    }

    // Réglages du style dans l'aperçu : un onglet ouvre sa rangée, le toucher à nouveau la referme
    let tab = -1, renderTimer = null, renderSeq = 0;
    const styleBox = h("div", { class: "style-box" });
    const tabs = h("div", { class: "chips style-tabs" });
    const restyle = () => {
        clearTimeout(renderTimer);
        renderTimer = setTimeout(async () => { await Drafts.save(draft); render(); }, 250);
    };
    const drawStyle = () => {
        const names = ["tab_theme", "tab_color", "tab_size", "tab_font", ...(sidebarCv(type, draft.data) ? ["tab_layout"] : [])];
        if (tab >= names.length) tab = -1;
        tabs.replaceChildren(...names.map((k, i) => h("button", { class: "chip" + (tab === i ? " on" : ""),
            onClick: () => { tab = tab === i ? -1 : i; drawStyle(); } }, s(k))), adjustBtn);
        if (tab === 0) styleBox.replaceChildren(themeRow(type, draft.data, (id) => { draft.data.theme = id; drawStyle(); restyle(); }));
        else if (tab === 1) styleBox.replaceChildren(colorRow(type, draft.data, s("color_auto"), (hex) => { draft.data.color = hex; drawStyle(); restyle(); }));
        else if (tab === 2) styleBox.replaceChildren(sizeRow(draft.data, null, (v) => { draft.data.scale = v; restyle(); }));
        else if (tab === 3) styleBox.replaceChildren(fontRow(draft.data.font || "", (id) => { draft.data.font = id; drawStyle(); restyle(); }, true));
        else if (tab === 4) styleBox.replaceChildren(h("div", { class: "small muted", style: { marginBottom: "8px" } }, s("layout_sub")), layoutRows(draft.data, restyle));
        else styleBox.replaceChildren();
    };
    drawStyle();
    let busy = false;
    /** Téléchargement : gratuit (PDF avec mention) ou payé en crédits. Renvoie true si l'export peut continuer. */
    async function gate() {
        if (!Pro.isPaid(format, cleanNow())) {
            if (Pro.online()) Pro.spend(id, 0).catch(() => {}); // premier document : ferme la saisie du code de parrainage
            return true;
        }
        if (!Pro.online()) { toast(s("pro_offline")); return false; }
        try {
            const r = await Pro.spend(id, cost());
            drawChips();
            if (r.ok) { if (r.charged) toast(s("credits_spent", r.charged, r.credits)); return true; }
            await creditsDialog(r.need, r.credits);
            drawChips();
            return false;
        } catch (e) { toast(s("net_error", e.message)); return false; }
    }
    /** Fichier(s) à enregistrer : une image par page quand le document en a plusieurs (nom-page1.png…). */
    async function make() {
        const mark = markable(format) && !clean ? s("made_with") : null;
        const out = await exportFile(type, draft.data, lang, format, { mark });
        const name = fileName(type, draft.data, lang, format);
        if (!Array.isArray(out)) return [{ blob: out, name }];
        const dot = name.lastIndexOf(".");
        return out.map((blob, i) => ({ blob, name: `${name.slice(0, dot)}-page${i + 1}${name.slice(dot)}` }));
    }
    async function save() {
        if (busy) return;
        if (!(await gate())) return;
        busy = true;
        try {
            const files = await make();
            for (const { blob, name } of files) {
                const url = URL.createObjectURL(blob);
                const a = h("a", { href: url, download: name });
                document.body.appendChild(a); a.click(); a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 60000);
                if (files.length > 1) await new Promise((r) => setTimeout(r, 400)); // certains navigateurs bloquent les téléchargements trop rapprochés
            }
            toast(files.length > 1 ? s("images_saved", files.length) : s("file_saved"));
        } catch (e) { console.error(e); toast(s("export_error")); }
        busy = false;
    }
    async function share() {
        if (busy) return;
        if (!(await gate())) return;
        busy = true;
        try {
            const list = (await make()).map(({ blob, name }) => new File([blob], name, { type: MIME[format] }));
            if (navigator.canShare && navigator.canShare({ files: list })) await navigator.share({ files: list, title: list[0].name });
            else { busy = false; await save(); return; }
        } catch (e) { if (e && e.name !== "AbortError") { console.error(e); toast(s("export_error")); } }
        busy = false;
    }
    const saveDraft = async () => { await Drafts.save(draft); toast(s("draft_saved")); swap("documents"); };
    const backupNow = async () => {
        // Copie de sécurité du document (texte et images) : à garder dans WhatsApp, Drive…
        try {
            await Drafts.save(draft);
            const blob = new Blob([await backupOf(draft)], { type: "application/json" });
            const name = (fileName(type, draft.data, lang).replace(/\.[a-z0-9]+$/i, "") || "document") + ".fafio";
            const a = h("a", { href: URL.createObjectURL(blob), download: name });
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 4000);
            toast(s("backup_done"), 6000);
        } catch (e) { toast(s("export_error")); }
    };
    /** Feuille qui monte du bas avec les réglages d'une action (les éléments sont déplacés, pas recréés). */
    function sheet(title, nodes) {
        const back = h("div", { class: "dialog-back pv-sheet-back" });
        const body = h("div", { class: "pv-sheet-body" }, nodes);
        // Flèche : replier la feuille pour voir le document, puis la redéplier
        const fold = h("button", { class: "icon-btn pv-fold", "aria-label": s("ed_fold"), onClick: () => {
            const c = box.classList.toggle("folded");
            fold.textContent = c ? "▴" : "▾"; fold.setAttribute("aria-label", s(c ? "ed_unfold" : "ed_fold"));
            back.classList.toggle("see-through", c);
        } }, "▾");
        const box = h("div", { class: "pv-sheet", role: "dialog", "aria-label": title },
            h("div", { class: "row" }, h("h3", { class: "grow" }, title), fold, h("button", { class: "icon-btn", "aria-label": s("close"), onClick: () => back.remove() }, icon("close"))),
            body);
        back.appendChild(box);
        back.addEventListener("click", (e) => { if (e.target === back) back.remove(); });
        // Retour du téléphone, touche Échap ou changement d'écran : la feuille se ferme (elle ne reste pas par-dessus l'écran suivant)
        const gone = () => { back.remove(); removeEventListener("hashchange", gone); removeEventListener("keydown", esc); };
        const esc = (e) => { if (e.key === "Escape") gone(); };
        addEventListener("hashchange", gone); addEventListener("keydown", esc);
        document.body.appendChild(back);
        return back;
    }
    const canEdit = type.id !== "graphique";
    const openEdit = async () => { await Drafts.save(draft); go(canEdit ? "edit/" + id : "form/" + id); };
    const formatNode = type.module === "SLIDES" ? formatChooser(draft.data, async () => { await Drafts.save(draft); drawChips(); render(); }) : null;
    const styleNodes = h("div", { class: "stack-s" }, formatNode, tabs, styleBox);
    const downloadNodes = h("div", { class: "stack-s" }, checkBox(type, draft.data, id), h("div", { class: "title-m", style: { fontSize: "15px" } }, s("download_as")), chips, cleanRow, balance,
        h("div", { class: "row" },
            h("button", { class: "btn", onClick: save }, icon("download"), s("save_to_phone")),
            h("button", { class: "btn soft", onClick: share }, icon("share"), s("share"))));
    const moreSheet = () => {
        const sh = sheet(s("pv_more"), h("div", { class: "stack-s" },
            canEdit && draft.edited ? h("button", { class: "btn ghost", onClick: async () => { sh.remove(); delete draft.edited; await Drafts.save(draft); go("edit/" + id); } }, s("ed_restart")) : null,
            h("button", { class: "btn ghost", onClick: () => { sh.remove(); swap("form/" + id); } }, icon("edit"), s("edit_form")),
            h("button", { class: "btn ghost", onClick: () => { sh.remove(); saveDraft(); } }, s("save_only")),
            h("button", { class: "btn ghost", onClick: () => { sh.remove(); backupNow(); } }, s("backup_export"))));
    };
    if (tab === -1) tab = 0;
    drawStyle();
    mount(h("div", { class: "screen preview-screen" }, topbar(s("preview"), () => swap("form/" + id), h("button", { class: "icon-btn", "aria-label": s("pv_more"), onClick: moreSheet }, h("span", { style: { fontSize: "22px", lineHeight: "1" } }, "⋯"))),
        h("div", { class: "scroll" }, pagesBox),
        h("div", { class: "pv-bar" },
            h("button", { class: "pv-act main", onClick: openEdit }, icon("edit"), h("span", {}, s(canEdit && draft.edited ? "ed_resume" : "pv_edit"))),
            h("button", { class: "pv-act", onClick: () => sheet(s("pv_style"), styleNodes) }, icon("palette"), h("span", {}, s("pv_style"))),
            h("button", { class: "pv-act", onClick: () => sheet(s("pv_download"), downloadNodes) }, icon("download"), h("span", {}, s("pv_download"))))));
    async function render() {
        const seq = ++renderSeq;
        pagesBox.classList.add("updating");
        try {
            const r = await preview(type, draft.data, lang);
            if (seq !== renderSeq) return;
            const n = r.pages.length;
            pages = n; slides = r.w === 960; drawChips();
            zones = r.zones || [];
            adjustBtn.style.display = zones.length ? "" : "none";
            const first = zones.length && adjusting ? adjustLayer(r.pages[0], r.w, r.h) : r.pages[0];
            pagesBox.replaceChildren(...r.pages.flatMap((cv, i) => [i === 0 ? first : cv, h("div", { class: "pageno" }, s("page_n", i + 1, n))]),
                h("div", { class: "muted small" }, s("end_of_document")));
        } catch (e) {
            console.error(e);
            if (seq === renderSeq) pagesBox.replaceChildren(h("div", { class: "muted" }, s("export_error")));
        }
        if (seq === renderSeq) pagesBox.classList.remove("updating");
    }
    await render();
    if (Pro.online()) Pro.refresh().then(drawChips).catch(() => {});
}

// ---------------------------------------------------------------- Crédits

/** Achat de crédits : c'est le seul endroit où les montants en francs apparaissent.
 *  D'abord le nombre de crédits au choix (à partir de 4) ; les packs avec bonus sont repliés, sauf au moment d'un téléchargement. */
function packButtons(missing = 0) {
    if (!Pro.online()) return [h("div", { class: "small muted" }, s("pro_buy_soon"))];
    // Au moment d'un téléchargement : le plus petit pack qui couvre ce qui manque passe en premier, mis en avant
    const best = missing > 0 ? (Pro.PACKS.find((p) => p.credits >= missing) || Pro.PACKS[Pro.PACKS.length - 1]) : null;
    const list = best ? [best, ...Pro.PACKS.filter((p) => p !== best)] : Pro.PACKS;
    const tiles = list.map((p) => h("button", { class: "pack-tile" + (p === best ? " best" : ""), onClick: async () => {
        try { await Pro.buy(p.id); } catch (e) { toast(s("pro_code_error", e.message)); }
    } }, h("b", {}, String(p.credits)), h("span", {}, s("credits_word")), h("small", {}, p.price + " F"), p === best ? h("em", {}, s("pack_best")) : null));
    const packs = h("details", { class: "packs", open: missing > 0 ? true : null },
        h("summary", {}, s("packs_title")),
        h("div", { class: "pack-grid" }, tiles),
        // Pack Mémoire acheté hors d'un mémoire (par exemple pour l'application Android) : un code est donné à la fin
        h("button", { class: "btn ghost memo-buy", style: { width: "100%" }, onClick: async () => {
            try { await Pro.buyMemo(""); } catch (e) { toast(s("pro_code_error", e.message)); }
        } }, s("memo_buy_line")));
    return [customBuy(missing), packs];
}

/** Pack Mémoire payé hors d'un mémoire : on montre le code à entrer dans l'application (ou à utiliser ici). */
function memoCodeDialog(code) {
    const back = h("div", { class: "dialog-back" });
    const close = () => back.remove();
    back.appendChild(h("div", { class: "dialog", role: "dialog" }, h("h3", {}, s("memo_title")),
        h("div", { class: "stack-s" }, h("div", { class: "small" }, s("memo_code_sub")),
            h("div", { class: "memo-code" }, code),
            h("button", { class: "btn soft", onClick: async () => { try { await navigator.clipboard.writeText(code); toast(s("copied")); } catch (e) { /* copie refusée */ } } }, s("copy")),
            h("button", { class: "btn", onClick: async () => {
                try { await Pro.redeem(code); toast(s("memo_code_here")); close(); } catch (e) { toast(s("pro_code_error", e.message)); }
            } }, s("memo_code_use"))),
        h("div", { class: "actions" }, h("button", { onClick: close }, s("cancel")))));
    document.body.appendChild(back);
}

/** Nombre de crédits au choix : on tape le nombre, le prix s'affiche, on paie. */
function customBuy(missing = 0) {
    const input = h("input", { class: "input", type: "number", inputmode: "numeric", min: String(Pro.CUSTOM_MIN), max: String(Pro.CUSTOM_MAX), step: "1",
        placeholder: s("custom_ph"), "aria-label": s("custom_title") });
    if (missing > 0) input.value = String(Math.max(Pro.CUSTOM_MIN, missing));
    const btn = h("button", { class: "btn soft", style: { flex: "none" } });
    const note = h("div", { class: "small muted" });
    const n = () => Math.floor(Number(input.value) || 0);
    const draw = () => {
        const k = n(), ok = k >= Pro.CUSTOM_MIN && k <= Pro.CUSTOM_MAX;
        btn.disabled = !ok;
        btn.textContent = ok ? s("custom_pay", String(k * Pro.CREDIT_PRICE)) : s("custom_pay_empty");
        note.textContent = s("custom_note", String(Pro.CREDIT_PRICE), String(Pro.CUSTOM_MIN), String(Pro.CUSTOM_MAX));
    };
    input.addEventListener("input", draw);
    btn.addEventListener("click", async () => { try { await Pro.buy("custom", n()); } catch (e) { toast(s("pro_code_error", e.message)); } });
    draw();
    return h("div", { class: "custom-buy" }, h("div", { class: "small", style: { fontWeight: "700" } }, s("custom_title2")),
        h("div", { class: "row", style: { gap: "8px" } }, input, btn), note);
}

/** Solde visible sur l'accueil, avec « + » pour recharger. */
function creditChip() {
    const num = h("b", {}, String(Pro.credits()));
    const chip = h("button", { class: "credit-chip", "aria-label": s("credits_have", Pro.credits()) + " · " + s("recharge"), onClick: () => buyDialog() },
        h("span", { class: "coin", "aria-hidden": "true" }, "✦"), num, h("span", { class: "plus", "aria-hidden": "true" }, "+"));
    if (Pro.online()) Pro.refresh().then(() => { num.textContent = String(Pro.credits()); }).catch(() => {});
    return chip;
}

/** Recharge (accueil et Paramètres) : solde, nombre au choix, packs repliés, code de recharge replié. */
function buyDialog(onDone) {
    const code = codeField(s("pro_code_label"));
    const { back, close } = sheetDialog(s("recharge"), [
        h("div", { class: "buy-balance" }, h("span", { class: "coin", "aria-hidden": "true" }, "✦"), h("b", {}, String(Pro.credits())), h("span", { class: "muted" }, s("credits_word"))),
        ...packButtons(),
        h("details", { class: "packs" }, h("summary", {}, s("pro_code_label")),
            h("div", { class: "stack-s", style: { marginTop: "10px" } }, code,
                h("button", { class: "btn soft", style: { width: "100%" }, onClick: async () => {
                    if (!code.value.trim()) return;
                    try { const k = await Pro.redeem(code.value); toast(s("pro_code_ok", k)); close(); } catch (e) { toast(s("pro_code_error", e.message)); }
                } }, s("pro_code_btn")))),
        Pro.TEST_MODE ? h("button", { class: "btn soft", style: { width: "100%" }, onClick: async () => {
            try { await Pro.testCredits(); toast(s("pro_test_ok")); close(); } catch (e) { toast(s("pro_code_error", e.message)); }
        } }, s("pro_test_add")) : null,
    ], () => { if (onDone) onDone(); else if (location.hash.replace("#/", "") === "" || location.hash === "#/home") home(); });
    return back;
}

/** Fenêtre simple (titre, contenu, Fermer) ; se ferme au toucher à côté, avec Échap ou en changeant d'écran. */
function sheetDialog(title, nodes, onClose) {
    const back = h("div", { class: "dialog-back" });
    let done = false;
    const close = () => { if (done) return; done = true; back.remove(); removeEventListener("hashchange", close); if (onClose) onClose(); };
    back.appendChild(h("div", { class: "dialog wide", role: "dialog", "aria-label": title }, h("h3", {}, title),
        h("div", { class: "stack-s" }, nodes), h("div", { class: "actions" }, h("button", { onClick: close }, s("close")))));
    back.addEventListener("click", (e) => { if (e.target === back) close(); });
    addEventListener("hashchange", close);
    document.body.appendChild(back);
    return { back, close };
}

const shareUrl = () => location.origin + location.pathname;

/** Partage du code de parrainage (WhatsApp ou menu de partage du téléphone). */
async function shareReferral() {
    const code = Pro.state().ref;
    if (!code) { toast(s("pro_offline")); return; }
    const text = s("ref_share_msg", code, shareUrl());
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
    window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
}

function codeField(placeholder) {
    return h("input", { class: "input", placeholder, autocapitalize: "characters", spellcheck: "false" });
}

/** Champ du code de parrainage : 3 caractères, lettres et chiffres, en majuscules, bien lisible. */
const REF_CHARS = /[^ABCDEFGHJKMNPQRSTUVWXYZ2-9]/g;
function refField(onReady) {
    const input = h("input", { class: "input ref-input", placeholder: "• • •", maxlength: "4", autocapitalize: "characters",
        autocomplete: "off", autocorrect: "off", spellcheck: "false", inputmode: "text", "aria-label": s("ref_friend_ph") });
    input.addEventListener("input", () => {
        const v = input.value.toUpperCase().replace(REF_CHARS, "").slice(0, 4);
        if (v !== input.value) input.value = v;
        if (onReady) onReady(v.length >= 3);
    });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && input.value.length >= 3 && input.form == null) input.dispatchEvent(new CustomEvent("submit-code")); });
    return input;
}

/** Il manque des crédits : les moyens d'en obtenir. */
function creditsDialog(need, have) {
    return new Promise((resolve) => {
        const back = h("div", { class: "dialog-back" });
        const close = () => { back.remove(); resolve(); };
        const code = codeField(s("pro_code_label"));
        const missing = Math.max(1, (Number(need) || 0) - (Number(have) || 0));
        back.appendChild(h("div", { class: "dialog wide", role: "dialog" }, h("h3", {}, s("credits_title")),
            h("div", { class: "stack-s" },
                h("div", { class: "muted" }, s("credits_need", need, have, missing)),
                h("div", { class: "small muted", style: { marginTop: "6px" } }, s("pro_buy_title")), ...packButtons(missing),
                h("div", { class: "small muted", style: { marginTop: "6px" } }, s("pro_code_label")), code,
                h("button", { class: "btn soft", style: { width: "100%" }, onClick: async () => {
                    if (!code.value.trim()) return;
                    try { const n = await Pro.redeem(code.value); toast(s("pro_code_ok", n)); close(); } catch (e) { toast(s("pro_code_error", e.message)); }
                } }, s("pro_code_btn")),
                h("button", { class: "btn ghost", style: { width: "100%" }, onClick: shareReferral }, s("ref_invite_gain")),
                Pro.TEST_MODE ? h("button", { class: "btn soft", style: { width: "100%" }, onClick: async () => {
                    try { await Pro.testCredits(); toast(s("pro_test_ok")); close(); } catch (e) { toast(s("pro_code_error", e.message)); }
                } }, s("pro_test_add")) : null),
            h("div", { class: "actions" }, h("button", { onClick: close }, s("cancel")))));
        back.addEventListener("click", (e) => { if (e.target === back) close(); });
        document.body.appendChild(back);
    });
}

/** Accès personnalisé aux crédits : un identifiant et un code secret choisis, faciles à retenir (les documents restent sur l'appareil). */
function accessCard(inSheet = false) {
    const box = h("div", { class: "stack-s", id: "access-card" });
    const draw = (mode = "") => {
        const hd = Pro.handle();
        if (hd) {
            const cur = h("input", { class: "input", type: "password", placeholder: s("acct_current_ph"), autocomplete: "current-password" });
            const next = h("input", { class: "input", type: "password", placeholder: s("acct_secret_ph"), autocomplete: "new-password" });
            box.replaceChildren(
                ...(inSheet ? [] : [h("div", { class: "title-m" }, s("acct_title"))]),
                h("div", { class: "small" }, s("acct_on", "@" + hd)),
                h("div", { class: "small muted" }, s("acct_on_sub")),
                mode === "secret"
                    ? h("div", { class: "stack-s" }, cur, next, h("button", { class: "btn soft", style: { width: "100%" }, onClick: async () => {
                        if (next.value.length < 6) { toast(s("acct_secret_short")); return; }
                        try { await Pro.accountSecret(cur.value, next.value); toast(s("acct_secret_ok")); draw(); } catch (e) { toast(s("pro_code_error", e.message)); }
                    } }, s("acct_change")))
                    : h("button", { class: "btn ghost", style: { width: "100%" }, onClick: () => draw("secret") }, s("acct_change")));
            return;
        }
        const handleIn = h("input", { class: "input", placeholder: s("acct_handle_ph"), autocapitalize: "none", autocomplete: "username", spellcheck: "false", maxlength: "24" });
        const secretIn = h("input", { class: "input", type: "password", placeholder: s("acct_secret_ph"), autocomplete: mode === "login" ? "current-password" : "new-password", maxlength: "64" });
        const confirmIn = h("input", { class: "input", type: "password", placeholder: s("acct_confirm_ph"), autocomplete: "new-password", maxlength: "64" });
        handleIn.addEventListener("input", () => { const v = handleIn.value.toLowerCase().replace(/[^a-z0-9._-]/g, ""); if (v !== handleIn.value) handleIn.value = v; });
        const go = async () => {
            if (!Pro.online()) { toast(s("pro_offline")); return; }
            if (handleIn.value.length < 3) { toast(s("acct_handle_short")); return; }
            if (secretIn.value.length < 6) { toast(s("acct_secret_short")); return; }
            if (mode === "create" && secretIn.value !== confirmIn.value) { toast(s("acct_mismatch")); return; }
            try {
                if (mode === "create") { await Pro.accountCreate(handleIn.value, secretIn.value); toast(s("acct_created", "@" + Pro.handle())); }
                else { const r = await Pro.accountLogin(handleIn.value, secretIn.value); toast(s("acct_back", r.credits || 0)); }
                settings();
            } catch (e) { toast(s("pro_code_error", e.message)); }
        };
        box.replaceChildren(
            ...(inSheet ? [] : [h("div", { class: "title-m" }, s("acct_title"))]),
            h("div", { class: "small muted" }, s("acct_explain")),
            mode ? h("div", { class: "stack-s" }, handleIn, secretIn, mode === "create" ? confirmIn : null,
                mode === "create" ? h("div", { class: "small muted" }, s("acct_keep")) : null,
                h("button", { class: "btn", style: { width: "100%" }, onClick: go }, s(mode === "create" ? "acct_create_btn" : "acct_login_btn")),
                h("button", { class: "btn ghost", style: { width: "100%" }, onClick: () => draw() }, s("cancel")))
                : h("div", { class: "stack-s" },
                    h("button", { class: "btn", style: { width: "100%" }, onClick: () => draw("create") }, s("acct_create")),
                    h("button", { class: "btn soft", style: { width: "100%" }, onClick: () => draw("login") }, s("acct_login"))));
    };
    draw();
    if (Pro.online() && !Pro.handle()) Pro.accountWho().then((hd) => { if (hd && !box.querySelector("input")) draw(); }).catch(() => {});
    return box;
}

/** Paramètres : solde, recharge, achat, parrainage, sauvegarde. */
function creditsCard() {
    const box = h("div", { class: "stack" });
    const draw = () => {
        const st = Pro.state();
        const code = codeField(s("pro_code_label"));
        let friendBtn = null;
        const friend = refField((ok) => { if (friendBtn) friendBtn.disabled = !ok; });
        friend.id = "ref-field";
        const restoreIn = codeField("FAF-XXXX-XXXX-XXXX-XXXX");
        const act = (fn, ok) => async () => {
            if (!Pro.online()) { toast(s("pro_offline")); return; }
            try { const msg = await fn(); draw(); if (msg) toast(msg); } catch (e) { toast(s("pro_code_error", e.message)); }
        };
        box.replaceChildren(
            h("div", { class: "card stack-s" },
                h("div", { class: "title-m", style: { color: "var(--primary)" } }, s("credits_have", st.credits || 0)),
                h("div", { class: "small muted" }, s("credits_rule")),
                code,
                h("button", { class: "btn", style: { width: "100%" }, onClick: act(async () => { if (!code.value.trim()) return null; return s("pro_code_ok", await Pro.redeem(code.value)); }) }, s("pro_code_btn")),
                h("div", { class: "small muted", style: { marginTop: "6px" } }, s("pro_buy_title")), ...packButtons(),
                Pro.TEST_MODE ? h("button", { class: "btn soft", style: { width: "100%" }, onClick: act(async () => { await Pro.testCredits(); return s("pro_test_ok"); }) }, s("pro_test_add")) : null),
            h("div", { class: "card stack-s" },
                h("div", { class: "title-m" }, s("ref_title")),
                h("div", { class: "small muted" }, s("ref_explain")),
                st.ref ? h("div", { class: "code-box" }, st.ref) : null,
                h("button", { class: "btn", style: { width: "100%" }, onClick: shareReferral }, icon("share"), s("ref_invite")),
                st.canRefer !== false ? h("div", { class: "small muted", style: { marginTop: "6px" } }, s("ref_friend_title")) : null,
                st.canRefer !== false ? friend : null,
                st.canRefer !== false ? (friendBtn = h("button", { class: "btn soft", style: { width: "100%" }, disabled: true, onClick: act(async () => { if (friend.value.length < 3) return null; await Pro.referral(friend.value); return s("ref_ok"); }) }, s("ref_friend_btn"))) : null),
            h("div", { class: "card stack-s" },
                h("div", { class: "title-m" }, s("backup_title")),
                h("div", { class: "small muted" }, s("backup_explain")),
                h("div", { class: "code-box" }, Pro.backupCode()),
                h("button", { class: "btn soft", style: { width: "100%" }, onClick: async () => {
                    try { await navigator.clipboard.writeText(Pro.backupCode()); toast(s("backup_copied")); } catch (e) { toast(Pro.backupCode()); }
                } }, s("backup_copy")),
                h("div", { class: "small muted", style: { marginTop: "6px" } }, s("restore_title")),
                restoreIn,
                h("button", { class: "btn ghost", style: { width: "100%" }, onClick: act(async () => { if (!restoreIn.value.trim()) return null; await Pro.restore(restoreIn.value); return s("restore_ok"); }) }, s("restore_btn"))));
    };
    if (focusRef) {
        focusRef = false;
        setTimeout(() => {
            const f = document.getElementById("ref-field");
            if (f) { f.scrollIntoView({ behavior: "smooth", block: "center" }); f.focus({ preventScroll: true }); }
        }, 250);
    }
    draw();
    if (Pro.online()) Pro.refresh().then(draw).catch(() => {});
    return box;
}

/** Accueil : saisir le code d'un ami, tant qu'aucun document n'a été créé. */
/** Accueil : rappel discret et permanent (tant qu'un code peut encore être saisi), qui mène au champ des Paramètres. */
let focusRef = false;
function referralBanner() {
    const st = Pro.state();
    if (!Pro.online() || st.canRefer === false) return null;
    return h("div", { class: "ref-banner" },
        h("div", { class: "grow" }, h("strong", {}, s("ref_banner_title")), " ", h("span", { class: "muted" }, s("ref_banner_text"))),
        h("button", { class: "btn soft small-btn", onClick: () => { focusRef = true; go("settings"); } }, s("ref_banner_btn")));
}

// ---------------------------------------------------------------- Réglages, FAQ, À propos

function choiceDialog(title, options, current, onPick) {
    const back = h("div", { class: "dialog-back" });
    const close = () => back.remove();
    back.appendChild(h("div", { class: "dialog" }, h("h3", {}, title),
        h("div", { class: "stack" }, options.map(([v, l]) => h("button", { class: "chip" + (v === current ? " on" : ""), style: { width: "100%", textAlign: "start" }, onClick: () => { close(); onPick(v); } }, l))),
        h("div", { class: "actions" }, h("button", { onClick: close }, s("cancel")))));
    back.addEventListener("click", (e) => { if (e.target === back) close(); });
    document.body.appendChild(back);
}

function settings() {
    const langs = [["system", s("lang_system")], ["fr", "Français"], ["en", "English"], ["ar", "العربية"]];
    const themes = [["system", s("theme_system")], ["light", s("theme_light")], ["dark", s("theme_dark")]];
    const curL = Settings.get("lang", "system"), curT = Settings.get("theme", "system");
    const row = (ic, title, sub, onClick) => h("button", { class: "setting", onClick },
        h("div", { class: "bubble set-ic", "aria-hidden": "true" }, icon(ic)),
        h("div", { class: "grow" }, h("div", { class: "set-t" }, title), sub ? h("div", { class: "small muted" }, sub) : null), icon("chevron", "chev"));
    const group = (label, ...rows) => [h("div", { class: "section-label" }, label), h("div", { class: "card set-group" }, rows.filter(Boolean))];
    const st = Pro.state();
    const bal = h("b", {}, String(st.credits || 0));
    const hd = Pro.handle();
    const mail = `mailto:${CONTACT.email}?subject=${encodeURIComponent(s("email_subject"))}`;
    const round = (href, color, ic, l) => h("a", { class: "contact", href, target: href.startsWith("http") ? "_blank" : null, rel: "noopener" },
        h("div", { class: "round", style: { background: color } }, icon(ic)), l);
    const codeSheet = () => {
        const code = codeField(s("pro_code_label"));
        const { close } = sheetDialog(s("code_have"), [h("div", { class: "small muted" }, s("code_have_sub")), code,
            h("button", { class: "btn", style: { width: "100%" }, onClick: async () => {
                if (!code.value.trim()) return;
                if (!Pro.online()) { toast(s("pro_offline")); return; }
                try { toast(s("pro_code_ok", await Pro.redeem(code.value))); close(); } catch (e) { toast(s("pro_code_error", e.message)); }
            } }, s("pro_code_btn"))], settings);
        code.focus();
    };
    mount(h("div", { class: "screen" }, topbar(s("settings"), () => go("home")), h("div", { class: "scroll set-scroll" },
        // Solde et recharge
        h("div", { class: "card set-hero" },
            h("div", { class: "set-bal" }, h("span", { class: "coin", "aria-hidden": "true" }, "✦"), bal, h("span", { class: "muted" }, s("credits_word"))),
            h("div", { class: "small muted" }, hd ? s("acct_on", "@" + hd) : s("set_no_account")),
            h("div", { class: "row set-hero-btns" },
                h("button", { class: "btn", onClick: () => buyDialog(settings) }, s("recharge")),
                h("button", { class: "btn soft", onClick: codeSheet }, s("code_have")))),
        ...group(s("set_account"),
            row("key", s("acct_title"), hd ? "@" + hd : s("set_acct_sub"), () => sheetDialog(s("acct_title"), [accessCard(true)], settings)),
            row("share", s("ref_title"), st.ref ? s("set_ref_sub", st.ref) : s("set_ref_sub0"), () => referralSheet()),
            row("shield", s("backup_title"), s("set_backup_sub"), () => backupSheet()),
            row("info", s("set_prices"), s("set_prices_sub"), () => sheetDialog(s("set_prices"), [h("p", { class: "muted", style: { margin: 0 } }, s("credits_rule"))]))),
        ...group(s("section_preferences"),
            row("translate", s("language"), langs.find((x) => x[0] === curL)[1], () => choiceDialog(s("language"), langs, curL, (v) => { Settings.set("lang", v); applyPrefs(); settings(); })),
            row("palette", s("theme"), themes.find((x) => x[0] === curT)[1], () => choiceDialog(s("theme"), themes, curT, (v) => { Settings.set("theme", v); applyPrefs(); settings(); })),
            isStandalone() ? null : row("download", s("install_app"), s("set_install_sub"), () => sheetDialog(s("install_app"), [h("div", { class: "muted small" }, s("install_hint")), installButton()]))),
        ...group(s("section_help"),
            row("help", s("faq"), s("faq_sub"), () => go("faq")),
            row("letter", s("section_contact"), s("set_contact_sub"), () => sheetDialog(s("section_contact"), [h("div", { class: "muted", style: { textAlign: "center" } }, s("contact_hint")),
                h("div", { class: "contacts" },
                    round(mail, "#4F46E5", "letter", s("contact_email")),
                    round(`https://wa.me/${CONTACT.whatsapp}`, "#25D366", "chat", s("contact_whatsapp")),
                    round(`tel:${CONTACT.phone}`, "#0EA5E9", "call", s("contact_call")))])),
            row("info", s("about"), s("about_sub"), () => go("about"))),
        h("div", { class: "small muted", style: { textAlign: "center", margin: "22px 0 6px" } }, s("version", VERSION + " (web)")),
        h("div", { class: "small", style: { textAlign: "center", marginBottom: "18px", display: "flex", gap: "16px", justifyContent: "center", flexWrap: "wrap" } },
            h("a", { href: privacyUrl(), target: "_blank", rel: "noopener" }, s("privacy")),
            h("a", { href: termsUrl(), target: "_blank", rel: "noopener" }, s("terms"))))));
    if (focusRef) { focusRef = false; setTimeout(referralSheet, 200); }
    if (Pro.online()) Pro.refresh().then(() => { bal.textContent = String(Pro.state().credits || 0); }).catch(() => {});
}

/** Parrainage : mon code à partager, et le code d'un ami (tant qu'il peut encore être saisi). */
function referralSheet() {
    const st = Pro.state();
    let friendBtn = null;
    const friend = refField((ok) => { if (friendBtn) friendBtn.disabled = !ok; });
    friend.id = "ref-field";
    const { close } = sheetDialog(s("ref_title"), [
        h("div", { class: "small muted" }, s("ref_explain")),
        st.ref ? h("div", { class: "code-box" }, st.ref) : null,
        h("button", { class: "btn", style: { width: "100%" }, onClick: shareReferral }, icon("share"), s("ref_invite")),
        st.canRefer !== false ? h("div", { class: "small muted", style: { marginTop: "8px" } }, s("ref_friend_title")) : null,
        st.canRefer !== false ? friend : null,
        st.canRefer !== false ? (friendBtn = h("button", { class: "btn soft", style: { width: "100%" }, disabled: true, onClick: async () => {
            if (!Pro.online()) { toast(s("pro_offline")); return; }
            if (friend.value.length < 3) return;
            try { await Pro.referral(friend.value); toast(s("ref_ok")); close(); } catch (e) { toast(s("pro_code_error", e.message)); }
        } }, s("ref_friend_btn"))) : null,
    ], settings);
    if (st.canRefer !== false) setTimeout(() => friend.focus({ preventScroll: true }), 150);
}

/** Code de sauvegarde : affiché en grand avec « Copier » ; la restauration est repliée. */
function backupSheet() {
    const restoreIn = codeField("FAF-XXXX-XXXX-XXXX-XXXX");
    const { close } = sheetDialog(s("backup_title"), [
        h("div", { class: "small muted" }, s("backup_explain")),
        h("div", { class: "backup-box" }, h("code", {}, Pro.backupCode()),
            h("button", { class: "btn soft small-btn", onClick: async () => {
                try { await navigator.clipboard.writeText(Pro.backupCode()); toast(s("backup_copied")); } catch (e) { toast(Pro.backupCode()); }
            } }, s("copy"))),
        h("details", { class: "packs" }, h("summary", {}, s("restore_title")),
            h("div", { class: "stack-s", style: { marginTop: "10px" } }, restoreIn,
                h("button", { class: "btn ghost", style: { width: "100%" }, onClick: async () => {
                    if (!restoreIn.value.trim()) return;
                    if (!Pro.online()) { toast(s("pro_offline")); return; }
                    try { await Pro.restore(restoreIn.value); toast(s("restore_ok")); close(); } catch (e) { toast(s("pro_code_error", e.message)); }
                } }, s("restore_btn")))),
    ], settings);
}

/** Politique de confidentialité (site axOlut), dans la langue de l'application. */
const privacyUrl = () => (lang === "fr" ? "https://axolut.net/confidentialite/" : "https://axolut.net/en/privacy/");
/** Conditions d'utilisation de FAFIO (site axOlut), dans la langue de l'application. */
const termsUrl = () => (lang === "fr" ? "https://axolut.net/conditions/" : "https://axolut.net/en/terms/");

function faq() {
    const items = [1, 2, 3, 4, 5, 6].map((i) => h("details", { class: "faq" }, h("summary", {}, s("faq_q" + i)), h("p", {}, s("faq_a" + i))));
    mount(h("div", { class: "screen" }, topbar(s("faq"), () => go("settings")), h("div", { class: "scroll" }, items)));
}

// Accès propriétaire : 5 touches rapides sur « axOlut » dans À propos, puis le mot de passe (vérifié par le serveur)
let ownerTaps = [];
function ownerTap() {
    const now = Date.now();
    ownerTaps = ownerTaps.filter((t) => now - t < 3000).concat(now);
    if (ownerTaps.length >= 5) { ownerTaps = []; ownerDialog(); }
}
function ownerDialog() {
    const back = h("div", { class: "dialog-back" });
    const close = () => back.remove();
    const body = h("div", { class: "stack-s" });
    let secret = "";
    const num = (ph, v) => h("input", { class: "input", type: "number", inputmode: "numeric", min: "0", placeholder: ph, value: v, "aria-label": ph });
    const pair = (a, b) => h("div", { class: "row", style: { gap: "8px" } },
        h("label", { class: "grow stack-s small muted" }, s("owner_credits"), a), h("label", { class: "grow stack-s small muted" }, s("owner_memo"), b));
    const ask = () => {
        const pass = h("input", { class: "input", type: "password", autocomplete: "off", placeholder: s("owner_pass") });
        const go = h("button", { class: "btn", onClick: async () => {
            try { await Pro.owner(pass.value, "check"); secret = pass.value; panel(); } catch (e) { toast(s("pro_code_error", e.message)); }
        } }, s("owner_open"));
        body.replaceChildren(pass, go);
        pass.focus();
    };
    const panel = () => {
        const myCredits = num(s("owner_credits"), "50"), myMemo = num(s("owner_memo"), "0");
        const giftCredits = num(s("owner_credits"), "20"), giftMemo = num(s("owner_memo"), "0");
        const out = h("div", { class: "stack-s" });
        body.replaceChildren(
            h("div", { class: "title-m" }, s("owner_self")), pair(myCredits, myMemo),
            h("button", { class: "btn", onClick: async () => {
                try { const r = await Pro.owner(secret, "self", myCredits.value, myMemo.value); toast(s("owner_added", r.added, r.memoAdded || 0)); } catch (e) { toast(s("pro_code_error", e.message)); }
            } }, s("owner_self_btn")),
            h("div", { class: "title-m", style: { marginTop: "10px" } }, s("owner_gift")), h("div", { class: "small muted" }, s("owner_gift_sub")),
            pair(giftCredits, giftMemo),
            h("button", { class: "btn soft", onClick: async () => {
                try {
                    const r = await Pro.owner(secret, "code", giftCredits.value, giftMemo.value);
                    const msg = s("owner_share", r.code, r.credits, r.memo || 0);
                    out.replaceChildren(h("div", { class: "memo-code" }, r.code),
                        h("div", { class: "row", style: { gap: "8px", flexWrap: "wrap" } },
                            h("button", { class: "btn soft", onClick: async () => { try { await navigator.clipboard.writeText(r.code); toast(s("copied")); } catch (e) { /* copie refusée */ } } }, s("copy")),
                            h("button", { class: "btn soft", onClick: () => window.open("https://wa.me/?text=" + encodeURIComponent(msg), "_blank", "noopener") }, "WhatsApp")));
                } catch (e) { toast(s("pro_code_error", e.message)); }
            } }, s("owner_gift_btn")), out);
    };
    ask();
    window.addEventListener("hashchange", close, { once: true });
    back.appendChild(h("div", { class: "dialog", role: "dialog" }, h("h3", {}, s("owner_title")), body, h("div", { class: "actions" }, h("button", { onClick: close }, s("cancel")))));
    document.body.appendChild(back);
}

function about() {
    mount(h("div", { class: "screen" }, topbar(s("about"), () => go("settings")), h("div", { class: "scroll stack", style: { textAlign: "center" } },
        h("img", { src: "img/logo_fafio_full.jpg", alt: "FAFIO", style: { width: "220px", maxWidth: "70%", borderRadius: "24px", margin: "8px auto 0", display: "block" } }),
        h("div", { class: "small muted" }, s("version", VERSION + " (web)")),
        h("p", {}, s("about_text")), h("p", { class: "muted", onClick: ownerTap }, s("about_company")), h("p", { class: "small muted" }, s("rights")),
        h("div", { class: "small", style: { display: "flex", gap: "16px", justifyContent: "center", flexWrap: "wrap" } },
            h("a", { href: privacyUrl(), target: "_blank", rel: "noopener" }, s("privacy")),
            h("a", { href: termsUrl(), target: "_blank", rel: "noopener" }, s("terms"))))));
}

// ---------------------------------------------------------------- Navigation

let leaveHook = null;
async function route() {
    if (leaveHook) { const hk = leaveHook; leaveHook = null; try { await hk(); } catch (e) { /* rien */ } }
    let [name, arg] = location.hash.replace(/^#\/?/, "").split("/");
    if (!hasConsent()) name = "welcome"; // tant que les conditions ne sont pas acceptées, on reste sur l'accueil
    switch (name) {
        case "home": return home();
        case "create": return createScreen();
        case "module": return moduleScreen(arg);
        case "documents": return documents();
        case "scan": return scanScreen({ h, s, icon, topbar, toast, mount, go, confirm: confirmDialog });
        case "edit": return editScreen(arg);
        case "file": return fileScreen({ h, s, tr, icon, topbar, toast, mount, go, typeById, editAs: (t, p) => newDraftWith(t, p), openDocx: openDocxFile, openOther: openOtherFile, recent: recentFile });
        case "form": return formScreen(arg);
        case "preview": return previewScreen(arg);
        case "settings": return settings();
        case "faq": return faq();
        case "about": return about();
        case "welcome": return welcome();
        default: return Settings.get("seen", "") === "1" ? home() : welcome();
    }
}

// Souris : la molette fait défiler la rangée horizontale sous le pointeur (thèmes, couleurs, polices…)
// au lieu de toute la page ; arrivée au bout de la rangée, c'est de nouveau la page qui défile.
function wideRow(el) {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
        if (n.scrollWidth > n.clientWidth + 1) {
            const ox = getComputedStyle(n).overflowX;
            if (ox === "auto" || ox === "scroll") return n;
        }
    }
    return null;
}
window.addEventListener("wheel", (e) => {
    if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // zoom, ou défilement déjà horizontal (pavé tactile)
    const row = wideRow(e.target);
    if (!row) return;
    const step = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * row.clientWidth : e.deltaY;
    const max = row.scrollWidth - row.clientWidth;
    if ((step > 0 && row.scrollLeft >= max - 1) || (step < 0 && row.scrollLeft <= 0)) return;
    e.preventDefault();
    row.scrollLeft = Math.max(0, Math.min(max, row.scrollLeft + step));
}, { passive: false });

window.addEventListener("hashchange", route);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && leaveHook) leaveHook(); });
applyPrefs();
route();
// Portefeuille de crédits (créé à la première ouverture, avec les crédits de bienvenue)
if (Pro.online()) Pro.refresh().then(() => { if ((location.hash || "#/home").match(/home|^#?$/)) route(); }).catch(() => {});
// Retour d'un paiement Mobile Money : on récupère le code et on ajoute les crédits
Pro.checkPending().then((r) => {
    if (!r) return;
    if (r.failed) toast(s("pro_pay_fail"));
    else if (r.memoCode) memoCodeDialog(r.memoCode);
    else if (r.memo) { toast(s("memo_ok"), 10000); route(); }
    else { toast(s("pro_pay_ok", String(r.credits), r.code), 12000); if ((location.hash || "").includes("settings")) settings(); }
});

if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    // Nouvelle version installée : on recharge une fois pour l'afficher tout de suite
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((r) => r.update()).catch(() => {});
}
