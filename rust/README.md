# Motore Rust di STGraphX

Questa cartella contiene il nuovo motore di esecuzione di STGraphX, sviluppato
da zero e indipendente dall'interfaccia utente.

## Stato

Il workspace esegue un primo sottoinsieme verticale di modelli: parametri, nodi
algebrici e nodi di stato scalari o tensoriali con espressioni aritmetiche
elementari, dipendenze esplicite e simulazione temporale mediante Eulero o RK4.
Il collegamento sperimentale all'applicazione JavaScript usa un binding
WebAssembly a grana grossa: il browser invia un modello completo e riceve tutti
gli snapshot della simulazione.

Nell'interfaccia il comando `Completo con motore Rust`, nel menu `Esegui`, è
separato dai controlli ordinari. Carica il modulo WebAssembly solo al primo uso
e aggiorna valori, tabelle, grafici e storico CSV con gli snapshot restituiti.
Il motore JavaScript rimane il percorso predefinito per l'esecuzione completa,
manuale e temporizzata.

Il motore JavaScript attuale rimane il percorso predefinito e l'implementazione
di riferimento; l'uso del motore Rust richiede sempre il comando sperimentale
dedicato.

## Obiettivi architetturali

- mantenere il core indipendente da browser, Electron e Tauri;
- compilare in futuro lo stesso core sia nativamente sia in WebAssembly;
- separare il documento JSON, il modello compilato e lo stato di simulazione;
- mantenere nel motore Rust lo stato durante l'esecuzione;
- usare chiamate a grana grossa tra JavaScript e Rust;
- verificare ogni funzionalità mediante test di parità con risultati attesi.

## Struttura iniziale

- `stgraphx-engine`: libreria pura e indipendente dalla piattaforma;
- `stgraphx-cli`: eseguibile minimale per test, benchmark ed esecuzione
  headless;
- `stgraphx-wasm`: binding WebAssembly che espone identità del motore ed
  esecuzione completa mediante payload JSON.

Il codice Tauri esistente in `../src-tauri` è una shell desktop distinta e non
fa parte del motore.

## Limiti e Costrutti Non Ancora Supportati

Il motore Rust copre una parte ampia della semantica numerica e temporale di
STGraphX, incluse unità di misura, sottomodelli, stati tensoriali, RK4,
funzioni locali, funzioni casuali con seme e le distribuzioni disponibili nel
motore JavaScript. Rimane però sperimentale: prima di usarlo per un modello
nuovo, verificare che non richieda una delle capacità seguenti.

### Non Supportato

- **Apprendimento automatico**: valori stimatore e funzioni
  `kMeansFit`, `kMeansPredict`, `kMeansInfo`,
  `kMeansParams` e le corrispondenti funzioni `logistic...` sono
  disponibili soltanto nel motore JavaScript. Il contratto iniziale k-means è
  descritto in [README-MACHINE-LEARNING.md](../README-MACHINE-LEARNING.md).

- **ABM e spazio degli agenti**: `agents`, `agentSpace`, query di vicinato,
  griglie, operazioni vettoriali sugli agenti e variabili di sistema relative.
- **Dizionari e valori testuali**: i dizionari letterali supportano valori
  numerici, vettori, matrici e dizionari annidati, con accesso `d.nome`.
  I campi sono restituiti in ordine alfabetico, non necessariamente nell'ordine
  in cui sono stati scritti nell'espressione.
  Sono supportati anche array di dizionari, compresi quelli generati da
  `array(...)`, indicizzazione e slice, `size`, `map`, `filter` per elementi,
  `append`, `remove`, `setAt` e `removeAt`. Non tutte le altre funzioni per
  array, le modalita `rows`/`cols` di `filter` o gli array misti contenenti
  matrici numeriche e dizionari sono ancora supportati. Le stringhe come valori
  non sono ancora supportate.
  Il bridge WASM trasferisce anche i nomi delle colonne delle matrici annidate
  nei dizionari. Restano limitate anche le colonne nominate
  create da `array(...)`. Le modalità letterali `"categories"` e `"edges"` di
  `frequency(...)` sono supportate con vettori numerici. `readData(...)` è supportata soltanto per celle e range numerici:
  il frontend deve caricare il workbook e passarne la cache al core.
  Il core Rust può costruire matrici con nomi letterali e leggerne le colonne
  con `m["nome"]` e `col(m,"nome")`. Il supporto è incompleto: non tutte le
  operazioni preservano lo schema. Sono supportate, tra le altre, le modifiche
  a righe e colonne, l'aggiunta e la rimozione di righe, `resize` e il filtro
  per righe; sono vietate le operazioni che alterano le colonne nominate.
  Il bridge WASM trasferisce i nomi delle
  colonne negli snapshot come metadati separati dai valori numerici.
- **Interazione e UI di esecuzione**: widget di input, playmode, esecuzione per
  passi o temporizzata, breakpoint/watch, scenari, dashboard e aggiornamenti
  incrementali del canvas. Il motore Rust esegue solo una simulazione completa.
- **Forme di espressione non ancora equivalenti**: transizioni RK4 con più di
  una occorrenza di `integral(...)`. Le transizioni con un solo
  `integral(...)`, anche se avvolto da un'espressione esterna, sono supportate.
  `filter(..., "rows")`, `filter(..., "cols")` e le modalità di collisione
  `first`, `last` e `sum` di `grid(...)` sono supportate per valori numerici.
  `reduce(...)` supporta gli operatori `+`, `-`, `*`, `/`, `%`, `**`, `<`,
  `>`, `<=`, `>=`, `==`, `!=`, `===`, `!==`, `&&`, `||` e
  funzioni integrate o locali a due argomenti, su vettori e matrici numerici;
  `null` come valore iniziale è ammesso per i riduttori aritmetici, salvo
  risultati matriciali contenenti `null`. Altri operatori e risultati non
  numerici non sono supportati.
- **Integrazione di piattaforma**: il core non accede al file system e non
  risolve direttamente file di sottomodello o immagini. Il frontend deve
  risolvere i file e passare al core un bundle JSON già completo.

Il core portabile richiede un seme esplicito quando un modello usa funzioni
casuali. L'adattatore WebAssembly crea un seme temporaneo per una singola
esecuzione quando `randomSeed` non è impostato, senza modificare il documento
aperto; un seme salvato nel modello rende invece la sequenza ripetibile.

I risultati algebrici scalari possono essere `null`, per esempio come ramo di
fallback di `if(...)`; sono serializzati come `null` JSON. I valori di stato,
gli array e le operazioni numeriche restano invece necessariamente numerici.

### Garanzie Attuali

Il motore JavaScript rimane l'implementazione semantica di riferimento. Il
frontend esegue un controllo statico prima della simulazione Rust: segnala le
funzioni non supportate, la sintassi non riconosciuta e le transizioni RK4 con
più integrali, inclusi i nodi dei sottomodelli. Il controllo non verifica tutte
le incompatibilità dipendenti dai valori e non garantisce il successo della
simulazione.
Il motore Rust non effettua fallback silenziosi: un costrutto non supportato deve
produrre una diagnostica esplicita. Le capacità esposte da `engine_info()` e il
corpus di test Rust/WASM costituiscono la fonte eseguibile dello stato puntuale.

La CLI può eseguire un modello compatibile:

```bash
cargo run -p stgraphx-cli -- stgraphx-engine/tests/fixtures/scalar-algebraic.json
```

## Verifica

Da questa cartella:

```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --all-targets --locked
```

La CI esegue gli stessi controlli quando cambia il workspace Rust.

## Confronto Tra Motori

Dalla radice del repository, dopo aver rigenerato il modulo con
`npm run build:rust-engine:wasm`:

```bash
npm run benchmark:engines
npm run benchmark:engines -- --iterations=5 --warmup=2
npm run benchmark:engines -- --check-only
```

Il corpus comprende Eulero scalare e tensoriale, RK4, array dinamici, dizionari,
casualita con seme, conversioni di unita e un sottomodello. Per ogni prova
confronta tempo e valori di tutte le variabili di output a ogni passo, con
tolleranza numerica relativa/assoluta `1e-9`; un disaccordo interrompe il
comando. `--check-only` esegue una sola prova senza riscaldamento e serve per
controllare la parita, non per trarre conclusioni sulle prestazioni.
Per i benchmark le fixture esistenti sono eseguite con un `t1` esteso; i file
originali non vengono modificati. La verifica rapida fa parte di `npm run check`.

I tempi riportati sono le mediane delle prove dopo il riscaldamento e misurano
percorsi headless in Node.js: JavaScript include caricamento del modello,
esecuzione e copia dello storico; Rust/WASM include compilazione, simulazione,
serializzazione e parsing JSON degli snapshot, ma non il caricamento iniziale
del modulo WASM. Nel caso del sottomodello JavaScript legge i file dal disco,
mentre Rust riceve un bundle gia preparato. I risultati dipendono da macchina,
versione di Node e carico del sistema, e non rappresentano tempi dell'editor
grafico o del motore Rust nativo. Non sono soglie automatiche di prestazione.
