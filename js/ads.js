// Bannières AdSense du site (comme les bannières de l'application Android) : elles restent visibles pour tout le monde.
// Les vidéos qui donnent des crédits, elles, ne concernent que l'application.
export const ADS = {
    client: "ca-pub-7124164223438835", // compte AdSense d'axOlut (identifiant public, déjà sur axolut.net/ads.txt)
    slot: "", // « bloc d'annonces » display créé dans AdSense (identifiant public) — vide = aucune bannière
    hosts: ["fafio.axolut.net"], // seulement sur le vrai site (pas en local, pas sur github.io)
};

let loaded = false;
function load() {
    if (loaded) return;
    loaded = true;
    const sc = document.createElement("script");
    sc.async = true;
    sc.crossOrigin = "anonymous";
    sc.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + ADS.client;
    document.head.appendChild(sc);
}

/** Bannière à poser en bas d'un écran ; rien du tout si la bannière n'est pas configurée. */
export function banner() {
    if (!ADS.slot || !ADS.hosts.includes(location.hostname) || !navigator.onLine) return null;
    load();
    const ins = document.createElement("ins");
    ins.className = "adsbygoogle";
    ins.style.display = "block";
    ins.setAttribute("data-ad-client", ADS.client);
    ins.setAttribute("data-ad-slot", ADS.slot);
    ins.setAttribute("data-ad-format", "horizontal");
    ins.setAttribute("data-full-width-responsive", "true");
    const box = document.createElement("div");
    box.className = "ad-banner";
    box.appendChild(ins);
    // la bannière est remplie une fois à l'écran
    requestAnimationFrame(() => { try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (e) { /* bloqueur de pub */ } });
    return box;
}
