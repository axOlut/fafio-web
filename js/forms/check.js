// Contrôle qualité avant export : ce qu'un correcteur remarquerait (rubriques vides, figures sans légende, « … » oubliés…).
import { t, isVisible, Form } from "./model.js";

const T = {
    required: t("Rubrique obligatoire vide : %s", "Required field is empty: %s", "خانة إلزامية فارغة: %s"),
    figEmpty: t("La figure %s est vide (aucune image ni donnée).", "Figure %s is empty (no image or data).", "الشكل %s فارغ."),
    figCaption: t("La figure %s n'a pas de légende.", "Figure %s has no caption.", "الشكل %s بلا تعليق."),
    dots: t("Il reste des « … » à compléter : %s", "There are \"…\" left to fill in: %s", "بقيت « … » يجب إكمالها: %s"),
    abstract: t("Il y a un résumé mais pas d'abstract en anglais.", "There is a summary but no English abstract.", "يوجد ملخص دون ملخص بالإنجليزية."),
    resume: t("Il y a un abstract mais pas de résumé en français.", "There is an abstract but no French summary.", "يوجد ملخص بالإنجليزية دون ملخص بالفرنسية."),
    refs: t("Aucune référence bibliographique.", "No references.", "لا توجد مراجع."),
    longTitle: t("Le titre est très long (%s mots) : 20 mots au plus se lisent mieux.", "The title is very long (%s words): 20 words or fewer read better.", "العنوان طويل جدًا (%s كلمة)."),
    lists: t("Les listes des tableaux et des figures sont activées, mais le document n'a aucune figure.", "Lists of tables and figures are on, but the document has no figure.", "قائمتا الجداول والأشكال مفعّلتان لكن لا توجد أشكال."),
    certif: t("La fiche de certification n'a aucun encadreur à faire signer.", "The certificate has no supervisor to sign.", "الشهادة بلا مشرف للتوقيع."),
    footMid: t("Pied de page académique : le texte du milieu (diplôme, filière) est vide.", "Academic footer: the middle text (degree, programme) is empty.", "التذييل الأكاديمي: النص الأوسط فارغ."),
    spaces: t("Espaces en double dans : %s", "Double spaces in: %s", "مسافات مزدوجة في: %s"),
    itemEmpty: t("Partie sautée (vide) : %s", "Skipped part (empty): %s", "جزء متروك (فارغ): %s"),
    todo: t("Il reste %s « [à compléter] » à remplir avec tes vraies informations.", "%s \"[to be completed]\" are left to fill in with your real information.", "بقي %s « [يُستكمل] » لإكماله بمعلوماتك الحقيقية."),
};

const fill = (txt, v) => txt.replace("%s", v);

/** Liste des points à vérifier (vide si tout va bien). */
export function checkDoc(type, data, lang) {
    const tr = (x) => x.get(lang);
    const out = [];
    const f = new Form(data);
    const v = data.values || {};
    const label = (fd) => tr(fd.label);
    const fields = type.fields.filter((fd) => isVisible(fd, v));
    for (const fd of fields) if (fd.required && !String(v[fd.id] || "").trim()) out.push(fill(tr(T.required), label(fd)));
    // « … » laissés dans l'en-tête ou les établissements
    const cover = data.cover ? (type.coverFields || []).filter((fd) => isVisible(fd, v)) : [];
    const dotted = [];
    for (const fd of [...fields, ...cover]) if (/…|\.\.\./.test(String(v[fd.id] || "")) && fd.type !== "IMAGE") dotted.push(label(fd));
    if (data.cover && v.cv_model === "3") (data.groups.cv_insts || []).forEach((it, i) => {
        if (/…/.test(`${it.inst_top || ""} ${it.inst_bottom || ""}`)) dotted.push(`${tr(t("Établissement", "Institution", "مؤسسة"))} ${i + 1}`);
    });
    if (dotted.length) out.push(fill(tr(T.dots), dotted.join(", ")));
    // Éléments de groupes (questions, chapitres, expériences…) dont un champ obligatoire est vide
    const skipped = [];
    for (const g of type.groups || []) (data.groups[g.id] || []).forEach((it, i) => {
        if (g.fields.some((fd) => fd.required && isVisible(fd, it) && !String(it[fd.id] || "").trim())) skipped.push(`${tr(g.itemLabel)} ${i + 1}`);
    });
    if (skipped.length) out.push(fill(tr(T.itemEmpty), skipped.slice(0, 8).join(", ") + (skipped.length > 8 ? "…" : "")));
    const todoN = (JSON.stringify({ v: data.values, g: data.groups }).match(/\[(?:à compléter|to be completed|يُستكمل)\]/g) || []).length;
    if (todoN) out.push(fill(tr(T.todo), todoN));
    // Figures
    const figs = f.items("figures");
    figs.forEach((it, i) => {
        const kind = it.kind || "0";
        const empty = kind === "1" ? !String(it.data || "").trim() : !String(it.image || "").trim();
        if (empty) out.push(fill(tr(T.figEmpty), i + 1));
        else if (!String(it.caption || "").trim()) out.push(fill(tr(T.figCaption), i + 1));
    });
    // Pages liminaires et fin de document
    const has = (id) => type.fields.some((fd) => fd.id === id);
    if (has("resume") && has("abstract")) {
        if (f.v("resume") && !f.v("abstract")) out.push(tr(T.abstract));
        if (f.v("abstract") && !f.v("resume")) out.push(tr(T.resume));
    }
    if (type.id === "memoire" && !f.v("references")) out.push(tr(T.refs));
    const words = String(v.title || "").trim().split(/\s+/).filter((w) => w).length;
    if (words > 25) out.push(fill(tr(T.longTitle), words));
    if (type.id === "stage" && v.lists === "1" && !figs.length) out.push(tr(T.lists));
    if (v.certif === "1") {
        const sup = type.id === "memoire" ? f.v("director") || f.v("supervisors") : f.v("supervisor") || f.v("tutor");
        if (!sup) out.push(tr(T.certif));
    }
    if (data.cover && v.cv_running === "1" && !f.v("cv_foot_mid")) out.push(tr(T.footMid));
    const doubled = fields.filter((fd) => (fd.type === "MULTILINE" || fd.type === "TEXT") && / {2,}\S/.test(String(v[fd.id] || "").replace(/^ +/gm, ""))).map(label);
    if (doubled.length) out.push(fill(tr(T.spaces), doubled.slice(0, 4).join(", ")));
    return out;
}
