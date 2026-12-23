/* carte.js — la sezione CARTE: mazzi di carte «a mente» da GIOCARE (non sono ripassi).
   Regole approvate il 21/12/2026: ../../Materiali/Recordatio/REGOLE-carte.md (anteprima: anteprima-carte.html).
   - Le carte NON entrano nel neurone, nel calendario, nei conteggi o nelle notifiche: stanno in chiavi a parte.
   - Tre tipi di carta: «gira» (pensi, giri, Lo sapevo / Non lo sapevo), «vf» (vero o falso) e «scelta» (3 opzioni,
     anche 3 grafici): queste ultime due si correggono da sole. Formule tra $…$ / $$…$$ disegnate con KaTeX.
   - Niente scadenze: ogni carta ha un LIVELLO (0 nuova, 1 da rivedere, 2-3 in corso, 4 la sai) e la pesca è a «biglietti»:
     le sbagliate ne hanno di più, quindi tornano più spesso.

   Dati (sincronizzati con Supabase nella tabella recordatio_dati, con la sua Row Level Security, come tutto il resto):
   - carte:mazzo:<id>  {nome, desc, fonte "sito"|"file", versione, aggiunto, novita, carte[] (solo per i mazzi da file)}
   - carte:prog:<id>   {liv {idCarta: 0-4}}
   - carte:scelta      {mazzi [id…] (vuoto = tutti), lung 10|15|20}
   - carte:record      {"<id>+<id>|15": punti}  un record per ogni scelta di mazzi e ogni lunghezza
   - carte:visti       {idMazzo: 1}  mazzi del sito già proposti: quelli NUOVI di una raccolta si aggiungono da soli, quelli eliminati no
   Un mazzo per ogni mappa (MT01, MT02…): in partita si pescano le carte da tutti i mazzi scelti.
   Le carte dei mazzi del SITO non vanno su Supabase: si scaricano dal sito di Fisica 2 (copia nel telefono, localStorage)
   e si riscaricano da sole quando sul sito cambia la «versione» (vedi strumenti/carte/carte_a_mente.py in Fisica 2). */
import * as D from "./dati.js?v=20261223132152";

export const SITO = "https://gfeola21gf-ai.github.io/fisica-2/carte/";
const KATEX = "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/";
const LUNGHEZZE = [10, 15, 20];
const LETTERE = "ABC";
const MAX_RIV = 20;   // «Rivedi le sbagliate»: tutte, fino a 20 per partita
let A;   // agganci all'app: { U, render, mostra, chiedi, apriSchermo, chiudiSchermo, schermo, esc, ICO }
export function collega(agganci) {
  A = agganci;
  A.U.k = { G: null, sito: null, scarica: null, controllato: null, vetrina: null };
}

// ---------- icone proprie ----------
const sv = (d, w = 21, sw = 1.6) => `<svg width="${w}" height="${w}" viewBox="0 0 21 21" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICONA = sv('<rect x="7.5" y="3" width="10" height="14" rx="2" transform="rotate(9 12.5 10)"/><rect x="3.5" y="4.5" width="10" height="14" rx="2"/>');
const I = {
  ava: sv('<path d="M8 4.5l6 6-6 6"/>', 14, 1.8),
  giro: sv('<path d="M16 8a6 6 0 10.5 5"/><path d="M16.5 3.5V8H12"/>', 15, 1.8),
  ok: sv('<path d="M4.5 11l4 4 8-9"/>', 15, 2.2),
  scint: `<svg class="k-scint" width="14" height="14" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1l2.2 6.8L19 10l-6.8 2.2L10 19l-2.2-6.8L1 10l6.8-2.2z" fill="currentColor"/></svg>`,
};

// ---------- formule (KaTeX, caricato solo quando servono le carte) ----------
let kx = null, kxCarica = null;
const memo = new Map();
function caricaKatex() {
  if (kx || kxCarica) return;
  kxCarica = new Promise((ok, no) => {
    const l = document.createElement("link"); l.rel = "stylesheet"; l.href = KATEX + "katex.min.css"; document.head.append(l);
    const s = document.createElement("script"); s.src = KATEX + "katex.min.js"; s.onload = ok; s.onerror = no; document.head.append(s);
  }).then(() => { kx = window.katex; memo.clear(); if (A.U.vista === "carte" && (!A.schermo() || mioSchermo(A.schermo().tipo))) A.render(); }).catch(() => { kxCarica = null; });
}
/** testo di una carta → HTML: $…$ formula in riga, $$…$$ formula a parte, **grassetto**; tutto il resto è testo semplice */
export function tx(s) {
  s = String(s ?? "");
  if (memo.has(s)) return memo.get(s);
  if (!kx) caricaKatex();
  const h = s.split(/(\$\$[\s\S]+?\$\$|\$[^$]+?\$)/).map((p, i) => {
    if (i % 2) {
      const disp = p.startsWith("$$"), m = disp ? p.slice(2, -2) : p.slice(1, -1);
      if (!kx) return `<span class="k-tex${disp ? " d" : ""}">${A.esc(m)}</span>`;
      try { return kx.renderToString(m, { displayMode: disp, throwOnError: false }); } catch { return A.esc(m); }
    }
    return A.esc(p).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  }).join("");
  if (kx) memo.set(s, h);
  return h;
}
/** i disegni delle carte (SVG) diventano immagini: così non possono eseguire nulla */
const disegno = (s, cls = "k-fig") => s ? `<img class="${cls}" alt="" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}">` : "";
const opz = o => String(o).startsWith("<svg") ? disegno(o, "k-fig k-ofig") : `<span>${tx(o)}</span>`;

// ---------- dati ----------
const PM = "carte:mazzo:", PP = "carte:prog:";
const ordine = m => (m.sigla ? "1" + m.sigla : "2") + (m.aggiunto || "");   // le mappe in ordine, poi i mazzi da file
const mazzi = () => D.elenco(PM).map(([k, v]) => ({ ...v, id: k.slice(PM.length) })).sort((a, b) => ordine(a).localeCompare(ordine(b)));
const mazzo = id => { const v = D.leggi(PM + id); return v ? { ...v, id } : null; };
const prog = id => ({ liv: {}, ...(D.leggi(PP + id) || {}) });
const scrivi = (k, v) => D.senzaRegistro(() => D.scrivi(k, v));   // le partite non entrano in «annulla» (⌘Z)
const salvaMazzo = m => { const { id, ...v } = m; scrivi(PM + id, v); };
const CACHE = id => "recordatio.carte." + id;
const memoria = {};
function cache(id) {
  if (!memoria[id]) try { memoria[id] = JSON.parse(localStorage.getItem(CACHE(id)) || "null"); } catch { /* copia rovinata: si riscarica */ }
  return memoria[id] || null;
}
function salvaCache(id, v) { memoria[id] = v; try { localStorage.setItem(CACHE(id), JSON.stringify(v)); } catch { /* spazio pieno: resta in memoria */ } }
const carteDi = m => m ? (m.fonte === "file" ? m.carte || [] : cache(m.id)?.carte || []) : [];

const corto = m => m.sigla || m.nome;

// ---------- quali mazzi sono in gioco ----------
const scelta = () => ({ mazzi: [], lung: 15, ...(D.leggi("carte:scelta") || {}) });
const salvaScelta = v => scrivi("carte:scelta", { ...scelta(), ...v });
/** i mazzi scelti; nessuno scelto = tutti */
function inGioco(lista = mazzi()) { const s = scelta().mazzi, v = lista.filter(m => s.includes(m.id)); return v.length ? v : lista; }
/** le carte di più mazzi insieme: «uid» le distingue (due mazzi da file possono avere gli stessi id), «l» è il livello */
const riunisci = lista => lista.flatMap(m => { const { liv } = prog(m.id); return carteDi(m).map(c => ({ ...c, mz: m.id, uid: m.id + "/" + c.id, da: c.mappa || corto(m), l: liv[c.id] || 0 })); });
const chiaveRec = (ids, n) => [...ids].sort().join("+") + "|" + n;
const record = (ids, n) => (D.leggi("carte:record") || {})[chiaveRec(ids, n)] ?? null;
const salvaRecord = (ids, n, punti) => scrivi("carte:record", { ...(D.leggi("carte:record") || {}), [chiaveRec(ids, n)]: punti });

// ---------- livelli e pesca ----------
const cat = l => l >= 4 ? "sai" : l >= 2 ? "corso" : l === 1 ? "riv" : "nuove";
const BIGLIETTI = { riv: 4, nuove: 3, corso: 2, sai: 1 };
function conta(carte) { const n = { sai: 0, corso: 0, riv: 0, nuove: 0 }; carte.forEach(c => n[cat(c.l)]++); return n; }
const mappeDi = carte => [...new Set(carte.map(c => c.mappa).filter(Boolean))].sort();
export function pesca(carte, quante) {
  const resto = [...carte], scelte = [];
  while (scelte.length < quante && resto.length) {
    const pesi = resto.map(c => BIGLIETTI[cat(c.l)]);
    let r = Math.random() * pesi.reduce((a, b) => a + b, 0), k = 0;
    while ((r -= pesi[k]) > 0 && k < pesi.length - 1) k++;
    scelte.push(resto[k].uid); resto.splice(k, 1);
  }
  return scelte;
}
export const molt = serie => serie >= 6 ? 3 : serie >= 3 ? 2 : 1;
export const nuovoLivello = (l, sapevo) => sapevo ? (l === 0 ? 2 : Math.min(4, l + 1)) : 1;

// ---------- sito di Fisica 2: elenco dei mazzi e aggiornamenti automatici ----------
async function scaricaCarte(s) {
  try {
    const r = await fetch(SITO + s.file, { cache: "no-cache" });
    if (!r.ok) throw new Error();
    const carte = await r.json();
    if (!Array.isArray(carte)) throw new Error();
    salvaCache(s.id, { versione: s.versione, carte });
    return carte;
  } catch { return null; }
}
let controlloT = 0, inCorso = null;
const provati = new Set();   // mazzi senza carte per cui ho già tentato il download (niente tentativi a raffica)
/** ridisegna solo se l'elenco dei mazzi è davvero sullo schermo: mai durante una partita, un ripasso o un'altra scheda */
const ridisegna = () => { if (A.U.vista === "carte" && !A.schermo()) A.render(); };
/** guarda sul sito se ci sono mazzi nuovi o aggiornati (al massimo ogni 5 minuti, se non forzato) */
export function controlla(forza = false) {
  if (inCorso) return inCorso;
  if (!forza && Date.now() - controlloT < 5 * 60000) return Promise.resolve();
  controlloT = Date.now();
  return inCorso = allinea().finally(() => { inCorso = null; ridisegna(); });
}
async function allinea() {
  let lista;
  try {
    const r = await fetch(SITO + "mazzi.json", { cache: "no-cache" });
    if (!r.ok) throw new Error();
    lista = (await r.json()).mazzi || [];
  } catch { A.U.k.sito ||= []; return; }
  A.U.k.sito = lista;
  A.U.k.controllato = new Date();
  await dividi(lista);
  for (const m of mazzi().filter(m => m.fonte === "sito")) {
    const s = lista.find(x => x.id === m.id);
    if (!s) continue;
    const c = cache(m.id);
    const nuove = c?.versione === s.versione ? c.carte : await scaricaCarte(s);
    if (!nuove) continue;
    if (m.versione !== s.versione || m.nome !== s.nome || (m.sigla || "") !== (s.sigla || "")) {   // cambiato sul sito (non solo un dispositivo nuovo che scarica)
      const vecchie = new Set((c?.carte || []).map(x => x.id));
      const n = nuove.filter(x => !vecchie.has(x.id)).length;
      const novita = !c || m.versione === s.versione ? m.novita || null : n ? `${n} ${n === 1 ? "carta nuova" : "carte nuove"}` : "Carte aggiornate";
      salvaMazzo({ ...m, ...dalSito(s), novita });
    }
  }
  // mazzi nuovi di una raccolta che hai già (es. la mappa appena scritta): arrivano da soli, una volta sola
  const miei = mazzi(), raccolte = new Set(miei.map(m => m.raccolta).filter(Boolean)), visti = { ...(D.leggi("carte:visti") || {}) };
  let cambiato = false;
  for (const s of lista.filter(s => raccolte.has(s.raccolta) && !visti[s.id])) {
    if (!miei.some(m => m.id === s.id) && !await prendi(s, "Mazzo nuovo")) continue;
    visti[s.id] = 1; cambiato = true;
  }
  if (cambiato) scrivi("carte:visti", visti);
}
const dalSito = s => ({ nome: s.nome, desc: s.desc || "", versione: s.versione, sigla: s.sigla || null, raccolta: s.raccolta || null });
/** scarica un mazzo del sito e lo aggiunge ai tuoi */
async function prendi(s, novita = null) {
  if (!await scaricaCarte(s)) return false;
  salvaMazzo({ id: s.id, fonte: "sito", aggiunto: new Date().toISOString(), ...dalSito(s), novita });
  return true;
}
/** il vecchio mazzo unico MT01-04 diventa un mazzo per mappa: ogni carta porta con sé il suo livello */
async function dividi(lista) {
  for (const v of mazzi().filter(m => lista.some(s => s.sostituisce === m.id))) {
    const nuovi = lista.filter(s => s.sostituisce === v.id), prima = D.leggi(PP + v.id) || {};
    const scaricati = await Promise.all(nuovi.map(s => scaricaCarte(s)));
    if (scaricati.some(c => !c)) continue;   // manca la rete: resta tutto com'è e si riprova
    nuovi.forEach((s, i) => {
      if (!mazzo(s.id)) salvaMazzo({ id: s.id, fonte: "sito", aggiunto: v.aggiunto, ...dalSito(s), novita: null });
      const liv = Object.fromEntries(scaricati[i].filter(c => prima.liv?.[c.id]).map(c => [c.id, prima.liv[c.id]]));
      if (Object.keys(liv).length) scrivi(PP + s.id, { ...prog(s.id), liv: { ...liv, ...prog(s.id).liv } });
    });
    const ids = nuovi.map(s => s.id);
    Object.entries(prima.record || {}).forEach(([n, punti]) => { if (punti > (record(ids, n) ?? 0)) salvaRecord(ids, n, punti); });
    dimentica(v.id);
    salvaScelta({ mazzi: ids });   // si continua a giocare con le stesse mappe di prima: le nuove si accendono con un tocco
  }
}
/** toglie un mazzo, i suoi progressi e la sua copia nel telefono */
function dimentica(id) {
  scrivi(PM + id, null); scrivi(PP + id, null);
  delete memoria[id]; provati.delete(id);
  try { localStorage.removeItem(CACHE(id)); } catch { /* niente */ }
  if (scelta().mazzi.includes(id)) salvaScelta({ mazzi: scelta().mazzi.filter(x => x !== id) });
}

// =====================================================================
// SCHERMATE
// =====================================================================
const pila = (n, az) => `<div class="k-pila ${az ? "az" : ""}"><i></i><i></i><i>${n}</i></div>`;
const GRADI = ["sai", "corso", "riv", "nuove"];
/** l'ASSONE del mazzo: un segmento per ogni carta, colorato dal livello (oltre 40 carte: barra in proporzione) */
function assoneCarte(carte) {
  const n = conta(carte);
  return `<span class="k-fibra">${carte.length <= 40 ? GRADI.map(g => `<i class="k-${g}"></i>`.repeat(n[g])).join("")
    : GRADI.map(g => n[g] ? `<i class="k-${g}" style="flex:${n[g]}"></i>` : "").join("")}</span>`;
}
const legenda = `<div class="k-leg"><span><i class="k-sai"></i>la sai</span><span><i class="k-corso"></i>in corso</span><span><i class="k-riv"></i>sbagliata</span><span><i class="k-nuove"></i>mai vista</span></div>`;
const nCarte = n => `${n} ${n === 1 ? "carta" : "carte"}`;
const elencoE = a => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " e " + a[a.length - 1];

/** una domanda vera dei mazzi scelti sulla carta in cima (la stessa finché non cambi scelta o giochi) */
function vetrina(carte, chi) {
  const k = A.U.k;
  if (k.vetrina?.chi !== chi || !carte.some(c => c.uid === k.vetrina.uid)) {
    const corte = carte.filter(c => c.tipo !== "vf" && c.domanda.replace(/[$*\\{}]/g, "").length <= 95);
    const scelte = corte.length ? corte : carte;
    k.vetrina = { chi, uid: scelte[Math.floor(Math.random() * scelte.length)]?.uid };
  }
  return carte.find(c => c.uid === k.vetrina.uid);
}
/** il dorso delle carte: un piccolo neurone, come quello di Oggi */
const DORSO = `<svg viewBox="0 0 60 80" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M30 26V70M30 14V6M22 17l-6-7M38 17l6-7M21 23l-9 1M39 23l9 1M30 70l-6 5M30 70l6 5"/><circle cx="30" cy="20" r="7.5"/><circle cx="30" cy="20" r="2.4" fill="currentColor"/><g fill="currentColor"><rect x="27" y="33" width="6" height="9" rx="3"/><rect x="27" y="45" width="6" height="9" rx="3"/><rect x="27" y="57" width="6" height="9" rx="3"/></g></svg>`;
function ventaglio(davanti, azione, etichetta) {
  return `<button class="k-vent" data-a="${azione}" aria-label="${etichetta}"><span class="k-dorso uno">${DORSO}</span><span class="k-dorso due">${DORSO}</span><span class="k-cima">${davanti}</span></button>`;
}

/** la scheda «Carte» della barra in basso: scegli i mazzi con un tocco e giochi */
export function vista() {
  controlla();
  const ferma = document.querySelector(".k-vista") ? "ferma" : "";   // l'entrata animata solo quando apri la scheda, non a ogni tocco
  const lista = mazzi(), k = A.U.k;
  const testa = `<div class="halo"></div><div class="vista k-vista ${ferma}"><h1 class="h1">Carte</h1>`;
  if (!lista.length) return `${testa}
    ${ventaglio(`<span class="k-cimad">Un minuto libero, una domanda, la risposta in testa.</span>`, "kAggiungi", "Aggiungi un mazzo")}
    <p class="k-invito">Scegli un mazzo e gioca dove vuoi: non serve un foglio e non ci sono scadenze.</p>
    <button class="btn rosa" data-a="kAggiungi">Aggiungi un mazzo</button></div>`;

  // mazzi senza carte su questo dispositivo: un solo tentativo, poi c'è «Riprova»
  const vuoti = lista.filter(m => m.fonte === "sito" && !carteDi(m).length && !provati.has(m.id));
  if (vuoti.length) { vuoti.forEach(m => provati.add(m.id)); setTimeout(() => controlla(true), 0); }

  const { mazzi: sc, lung } = scelta(), ora = inGioco(lista), tutti = ora.length === lista.length, soloAlcuni = lista.some(m => sc.includes(m.id));
  const carte = riunisci(ora);
  const cosa = ora.length === 1 ? ora[0].nome : tutti ? "Tutti i mazzi" : ora.length > 3 ? `${ora.length} mazzi` : elencoE(ora.map(corto));
  const pillole = lista.length < 2 ? "" : `<div class="k-scelta ${lista.length > 7 ? "fitta" : ""}" role="group" aria-label="Mazzi da giocare">
    <button class="${soloAlcuni ? "" : "on"}" data-a="kScelta" data-id="" aria-pressed="${!soloAlcuni}">Tutti</button>
    ${lista.map(m => { const on = soloAlcuni && sc.includes(m.id); return `<button class="${on ? "on" : ""} ${m.sigla ? "" : "larga"}" data-a="kScelta" data-id="${A.esc(m.id)}" aria-pressed="${on}" aria-label="${A.esc([m.sigla, m.nome].filter(Boolean).join(" "))}">${A.esc(corto(m))}</button>`; }).join("")}</div>`;

  let gioco;
  if (!carte.length) gioco = `${ventaglio(`<span class="k-cimad">${A.esc(cosa)}</span>`, "kRiprova", "Scarica le carte")}${pillole}
    <p class="k-invito">${inCorso || !k.sito ? "Scarico le carte dal sito…" : "Le carte non si sono scaricate. Controlla la rete e riprova."}</p>
    <button class="btn chiaro" data-a="kRiprova">Riprova</button>`;
  else {
    const ids = ora.map(m => m.id), quante = Math.min(lung, carte.length), riv = conta(carte).riv, rec = record(ids, lung);
    const v = vetrina(carte, chiaveRec(ids, ""));
    gioco = `${ventaglio(`<span class="k-cimac">${A.esc(v.da)}</span><span class="k-cimad">${tx(v.domanda)}</span>`, "kGioca", "Gioca")}
    ${pillole}
    <h2 class="k-nome">${A.esc(cosa)}<span>${nCarte(carte.length)}</span></h2>
    <div class="seg3 k-lung" role="group" aria-label="Quante carte">${LUNGHEZZE.map(x => `<button class="${lung === x ? "on" : ""}" data-a="kLung" data-n="${x}" aria-pressed="${lung === x}">${x} carte</button>`).join("")}</div>
    <button class="btn rosa" data-a="kGioca">Gioca ${nCarte(quante)}</button>
    ${riv ? `<button class="btn chiaro k-secondo" data-a="kRivedi">Rivedi ${riv === 1 ? "quella sbagliata" : riv > MAX_RIV ? `${MAX_RIV} delle ${riv} sbagliate` : `le ${riv} sbagliate`}</button>` : ""}
    <p class="k-nota">${carte.length < lung ? `Meno di ${lung} carte: non vale per il record` : rec != null ? `Record con ${lung} carte${lista.length > 1 && !tutti ? " di questa scelta" : ""}: ${rec} punti` : `Nessun record con ${lung} carte${lista.length > 1 && !tutti ? " di questa scelta" : ""}, per ora`}</p>`;
  }
  const riga = m => {
    const cx = riunisci([m]);
    return `<button class="k-mappa" data-a="kElenco" data-id="${A.esc(m.id)}">
      <span class="r">${m.sigla ? `<b>${A.esc(m.sigla)}</b>` : ""}<span class="n">${A.esc(m.nome)}</span><span class="q">${cx.length ? `${conta(cx).sai} su ${cx.length}` : "da scaricare"}${I.ava}</span></span>
      ${assoneCarte(cx)}${m.novita ? `<span class="k-novita">${A.esc(m.novita)}</span>` : ""}</button>`;
  };
  return `${testa}${gioco}
    <div class="sez"><b>Quanto le sai</b><span>tocca per sfogliare</span></div>
    <div class="k-mappe">${lista.map(riga).join("")}</div>
    ${legenda}
    <button class="btn chiaro" style="margin-top:22px" data-a="kAggiungi">Aggiungi un altro mazzo</button></div>`;
}

/** una riga da sfogliare: un tocco apre la risposta (le vero/falso lo dicono, sennò sembrano affermazioni vere) */
const voceCarta = (c, grado, sigla) => `<details><summary><i class="k-pall k-${grado}"></i><span>${sigla ? `<em>${A.esc(c.da)}</em> ` : ""}${c.tipo === "vf" ? `<em>Vero o falso?</em> ` : ""}${tx(c.domanda)}</span></summary><div class="k-risp">${tx(c.risposta || "")}</div></details>`;
/** tutte le carte del mazzo, mappa per mappa: un tocco apre la risposta */
function schermoElenco(sc) {
  const m = mazzo(sc.id);
  if (!m) return `<div class="vista"><button class="iconbtn" data-a="chiudiSchermo" aria-label="Indietro">${A.ICO.ind}</button><div class="vuoto">Questo mazzo non c'è più.</div></div>`;
  const carte = riunisci([m]), ora = A.U.k.controllato?.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
  const gruppi = [...mappeDi(carte), ...(carte.some(c => !c.mappa) ? [""] : [])];
  return `<div class="vista">
    <div class="testa" style="justify-content:flex-start"><button class="iconbtn" data-a="chiudiSchermo" aria-label="Indietro">${A.ICO.ind}</button><h1 class="h1 k-titolo">${m.sigla ? `<small>${A.esc(m.sigla)}</small>` : ""}${A.esc(m.nome)}</h1></div>
    <div style="margin:14px 0 12px">${legenda}</div>
    ${gruppi.map(g => `${gruppi.length > 1 ? `<div class="sez"><b>${A.esc(g || "Senza mappa")}</b><span>${nCarte(carte.filter(c => (c.mappa || "") === g).length)}</span></div>` : ""}
      <div class="card k-elenco">${carte.filter(c => (c.mappa || "") === g).map(c => voceCarta(c, cat(c.l))).join("")}</div>`).join("")}
    <div class="k-piede">${m.fonte === "sito" ? `<p class="k-nota">Il mazzo si aggiorna da solo dal sito${ora ? `, ultimo controllo alle ${ora}` : ""}.</p>` : ""}
      <button class="link rosso" data-a="kElimina" data-id="${A.esc(m.id)}">Elimina mazzo</button></div></div>`;
}

function bottoni(c) {
  const G = A.U.k.G;
  // dopo la prima girata i pulsanti restano, anche se rigiri la carta per rileggere la domanda
  if (G.auto != null) return `<button class="btn rosa" data-a="kAvanti" style="grid-column:1/-1">Avanti</button>`;
  if (G.letta) return `<button class="btn chiaro" data-a="kEsito" data-k="0">Non lo sapevo</button><button class="btn rosa" data-a="kEsito" data-k="1">Lo sapevo</button>`;
  if (c.tipo === "vf") return `<button class="btn chiaro" data-a="kVf" data-k="0">Falso</button><button class="btn chiaro" data-a="kVf" data-k="1">Vero</button>`;
  if (c.tipo === "scelta") return `<div class="k-suggerisci">Tocca la risposta giusta</div>`;
  return `<button class="btn chiaro" data-a="kGira" style="grid-column:1/-1">${I.giro} Gira la carta</button>`;
}
const cartaOra = () => { const G = A.U.k.G; return G.carte.find(x => x.uid === G.ids[G.i]); };
function schermoPartita() {
  const G = A.U.k.G, c = cartaOra(), x = molt(G.serie);
  const seg = G.ids.map((id, k) => `<i class="${k < G.i ? (G.esiti[k] ? "si" : "no") : k === G.i ? "ora" : ""}"></i>`).join("");
  let fronte;
  if (c.tipo === "scelta") fronte = `<div class="k-dom alto"><p>${tx(c.domanda)}</p></div><div class="k-opzioni">${(c.opzioni || []).map((o, k) =>
    `<button class="k-opz" data-a="kScegli" data-k="${k}"><b>${LETTERE[k]}</b>${opz(o)}</button>`).join("")}</div>`;
  else fronte = `<div class="k-dom"><p>${tx(c.domanda)}</p></div><div class="k-tocca">${c.tipo === "vf" ? "vero o falso?" : `${I.giro} tocca per girare`}</div>`;
  let esito = "";
  if (G.auto != null) esito = G.auto ? `<div class="k-esito si">${I.ok} Giusto!</div>`
    : `<div class="k-esito no">${c.tipo === "vf" ? `No: era ${c.vero ? "vero" : "falso"}` : `No: era la ${LETTERE[c.giusta]}`}</div>`;
  // la risposta giusta si rivede sul retro solo se è un grafico (se è testo, la «Risposta» la dice già)
  const giusta = c.tipo === "scelta" && String(c.opzioni[c.giusta]).startsWith("<svg") ? `<div class="k-opz mostra"><b>${LETTERE[c.giusta]}</b>${opz(c.opzioni[c.giusta])}</div>` : "";
  const cap = `<div class="k-cap">${A.esc(c.da || c.mappa || "")}<span>${A.esc(c.cat || "")}</span></div>`;
  return `<div class="k-gioco">
    <div class="k-alto"><button class="iconbtn" data-a="kEsci" aria-label="Esci dalla partita">${A.ICO.x}</button><div class="k-assone">${seg}</div><div class="k-punti">${G.punti}</div></div>
    <div class="k-info"><span>${G.i + 1} di ${G.ids.length}</span>
      <span class="k-serie ${G.serie >= 3 ? "calda" : ""}">${I.scint} serie ${G.serie}${x > 1 ? `<span class="x">×${x}</span>` : ""}</span></div>
    <div class="k-tavolo">${G.i < G.ids.length - 1 ? `<div class="k-sotto"></div>` : ""}
      <div class="k-carta ${G.nuova ? "arriva" : ""} ${G.girata ? "girata" : ""}" id="k-carta"><div class="k-giro" data-a="kGira">
        <div class="k-faccia k-davanti">${cap}${fronte}</div>
        <div class="k-faccia k-dietro">${cap}<div class="k-ricorda">${tx(c.domanda)}</div>
          <div class="k-corpo"><div class="k-dentro">${esito}<div class="k-risp"><small>Risposta</small>${tx(c.risposta)}</div>${giusta}${disegno(c.dr)}
          ${c.perche ? `<div class="k-perche"><small>Perché</small>${tx(c.perche)}</div>` : ""}</div></div></div>
      </div></div></div>
    <div class="k-risposte">${bottoni(c)}</div></div>`;
}

function schermoFine() {
  const G = A.U.k.G;
  const sbagliate = G.ids.filter((id, k) => !G.esiti[k]).map(id => G.carte.find(c => c.uid === id)).filter(Boolean);
  const sapute = G.esiti.filter(Boolean).length, tutte = sapute === G.ids.length;
  const rec = record(G.mazzi, G.ids.length);
  return `<div class="halo"></div><div class="vista k-fine">
    <div class="k-mu">${A.esc(G.titolo)}</div>
    <div class="k-grande">${G.punti}<span> punti</span></div>
    ${G.nuovoRec ? `<div class="k-pillrec">${I.scint} Nuovo record con ${G.ids.length} carte</div>` : G.daContare && rec != null ? `<div class="k-mu">Il tuo record con ${G.ids.length} carte è ${rec}</div>` : ""}
    <div class="k-assone grande" aria-hidden="true">${G.esiti.map(e => `<i class="${e ? "si" : "no"}"></i>`).join("")}</div>
    <p class="k-conto">${tutte ? `Le sapevi tutte e ${G.ids.length}.` : `Ne sapevi ${sapute} su ${G.ids.length}.`}${G.serieMax > 1 ? ` La serie più lunga: ${G.serieMax} di fila.` : ""}</p>
    <button class="btn rosa" data-a="kAncora">Gioca ancora</button>
    ${sbagliate.length ? `<button class="btn chiaro k-secondo" data-a="kSbagliate">Rigioca ${sbagliate.length === 1 ? "quella sbagliata" : `le ${sbagliate.length} sbagliate`}</button>` : ""}
    <button class="link" data-a="kAlMazzo">Torna ai mazzi</button>
    ${sbagliate.length ? `<div class="sez"><b>Da rivedere</b><span>torneranno più spesso</span></div>
      <div class="card k-elenco">${sbagliate.map(c => voceCarta(c, "riv", G.mazzi.length > 1)).join("")}</div>` : ""}</div>`;
}

export function schermo(sc) {
  if (sc.tipo === "elencoCarte") return schermoElenco(sc);
  if (sc.tipo === "partita") return A.U.k.G ? schermoPartita() : "";
  if (sc.tipo === "finePartita") return A.U.k.G ? schermoFine() : "";
  return null;
}
export const mioSchermo = tipo => ["elencoCarte", "partita", "finePartita"].includes(tipo);

// ---------- foglio «Aggiungi mazzo» ----------
export function foglio() {
  const miei = mazzi(), sito = A.U.k.sito, sca = A.U.k.scarica;
  const voce = (id, n, titolo, sotto) => `<div class="k-voce">${pila(n)}<div class="t"><b>${A.esc(titolo)}</b><span>${A.esc(sotto)}</span></div>
    ${sca === id ? `<span class="k-preso">Scarico…</span>` : `<button class="btn rosa" data-a="kScarica" data-id="${A.esc(id)}">Aggiungi</button>`}</div>`;
  let righe;
  if (sito == null) righe = `<div class="vuoto">Guardo sul sito di Fisica 2…</div>`;
  else if (!sito.length) righe = `<div class="vuoto">Non riesco a leggere il sito: controlla la rete.</div>`;
  else {
    const manca = sito.filter(s => !miei.some(m => m.id === s.id)), fatte = new Set();
    righe = manca.map(s => {
      const sorelle = s.raccolta ? manca.filter(x => x.raccolta === s.raccolta) : [];
      if (s.raccolta && !miei.some(m => m.raccolta === s.raccolta) && sorelle.length > 1) {   // la raccolta intera in un colpo solo
        if (fatte.has(s.raccolta)) return "";
        fatte.add(s.raccolta);
        return voce("raccolta:" + s.raccolta, sorelle.length, s.raccolta, `${sorelle.length} mazzi, ${sorelle.reduce((a, x) => a + x.carte, 0)} carte: uno per ogni mappa`);
      }
      return voce(s.id, s.carte, [s.sigla, s.nome].filter(Boolean).join(" "), nCarte(s.carte));
    }).join("") || `<p class="nota" style="margin:0">Hai già tutti i mazzi del sito. Quelli delle prossime mappe arrivano da soli.</p>`;
  }
  return `<div class="tt"><b>Aggiungi mazzo</b><button class="link" data-a="chiudiFoglio">Chiudi</button></div>
    <div class="lab" style="margin:0">Dal sito di Fisica 2</div>${righe}
    <div class="lab" style="margin:6px 0 0">Da un file</div>
    <p class="nota" style="margin:0">JSON oppure CSV con il punto e virgola: davanti;dietro (una carta per riga).</p>
    <label class="btn chiaro">${A.ICO.file} Scegli un file JSON o CSV<input type="file" accept=".json,.csv,application/json,text/csv" data-kfile="1" hidden></label>`;
}

// ---------- importazione da file ----------
function csv(testo) {
  const righe = []; let riga = [], campo = "", q = false;
  for (let i = 0; i < testo.length; i++) {
    const ch = testo[i];
    if (q) { if (ch === '"' && testo[i + 1] === '"') { campo += '"'; i++; } else if (ch === '"') q = false; else campo += ch; }
    else if (ch === '"') q = true;
    else if (ch === ";") { riga.push(campo); campo = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && testo[i + 1] === "\n") i++; riga.push(campo); righe.push(riga); riga = []; campo = ""; }
    else campo += ch;
  }
  if (campo || riga.length) { riga.push(campo); righe.push(riga); }
  return righe.filter(r => r[0]?.trim() && r[1]?.trim());
}
const mappaDa = (...testi) => (testi.join(" ").match(/MT\d{2}/) || [""])[0];
/** da un file: il formato delle carte a mente (tipo, domanda, risposta…) resta com'è; le carte semplici diventano carte «gira» */
export function leggiCarte(nome, testo) {
  let carte;
  if (/\.json$/i.test(nome) || /^\s*[[{]/.test(testo)) {
    let dati = JSON.parse(testo);
    if (!Array.isArray(dati)) dati = dati.carte || [];
    carte = dati.map((c, i) => {
      const tipo = ["gira", "vf", "scelta"].includes(c.tipo) ? c.tipo : "gira";
      const domanda = c.domanda || c.fronte || c.domande || c.titolo || "", risposta = c.risposta || c.retro || c.note || "";
      const base = { id: String(c.id || c.titolo || `c${i + 1}`), mappa: c.mappa || mappaDa(...(c.tag || []), c.titolo || ""), tipo, cat: c.cat || "Carta", domanda, risposta, perche: c.perche || "" };
      if (tipo === "vf") base.vero = !!c.vero;
      if (tipo === "scelta") { base.opzioni = (c.opzioni || []).slice(0, 3).map(String); base.giusta = Number(c.giusta) || 0; }
      if (typeof c.dr === "string" && c.dr.startsWith("<svg")) base.dr = c.dr;
      return base;
    }).filter(c => c.domanda && (c.risposta || c.tipo !== "gira") && (c.tipo !== "scelta" || c.opzioni.length === 3));
  } else {
    carte = csv(testo).map((r, i) => ({ id: `c${i + 1}`, mappa: mappaDa(r[0], r[1]), tipo: "gira", cat: "Carta", domanda: r[0].trim(), risposta: r[1].trim(), perche: (r[2] || "").trim() }));
  }
  return carte;
}
export async function importa(file) {
  try {
    const carte = leggiCarte(file.name, await file.text());
    if (!carte.length) throw new Error();
    const id = "file-" + Date.now().toString(36);
    salvaMazzo({ id, nome: file.name.replace(/\.(json|csv)$/i, ""), desc: "", fonte: "file", carte, aggiunto: new Date().toISOString() });
    salvaScelta({ mazzi: [id] });
    A.U.foglio = null; A.render(); A.mostra(`Importato: ${carte.length} carte`);
  } catch { A.mostra("Questo file non sembra un mazzo di carte"); }
}

// =====================================================================
// PARTITA
// =====================================================================
function nuovaPartita(dati) {
  A.U.k.G = { ...dati, i: 0, girata: false, letta: false, nuova: true, auto: null, punti: 0, serie: 0, serieMax: 0, esiti: [] };
  const sc = A.schermo();
  if (sc && (sc.tipo === "partita" || sc.tipo === "finePartita")) A.U.schermi.pop();
  A.apriSchermo({ tipo: "partita" });
}
/** pesca dai mazzi scelti e comincia; soloRiv = soltanto le carte sbagliate */
function gioca(soloRiv = false) {
  const lista = mazzi(), ora = inGioco(lista), carte = riunisci(ora), { lung } = scelta();
  const ids = pesca(soloRiv ? carte.filter(c => c.l === 1) : carte, soloRiv ? MAX_RIV : lung);
  ora.filter(m => m.novita).forEach(m => salvaMazzo({ ...m, novita: null }));
  const titolo = ora.length === 1 ? [ora[0].sigla, ora[0].nome].filter(Boolean).join(" ") : ora.length > 3 ? `${ora.length} mazzi` : elencoE(ora.map(corto));
  if (ids.length) nuovaPartita({ mazzi: ora.map(m => m.id), titolo, carte, ids, daContare: ids.length === lung && !soloRiv });
}
function giraOra() {
  const G = A.U.k.G;
  if (!G || G.chiusa) return;   // uscito, oppure la carta sta già volando via
  const c = cartaOra();
  if (c.tipo !== "gira" && G.auto == null) return;
  G.girata = !G.girata; G.letta = true; G.nuova = false;
  document.getElementById("k-carta")?.classList.toggle("girata", G.girata);
  const r = document.querySelector(".k-risposte");
  if (r) r.innerHTML = bottoni(c);
}
function correggi(prova) {
  const G = A.U.k.G;
  if (!G || G.chiusa || G.auto != null) return;
  G.auto = !!prova(cartaOra()); G.nuova = false; G.girata = false; A.render();
  setTimeout(giraOra, 40);
}
function rispondi(sapevo) {
  const G = A.U.k.G;
  if (!G || G.chiusa) return;
  G.chiusa = true;
  const c = cartaOra(), p = prog(c.mz);
  c.l = nuovoLivello(p.liv[c.id] || 0, sapevo);
  if (mazzo(c.mz)) scrivi(PP + c.mz, { ...p, liv: { ...p.liv, [c.id]: c.l } });
  G.esiti[G.i] = sapevo;
  let guadagno = 0;
  if (sapevo) { G.serie++; guadagno = 10 * molt(G.serie); G.punti += guadagno; G.serieMax = Math.max(G.serieMax, G.serie); }
  else G.serie = 0;
  const fine = G.i + 1 >= G.ids.length;
  if (fine) {
    const n = G.ids.length, rec = record(G.mazzi, n);
    G.nuovoRec = G.daContare && G.punti > (rec ?? 0);
    if (G.nuovoRec) salvaRecord(G.mazzi, n, G.punti);
  }
  const el = document.getElementById("k-carta");
  el?.classList.remove("arriva"); el?.classList.add(sapevo ? "via-si" : "via-no");
  if (guadagno) { const v = document.createElement("div"); v.className = "k-volo"; v.textContent = "+" + guadagno; document.querySelector(".k-gioco")?.append(v); }
  setTimeout(() => {
    if (A.U.k.G !== G) return;   // sei uscito mentre la carta volava via
    G.chiusa = false;
    if (fine) { A.U.schermi.pop(); A.apriSchermo({ tipo: "finePartita" }); return; }
    G.i++; G.girata = false; G.letta = false; G.nuova = true; G.auto = null;
    A.render();
  }, 300);
}

// ---------- azioni (data-a="k…") ----------
export const azioni = {
  kScelta: ({ id }) => {
    const c = mazzi().map(m => m.id), s = scelta().mazzi.filter(x => c.includes(x));
    let v = !id ? [] : s.includes(id) ? s.filter(x => x !== id) : [...s, id];
    if (v.length === c.length) v = [];   // tutti scelti a mano = «Tutti»
    salvaScelta({ mazzi: v }); A.render();
  },
  kElenco: ({ id }) => { const m = mazzo(id); if (m?.novita) salvaMazzo({ ...m, novita: null }); A.apriSchermo({ tipo: "elencoCarte", id }); },
  kRiprova: () => { A.U.k.sito = null; controlla(true); A.render(); },
  kAggiungi: () => { if (!A.U.k.sito?.length) A.U.k.sito = null; A.U.foglio = { tipo: "carte" }; A.render(); controlla(true); },
  kScarica: async ({ id }) => {
    const sito = A.U.k.sito || [], miei = mazzi();
    const quali = id.startsWith("raccolta:") ? sito.filter(s => "raccolta:" + s.raccolta === id && !miei.some(m => m.id === s.id)) : sito.filter(s => s.id === id);
    if (!quali.length || A.U.k.scarica) return;
    A.U.k.scarica = id; A.render();
    const esiti = await Promise.all(quali.map(s => prendi(s))), presi = quali.filter((s, i) => esiti[i]);
    A.U.k.scarica = null;
    if (presi.length) scrivi("carte:visti", { ...(D.leggi("carte:visti") || {}), ...Object.fromEntries(presi.map(s => [s.id, 1])) });
    if (presi.length < quali.length) { A.render(); return A.mostra("Non riesco a scaricare tutto: controlla la rete e riprova"); }
    A.U.foglio = null; A.render(); A.mostra(presi.length > 1 ? `Aggiunti ${presi.length} mazzi` : `Aggiunto: ${nCarte(presi[0].carte)}`);
  },
  kLung: ({ n }) => { salvaScelta({ lung: Number(n) }); A.render(); },
  kGioca: () => gioca(),
  kRivedi: () => gioca(true),
  kGira: () => giraOra(),
  kScegli: ({ k }) => correggi(c => Number(k) === c.giusta),
  kVf: ({ k }) => correggi(c => (k === "1") === !!c.vero),
  kEsito: ({ k }) => rispondi(k === "1"),
  kAvanti: () => rispondi(A.U.k.G.auto),
  kEsci: () => { A.U.k.G = null; A.U.k.vetrina = null; A.chiudiSchermo(); },
  kAncora: () => gioca(),
  kSbagliate: () => { const G = A.U.k.G; nuovaPartita({ mazzi: G.mazzi, titolo: G.titolo, carte: G.carte, ids: G.ids.filter((id, k) => !G.esiti[k]), daContare: false }); },
  kAlMazzo: () => { A.U.k.G = null; A.U.k.vetrina = null; A.chiudiSchermo(); },
  kElimina: ({ id }) => {
    const m = mazzo(id);
    A.chiedi("Eliminare il mazzo?", `«${m.nome}» e i suoi progressi spariscono.${m.fonte === "sito" ? " Dal sito lo puoi riaggiungere quando vuoi." : ""}`, "Elimina", () => {
      if (m.fonte === "sito") scrivi("carte:visti", { ...(D.leggi("carte:visti") || {}), [id]: 1 });   // eliminato da te: non torna da solo
      dimentica(id);
      A.U.schermi = A.U.schermi.filter(s => s.tipo !== "elencoCarte");
      A.render(); A.mostra("Mazzo eliminato");
    });
  },
};
