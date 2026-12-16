const URL_TEST = URL_DATI.replace(/p=dati.*$/, "p=test");

(async function () {
  const content = document.getElementById("content");
  const countEl = document.getElementById("count");
  const vista = document.getElementById("vista");
  const fAtleta = document.getElementById("f-atleta"), fTest = document.getElementById("f-test"), fAnno = document.getElementById("f-anno");
  const fSesso = document.getElementById("f-sesso"), fFascia = document.getElementById("f-fascia");

  let dati;
  try {
    dati = await caricaJSON(URL_TEST, "test-riserva.json");
  } catch (e) {
    renderState(content, ERROR_MSG, true);
    return;
  }
  const C = {};
  dati.colonne.forEach((c, i) => { C[c] = i; });
  const infoTest = {};
  dati.test.forEach(t => { infoTest[t.test] = t; });
  const atleti = {};
  dati.atleti.forEach(a => { atleti[a.nome] = Object.assign({ nomeSito: nomeSito(a.nome) }, a); });
  const prove = dati.risultati.map(r => ({
    data: r[C.data], anno: (String(r[C.data]).match(/\d{4}$/) || [""])[0], luogo: r[C.luogo], raduno: r[C.raduno],
    atleta: r[C.atleta], classe: r[C.classe], famiglia: r[C.famiglia], test: r[C.test], ripetuta: r[C.ripetuta],
    misura: parseFloat(String(r[C.misura]).replace(",", ".")), unita: r[C.unita], prestazione: r[C.prestazione] || r[C.misura],
    peso: r[C.peso], recupero: r[C.recupero], crono: r[C.cronometraggio], condizione: r[C.condizione], note: r[C.note]
  })).filter(p => p.atleta && p.test);

  const piuAlto = t => (infoTest[t] && /alto/i.test(infoTest[t].migliore));
  const meglio = (t, a, b) => piuAlto(t) ? a > b : a < b;
  const ordineFamiglie = [...new Set(dati.test.map(t => t.famiglia))];
  const ordineTest = dati.test.map(t => t.test);

  // elenchi dei filtri
  const nomi = Object.values(atleti).filter(a => prove.some(p => p.atleta === a.nome)).sort((a, b) => a.nomeSito.localeCompare(b.nomeSito));
  document.getElementById("elenco-atleti").innerHTML = nomi.map(a => `<option value="${escapeHtml(a.nomeSito)}">`).join("");
  ordineTest.filter(t => prove.some(p => p.test === t)).forEach(t => fTest.insertAdjacentHTML("beforeend", `<option>${escapeHtml(t)}</option>`));
  const anni = [...new Set(prove.map(p => p.anno))].sort().reverse();
  fAnno.innerHTML = '<option value="">Tutti gli anni</option>' + anni.map(a => `<option>${a}</option>`).join("");
  FASCE.forEach(f => fFascia.insertAdjacentHTML("beforeend", `<option>${f}</option>`));

  function dettagli(p) {
    const d = [];
    if (p.ripetuta) d.push("ripetuta " + p.ripetuta);
    if (p.peso) d.push(p.peso + " kg");
    if (p.recupero) d.push("rec. " + p.recupero);
    if (p.crono && p.crono !== "manuale") d.push(p.crono);
    if (p.condizione) d.push(p.condizione);
    if (p.note) d.push(p.note);
    return d.join(" · ");
  }

  function schedaAtleta() {
    const a = Object.values(atleti).find(x => x.nomeSito.toLowerCase() === fAtleta.value.trim().toLowerCase());
    if (!a) {
      countEl.textContent = `${nomi.length} atleti con almeno un test`;
      const scritto = fAtleta.value.trim();
      renderState(content, scritto && qs("atleta") === scritto
        ? `Non ci sono test registrati per ${escapeHtml(scritto)}.`
        : "Scrivi il nome di un atleta e sceglilo dall'elenco.");
      return;
    }
    history.replaceState(null, "", "?atleta=" + encodeURIComponent(a.nomeSito));
    const sue = prove.filter(p => p.atleta === a.nome);
    const sessioni = [...new Set(sue.map(p => p.data + "|" + p.raduno))];
    countEl.textContent = `${sue.length} prove in ${sessioni.length} sessioni`;
    let html = `<h2 class="section-title">${escapeHtml(a.nomeSito)}</h2><p class="athlete-meta">`;
    if (a.classe) html += `<span>Classe: <strong>${escapeHtml(a.classe)}</strong></span>`;
    if (a.sesso) html += `<span>Sesso: <strong>${escapeHtml(a.sesso)}</strong></span>`;
    if (a.anno) html += `<span>Anno di nascita: <strong>${escapeHtml(a.anno)}</strong></span>`;
    if (a.id) html += `<span><a href="${linkToAtleta(a.nomeSito)}">Risultati in gara →</a></span>`;
    html += "</p>";
    ordineFamiglie.forEach(fam => {
      const diFam = sue.filter(p => p.famiglia === fam);
      if (!diFam.length) return;
      html += `<h2 class="section-title">${escapeHtml(fam)}</h2><div class="table-wrap"><table><thead><tr><th>Test</th><th>Data</th><th>Raduno</th><th>Prestazione</th><th>Rispetto alla volta prima</th><th>Dettagli</th></tr></thead><tbody>`;
      let primo = true;
      ordineTest.forEach(t => {
        const righe = diFam.filter(p => p.test === t).sort((x, y) => parseDateValue(x.data) - parseDateValue(y.data) || String(x.ripetuta).localeCompare(String(y.ripetuta)));
        if (!righe.length) return;
        let migliore = null;
        righe.forEach(p => { if (!isNaN(p.misura) && (migliore === null || meglio(t, p.misura, migliore))) migliore = p.misura; });
        let prec = {};
        righe.forEach((p, i) => {
          const chiaveRip = p.ripetuta || "";
          const before = prec[chiaveRip];
          let trend = "";
          if (before !== undefined && !isNaN(p.misura)) {
            const diff = p.misura - before;
            if (Math.abs(diff) < 1e-9) trend = "uguale";
            else trend = (meglio(t, p.misura, before) ? "▲ meglio" : "▼ peggio") + " (" + (diff > 0 ? "+" : "") + diff.toFixed(2).replace(".", ",") + " " + (p.unita || "") + ")";
          }
          if (!isNaN(p.misura)) prec[chiaveRip] = p.misura;
          const best = !isNaN(p.misura) && p.misura === migliore;
          if (i === 0 && !primo) html += '<tr class="test-spazio" aria-hidden="true"><td colspan="6"></td></tr>';
          html += `<tr class="${i === 0 && !primo ? "nuova-specialita" : ""} ${best ? "is-pb" : ""}">`;
          html += `<td>${i === 0 ? escapeHtml(t) : ""}</td><td>${escapeHtml(p.data)}</td><td class="wrap">${escapeHtml(p.raduno)}${p.luogo ? " · " + escapeHtml(p.luogo) : ""}</td>`;
          html += `<td class="num-cell">${escapeHtml(p.prestazione)}</td><td>${escapeHtml(trend)}</td><td class="note-cell">${escapeHtml(dettagli(p))}</td></tr>`;
        });
        primo = false;
      });
      html += "</tbody></table></div>";
    });
    html += '<div class="legend"><span><i class="swatch gold"></i> Migliore prestazione nel test</span></div>';
    content.innerHTML = html;
  }

  function classificaTest() {
    const t = fTest.value, anno = fAnno.value, sesso = fSesso.value, fascia = fFascia.value;
    const migliori = {};
    prove.forEach(p => {
      if (p.test !== t || isNaN(p.misura)) return;
      if (anno && p.anno !== anno) return;
      const a = atleti[p.atleta] || {};
      if (sesso && a.sesso !== sesso) return;
      const fa = fasciaEta(a.anno, p.anno);
      if (fascia && fa !== fascia) return;
      const k = p.atleta + "|" + (p.ripetuta || "");
      if (!migliori[k] || meglio(t, p.misura, migliori[k].p.misura)) migliori[k] = { p, a, fa };
    });
    const righe = Object.values(migliori).sort((x, y) => String(x.p.ripetuta).localeCompare(String(y.p.ripetuta)) || (piuAlto(t) ? y.p.misura - x.p.misura : x.p.misura - y.p.misura));
    countEl.textContent = `${righe.length} atleti`;
    if (!righe.length) { renderState(content, "Nessuna prova con questi filtri."); return; }
    const info = infoTest[t] || {};
    let html = info.descrizione ? `<p class="page-subtitle">${escapeHtml(info.descrizione)} · migliore il valore ${escapeHtml(info.migliore || "")}</p>` : "";
    html += '<div class="table-wrap"><table><thead><tr><th>Pos.</th><th>Atleta</th><th>Classe</th><th>Sesso</th><th>Anno</th><th>Fascia</th><th>Prestazione</th><th>Data</th><th>Raduno</th><th>Dettagli</th></tr></thead><tbody>';
    let rip = null, pos = 0;
    righe.forEach(x => {
      if ((x.p.ripetuta || "") !== rip) { rip = x.p.ripetuta || ""; pos = 0; if (rip) html += `<tr class="nuova-specialita"><td colspan="10"><strong>Ripetuta ${escapeHtml(rip)}</strong></td></tr>`; }
      pos++;
      html += `<tr><td>${pos}</td><td class="wrap"><a href="test.html?atleta=${encodeURIComponent(nomeSito(x.p.atleta))}">${escapeHtml(nomeSito(x.p.atleta))}</a></td>`;
      html += `<td>${escapeHtml(x.p.classe)}</td><td>${escapeHtml(x.a.sesso || "")}</td><td>${escapeHtml(x.a.anno || "")}</td><td>${escapeHtml(x.fa)}</td>`;
      html += `<td class="num-cell">${escapeHtml(x.p.prestazione)}</td><td>${escapeHtml(x.p.data)}</td><td class="wrap">${escapeHtml(x.p.raduno)}</td><td class="note-cell">${escapeHtml(dettagli(x.p))}</td></tr>`;
    });
    html += "</tbody></table></div>";
    content.innerHTML = html;
  }

  function render() {
    const perAtleta = vista.value === "atleta";
    document.getElementById("ctl-atleta").style.display = perAtleta ? "" : "none";
    document.getElementById("ctl-test").style.display = perAtleta ? "none" : "";
    if (perAtleta) schedaAtleta(); else classificaTest();
  }
  const daUrl = qs("atleta");
  if (daUrl) fAtleta.value = daUrl;
  [vista, fAtleta, fTest, fAnno, fSesso, fFascia].forEach(el => el.addEventListener("input", render));
  render();
})();
