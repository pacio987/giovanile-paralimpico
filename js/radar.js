// Pagina Radar del settore giovanile: per la stagione scelta, miglior risultato valido di ogni atleta
// confrontato con il minimo della nazionale giovanile della fascia d'età che aveva in quella stagione.
const NOMI_SPECIALITA = { "salto in lungo": "lungo", "salto in alto": "alto", "getto del peso": "peso", "lancio del disco": "disco", "lancio del giavellotto": "giavellotto", "lancio della clava": "clava" };

// "1:01,27" -> 61.27 ; "13,55" -> 13.55 ; "4,25" -> 4.25
function valoreMinimo(t) {
  const s = String(t || "").trim().replace(",", "."); let m;
  if ((m = s.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/))) return +m[1] * 60 + parseFloat(m[2]);
  const n = parseFloat(s); return isNaN(n) ? null : n;
}
function testoMinimo(t, tempo) {
  const s = String(t || "").trim();
  if (!tempo) return s.replace(",", ".");
  let m;
  if ((m = s.match(/^(\d+):(\d{1,2}),(\d{2})$/))) return m[1] + "'" + m[2].padStart(2, "0") + '"' + m[3];
  if ((m = s.match(/^(\d+),(\d{2})$/))) return m[1] + '"' + m[2];
  return s;
}
const numeroClasse = c => (String(c || "").match(/\d+/) || [""])[0];
const dataOrdinabile = t => { const m = String(t || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? m[3] + m[2] + m[1] : ""; };

(async function () {
  const box = document.getElementById("table-container");
  let dati;
  try { dati = await caricaJSON(URL_DATI, "dati-riserva.json"); }
  catch (e) { renderState(box, "Impossibile caricare i dati.", true); return; }
  // pannello non ancora aggiornato alla versione 7: i minimi arrivano dalla copia di riserva
  if (!dati.minimi) { try { dati = await (await fetch("radar-riserva.json")).json(); } catch (e) { renderState(box, "Impossibile caricare i minimi.", true); return; } }

  const C = {}; dati.colonneRisultati.forEach((c, i) => { C[c] = i; });
  const cfg = dati.radar || {};
  const soglia = parseFloat(String(cfg.soglia || "90").replace(",", ".")) || 90;
  const annoMinimi = parseInt(cfg.stagione || "2027", 10);
  const info = document.getElementById("info");
  document.getElementById("titolo").textContent = "Radar — minimi " + annoMinimi;

  const colonnaFascia = { "Under 17": 4, "Under 20": 5, "Under 23": 6 };
  const minimi = dati.minimi.righe.map(r => {
    const spec = NOMI_SPECIALITA[String(r[1]).toLowerCase()] || r[1];
    return { sesso: r[0], spec, gara: r[2], classi: String(r[3]).split(/[,\s]+/).map(numeroClasse).filter(Boolean), valori: r, tempo: /\d\s*m$/.test(spec) };
  });
  function trovaMinimo(sesso, spec, classe) {
    const n = numeroClasse(classe);
    return n ? minimi.find(m => m.sesso === sesso && m.spec === spec && m.classi.includes(n)) : null;
  }

  // risultati validi all'aperto, con la stagione (anno della gara)
  const validi = dati.risultati.filter(r => r[C.valido] && !/^indoor /.test(r[C.specialita]) && /\d{4}$/.test(r[C.data]))
    .map(r => ({ r, stagione: +String(r[C.data]).slice(-4) }));

  // per una stagione: miglior risultato di ogni atleta per specialità, confrontato con il minimo
  // della fascia d'età che l'atleta aveva in quella stagione
  function calcola(stagione) {
    const migliori = {};
    validi.forEach(({ r, stagione: s }) => {
      if (s !== stagione) return;
      const a = dati.atleti[r[C.idAtleta]]; if (!a) return;
      const fascia = fasciaEta(a[1], stagione), col = colonnaFascia[fascia];
      if (!col) return;
      const sesso = a[2] || r[C.sesso];
      let classe = r[C.classe]; if (!/\d/.test(classe)) classe = a[3];
      const m = trovaMinimo(sesso, r[C.specialita], classe) || trovaMinimo(sesso, r[C.specialita], a[3]);
      if (!m) return;
      const min = valoreMinimo(m.valori[col]); if (!min) return;
      const v = parseFloat(String(r[C.num]).replace(",", ".")); if (isNaN(v) || !v) return;
      const pct = m.tempo ? min / v * 100 : v / min * 100;
      const k = r[C.idAtleta] + "|" + m.spec + "|" + m.gara;
      if (!migliori[k] || pct > migliori[k].pct) {
        const man = dati.manifestazioni[r[C.idMan]] || [];
        migliori[k] = { nome: nomeSito(a[0]), anno: a[1], fascia, sesso, classe, spec: m.spec, gara: m.spec + " " + m.gara,
          risultato: r[C.risultato], vento: r[C.vento], minimo: testoMinimo(m.valori[col], m.tempo), pct, data: r[C.data],
          luogo: man[3] || "", idGara: r[C.idMan], nomeGara: man[0] || "" };
      }
    });
    return Object.values(migliori).filter(x => x.pct >= soglia).sort((x, y) => y.pct - x.pct);
  }

  // stagioni con risultati da confrontare, dalla più recente; si parte dall'ultima con dati
  const fStagione = document.getElementById("filter-stagione");
  const stagioni = [...new Set(validi.map(x => x.stagione))].filter(s => s >= 2022).sort((a, b) => b - a)
    .filter(s => calcola(s).length);
  stagioni.forEach(s => { const o = document.createElement("option"); o.value = s; o.textContent = "Stagione " + s; fStagione.appendChild(o); });

  const fSpec = document.getElementById("filter-spec");
  let righe = [];
  function cambiaStagione() {
    const st = +fStagione.value;
    righe = calcola(st);
    const nati = (da, a) => "nati " + (st - a) + "-" + (st - da);
    info.innerHTML = "Minimi della nazionale giovanile " + annoMinimi + " approvati dal Consiglio federale, confrontati con i risultati validi all'aperto della <strong>stagione " + st
      + "</strong>. La fascia è quella che l'atleta aveva in quella stagione: Under 17 (" + nati(14, 16) + "), Under 20 (" + nati(17, 19) + "), Under 23 (" + nati(20, 22) + "). "
      + "Soglia <strong>" + soglia + "% del minimo</strong>. Soglia e scheda dei minimi si cambiano nella scheda Impostazioni dell'archivio; i minimi nel Foglio dei minimi. Dati aggiornati al " + escapeHtml(dati.generato || "") + ".";
    const scelta = fSpec.value;
    fSpec.innerHTML = '<option value="">Tutte le specialità</option>';
    [...new Set(righe.map(x => x.spec))].sort(confrontaSpecialita).forEach(s => { const o = document.createElement("option"); o.value = o.textContent = s; fSpec.appendChild(o); });
    fSpec.value = [...fSpec.options].some(o => o.value === scelta) ? scelta : "";
    render();
  }

  function render() {
    const q = document.getElementById("search").value.trim().toLowerCase();
    const sex = document.getElementById("filter-sex").value, fa = document.getElementById("filter-fascia").value, spec = fSpec.value;
    const soloOk = document.getElementById("filter-ok").checked;
    const vis = righe.filter(x => (!q || x.nome.toLowerCase().includes(q)) && (!sex || x.sesso === sex) && (!fa || x.fascia === fa) && (!spec || x.spec === spec) && (!soloOk || x.pct >= 100));
    const nOk = vis.filter(x => x.pct >= 100).length;
    document.getElementById("count").textContent = vis.length + (vis.length === 1 ? " prestazione" : " prestazioni") + " (" + nOk + " con il minimo raggiunto)";
    if (!vis.length) { renderState(box, "Nessun atleta corrisponde ai filtri."); return; }
    box.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Atleta</th><th>Anno</th><th>Fascia</th><th>Gara</th><th>Classe</th><th>Risultato</th><th>Minimo</th><th>% minimo</th><th>Data</th><th>Luogo</th></tr></thead><tbody>'
      + vis.map(x => '<tr class="' + (x.pct >= 100 ? "min-ok" : "") + '">'
        + '<td class="wrap"><a href="' + linkToAtleta(x.nome) + '">' + escapeHtml(x.nome) + '</a></td>'
        + '<td>' + escapeHtml(x.anno) + '</td><td>' + escapeHtml(x.fascia) + '</td><td>' + escapeHtml(x.gara) + '</td><td>' + escapeHtml(x.classe) + '</td>'
        + '<td class="num-cell">' + escapeHtml(x.risultato) + (x.vento ? ' <span class="muted">(' + escapeHtml(x.vento) + ')</span>' : '') + '</td>'
        + '<td class="num-cell">' + escapeHtml(x.minimo) + '</td>'
        + '<td><span class="pct">' + x.pct.toFixed(1).replace(".", ",") + '%</span><span class="pct-bar"><i style="width:' + Math.min(100, Math.max(0, (x.pct - soglia) / (100 - soglia) * 100)) + '%"></i></span></td>'
        + '<td>' + escapeHtml(x.data) + '</td>'
        + '<td class="wrap">' + (x.idGara ? '<a href="' + linkToGara(x.nomeGara, x.data, x.idGara) + '" title="' + escapeHtml(x.nomeGara) + '">' + escapeHtml(x.luogo || x.nomeGara) + '</a>' : escapeHtml(x.luogo)) + '</td></tr>').join("")
      + '</tbody></table></div>';
  }
  ["search", "filter-sex", "filter-fascia", "filter-spec", "filter-ok"].forEach(id => { const el = document.getElementById(id); el.addEventListener("input", render); el.addEventListener("change", render); });
  fStagione.addEventListener("change", cambiaStagione);
  if (!stagioni.length) { renderState(box, "Nessun risultato da confrontare con i minimi."); return; }
  cambiaStagione();
})();
