# Apprendimento con `fit` e `predict`

Il motore JavaScript supporta una prima implementazione di k-means, disponibile
nel frontend condiviso web, Electron, Tauri e nel runtime headless. Il motore
Rust non supporta ancora record, stimatori o queste funzioni.

## Un primo modello

Aprire `examples/kmeans.json` dal catalogo degli esempi oppure importare questo
sorgente matematico:

```text
parameter X = [[0,0],[0,2],[10,10],[10,12]]
parameter options = {k: 2, seed: 42}
parameter estimator = fit("kmeans", X, options)
output labels = predict(estimator, X)
output centers = modelParameters(estimator).centers
output inertia = modelInfo(estimator).diagnostics.inertia
```

I centroidi sono `[0,1]` e `[10,11]`, salvo l'ordine dei gruppi; l'inerzia è 4.
`predict` restituisce un vettore di etichette intere da 0 a k-1. Gli indici non
hanno un ordine semantico e possono cambiare con un nuovo addestramento.

Un parametro viene valutato all'inizializzazione. In alternativa, per apprendere
da altri nodi durante l'inizializzazione e conservare il risultato in uno stato:

```text
estimator = fit("kmeans", X, options); this
```

`fit` è una funzione ordinaria, non una forma con caching implicito: in un nodo
algebrico viene rieseguita quando il runtime rivaluta il nodo. `predict` non
modifica lo stimatore e non aggiunge esempi. Non è previsto apprendimento online.

## Dati e opzioni

`fit("kmeans", X, options)` richiede esattamente tre argomenti. X deve essere una
matrice rettangolare non vuota di numeri finiti: righe = osservazioni, colonne =
variabili. Anche un dataset con una sola variabile va scritto `[[1],[2],[3]]`.
La prima versione non gestisce valori mancanti, pesi delle osservazioni o categorie.

| Campo | Valore predefinito | Significato |
| --- | --- | --- |
| `k` | obbligatorio | Intero tra 1 e il numero di osservazioni |
| `init` | `"kmeans++"` | Inizializzazione k-means++ oppure `"random"`, scegliendo righe senza ripetere gli indici |
| `maxIterations` | `100` | Numero massimo di aggiornamenti dei centroidi, intero positivo |
| `tolerance` | `0.0001` | Massimo spostamento euclideo di ogni centroide consentito per dichiarare la convergenza |
| `standardize` | `false` | Se `true`, sottrae la media e divide per la deviazione standard di popolazione di ogni colonna |
| `seed` | estratto dal generatore del modello | Intero da 0 a 4294967295, registrato nelle opzioni effettive |

Per `standardize` sono ammessi anche 0 e 1, la rappresentazione dei booleani
prodotti dai nodi del linguaggio. Le colonne costanti usano scala 1. Media e scala sono apprese solo sul training e
riutilizzate sui nuovi dati. Centroidi, tolleranza e inerzia sono espressi nello
spazio di addestramento, quindi nello spazio standardizzato quando richiesto.
Per ottenere i centroidi nelle coordinate originali, moltiplicare ogni colonna
per la relativa scala e aggiungere la relativa media, disponibili in
`modelInfo(estimator).input`.

Opzioni sconosciute o valori non validi producono un errore. È implementato
l'algoritmo di Lloyd, con distanza euclidea al quadrato e una sola inizializzazione;
non vi è ricerca automatica del miglior risultato tra più partenze. Non è
prevista una distanza configurabile. Il risultato è un ottimo locale, non una
garanzia di ottimo globale.

Un seme esplicito usa un generatore privato e non consuma il generatore della
simulazione. Se manca, viene estratto un solo seme dal generatore del modello;
si può riprodurre quel fit riusando `modelInfo(estimator).options`. La
riproducibilità vale a dati, ordine delle righe, opzioni e implementazione uguali;
non implica identità bit per bit con altre librerie.

A parità di distanza si sceglie il centroide con indice minore. Un gruppo vuoto
conserva il centroide precedente: con osservazioni duplicate possono risultare
meno di k gruppi occupati. Quando si raggiunge il limite di iterazioni, si
restituisce comunque lo stimatore con `converged: false`. L'inerzia viene
ricalcolata rispetto ai centroidi finali. Calcoli non rappresentabili nella
precisione numerica disponibile producono un errore.

## Il valore stimatore

`fit` restituisce un valore dedicato, immutabile anche nei contenuti annidati.
Può passare tra nodi, essere conservato in uno stato e comparire dentro record.
Contiene:

- `type`, `method`, `version`: identità e versione 1 della rappresentazione;
- `input`: numero di variabili e trasformazione degli ingressi;
- `learned`: parametri appresi, per k-means la matrice `centers`;
- `training`: opzioni effettive e diagnostica.

Questi sono i campi della rappresentazione serializzata, non un'API di accesso
diretto nel linguaggio. Usare:

| Funzione | Risultato |
| --- | --- |
| `predict(estimator, X)` | Vettore di indici dei gruppi per le nuove righe |
| `modelParameters(estimator)` | Copia ordinaria del record `{centers: matrice}` |
| `modelInfo(estimator)` | Copia del record con `type`, `method`, `version`, `input`, `options`, `diagnostics` |

`input` include `features` e `preprocessing` (`"none"` o `"standardize"`); quando
serve include anche i vettori `mean` e `scale`. `diagnostics` include `iterations`,
`converged` e `inertia`, somma delle distanze al quadrato ai centroidi più vicini.
Lo stimatore non conserva gli esempi o le loro assegnazioni.

`predict` richiede lo stesso numero **e ordine** di variabili del training.
Il numero viene verificato; l'ordine rimane responsabilità del modello. Anche
un solo punto richiede una matrice, ad esempio `[[1,2]]`; `[]` restituisce `[]`.

La rappresentazione è serializzabile in JSON, ma un record costruito a mano o
riletto con JSON.parse non acquisisce il tipo di stimatore. Non è ancora prevista
un'API di importazione degli stimatori addestrati. I documenti restano nel formato
JSON versione 1: conservano espressioni e dati del modello, e ricostruiscono lo
stimatore eseguendo `fit`. Gli snapshot esportati dal runtime sono descrizioni,
non valori da reintrodurre direttamente in `predict`.

## Record nel linguaggio

Le opzioni e i risultati di ispezione sono record ordinari:

```text
{k: 3, seed: 42}
{nested: {value: 2 + 3}, "description": "example"}.nested.value
```

I campi possono contenere espressioni; i nomi dei campi non creano dipendenze
tra nodi. I nomi sono identificatori oppure stringhe tra virgolette (necessarie
per le parole riservate del linguaggio). Campi duplicati e i nomi `__proto__`,
`prototype`, `constructor` non sono ammessi. Non sono previste assegnazioni ai
campi, chiavi calcolate, sintassi abbreviata o virgole finali.

I nuovi nomi `fit`, `predict`, `modelParameters`, `modelInfo` restano utilizzabili
come nomi di variabile, per conservare i documenti preesistenti. Senza parentesi
si risolve la variabile; con parentesi si chiama la funzione. Una funzione locale
omonima conserva la precedenza sulla funzione integrata.

## Verifica

`node tests/kmeans.test.js` verifica risultati attesi, riproducibilità,
standardizzazione, casi degeneri, validazione, immutabilità, record, dipendenze,
compatibilità dei nomi e passaggio tra nodi/stati nel runtime headless.
La suite è inclusa in `npm run check`.

`npm run test:kmeans:browser` verifica anche editor, grafico e round trip del
sorgente in Firefox headless; richiede Firefox e l’apertura di un socket locale.
