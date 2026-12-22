# loom-compass

Estensione di GNOME Shell: un **radar cross-desktop** dei progetti e delle sessioni [Claude Code](https://claude.com/claude-code) aperte. L'estensione risiede nella top bar, risponde alla domanda *«dove sono?»* su tutti i desktop contemporaneamente ed esegue il focus cross-desktop anche su Wayland.

Fa parte della famiglia **loom**, insieme a [`loom-works-plugin`](https://github.com/lamemind/loom-works-plugin) (il plugin Claude Code che definisce il contratto) e a [`loom-deck`](https://github.com/lamemind/loom-deck) (un deck TUI per progetto). Il cappello che li raccoglie è [`loom-works`](https://github.com/lamemind/loom-works).

## Modello

Nel menu ogni progetto è un **cappello**, e sotto il cappello compaiono le **surface**, cioè i modi di essere presenti nel progetto:

```
🧵 loom-works                    ← cappello (progetto)
  ├─ claude  #1  ⚙️ running      ┐ tracked: stato live, match finestra, click→focus
  ├─ claude  #2  ❓ ask          │
  ├─ deck        ○ open          ┘
  └─ codium      (apri)          ← launch: comando arbitrario @project-root
```

Il cappello mostra **un solo** pallino, calcolato con un **rollup** degli stati figli con priorità `ask > done > running > idle`: un figlio che ti aspetta prevale su tutti gli altri.

## Componenti

| Path | Cosa |
| --- | --- |
| `compass@lamemind/` | l'estensione GNOME (la directory dell'UUID, installabile tramite symlink) |
| `compass@lamemind/extension.js` | **stub-loader** sottile: a ogni `enable()` reimporta `impl.js` con il cache-busting |
| `compass@lamemind/impl.js` | la root del grafo dei moduli: ciclo di vita e stato dell'indicatore, canale di stato, badge e suono, focus di una conversazione e di un progetto, wiring dei fratelli |
| `compass@lamemind/model.js` | i dati: i registri, il registro dei processi vivi, lo stato per sessione, il rollup |
| `compass@lamemind/desktop.js` | le finestre e i processi: match dal titolo al progetto, focus, salto di tab, coalescing, spawn, suono |
| `compass@lamemind/menu.js` | il popup e la voce di progetto: la zona scorrevole, la coda «Impostazioni», la riga del cappello con i bottoni delle surface, i rami espandibili |
| `compass@lamemind/rows.js` | le righe delle conversazioni, vive e pinnate, sotto il cappello: il titolo come bottone, i toggle 🚨 📌, il contatore dei turni headless |
| `compass@lamemind/dialog.js` | il modale sulla conversazione in focus, aperto da una scorciatoia globale |
| `compass@lamemind/notify.js` | i banner in uscita, emessi dall'unica sorgente di compass: «chiede conferma», spawn in attesa, esiti del focus, ripresa fallita |
| `compass@lamemind/usage.js` | il consumo dell'account mostrato nella top bar |
| `compass@lamemind/focus-wait.js` | l'attesa della finestra del progetto (`AwaitProjectFocus`): le attese aperte, la scadenza, l'ascolto del focus |
| `compass@lamemind/dbus.js` | il contratto D-Bus `org.lamemind.Compass`: l'XML e il servizio che inoltra ogni metodo all'indicatore |
| `compass@lamemind/collaudo.js` | il collaudo del focus nella sessione reale, guidato da `$XDG_RUNTIME_DIR/compass-collaudo.json` |
| `compass@lamemind/prefs.js` | la finestra delle impostazioni (GTK4/libadwaita, eseguita fuori dallo shell) |
| `compass@lamemind/reorder.js` | il riordino dei progetti dalla finestra delle impostazioni: il calcolo dei numeri `order`, la riga del file di progetto, la copia in dconf, il commit |
| `compass@lamemind/ptyxis-tab.js` | helper di accessibilità (AT-SPI) che porta in primo piano la tab di una conversazione, in un processo `gjs` separato |
| `compass@lamemind/schemas/` | lo schema GSettings dell'estensione e la sua versione compilata |
| `bin/compass` | bridge CLI: inoltra gli hook di stato di Claude su D-Bus ed esegue `reload` |
| `test/` | i collaudi eseguiti fuori dallo shell, uno per file: `gjs -m test/<nome>.test.js` |

`impl.js` importa i moduli fratelli, e nessun fratello importa `impl.js`; l'intestazione di `impl.js` descrive il grafo e la ragione di ogni casella. `prefs.js`, insieme a `reorder.js` che solo `prefs.js` importa, e `ptyxis-tab.js` vengono eseguiti in un altro processo e restano fuori dal grafo.

**Perché lo stub-loader**: GNOME Shell conserva `extension.js` nella cache del module loader e lo rilegge solo dopo un riavvio dello shell, che su Wayland richiede un **relogin**. Lo stub è un guscio che a ogni `enable()` importa `impl.js` con una query monotona (`?v=…`): poiché l'URL è nuovo, il loader rilegge il file dal disco. Di conseguenza si può iterare sul codice con un `disable && enable`, senza relogin.

## Installazione

```bash
git clone https://github.com/lamemind/loom-compass.git
ln -s "$PWD/loom-compass/compass@lamemind" ~/.local/share/gnome-shell/extensions/compass@lamemind
ln -s "$PWD/loom-compass/bin/compass"      ~/.local/bin/compass
gnome-extensions enable compass@lamemind
```

Il symlink, al posto della copia, mantiene **una sola** fonte di verità: modifichi il repo, esegui `compass reload` e hai finito.

### Hook di stato

Il pallino riceve lo stato dagli hook di Claude Code (`~/.claude/settings.json`), che inviano lo stato della sessione su D-Bus:

```jsonc
{ "hooks": {
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "compass running" }] }],
    "Notification":    [{ "hooks": [{ "type": "command", "command": "compass ask"     }] }],
    "Stop":            [{ "hooks": [{ "type": "command", "command": "compass done"    }] }],
    "SessionEnd":      [{ "hooks": [{ "type": "command", "command": "compass end"     }] }]
}}
```

Lo stato è **indicizzato per `$PTYXIS_PROFILE`**, non per il titolo della finestra: il titolo è gestito da `claude --name` e non può contenere anche lo stato, quindi serve un canale separato. La variabile contiene l'`id` del progetto, non l'UUID di un profilo Ptyxis, e chi apre la tab la antepone al comando `claude` (il bottone 🤖 di compass, `deck-run` nel deck). Una sessione aperta a mano in una tab qualunque invia l'UUID del profilo di default, che nessun progetto dichiara: la sessione non produce né badge né suono, ma la sua riga resta nel menu. Fuori da Ptyxis la variabile non esiste, e l'hook termina in silenzio senza interrompere la sessione.

## Focus di una conversazione

Quando l'utente fa clic sul titolo di una conversazione viva nel menu, in una riga sotto il cappello o in una riga pinnata, compass attiva la **sua tab** Ptyxis nella finestra che la contiene, e poi attiva la finestra. Compass esegue lo stesso focus quando l'utente fa clic su «Vai» nella notifica «chiede conferma». Compass riconosce la tab dal titolo, cioè dal `--name` passato a `claude`, e cambia tab attraverso il bus di accessibilità (AT-SPI, pacchetto `at-spi2-core`) in un processo `gjs` separato (`ptyxis-tab.js`), perché le chiamate AT-SPI sono sincrone e dentro lo shell bloccherebbero il desktop.

Un processo esterno richiede lo stesso focus via D-Bus e riceve l'esito come risposta. È il canale usato dal deck, che su Wayland non può portare in primo piano un'altra finestra:

```bash
gdbus call --session --dest org.lamemind.Compass --object-path /org/lamemind/Compass \
  --method org.lamemind.Compass.FocusSession <sessionId>
```

| Esito | Significato |
| --- | --- |
| `esatta` | la tab era già in primo piano |
| `tab` | la tab è stata cambiata |
| `ambigua` | più tab hanno lo stesso nome: il focus resta sulla finestra, senza salto |
| `assente` | nessuna tab ha quel nome: viene attivata la finestra del progetto |
| `fallita` | il salto non ha raggiunto la tab |
| `errore` | l'helper di accessibilità non ha risposto |
| `nessuna` | non c'è nessuna finestra da mostrare |
| `sconosciuta` | il `sessionId` non è nel registro dei processi vivi |

Per ogni focus compass scrive nel journal dello shell una riga `[Compass] focus <esito> <origine>`, dove l'origine è una fra `riga`, `pinnata`, `vai`, `dbus` e `collaudo`. Compass mostra inoltre in un banner gli esiti diversi dalla tab, tranne per `FocusSession`, che restituisce l'esito nella risposta.

## La finestra in focus è del progetto?

`ProjectFocused` verifica se la finestra in focus è una finestra Ptyxis del progetto, e la riconosce dal titolo come fa il menu (`<emoji> <name>` all'inizio del titolo della tab attiva). Il metodo è di sola lettura: non cambia tab, finestra o desktop.

```bash
gdbus call --session --dest org.lamemind.Compass --object-path /org/lamemind/Compass \
  --method org.lamemind.Compass.ProjectFocused "'<id del progetto>'"
```

| Esito | Significato |
| --- | --- |
| `si` | la finestra in focus è una finestra Ptyxis del progetto |
| `no` | non lo è: un altro progetto, un'altra applicazione o nessuna finestra in focus |
| `ignoto` | il progetto non è nel registry, e compass non sa cosa cercare |

Il deck chiama `ProjectFocused` prima di aprire una tab richiesta da una conversazione, perché Ptyxis apre `--tab` nella propria finestra attiva: quando l'esito è `no`, il deck mette la richiesta in coda invece di aprire la tab nella finestra di un altro progetto. Per ogni chiamata compass scrive nel journal dello shell una riga `[Compass] project-focused <esito> <id>`.

## Aspettare la finestra del progetto

`AwaitProjectFocus` attende che la finestra in focus diventi una finestra Ptyxis del progetto e risponde in quel momento. Il metodo non sposta mai il focus: è l'utente a portare in primo piano la finestra. Il deck chiama `AwaitProjectFocus` per uno spawn messo in coda, e gli passa il testo dell'avviso e la durata della richiesta in secondi.

```bash
gdbus call --session --dest org.lamemind.Compass --object-path /org/lamemind/Compass \
  --method org.lamemind.Compass.AwaitProjectFocus '<id del progetto>' 'spawn in attesa: T219 preflight' 1800
```

| Esito | Quando |
| --- | --- |
| `si` | la finestra in focus è del progetto: la risposta arriva subito, se lo è già, oppure al ritorno del focus |
| `scaduta` | i secondi della scadenza sono trascorsi prima del focus |
| `interrotta` | compass è stato spento o ricaricato durante l'attesa |
| `ignoto` | il progetto non è nel registry |

Durante l'attesa compass mostra una notifica dello spawn in attesa, con l'etichetta del progetto come titolo, l'avviso del deck come corpo e un bottone **«Vai»** che porta in primo piano la finestra del progetto. La notifica resta nel centro notifiche, senza suono, e compass la ritira quando l'attesa si chiude per qualunque motivo (focus ottenuto con il bottone o a mano, scadenza, chiamante scomparso, spegnimento), così non resta un «Vai» per uno spawn che non è più in attesa. Il bottone «Vai» trova una finestra solo se una finestra Ptyxis ha in primo piano una tab del progetto; altrimenti compass lo scrive nel journal e non esegue nessuna azione.

Una finestra diventa del progetto in due modi, e compass li rileva entrambi durante l'attesa: la finestra prende il focus, oppure è già in focus e l'utente passa a una tab del progetto, perché il titolo di una finestra Ptyxis coincide con quello della sua tab attiva. Compass ascolta il focus solo mentre almeno un'attesa è aperta, e segue il chiamante sul bus: se un `gdbus call` termina prima della risposta, la sua attesa viene chiusa. Per ogni attesa compass scrive nel journal una riga all'apertura (`[Compass] await-focus attesa <id> <secondi>s «<avviso>»`) e una alla chiusura (`[Compass] await-focus <esito> <id>`, con `abbandonata` quando il chiamante è scomparso).

## Impostazioni

La voce **Impostazioni**, in fondo al menu e fuori dalla zona scorrevole, apre la finestra delle impostazioni dell'estensione (la stessa aperta da `gnome-extensions prefs compass@lamemind`). La finestra elenca i progetti del registry nell'ordine del menu, e per ciascuno mostra un interruttore e due frecce ↑/↓. Quando l'interruttore è spento, il progetto non ha una riga nel menu; la modifica ha effetto subito, senza reload.

Quando un progetto viene nascosto, compass rimuove **solo la sua riga dal menu**. Il badge nella top bar, il suono, la notifica «Vai» e il modale sulla conversazione in focus trattano il progetto come ogni altro: il badge può quindi mostrare l'emoji di un progetto assente dal menu. Quando tutti i progetti sono nascosti, il menu mostra `— tutti i progetti sono nascosti —` e non `— registry vuoto —`.

### Riordinare i progetti

Le frecce spostano soltanto le righe della finestra: nessun dato viene scritto finché l'utente non preme **Applica**, nell'intestazione del gruppo. Il bottone Applica resta disattivato finché le righe sono nell'ordine salvato. Se l'utente chiude la finestra con spostamenti non applicati, gli spostamenti vengono scartati senza conferma. I progetti nascosti compaiono nella lista e contano come vicini.

L'ordine del menu deriva dal campo `order` del file `.claude/loom-works.json` di ogni progetto; il registry dconf ne conserva una copia, che `refresh.sh` riscrive a partire dal file. Per questo, per ogni progetto che cambia numero, Applica:

1. scrive il nuovo `order` nel file di progetto: modifica solo la cifra della riga `"order": N`, oppure aggiunge quella riga subito dopo la riga `"name"` quando manca. `git diff` mostra una sola riga, e il resto del file resta invariato;
2. scrive la stessa cifra in `/org/lamemind/loom/projects/<id>/order`;
3. esegue il commit del solo file nel repo del progetto, sul ramo corrente: `git commit -- .claude/loom-works.json`, con il messaggio `compass: order <id> → <N>`. Gli altri file in stage restano in stage.

**Compass non pusha.** Il commit resta locale finché non esegui tu il push di quel repo: `git push` pubblicherebbe tutti i commit che il ramo ha in più rispetto al remote, non solo il commit di compass.

Compass rilegge il registry a ogni apertura del menu, quindi il nuovo ordine compare all'apertura successiva, senza reload.

**Quali progetti cambiano numero.** Cambia numero il minor numero possibile di progetti, perché ogni numero cambiato produce un commit in un repo diverso. I numeri vengono calcolati sull'ordine finale delle righe, non sulla sequenza dei clic. Compass mantiene il numero del maggior numero possibile di progetti numerati; gli altri ricevono un intero compreso fra i due vicini oppure, in coda, l'ultimo numero più 10. Esempi:

| Ordine di partenza | Spostamento | Cambia |
| --- | --- | --- |
| loom-works 50, factory 52, money 60 | money fra loom-works e factory | money → 51 |
| 50, 51, 52, 60 | il 52 sopra il 51 | il 51 → 56: un vicino, non il progetto spostato |
| money 60, accollo (senza `order`), cc-host 70 | cc-host sotto accollo | accollo → 65 |

Il progetto che cambia numero può quindi essere un vicino di quello spostato, e in quel caso il commit avviene nel repo del vicino. A parità di costo mantiene il numero il progetto più in alto. I progetti senza `order` che chiudono la lista in ordine alfabetico restano senza `order`; ogni altro progetto senza `order` riceve un numero. Compass rinumera tutti i progetti a passi di 10 solo quando nessun numero può essere mantenuto.

**Quando non si committa.** In due casi il file viene scritto, e file e dconf restano allineati, ma il file non viene committato; il sottotitolo della riga del progetto indica il caso:

| Caso | Perché |
| --- | --- |
| file non versionato | non c'è niente da committare |
| il file ha altre modifiche non committate | `git commit -- <file>` esegue il commit dell'intero file, quindi le altre modifiche entrerebbero nel commit di compass |

**Quando non si scrive niente.** Prima di scrivere, Applica legge e prepara tutti i file. Se Applica trova un file illeggibile, un JSON non valido, un id diverso da quello del registry o un file privo delle righe `"order"` o `"name"` su una riga propria, annulla l'intera applicazione e non scrive nessun file e nessun valore dconf. Le righe restano dove le hai messe, e Applica resta attivo. Se la scrittura in dconf fallisce, Applica ripristina il testo precedente del file di quel progetto e interrompe l'applicazione; dopo un commit fallito Applica non annulla niente. Finché la finestra è aperta, ogni errore compare nel sottotitolo della riga del suo progetto, al posto del percorso; un toast riassume l'esito.

Il codice si trova in `reorder.js`; `gjs -m test/reorder.test.js` collauda il calcolo dei numeri e la modifica della riga.

### Chiavi dconf

Le preferenze sono definite nello schema GSettings dell'estensione, `org.gnome.shell.extensions.compass`, sotto `/org/gnome/shell/extensions/compass/`. Sono preferenze di **questa macchina**: il registry `/org/lamemind/loom/` descrive i progetti e viene scritto da `loom-works init`. Compass scrive nel registry un solo campo, `order`, tramite Applica e sempre insieme al file di progetto da cui `refresh.sh` lo ricopia.

| Chiave | Tipo | Default | Cosa |
| --- | --- | --- | --- |
| `hidden-projects` | `as` | `[]` | id dei progetti nascosti dal menu |
| `open-session-dialog` | `as` | `['<Super>c']` | scorciatoia del modale sulla conversazione in focus |

`hidden-projects` elenca i progetti **nascosti**, non quelli visibili: un progetto registrato in seguito compare nel menu senza altre operazioni. Un id che non è più nel registry resta nella lista senza effetto, e la finestra non lo mostra.

Le chiavi possono essere lette e scritte anche da terminale, e anche in quel caso il menu si aggiorna senza reload:

```bash
dconf read  /org/gnome/shell/extensions/compass/hidden-projects
dconf write /org/gnome/shell/extensions/compass/hidden-projects "['money', 'cc-host']"
dconf reset /org/gnome/shell/extensions/compass/hidden-projects
```

### Il primo avvio della finestra chiede un relogin

GNOME Shell stabilisce se un'estensione ha una finestra di impostazioni **una volta sola**, quando carica l'estensione al login, e lo fa verificando se `prefs.js` è presente sul disco. Un `compass reload` non ripete quel controllo. Su un'installazione aggiornata a questa versione senza relogin, quindi, la voce **Impostazioni** non apre nessuna finestra e il journal dello shell registra `«Impostazioni»: nessuna finestra per compass@lamemind`. Dopo un relogin la voce funziona.

Nel frattempo la finestra si apre chiamando direttamente il servizio che la ospita, che non esegue quel controllo:

```bash
gdbus call --session --dest org.gnome.Shell.Extensions \
  --object-path /org/gnome/Shell/Extensions \
  --method org.gnome.Shell.Extensions.OpenExtensionPrefs compass@lamemind '' '{}'
```

La finestra viene eseguita in un processo separato dallo shell, che termina pochi secondi dopo la chiusura della finestra: una modifica a `prefs.js` diventa visibile alla riapertura successiva, senza `compass reload`.

### Modificare lo schema

Lo schema compilato, `schemas/gschemas.compiled`, è versionato, perché GNOME Shell legge il file compilato e non l'XML. Dopo una modifica a `org.gnome.shell.extensions.compass.gschema.xml`:

```bash
glib-compile-schemas --strict compass@lamemind/schemas/
compass reload
```

L'XML e il file compilato vanno nello stesso commit. Una chiave nuova diventa visibile dopo il `compass reload`, senza relogin.

## Registry — due layer, in coesistenza

L'estensione legge i progetti da **due** sorgenti, in ordine:

| | `projects.json` (legacy) | registry dconf (loom) |
| --- | --- | --- |
| Dove | `compass@lamemind/projects.json` | `/org/lamemind/loom/projects/<id>/` |
| Chi scrive | `compass add` (rimosso da questo repo) | `loom-works init` e `refresh.sh` (loom-works-plugin); anche la finestra delle impostazioni, ma solo `order` |
| Stato | in dismissione | **corrente** |
| Versionato | ❌ ignorato da git (path di lavoro e UUID locali) | — (per macchina) |

`projects.json` **non è nel repo**: contiene path di lavoro e UUID di profili Ptyxis, dati specifici della macchina che non appartengono a un repo pubblico. Il modello del file è `compass@lamemind/projects.example.json`.

Il layer loom è la direzione di sviluppo: l'identità del progetto è definita in un file committabile nel repo del progetto (`.claude/loom-works.json`), a partire dal quale `loom-works init` **registra** il progetto nel registry dconf. Le chiavi di match vengono **derivate** (`{emoji} {name}`, una per surface) e non sono mai scritte a mano in più punti.

### Come compass legge dconf

Compass legge dconf tramite la **CLI `dconf dump /org/lamemind/loom/`** (`model.js`, `dconfDump`), non tramite `DConf.Client`: il typelib GJS di DConf non è installato di default su Fedora Workstation, quindi l'introspezione non è disponibile. La conseguenza pratica è che compass non ha **nessun `.watch()`** e non riceve notifiche live sui cambiamenti. Il registry viene riletto **all'apertura del menu**, e per un indicatore nella top bar questo comportamento è indistinguibile dall'aggiornamento live. Se un giorno il typelib entrerà fra le dipendenze, `DConf.Client` con il segnale `changed` sarà un sostituto diretto che elimina la rilettura.

> ⚠️ `gsettings` **non** funziona su questi path: sono path dconf puri, senza uno schema
> GSettings installato. Servono `dconf` (CLI) o `DConf.Client` (GJS).

## Storia del repo

Fino al 2026-07 il codice si trovava in una sottocartella di un repo privato di configurazione della macchina. La migrazione in questo repo è un **import pulito**, senza riscrittura della history: la storia originale contava poche decine di commit, con messaggi legati a task di quel repo, e conteneva `projects.json` con path e nomi di lavoro reali. Pubblicarla avrebbe comunque richiesto una riscrittura per rimuovere quei dati, e il valore archeologico della storia non giustificava il rischio.

## Licenza

MIT: vedi [LICENSE](LICENSE).
