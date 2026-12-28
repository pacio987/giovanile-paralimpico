# Settore giovanile — atletica leggera paralimpica

Sito statico del settore giovanile FISPES. Legge i dati dall'archivio unico dei risultati
paralimpici tramite l'app Apps Script del pannello di inserimento:

- **Graduatorie, Atleti, Risultati, Gare**: `.../exec?p=dati&vista=giovanile` (atleti con al
  massimo 22 anni nell'anno in corso, più quelli già nel database giovanile, che restano come storico).
  Fasce: Promozionali (fino a 13 anni), Under 17 (14-16), Under 20 (17-19), Under 23 (20-22), calcolate
  sull'anno della stagione.
- **Test**: `.../exec?p=test`, dal Foglio separato "Database test giovanili FISPES", collegato
  all'archivio con la colonna "ID archivio" della scheda Atleti.

Se l'app non risponde, le pagine usano le copie di riserva `dati-riserva.json` e `test-riserva.json`.
L'indirizzo dell'app si cambia in una sola riga di `js/data.js` (`URL_DATI`).

## App per i test ai raduni (`campo/`)

Pagina per il telefono con cui i tecnici inseriscono i risultati dei test durante i raduni
(`pacio987.github.io/giovanile-paralimpico/campo/`, non collegata dal menu del sito).
Parla con uno script a parte, collegato al Foglio "Database test giovanili FISPES"; l'indirizzo è in
`campo/config.js`. Si entra con una password, controllata dallo script: nel repository non ci sono
né password né dati. A ogni modifica dei file di `campo/` va cambiato il numero di versione in `campo/sw.js`.
