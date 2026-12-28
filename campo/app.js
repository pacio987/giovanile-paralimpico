// ============================================================
// Test ai raduni: inserimento dal campo.
// Tutto quello che si scrive resta prima sul telefono (localStorage) e poi va
// allo script del Foglio appena c'è rete. Ogni voce ha un suo identificativo:
// rimandarla due volte non crea doppioni.
// ============================================================
"use strict";

const CHIAVE = "test-raduni:v1";
const PALLE = ["1", "2", "3", "4"];
const TEST_BASE = ["Lungo da fermo", "Lancio frontale", "Lancio dal petto", "30 m da fermo", "60 m"];

// ---------- stato ----------
let M = { tecnico: "", ruolo: "", gettone: "", dati: null, raduni: {}, iscritti: {}, prove: {}, coda: {}, aperto: "", crono: {} };
let V = { nome: "raduni" };        // vista corrente
let P = null;                      // pannello aperto
let rete = { invio: false, errore: "", ultimo: 0 };

try { M = Object.assign(M, JSON.parse(localStorage.getItem(CHIAVE) || "{}")); } catch (e) { /* si parte da zero */ }
let memoriaPiena = false;
function salvaLocale() {
  try { localStorage.setItem(CHIAVE, JSON.stringify(M)); memoriaPiena = false; }
  catch (e) { memoriaPiena = true; }
}

// ---------- utilità ----------
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = t => parseFloat(String(t).replace(",", "."));
const giorno = d => { const m = String(d).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m ? +m[3] * 1e4 + +m[2] * 100 + +m[1] : 0; };
const oggi = () => { const d = new Date(); return [String(d.getDate()).padStart(2, "0"), String(d.getMonth() + 1).padStart(2, "0"), d.getFullYear()].join("/"); };
const aIso = d => d.split("/").reverse().join("-");
const daIso = d => d.split("-").reverse().join("/");
const ora = () => new Date().toTimeString().slice(0, 5);
const casuale = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(36).padStart(2, "0")).join("");
const piatto = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const plurale = (n, uno, tanti) => n + " " + (n === 1 ? uno : tanti);
const nomeSito = n => String(n).split(/\s+/).map(p => p !== p.toUpperCase() ? p : p.toLowerCase().replace(/(^|['’\-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase())).join(" ");

const icona = {
  indietro: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  chiudi: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>'
};

const catalogo = t => (M.dati && M.dati.test.find(x => x.test === t)) || { test: t, famiglia: "", unita: "", alto: true };
const aTempo = t => catalogo(t).unita === "s";
const eLancio = t => catalogo(t).famiglia === "Lanci";
const eRipetute = t => catalogo(t).famiglia === "Ripetute";
const meglio = (t, a, b) => catalogo(t).alto ? a > b : a < b;

function scrivi(v, unita, conUnita) {
  if (v == null || isNaN(v)) return "";
  if (unita !== "s") return v.toFixed(2).replace(".", ",") + (conUnita ? " " + unita : "");
  const c = Math.round(v * 100), min = Math.floor(c / 6000), r = c - min * 6000;
  const sec = Math.floor(r / 100), cent = String(r % 100).padStart(2, "0");
  return min ? `${min}'${String(sec).padStart(2, "0")}"${cent}` : `${sec}"${cent}`;
}

// ---------- modifiche e coda ----------
function metti(tipo, voce) {
  const dove = { raduno: M.raduni, iscritto: M.iscritti, prova: M.prove }[tipo];
  const prima = dove[voce.id];
  voce.mod = Math.max(Date.now(), prima ? prima.mod + 1 : 0);
  dove[voce.id] = voce;
  M.coda[voce.id] = tipo;
  salvaLocale();
  if (memoriaPiena) avviso("Il telefono non riesce a conservare i dati: resta collegato finché non leggi «Inviato».");
  inviaPresto();
  return voce;
}

const voceDi = (tipo, id) => ({ raduno: M.raduni, iscritto: M.iscritti, prova: M.prove })[tipo][id];
const radunoDi = (tipo, v) => tipo === "raduno" ? v : M.raduni[v.idRaduno];
const fermata = id => { const t = M.coda[id], v = voceDi(t, id), r = v && radunoDi(t, v); return !!r && r.stato === "approvato"; };
const inCoda = () => Object.keys(M.coda).filter(id => !fermata(id));
const fermate = () => Object.keys(M.coda).filter(fermata);

async function chiama(corpo) {
  if (window.DEMO) return window.DEMO(corpo);
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 40000);
  try {
    // text/plain: così il browser non chiede un permesso preliminare che Apps Script non sa dare
    const r = await fetch(URL_APP, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(corpo), signal: ctl.signal });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

let timerInvio = 0, ancora = false;
function inviaPresto() { clearTimeout(timerInvio); timerInvio = setTimeout(sincronizza, 700); statoTesta(); }

async function sincronizza() {
  if (!M.gettone) return;
  if (rete.invio) { ancora = true; return; }
  rete.invio = true; ancora = false; statoTesta();
  const ids = inCoda().slice(0, 400), mandati = {};
  const modifiche = ids.map(id => { const tipo = M.coda[id], voce = Object.assign({}, voceDi(tipo, id)); mandati[id] = voce.mod; return { tipo, voce }; });
  try {
    const r = await chiama({ azione: "sincronizza", gettone: M.gettone, modifiche, idRaduno: M.aperto });
    if (!r.ok) {
      if (r.codice === "accesso") { esci(false, "La password è cambiata: entra di nuovo. Le prove scritte sono ancora sul telefono."); return; }
      rete.errore = r.errore || "Errore del Foglio";
    } else {
      rete.errore = ""; rete.ultimo = Date.now();
      const no = new Set((r.rifiutate || []).map(x => x.id));
      ids.forEach(id => { const v = voceDi(M.coda[id], id); if (!no.has(id) && v && v.mod === mandati[id]) delete M.coda[id]; });
      unisci(M.raduni, r.raduni, () => true);
      if (r.idRaduno) {
        unisci(M.iscritti, r.iscritti, o => o.idRaduno === r.idRaduno);
        unisci(M.prove, r.prove, o => o.idRaduno === r.idRaduno);
      }
      salvaLocale();
      if (inCoda().length) ancora = true;
    }
  } catch (e) {
    rete.errore = "rete";
  } finally {
    rete.invio = false;
    if (ancora && !rete.errore) inviaPresto();
    dopoSincronia();
  }
}

// Il Foglio fa fede, tranne per ciò che sul telefono è ancora da inviare.
function unisci(dove, arrivati, suo) {
  const visti = new Set();
  (arrivati || []).forEach(o => {
    visti.add(o.id);
    const mio = dove[o.id];
    if (M.coda[o.id] && mio && mio.mod >= o.mod) return;
    delete M.coda[o.id];
    dove[o.id] = o;
  });
  Object.keys(dove).forEach(id => { if (suo(dove[id]) && !visti.has(id) && !M.coda[id]) delete dove[id]; });
}

async function caricaDati() {
  try {
    const r = await chiama({ azione: "dati", gettone: M.gettone });
    if (r.ok) { M.dati = r; M.ruolo = r.ruolo; salvaLocale(); if (!P && V.nome !== "nuovo") disegna(); }
    else if (r.codice === "accesso") esci(false, "La password è cambiata: entra di nuovo.");
  } catch (e) { /* si usa l'anagrafica già sul telefono */ }
}

function dopoSincronia() {
  statoTesta();
  if (["raduni", "raduno", "stazione", "approva"].includes(V.nome)) disegna(true);
  if (P && P.tipo === "prova") aggiornaProvePannello();
}

// ---------- letture ----------
const raduno = () => M.raduni[M.aperto];
const bloccato = () => { const r = raduno(); return !r || r.stato === "approvato"; };
const iscritti = id => Object.values(M.iscritti).filter(i => i.idRaduno === (id || M.aperto) && !i.annullato).sort((a, b) => a.atleta.localeCompare(b.atleta));
const proveDi = (atleta, test) => Object.values(M.prove).filter(p => p.idRaduno === M.aperto && !p.annullato && p.atleta === atleta && (!test || p.test === test))
  .sort((a, b) => (+a.n || 0) - (+b.n || 0) || String(a.ora).localeCompare(String(b.ora)));
const testRaduno = () => (raduno().test || "").split(" | ").filter(Boolean);
const chiaveCondizione = p => (aTempo(p.test) ? p.crono || "manuale" : "") + "|" + (p.condizione || "");
const valida = p => !p.nullo && !p.escluso && !isNaN(num(p.misura));

/** Prove migliori: una per ogni cronometraggio e condizione, come nel database. */
function miglioriProve(atleta, test) {
  const g = {};
  proveDi(atleta, test).filter(valida).forEach(p => {
    const k = eRipetute(test) ? p.id : chiaveCondizione(p);
    if (!g[k]) g[k] = { best: p, n: 0 };
    g[k].n++;
    if (meglio(test, num(p.misura), num(g[k].best.misura))) g[k].best = p;
  });
  return Object.values(g);
}

/** Ultima prestazione prima di questo raduno. voce = [data, luogo, misura, palla, crono, condizione, fonte] */
function precedente(atleta, test) {
  const s = M.dati && M.dati.storico[atleta] && M.dati.storico[atleta][test], r = raduno();
  if (!s) return null;
  return s.ultime.find(u => !String(u[6]).includes(r.id) && giorno(u[0]) < giorno(r.data)) || null;
}
function primato(atleta, test) {
  const s = M.dati && M.dati.storico[atleta] && M.dati.storico[atleta][test];
  return s && !String(s.migliore[6]).includes(M.aperto) ? s.migliore : null;
}

/** Valore insolito rispetto all'atleta o a tutto lo storico del test: restituisce il motivo. */
function insolito(atleta, test, v) {
  const u = catalogo(test).unita, prec = precedente(atleta, test), l = M.dati && M.dati.limiti[test];
  if (prec && (v > prec[2] * 1.3 || v < prec[2] * 0.7)) return `L'ultima volta era ${scrivi(prec[2], u, true)}.`;
  if (!prec && l && (v > l[1] * 1.15 || v < l[0] * 0.85)) return `Nei raduni passati si va da ${scrivi(l[0], u, true)} a ${scrivi(l[1], u, true)}.`;
  return "";
}

// ---------- testata ----------
function statoTesta() {
  const b = $("b-stato");
  if (!b) return;
  const n = inCoda().length, f = fermate().length;
  let t = "Inviato", att = false;
  if (n && rete.errore === "rete") { t = `Senza rete: ${n} sul telefono`; att = true; }
  else if (n) { t = rete.invio ? "Invio…" : `${n} da inviare`; att = !!rete.errore; }
  else if (rete.errore === "rete") t = "Senza rete";
  else if (f) { t = `${f} non inviate`; att = true; }
  b.textContent = t;
  b.className = "stato" + (att ? " attesa" : "");
}

function testa(titolo, sotto, indietro, schede) {
  $("testa").innerHTML = `<div class="riga">${indietro ? `<button class="ind" data-az="${indietro}" aria-label="Indietro">${icona.indietro}</button>` : ""}
    <div class="tit"><h1>${esc(titolo)}</h1>${sotto ? `<div class="sotto">${esc(sotto)}</div>` : ""}</div>
    <button class="stato" id="b-stato" data-az="stato"></button></div>${schede ? `<nav>${schede.map(s => `<button data-az="scheda" data-v="${s[0]}" aria-current="${s[0] === V.scheda}">${s[1]}</button>`).join("")}</nav>` : ""}`;
  statoTesta();
}

// ---------- viste ----------
function vai(v) { V = v; chiudiPannello(true); disegna(); window.scrollTo(0, 0); }

function disegna(soloDati) {
  document.body.className = M.gettone ? "" : "accesso";
  if (!M.gettone) { if (!soloDati) vistaAccesso(); return; }
  if (V.nome !== "raduni" && V.nome !== "nuovo" && (!raduno() || raduno().annullato)) V = { nome: "raduni" };
  ({ raduni: vistaRaduni, nuovo: vistaNuovo, raduno: vistaRaduno, stazione: vistaStazione, approva: vistaApprova })[V.nome]();
}

function vistaAccesso(errore) {
  $("testa").innerHTML = "";
  const corsie = Array.from({ length: 7 }, (_, i) => `<path d="M-40 ${150 + i * 46} H230 A${150 + i * 46} ${150 + i * 46} 0 0 0 ${380 + i * 46} -20" />`).join("");
  $("vista").innerHTML = `<div class="pista"><svg viewBox="0 0 400 380" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><g fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="2.5">${corsie}</g></svg>
    <h1>Test ai raduni</h1><p>Settore giovanile, atletica paralimpica</p></div>
    <form class="modulo" id="f-accesso">${errore ? `<div class="err">${esc(errore)}</div>` : ""}
      ${window.DEMO ? `<div class="occhio">Versione di prova con atleti inventati. Password dei tecnici: <b>prova-tecnici</b>. La tua, per approvare: <b>prova-ok</b>.</div>` : ""}
      <label for="i-nome">Il tuo nome</label><input id="i-nome" autocomplete="name" value="${esc(M.tecnico)}" placeholder="Nome e cognome" required>
      <label for="i-pw">Password</label><input id="i-pw" type="password" autocomplete="current-password" required>
      <button class="btn largo" id="b-entra">Entra</button></form>`;
}

async function entra() {
  const b = $("b-entra"), nome = $("i-nome").value.trim(), password = $("i-pw").value;
  if (!nome || !password) return;
  b.disabled = true; b.textContent = "Controllo…";
  let r;
  try { r = await chiama({ azione: "entra", password }); } catch (e) { r = { errore: "Serve la rete per entrare la prima volta. Riprova quando c'è campo." }; }
  M.tecnico = nome;
  if (!r.ok) { vistaAccesso(r.errore); return; }
  M.gettone = r.gettone; M.ruolo = r.ruolo; salvaLocale();
  V = { nome: "raduni" };
  $("vista").innerHTML = '<p class="vuoto">Scarico atleti e test…</p>';
  document.body.className = "";
  await caricaDati(); await sincronizza(); disegna();
}

function esci(tutto, messaggio) {
  if (tutto) { M = { tecnico: M.tecnico, ruolo: "", gettone: "", dati: null, raduni: {}, iscritti: {}, prove: {}, coda: {}, aperto: "", crono: {} }; }
  else M.gettone = "";
  salvaLocale(); chiudiPannello(true); disegna();
  if (messaggio) vistaAccesso(messaggio);
}

function vistaRaduni() {
  testa("Raduni", M.tecnico + (M.ruolo === "responsabile" ? ", responsabile" : ""), "");
  const tutti = Object.values(M.raduni).filter(r => !r.annullato).sort((a, b) => giorno(b.data) - giorno(a.data));
  const riga = r => `<li><button class="voce" data-az="apri" data-v="${esc(r.id)}"><b>${esc(r.raduno)}</b><small>${esc(r.data)}, ${esc(r.luogo)}</small>
    <span class="dx">${r.stato === "approvato" ? '<span class="eti bene">Approvato</span>' : `<span class="eti oro">${giorno(r.data) > giorno(oggi()) ? "In programma" : "In attesa"}</span>`}</span></button></li>`;
  const aperti = tutti.filter(r => r.stato !== "approvato"), fatti = tutti.filter(r => r.stato === "approvato");
  $("vista").innerHTML = `${aperti.length ? `<h2>Da completare</h2><ul class="elenco">${aperti.map(riga).join("")}</ul>` : '<p class="vuoto">Nessun raduno aperto. Creane uno: bastano data, luogo e atleti.</p>'}
    <p style="margin:20px 0"><button class="btn largo" data-az="nuovo">Nuovo raduno</button></p>
    ${fatti.length ? `<h2>Già nel database</h2><ul class="elenco">${fatti.map(riga).join("")}</ul>` : ""}
    <p style="margin-top:28px"><button class="testo-btn" data-az="esci">Esci da questo telefono</button></p>`;
}

// ---------- nuovo raduno ----------
function vistaNuovo() {
  testa("Nuovo raduno", "", "home");
  const D = M.dati || { sessioni: [], test: [] };
  const nomi = [...new Set(D.sessioni.map(s => s.raduno))].filter(n => !/dati dal|in coda/.test(n)).slice(0, 12);
  const luoghi = [...new Set(D.sessioni.map(s => s.luogo))];
  const fam = [...new Set(D.test.map(t => t.famiglia))];
  const spunta = t => `<label class="sp"><input type="checkbox" name="test" value="${esc(t.test)}"${TEST_BASE.includes(t.test) ? " checked" : ""}>${esc(t.test)}</label>`;
  $("vista").innerHTML = `<form id="f-nuovo">
    <div class="due"><div><label for="n-data">Data</label><input id="n-data" type="date" value="${aIso(oggi())}" required></div>
    <div><label for="n-luogo">Luogo</label><input id="n-luogo" list="l-luoghi" autocomplete="off" required><datalist id="l-luoghi">${luoghi.map(l => `<option value="${esc(l)}">`).join("")}</datalist></div></div>
    <label for="n-nome">Raduno</label><select id="n-nome">${nomi.map(n => `<option>${esc(n)}</option>`).join("")}<option value="*">Altro nome…</option></select>
    <div id="n-altro-box"${nomi.length ? " hidden" : ""}><label for="n-altro">Nome del raduno</label><input id="n-altro" autocomplete="off"></div>
    <label for="n-da">Parti dagli atleti di</label><select id="n-da"></select>
    <p class="nota">Dopo puoi aggiungere o togliere chiunque.</p>
    <h2>Test previsti</h2>${D.test.filter(t => TEST_BASE.includes(t.test)).map(spunta).join("")}
    <details><summary>Altri test</summary>${fam.map(f => { const l = D.test.filter(t => t.famiglia === f && !TEST_BASE.includes(t.test)); return l.length ? `<h3 style="margin:16px 0 4px">${esc(f)}</h3>${l.map(spunta).join("")}` : ""; }).join("")}</details>
    <div id="n-err"></div><p style="margin-top:22px"><button class="btn largo">Crea il raduno</button></p></form>`;
  elencoPartenze();
}

function elencoPartenze() {
  const D = M.dati || { sessioni: [] }, n = $("n-nome").value;
  const s = D.sessioni.map((x, i) => [x, i]).sort((a, b) => (b[0].raduno === n) - (a[0].raduno === n));
  $("n-da").innerHTML = s.map(([x, i]) => `<option value="${i}">${esc(x.raduno)}, ${esc(x.luogo)} ${esc(x.data)} (${Object.keys(x.atleti).length})</option>`).join("") + '<option value="">Nessuno, li scelgo io</option>';
  if (s.length && s[0][0].raduno !== n) $("n-da").value = "";
}

function creaRaduno() {
  const nome = $("n-nome").value === "*" ? $("n-altro").value.trim() : $("n-nome").value;
  const luogo = $("n-luogo").value.trim(), data = daIso($("n-data").value);
  const test = [...document.querySelectorAll("[name=test]:checked")].map(x => x.value);
  const manca = !nome ? "Scrivi il nome del raduno." : !giorno(data) ? "Scegli la data." : !luogo ? "Scrivi il luogo." : !test.length ? "Scegli almeno un test." : "";
  const uguale = Object.values(M.raduni).find(r => !r.annullato && r.data === data && piatto(r.luogo) === piatto(luogo) && r.raduno === nome);
  if (manca || uguale) { $("n-err").innerHTML = `<div class="err">${manca || "Questo raduno esiste già: lo trovi nell'elenco."}</div>`; return; }
  const id = "R" + giorno(data) + "-" + casuale().slice(0, 6);
  metti("raduno", { id, annullato: "", data, luogo, raduno: nome, test: test.join(" | "), creatoDa: M.tecnico, stato: "aperto", approvatoIl: "", righe: "" });
  M.aperto = id;
  const da = $("n-da").value;
  if (da !== "") Object.entries(M.dati.sessioni[+da].atleti).forEach(([a, palla]) => iscrivi(a, { palla }));
  salvaLocale();
  vai({ nome: "raduno", scheda: iscritti().length ? "test" : "atleti" });
}

function idIscritto(atleta) { return M.aperto + "_" + (piatto(atleta).replace(/ /g, "-").slice(0, 38) || casuale()); }

function iscrivi(atleta, altro) {
  const a = (M.dati.atleti.find(x => x.nome === atleta)) || {};
  const [cognome, nome] = dividi(atleta);
  const s = M.dati.storico[atleta] || {};
  let palla = "";
  ["Lancio frontale", "Lancio dal petto", "Lancio dorsale"].some(t => s[t] && (palla = s[t].ultime[0][3]));
  return metti("iscritto", Object.assign({ id: idIscritto(atleta), annullato: "", idRaduno: M.aperto, atleta, cognome, nome, sesso: a.sesso || "", anno: a.anno || "", classe: a.classe || "", societa: a.societa || "", nuovo: a.nome ? "" : "sì", tecnico: M.tecnico },
    altro, { palla: (altro && altro.palla) || palla }));
}

// "D'ADDA Daniele" -> cognome tutto maiuscolo, nome il resto
function dividi(atleta) {
  const p = atleta.split(/\s+/); let i = 0;
  while (i < p.length - 1 && p[i] === p[i].toUpperCase()) i++;
  return [p.slice(0, i || 1).join(" "), p.slice(i || 1).join(" ")];
}

// ---------- raduno ----------
function vistaRaduno() {
  const r = raduno();
  testa(r.raduno, `${r.data}, ${r.luogo}`, "home", [["test", "Test"], ["atleti", "Atleti"], ["riepilogo", "Riepilogo"]]);
  ({ test: schedaTest, atleti: schedaAtleti, riepilogo: schedaRiepilogo })[V.scheda]();
  const f = fermate().filter(id => radunoDi(M.coda[id], voceDi(M.coda[id], id)).id === r.id).length;
  if (r.stato === "approvato") $("vista").insertAdjacentHTML("afterbegin", `<div class="occhio">Approvato il ${esc(r.approvatoIl)}: ${plurale(+r.righe || 0, "risultato", "risultati")} nel database.${f ? ` Su questo telefono ${f === 1 ? "c'è una modifica arrivata" : `ci sono ${f} modifiche arrivate`} dopo: partiranno se il responsabile riapre il raduno.` : ""}</div>`);
}

function schedaTest() {
  const isc = iscritti(), test = testRaduno();
  $("vista").innerHTML = `${isc.length ? "" : '<p class="vuoto">Prima aggiungi gli atleti, nella scheda Atleti.</p>'}<ul class="elenco">${test.map(t => {
    const fatti = isc.filter(i => proveDi(i.atleta, t).length).length;
    return `<li><button class="voce" data-az="stazione" data-v="${esc(t)}"><b>${esc(t)}</b><small>${fatti === isc.length && fatti ? "Tutti provati" : `${fatti} di ${plurale(isc.length, "atleta", "atleti")}`}</small>
      <span class="dx">${esc({ s: "tempo", m: "metri", cm: "centimetri" }[catalogo(t).unita] || "")}</span><span class="barra"><i style="width:${isc.length ? fatti / isc.length * 100 : 0}%"></i></span></button></li>`;
  }).join("")}</ul>${bloccato() ? "" : '<p><button class="testo-btn" data-az="altri-test">Aggiungi o togli un test</button></p>'}`;
}

function schedaAtleti() {
  const isc = iscritti();
  $("vista").innerHTML = `${bloccato() ? "" : '<p style="margin:0 0 14px"><button class="btn largo" data-az="aggiungi">Aggiungi un atleta</button></p>'}
    ${isc.length ? `<ul class="elenco">${isc.map(i => `<li><button class="voce" data-az="scheda-atleta" data-v="${esc(i.id)}"><b>${esc(nomeSito(i.atleta))}</b><small>${esc([i.classe || "classe da indicare", i.societa].filter(Boolean).join(", "))}</small>
      <span class="dx">${i.nuovo ? '<span class="eti oro">Nuovo</span>' : i.palla ? `palla ${esc(i.palla)} kg` : ""}</span></button></li>`).join("")}</ul>` : '<p class="vuoto">Ancora nessun atleta in questo raduno.</p>'}`;
}

function schedaRiepilogo() {
  const isc = iscritti(), test = testRaduno(), n = isc.reduce((s, i) => s + proveDi(i.atleta).length, 0);
  const cella = (i, t) => {
    const m = miglioriProve(i.atleta, t);
    if (m.length) return m.map(x => scrivi(num(x.best.misura), catalogo(t).unita)).join("<br>");
    return proveDi(i.atleta, t).length ? "nullo" : "";
  };
  $("vista").innerHTML = `${M.ruolo === "responsabile" && !bloccato() ? `<p style="margin:0 0 14px"><button class="btn largo" data-az="approva"${n ? "" : " disabled"}>Controlla e approva</button></p>` : ""}
    <p class="nota" style="margin-top:0">${plurale(n, "prova inserita", "prove inserite")}. Qui c'è la migliore di ogni atleta.${M.ruolo !== "responsabile" && !bloccato() ? " Entrano nel database dopo l'ok del responsabile." : ""}</p>
    <div class="scorri"><table class="mat"><thead><tr><th>Atleta</th>${test.map(t => `<th>${esc(t)}</th>`).join("")}</tr></thead><tbody>${isc.map(i => `<tr><td>${esc(nomeSito(i.atleta))}</td>${test.map(t => `<td class="v">${cella(i, t)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
    ${M.ruolo === "responsabile" && bloccato() ? '<p style="margin-top:24px"><button class="btn sec largo" data-az="riapri">Riapri per correggere</button></p>' : ""}
    ${!bloccato() ? '<p style="margin-top:24px"><button class="testo-btn via" data-az="elimina-raduno">Elimina il raduno</button></p>' : ""}`;
}

// ---------- stazione di un test ----------
const cronoDi = t => M.crono[M.aperto + "|" + t] || "manuale";

function vistaStazione() {
  const t = V.test, c = catalogo(t), isc = iscritti();
  testa(t, c.descrizione || "", "raduno");
  const fatti = isc.filter(i => proveDi(i.atleta, t).length).length;
  $("vista").innerHTML = `${c.unita === "s" ? `<div class="scelta" role="group" aria-label="Cronometraggio">${["manuale", "elettronico"].map(x => `<button data-az="crono" data-v="${x}" aria-pressed="${cronoDi(t) === x}">${x === "manuale" ? "Cronometro a mano" : "Fotocellule"}</button>`).join("")}</div>` : ""}
    <p class="nota" style="margin:12px 0 8px">${fatti} di ${plurale(isc.length, "atleta provato", "atleti provati")}</p>
    <ul class="elenco">${isc.map(i => {
      const pr = proveDi(i.atleta, t), top = new Set(miglioriProve(i.atleta, t).map(x => x.best.id)), u = precedente(i.atleta, t);
      return `<li><button class="voce" data-az="prova" data-v="${esc(i.id)}"><b>${esc(nomeSito(i.atleta))}</b>
        <small>${esc([i.classe, eLancio(t) && (i.palla ? `palla ${i.palla} kg` : "palla da indicare")].filter(Boolean).join(", "))}${u ? `<br>${scrivi(u[2], c.unita, true)} il ${esc(u[0])}` : ""}</small>
        <span class="dx prove">${pr.map(p => `<span class="pr${top.has(p.id) ? " top" : ""}${p.nullo || p.escluso ? " no" : ""}">${p.nullo ? "N" : scrivi(num(p.misura), c.unita)}</span>`).join("")}</span></button></li>`;
    }).join("")}</ul>`;
}

// ---------- pannello ----------
function apriPannello(p) { if (!P) V.fuoco = document.activeElement && document.activeElement.dataset ? [document.activeElement.dataset.az, document.activeElement.dataset.v] : null; P = p; $("velo").hidden = false; $("pannello").hidden = false; document.body.style.overflow = "hidden"; disegnaPannello(); $("pannello").scrollTop = 0; }
function chiudiPannello(zitto) {
  if (!P) return;
  P = null; $("velo").hidden = true; $("pannello").hidden = true; $("pannello").innerHTML = ""; document.body.style.overflow = "";
  if (zitto) return;
  disegna();
  if (V.fuoco) { const b = [...document.querySelectorAll(`[data-az="${V.fuoco[0]}"]`)].find(x => x.dataset.v === V.fuoco[1]); if (b) b.focus({ preventScroll: true }); }
}
const capo = (titolo, sotto) => `<div class="capo"><div><h2 id="p-titolo">${esc(titolo)}</h2><div class="nota" style="margin:2px 0 0">${sotto || ""}</div></div><button class="chiudi" data-az="chiudi" aria-label="Chiudi">${icona.chiudi}</button></div>`;

function disegnaPannello() {
  ({ prova: panProva, atleta: panAtleta, aggiungi: panAggiungi, nuovoAtleta: panNuovoAtleta, test: panTest, conferma: panConferma, stato: panStato })[P.tipo]();
}

const iscrittoP = () => M.iscritti[P.id];

function panProva() {
  const i = iscrittoP(), t = P.test, c = catalogo(t), prec = precedente(i.atleta, t), pb = primato(i.atleta, t);
  const lim = M.dati && M.dati.limiti[t], minuti = c.unita === "s" && (/Resistenza|Ripetute/.test(c.famiglia) || (lim && lim[1] >= 60));
  const quando = u => `${esc(u[1])} ${esc(u[0])}${u[3] ? `, ${esc(u[3])} kg` : ""}${u[4] ? ", fotocellule" : ""}${u[5] ? ", " + esc(u[5]) : ""}`;
  const m = P.modifica ? M.prove[P.modifica] : null, v = m && !m.nullo ? num(m.misura) : NaN;
  const vMin = minuti && !isNaN(v) ? Math.floor(v / 60) : "", vSec = isNaN(v) ? "" : (minuti ? v - vMin * 60 : v).toFixed(2).replace(".", ",");
  $("pannello").innerHTML = `${capo(nomeSito(i.atleta), `${esc(t)}${i.classe ? ", " + esc(i.classe) : ""}`)}
    ${prec || pb ? `<div class="prec"><div>Ultima volta<b>${prec ? scrivi(prec[2], c.unita, true) : "nessuna"}</b>${prec ? quando(prec) : ""}</div><div>Migliore di sempre<b>${pb ? scrivi(pb[2], c.unita, true) : "nessuna"}</b>${pb ? quando(pb) : ""}</div></div>` : '<p class="nota" style="margin:12px 0">Primo test di questo tipo per l\'atleta.</p>'}
    ${eLancio(t) ? `<span class="lab" id="l-palla">Palla, uguale per tutti i lanci del raduno</span><div class="scelta" role="group" aria-labelledby="l-palla">${PALLE.map(k => `<button data-az="palla" data-v="${k}" aria-pressed="${i.palla === k}">${k} kg</button>`).join("")}</div>` : ""}
    <div id="p-prove" class="prove"></div>
    ${bloccato() ? "" : `<form id="f-prova"><div class="inserisci">${minuti ? `<div class="min"><label for="p-min">Minuti</label><input id="p-min" inputmode="numeric" autocomplete="off" value="${vMin || ""}"></div>` : ""}
      <div><label for="p-val" id="p-lab"></label><input id="p-val" inputmode="decimal" autocomplete="off" enterkeyhint="done" value="${vSec}"></div>
      <button class="btn">${m ? "Correggi" : "Salva"}</button></div>
      <div id="p-msg"></div>
      <div class="fila">${m ? '<button type="button" class="btn via" data-az="togli-prova">Elimina prova</button><button type="button" class="btn sec" data-az="annulla-modifica">Annulla</button>'
        : `${c.unita === "s" ? "" : '<button type="button" class="btn sec" data-az="nullo">Nullo</button>'}<button type="button" class="btn sec" data-az="prossimo">Atleta successivo</button>`}</div>
      <details${m && (m.condizione || m.note || m.recupero || m.escluso) ? " open" : ""}><summary>Condizione particolare o nota</summary>
        <label for="p-cond">Condizione</label><input id="p-cond" list="l-cond" autocomplete="off" placeholder="es. senza protesi" value="${esc(m ? m.condizione : P.condizione || "")}">
        <datalist id="l-cond"><option value="senza protesi"><option value="con protesi da cammino"><option value="monopodalico"><option value="in piedi"></datalist>
        ${eRipetute(t) ? `<label for="p-rec">Recupero</label><input id="p-rec" autocomplete="off" placeholder="es. 3'" value="${esc(m ? m.recupero : P.recupero || "")}">` : ""}
        <label for="p-note">Nota</label><input id="p-note" autocomplete="off" placeholder="es. vento a favore" value="${esc(m ? m.note : "")}">
        ${m && M.ruolo === "responsabile" ? `<label class="sp" style="margin-top:12px"><input type="checkbox" id="p-escl"${m.escluso ? " checked" : ""}>Non contare questa prova</label>` : ""}</details></form>`}`;
  aggiornaProvePannello();
}

function aggiornaProvePannello() {
  const box = $("p-prove"), i = iscrittoP();
  if (!box || !i) return;
  const t = P.test, c = catalogo(t), pr = proveDi(i.atleta, t), top = new Set(miglioriProve(i.atleta, t).map(x => x.best.id));
  if (P.modifica && !pr.some(p => p.id === P.modifica)) { P.modifica = ""; panProva(); return; }
  box.innerHTML = pr.map((p, k) => `<button class="pr${top.has(p.id) ? " top" : ""}${p.nullo || p.escluso ? " no" : ""}${P.modifica === p.id ? " sel" : ""}" data-az="modifica" data-v="${esc(p.id)}" aria-label="Prova ${k + 1}, tocca per correggere">${p.nullo ? "N" : scrivi(num(p.misura), c.unita)}</button>`).join("") || '<span class="nota" style="margin:0">Nessuna prova oggi</span>';
  const l = $("p-lab");
  if (l) l.textContent = (P.modifica ? `Correggi la prova ${pr.findIndex(p => p.id === P.modifica) + 1}` : `Prova ${pr.length + 1}`) + `, in ${{ s: "secondi", m: "metri", cm: "centimetri" }[c.unita] || ""}`;
}

function leggiValore() {
  const t = $("p-val").value.trim().replace(".", ","), min = $("p-min") ? $("p-min").value.trim() : "";
  if (!t && !min) return { vuoto: true };
  if (!/^\d{1,3}(,\d{1,3})?$/.test(t || "0") || !/^\d{0,2}$/.test(min)) return { errore: "Scrivi solo numeri, per esempio 4,50." };
  let v = num(t || "0") + (+min || 0) * 60;
  if (min && num(t || "0") >= 60) return { errore: "Con i minuti indicati, i secondi devono essere meno di 60." };
  if (!(v > 0)) return { errore: "La misura deve essere più di zero." };
  return { v: Math.round(v * 100) / 100 };
}

function salvaProva(forza, valore) {
  const i = iscrittoP(), t = P.test, c = catalogo(t);
  const l = valore != null ? { v: valore } : leggiValore();
  const msg = h => { $("p-msg").innerHTML = h; };
  if (l.vuoto) { msg('<div class="err">Scrivi la misura.</div>'); $("p-val").focus(); return false; }
  if (l.errore) { msg(`<div class="err">${l.errore}</div>`); $("p-val").focus(); return false; }
  if (eLancio(t) && !i.palla) { msg('<div class="err">Prima indica il peso della palla, qui sopra.</div>'); return false; }
  const perche = !forza && insolito(i.atleta, t, l.v);
  if (perche) {
    const cento = Math.round(l.v) / 100, proposta = Number.isInteger(l.v) && l.v >= 100 && !insolito(i.atleta, t, cento) ? cento : null;
    P.dubbio = l.v;
    msg(`<div class="occhio"><b>${scrivi(l.v, c.unita, true)}: è giusto?</b><br>${perche}<div class="fila">${proposta ? `<button type="button" class="btn" data-az="proposta" data-v="${proposta}">Volevo dire ${scrivi(proposta, c.unita)}</button>` : ""}<button type="button" class="btn sec" data-az="conferma-valore">Sì, è giusto</button></div></div>`);
    return false;
  }
  registra({ misura: l.v.toFixed(2).replace(".", ","), nullo: "" });
  return true;
}

function registra(valori) {
  const i = iscrittoP(), t = P.test, m = P.modifica && M.prove[P.modifica];
  const extra = { condizione: $("p-cond").value.trim(), note: $("p-note").value.trim(), recupero: $("p-rec") ? $("p-rec").value.trim() : "" };
  if (m) {
    metti("prova", Object.assign({}, m, valori, extra, $("p-escl") ? { escluso: $("p-escl").checked ? "sì" : "" } : {}));
    P.modifica = "";
  } else {
    const pr = proveDi(i.atleta, t);
    metti("prova", Object.assign({ id: "P" + casuale(), annullato: "", idRaduno: M.aperto, atleta: i.atleta, test: t, n: pr.length ? Math.max(...pr.map(p => +p.n || 0)) + 1 : 1,
      crono: aTempo(t) ? cronoDi(t) : "", tecnico: M.tecnico, ora: ora(), escluso: "" }, valori, extra));
    P.condizione = extra.condizione; P.recupero = extra.recupero;
  }
  panProva(); $("p-val").focus(); disegna(true);
}

function prossimo() {
  if ($("p-val").value.trim() && !salvaProva()) return;
  const l = iscritti(), k = l.findIndex(x => x.id === P.id);
  if (k + 1 >= l.length) { chiudiPannello(); avviso("Era l'ultimo atleta dell'elenco."); return; }
  P = { tipo: "prova", id: l[k + 1].id, test: P.test }; panProva(); $("p-val").focus();
}

function campiAtleta(a) {
  return `<div class="due"><div><label for="a-classe">Classe</label><input id="a-classe" autocomplete="off" autocapitalize="characters" placeholder="es. T38" value="${esc(a.classe)}"></div>
    <div><label for="a-anno">Anno di nascita</label><input id="a-anno" inputmode="numeric" maxlength="4" autocomplete="off" value="${esc(a.anno)}"></div></div>
    <span class="lab">Sesso</span><div class="scelta" role="group" aria-label="Sesso" id="a-sesso">${[["F", "Femmina"], ["M", "Maschio"]].map(s => `<button type="button" data-az="sesso" data-v="${s[0]}" aria-pressed="${a.sesso === s[0]}">${s[1]}</button>`).join("")}</div>
    <label for="a-soc">Società</label><input id="a-soc" autocomplete="off" value="${esc(a.societa)}">
    <span class="lab">Palla per i lanci</span><div class="scelta" role="group" aria-label="Palla per i lanci" id="a-palla">${PALLE.map(k => `<button type="button" data-az="palla-modulo" data-v="${k}" aria-pressed="${a.palla === k}">${k} kg</button>`).join("")}</div>`;
}
const premuto = id => { const b = document.querySelector(`#${id} [aria-pressed=true]`); return b ? b.dataset.v : ""; };
const leggiCampi = () => ({ classe: $("a-classe").value.trim().toUpperCase(), anno: $("a-anno").value.trim(), sesso: premuto("a-sesso"), societa: $("a-soc").value.trim(), palla: premuto("a-palla") });

function panAtleta() {
  const i = iscrittoP(), n = proveDi(i.atleta).length, fermo = bloccato();
  const simili = i.nuovo ? nomiSimili(i.atleta) : [];
  $("pannello").innerHTML = `${capo(nomeSito(i.atleta), i.nuovo ? "Non è ancora nel database" : "")}
    ${simili.length && !fermo ? `<div class="occhio">Nel database c'è già un nome simile. Se è la stessa persona, tocca il nome:<div class="fila">${simili.map(s => `<button class="btn sec" data-az="unisci" data-v="${esc(s.nome)}">${esc(nomeSito(s.nome))} ${esc(s.anno)}</button>`).join("")}</div></div>` : ""}
    <form id="f-atleta">${campiAtleta(i)}<div id="a-err"></div>${fermo ? "" : '<p style="margin-top:20px"><button class="btn largo">Salva</button></p>'}</form>
    ${fermo ? "" : n ? `<p class="nota">Ha già ${plurale(n, "prova", "prove")}: per toglierlo dal raduno elimina prima le prove.</p>` : '<p><button class="testo-btn via" data-az="togli-atleta">Togli dal raduno</button></p>'}`;
}

function panAggiungi() {
  $("pannello").innerHTML = `${capo("Aggiungi un atleta")}<label for="c-nome">Cerca nel database</label><input id="c-nome" autocomplete="off" placeholder="Cognome o nome"><div id="c-lista" aria-live="polite"></div>`;
  cercaAtleti(); $("c-nome").focus();
}
function cercaAtleti() {
  const q = piatto($("c-nome").value), gia = new Set(iscritti().map(i => i.atleta));
  const l = (M.dati ? M.dati.atleti : []).filter(a => !gia.has(a.nome) && (!q || q.split(" ").every(p => (" " + piatto(a.nome)).includes(" " + p))));
  $("c-lista").innerHTML = `${q ? `<ul class="elenco" style="margin-top:12px">${l.slice(0, 12).map(a => `<li><button class="voce" data-az="iscrivi" data-v="${esc(a.nome)}"><b>${esc(nomeSito(a.nome))}</b><small>${esc([a.classe, a.anno, a.societa].filter(Boolean).join(", "))}</small></button></li>`).join("")}</ul>${l.length ? "" : '<p class="nota" style="margin-top:12px">Nessun atleta con questo nome.</p>'}` : ""}
    <p><button class="testo-btn" data-az="nuovo-atleta">Atleta mai visto prima: aggiungilo</button></p>`;
}
function panNuovoAtleta() {
  $("pannello").innerHTML = `${capo("Atleta nuovo", "Entrerà nel database quando il raduno sarà approvato")}
    <form id="f-atleta-nuovo"><div class="due"><div><label for="a-cognome">Cognome</label><input id="a-cognome" autocomplete="off" value="${esc(P.testo || "")}" required></div><div><label for="a-nome">Nome</label><input id="a-nome" autocomplete="off" required></div></div>
    ${campiAtleta({ classe: "", anno: "", sesso: "", societa: "", palla: "" })}<div id="a-err"></div><p style="margin-top:20px"><button class="btn largo">Aggiungi</button></p></form>`;
}

function distanza(a, b) {
  const d = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) { d[i] = [i]; for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); }
  return d[a.length][b.length];
}
function nomiSimili(nome) {
  const ord = s => piatto(s).split(" ").sort().join(" "), x = ord(nome);
  return (M.dati ? M.dati.atleti : []).filter(a => a.nome !== nome && (distanza(ord(a.nome), x) <= 2 || piatto(nome).split(" ").every(p => p.length > 2 && piatto(a.nome).split(" ").includes(p)))).slice(0, 3);
}

function annoErrato(a) { return a && (!/^\d{4}$/.test(a) || +a < 1980 || +a > new Date().getFullYear() - 5); }

function aggiungiNuovo() {
  const c = $("a-cognome").value.trim().replace(/\s+/g, " ").toUpperCase(), n = nomeProprio($("a-nome").value), f = leggiCampi();
  const atleta = `${c} ${n}`;
  if (annoErrato(f.anno)) { $("a-err").innerHTML = '<div class="err">Controlla l\'anno di nascita.</div>'; return; }
  if (iscritti().some(i => i.atleta === atleta)) { $("a-err").innerHTML = '<div class="err">È già in questo raduno.</div>'; return; }
  const gia = M.dati.atleti.find(a => piatto(a.nome) === piatto(atleta));
  if (gia) { iscrivi(gia.nome); chiudiPannello(); avviso(`${nomeSito(gia.nome)} era già nel database: aggiunto al raduno.`); return; }
  const i = iscrivi(atleta, Object.assign({ cognome: c, nome: n }, f));
  if (nomiSimili(atleta).length) { P = { tipo: "atleta", id: i.id }; disegnaPannello(); return; }
  chiudiPannello(); avviso(`${nomeSito(atleta)} aggiunto al raduno.`);
}
const nomeProprio = s => s.trim().replace(/\s+/g, " ").toLowerCase().replace(/(^|[\s'’\-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

/** L'atleta scritto come nuovo è già nel database con un altro nome: si spostano iscrizione e prove. */
function unisciAtleta(id, nome) {
  const i = M.iscritti[id], prove = proveDi(i.atleta);
  if (!iscritti().some(x => x.atleta === nome)) iscrivi(nome, i.palla ? { palla: i.palla } : {});
  prove.forEach(p => metti("prova", Object.assign({}, p, { atleta: nome })));
  metti("iscritto", Object.assign({}, i, { annullato: "sì" }));
  chiudiPannello(); avviso(`Prove spostate su ${nomeSito(nome)}.`);
}

function panTest() {
  const ora = new Set(testRaduno()), usati = new Set(Object.values(M.prove).filter(p => p.idRaduno === M.aperto && !p.annullato).map(p => p.test));
  $("pannello").innerHTML = `${capo("Test del raduno", "Quelli con prove già inserite non si possono togliere")}<form id="f-test">${[...new Set(M.dati.test.map(t => t.famiglia))].map(f => `<h3 style="margin:18px 0 2px">${esc(f)}</h3>${M.dati.test.filter(t => t.famiglia === f).map(t => `<label class="sp"><input type="checkbox" name="test" value="${esc(t.test)}"${ora.has(t.test) ? " checked" : ""}${usati.has(t.test) ? " disabled" : ""}>${esc(t.test)}</label>`).join("")}`).join("")}
    <p class="piede"><button class="btn largo">Salva</button></p></form>`;
}

function panConferma() {
  $("pannello").innerHTML = `${capo(P.titolo)}<p>${P.testo}</p><div id="c-err"></div><div class="fila"><button class="btn sec" data-az="chiudi">Annulla</button><button class="btn${P.rosso ? " via" : ""}" id="b-si" data-az="conferma-si">${P.si}</button></div>`;
}

function panStato() {
  const n = inCoda().length, f = fermate().length;
  const quando = rete.ultimo ? new Date(rete.ultimo).toTimeString().slice(0, 5) : "";
  $("pannello").innerHTML = `${capo("Invio al Foglio")}
    <p>${n ? `${plurale(n, "modifica è", "modifiche sono")} al sicuro su questo telefono e ${n === 1 ? "partirà" : "partiranno"} da sol${n === 1 ? "a" : "e"} appena c'è rete. Non chiudere l'accesso finché non leggi «Inviato».` : `Tutto quello che hai scritto è arrivato al Foglio${quando ? `, ultimo controllo alle ${quando}` : ""}.`}</p>
    ${rete.errore && rete.errore !== "rete" ? `<div class="err">${esc(rete.errore)}</div>` : ""}${rete.errore === "rete" ? '<p class="nota">In questo momento il Foglio non risponde.</p>' : ""}
    ${f ? `<div class="occhio">${plurale(f, "modifica riguarda", "modifiche riguardano")} un raduno già approvato: ${f === 1 ? "partirà" : "partiranno"} solo se il responsabile lo riapre.</div>` : ""}
    <button class="btn largo" data-az="invia-ora">Prova a inviare adesso</button>`;
}

// ---------- controllo e approvazione ----------
function controlla() {
  const isc = iscritti(), test = testRaduno(), out = { righe: [], nProve: 0, dubbi: 0, persone: [] };
  isc.forEach(i => {
    const righe = [], avvisi = [];
    out.nProve += proveDi(i.atleta).length;
    const tutti = [...new Set([...test, ...proveDi(i.atleta).map(p => p.test)])];
    tutti.forEach(t => miglioriProve(i.atleta, t).forEach(({ best, n }) => {
      const v = num(best.misura), prec = precedente(i.atleta, t), strano = insolito(i.atleta, t, v);
      const r = { i, t, p: best, n, v, prec, strano: strano && `Valore insolito. ${strano}` };
      if (r.strano) out.dubbi++;
      righe.push(r);
    }));
    if (!righe.length) return;
    if (i.nuovo) avvisi.push("Atleta nuovo: entrerà nel database." + (nomiSimili(i.atleta).length ? " C'è già un nome simile, controlla." : ""));
    const manca = [!i.classe && "classe", !i.anno && "anno di nascita", !i.sesso && "sesso"].filter(Boolean);
    if (manca.length && !(i.classe === "ATG" && manca.length === 1 && !i.anno)) avvisi.push("Manca: " + manca.join(", ") + ".");
    const a = M.dati.atleti.find(x => x.nome === i.atleta);
    if (a && i.classe && a.classe !== i.classe) avvisi.push(`Classe ${i.classe}, nel database è ${a.classe || "vuota"}: verrà aggiornata.`);
    if (!i.palla && righe.some(r => eLancio(r.t))) avvisi.push("Manca il peso della palla.");
    out.dubbi += avvisi.length;
    out.righe.push(...righe);
    out.persone.push({ i, righe, avvisi });
  });
  return out;
}

function vistaApprova() {
  const r = raduno();
  testa("Controllo", `${r.raduno}, ${r.data}`, "raduno");
  if (r.stato === "approvato") { V = { nome: "raduno", scheda: "riepilogo" }; disegna(); return; }
  const c = controlla(), conDubbi = c.persone.filter(p => p.avvisi.length || p.righe.some(x => x.strano)), resto = c.persone.filter(p => !conDubbi.includes(p));
  const persona = ({ i, righe, avvisi }) => `<div class="persona"><h3>${esc(nomeSito(i.atleta))}<small>${esc([i.classe, i.palla && righe.some(r => eLancio(r.t)) && `palla ${i.palla} kg`].filter(Boolean).join(", "))}</small></h3>
    ${avvisi.length ? `<div class="occhio" style="margin:8px 0;padding:10px 12px 4px">${avvisi.map(esc).join("<br>")}<br><button class="testo-btn" data-az="scheda-atleta" data-v="${esc(i.id)}">Apri la scheda</button></div>` : ""}
    ${righe.map(x => {
      const u = catalogo(x.t).unita, d = x.prec ? x.v - x.prec[2] : 0, bene = x.prec && meglio(x.t, x.v, x.prec[2]);
      return `<button class="ris" data-az="prova-da-controllo" data-v="${esc(i.id)}" data-t="${esc(x.t)}"><span>${esc(x.t)}${eRipetute(x.t) ? `, ripetuta ${esc(x.p.n)}` : ""}${x.p.crono === "elettronico" ? ", fotocellule" : ""}${x.p.condizione ? `, ${esc(x.p.condizione)}` : ""}</span><span class="num">${scrivi(x.v, u, true)}</span>
        <span class="diff ${x.prec && d ? (bene ? "su" : "giu") : ""}">${!x.prec ? "primo test" : Math.abs(d) < .005 ? "uguale" : (d > 0 ? "+" : "−") + Math.abs(d).toFixed(2).replace(".", ",")}</span>${x.strano ? `<em>${esc(x.strano)}</em>` : ""}</button>`;
    }).join("")}</div>`;
  const n = inCoda().length;
  $("vista").innerHTML = `<p style="margin:0 0 4px"><b>${plurale(c.righe.length, "risultato", "risultati")}</b> da ${plurale(c.nProve, "prova", "prove")} di ${plurale(c.persone.length, "atleta", "atleti")}.</p>
    <p class="nota">Nel database entra la prova migliore. Accanto c'è la differenza dall'ultima volta. Tocca un risultato per vedere e correggere le prove.</p>
    ${conDubbi.length ? `<h2>Da guardare</h2>${conDubbi.map(persona).join("")}` : ""}
    ${resto.length ? `<h2>${conDubbi.length ? "Tutto regolare" : "Risultati"}</h2>${resto.map(persona).join("")}` : ""}
    <div class="piede">${n ? `<p class="nota" style="margin:0 0 8px">Aspetto che le ultime modifiche arrivino al Foglio.</p>` : ""}<button class="btn largo" data-az="chiedi-approva"${n || !c.righe.length ? " disabled" : ""}>Approva ${plurale(c.righe.length, "risultato", "risultati")}</button></div>`;
}

async function azioneCapo(corpo, dopo) {
  const b = $("b-si"); b.disabled = true; const testo = b.textContent; b.textContent = "Un momento…";
  let r;
  try { r = await chiama(Object.assign({ gettone: M.gettone, idRaduno: M.aperto }, corpo)); }
  catch (e) { r = { errore: "Non so se il Foglio ha ricevuto la richiesta: aspetta qualche secondo e guarda se il raduno risulta approvato." }; }
  if (r.ok) { chiudiPannello(true); await sincronizza(); await caricaDati(); dopo(r); return; }
  await sincronizza();
  if ($("c-err")) { $("c-err").innerHTML = `<div class="err">${esc(r.errore)}</div>`; $("b-si").disabled = false; $("b-si").textContent = testo; }
}

// ---------- avviso in basso ----------
let timerAvviso = 0, annullaAvviso = null;
function avviso(testo, annulla) {
  annullaAvviso = annulla || null;
  $("avviso").innerHTML = `<span>${esc(testo)}</span>${annulla ? '<button data-az="annulla-avviso">Annulla</button>' : ""}`;
  $("avviso").hidden = false;
  clearTimeout(timerAvviso); timerAvviso = setTimeout(() => { $("avviso").hidden = true; }, annulla ? 7000 : 4000);
}

// ---------- azioni ----------
const AZ = {
  home: () => vai({ nome: "raduni" }),
  raduno: () => vai({ nome: "raduno", scheda: V.nome === "approva" ? "riepilogo" : "test" }),
  apri: v => { M.aperto = v; salvaLocale(); vai({ nome: "raduno", scheda: "test" }); sincronizza(); },
  nuovo: () => vai({ nome: "nuovo" }),
  scheda: v => { V.scheda = v; disegna(); window.scrollTo(0, 0); },
  stazione: v => vai({ nome: "stazione", test: v }),
  crono: v => { M.crono[M.aperto + "|" + V.test] = v; salvaLocale(); disegna(); },
  prova: v => { apriPannello({ tipo: "prova", id: v, test: V.test }); if ($("p-val")) $("p-val").focus(); },
  "prova-da-controllo": (v, b) => apriPannello({ tipo: "prova", id: v, test: b.dataset.t }),
  "scheda-atleta": v => apriPannello({ tipo: "atleta", id: v }),
  aggiungi: () => apriPannello({ tipo: "aggiungi" }),
  "nuovo-atleta": () => { P = { tipo: "nuovoAtleta", testo: $("c-nome").value.trim() }; disegnaPannello(); },
  iscrivi: v => { iscrivi(v); disegna(true); $("c-nome").value = ""; cercaAtleti(); $("c-nome").focus(); avviso(`${nomeSito(v)} aggiunto.`); },
  "altri-test": () => apriPannello({ tipo: "test" }),
  approva: () => vai({ nome: "approva" }),
  chiudi: () => chiudiPannello(),
  palla: v => { if (bloccato()) return; metti("iscritto", Object.assign({}, iscrittoP(), { palla: v })); const x = $("p-val") && $("p-val").value; panProva(); if ($("p-val")) { $("p-val").value = x; $("p-val").focus(); } },
  "palla-modulo": (v, b) => segna(b), sesso: (v, b) => segna(b),
  modifica: v => { if (bloccato()) return; P.modifica = v; panProva(); $("p-val").focus(); },
  "annulla-modifica": () => { P.modifica = ""; panProva(); },
  nullo: () => { const i = iscrittoP(); if (eLancio(P.test) && !i.palla) { $("p-msg").innerHTML = '<div class="err">Prima indica il peso della palla, qui sopra.</div>'; return; } $("p-val").value = ""; registra({ misura: "", nullo: "sì" }); },
  prossimo,
  proposta: v => salvaProva(true, +v),
  "conferma-valore": () => salvaProva(true, P.dubbio),
  "togli-prova": () => {
    const p = M.prove[P.modifica];
    metti("prova", Object.assign({}, p, { annullato: "sì" })); P.modifica = ""; panProva(); disegna(true);
    avviso("Prova eliminata.", () => { metti("prova", Object.assign({}, M.prove[p.id], { annullato: "" })); });
  },
  "togli-atleta": () => { const i = iscrittoP(); metti("iscritto", Object.assign({}, i, { annullato: "sì" })); chiudiPannello(); avviso(`${nomeSito(i.atleta)} tolto dal raduno.`, () => metti("iscritto", Object.assign({}, M.iscritti[i.id], { annullato: "" }))); },
  unisci: v => unisciAtleta(P.id, v),
  "elimina-raduno": () => { const n = Object.values(M.prove).filter(p => p.idRaduno === M.aperto && !p.annullato).length; apriPannello({ tipo: "conferma", titolo: "Eliminare il raduno?", testo: n ? `Contiene ${plurale(n, "prova", "prove")}. Sparirà dai telefoni di tutti i tecnici.` : "Sparirà dai telefoni di tutti i tecnici.", si: "Elimina", rosso: true, fai: () => { metti("raduno", Object.assign({}, raduno(), { annullato: "sì" })); vai({ nome: "raduni" }); } }); },
  "chiedi-approva": () => { const c = controlla(); apriPannello({ tipo: "conferma", titolo: `Approvare ${plurale(c.righe.length, "risultato", "risultati")}?`, testo: `Entrano nel database e nelle schede degli atleti.${c.dubbi ? ` Nel controllo ${c.dubbi === 1 ? "resta una segnalazione" : `restano ${c.dubbi} segnalazioni`}.` : ""} Se serve, potrai riaprire il raduno.`, si: "Approva", fai: () => azioneCapo({ azione: "approva", attese: c.nProve }, r => { vai({ nome: "raduno", scheda: "riepilogo" }); avviso(`${plurale(r.righe, "risultato scritto", "risultati scritti")} nel database.`); }) }); },
  riapri: () => apriPannello({ tipo: "conferma", titolo: "Riaprire il raduno?", testo: "I suoi risultati escono dal database e tornano in attesa, con tutte le prove. Dopo le correzioni andrà approvato di nuovo.", si: "Riapri", fai: () => azioneCapo({ azione: "riapri" }, () => { disegna(); avviso("Raduno riaperto."); }) }),
  "conferma-si": () => P.fai(),
  stato: () => apriPannello({ tipo: "stato" }),
  "invia-ora": async () => { await sincronizza(); if (P && P.tipo === "stato") panStato(); },
  esci: () => { const n = Object.keys(M.coda).length; apriPannello({ tipo: "conferma", titolo: "Uscire da questo telefono?", testo: n ? `Attenzione: ${plurale(n, "modifica non è ancora arrivata", "modifiche non sono ancora arrivate")} al Foglio e andrà persa.` : "Atleti e risultati vengono cancellati da questo telefono. Nel Foglio resta tutto.", si: "Esci", rosso: true, fai: () => esci(true) }); },
  "annulla-avviso": () => { if (annullaAvviso) annullaAvviso(); $("avviso").hidden = true; disegna(true); if (P && P.tipo === "prova") aggiornaProvePannello(); }
};
function segna(b) { const era = b.getAttribute("aria-pressed") === "true"; [...b.parentNode.children].forEach(x => x.setAttribute("aria-pressed", "false")); b.setAttribute("aria-pressed", String(!era)); }

document.addEventListener("click", e => {
  if (e.target.id === "velo") { chiudiPannello(); return; }
  const b = e.target.closest("[data-az]");
  if (b && AZ[b.dataset.az]) AZ[b.dataset.az](b.dataset.v, b);
});
document.addEventListener("submit", e => {
  e.preventDefault();
  const f = e.target.id;
  if (f === "f-accesso") entra();
  if (f === "f-nuovo") creaRaduno();
  if (f === "f-prova") salvaProva();
  if (f === "f-atleta-nuovo") aggiungiNuovo();
  if (f === "f-atleta") {
    const c = leggiCampi();
    if (annoErrato(c.anno)) { $("a-err").innerHTML = '<div class="err">Controlla l\'anno di nascita.</div>'; return; }
    metti("iscritto", Object.assign({}, iscrittoP(), c)); chiudiPannello();
  }
  if (f === "f-test") {
    const t = [...document.querySelectorAll("#f-test [name=test]")].filter(x => x.checked).map(x => x.value);
    if (t.length) metti("raduno", Object.assign({}, raduno(), { test: t.join(" | ") }));
    chiudiPannello();
  }
});
document.addEventListener("input", e => { if (e.target.id === "c-nome") cercaAtleti(); });
document.addEventListener("change", e => {
  if (e.target.id === "n-nome") { $("n-altro-box").hidden = e.target.value !== "*"; elencoPartenze(); }
});
document.addEventListener("keydown", e => {
  if (!P) return;
  if (e.key === "Escape") { chiudiPannello(); return; }
  if (e.key !== "Tab") return;
  const f = [...$("pannello").querySelectorAll("button,input,select,summary")].filter(x => !x.disabled && x.offsetParent);
  if (!f.length) return;
  const primo = f[0], ultimo = f[f.length - 1];
  if (!$("pannello").contains(document.activeElement)) { e.preventDefault(); primo.focus(); }
  else if (e.shiftKey && document.activeElement === primo) { e.preventDefault(); ultimo.focus(); }
  else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primo.focus(); }
});

// ---------- avvio ----------
window.addEventListener("online", sincronizza);
document.addEventListener("visibilitychange", () => { if (!document.hidden) sincronizza(); });
// con prove in coda si riprova spesso; altrimenti basta un'occhiata ogni tanto a quello che scrivono gli altri
let giri = 0;
setInterval(() => { giri++; if (!document.hidden && (inCoda().length || giri % 3 === 0)) sincronizza(); }, 15000);

disegna();
if (M.gettone) { caricaDati(); sincronizza(); }
if ("serviceWorker" in navigator && !window.DEMO) navigator.serviceWorker.register("sw.js").catch(() => {});
