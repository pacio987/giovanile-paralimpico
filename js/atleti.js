(async function () {
  const container = document.getElementById("table-container");
  const countEl = document.getElementById("count");
  const searchEl = document.getElementById("search");
  const fFascia = document.getElementById("f-fascia");
  let atleti, risultati;
  try {
    [atleti, risultati] = await Promise.all([fetchSheet("Atleti"), fetchSheet("Risultati")]);
  } catch (e) {
    renderState(container, ERROR_MSG, true);
    return;
  }
  const annoOggi = String(new Date().getFullYear());
  const info = {};
  risultati.forEach(r => {
    const x = info[r["Atleta"]] = info[r["Atleta"]] || { n: 0, ultima: "", classe: "", ultimaVal: 0 };
    x.n++;
    const v = parseDateValue(r["Data"]);
    if (v > x.ultimaVal) { x.ultimaVal = v; x.ultima = r["Data"]; x.classe = r["Cat."] || x.classe; }
  });
  atleti.forEach(a => {
    a.fascia = fasciaEta(a["Anno di nascita"], annoOggi) || "Anno di nascita mancante";
    a.classe = a["Categoria/e"] || (info[a["Atleta"]] || {}).classe || "";
    a.n = (info[a["Atleta"]] || {}).n || 0;
    a.ultima = (info[a["Atleta"]] || {}).ultima || "";
  });
  atleti = atleti.filter(a => a.n > 0);
  const ordineFasce = FASCE.concat(["Anno di nascita mancante"]);
  ordineFasce.forEach(f => { if (atleti.some(a => a.fascia === f)) fFascia.insertAdjacentHTML("beforeend", `<option>${f}</option>`); });

  function render() {
    const q = searchEl.value.trim().toLowerCase();
    const lista = atleti.filter(a => (!q || `${a["Atleta"]} ${a.classe}`.toLowerCase().includes(q)) && (!fFascia.value || a.fascia === fFascia.value))
      .sort((a, b) => ordineFasce.indexOf(a.fascia) - ordineFasce.indexOf(b.fascia) || a["Atleta"].localeCompare(b["Atleta"]));
    countEl.textContent = `${lista.length} atleti`;
    if (!lista.length) { renderState(container, "Nessun atleta trovato."); return; }
    let html = '<div class="table-wrap"><table><thead><tr><th>Fascia ' + annoOggi + '</th><th>Atleta</th><th>Classe</th><th>Sesso</th><th>Anno</th><th>Risultati</th><th>Ultima gara</th></tr></thead><tbody>';
    let prec = null;
    lista.forEach((a, i) => {
      const nuovo = a.fascia !== prec; prec = a.fascia;
      html += `<tr class="${nuovo && i > 0 ? "nuova-specialita" : ""}">`;
      html += `<td>${nuovo ? escapeHtml(a.fascia) : ""}</td>`;
      html += `<td class="wrap"><a href="${linkToAtleta(a["Atleta"])}">${escapeHtml(a["Atleta"])}</a></td>`;
      html += `<td>${escapeHtml(a.classe)}</td><td>${escapeHtml(a["Sesso"])}</td><td>${escapeHtml(a["Anno di nascita"])}</td>`;
      html += `<td>${a.n}</td><td>${escapeHtml(a.ultima)}</td></tr>`;
    });
    html += "</tbody></table></div>";
    container.innerHTML = html;
  }
  [searchEl, fFascia].forEach(el => el.addEventListener("input", render));
  render();
})();
