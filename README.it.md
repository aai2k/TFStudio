<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)"
          srcset="assets/banner-on-dark.png">
  <img width="320" alt="TFStudio"
       src="assets/banner-on-light.png" />
</picture>

**Software open source per progettare, analizzare e ottimizzare rivestimenti ottici a film sottile.**

[![Licenza MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Ultima versione](https://img.shields.io/github/v/release/aai2k/TFStudio?label=release)](https://github.com/aai2k/TFStudio/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/aai2k/TFStudio/total?label=downloads&color=informational)](https://github.com/aai2k/TFStudio/releases)
![Platform](https://img.shields.io/badge/platform-Windows%20x64%20%7C%20Linux%20x64%20%7C%20macOS-2ea44f)
[![Copertura dei test](https://codecov.io/gh/aai2k/TFStudio/branch/main/graph/badge.svg)](https://codecov.io/gh/aai2k/TFStudio)
[![Maintainability](https://qlty.sh/gh/aai2k/projects/TFStudio/maintainability.svg)](https://qlty.sh/gh/aai2k/projects/TFStudio)
[![TFStudio DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.21196149.svg)](https://doi.org/10.5281/zenodo.21196149)

**[Sito web](https://tfstudio.xyz)** · **[Tutorial](https://tfstudio.xyz/blog)** · **[Demo online](https://tfstudio.xyz/demo/)** · **[Documentazione](https://docs.tfstudio.xyz)** · **[API](https://docs.tfstudio.xyz/automation/api-reference/)** · **[Download](https://github.com/aai2k/TFStudio/releases)** · **[Roadmap](./ROADMAP.md)**

[English](./README.md) · [简体中文](./README.zh-CN.md) · **Italiano**

</div>

> **TFStudio 2.2.0 è la prima versione basata su Rust e Tauri.** La [2.1.0](https://github.com/aai2k/TFStudio/releases/tag/2.1.0) è l'ultima versione Electron, con il codice sorgente nel ramo [`js-legacy`](https://github.com/aai2k/TFStudio/tree/js-legacy).

![Finestra principale di TFStudio](assets/screenshot-it.png)

## Che cos'è TFStudio?

TFStudio è un'applicazione desktop per progettare e analizzare **rivestimenti ottici a film sottile**: trattamenti antiriflesso, specchi, divisori di fascio, filtri passa-banda e filtri a fronte, e altro ancora. Offre un motore ottico, algoritmi di affinamento e di sintesi e un insieme di strumenti di analisi, in un'interfaccia a più finestre agganciabili.

Questa edizione usa un motore ottico Rust e un'interfaccia React e TypeScript ospitata da Tauri. Prima di passare dall'edizione Electron, salva e crea una copia dei design e dei cataloghi dei materiali.

> ⚠️ **Stato:** TFStudio è un software sviluppato in modo indipendente. Verifica sempre i design critici con i tuoi calcoli e le tue misure prima di destinarli a un ciclo di deposizione di produzione.

## Funzionalità principali

**Progettazione e valutazione**
- Metodo delle matrici di trasferimento (TMM) per mezzi assorbenti e dispersivi, con polarizzazioni s e p
- Modellazione del sistema completo: rivestimento anteriore, substrato (con assorbimento) e rivestimento posteriore, comprese le riflessioni multiple incoerenti nel substrato
- Progettazione del rivestimento anteriore, di quello posteriore o di entrambi insieme, con il posteriore che può restare la copia speculare dell'anteriore; ogni finestra valuta un solo lato oppure il pezzo intero
- Media su un cono di illuminazione convergente o divergente, con intensità uniforme, lambertiana o tabulata
- Spettri di riflettanza / trasmittanza / assorbimento in percentuale, decibel o densità ottica, colore, valori integrali
- Editor del design con rappresentazioni simultanee dello spessore: fisico, ottico, in quarti d'onda e in onde intere
- **Formula dello stack:** costruisce un intero stack da una formula come `(HL)^4 H`
- **Specifica:** i requisiti del design come verifiche conforme / non conforme in tempo reale, trasformati in righe della funzione di merito con un solo pulsante e usati come criterio di conformità nell'analisi Monte Carlo della resa
- **Libreria dei rivestimenti:** rivestimenti conservati come stack riutilizzabili con il loro substrato, mezzo incidente, banda e angolo, con i design di partenza predefiniti accanto ai tuoi, da applicare a uno dei due lati di un design

**Ottimizzazione e sintesi**
- Metodi di affinamento: QP sequenziale (SQP) con limiti, minimi quadrati smorzati (Levenberg-Marquardt), gradiente coniugato, Newton, Newton con regione di fiducia, Newton-CG, DLS multi-start, evoluzione differenziale e ricottura simulata. Si possono provare tutti i metodi in sequenza e conservare il risultato migliore. I metodi a gradiente usano le derivate analitiche quando disponibili.
- Ottimizzazione **Needle** e sintesi per **evoluzione graduale** (inserimento automatico degli strati partendo da zero)
- Ottimizzazione strutturale sul numero stesso degli strati
- Affinamento e sintesi in più ambienti, con sostituzioni dei materiali e variazioni di temperatura
- **Procedura guidata per la progettazione di filtri:** prototipi Fabry-Perot a più cavità, passa-banda e notch (DWDM, LWDM), costruiti in pochi passi guidati, a incidenza normale o obliqua
- **Filtro a fronte:** trova un filtro a fronte non polarizzante, i cui fronti s e p coincidono all'angolo di incidenza
- Funzione di merito flessibile: target spettrali, rampe, medie sulla banda, operandi del caso peggiore, vincoli di spessore, e un passo di ricerca per riga fino a 0,001 nm per picchi e bande passanti strette
- Fit su uno spettro misurato importato, come una riga in più nella funzione di merito
- **Variatore:** cursori sullo spessore di ogni strato e sul substrato, seguiti da ogni finestra aperta, e su n e k di ogni materiale
- **Pulizia del design:** unisce gli strati adiacenti dello stesso materiale e rimuove quelli molto sottili, poi, se richiesto, esegue di nuovo l'affinamento
- Il motore a matrici di trasferimento dell'app desktop usa Rust. La sintesi può valutare candidati indipendenti su più thread.

![Un target antiriflesso a banda larga impostato nella Procedura guidata per la funzione di merito, poi l'Evoluzione graduale che costruisce un rivestimento di 8 strati partendo da un substrato nudo](https://raw.githubusercontent.com/aai2k/TFStudio/7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9/assets/gradual-evolution-bbar-it.gif)

![Un target di trasmittanza del 50 % disegnato sul grafico, poi l'Affinamento che porta sul target uno stack di 8 strati](assets/draw-target-refine-it.gif)

**Finestre di analisi**
- Valutazione ottica, mappe lunghezza d'onda / angolo, diagrammi di ammettenza, profili del campo elettrico, ritardo di gruppo / GDD, dispersione in un materiale massivo, parametri ellissometrici, valutazione del colore, profilo dell'indice di rifrazione, diagramma degli spessori degli strati
- **Motore dei grafici:** grafici personalizzati a più curve, oppure una grandezza qualsiasi mappata su due variabili in scansione come mappa di calore o superficie 3D
- **Analisi dell'impulso:** un impulso gaussiano, sech² o supergaussiano, oppure uno spettro misurato con la sua fase, riflesso dal rivestimento o trasmesso attraverso di esso per un numero qualsiasi di rimbalzi, confrontato con l'impulso limitato in trasformata dello stesso spettro, con durata in uscita, picco, ritardo e GDD residuo
- Analisi di tolleranza e di produzione: analisi degli errori Monte Carlo, sensibilità degli strati, disomogeneità, rugosità / scattering, deviazioni sistematiche
- **Stress:** lo stress di ogni film con la sua componente termica, la curvatura che lascia nel substrato e quanto lo stack è vicino alla formazione di cricche o alla delaminazione, a partire dalle costanti meccaniche memorizzate in ciascun materiale; un operando `STR` della funzione di merito bilancia la forza dei film per ottenere un pezzo piano

<details>
<summary>Esempio di mappa angolare</summary>

![Uno specchio a quarto d'onda scritto nella Formula dello stack, poi la sua riflettanza in funzione della lunghezza d'onda e dell'angolo di incidenza come superficie 3D](https://raw.githubusercontent.com/aai2k/TFStudio/7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9/assets/mirror-angle-map-it.gif)

</details>

**Materiali**
- Libreria predefinita: vetri Sellmeier trascritti dalle pubblicazioni originali e dalla scheda tecnica Schott, e film e metalli tabulati generati dal database [refractiveindex.info](https://refractiveindex.info) (CC0)
- Dispersione: le formule di Zemax, le formule generali di Sellmeier e di Cauchy, le forme Schott, Hartmann e Drude di OptiLayer, le formule di refractiveindex.info e n,k tabulati; indice complesso con convenzioni esplicite
- Importazione di cataloghi di materiali da file Zemax AGF, TFCalc, Essential Macleod e OptiLayer, e un catalogo dei materiali RefractiveIndex.info integrato nell'app
- Include il catalogo dei vetri Schott, i cataloghi dei materiali per rivestimenti e substrati e una copia offline del database refractiveindex.info, così il catalogo RefractiveIndex.info funziona anche senza connessione

![RefractiveIndex.info, catalogo dei materiali](assets/screenshot-it-material.png)

**Dati misurati**
- Importazione di spettri R / T / A misurati e dei Ψ e Δ ellissometrici, sovrapposti alle curve calcolate
- Legge file di testo delimitato in qualsiasi formato comune (tra cui i file esportati da PerkinElmer, Shimadzu, Cary e Filmetrics), JCAMP-DX e i file esportati dagli ellissometri Woollam e Accurion
- **Editor di curve:** digitare, incollare o correggere i punti di una curva prima di applicarla
- **Caratterizzazione n,k:** ricava indice, coefficiente di estinzione e spessore di un film da una trasmittanza e una riflettanza misurate, oppure da una coppia Ψ e Δ, e salva il risultato come materiale
- Fit di un design su Ψ e Δ misurati: la curva diventa target della funzione di merito per l'affinamento
- Esportazione delle curve misurate o calcolate in nm, µm o numero d'onda, come frazione o come percentuale

**Produzione**
- Simulazione della deposizione e del monitoraggio (monitoraggio ottico a banda larga e monocromatico)
- Foglio di monitoraggio: lunghezza d'onda di monitoraggio per ogni strato e assegnazione ai vetrini testimone, con la segnalazione, prima del ciclo, degli strati che non si possono terminare con precisione sufficiente
- Esporta processo
- Scambio di rivestimenti con i software di progettazione ottica, in entrambe le direzioni: `COATING.DAT` di Zemax OpticStudio e MULTILAYER di CODE V (`.seq` / `.mul`)
- Importazione di design da TFCalc (`.tfd`), Essential Macleod (`.dds`) e OptiLayer (`.dsg`), con i materiali abbinati ai tuoi cataloghi
- **Report:** un documento costruito a blocchi su uno o più design, salvato come PDF o come un unico file HTML

**Script, Python e assistenti IA**
- La **[Console script](https://docs.tfstudio.xyz/automation/script-console/)** esegue JavaScript o Python sul design aperto. JavaScript usa la WebView di sistema e supporta un sottoinsieme delle API di Node.js. Python usa un'installazione locale, dalla versione 3.8 in poi.
- **Pacchetto Python:** costruisci, valuta, affina e sintetizza design dai tuoi programmi Python, da soli o sul design aperto in TFStudio
- **Assistenti IA:** avviato con `--mcp`, TFStudio permette a un assistente come Claude di aprire, costruire, valutare, affinare, sintetizzare e salvare design; avviato con `--mcp --live`, dopo un clic su **Interattivo** lavora sul design aperto, e ogni modifica è un passo che Ctrl+Z annulla
- L'API dà gli stessi numeri delle finestre per la maggior parte delle finestre di analisi, le verifiche della specifica e la resa, le tolleranze, il foglio di monitoraggio, i dati misurati e lo scambio di rivestimenti: vedi il [riferimento dell'API](https://docs.tfstudio.xyz/automation/api-reference/), la [pagina Python](https://docs.tfstudio.xyz/automation/python/) e gli [assistenti IA](https://docs.tfstudio.xyz/automation/ai-agents/)

**Piattaforma**
- Applicazione desktop con Tauri, React e TypeScript
- Barra multifunzione a schede con una casella di ricerca che trova qualsiasi strumento per nome
- Le finestre si agganciano tra loro, oppure il layout si stacca su un secondo monitor
- Interfaccia in inglese, russo, cinese e italiano

## Base scientifica

Il riferimento principale per i modelli ottici e i metodi di progettazione di TFStudio è *Thin-Film Optical Filters* (5ª ed.) di H. A. Macleod.

- **Sintesi needle numerica:** Sullivan & Dobrowolski, *Appl. Opt.* **35**, 5484 (1996); Tikhonravov et al., *Appl. Opt.* **35**, 5493 (1996)
- **Evoluzione graduale:** Tikhonravov et al. (2007)
- Per la dispersione nei multistrati, vedi Birge e Kärtner, *Appl. Opt.* **45**, 1478 (2006).
- **Stress dei film, curvatura del substrato e criteri di cedimento:** Klokholm, *IBM J. Res. Dev.* **31**, 585 (1987); Suhir, *J. Appl. Phys.* **88**, 2363 (2000); Klein, *J. Appl. Phys.* **88**, 5487 (2000) e *Opt. Eng.* **40**, 1115 (2001)

TFStudio usa il crate Rust `tmmcore` per i calcoli ottici dei film sottili. [`tmmcore` su crates.io](https://crates.io/crates/tmmcore)

## Piattaforme e download

Scarica TFStudio dalla pagina [**Releases**](https://github.com/aai2k/TFStudio/releases).

Se aggiorni dalla versione 2.1.0, salva i progetti aperti prima di chiudere l’app. La nuova versione apre i file salvati. Le modifiche non salvate sono disponibili solo nella sessione della versione 2.1.0.

### Windows x64

Richiede Windows 10 o una versione successiva e Microsoft Edge WebView2.

- **Installer:** avvia `*-setup.exe`.
- **Portabile:** avvia `TFStudio-*-Portable.exe` da una cartella scrivibile. Per aggiornare una copia portabile, metti il nuovo eseguibile accanto alla cartella `AppData` esistente per mantenere le impostazioni.
- **Windows 7 e 8.1:** usa l'installer o l'eseguibile portabile Win7 di [TFStudio 2.1.0](https://github.com/aai2k/TFStudio/releases/tag/2.1.0).

### Linux x64

**Pacchetto Debian** per Ubuntu 24.04. Installalo e avvia TFStudio dal menu delle applicazioni.

```bash
sudo apt install ./TFStudio_*_amd64.deb
```

<details>
<summary>Avviare l’AppImage</summary>

Scarica il file `.AppImage` da [GitHub Releases](https://github.com/aai2k/TFStudio/releases/latest) e avvialo dalla cartella dei download.

```bash
chmod +x TFStudio_*_amd64.AppImage
./TFStudio_*_amd64.AppImage
```

</details>

<details>
<summary>Installare il pacchetto Flatpak</summary>

Apri il [file di installazione Flatpak](https://aai2k.github.io/tfstudio-flatpak/tfstudio.flatpakref) per ricevere gli aggiornamenti tramite il gestore software oppure installa il file `.flatpak` da GitHub Releases.

```bash
flatpak install --user ./TFStudio-*-x86_64.flatpak
flatpak run xyz.tfstudio.TFStudio
```

</details>

Su Linux senza ambiente grafico, usa Xvfb per eseguire gli script che generano immagini dell’aspetto o elencano i rivestimenti predefiniti, ad esempio `xvfb-run -a python3 render.py`. Gli altri calcoli tramite API funzionano anche senza display.

### macOS

Il supporto per macOS è sperimentale. L’esecuzione degli script e la simulazione dell’aspetto tramite WebView non sono state provate su Mac. Se hai problemi, [apri una segnalazione](https://github.com/aai2k/TFStudio/issues).

La [demo online](https://tfstudio.xyz/demo/) offre design di esempio modificabili e calcola gli spettri.

## Compilazione dai sorgenti

Installa Git, Rust tramite [rustup](https://rustup.rs/) e [Node.js](https://nodejs.org/en/download) con npm. Per i test usiamo Rust 1.100.0 e Node.js 24.18.0. L’applicazione installata e la sua console JavaScript funzionano senza Node.js.

- **Windows x64.** Installa Visual Studio C++ Build Tools, un SDK di Windows e WebView2.
- **Linux x64.** Installa WebKitGTK 4.1 e gli strumenti di compilazione per [Ubuntu, Arch Linux o CachyOS](./CONTRIBUTING.md#linux-x64). Per le altre distribuzioni, consulta i [prerequisiti di Tauri per Linux](https://v2.tauri.app/start/prerequisites/#linux).
- **macOS.** Installa gli [strumenti da riga di comando di Xcode](https://v2.tauri.app/start/prerequisites/#macos).

Clona il repository e avvia TFStudio in modalità di sviluppo.

```bash
git clone https://github.com/aai2k/TFStudio.git
cd TFStudio
npm --prefix app ci
npm --prefix app run tauri dev
```

<details>
<summary>Creare un eseguibile release</summary>

```bash
npm --prefix app ci
npm --prefix docs-site ci
npm --prefix app run tauri build -- --no-bundle -- --locked
```

In `target/release/` trovi `TFStudio.exe` su Windows, `tfstudio` su Linux o `TFStudio` su macOS. Per creare i programmi di installazione e i pacchetti, consulta la [guida per contribuire](./CONTRIBUTING.md#building-packages).

</details>

La documentazione è su [docs.tfstudio.xyz](https://docs.tfstudio.xyz). I sorgenti sono in [`docs-site/`](./docs-site).

## Come citare TFStudio

Se TFStudio ha contribuito al tuo lavoro, citalo con il [DOI del progetto](https://doi.org/10.5281/zenodo.21196149), valido per tutte le versioni. Le informazioni per la citazione sono in [`CITATION.cff`](./CITATION.cff).

## Contribuire

Issue e pull request sono benvenute. Poiché TFStudio è uno strumento scientifico, i contributi al motore ottico devono rispettare uno standard di correttezza fisica (cita le fonti, valida rispetto a un riferimento, aggiungi un test). Leggi [**CONTRIBUTING.md**](./CONTRIBUTING.md) prima di aprire una pull request.

[Sostieni TFStudio](https://tfstudio.xyz/support/) con una donazione volontaria.

## Licenza

Licenza [MIT](./LICENSE). © 2026 Andrey Achapovsky.

Il simulatore di aspetto importa i file STEP con **occt-import-js** (GNU LGPL 2.1) e **Open CASCADE Technology** (GNU LGPL 2.1 con l’eccezione Open CASCADE). L’[avviso incluso con l’importatore STEP](./app/src/features/coatingAppearance/cadNotices.txt) riporta la licenza, l’eccezione e le revisioni dei sorgenti.

## Autore

**Andrey Achapovsky:** [ORCID 0009-0005-1497-6279](https://orcid.org/0009-0005-1497-6279)

## Ringraziamenti

- Grazie a [@imyu37](https://github.com/imyu37) e [@anupamme](https://github.com/anupamme) per i contributi alla versione JavaScript. [Cronologia dei commit JavaScript](https://github.com/aai2k/TFStudio/commits/js-legacy/).
- Dati dei materiali ricavati dal database [refractiveindex.info](https://refractiveindex.info) (CC0, pubblico dominio).
- Sviluppato con [Tauri](https://tauri.app/), [React](https://react.dev/), [Apache ECharts](https://echarts.apache.org/) e [KaTeX](https://katex.org/).
