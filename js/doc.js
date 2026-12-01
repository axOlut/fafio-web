// Modèle de document neutre partagé par tous les exports (copie fidèle de Doc.java / DocTheme.java).
import { hex } from "./util.js";

export function lines(text) {
    const out = [];
    if (text == null) return out;
    for (const l of String(text).split(/\r?\n/)) {
        let t = l.trim();
        while (t.startsWith("-") || t.startsWith("•") || t.startsWith("*")) t = t.substring(1).trim();
        if (t) out.push(t);
    }
    return out;
}

const safe = (s) => (s == null ? "" : String(s).trim());
const clean = (a) => (a || []).filter((s) => s != null && String(s).trim()).map((s) => String(s).trim());

export class Img {
    constructor(data, w, h, type) { this.data = data; this.w = w; this.h = h; this.type = type === "jpeg" ? "jpeg" : "png"; }
}

export class DocTheme {
    constructor() {
        this.id = "modern"; this.primary = 0xFF4F46E5; this.light = 0xFFF5F6FA; this.accent = 0xFF93C5FD;
        this.heading = "UNDERLINE"; this.pageNum = "PIPE"; this.bullet = "•"; this.runningHeader = false;
        this.headFontId = "poppins"; this.bodyFontId = "opensans"; this.headFont = "Poppins"; this.bodyFont = "Open Sans";
        this.headFontR = null; this.headFontB = null; this.bodyFontR = null; this.bodyFontB = null;
        this.coverBg = null; this.slideBg = null; this.darkSlide = false;
        this.pageWord = "Page"; this.ofWord = "sur";
    }
    primaryHex() { return hex(this.primary); }
    lightHex() { return hex(this.light); }
    accentHex() { return hex(this.accent); }
}

export class Block {
    constructor(type) {
        this.type = type; this.text = ""; this.level = 1; this.align = "LEFT"; this.bold = false; this.italic = false;
        this.sizePt = 0; this.accent = false; this.muted = false; this.items = []; this.header = []; this.rows = [];
        this.png = null; this.pxW = 0; this.pxH = 0; this.imgType = "png"; this.lines = 1; this.ref = ""; this.legend = null; this.rowHeader = false;
        this.tableCaption = false; this.num = "";
    }
    static heading(text, level) { const b = new Block("HEADING"); b.text = safe(text); b.level = level; if (level === 0) b.align = "CENTER"; return b; }
    static para(text, align, bold) {
        const b = new Block("PARAGRAPH"); b.text = safe(text);
        if (align === undefined) b.align = "JUSTIFY"; else { b.align = align; b.bold = !!bold; }
        return b;
    }
    static bullets(items) { const b = new Block("BULLETS"); b.items = clean(items); return b.items.length ? b : null; }
    static numbered(items) { const b = new Block("NUMBERED"); b.items = clean(items); return b.items.length ? b : null; }
    static table(header, rows) { const b = new Block("TABLE"); b.header = header || []; b.rows = rows || []; return b; }
    static image(data, pxW, pxH, type = "png") {
        if (!data || pxW <= 0 || pxH <= 0) return null;
        const b = new Block("IMAGE"); b.png = data; b.pxW = pxW; b.pxH = pxH; b.imgType = type === "jpeg" ? "jpeg" : "png"; b.align = "CENTER"; return b;
    }
    static field(label, n) { const b = new Block("FIELD"); b.text = safe(label); b.lines = Math.max(1, n); return b; }
    static choices(q, options) { const b = new Block("CHOICES"); b.text = safe(q); b.items = clean(options); return b; }
    static slot(ref, legend) {
        if (!ref || !String(ref).trim()) return null;
        const b = new Block("SLOT"); b.ref = String(ref).trim(); b.legend = legend == null ? "" : String(legend).trim(); return b;
    }
    static of(type) { return new Block(type); }
    /** Grille de signatures : items = « fonction␟nom », text = ligne de date (« Le ……… »). */
    static signs(items, dateLine) { const b = new Block("SIGNS"); b.items = (items || []).filter((x) => String(x).trim()); b.text = safe(dateLine); return b.items.length ? b : null; }
    static math(tex) { const b = new Block("MATH"); b.text = safe(tex); b.align = "CENTER"; return b; }
    withText(t) {
        const b = new Block(this.type); b.text = safe(t);
        b.level = this.level; b.align = this.align; b.bold = this.bold; b.italic = this.italic; b.sizePt = this.sizePt; b.accent = this.accent; b.muted = this.muted;
        return b;
    }
    static spacer() { return new Block("SPACER"); }
    static pageBreak() { return new Block("PAGE_BREAK"); }
    static divider() { return new Block("DIVIDER"); }
    size(pt) { this.sizePt = pt; return this; }
    setBold() { this.bold = true; return this; }
    setItalic() { this.italic = true; return this; }
    setAccent() { this.accent = true; return this; }
    setMuted() { this.muted = true; return this; }
    setAlign(a) { this.align = a; return this; }
}

/** Expérience ou formation d'un CV. */
export class CvItem {
    constructor() { this.title = ""; this.org = ""; this.period = ""; this.details = ""; this.bullets = []; }
}

/** Contenu d'un CV (modèles : band, center, dark, light). */
export class Cv {
    constructor() {
        this.model = "band"; this.name = ""; this.job = ""; this.contacts = []; this.photoRef = ""; this.photo = null;
        this.profile = ""; this.references = ""; this.experience = []; this.education = []; this.skills = []; this.languages = []; this.interests = [];
        this.lContact = "Coordonnées"; this.lProfile = "Profil"; this.lSkills = "Compétences"; this.lExperience = "Expérience professionnelle";
        this.lEducation = "Formation"; this.lLanguages = "Langues"; this.lInterests = "Centres d'intérêt"; this.lReferences = "Références";
        this.personal = []; this.computer = []; this.certifications = []; this.activities = [];
        this.lPersonal = "Informations personnelles"; this.lComputer = "Informatique"; this.lCertifications = "Certifications"; this.lActivities = "Activités associatives";
    }
}

export class Slide {
    constructor(title, bullets) {
        this.title = safe(title); this.bullets = clean(bullets); this.png = null; this.pxW = 0; this.pxH = 0;
        this.imgType = "png"; this.caption = ""; this.imageRef = ""; this.legend = null; this.statement = false;
        this.tableHeader = []; this.tableRows = [];
    }
    static statement(text) { const s = new Slide(text, []); s.statement = true; return s; }
}

const UNNUMBERED = ["introduction", "conclusion", "références", "references", "reference", "bibliographie", "bibliography",
    "remerciements", "acknowledg", "annexe", "appendix", "appendices", "résumé", "abstract", "sommaire", "plan de travail",
    "dédicace", "dedication", "liste des", "list of", "fiche de certification", "certification of originality", "attestation", "l'auteur", "about the author", "المؤلف", "table des matières", "table of contents", "épigraphe", "avant-propos", "foreword",
    "glossaire", "glossary", "sigles", "abréviations", "abbreviations", "إهداء", "قائمة", "ملاحق",
    "مقدمة", "خاتمة", "المراجع", "شكر", "ملخص"];
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV", "XVI", "XVII", "XVIII", "XIX", "XX"];

export const roman = (n) => (n >= 1 && n <= ROMAN.length ? ROMAN[n - 1] : String(n));
export const romanLower = (n) => roman(n).toLowerCase();

export class Doc {
    constructor() {
        this.title = ""; this.subtitle = ""; this.author = ""; this.institution = ""; this.date = ""; this.extra = ""; this.cover = false;
        this.coverModel = "SIMPLE"; this.headerLeft = ""; this.headerRight = ""; this.logoLeftRef = ""; this.logoRightRef = "";
        this.logoLeft = null; this.logoRight = null; this.supervision = ""; this.group = ""; this.infoLines = "";
        this.participantsLabel = "NOMS DES PARTICIPANTS :"; this.themeLabel = "THEME"; this.supervisionLabel = "Sous la supervision de";
        this.memberHeader = []; this.members = []; this.membersLabel = "MEMBRES DU GROUPE"; this.banner = "";
        // Modèle « plusieurs établissements » : [{ top, bottom, logoRef, logo }], disposition 0 côte à côte, 1 centrée, 2 bandeau de logos
        // En-tête et pied de page académiques (titre, année ; auteur, diplôme, page)
        this.runAcademic = false; this.runFootMid = "";
        // Style des tableaux : "" coloré (thème), "academic" trois filets sans traits verticaux, "grid" quadrillage noir sobre
        this.tableStyle = "";
        this.insts = []; this.instLayout = 0; this.deptLines = ""; this.photoRef = ""; this.photo = null; this.boxText = "";
        this.gradeBoxes = false; this.gradeLabel = "NOTE FINALE"; this.observationLabel = "OBSERVATION"; this.yearLabel = "Année académique";
        this.pageBorder = false; this.breakBeforeH1 = false;
        this.romanPrelim = false; this.chapters = false; this.chapterWord = "CHAPITRE";
        this.fontScale = 1; this.cv = null;
        this.toc = false; this.tocTitle = "PLAN DE TRAVAIL"; this.numberHeadings = false; this.pageWordFooter = false;
        this.style = "MODERN"; this.theme = new DocTheme(); this.rtl = false; this.landscape = false;
        this.blocks = []; this.slides = [];
    }
    add(b) { if (b) this.blocks.push(b); return this; }
    isPresentation() { return this.slides.length > 0; }

    headingLabels() {
        const out = [];
        let n1 = 0, n2 = 0, n3 = 0, inChapter = false;
        for (const b of this.blocks) {
            if (b.type !== "HEADING" || b.level <= 0) { out.push(null); continue; }
            const t = b.text;
            const lower = t.toLowerCase();
            if (this.chapters) {
                if (b.level === 1 && UNNUMBERED.some((u) => lower.startsWith(u))) { inChapter = false; out.push(t.toUpperCase()); continue; }
                if (b.level === 1) { n1++; n2 = 0; n3 = 0; inChapter = true; out.push(this.chapterWord + " " + roman(n1) + " : " + t.toUpperCase()); }
                else if (b.level === 2 && inChapter) { n2++; n3 = 0; out.push(roman(n1) + "." + n2 + ". " + t); }
                else if (b.level >= 3 && inChapter && n2 > 0) { n3++; out.push(roman(n1) + "." + n2 + "." + n3 + ". " + t); }
                else out.push(t);
                continue;
            }
            if (!this.numberHeadings || UNNUMBERED.some((u) => lower.startsWith(u))) {
                out.push(b.level === 1 && this.numberHeadings ? t.toUpperCase() : t);
                continue;
            }
            if (b.level === 1) { n1++; n2 = 0; out.push((n1 <= ROMAN.length ? ROMAN[n1 - 1] : String(n1)) + ". " + t.toUpperCase()); }
            else if (b.level === 2) { n2++; out.push(n2 + ". " + t); }
            else out.push(t);
        }
        return out;
    }
}
