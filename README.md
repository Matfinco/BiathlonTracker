# Biathlon Tracker

App per smartphone e tablet per registrare i colpi al poligono, conservare le serie sul dispositivo e inviarle a Google Sheets quando torna la connessione.

## Utilizzo sul campo

- **Tablet in orizzontale:** bersaglio a sinistra e una sola colonna di tasti a destra, sempre nello stesso posto: Terra/Piedi, tipo e serie; Storico, Svuota, Blocca e Menu; atleti; vento; colpi della serie; Annulla e Salva. Nessun comando sta sopra il bersaglio.
- **Telefono e tablet in verticale:** in alto Modifica, Storico, Svuota, Blocca e Menu, poi il bersaglio; sotto Terra/Piedi, tipo e serie; vento; atleti; Annulla e Salva. Gli atleti occupano solo le righe che servono, tre per riga: con 3 atleti una riga, oltre 6 l’elenco scorre. Lo spazio rimasto va al bersaglio e poi al vento. Le proporzioni 400 × 440 rimangono costanti ovunque.
- **Telefono in orizzontale:** atleta da un menu a tendina, vento dal comando Vento e comandi nella barra in basso.
- In piedi il bersaglio è tutto nero; a terra è nera solo la zona interna, l’unica valida.
- **Atleti sul tablet:** tre colonne e quattro righe, in ordine alfabetico, lo stesso ordine di tutti gli altri elenchi. Ogni atleta mantiene pagina e posto finché non cambiano gli atleti in sessione. Da 6 atleti in su l’ultima riga ha pagina precedente, “Tutti” (elenco completo a scorrimento, diviso per pagine) e pagina successiva. Sugli schermi più bassi le righe di atleti diventano tre o due.
- **Menu → Atleti:** toccare un nome lo mette o lo toglie dalla sessione in corso, senza iniziarne una nuova.
- **Meno tocchi:** con la serie completa basta toccare un atleta per salvarla e passare a lui. Serie incomplete e correzioni non vengono mai salvate da sole. Sul tablet in orizzontale “Riapri ultima” riapre la serie appena salvata.
- Atleta, Terra/Piedi, tipo di allenamento e numero della serie sempre visibili. Cambiare allenamento o Terra/Piedi sposta la serie in corso con tutti i colpi e il vento; i centri sono ricalcolati per la nuova posizione. Il numero segue il progressivo della destinazione, separato per sessione, atleta, allenamento e posizione, e avanza solo al salvataggio. Le serie in corso di atleti diversi restano separate.
- Se riapri l’app dopo più di 4 ore dall’ultimo colpo o salvataggio, chiede se continuare la sessione precedente o iniziarne una nuova (con gli atleti della volta scorsa già spuntati).
- Se nella destinazione esiste già una vecchia serie incompleta, l’app propone di salvarla prima dello spostamento. Annullare lascia entrambe le serie come sono. Le correzioni dello storico sostituiscono l’originale soltanto quando vengono salvate, anche dopo un cambio di allenamento o posizione.
- Tipi di allenamento: Azzeramento, Tiro da fermo, i1-i2, i3, i4, i5, Gara, Altro. Le serie e le bozze precedenti mantengono la categoria originale e restano modificabili; le nuove scelte usano le categorie aggiornate.
- Cinque colpi iniziali; limite modificabile da **1 a 50** in **Menu → Impostazioni**. Abbassarlo non elimina colpi già presenti.
- Tocco veloce per inserire, anche sopra un colpo precedente. Tenendo premuto un colpo per circa mezzo secondo lo si solleva e lo si trascina, con una croce che ne mostra la posizione. In alternativa si sceglie il numero: sul tablet dalla riga dei colpi, sul telefono da “Modifica”, dove c’è anche la vista ingrandita. “Annulla colpo” rimuove l’ultimo.
- Interfaccia chiara da esterno: un solo font, tre misure di testo, selezione a colore pieno con testo invertito. Marcatori colorati con forme diverse o bianco/nero. Comandi di almeno 56 pixel; gli atleti almeno 48 sui tablet più bassi.
- Storico di tutte le sessioni, bozze da riprendere, riepilogo locale, backup JSON e ripristino. Aprire una correzione conserva la serie originale fino al nuovo salvataggio.
- Blocco dei comandi per trasporto/pulizia e mantenimento opzionale dello schermo acceso, dove il browser lo consente.
- Vento in gradi: si trascina la bandierina lungo una scala graduata, da 0° (pendente) a 90° (tesa), a passi di 5°; a 0° il vento è calmo. Rosa e scala sono sempre visibili; solo sul telefono in orizzontale si aprono dal comando Vento. Le serie registrate con i vecchi livelli 0–5 restano leggibili alle inclinazioni disegnate allora: 0°, 15°, 30°, 45°, 65° e 90°.

Aprire almeno una volta l’app con connessione e attendere nel Menu la conferma **“App pronta per la riapertura senza connessione”**. Poi provare la riapertura in modalità aereo. Il salvataggio locale funziona indipendentemente dalla sincronizzazione.

All’apertura l’app controlla gli aggiornamenti e attiva automaticamente una nuova versione pronta prima di rendere disponibili i comandi. Il controllo iniziale dura al massimo circa tre secondi; se l’aggiornamento termina più tardi, resta disponibile nel Menu e non interrompe il lavoro. In assenza di rete viene usata la versione già installata. Prima della riapertura vengono attese le scritture locali; un collegamento personale ancora da confermare viene conservato temporaneamente per riproporlo dopo l’aggiornamento. Per installare questa nuova gestione su una vecchia versione può servire un ultimo aggiornamento manuale.

## Statistiche

**Menu → Statistiche e bersagli** apre `stats.html`, pensata in orizzontale per tablet e computer. Mostra i colpi sui bersagli Terra e Piedi, la percentuale, il punto medio (disco giallo con croce, scarto in mm) e la percentuale per numero di colpo.

- Filtri: periodo, giornata, atleti, chi ha registrato la serie, tipo di allenamento, numero serie, numero colpo, esito e vento.
- Vista a colpi, colorati per esito, atleta, numero serie o vento, oppure **heatmap**: più è chiara, più colpi sono finiti in quel punto. Ogni bersaglio ha la propria scala.
- Tocco su un colpo: dettaglio della serie, colpi numerati e opzione per mostrare solo quella serie.
- Confronto tra due periodi: A (cerchi blu) e B (quadrati arancioni), con percentuali, colpi e punti medi su righe separate. Con la heatmap i due periodi sono affiancati, A a sinistra e B a destra.
- Vento: filtro da/a in gradi. Il dettaglio distingue i gradi registrati da quelli ricavati da un vecchio livello.

I dati sono quelli di tutti gli allenatori: con un accesso verificato (allenatore o amministratore) la pagina scarica dal foglio solo le righe nuove e le conserva in `BiathlonArchiveDB`, quindi funziona anche offline. Le serie del dispositivo non ancora inviate sono incluse. Se il tab dei colpi viene riordinato a mano il download riparte da capo automaticamente. Senza un accesso verificato il download è bloccato dal server.

Su iPhone e iPad usare l’icona sulla schermata Home: Safari cancella dati e accessi dei siti non visitati da 7 giorni, e i collegamenti aperti da messaggi o email finiscono in Safari, non nell’app. Per attivare un accesso nell’app incollare il collegamento in **Menu → Il mio accesso**.

## Accesso degli atleti

Ogni allenatore apre **Menu → Accessi atleti**, crea il link personale di un atleta e glielo manda. Nello stesso elenco vede l’ultimo accesso e può revocare il link; per sostituirlo lo revoca e ne crea uno nuovo. Le serie restano in ogni caso.

- L’atleta apre il link e conferma: il dispositivo resta legato al suo nome, senza password. All’avvio trova le sue statistiche, le stesse dell’allenatore senza la scelta dell’atleta.
- **Registra** apre il bersaglio con gli stessi comandi dell’allenatore, vento compreso. Le serie sono firmate “Nome Cognome (atleta)”, così restano distinte da quelle di un allenatore con lo stesso nome. Gli allenatori le vedono e possono filtrarle con **Registrate da**.
- Lo script Google invia e accetta soltanto le serie di quell’atleta. La sua chiave non apre anagrafica, dati degli altri o gestione.
- Il link non si attiva su un dispositivo che ha già un accesso allenatore o serie registrate. Per provarlo usare una finestra privata.
- Chi viene tolto da `Anagrafica` perde l’accesso. Ciò che è già stato scaricato sul dispositivo dell’atleta vi rimane anche dopo una revoca.

## Pubblicazione e accesso degli allenatori

L’indirizzo del deployment, le firme e le chiavi **non sono inclusi nel codice pubblico**. Si configurano manualmente su ciascun dispositivo.

Prima di pubblicare il frontend, aggiornare lo script Google seguendo [la procedura di deployment](docs/GOOGLE_APPS_SCRIPT.md). Il vecchio script non verifica le chiavi personali e non supporta il nuovo protocollo: la nuova app segnalerà la necessità di aggiornamento e conserverà le operazioni non confermate.

Nel progetto Google eseguire `configuraBiathlon` dopo aver aggiornato il deployment: configura il foglio e mostra il collegamento amministratore. Se il rilevamento dell’indirizzo non riesce, incollare l’URL `/exec` del deployment esistente nella finestra che compare nel foglio; `scegliServizioBiathlon` permette di selezionarlo esplicitamente. Dall’app l’amministratore può poi aggiungere, visualizzare, condividere, rigenerare e revocare gli accessi degli allenatori. Il collegamento personale configura il dispositivo e scarica l’anagrafica dopo la conferma dell’allenatore.

Ogni allenatore riceve una chiave personale associata alla propria firma. Lo script rifiuta chiavi assenti o revocate, firme diverse da quella autorizzata e cancellazioni di serie di altri allenatori. L’app può raccogliere bozze offline; soltanto credenziali valide consentono lettura dell’anagrafica e scrittura sul foglio.

Il menu è diviso in tre gruppi. **Allenamento**: Nuova sessione, Atleti, Riepilogo, Statistiche. **Account**: chi è collegato, Sincronizza adesso, Gestisci allenatori (solo amministratori) e **Il mio accesso**, dove si incolla il collegamento personale e, in una sezione richiudibile, c’è la configurazione manuale. **Dispositivo**: schermo sempre acceso e **Impostazioni** (colpi per serie, colore dei colpi, backup, reset). L’amministratore ha tutto quello che ha un allenatore, più la gestione degli allenatori: alla prima apertura sceglie il suo nome (o lo aggiunge) in **Chi sei?** e non serve altro. Il comando **Verifica accesso e destinazione Google** controlla il servizio senza inviare colpi. Sono riconosciuti i tab `Database_Colpi` e `Database`, con precedenza all’eventuale nome impostato in `BIATHLON_DATABASE_SHEET`.

All’avvio gli atleti sono letti dall’archivio locale, conservato per l’uso offline. Il solo link pubblico, aperto in un browser nuovo, non scarica l’anagrafica e non abilita invii. La protezione richiede che anche il deployment Google esegua il codice aggiornato.

GitHub Pages può continuare a pubblicare dalla radice del ramo `main`: non è necessaria una compilazione. Dopo il push verificare il risultato dell’eventuale pubblicazione GitHub Pages e aprire la pagina con rete disponibile prima dell’uso offline.

## Dati e compatibilità

Al primo avvio viene aggiornato `BiathlonTrackerDB` alla versione 2. Lo stato precedente da IndexedDB o `localStorage` viene migrato senza rimuovere l’originale; una copia grezza viene conservata come `legacy_backup_v5`. Le serie e la coda diventano record separati. Gli errori di caricamento aprono un percorso di recupero invece di sostituire i dati con un atleta di prova.

Le scritture vengono confermate alla conclusione della transazione. Le modifiche tra schede sono serializzate e le bozze hanno una versione per impedire operazioni su un contesto ormai cambiato. Ogni colpo viene conservato in coordinate normalizzate a piena precisione; interfaccia, esportazione e server applicano le stesse soglie.

Il backup ordinario omette la chiave personale: va reinserita dopo il ripristino. Conservare un backup prima di importazioni o reset. Il reset cancella i dati del dispositivo e non elimina il foglio Google. Una vecchia versione dell’app non può leggere il nuovo formato: dopo la migrazione usare la versione aggiornata e i suoi strumenti di esportazione.

## Organizzazione

- `index.html`, `styles/app.css`: interfaccia e layout touch.
- `src/domain.js`: regole del tiro, bozze, sessioni, anagrafica e migrazione.
- `src/storage.js`: transazioni IndexedDB, recupero e notifiche tra schede.
- `src/sync.js`: unico motore di invio, timeout, tentativi successivi e conferme per operazione.
- `src/app.js`: interazioni dell’interfaccia.
- `src/wind.js`: bandierina, scala del vento e righello dei filtri, condivisi con le statistiche.
- `src/updates.js`: controllo degli aggiornamenti all’avvio e attivazione prima dell’uso.
- `sw.js`, `manifest.webmanifest`, `icons/`: caricamento offline e installazione.
- `backend/Code.gs`: script Google Apps Script, versionato insieme all’app.

## Verifiche

Su un sistema Linux con Python 3 e `libjavascriptcoregtk-4.1`:

```sh
python3 tests/run.py
```

La suite esegue il JavaScript reale con simulazioni del DOM, delle transazioni, della rete, del service worker e di Google Sheets. Verifica regressioni della logica e dei flussi, compilazione degli script, riferimenti HTML e completezza degli asset offline. Non sostituisce un browser reale né una prova sul foglio di produzione.

La [verifica sui dispositivi](docs/DEVICE_CHECKS.md) copre sole, guanti, riapertura offline, rotazione e test di integrazione Google. In questo ambiente i vincoli su socket e avvio del browser impediscono quella verifica completa.
