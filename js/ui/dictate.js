// Dictée vocale : on parle, le texte s'écrit en direct dans la rubrique (reconnaissance vocale du navigateur, gratuite).

const SR = typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
const LOCALE = { fr: "fr-FR", en: "en-US", ar: "ar-SA" };
const ANDROID = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);

/** La dictée est-elle possible dans ce navigateur ? (Chrome, Edge, Safari : oui ; Firefox : non) */
export const canDictate = () => !!SR;

// Commandes de ponctuation dites à voix haute. « point » seul ne compte qu'en fin de phrase dictée
// (sinon « un point important » deviendrait « un . important »).
const COMMANDS = {
    fr: [
        [/(?<!\p{L})(?:retour à la ligne|à la ligne|nouvelle ligne|nouveau paragraphe)(?!\p{L})/giu, "\n"],
        [/(?<!\p{L})points? d'interrogation(?!\p{L})/giu, "?"], [/(?<!\p{L})points? d'exclamation(?!\p{L})/giu, "!"], [/(?<!\p{L})points de suspension(?!\p{L})/giu, "…"],
        [/(?<!\p{L})point[- ]virgule(?!\p{L})/giu, ";"], [/(?<!\p{L})deux[- ]points(?!\p{L})/giu, ":"], [/(?<!\p{L})virgule(?!\p{L})/giu, ","], [/(?<!\p{L})point final(?!\p{L})/giu, "."],
        [/(?<!\p{L})ouvrez? la parenthèse(?!\p{L})/giu, "("], [/(?<!\p{L})fermez? la parenthèse(?!\p{L})/giu, ")"],
    ],
    en: [
        [/(?<!\p{L})(?:new line|new paragraph|next line)(?!\p{L})/giu, "\n"],
        [/(?<!\p{L})question mark(?!\p{L})/giu, "?"], [/(?<!\p{L})exclamation (?:mark|point)(?!\p{L})/giu, "!"], [/(?<!\p{L})semicolon(?!\p{L})/giu, ";"], [/(?<!\p{L})colon(?!\p{L})/giu, ":"],
        [/(?<!\p{L})comma(?!\p{L})/giu, ","], [/(?<!\p{L})full stop(?!\p{L})/giu, "."], [/(?<!\p{L})open bracket(?!\p{L})/giu, "("], [/(?<!\p{L})close bracket(?!\p{L})/giu, ")"],
    ],
    ar: [
        [/(?:سطر جديد|فقرة جديدة)/g, "\n"], [/علامة استفهام/g, "؟"], [/علامة تعجب/g, "!"], [/فاصلة منقوطة/g, "؛"],
        [/نقطتان/g, ":"], [/فاصلة/g, "،"],
    ],
};
const END_POINT = { fr: /\s*(?<!\p{L})point\s*$/iu, en: /\s*(?<!\p{L})(?:period|point)\s*$/iu, ar: /\s*نقطة\s*$/ };

/** Met en forme un morceau dicté : commandes de ponctuation, espaces. */
function shape(raw, lang, multi, last) {
    let t = String(raw || "").trim();
    if (!t) return "";
    if (last && END_POINT[lang]) t = t.replace(END_POINT[lang], ".");
    for (const [re, rep] of COMMANDS[lang] || []) t = t.replace(re, ` ${rep} `);
    if (!multi) t = t.replace(/\s*\n\s*/g, " ");
    return tidy(t, lang);
}

function tidy(t, lang) {
    t = t.replace(/[ \t]+/g, " ")
        .replace(/ *\n */g, "\n")
        .replace(/\s+([,.…)،])/g, "$1")
        .replace(/\(\s+/g, "(")
        .replace(/([.,;:!?…،؛])(?=[^\s\n.,;:!?…)"»])/g, "$1 ");
    // Typographie française : espace avant ; : ! ?
    t = lang === "fr" ? t.replace(/\s*([;:!?])/g, " $1") : t.replace(/\s+([;:!?؟])/g, "$1");
    return t.replace(/^ +| +$/gm, "");
}

/** Majuscule au début d'une phrase. */
const capitalize = (t) => t.replace(/(^|[.!?…؟]\s+|\n\s*)(\p{Ll})/gu, (m, a, b) => a + b.toUpperCase());

let current = null; // une seule dictée à la fois

/** Petit bouton micro à côté d'une rubrique. env = { s, lang, toast, onDone(start, end, text) }. */
export function micButton(input, env) {
    if (!SR) return null;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mic-mini";
    btn.title = env.s("mic_title");
    btn.setAttribute("aria-label", env.s("mic_title"));
    btn.setAttribute("aria-pressed", "false");
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2Z"/></svg>';
    btn.addEventListener("click", () => {
        if (current && current.btn === btn) current.stop();
        else start(input, btn, env);
    });
    return btn;
}

function start(input, btn, env) {
    if (current) current.stop();
    const lang = LOCALE[env.lang] ? env.lang : "fr";
    const multi = input.tagName === "TEXTAREA";
    const value = input.value || "";
    const selStart = input.selectionStart ?? value.length, selEnd = input.selectionEnd ?? value.length;
    // Sans curseur placé (champ jamais touché), on écrit à la fin.
    const atEnd = document.activeElement !== input;
    const pre = atEnd ? value : value.slice(0, selStart), post = atEnd ? "" : value.slice(selEnd);
    let committed = ""; // texte des sessions précédentes (Android relance une session à chaque pause)
    let active = true, session = "", heard = false;
    const rec = new SR();
    rec.lang = LOCALE[lang];
    rec.interimResults = true;
    rec.continuous = !ANDROID;
    rec.maxAlternatives = 1;

    const join = (a, b) => (!a ? b : !b ? a : /[\s\n]$/.test(a) || /^[\n,.;:!?…)،]/.test(b) ? a + b : a + " " + b);
    const render = (interim) => {
        let said = tidy(join(join(committed, session), interim), lang);
        if (!said) return;
        const startSentence = !pre.trim() || /[.!?…؟]\s*$|\n\s*$/.test(pre);
        said = capitalize((startSentence ? "" : "x ") + said).slice(startSentence ? 0 : 2);
        const sep = !pre || /[\s\n(]$/.test(pre) || /^[,.;:!?…)]/.test(said) ? "" : " ";
        const tail = post && !/^[\s\n,.;:!?…)]/.test(post) ? " " : "";
        input.value = pre + sep + said + tail + post;
        const caret = (pre + sep + said).length;
        try { input.setSelectionRange(caret, caret); } catch (e) { /* champ sans sélection */ }
        input.dispatchEvent(new Event("input", { bubbles: true }));
        ctl.range = [pre.length + sep.length, caret];
    };
    rec.onresult = (e) => {
        if (!input.isConnected) { stop(); return; }
        let fin = "", interim = "";
        for (let i = 0; i < e.results.length; i++) {
            const r = e.results[i];
            if (r.isFinal) fin = join(fin, shape(r[0].transcript, lang, multi, true));
            else interim = join(interim, shape(r[0].transcript, lang, multi, false));
        }
        session = fin;
        heard = true;
        render(interim);
    };
    rec.onerror = (e) => {
        if (e.error === "no-speech" || e.error === "aborted") return;
        active = false;
        env.toast(env.s(e.error === "not-allowed" || e.error === "service-not-allowed" ? "mic_denied" : e.error === "network" ? "mic_network" : "mic_error"));
    };
    rec.onend = () => {
        committed = join(committed, session);
        session = "";
        if (active && input.isConnected) { try { rec.start(); return; } catch (e) { /* relance impossible */ } }
        finish();
    };
    const finish = () => {
        if (current !== ctl) return;
        current = null;
        btn.classList.remove("on");
        btn.setAttribute("aria-pressed", "false");
        btn.title = env.s("mic_title");
        window.removeEventListener("hashchange", stop);
        if (heard && ctl.range && env.onDone) {
            const [a, b] = ctl.range;
            const said = input.value.slice(a, b);
            if (said.trim()) env.onDone(a, b, said);
        }
    };
    const stop = () => { active = false; try { rec.stop(); } catch (e) { finish(); } };
    const ctl = { btn, stop, range: null };
    current = ctl;
    window.addEventListener("hashchange", stop);
    btn.classList.add("on");
    btn.setAttribute("aria-pressed", "true");
    btn.title = env.s("mic_stop");
    try { rec.start(); } catch (e) { finish(); env.toast(env.s("mic_error")); return; }
    input.focus({ preventScroll: true });
}

/** Arrête la dictée en cours (changement d'écran…). */
export const stopDictation = () => { if (current) current.stop(); };
