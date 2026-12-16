(async function () {
  const container = document.getElementById("table-container");
  const countEl = document.getElementById("count");
  const fAnno = document.getElementById("f-anno"), fFascia = document.getElementById("f-fascia");
  const fSesso = document.getElementById("f-sesso"), fSpec = document.getElementById("f-spec"), fCerca = document.getElementById("f-cerca");

  let risultati, atleti;
  try {
    [risultati, atleti] = await Promise.all([fetchSheet("Risultati"), fetchSheet("Atleti")]);
  } catch (e) {
    renderState(container, ERROR_MSG, true);
    return;
  }
  const nascita = {};
  atleti.forEach(a => { nascita[a["Atleta"]] = a["Anno di nascita"]; });

  // solo i risultati validi per PB/SB (vento regolare, niente DQ, risultato numerico)
  const validi = risultati.filter(r => r["Valido PB/SB"] !== "" && r["Anno"]);
  const anni = [...new Set(validi.map(r => r["Anno"]))].sort().reverse();
  anni.forEach(a => fAnno.insertAdjacentHTML("beforeend", `<option value="${a}">Stagione ${a}</option>`));
  const specs = [...new Set(validi.map(r => r["Specialità"]))].sort(confrontaSpecialita);
  specs.forEach(s => fSpec.insertAdjacentHTML("beforeend", `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`));

  function valore(r) { return parseFloat(String(r["Valido PB/SB"]).replace(",", ".")); }

  function render() {
    const anno = fAnno.value, fascia = fFascia.value, sesso = fSesso.value, spec = fSpec.value;
    const q = fCerca.value.trim().toLowerCase();
    // migliore di ogni atleta per specialita' e classe nella stagione
    const migliori = {};
    validi.forEach(r => {
      if (r["Anno"] !== anno) return;
      if (spec && r["Specialità"] !== spec) return;
      if (sesso && r["Sesso"] !== sesso) return;
      const fa = fasciaEta(nascita[r["Atleta"]], anno);
      if (fascia === "giovanili" ? (fa === "Oltre 22" || fa === "") : fa !== fascia) return;
      const k = r["Specialità"] + "|" + r["Cat."] + "|" + r["Sesso"] + "|" + r["Atleta"];
      const v = valore(r);
      const prima = migliori[k];
      if (!prima || (r["Tipo"] === "tempo" ? v < prima.v : v > prima.v)) migliori[k] = { r, v, fascia: fa };
    });
    let righe = Object.values(migliori);
    if (q) righe = righe.filter(x => `${x.r["Atleta"]} ${x.r["Cat."]}`.toLowerCase().includes(q));
    righe.sort((a, b) =>
      confrontaSpecialita(a.r["Specialità"], b.r["Specialità"]) ||
      (a.r["Sesso"] || "").localeCompare(b.r["Sesso"] || "") ||
      (a.r["Cat."] || "").localeCompare(b.r["Cat."] || "", "it", { numeric: true }) ||
      (a.r["Tipo"] === "tempo" ? a.v - b.v : b.v - a.v));

    countEl.textContent = `${righe.length} prestazioni`;
    if (!righe.length) { renderState(container, "Nessun risultato con questi filtri."); return; }

    let html = '<div class="table-wrap"><table><thead><tr>' +
      '<th>Specialità</th><th>Sesso</th><th>Classe</th><th>Pos.</th><th>Atleta</th><th>Anno</th><th>Fascia</th><th>SB</th><th>Vento</th><th>Data</th><th>Luogo</th>' +
      '</tr></thead><tbody>';
    let gruppo = null, pos = 0;
    righe.forEach((x, i) => {
      const r = x.r;
      const g = r["Specialità"] + "|" + r["Sesso"] + "|" + r["Cat."];
      const nuovo = g !== gruppo;
      if (nuovo) { gruppo = g; pos = 0; }
      pos++;
      html += `<tr class="${nuovo && i > 0 ? "nuova-specialita" : ""}">`;
      html += `<td>${nuovo ? escapeHtml(r["Specialità"]) : ""}</td>`;
      html += `<td>${nuovo ? escapeHtml(r["Sesso"]) : ""}</td>`;
      html += `<td>${nuovo ? escapeHtml(r["Cat."]) : ""}</td>`;
      html += `<td>${pos}</td>`;
      html += `<td class="wrap"><a href="${linkToAtleta(r["Atleta"])}">${escapeHtml(r["Atleta"])}</a></td>`;
      html += `<td>${escapeHtml(nascita[r["Atleta"]] || "")}</td>`;
      html += `<td>${escapeHtml(x.fascia)}</td>`;
      html += `<td class="num-cell">${escapeHtml(r["Risultato"])}</td>`;
      html += `<td>${escapeHtml(formatVento(r["Vento"]))}</td>`;
      html += `<td>${escapeHtml(r["Data"])}</td>`;
      html += `<td class="wrap"><a href="${linkToGara(r["Gara"], r["Data"], r["IdGara"])}" title="${escapeHtml(r["Gara"])}">${escapeHtml(r["Luogo"] || r["Gara"])}</a></td>`;
      html += "</tr>";
    });
    html += "</tbody></table></div>";
    container.innerHTML = html;
  }

  [fAnno, fFascia, fSesso, fSpec, fCerca].forEach(el => el.addEventListener("input", render));
  render();
})();
