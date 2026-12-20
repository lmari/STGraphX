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

- **Apprendimento automatico e record**: record letterali `{k: 3}`, valori
  stimatore e funzioni `fit`, `predict`, `modelParameters`, `modelInfo` sono
  disponibili soltanto nel motore JavaScript. Il contratto iniziale k-means è
  descritto in [README-MACHINE-LEARNING.md](../README-MACHINE-LEARNING.md).

- **ABM e spazio degli agenti**: `agents`, `agentSpace`, query di vicinato,
  griglie, operazioni vettoriali sugli agenti e variabili di sistema relative.
- **Valori testuali**: stringhe, proprietà testuali, colonne nominate create
  da `array(...)` e le modalità testuali di `frequency(...)` (`categories` ed
  `edges`). `readData(...)` è supportata soltanto per celle e range numerici:
  il frontend deve caricare il workbook e passarne la cache al core.
- **Interazione e UI di esecuzione**: widget di input, playmode, esecuzione per
  passi o temporizzata, breakpoint/watch, scenari, dashboard e aggiornamenti
  incrementali del canvas. Il motore Rust esegue solo una simulazione completa.
- **Forme di espressione non ancora equivalenti**: transizioni RK4 con più di
  una occorrenza di `integral(...)` o con una trasformazione esterna che deve
  incidere anche sui valori intermedi degli stadi. Le transizioni con un solo
  `integral(...)`, anche se avvolto da un'espressione esterna, sono supportate.
  `filter(..., "rows")`, `filter(..., "cols")` e le modalità di collisione
  `first`, `last` e `sum` di `grid(...)` sono supportate per valori numerici.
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
motore Rust non effettua fallback silenziosi: un costrutto non supportato deve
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
