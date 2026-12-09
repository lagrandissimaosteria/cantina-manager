// ─── CONSTANTS ───────────────────────────────────────────────────────────────
// Password stored as SHA-256 hash. Default: "cantina2024"
// Per cambiare password: in console > sha256("nuova") e aggiorna PASSWORD_HASH
// M5 NOTE: SHA-256 senza salt è sufficiente per una singola installazione privata
// locale/Supabase. Per deployment multi-utente o pubblico, sostituire con
// Argon2/bcrypt via backend (Supabase Edge Function) e non esporre il hash nel JS.
const PASSWORD_HASH = "4308b16b088ef46766393f253ec3d48d96dfc04e80712cc0c55f0491c848fbad";

// ─── CONFIG — progetto Palinurobar (istanza dedicata, nessun legame con altri locali) ──
// Identità e partizione dati sono di Palinurobar. L'host HTML può ancora fornire
// `window.CM_CONFIG = {...}` PRIMA di caricare manager.js per override puntuali.
const CONFIG = (() => {
  const D = {
    dbUser:     "palinurobar",             // partizione dati (user_id su tutte le tabelle) — isolata
    nomeLocale: "Palinurobar",             // header stampe/email/PDF
    skuPrefix:  "PB-",                     // prefisso codice referenza
    lsPrefix:   "cm_",                     // namespace localStorage (origine dedicata)
    theme:      "amber",                   // accent token (le CSS var vivono nell'host HTML)
    trasferimenti: false,                  // feature Spedisci/Ricevi via manifesto (Osteria ↔ Portland)
    // ── SERVIZIO AL BANCO ──────────────────────────────────────────────────
    // Importo fisso applicato a ogni bottiglia stappata e consumata in loco.
    // È un ricavo da SOMMINISTRAZIONE separato dal prezzo del vino: viene
    // tracciato a parte per poterlo scorporare in contabilità.
    servizioBottiglia: 6,                  // € a bottiglia (0 = disattivato, es. Osteria)
    servizioDal:       "2026-07-01",       // decorrenza: gli scarichi precedenti NON lo applicano
    servizioIva:       10,                 // aliquota IVA del servizio (%)
    ivaSomministrazione: 10,               // aliquota IVA sui ricavi vino somministrato (%)
    // ── CALENDARIO DI APERTURA ─────────────────────────────────────────────
    // Serve per rapportare i numeri ai SERVIZI reali e non ai giorni di
    // calendario: un mese con 26 aperture non è confrontabile con uno da 22.
    // giorniApertura: 0=domenica … 6=sabato. Palinurobar: lunedì–sabato.
    // serviziGiorno: override per i giorni con doppio servizio (default 1).
    // (Osteria Lagrandissima: giorniApertura [2,3,4,5,6,0], serviziGiorno {6:2})
    giorniApertura: [1,2,3,4,5,6],
    serviziGiorno:  {},
    // Dati di fatturazione cablati nell'host HTML: fondo indelebile su cui si
    // appoggiano localStorage e cloud. Un campo vuoto (storage azzerato, riga
    // cm_locale assente o parziale) NON li sovrascrive più.
    localeDefault:  {},
    // Accesso con account personali (Supabase Auth email+password) al posto
    // della password condivisa. Ogni movimento registra chi l'ha fatto (m.by).
    authEmail:      false,
    // Email con ruolo amministratore quando l'account non ha app_metadata.role.
    // Ogni altro account e' "staff": solo Inventario Rapido (Scarico/Fresco/
    // Storico), anche da desktop.
    authAdmins:     [],
    // Prezzo al calice arrotondato per eccesso all'euro intero (9,50 -> 10).
    arrotondaCalice: false
  };
  const O = (typeof window!=="undefined" && window.CM_CONFIG && typeof window.CM_CONFIG==="object" && !Array.isArray(window.CM_CONFIG)) ? window.CM_CONFIG : {};
  return Object.freeze({ ...D, ...O });
})();
// Helper sanzionato per QUALSIASI nuova chiave localStorage. Le chiavi storiche
// restano "cm_*" (lsPrefix default) ⇒ nessun orfano sull'install corrente.
function _lsKey(k){ return CONFIG.lsPrefix + k; }
// Normalizza il prezzo al calice: con CONFIG.arrotondaCalice va all'euro intero
// superiore. Il round a 2 decimali evita che 10.000001 diventi 11.
function _pCalice(v){
  const n=parseFloat(v)||0;
  return (CONFIG.arrotondaCalice && n>0) ? Math.ceil(Math.round(n*100)/100) : n;
}
// Le chiavi localStorage passano tutte da _lsKey(): con lsPrefix diverso per locale
// (es. "lg_", "pt_") i tre gestionali non si sovrascrivono più a vicenda quando
// girano sulla stessa origine — compreso il caso file:// da cartella locale.
// Migrazione una tantum dai nomi legacy che non seguivano il namespace.
(function _lsMigrateLegacy(){
  try{
    [["pb_sb_url","sb_url"],["pb_sb_key","sb_key"]].forEach(([vecchia,nuova])=>{
      const k=_lsKey(nuova);
      if(localStorage.getItem(k)===null){
        const v=localStorage.getItem(vecchia);
        if(v!==null) localStorage.setItem(k,v);
      }
    });
    // Locali che passano da lsPrefix "cm_" a uno proprio ("lg_", "pt_"): le chiavi
    // già scritte restano sotto "cm_*" e diventerebbero orfane. Copia una tantum,
    // solo per le chiavi non ancora presenti sotto il nuovo namespace.
    // ATTENZIONE: opt-in via CM_CONFIG.migraDaCm. I tre gestionali girano sullo
    // STESSO dominio (github.io) e quindi condividono localStorage: senza questa
    // guardia un locale nuovo si copiava addosso i dati "cm_*" di un altro
    // (Portland ha ereditato 947 movimenti di Lagrandissima). Da abilitare solo
    // sul locale che quelle chiavi le ha effettivamente scritte.
    if(CONFIG.lsPrefix!=="cm_" && CONFIG.migraDaCm===true){
      for(let i=localStorage.length-1;i>=0;i--){
        const vecchia=localStorage.key(i);
        if(!vecchia || !vecchia.startsWith("cm_")) continue;
        const k=CONFIG.lsPrefix+vecchia.slice(3);
        if(localStorage.getItem(k)===null) localStorage.setItem(k, localStorage.getItem(vecchia));
      }
    }
  }catch{}
})();

// S9: nome locale centralizzato — usato in stampaOrdine, emailOrdine e stampa PDF
const NOME_LOCALE = CONFIG.nomeLocale;

// Array di default definito una sola volta — riusato in init, reset e catch
const TIPOLOGIE_DEFAULT = ["Rosso","Bianco","Rosato","Champagne","Metodo Classico","Metodo Classico Rosato","Rifermentato","Rifermentato Rosso","Rifermentato Rosato","Col Fondo","Ancestrale","Metodo Charmat","Macerato","Orange","Passito","Dolce","Liquoroso"];
let TIPOLOGIE = (()=>{ try{ const s=localStorage.getItem(_lsKey("tipologie")); return s?JSON.parse(s):[...TIPOLOGIE_DEFAULT]; }catch{ return [...TIPOLOGIE_DEFAULT]; } })();
function _saveTipologie(){try{localStorage.setItem(_lsKey("tipologie"),JSON.stringify(TIPOLOGIE));}catch{} _pushSettings();}
function _tipoOptsHtml(selected){
  // Se la tipologia è vuota o non in elenco NON si ripiega sulla prima voce
  // ("Rosso"): si mostra il valore reale, o un segnaposto vuoto.
  const sel = (selected==null ? "" : String(selected));
  const fuoriElenco = !TIPOLOGIE.some(t=>t===sel);
  return (fuoriElenco ? `<option value="${h(sel)}" selected>${sel?h(sel):"—"}</option>` : "")
    + TIPOLOGIE.map(t=>`<option value="${h(t)}"${t===sel?" selected":""}>${h(t)}</option>`).join("")
    + `<option value="__new__">+ Nuova tipologia…</option>`;
}
// ── SPIRITS & AMARI: ordini tracciati solo come acquisti (niente magazzino/carta)
// Categorie beverage non-vino: ordini tracciati solo come acquisti (niente magazzino/carta)
const ORD_CAT={
  spirits:{label:"Spirits & Amari", short:"SPIRITS", color:"#bf5fff", rgb:"191,95,255",
    tipi:["Distillato","Liquore","Amaro","Fortificato","Idromele / Altro"]},
  birre:{label:"Birre", short:"BIRRE", color:"#FF9F0A", rgb:"255,159,10",
    tipi:["Birra chiara","Birra ambrata","Birra scura","IPA / Luppolata","Sour / Acida","Birra analcolica","Sidro"]},
  sodati:{label:"Sodati & Analcolici", short:"SODATI", color:"#5AC8FA", rgb:"90,200,250",
    tipi:["Tonica","Soda / Gassosa","Ginger beer / ale","Cola / Chinotto","Acqua","Succo","Sciroppo","Altro analcolico"]}
};
const _ordCat=o=>(o&&ORD_CAT[o.categoria])?o.categoria:"";
// Scheda ordine per categoria: formati e colonne descrittive [campo, etichetta, larghezza %, placeholder]
const ORD_FMT={
  spirits:[[0.05,"5cl Mignon"],[0.2,"20cl"],[0.35,"35cl"],[0.5,"50cl"],[0.7,"70cl"],[1,"1L"],[1.5,"1.5L Magnum"],[3,"3L"]],
  birre:[[0.25,"25cl"],[0.33,"33cl"],[0.375,"37.5cl"],[0.5,"50cl"],[0.66,"66cl"],[0.75,"75cl"],[1.5,"1.5L"]] ,
  sodati:[[0.1,"10cl"],[0.15,"15cl"],[0.2,"20cl"],[0.25,"25cl"],[0.275,"27.5cl"],[0.33,"33cl"],[0.5,"50cl"],[0.75,"75cl"],[1,"1L"],[1.5,"1.5L"],[2,"2L"],[5,"Bag-in-box 5L"],[10,"Bag-in-box 10L"]]
};
const ORD_FMT_DEF={spirits:0.7,birre:0.33,sodati:0.2};
const ORD_COLS={
  spirits:[["produttore","Produttore / Distilleria",12,"es. Nonino"],["nomeVino","Prodotto",15,"es. Grappa Monovitigno"],["tipologia","Tipologia",9],["eta","Età / Affin.",7,"es. 12 anni"],["gradazione","% vol",5,"40"],["formato","Formato",6],["nazione","Nazione",6,"es. Italia"]],
  birre:[["produttore","Birrificio",13,"es. Baladin"],["nomeVino","Birra",16,"es. Nora"],["tipologia","Stile",11],["gradazione","% vol",6,"5"],["formato","Formato",8],["nazione","Nazione",6,"es. Italia"]],
  sodati:[["produttore","Marca",16,"es. Fever-Tree"],["nomeVino","Prodotto",22,"es. Indian Tonic"],["tipologia","Tipologia",12],["formato","Formato",10]]
};
const _ordFmtLabel=(cat,f)=>{ const v=parseFloat(f)||0, x=(ORD_FMT[cat]||[]).find(a=>a[0]===v); return x?x[1]:(v?(v<1?Math.round(v*1000)/10+"cl":v+"L"):"—"); };
function _ordFmtOptsHtml(cat,sel){
  const v=parseFloat(sel)||ORD_FMT_DEF[cat], L=ORD_FMT[cat]||[];
  return (L.some(a=>a[0]===v)?"":`<option value="${v}" selected>${h(_ordFmtLabel(cat,v))}</option>`)
    + L.map(([f,l])=>`<option value="${f}"${f===v?" selected":""}>${h(l)}</option>`).join("");
}
// Dettaglio prodotto bar in una riga (testi ordine, stampa, ricezione)
const _ordBarDett=(r,cat)=>[r.vitigni, r.annata, r.eta, r.gradazione?String(r.gradazione).replace(".",",")+"% vol":"", _ordFmtLabel(cat,r.formato)].filter(Boolean).join(" · ");
const _isBar=o=>!!_ordCat(o);
const SPIRITS_TIPI=ORD_CAT.spirits.tipi;
function _spTipoOptsHtml(selected){
  const tipi=(ORD_CAT[_ordCat(ordineModalData)]||ORD_CAT.spirits).tipi;
  const sel=String(selected||"");
  const fuori=sel&&!tipi.includes(sel);
  return (fuori?`<option value="${h(sel)}" selected>${h(sel)}</option>`:"")
    + tipi.map(t=>`<option value="${h(t)}"${t===sel?" selected":""}>${h(t)}</option>`).join("");
}
const _spBadge=o=>{ const c=ORD_CAT[_ordCat(o)]; return c?` <span title="Ordine ${h(c.label)}: tracciato solo come acquisto, non entra in magazzino né in carta" style="display:inline-block;margin-left:6px;padding:1px 6px;font-size:.68rem;font-weight:600;letter-spacing:.04em;border:1px solid rgba(${c.rgb},.4);color:${c.color};border-radius:4px;vertical-align:middle">${c.short}</span>`:""; };
// Spesa beverage per categoria (IVA inclusa, al netto degli sconti; bozze escluse)
function _ordTotNetto(o){
  const sc=parseFloat(o.sconto)||0;
  return (o.referenze||[]).reduce((s,r)=>{
    const q=parseInt(r.qtyArr ?? r.qty)||0, sr=parseFloat(r.scontoRef)||0;
    return s+(parseFloat(r.prezzoAcq)||0)*(1+(parseInt(r.iva)||22)/100)*q*(1-sr/100);
  },0)*(1-sc/100);
}
function _renderSpesaBeverage(){
  const now=today(), ym=now.slice(0,7), y=now.slice(0,4);
  const d=new Date(now+"T00:00:00"); d.setDate(1); d.setMonth(d.getMonth()-1);
  const ymPrev=d.toISOString().slice(0,7);
  const cats=[["","Vini","var(--amber)"],...Object.entries(ORD_CAT).map(([k,c])=>[k,c.label,c.color])];
  const tot={}; cats.forEach(([k])=>tot[k]={m:0,p:0,y:0});
  (orders||[]).forEach(o=>{
    const k=_ordCat(o), dt=(o.dataOrdine||o.dataArrivo||"");
    if(!dt) return; const v=_ordTotNetto(o);
    if(dt.slice(0,7)===ym) tot[k].m+=v;
    if(dt.slice(0,7)===ymPrev) tot[k].p+=v;
    if(dt.slice(0,4)===y) tot[k].y+=v;
  });
  const T={m:0,p:0,y:0}; cats.forEach(([k])=>{T.m+=tot[k].m;T.p+=tot[k].p;T.y+=tot[k].y;});
  if(!T.y&&!T.p) return "";
  const pct=(v,t)=>t?` <span style="color:var(--txt4);font-size:11px">${Math.round(v/t*100)}%</span>`:"";
  const row=([k,l,c])=>`<tr><td style="padding:6px 14px"><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${c};margin-right:8px"></span>${h(l)}</td>
    <td style="text-align:right;padding:6px 14px">${fmt(tot[k].m)}</td><td style="text-align:right;padding:6px 14px;color:var(--txt3)">${fmt(tot[k].p)}</td>
    <td style="text-align:right;padding:6px 14px">${fmt(tot[k].y)}${pct(tot[k].y,T.y)}</td></tr>`;
  return `<div class="card" style="margin-top:20px">
    <div class="card-header"><span>${ic("euro")} Spesa beverage per categoria</span><span style="font-size:11px;color:var(--txt4)">ordini per data ordine · IVA incl. · al netto sconti</span></div>
    <table style="width:100%;border-collapse:collapse;font-size:13px">
      <thead><tr style="color:var(--txt4);font-size:11px;text-transform:uppercase;letter-spacing:.06em">
        <td style="padding:8px 14px">Categoria</td><td style="text-align:right;padding:8px 14px">Mese corrente</td><td style="text-align:right;padding:8px 14px">Mese scorso</td><td style="text-align:right;padding:8px 14px">Anno ${y}</td></tr></thead>
      <tbody>${cats.map(row).join("")}
        <tr style="border-top:1px solid var(--border);font-weight:600"><td style="padding:8px 14px">Totale beverage</td>
        <td style="text-align:right;padding:8px 14px">${fmt(T.m)}</td><td style="text-align:right;padding:8px 14px;color:var(--txt3)">${fmt(T.p)}</td><td style="text-align:right;padding:8px 14px">${fmt(T.y)}</td></tr>
      </tbody></table></div>`;
}
function _setOrdineCategoria(v){
  if(!ordineModalData) return;
  ordineModalData.fornitore=(document.getElementById("omd-fornitore")?.value||"").trim();
  ordineModalData.dataOrdine=document.getElementById("omd-data")?.value||ordineModalData.dataOrdine;
  ordineModalData.note=(document.getElementById("omd-note")?.value||"").trim();
  ordineModalData.categoria=ORD_CAT[v]?v:"";
  const _c=ORD_CAT[ordineModalData.categoria];
  const _k=ordineModalData.categoria;
  ordineModalData.referenze.forEach(r=>{
    if(_c){ if(!_c.tipi.includes(r.tipologia)) r.tipologia=_c.tipi[0]; r.wineId="";
      if(!ORD_FMT[_k].some(a=>a[0]===parseFloat(r.formato))) r.formato=ORD_FMT_DEF[_k]; }
    else { if(!TIPOLOGIE.includes(r.tipologia)) r.tipologia="Rosso";
      if(!FORMATI_BOTTIGLIA.some(x=>parseFloat(x.v)===parseFloat(r.formato))) r.formato=0.75; }
  });
  const allForn=[...new Set([...wines.map(w=>w.distributore),...orders.map(o=>o.fornitore)].filter(Boolean))].sort();
  const allProd=[...new Set([...wines.map(w=>w.produttore),...orders.flatMap(o=>(o.referenze||[]).map(r=>r.produttore))].filter(Boolean))].sort();
  _renderOrdineModalBody(allForn, allProd, [...new Set(wines.map(w=>w.nome).filter(Boolean))].sort());
}
function _addTipologiaInline(sel, onNewTipo){
  if(sel.value !== "__new__") return;
  const nuova = (prompt("Nome nuova tipologia:") || "").trim();
  if(!nuova){ sel.value = sel.dataset.prev || ""; return; }
  if(!TIPOLOGIE.includes(nuova)){ TIPOLOGIE.push(nuova); _saveTipologie(); }
  const newOpt = document.createElement("option");
  newOpt.value = nuova; newOpt.textContent = nuova;
  sel.insertBefore(newOpt, sel.querySelector('option[value="__new__"]'));
  sel.value = nuova;
  sel.dataset.prev = nuova;
  if(onNewTipo) onNewTipo(nuova);
}
const IVA_OPTIONS = [4,10,22];
const FALLATA_MOTIVI = ["Tappo difettoso (TCA)","Bottiglia rotta","Ossidazione","Rifermentazione anomala","Vino ridotto","Deterioramento","Degustazione didattica","Altro difetto"];
const _cv=(n,f)=>{try{return getComputedStyle(document.documentElement).getPropertyValue(n).trim()||f}catch(e){return f}}; // token CSS per canvas (Chart.js)
const PIE_COLORS = [_cv("--amber","#FF9F0A"),"#007AFF","#30D158","#BF5AF2","#FF375F","#32ADE6","#FF6B0A","#34C759","#FF9500"];

// ─── STATE ────────────────────────────────────────────────────────────────────
let wines = [], movements = [], fallate = [], alertSoglie = {}, orders = [];
let fatture = [], _fattBase = [], _fattTableOk = true; // scadenzario fatture fornitore
// Stato del blob impostazioni (cm_settings). Dichiarato QUI, in testa, come
// _fattTableOk: il percorso di avvio tocca queste variabili prima del punto in
// cui vive il resto del layer, e un `let` più in basso finirebbe in temporal
// dead zone facendo fallire l'intero loadData().
let _settingsTableOk = true, _settingsPushTimer = null;
let _movLedgerVuoto = 0; // >0 = ledger remoto vuoto con storico in cache locale
// Motivo per cui la sessione NON è allineata al remoto (""=allineata). Impostato
// da loadData quando ripiega sul backup locale o quando una tabella critica non
// è leggibile. Finché è valorizzato, le scritture remote automatiche sono
// BLOCCATE: salvare una cache locale stantia sopra il remoto è esattamente ciò
// che ha fatto riapparire bottiglie già scaricate.
let _degradedMode = "", _degradedWarned = false;
const MERGE_DEL_ABS = 25;    // soglia assoluta: record spariti dal remoto in un merge
const MERGE_DEL_PCT = 0.20;  // soglia relativa: quota della base comune
const MOV_DELETE_ABS = 25;   // soglia assoluta: n. movimenti cancellati in un save
const MOV_DELETE_PCT = 0.20; // soglia relativa: quota della baseline caricata
let _bozzeSb = []; // bozze da ordini_testata+righe, caricate in background
let section = "dashboard";
let search = "", filterTipo = "tutti", filterFormato = "tutti",
    filterDistrib = "tutti", filterProduttore = "tutti", filterRegione = "tutti", filterNazione = "tutti",
    filterGiacenza = "tutti", // "tutti"|"esaurito"|"basso"|"ok"
    invSort = "tipologia", invSortDir = 1; // 1=asc, -1=desc
let filterVitigni = new Set(); // multi-select vitigni (chiavi lowercase); Set vuoto = tutti
let analyticsRegione = "", analyticsNazione = "", analyticsTipo = "", analyticsAcquistiPeriodo = "mese";
let planciaFornPage = 0; // paginazione tabella fornitori (Plancia)
let planciaMagPage = 0;  // paginazione tabella valore magazzino per fornitore (Plancia)
let movForm = {wineId:"",tipo:"carico",qty:1,data:today(),fattura:"",fornitore:"",note:"",prezzoAcqLotto:"",_wineText:"",_newProduttore:"",_newTipologia:"",_newPrezzoCarta:"",_newVitigni:"",_newZona:"",_newAnnata:"",_newRegione:"",_newNazione:"Italia",_newIva:22,_newDistributore:"",_newFormato:"0.75",_tipologia:"",_newMode:false};
let fallForm = {wineId:"",_wineText:"",qty:1,motivo:"Tappo difettoso (TCA)",data:today(),note:""};
// ─── PRICE SUGGESTION (FASCE PREZZO CARTA) ───────────────────────────────────
// Fascia su prezzoAcq (ex IVA):
//   < €12        → ×3.0
//   €12–18       → ×2.85
//   €18–25       → ×2.5
//   > €25        → ×2.3
// Magnum e grandi formati: stessa scala delle bottiglie (regola Osteria, 21/11/2026)
// Risultato arrotondato al mezzo euro superiore, IVA inclusa.
// ── FORMATI BOTTIGLIA: unica sorgente di verità per select e label ───────────
const FORMATI_BOTTIGLIA=[
  {v:"0.375",l:"0.375L Mezza"},{v:"0.5",l:"0.50L (50cl)"},{v:"0.75",l:"0.75L Standard"},
  {v:"1.0",l:"1L Litro"},{v:"1.5",l:"1.5L Magnum"},{v:"2.0",l:"2.0L Jeroboam"},
  {v:"3.0",l:"3.0L Doppia Magnum"},{v:"4.5",l:"4.5L Rehoboam"},{v:"6.0",l:"6.0L Mathusalem"}
];
// ── SFUSO (bag-in-box / fusto) ───────────────────────────────────────────────
// w.sfuso=true + w.formato = litri del contenitore. Nei <select> l'opzione vale
// "sfuso:<litri>": ogni lettura del valore DEVE passare da _fmtParse, altrimenti
// parseFloat("sfuso:3") → NaN → 0,75 e la referenza diventa una bottiglia.
// In giacenza 1 unità = 1 contenitore; si vende a calice e a quartino.
const FORMATI_SFUSO=[3,5,10,20];
function _fmtParse(v){
  const t=String(v==null?"":v), sf=t.indexOf("sfuso:")===0;
  return {formato:parseFloat(sf?t.slice(6):t)||0.75, sfuso:sf};
}
function _fmtVal(w){ return (w&&w.sfuso?"sfuso:":"")+(parseFloat(w&&w.formato)||0.75); }
function _sfusoOpts(sel){
  const p=_fmtParse(sel);
  return `<optgroup label="Sfuso (bag-in-box / fusto)">`+FORMATI_SFUSO.map(l=>
    `<option value="sfuso:${l}" ${p.sfuso&&p.formato===l?"selected":""}>Sfuso · ${String(l).replace(".",",")} L</option>`).join("")+`</optgroup>`;
}
function _formatoOptsHtml(sel, withSfuso){
  const p=_fmtParse(sel||"0.75"), s=p.formato;
  return FORMATI_BOTTIGLIA.map(x=>`<option value="${x.v}" ${!p.sfuso&&parseFloat(x.v)===s?"selected":""}>${x.l}</option>`).join("")
    +(withSfuso?_sfusoOpts(sel):"");
}
// Quartino (CONFIG.mlQuartino, default 250 ml) espresso in "calici" del
// contenitore: è l'unità con cui _caliciPiano scala w.caliciAperta.
function _quartinoUnits(w){
  const f=parseFloat(w&&w.formato)||0.75, ml=f*1000/_caliciBt(w);
  return Math.max(1, Math.round((parseFloat(CONFIG.mlQuartino)||250)/ml));
}
function _formatoLabel(f){
  const v=parseFloat(f)||0.75;
  const hit=FORMATI_BOTTIGLIA.find(x=>parseFloat(x.v)===v);
  return hit?hit.l:(v+"L");
}
// Suffisso mostrato solo quando il formato non è la 0,75: senza, magnum e
// bottiglia standard dello stesso vino avrebbero etichetta identica nel datalist
// e il match esatto ne sceglierebbe una a caso.
function _fmtSuffix(w){ const v=parseFloat(w&&w.formato)||0.75; return w&&w.sfuso?" \u00b7 sfuso "+v+"L":(v!==0.75?" \u00b7 "+v+"L":""); }
function _movWineLabel(w){
  return w.nome+" \u2014 "+w.produttore+(w.annata?" ("+w.annata+")":"")+" ["+w.tipologia+"]"+_fmtSuffix(w);
}

function _getMolt(w){
  const p = parseFloat(w.prezzoAcq)||0;
  if(p < 12)  return 3.0;
  if(p < 18)  return 2.85;
  if(p < 25)  return 2.5;
  return 2.3;
}
function _calcPrezzoCartaSuggerito(w){
  const p = parseFloat(w.prezzoAcq)||0;
  if(!p) return null;
  const iva = (parseInt(w.iva)||22)/100;
  const costoIva = p * (1 + iva);
  const molt = _getMolt(w);
  return Math.ceil(costoIva * molt); // arrotonda all'euro superiore
}
function _getMoltLabel(w){
  const fmt = parseFloat(w.formato)||0.75;
  if(fmt >= 1.5) return `×2.0 (${fmt}L)`;
  const p = parseFloat(w.prezzoAcq)||0;
  if(p < 12)  return "×3.0 (< €12)";
  if(p < 18)  return "×2.85 (€12–18)";
  if(p < 25)  return "×2.5 (€18–25)";
  return "×2.3 (> €25)";
}

let modalWine = null;
let notifTimer = null;

// ─── DEBUG LOGGING ───────────────────────────────────────────────────────────
// Off in produzione: i log diagnostici passano da _dbg, console.warn/error restano
// sempre attivi. Per attivarli a runtime: DEBUG_LOG=true da console.
var DEBUG_LOG = false;
function _dbg(){ if(DEBUG_LOG) console.log.apply(console, arguments); }

// ─── MULTI-SELECT STATE ───────────────────────────────────────────────────────
let _mobQuery = "";
let _mobLog = []; // [{ts, desc}]
let _mobUndoData = null; // {wineId, delta, movId, prevGiacenza, prevLots}
let _mobUndoDeadline = 0;  // ts di scadenza reale della finestra di undo (guard anti-throttling)
const MOB_UNDO_MS = 30000; // finestra utile di undo sul toast mobile (barra + auto-dismiss)
let _mobToastTimer = null;
let _mobToastBarTimer = null;
let _mobAccordionOpen = {}; // { tipologia: true/false }
let _mobSteppers = {};      // { wineId: qty }
let selMode = null; // 'wines' | 'movimenti' | 'ordini'
let selIds  = new Set();
let _selAllIds = []; // IDs di tutte le righe visibili, aggiornato dal render
function enterSel(mode){ selMode=mode; selIds=new Set(); render(); }
function exitSel(){ selMode=null; selIds=new Set(); const bm=document.getElementById('inv-bulk-menu'); if(bm) bm.style.display='none'; render(); }
function toggleSel(id){ if(selIds.has(id)) selIds.delete(id); else selIds.add(id); _updateBulkBar(); }
function toggleSelAll(ids){ const list=ids&&ids.length?ids:_selAllIds; const all=list.length>0&&list.every(id=>selIds.has(id)); list.forEach(id=>all?selIds.delete(id):selIds.add(id)); _updateBulkBar(); }
function _updateBulkBar(){
  const bar=document.getElementById("bulk-bar");
  if(!bar) return;
  const n=selIds.size;
  // counter
  const countEl=document.getElementById("bulk-count");
  if(countEl) countEl.textContent=`${n} selezionat${n===1?"o":"i"}`;
  // abilita/disabilita bottoni action
  ["bulk-btn-delete","bulk-btn-edit","bulk-btn-ordine"].forEach(id=>{
    const btn=document.getElementById(id);
    if(!btn) return;
    btn.disabled=(n===0);
    btn.classList.toggle("bulk-btn-disabled",n===0);
  });
  // aggiorna checkbox singole
  document.querySelectorAll(".cb-sel[data-id]").forEach(cb=>{ cb.checked=selIds.has(cb.dataset.id); });
  // aggiorna checkbox "seleziona tutto"
  const allCb=document.getElementById("cb-sel-all");
  if(allCb){
    const visibleIds=[...document.querySelectorAll(".cb-sel[data-id]")].map(c=>c.dataset.id);
    allCb.checked=visibleIds.length>0&&visibleIds.every(id=>selIds.has(id));
    allCb.indeterminate=n>0&&!allCb.checked;
  }
  // evidenzia righe selezionate
  document.querySelectorAll("tr[data-sel-id]").forEach(tr=>{ tr.classList.toggle("row-selected",selIds.has(tr.dataset.selId)); });
}

let activeCharts = {};

// ─── UTILS ───────────────────────────────────────────────────────────────────
function uid(){return (typeof crypto!=="undefined"&&crypto.randomUUID)?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2)}
const _eur = new Intl.NumberFormat("it-IT",{style:"currency",currency:"EUR"});
const _num0 = new Intl.NumberFormat("it-IT",{minimumFractionDigits:0,maximumFractionDigits:0});
const _num1 = new Intl.NumberFormat("it-IT",{minimumFractionDigits:1,maximumFractionDigits:1});
const _num2 = new Intl.NumberFormat("it-IT",{minimumFractionDigits:2,maximumFractionDigits:2});
// ── INFERISCE IL PAESE DALLA REGIONE ─────────────────────────────────────────
const _REGIONE_TO_PAESE = {
  // ── ITALIA ──
  "abruzzo":"Italia","alto adige":"Italia","südtirol":"Italia","basilicata":"Italia",
  "calabria":"Italia","campania":"Italia","emilia romagna":"Italia","emilia-romagna":"Italia",
  "friuli venezia giulia":"Italia","friuli-venezia giulia":"Italia","friuli":"Italia",
  "lazio":"Italia","liguria":"Italia","lombardia":"Italia","marche":"Italia","molise":"Italia",
  "piemonte":"Italia","puglia":"Italia","sardegna":"Italia","sicilia":"Italia",
  "toscana":"Italia","trentino alto adige":"Italia","trentino-alto adige":"Italia",
  "trentino":"Italia","umbria":"Italia","valle d'aosta":"Italia","valle daosta":"Italia",
  "veneto":"Italia","romagna":"Italia","collio":"Italia","collio goriziano":"Italia",
  "colli orientali":"Italia","carso":"Italia","isonzo":"Italia","soave":"Italia",
  "valpolicella":"Italia","bardolino":"Italia","lugana":"Italia","garda":"Italia",
  "franciacorta":"Italia","oltrepò pavese":"Italia","langhe":"Italia","barolo":"Italia",
  "barbaresco":"Italia","monferrato":"Italia","asti":"Italia","alba":"Italia",
  "chianti":"Italia","brunello":"Italia","montalcino":"Italia","montepulciano":"Italia",
  "maremma":"Italia","bolgheri":"Italia","etna":"Italia","pantelleria":"Italia",
  "irpinia":"Italia","sannio":"Italia","cilento":"Italia","salento":"Italia",
  "primitivo":"Italia","negroamaro":"Italia","castel del monte":"Italia",
  "cirò":"Italia","ciro":"Italia","terre di cosenza":"Italia",
  "morellino":"Italia","scansano":"Italia","vermentino":"Italia",
  "vernaccia":"Italia","orvieto":"Italia","sagrantino":"Italia","montefalco":"Italia",
  "colli amerini":"Italia","colli di luni":"Italia","cinque terre":"Italia",
  "valdichiana":"Italia","colli euganei":"Italia","berici":"Italia",
  "conegliano valdobbiadene":"Italia","prosecco":"Italia","treviso":"Italia",
  // ── FRANCIA ──
  "alsazia":"Francia","alsace":"Francia","ardeche":"Francia","ardèche":"Francia",
  "auvergne":"Francia","beaujolais":"Francia","bordeaux":"Francia","gironde":"Francia",
  "borgogna":"Francia","bourgogne":"Francia","burgundy":"Francia","chablis":"Francia",
  "champagne":"Francia","cotes catalanes":"Francia","côtes catalanes":"Francia",
  "jura":"Francia","languedoc":"Francia","languedoc-roussillon":"Francia",
  "languedoc – roussillon":"Francia","roussillon":"Francia",
  "loira":"Francia","loire":"Francia","touraine":"Francia","anjou":"Francia",
  "sancerre":"Francia","pouilly":"Francia","muscadet":"Francia",
  "nuova aquitania – charente":"Francia","nuova aquitania – dordogna":"Francia",
  "bergerac":"Francia","cahors":"Francia","gascogne":"Francia","armagnac":"Francia",
  "provenza":"Francia","provence":"Francia","bandol":"Francia","cassis":"Francia",
  "rodano":"Francia","rhône":"Francia","rhone":"Francia","chateauneuf":"Francia",
  "chateauneuf-du-pape":"Francia","gigondas":"Francia","vacqueyras":"Francia",
  "crozes-hermitage":"Francia","hermitage":"Francia","côte-rôtie":"Francia",
  "savoia":"Francia","savoie":"Francia","sud ouest":"Francia","sud-ouest":"Francia",
  "corse":"Francia","corsica":"Francia","ile de beauté":"Francia",
  "saint-emilion":"Francia","pomerol":"Francia","medoc":"Francia","médoc":"Francia",
  "pauillac":"Francia","margaux":"Francia","graves":"Francia","sauternes":"Francia",
  "nuits-saint-georges":"Francia","gevrey":"Francia","meursault":"Francia",
  "puligny":"Francia","chassagne":"Francia","macon":"Francia","mâcon":"Francia",
  "cote de nuits":"Francia","côte de nuits":"Francia","cote de beaune":"Francia",
  "côte de beaune":"Francia","morgon":"Francia","fleurie":"Francia","moulin-a-vent":"Francia",
  // ── GERMANIA ──
  "baden":"Germania","franconia":"Germania","franken":"Germania",
  "mosella":"Germania","mosel":"Germania","mosel-saar-ruwer":"Germania",
  "pfalz":"Germania","rheingau":"Germania","rheinhessen":"Germania",
  "nahe":"Germania","ahr":"Germania","württemberg":"Germania","mittelrhein":"Germania",
  "sachsen":"Germania","saale-unstrut":"Germania","hessische bergstrasse":"Germania",
  // ── AUSTRIA ──
  "burgenland":"Austria","niederösterreich":"Austria","steiermark":"Austria",
  "wagram":"Austria","wachau":"Austria","kamptal":"Austria","kremstal":"Austria",
  "wien":"Austria","vienna":"Austria","thermenregion":"Austria","carnuntum":"Austria",
  "neusiedlersee":"Austria","leithaberg":"Austria","mittelburgenland":"Austria",
  "südsteiermark":"Austria","weststeiermark":"Austria","vulkanland":"Austria",
  // ── SPAGNA ──
  "andalusia":"Spagna","andalucía":"Spagna","bierzo":"Spagna",
  "castilla y leon":"Spagna","castilla-y-leon":"Spagna","castilla la mancha":"Spagna",
  "catalogna":"Spagna","cataluña":"Spagna","penedès":"Spagna","penedes":"Spagna",
  "gran canaria":"Spagna","lanzarote":"Spagna","tenerife":"Spagna","isole canarie":"Spagna",
  "manchuela":"Spagna","la mancha":"Spagna","paesi baschi":"Spagna","país vasco":"Spagna",
  "priorat":"Spagna","priorato":"Spagna","montsant":"Spagna","tarragona":"Spagna",
  "rias baixas":"Spagna","rías baixas":"Spagna","ribeira sacra":"Spagna",
  "ribera del duero":"Spagna","rioja":"Spagna","rioja alavesa":"Spagna",
  "navarra":"Spagna","jerez":"Spagna","sherry":"Spagna","madrid":"Spagna",
  "andia":"Spagna","villanueva de avila":"Spagna","somontano":"Spagna",
  "jumilla":"Spagna","yecla":"Spagna","bullas":"Spagna","alicante":"Spagna",
  "valencia":"Spagna","utiel-requena":"Spagna","galicia":"Spagna",
  "cava":"Spagna","terra alta":"Spagna","empordà":"Spagna",
  // ── PORTOGALLO ──
  "alentejo":"Portogallo","bairrada":"Portogallo","douro":"Portogallo",
  "minho":"Portogallo","serra da estrela":"Portogallo","vinho verde":"Portogallo",
  "dao":"Portogallo","dão":"Portogallo","tejo":"Portogallo","ribatejo":"Portogallo",
  "lisboa":"Portogallo","setubal":"Portogallo","setúbal":"Portogallo",
  "algarve":"Portogallo","madeira":"Portogallo","azores":"Portogallo","açores":"Portogallo",
  "porto":"Portogallo","port":"Portogallo","moscatel":"Portogallo",
  "palmela":"Portogallo","arruda":"Portogallo","estremadura":"Portogallo",
  // ── SLOVENIA ──
  "collio sloveno":"Slovenia","brda":"Slovenia","vipava":"Slovenia",
  "kras":"Slovenia","kras-karst":"Slovenia","primorska":"Slovenia",
  "podravje":"Slovenia","posavje":"Slovenia",
  // ── GRECIA ──
  "santorini":"Grecia","naoussa":"Grecia","nemea":"Grecia","macedonia":"Grecia",
  "makedonia":"Grecia","creta":"Grecia","crete":"Grecia","peloponneso":"Grecia",
  "aegean":"Grecia","kefalonia":"Grecia","patrasso":"Grecia","mantinia":"Grecia",
  "rapsani":"Grecia","goumenissa":"Grecia","amyndeon":"Grecia",
  // ── ALTRI EUROPA ──
  "rila":"Bulgaria","trakia":"Bulgaria","danube plain":"Bulgaria",
  "serbia":"Serbia","sumadija":"Serbia","fruska gora":"Serbia",
  "moldova":"Moldavia","dealu mare":"Romania","transylvania":"Romania",
  "cotnari":"Romania","murfatlar":"Romania","oltenia":"Romania",
  "tokaj":"Ungheria","eger":"Ungheria","villany":"Ungheria","szekszard":"Ungheria",
  "bikavér":"Ungheria","badacsony":"Ungheria",
  "moravia":"Repubblica Ceca","bohemia":"Repubblica Ceca",
  "istria":"Croazia","dalmazia":"Croazia","slavonia":"Croazia",
  "kosovo":"Kosovo","makedonija":"Macedonia del Nord","north macedonia":"Macedonia del Nord","vardar":"Macedonia del Nord","tikves":"Macedonia del Nord","tikveš":"Macedonia del Nord",
  // ── SVIZZERA ──
  "aargau":"Svizzera","valais":"Svizzera","ticino":"Svizzera",
  "vaud":"Svizzera","ginevra":"Svizzera","genève":"Svizzera",
  "graubünden":"Svizzera","schaffhausen":"Svizzera","zurich":"Svizzera",
  "neuchâtel":"Svizzera","fribourg":"Svizzera","bern":"Svizzera","thurgau":"Svizzera",
  // ── MEDIO ORIENTE ──
  "valle della beeka":"Libano","bekaa":"Libano","batroun":"Libano","byblos":"Libano",
  "galilea":"Israele","golan":"Israele","carmel":"Israele","judean hills":"Israele",
  "cappadocia":"Turchia","thrace":"Turchia","aegean turkey":"Turchia",
  // ── AMERICHE ──
  "maipo valley":"Cile","colchagua":"Cile","casablanca":"Cile","aconcagua":"Cile",
  "maule":"Cile","bio bio":"Cile","itata":"Cile","limari":"Cile","elqui":"Cile",
  "mendoza":"Argentina","san juan":"Argentina","la rioja argentina":"Argentina",
  "salta":"Argentina","patagonia":"Argentina","rio negro":"Argentina",
  "sonoma":"Stati Uniti","napa":"Stati Uniti","napa valley":"Stati Uniti",
  "willamette valley":"Stati Uniti","columbia valley":"Stati Uniti",
  "finger lakes":"Stati Uniti","paso robles":"Stati Uniti","santa barbara":"Stati Uniti",
  "lodi":"Stati Uniti","anderson valley":"Stati Uniti","russian river":"Stati Uniti",
  "texas":"Stati Uniti","virginia":"Stati Uniti","new york":"Stati Uniti",
  "okanagan":"Canada","niagara":"Canada","prince edward county":"Canada",
  // ── OCEANIA ──
  "margaret river":"Australia","victoria":"Australia","barossa":"Australia",
  "barossa valley":"Australia","hunter valley":"Australia","mclaren vale":"Australia",
  "coonawarra":"Australia","yarra valley":"Australia","clare valley":"Australia",
  "eden valley":"Australia","rutherglen":"Australia","mornington":"Australia",
  "central otago":"Nuova Zelanda","marlborough":"Nuova Zelanda","nelson":"Nuova Zelanda",
  "hawke's bay":"Nuova Zelanda","wairarapa":"Nuova Zelanda","gisborne":"Nuova Zelanda",
  // ── AFRICA ──
  "western cape":"Sudafrica","stellenbosch":"Sudafrica","paarl":"Sudafrica",
  "franschhoek":"Sudafrica","swartland":"Sudafrica","walker bay":"Sudafrica",
  "elgin":"Sudafrica","constantia":"Sudafrica","robertson":"Sudafrica",
  // ── GEORGIA / ARMENIA ──
  "kakheti":"Georgia","kartli":"Georgia","imereti":"Georgia","racha":"Georgia",
  "ararat valley":"Armenia","vayots dzor":"Armenia",
  // ── GIAPPONE ──
  "yamanashi":"Giappone","nagano":"Giappone","hokkaido":"Giappone","yamagata":"Giappone",
};
// ── PAESE → REGIONI (lista curata) ───────────────────────────────────────────
// Suggerimenti per la tendina "Regione" negli ordini. Elenco CURATO e pulito
// (grafie canoniche, niente duplicati/sinonimi/denominazioni spurie). Le regioni
// prese dai vini dell'utente vengono aggiunte SOLO se inferPaese le riconosce
// come appartenenti a quel paese → esclude dai suggerimenti regioni straniere
// taggate male, refusi e nomi non-regione (es. distributori). Il campo resta
// free-text: qualsiasi valore nuovo si può sempre digitare a mano.
const _PAESE_TO_REGIONI = {
  "Italia": ["Abruzzo","Basilicata","Calabria","Campania","Emilia-Romagna","Friuli Venezia Giulia","Lazio","Liguria","Lombardia","Marche","Molise","Piemonte","Puglia","Sardegna","Sicilia","Toscana","Trentino Alto Adige","Umbria","Valle d'Aosta","Valtellina","Veneto"],
  "Francia": ["Alsazia","Ardeche","Auvergne","Beaujolais","Bordeaux","Borgogna","Chablis","Champagne","Cotes Catalanes","Jura","Languedoc","Loira","Provenza","Rodano","Roussillon","Savoia","Sud Ouest"],
  "Germania": ["Ahr","Baden","Franconia","Mosella","Nahe","Pfalz","Rheingau","Rheinhessen","Württemberg"],
  "Austria": ["Burgenland","Kamptal","Kremstal","Neusiedlersee","Steiermark","Thermenregion","Wachau","Wagram","Wien"],
  "Spagna": ["Andalusia","Bierzo","Castilla y Leon","Catalogna","Jerez","Jumilla","Navarra","Penedès","Priorat","Rias Baixas","Ribera del Duero","Rioja","Rueda","Sierra de Gredos"],
  "Portogallo": ["Alentejo","Bairrada","Dão","Douro","Lisboa","Serra da Estrela","Vinho Verde"],
  "Slovenia": ["Brda","Collio Sloveno","Karst","Primorska","Stajerska","Vipava"],
  "Grecia": ["Macedonia","Naoussa","Nemea","Peloponneso","Santorini"],
  "Svizzera": ["Aargau","Ticino","Vallese","Vaud"],
  "Ungheria": ["Balaton","Eger","Tokaj","Villany"],
  "Serbia": ["Negotinska Krajina","Sumadija"],
  "Croazia": ["Dalmazia","Istria","Slavonia"],
  "Cile": ["Casablanca","Colchagua","Maipo Valley","Maule"],
  "Argentina": ["Mendoza","Patagonia","Salta"],
  "Stati Uniti": ["Napa Valley","Oregon","Sonoma","Willamette Valley"],
  "Australia": ["Barossa Valley","Margaret River","McLaren Vale","Victoria","Yarra Valley"],
  "Nuova Zelanda": ["Central Otago","Hawke's Bay","Marlborough","Nelson"],
  "Sudafrica": ["Stellenbosch","Swartland","Western Cape"],
  "Georgia": ["Imereti","Kakheti","Kartli"],
  "Libano": ["Bekaa"],
  "Bulgaria": ["Danube Plain","Trakia"],
  "Romania": ["Dealu Mare","Moldova"]
};
// chiave normalizzata per dedup: case/accenti/trattini/spazi-insensitive
function _regKey(s){ return (s||"").toString().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[-–—\/]/g," ").replace(/\s+/g," ").trim(); }
function _ordNazioni(){
  const seen=new Set(), out=[];
  const push=v=>{ const k=_regKey(v); if(v&&k&&!seen.has(k)){ seen.add(k); out.push(String(v).trim()); } };
  Object.keys(_PAESE_TO_REGIONI).forEach(push);
  (wines||[]).forEach(w=>{ if(w.nazione) push(w.nazione); });
  (orders||[]).forEach(o=>(o.referenze||[]).forEach(r=>{ if(r.nazione) push(r.nazione); }));
  out.sort((a,b)=>a.localeCompare(b,"it"));
  return ["Italia",...out.filter(x=>_regKey(x)!=="italia")];
}
function _ordRegioniPer(naz){
  const kl=_regKey(naz);
  const seen=new Set(), out=[];
  const push=v=>{ const k=_regKey(v); if(v&&k&&!seen.has(k)){ seen.add(k); out.push(String(v).trim()); } };
  (_PAESE_TO_REGIONI[(naz||"").trim()]||[]).forEach(push);
  const consider=r=>{ if(!r) return; const p=inferPaese("", r, ""); if(p && _regKey(p)===kl) push(r); };
  (wines||[]).forEach(w=>{ if(_regKey(w.nazione)===kl) consider(w.regione); });
  (orders||[]).forEach(o=>(o.referenze||[]).forEach(r=>{ if(_regKey(r.nazione)===kl) consider(r.regione); }));
  return out.sort((a,b)=>a.localeCompare(b,"it"));
}
// ─── ORDINAMENTO SOMMELIER ───────────────────────────────────────────────────
// Paese → Regione → Produttore → Vino → Annata (crescente). Matching
// accent/case-insensitive via _regKey. Voci non in tabella → in coda, alfabetiche.
const _PAESE_ORDER=["Italia","Francia","Spagna","Portogallo","Germania","Austria","Svizzera","Slovenia","Croazia","Ungheria","Serbia","Romania","Bulgaria","Grecia","Georgia","Libano","Stati Uniti","Argentina","Cile","Australia","Nuova Zelanda","Sudafrica"];
const _REGIONE_ORDER=["Valle d'Aosta","Piemonte","Liguria","Lombardia","Valtellina","Trentino Alto Adige","Veneto","Friuli Venezia Giulia","Emilia-Romagna","Toscana","Umbria","Marche","Lazio","Abruzzo","Molise","Campania","Puglia","Basilicata","Calabria","Sicilia","Sardegna","Champagne","Alsazia","Loira","Borgogna","Chablis","Beaujolais","Jura","Savoia","Rodano","Ardeche","Auvergne","Provenza","Languedoc","Roussillon","Cotes Catalanes","Sud Ouest","Bordeaux"];
const _PAESE_RANK=Object.fromEntries(_PAESE_ORDER.map((v,i)=>[_regKey(v),i]));
const _REGIONE_RANK=Object.fromEntries(_REGIONE_ORDER.map((v,i)=>[_regKey(v),i]));
function _somPaese(w){ return (inferPaese(w.nazione,w.regione,w.zona)||"").trim()||"ZZ Altro"; }
function _somCmpRank(a,b,rankMap){
  const ka=_regKey(a), kb=_regKey(b);
  if(ka===kb) return 0;
  const ra=rankMap[ka]??9999, rb=rankMap[kb]??9999;
  if(ra!==rb) return ra-rb;
  return (a||"").localeCompare(b||"","it",{sensitivity:"base"});
}
function sommelierSort(list){
  return list.slice().sort((a,b)=>
       _somCmpRank(_somPaese(a),_somPaese(b),_PAESE_RANK)
    || _somCmpRank(a.regione||"",b.regione||"",_REGIONE_RANK)
    || (a.produttore||"").localeCompare(b.produttore||"","it",{sensitivity:"base"})
    || (a.nome||"").localeCompare(b.nome||"","it",{sensitivity:"base"})
    || ((parseInt(a.annata)||9999)-(parseInt(b.annata)||9999))
  );
}

function inferPaese(nazione, regione, zona){
  if(nazione && nazione.trim()) return nazione;
  // Prova prima regione, poi zona
  const candidates = [regione, zona].filter(Boolean);
  for(const candidate of candidates){
    const r = candidate.toLowerCase().trim()
      .normalize("NFD").replace(/[\u0300-\u036f]/g,"") // rimuove accenti per match più robusto
      .replace(/\s+/g," ");
    if(!r) continue;
    // Match esatto (con e senza normalizzazione accenti)
    if(_REGIONE_TO_PAESE[r]) return _REGIONE_TO_PAESE[r];
    if(_REGIONE_TO_PAESE[candidate.toLowerCase().trim()]) return _REGIONE_TO_PAESE[candidate.toLowerCase().trim()];
    // Match parziale su CONFINI DI PAROLA: evita falsi positivi tipo "bastia"⊃"asti".
    // Niente RegExp (verrebbe compilata ~400 volte per candidato) → boundary manuale.
    const _isw = c => (c>="a"&&c<="z")||(c>="0"&&c<="9");
    const _bounded = (hay,needle) => {
      if(!needle) return false;
      let i = hay.indexOf(needle);
      while(i!==-1){
        const before = i===0 ? "" : hay[i-1];
        const after  = i+needle.length>=hay.length ? "" : hay[i+needle.length];
        if(!_isw(before) && !_isw(after)) return true;
        i = hay.indexOf(needle, i+1);
      }
      return false;
    };
    const keys = Object.keys(_REGIONE_TO_PAESE);
    for(const key of keys){
      const normKey = key.normalize("NFD").replace(/[\u0300-\u036f]/g,"");
      if(_bounded(r, normKey) || _bounded(normKey, r)) return _REGIONE_TO_PAESE[key];
    }
  }
  return "";
}

function fmt(n){return _eur.format(n||0)}
function fmtN(n,d=2){return (d===0?_num0:d===1?_num1:_num2).format(n||0)}
// Arrotonda al €0.50 superiore (per prezzi visualizzati, non dati grezzi)
function round50(n){return Math.ceil(n||0)}
function fmtRound(n){return fmt(round50(n))}
function today(){return new Date().toISOString().split("T")[0]}
// Display date ISO (YYYY-MM-DD[...]) → gg/mm/aaaa. Fallback: input invariato. NON usare per chiavi/confronti.
function _fmtDataIT(v){
  var s=String(v||""); var m=s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? (m[3]+"/"+m[2]+"/"+m[1]) : s;
}
// "YYYY-MM" → "Mese Anno" (it). Fallback: input invariato.
function _meseLabelIT(ym){
  var m=String(ym||"").match(/^(\d{4})-(\d{2})$/); if(!m) return String(ym||"");
  var mesi=["Gennaio","Febbraio","Marzo","Aprile","Maggio","Giugno","Luglio","Agosto","Settembre","Ottobre","Novembre","Dicembre"];
  var i=parseInt(m[2],10)-1;
  return (mesi[i]||m[2])+" "+m[1];
}
// ── SKU referenza (codice breve, immutabile, visibile solo in scheda) ──
const SKU_PREFIX = CONFIG.skuPrefix; // prefisso SKU referenze Palinurobar. Override via window.CM_CONFIG.skuPrefix.
function _skuNum(s){ const m=String(s||"").match(/(\d+)\s*$/); return m?parseInt(m[1]):0; }
function _nextSku(){ let mx=0; wines.forEach(w=>{const n=_skuNum(w.sku); if(n>mx)mx=n;}); return SKU_PREFIX+String(mx+1).padStart(4,"0"); }
function esc(v){return `"${String(v??'').replace(/"/g,'""')}"`}
function h(s){return String(s??'').replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}

function calcValore(w){
  if(w.lots?.length) return w.lots.reduce((s,l)=>s+(parseFloat(l.prezzoAcq)||0)*(parseInt(l.qtyRimanente)||0),0);
  return (parseFloat(w.prezzoAcq)||0)*(parseInt(w.giacenza)||0);
}
function calcValoreIva(w){
  if(w.lots?.length) return w.lots.reduce((s,l)=>s+(parseFloat(l.prezzoAcq)||0)*(1+(parseInt(l.iva)||22)/100)*(parseInt(l.qtyRimanente)||0),0);
  return calcValore(w)*(1+(parseInt(w.iva)||22)/100);
}
function calcPrezzoMedioLotti(w){
  if(!w.lots?.length) return parseFloat(w.prezzoAcq)||0;
  const totQty=w.lots.reduce((s,l)=>s+(parseInt(l.qtyRimanente)||0),0);
  if(!totQty) return parseFloat(w.prezzoAcq)||0;
  return w.lots.reduce((s,l)=>s+(parseFloat(l.prezzoAcq)||0)*(parseInt(l.qtyRimanente)||0),0)/totQty;
}
function calcCostoIvaBottiglia(w){
  return calcPrezzoMedioLotti(w)*(1+(parseInt(w.iva)||22)/100);
}
function calcMargineBottiglia(w){
  const carta=parseFloat(w.prezzoCarta)||0;
  const c=calcCostoIvaBottiglia(w);
  if(!carta||!c) return null;
  return carta-c;
}
function calcMarginePerc(w){
  const carta=parseFloat(w.prezzoCarta)||0;
  const c=calcCostoIvaBottiglia(w);
  if(!carta||!c) return null;
  return ((carta-c)/carta)*100;
}
function calcValoreCarta(w){return (parseFloat(w.prezzoCarta)||0)*(parseInt(w.giacenza)||0)}
// Costo unitario NETTO di un carico: usa il costo del lotto se stampato su
// prezzoAcqLotto, altrimenti ripiega sul costo corrente della scheda (potenz.
// svalutato → vedi diagnostica "Classifica Fornitori" in Plancia). Unico punto
// di verita': ogni consumer (P&L, plancia, export) deve passare da qui.
function costoCarico(m,w){ return parseFloat(m?.prezzoAcqLotto)||parseFloat(w?.prezzoAcq)||0; }
// ── VENDITA AL CALICE ────────────────────────────────────────────────────────
// Calici per bottiglia: valore in scheda (caliciBt) o, se assente, formato/125 ml
// (0,75 L → 6). Lo scarico a calice registra il RICAVO dei calici venduti
// (m.calici × prezzo calice fotografato) e toglie dalla giacenza solo le
// bottiglie effettivamente APERTE (m.qty, intero): la bottiglia lascia il
// magazzino quando si stappa, il resto resta in w.caliciAperta (calici già
// versati dalla bottiglia aperta). Costo merce = bottiglie aperte × costo.
function _caliciBt(w){
  const n=parseInt(w&&w.caliciBt); if(n>0) return n;
  const f=parseFloat(w&&w.formato)||0.75;
  return Math.max(1, Math.round(f*1000/(parseFloat(CONFIG.mlCalice)||125)));
}
function _caliciPiano(w, n){
  const cpb=_caliciBt(w), prima=Math.max(0,parseInt(w&&w.caliciAperta)||0);
  let aperta=prima, bt=0;
  for(let i=0;i<n;i++){ if(aperta<=0||aperta>=cpb){ bt++; aperta=0; } aperta++; }
  return {cpb, prima, dopo:aperta, bt};
}
function calcRicavoMovimento(m,w){
  // Quartino: m.calici = volume scalato (in calici), il ricavo è a quartino.
  if(m && (parseInt(m.quartini)||0)>0){
    const pq = (m.prezzoQuartinoSnap!=null) ? (parseFloat(m.prezzoQuartinoSnap)||0) : (parseFloat(w?.prezzoQuartino)||0);
    return (parseInt(m.quartini)||0)*pq;
  }
  if(m && (parseInt(m.calici)||0)>0){
    const pc = (m.prezzoCaliceSnap!=null) ? (parseFloat(m.prezzoCaliceSnap)||0) : (parseFloat(w?.prezzoCalice)||0);
    return (parseInt(m.calici)||0)*pc;
  }
  // Prezzo carta FOTOGRAFATO allo scarico (m.prezzoCartaSnap): i mesi già chiusi
  // non si muovono se domani si ripreza il vino. Fallback al prezzo corrente solo
  // per i movimenti storici privi dello snapshot.
  const carta = (m && m.prezzoCartaSnap!=null) ? (parseFloat(m.prezzoCartaSnap)||0) : (parseFloat(w?.prezzoCarta)||0);
  return (parseInt(m.qty)||0)*carta;
}
// ── SERVIZIO AL BANCO ────────────────────────────────────────────────────────
// Ricavo accessorio (somministrazione), separato dal prezzo del vino. Regole:
//  · il valore viene FOTOGRAFATO sul movimento (m.servizio) al momento dello
//    scarico → se domani l'importo cambia, i mesi già chiusi non si muovono;
//  · per i movimenti storici privi del campo vale CONFIG.servizioDal: prima di
//    quella data il servizio è 0, così i periodi già mandati al commercialista
//    restano identici;
//  · non si applica a carichi, rettifiche e fallate (non sono vendite).
function servizioUnit(m){
  if(m && m.servizio!=null) return parseFloat(m.servizio)||0;
  const base=parseFloat(CONFIG.servizioBottiglia)||0;
  if(!base) return 0;
  const d=(m&&m.data)||"";
  if(CONFIG.servizioDal && d && d < CONFIG.servizioDal) return 0;
  return base;
}
function calcServizioMovimento(m){
  if(!m || m.tipo!=="scarico") return 0;
  return (parseInt(m.qty)||0) * servizioUnit(m);
}
// H2: snapshot servizio IN SCRITTURA. Simmetrico a servizioUnit: se la data
// dello scarico precede CONFIG.servizioDal fotografa 0, così un movimento
// retrodatato non introduce servizio dove i periodi chiusi ne sono privi.
function _servizioSnap(data){
  const base=parseFloat(CONFIG.servizioBottiglia)||0;
  if(!base) return 0;
  if(CONFIG.servizioDal && data && data < CONFIG.servizioDal) return 0;
  return base;
}
// H1: coerenza FIFO. Se dopo una deplezione resta quantità non allocata ai lotti
// (drift lotti↔giacenza) avvisa e logga wineId + qty mancante, senza bloccare.
function _fifoShort(wineId, wineName, rem){
  if(rem>0){
    console.warn(`[FIFO] Copertura lotti insufficiente: wineId=${wineId} qtyMancante=${rem}`);
    notify(`Lotti FIFO incompleti per ${wineName||wineId}: ${rem} bt non tracciate`,"err");
  }
}
// Ricavo complessivo incassato dal cliente = vino a prezzo carta + servizio.
function calcRicavoTotaleMovimento(m,w){ return calcRicavoMovimento(m,w) + calcServizioMovimento(m); }
// Scorporo IVA da un importo lordo (prezzi al pubblico = IVA inclusa).
function _scorporo(lordo, aliquota){
  const a=parseFloat(aliquota)||0;
  const imp=lordo/(1+a/100);
  return { imp, iva: lordo-imp };
}

// M7: usa costoUnitarioIva salvato al momento dello scarico se presente,
// altrimenti fallback alla media ponderata lotti corrente (movimenti storici pre-fix).
function calcCostoMovimento(m,w){
  if(m.costoUnitarioIva) return m.qty * m.costoUnitarioIva;
  return m.qty * calcCostoIvaBottiglia(w||{});
}
// ─── DELTA GIACENZA/FIFO (import-seed-safe) ──────────────────────────────────
// Modificano SOLO il valore corrente del vino, senza azzerare la base seeded.
// _reverseMovEffect: annulla l'effetto di un movimento già applicato.
// _applyMovEffect: applica l'effetto di un movimento.
// Ritornano un NUOVO oggetto vino (immutabile).
function _reverseMovEffect(w, mov){
  if(mov&&mov.tipo==="scarico-stornato") return {...w}; // effetto già neutralizzato dallo storno
  const q=parseInt(mov.qty)||0; if(q<=0) return {...w};
  let giac=parseInt(w.giacenza)||0;
  let lots=(w.lots||[]).map(l=>({...l}));
  const _adds = mov.tipo==="carico" || mov.tipo==="trasferimento-entrata" || (_isRettifica(mov.tipo) && mov.segno!=="-");
  if(_adds){
    const li=lots.findIndex(l=>l.id===mov.id+"_lot");
    if(li>=0){ giac-=(parseInt(lots[li].qtyRimanente)||0); lots.splice(li,1); }
    else giac-=q;
    giac=Math.max(0,giac);
  } else {
    giac+=q; let rem=q;
    for(const l of lots){ if(rem<=0)break; const cons=(parseInt(l.qtyCaricata)||0)-(parseInt(l.qtyRimanente)||0); if(cons<=0)continue; const add=Math.min(rem,cons); l.qtyRimanente=(parseInt(l.qtyRimanente)||0)+add; rem-=add; }
  }
  return {...w,giacenza:giac,lots};
}
function _applyMovEffect(w, mov){
  if(mov&&mov.tipo==="scarico-stornato") return {...w};
  const q=parseInt(mov.qty)||0; if(q<=0) return {...w};
  let giac=parseInt(w.giacenza)||0;
  let lots=(w.lots||[]).map(l=>({...l}));
  const _adds = mov.tipo==="carico" || mov.tipo==="trasferimento-entrata" || (_isRettifica(mov.tipo) && mov.segno!=="-");
  if(_adds){
    const pAcq=costoCarico(mov,w);
    lots=[...lots,{id:mov.id+"_lot",data:mov.data,fattura:mov.fattura||"",fornitore:mov.fornitore||"",prezzoAcq:pAcq,iva:w.iva||22,qtyCaricata:q,qtyRimanente:q}];
    giac+=q;
  } else {
    let rem=q;
    lots=lots.map(l=>{if(rem<=0||l.qtyRimanente<=0)return l;const c=Math.min(rem,l.qtyRimanente);rem-=c;return{...l,qtyRimanente:l.qtyRimanente-c};});
    giac=Math.max(0,giac-q);
  }
  return {...w,giacenza:giac,lots};
}
function calcMargin(w){
  const a=parseFloat(w.prezzoAcq)||0, c=parseFloat(w.prezzoCarta)||0;
  if(!a||!c) return null;
  return ((c-a)/a*100);
}
function badge(t){return `<span class="badge badge-${t||'default'}">${h(t||'')}</span>`}
// Rettifica giacenza: alza/abbassa la giacenza (segno +/−) SENZA impatto sul denaro
// (non è né spesa né ricavo). "correzione" mantenuto come alias retro-compatibile.
function _isRettifica(t){ return t==="rettifica"||t==="correzione"; }
// ─── PROVENIENZA DEI CARICHI: INVENTARIO vs ACQUISTO ─────────────────────────
// Regola operativa: un carico creato a mano dalla sezione Carico/Scarico è un
// semplice ingresso in inventario — le bottiglie sono già in casa, non c'è
// esborso. Un carico generato da un ordine ricevuto è un acquisto vero.
// I movimenti creati dalla ricezione ordine portano origine:"ordine" + ordineId;
// per lo storico precedente a questi campi si riconoscono dalla nota
// "Da ordine …" o da una fattura riconducibile a un ordine (stessa euristica di
// listCarichiSospetti). Comportamento predefinito su tutti e tre i locali:
// una referenza caricata a mano è entrata in cantina, non è stata comprata
// nell'esercizio corrente. Si disattiva con CONFIG.caricoManualeNonSpesa:false.
// CONFIG.caricoInizialeFino ("YYYY-MM-DD") è una rete di sicurezza per azzerare
// il pregresso: forza a inventario i carichi fino a quella data, MA non tocca
// quelli nati da un ordine ricevuto — un acquisto vero resta un costo anche se
// retrodatato dentro la finestra.
// Le rettifiche (± giacenza) non sono né acquisto né vendita: restano fuori da
// acquisti, ricavi e cash-flow perché il tipo movimento non è carico/scarico.
const CARICO_MANUALE_NON_SPESA = CONFIG.caricoManualeNonSpesa !== false;
const CARICO_INIT_FINO = String(CONFIG.caricoInizialeFino||"").trim();
function _daOrdine(m){
  if(!m) return false;
  if(m.origine==="ordine" || m.ordineId) return true;
  const note=String(m.note??"").trim().toLowerCase();
  if(note.startsWith("da ordine")) return true;
  const kf=String(m.fattura??"").trim().toLowerCase();
  if(!kf) return false;
  return (orders||[]).some(o=>[o.numeroFattura,o.fattura].some(f=>String(f??"").trim().toLowerCase()===kf));
}
function _isCaricoIniziale(m){
  if(!m || m.tipo!=="carico") return false;
  if(m.inventarioIniziale===true) return true;   // marcatura manuale esplicita
  if(_daOrdine(m)) return false;                 // da ordine = acquisto, sempre
  if(CARICO_INIT_FINO && (m.data||"") <= CARICO_INIT_FINO) return true;
  return CARICO_MANUALE_NON_SPESA;
}
function _isAcquisto(m){ return !!m && !m.deleted && m.tipo==="carico" && !_isCaricoIniziale(m); }
function _movVis(m){ const t=m&&m.tipo;
  if(t==="scarico-stornato") return {s:"",i:ic("undo"),c:"var(--txt4)"};
  if(t==="scarico") return {s:"-",i:ic("arrowDown"),c:"var(--txt2)"};
  if(t==="trasferimento-uscita") return {s:"-",i:ic("arrowDown"),c:"#5AC8FA"};
  if(t==="trasferimento-entrata") return {s:"+",i:ic("arrowUp"),c:"#5AC8FA"};
  if(_isRettifica(t)) return {s:(m.segno==="-"?"-":"+"),i:"\u00b1",c:"#5AC8FA"};
  return {s:"+",i:ic("arrowUp"),c:"#30D158"}; }
function margColor(mp){return mp===null?"var(--txt4)":mp>=50?"#30D158":mp>=30?"var(--amber)":"#FF453A"}

// ─── PRICE HISTORY ────────────────────────────────────────────────────────────
function _trackPriceChange(wine, newAcq, newCarta, source){
  const oldAcq  = parseFloat(wine.prezzoAcq)||0;
  const oldCarta= parseFloat(wine.prezzoCarta)||0;
  const na = newAcq  !== null ? (parseFloat(newAcq)||0)  : oldAcq;
  const nc = newCarta!== null ? (parseFloat(newCarta)||0) : oldCarta;
  if(na===oldAcq && nc===oldCarta) return wine;
  const entry={
    data: today(), ts: Date.now(), source: source||"manuale",
    prezzoAcq: na, prezzoCarta: nc,
    prevAcq: oldAcq, prevCarta: oldCarta
  };
  return {...wine, priceHistory:[...(wine.priceHistory||[]), entry]};
}

// ─── SUPABASE + PERSISTENCE ───────────────────────────────────────────────────
let _sb = null; // Supabase client instance
const DB_USER = CONFIG.dbUser; // fallback partizione (usato da _effectiveDbUser). Override via window.CM_CONFIG.dbUser.

function _setDbStatus(state, label){
  const dot = document.getElementById("db-dot");
  const lbl = document.getElementById("db-label");
  if(dot){ dot.className = "db-dot " + state; }
  if(lbl){ lbl.textContent = label; }
  const dbDiv = document.getElementById("db-status");
  if(dbDiv) dbDiv.style.cursor = state==="err" ? "pointer" : "default";
  // Sync mobile indicator
  const mobDot = document.getElementById("mob-db-dot");
  const mobLbl = document.getElementById("mob-db-label");
  if(mobDot) mobDot.className = "db-dot " + state;
  if(mobLbl) mobLbl.textContent = label;
  // Sync topbar indicator
  const topDot = document.getElementById("topbar-dot");
  const topLbl = document.getElementById("topbar-sync-label");
  if(topDot) topDot.className = "db-dot " + state;
  if(topLbl) topLbl.textContent = label;
  try{ _syncWatch(state, label); }catch(e){}
}

function _initSupabase(){
  _ensureAuthButton();
  try{
    const url = localStorage.getItem(_lsKey("sb_url"));
    const key = localStorage.getItem(_lsKey("sb_key"));
    if(!url||!key){ _sb=null; _setDbStatus("off","Solo locale"); return false; }
    _sb = supabase.createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: _lsKey("auth")     // per-locale: Osteria e Portland condividono l'origine github.io
      }
    });
    _authWire();                       // FASE 2b: idrata sessione persistita + listener (no-op safe su client v1)
    return true;
  }catch(e){ _sb=null; _setDbStatus("err","Errore init"); return false; }
}

// ── DB CONFIG MODAL ──────────────────────────────────────────────────────────
function saveTipologie(){
  const val = document.getElementById("cfg-tipologie").value;
  const arr = val.split("\n").map(s=>s.trim()).filter(Boolean);
  if(!arr.length) return notify("Inserisci almeno una tipologia","err");
  TIPOLOGIE.length = 0;
  arr.forEach(t=>TIPOLOGIE.push(t));
  _saveTipologie();
  notify("Tipologie aggiornate");
  render();
}
function resetTipologie(){
  TIPOLOGIE.length = 0;
  TIPOLOGIE_DEFAULT.forEach(t=>TIPOLOGIE.push(t));
  _saveTipologie();
  document.getElementById("cfg-tipologie").value = TIPOLOGIE.join("\n");
  notify("Tipologie ripristinate");
  render();
}
function openDbConfig(){
  document.getElementById("cfg-url").value = localStorage.getItem(_lsKey("sb_url"))||"";
  document.getElementById("cfg-key").value = localStorage.getItem(_lsKey("sb_key"))||"";
  document.getElementById("cfg-tipologie").value = TIPOLOGIE.join("\n");
  document.getElementById("cfg-test-result").textContent = "";
  document.getElementById("db-config-backdrop").classList.remove("hidden");
}
function closeDbConfig(e){
  if(e&&e.target!==document.getElementById("db-config-backdrop")) return;
  document.getElementById("db-config-backdrop").classList.add("hidden");
}
async function testDbConnection(){
  const url = _sanitizeSupabaseUrl(document.getElementById("cfg-url").value);
  const key = document.getElementById("cfg-key").value.trim();
  document.getElementById("cfg-url").value = url;
  const el = document.getElementById("cfg-test-result");
  if(!url||!key){ el.innerHTML='<span style="color:#FF453A">Inserisci URL e Anon Key</span>'; return; }
  el.innerHTML='<span style="color:var(--amber)">'+ic("clock")+' Test in corso…</span>';
  try{
    const client = supabase.createClient(url, key);
    const { error } = await client.from("cm_wines").select("user_id").limit(1);
    if(error) throw error;
    el.innerHTML='<span style="color:#30D158">'+ic("checkCircle")+' Connessione OK — tabella cm_wines trovata</span>';
  }catch(e){
    el.innerHTML=`<span style="color:#FF453A">${ic("x")} ${h(e.message||"Connessione fallita")}</span>`;
  }
}
function _sanitizeSupabaseUrl(url){
  // Rimuove automaticamente path aggiunti per errore (/rest/v1/, /auth/v1/, ecc.)
  return url.trim().replace(/\/(rest|auth|storage|realtime)\/v\d+\/?$/, '').replace(/\/$/, '');
}
function saveDbConfig(){
  const url = _sanitizeSupabaseUrl(document.getElementById("cfg-url").value);
  const key = document.getElementById("cfg-key").value.trim();
  document.getElementById("cfg-url").value = url;
  localStorage.setItem(_lsKey("sb_url"), url);
  localStorage.setItem(_lsKey("sb_key"), key);
  document.getElementById("db-config-backdrop").classList.add("hidden");
  _initSupabase();
  if(_sb){ notify("Supabase configurato — ricarico dati…"); loadData(); }
  else notify("Config rimossa — modalità locale","err");
}

// ── FASE 2b: SUPABASE AUTH-READY (scaffolding) ───────────────────────────────
// Login OPZIONALE. La RLS resta `anon ALL using(true)` finché l'app non impone il
// login: questo layer prepara sessione + gate SOFT senza toccare le policy né la
// partizione dati. DB_USER = CONFIG.dbUser (default "palinurobar", overridabile).
const _authState = { user:null, session:null };

// true se l'utente ha scelto di richiedere il login prima di operare.
// Default OFF ⇒ happy-path anonimo invariato. Nessun effetto su RLS.
function _authRequired(){ return localStorage.getItem(_lsKey("auth_required"))==="1"; }

// Partizione dati (Fase 3 chiusa): tutti i 20 call-site DB passano da qui.
// Ritorna DB_USER (CONFIG.dbUser) salvo login richiesto + partizione attiva
// (cm_auth_partition=1), nel qual caso mappa _authState.user.id.
function _effectiveDbUser(){
  if(_authRequired() && _authState.user && localStorage.getItem(_lsKey("auth_partition"))==="1"){
    return _authState.user.id;
  }
  return DB_USER;
}

// Idrata la sessione persistita e registra il listener. No-op safe su client v1.
async function _authWire(){
  if(!_sb || !_sb.auth || typeof _sb.auth.getSession!=="function") return;
  try{
    const { data } = await _sb.auth.getSession();
    _authState.session = data?.session || null;
    _authState.user = data?.session?.user || null;
  }catch(_){ /* sessione assente: resta anonimo */ }
  if(typeof _sb.auth.onAuthStateChange==="function" && !_sb._authListenerAttached){
    _sb._authListenerAttached = true;
    _sb.auth.onAuthStateChange((_ev, session)=>{
      _authState.session = session || null;
      _authState.user = session?.user || null;
      _authRenderStatus();
    });
  }
  _authRenderStatus();
}

async function authSignIn(email, password){
  if(!_sb || !_sb.auth) return notify("Supabase non configurato","err");
  email=(email||"").trim();
  if(!email||!password) return notify("Email e password richieste","err");
  try{
    const { data, error } = await _sb.auth.signInWithPassword({ email, password });
    if(error) throw error;
    _authState.session = data.session; _authState.user = data.user;
    _authRenderStatus();
    notify("Login effettuato — "+h(email));
    _closeAuthModal();
  }catch(e){ notify(""+h(e.message||"Login fallito"),"err"); }
}

async function authSignOut(){
  if(!_sb || !_sb.auth) return;
  const _pend = _obCount();
  if(_pend){
    await _obPushLedger();
    if(_obCount()){ notify(""+_obCount()+" movimenti non ancora sul database: esci solo quando torna la rete","err"); return; }
  }
  try{ await _sb.auth.signOut(); }catch(_){}
  _authState.session=null; _authState.user=null;
  _authRenderStatus();
  notify("Logout effettuato");
  if(CONFIG.authEmail){ sessionStorage.removeItem("cm_logged"); setTimeout(()=>location.reload(), 400); }
}

function authWhoAmI(){ return _authState.user ? (_authState.user.email||_authState.user.id) : null; }

// Ruolo dell'account. Senza login ad account (password condivisa) tutto resta
// com'era: amministratore. app_metadata.role non e' modificabile dall'utente.
function _authRole(){
  if(!CONFIG.authEmail) return "admin";
  const u=_authState.user; if(!u) return "staff";
  const r=u.app_metadata && u.app_metadata.role;
  if(r==="admin"||r==="staff") return r;
  const em=String(u.email||"").toLowerCase();
  return (CONFIG.authAdmins||[]).map(x=>String(x).toLowerCase()).includes(em) ? "admin" : "staff";
}
function _isStaff(){ return _authRole()==="staff"; }

// Gate SOFT: se il login è richiesto e manca la sessione, apre il modal e blocca
// l'azione. Ritorna true se si può procedere. Da chiamare all'inizio delle
// operazioni sensibili quando (in futuro) si vorrà imporre l'auth.
function _authGuard(){
  if(!_authRequired()) return true;          // OFF di default: happy-path
  if(_authState.user) return true;
  openAuthModal();
  notify("Login richiesto per questa operazione","err");
  return false;
}

// ── Login modal (iniettato via JS: nessuna modifica all'HTML host richiesta) ──
function _ensureAuthModal(){
  if(document.getElementById("auth-backdrop")) return;
  const bd = document.createElement("div");
  bd.id = "auth-backdrop";
  bd.className = "modal-backdrop hidden";
  bd.innerHTML =
    '<div class="modal" style="max-width:360px">'
    + '<h3 style="margin:0 0 12px">'+ic("lock")+' Account</h3>'
    + '<div id="auth-who" style="font-size:13px;opacity:.8;margin-bottom:10px"></div>'
    + '<input id="auth-email" type="email" placeholder="email" autocomplete="username" '
    +   'style="width:100%;box-sizing:border-box;margin-bottom:8px;padding:8px">'
    + '<input id="auth-pw" type="password" placeholder="password" autocomplete="current-password" '
    +   'style="width:100%;box-sizing:border-box;margin-bottom:8px;padding:8px">'
    + '<div id="auth-msg" style="min-height:16px;font-size:13px;margin-bottom:8px"></div>'
    + '<div style="display:flex;gap:8px;justify-content:flex-end">'
    +   '<button type="button" onclick="_closeAuthModal()">Chiudi</button>'
    +   '<button type="button" id="auth-signout-btn" onclick="authSignOut()">Esci</button>'
    +   '<button type="button" onclick="authSignIn(document.getElementById(\'auth-email\').value,document.getElementById(\'auth-pw\').value)">Accedi</button>'
    + '</div>'
    + '<label style="display:block;margin-top:12px;font-size:13px;opacity:.75">'
    +   '<input type="checkbox" id="auth-require-chk" onchange="_authToggleRequired(this.checked)"> Richiedi login all\'avvio'
    + '</label>'
    + '</div>';
  bd.addEventListener("click", e=>{ if(e.target===bd) _closeAuthModal(); });
  document.body.appendChild(bd);
  const pw = bd.querySelector("#auth-pw");
  pw.addEventListener("keydown", e=>{ if(e.key==="Enter") authSignIn(
    document.getElementById("auth-email").value, pw.value); });
}
function openAuthModal(){
  _ensureAuthModal();
  document.getElementById("auth-require-chk").checked = _authRequired();
  _authRenderStatus();
  document.getElementById("auth-backdrop").classList.remove("hidden");
}
function _closeAuthModal(){
  const bd=document.getElementById("auth-backdrop");
  if(bd) bd.classList.add("hidden");
}
function _authToggleRequired(on){
  localStorage.setItem(_lsKey("auth_required"), on?"1":"0");
  notify(on?"Login richiesto all'avvio":"Login opzionale");
}
function _authRenderStatus(){
  const who = authWhoAmI();
  const el = document.getElementById("auth-who");
  if(el) el.textContent = who ? ("Connesso come "+who) : "Non connesso (accesso anonimo)";
  const so = document.getElementById("auth-signout-btn");
  if(so) so.style.display = who ? "" : "none";
  const btn = document.getElementById("auth-btn");
  if(btn){
    btn.innerHTML = who ? ic("lock")+" "+h(String(who).split("@")[0]) : ic("unlock");
    btn.title = who ? ("Account: "+who) : (_authRequired()?"Login richiesto":"Accesso anonimo");
  }
}

// Inietta il pulsante account nella topbar accanto a #db-status. Idempotente,
// no-op se l'host non espone #db-status. Nessuna modifica all'HTML richiesta.
function _ensureAuthButton(){
  if(document.getElementById("auth-btn")) return;
  const anchor = document.getElementById("db-status");
  if(!anchor) return;
  const btn = document.createElement("button");
  btn.id = "auth-btn";
  btn.type = "button";
  btn.innerHTML = ic("unlock");
  btn.title = "Account";
  btn.setAttribute("aria-label","Account");
  btn.style.cssText =
    "margin-left:8px;padding:2px 8px;line-height:1.6;font-size:13px;cursor:pointer;"
    + "background:transparent;border:1px solid var(--border,#333);border-radius:6px;"
    + "color:inherit;opacity:.85";
  btn.onmouseenter = ()=>{ btn.style.opacity="1"; };
  btn.onmouseleave = ()=>{ btn.style.opacity=".85"; };
  btn.onclick = openAuthModal;
  anchor.insertAdjacentElement("afterend", btn);
  _authRenderStatus();
}

// ── LOCAL BACKUP ──────────────────────────────────────────────────────────────
function _saveLocalBackup(snap){
  try{
    localStorage.setItem(_lsKey("wines"),JSON.stringify(snap?snap.wines:wines));
    localStorage.setItem(_lsKey("movements"),JSON.stringify(snap?snap.movements:movements));
    localStorage.setItem(_lsKey("fallate"),JSON.stringify(snap?snap.fallate:fallate));
    localStorage.setItem(_lsKey("alert_soglie"),JSON.stringify(snap?snap.soglie:alertSoglie));
    localStorage.setItem(_lsKey("orders"),JSON.stringify(snap?snap.orders:orders));
    localStorage.setItem(_lsKey("fatture"),JSON.stringify(fatture));
  }catch{}
  _obCapture();
}
// ── OUTBOX MOVIMENTI ─────────────────────────────────────────────────────────
// Incidente 21–23/09: scarichi registrati su una postazione mai arrivati sul
// ledger. loadData() sostituisce i movimenti con quelli remoti e riscrive la
// cache locale: tutto cio' che non era partito veniva cancellato in silenzio al
// primo caricamento riuscito. L'outbox e' una chiave separata che NESSUN
// caricamento sovrascrive: un movimento esce dall'outbox solo quando il ledger
// ne conferma la scrittura. Al caricamento i movimenti in outbox assenti dal
// remoto vengono ripristinati e reinviati.
function _obRead(){
  try{ const o=JSON.parse(localStorage.getItem(_lsKey("mov_outbox"))||"{}"); return (o&&typeof o==="object"&&!Array.isArray(o))?o:{}; }
  catch{ return {}; }
}
function _obWrite(o){
  try{ localStorage.setItem(_lsKey("mov_outbox"), JSON.stringify(o)); }
  catch(e){ console.error("[outbox] scrittura fallita:", e); }
}
function _obCount(){ return Object.keys(_obRead()).length; }
// id confermati sul ledger, persistiti: servono quando la sessione parte senza
// rete e la baseline in memoria e' vuota.
function _obPersistSynced(){
  try{ if(_movSyncBaseline && _movSyncBaseline.size) localStorage.setItem(_lsKey("mov_synced"), JSON.stringify([..._movSyncBaseline.keys()])); }catch{}
}
function _obCapture(){
  try{
    const base = (_movSyncBaseline && _movSyncBaseline.size) ? _movSyncBaseline : null;
    let ids = null;
    if(!base){
      try{ ids = new Set(JSON.parse(localStorage.getItem(_lsKey("mov_synced"))||"[]")); }catch{ ids = new Set(); }
      if(!ids.size) return; // nessun riferimento: non si puo' distinguere il nuovo dal vecchio
    }
    const ob = _obRead(), cur = new Set(), who = (typeof authWhoAmI==="function") ? authWhoAmI() : null;
    let ch = false;
    for(const m of (movements||[])){
      if(!m || !m.id) continue;
      cur.add(m.id);
      const nuovo = base ? !base.has(m.id) : !ids.has(m.id);
      const unsynced = base ? base.get(m.id) !== _movHash(m) : nuovo;
      if(!unsynced) continue;
      if(nuovo && !m.by && who) m.by = who;
      const j = JSON.stringify(m);
      if(!ob[m.id] || JSON.stringify(ob[m.id]) !== j){ ob[m.id] = JSON.parse(j); ch = true; }
    }
    // Fuori dall'outbox cio' che non e' piu' tra i movimenti (annullato prima
    // del sync, oppure gia' presente sul remoto e riallineato).
    for(const id of Object.keys(ob)) if(!cur.has(id)){ delete ob[id]; ch = true; }
    if(ch) _obWrite(ob);
  }catch(e){ console.error("[outbox] capture:", e); }
}
function _obConfirm(ids){
  if(!ids || !ids.length) return;
  const ob = _obRead(); let ch = false;
  for(const id of ids) if(ob[id]){ delete ob[id]; ch = true; }
  if(ch) _obWrite(ob);
}
// Ripristina in memoria i movimenti dell'outbox che il remoto non ha mai visto.
// rows = righe ledger (incluse le cancellate: una cancellazione remota vince).
function _obRecover(rows){
  const ob = _obRead(), ids = Object.keys(ob);
  if(!ids.length) return 0;
  const remote = new Set((rows||[]).map(r => r.id));
  // Gia' sul remoto: esce dall'outbox (le modifiche locali non ancora inviate
  // restano rilevate dalla baseline e rientrano alla prossima cattura).
  let pr = false;
  for(const id of ids) if(remote.has(id)){ delete ob[id]; pr = true; }
  if(pr) _obWrite(ob);
  const have = new Set((movements||[]).map(m => m.id));
  const add = ids.filter(id => !remote.has(id) && !have.has(id)).map(id => ob[id]).filter(m => m && m.id);
  if(add.length){
    movements = [...add, ...movements]
      .sort((a,b)=> (b.ts||0)-(a.ts||0) || String(b.data||"").localeCompare(String(a.data||"")));
    console.warn("[outbox] ripristinati", add.length, "movimenti mai arrivati sul ledger");
  }
  return add.length;
}
// Invio SOLO-LEDGER, indipendente dal blob: funziona anche in sola lettura,
// dopo un conflitto o un blocco del tripwire. INSERT ... ON CONFLICT DO NOTHING:
// non puo' sovrascrivere ne' far risorgere righe gia' presenti sul remoto.
let _obPushing = false;
async function _obPushLedger(){
  if(_obPushing || !_sb || (typeof navigator!=="undefined" && navigator.onLine===false)) return 0;
  const have = new Set((movements||[]).map(m => m.id));
  const rows = Object.values(_obRead()).filter(m => m && m.id && have.has(m.id));
  if(!rows.length) return 0;
  _obPushing = true;
  try{
    for(const c of _chunk(rows, 500)){
      const { error } = await _sb.from("cm_movements_ledger")
        .upsert(c.map(m => ({ id:m.id, user_id:_effectiveDbUser(), payload:m, deleted:false })), { onConflict:"id", ignoreDuplicates:true });
      if(error) throw error;
      _obConfirm(c.map(m => m.id));
      if(_movSyncBaseline && _movSyncBaseline.size) c.forEach(m => _movSyncBaseline.set(m.id, _movHash(m)));
    }
    _obPersistSynced();
    console.info("[outbox] inviati al ledger:", rows.length);
    return rows.length;
  }catch(e){ console.warn("[outbox] invio ledger fallito:", e?.message||e); return 0; }
  finally{ _obPushing = false; }
}
setInterval(function(){ if(_obCount()) _obPushLedger(); }, 30000);
if(typeof window!=="undefined") window.addEventListener("online", function(){ setTimeout(_obPushLedger, 800); });

function _loadLocalBackup(){
  try{const s=JSON.parse(localStorage.getItem(_lsKey("wines"))||"null");wines=(s||[]).map(v=>({...v,nazione:inferPaese(v.nazione,v.regione,v.zona)}))}catch{wines=[]}
  try{movements=JSON.parse(localStorage.getItem(_lsKey("movements"))||"[]")}catch{movements=[]}
  try{fallate=JSON.parse(localStorage.getItem(_lsKey("fallate"))||"[]")}catch{fallate=[]}
  try{alertSoglie=JSON.parse(localStorage.getItem(_lsKey("alert_soglie"))||"{}")}catch{alertSoglie={}}
  try{orders=JSON.parse(localStorage.getItem(_lsKey("orders"))||"[]")}catch{orders=[]}
  try{fatture=JSON.parse(localStorage.getItem(_lsKey("fatture"))||"[]")}catch{fatture=[]}
  _obRecover([]); // la cache non deve mai perdere cio' che e' ancora in outbox
  _migrateOrders();
  _migrateWines();
  _riparaReferenzeOrdini();
}
function _migrateOrders(){
  orders=orders.map(o=>{
    if(!o.referenze){
      return {...o,referenze:[{id:uid(),produttore:o.produttore||"",nomeVino:o.nomeVino||o.nome||"",tipologia:o.tipologia||"Rosso",prezzoAcq:o.prezzoAcq||0,iva:o.iva||22,qty:o.qty||1}]};
    }
    return o;
  });
}

function _migrateWines(){
  let changed = false;
  wines = wines.map(w => {
    let upd = {...w};
    // Imposta formato 0.75 a tutti i vini senza formato
    if(!upd.formato || upd.formato === ""){
      upd.formato = "0.75";
      changed = true;
    }
    // Arrotonda prezzoCarta all'intero se ha decimali
    const pc = parseFloat(upd.prezzoCarta)||0;
    if(pc > 0 && pc !== Math.round(pc)){
      upd.prezzoCarta = Math.round(pc);
      changed = true;
    }
    return upd;
  });
  // FIX T-B6: setTimeout per evitare chiamata pre-DOM al primo load
  if(changed) setTimeout(scheduleSave, 0);
}

// ── SUPABASE READ/WRITE ───────────────────────────────────────────────────────
// ── VERSION COUNTER (anti-sovrascrittura multi-dispositivo) ──────────────────
// Ogni salvataggio riuscito incrementa _localVersion. Prima di scrivere,
// _flushSave legge la versione remota: se è cambiata (un altro dispositivo ha
// salvato nel frattempo), avvisa l'utente invece di sovrascrivere silenziosamente.
let _localVersion = 0; // versione dell'ultimo caricamento/salvataggio riuscito

async function _sbUpsert(table, payload){
  if(!_sb) return;
  const { error } = await _sb.from(table).upsert(payload, {onConflict:"user_id"});
  if(error){ console.warn("Supabase upsert error:", table, error.message); throw error; }
}

// ── TOMBSTONE REFERENZE (cancellazioni autorevoli) ──────────────────────────
// cm_wines e' una riga sola per user_id: una postazione stantia che salva puo'
// reintrodurre un vino eliminato altrove. Il merge 3-vie ora rispetta la
// cancellazione remota, ma solo finche' la base comune e' affidabile: se una
// sessione riparte da backup locale o perde la base, il record risulta "creato
// localmente" e rientra lo stesso. cm_tombstones e' la rete di sicurezza:
// append-only lato client (policy solo SELECT+INSERT), quindi nessuna postazione
// puo' cancellare una cancellazione. Se la tabella non esiste il codice degrada
// in silenzio e resta operativo (stessa logica di cm_settings/cm_fatture).
let _tombTableOk = true;
let _tombstones = new Set();
async function _sbReadTombstones(){
  if(!_sb || !_tombTableOk) return null;
  try{
    const { data, error } = await _sb.from("cm_tombstones")
      .select("id").eq("user_id", _effectiveDbUser()).eq("entity","wine");
    if(error){ _tombTableOk=false; console.warn("[tombstones] lettura:", error.message); return null; }
    return new Set((data||[]).map(r=>r.id));
  }catch(e){ _tombTableOk=false; console.warn("[tombstones] lettura:", e&&e.message||e); return null; }
}
async function _sbWriteTombstones(items){
  if(!_sb || !_tombTableOk || !items || !items.length) return;
  try{
    const rows=items.map(it=>({ user_id:_effectiveDbUser(), entity:"wine", id:it.id, nome:it.nome||"" }));
    const { error } = await _sb.from("cm_tombstones")
      .upsert(rows, { onConflict:"user_id,entity,id", ignoreDuplicates:true });
    if(error){ _tombTableOk=false; console.warn("[tombstones] scrittura:", error.message); }
  }catch(e){ _tombTableOk=false; console.warn("[tombstones] scrittura:", e&&e.message||e); }
}
// Marca localmente e in remoto. Non blocca: la cancellazione locale avviene
// comunque, il tombstone e' solo il presidio contro la resurrezione.
function _tombstonaVini(items){
  (items||[]).forEach(it=>{ if(it && it.id) _tombstones.add(it.id); });
  _sbWriteTombstones(items);
}
// Filtro autorevole, applicato a ogni load, rebase e salvataggio.
function _stripTombstoned(arr){
  if(!_tombstones.size) return arr;
  const src=arr||[];
  const out=src.filter(w=>!_tombstones.has(w.id));
  if(out.length!==src.length) console.warn("[tombstones] scartate", src.length-out.length, "referenze gia' eliminate");
  return out;
}
async function _sbRead(table){
  if(!_sb) return null;
  const { data, error } = await _sb.from(table).select("data").eq("user_id", _effectiveDbUser());
  // FIX PERDITA DATI: in caso di ERRORE di lettura NON ritornare null (che a monte
  // diventerebbe [] e poi sovrascriverebbe la tabella vuota). Lancia, così
  // loadData/registraMovimentoMobile vanno in catch e mantengono il backup locale.
  if(error){ console.error(`_sbRead(${table}) error:`, error.message, error.code, error.details); throw error; }
  if(!data || data.length === 0) return null; // tabella legittimamente vuota
  // Se c'è una sola riga (caso normale) restituisce direttamente
  if(data.length === 1) return data[0].data ?? null;
  // Se ci sono più righe (struttura legacy divisa in attive/terminate), le unisce
  const merged = data.flatMap(row => {
    const d = row.data;
    if(Array.isArray(d)) return d;
    if(d && typeof d === 'object') return [d];
    return [];
  });
  console.warn(`_sbRead(${table}): trovate ${data.length} righe — unisco in un unico array di ${merged.length} elementi`);
  return merged.length > 0 ? merged : null;
}
async function _sbReadVersion(){
  if(!_sb) return null;
  try{
    const { data, error } = await _sb.from("cm_meta").select("version").eq("user_id", _effectiveDbUser()).maybeSingle();
    if(error) return null;
    return data?.version ?? 0;
  }catch{ return null; }
}
async function _sbWriteVersion(v){
  if(!_sb) return;
  try{
    await _sb.from("cm_meta").upsert({user_id:_effectiveDbUser(), version:v}, {onConflict:"user_id"});
  }catch{}
}

// ─── SESSIONE CON SCADENZA ───────────────────────────────────────────────────
// Un terminale lasciato aperto in sala per ore riprende con uno stato vecchio e,
// al primo salvataggio, lo propaga. Dopo INATTIVITA_MAX si forza il ricaricamento:
// la pagina riparte dal cloud e tutti i dispositivi convergono.
var INATTIVITA_MAX_MS = 2*60*60*1000; // 2 ore
let _lastActivity = Date.now(), _idleTimer = null;
function _touchActivity(){ _lastActivity = Date.now(); }
function _checkIdle(){
  if(Date.now()-_lastActivity < INATTIVITA_MAX_MS) return;
  // Non si ricarica con lavoro non salvato: prima si tenta il flush.
  if(typeof _unsyncedMovCount==="function" && _unsyncedMovCount()>0){
    try{ _flushSave(); }catch(e){}
    _touchActivity(); // riprova al giro successivo
    return;
  }
  location.reload();
}
function _initIdleWatch(){
  ["click","keydown","touchstart","visibilitychange"].forEach(ev=>{
    document.addEventListener(ev,()=>{
      if(ev==="visibilitychange" && document.visibilityState==="visible"){
        // Tornando in primo piano dopo molto tempo si rilegge subito il cloud.
        if(Date.now()-_lastActivity >= INATTIVITA_MAX_MS){ location.reload(); return; }
      }
      _touchActivity();
    },{passive:true});
  });
  if(_idleTimer) clearInterval(_idleTimer);
  _idleTimer=setInterval(_checkIdle,60*1000);
}

// ─── GIACENZA DERIVATA DAL LEDGER (fonte unica) ──────────────────────────────
// PROBLEMA STORICO: la giacenza viveva SOLO nel blob cm_wines. Con last-write-wins
// un terminale rimasto aperto (o tornato online) risalvava il blob vecchio e le
// bottiglie gia' scaricate "risuscitavano", mentre il ledger append-only aveva
// gia' registrato lo scarico. Stesso meccanismo per gli ordini modificati e per
// i trasferimenti gia' usciti ma ancora contati in casa.
// SOLUZIONE: la giacenza NON e' piu' un numero che si salva e si sovrascrive, ma
// il risultato di   seed + saldo_ledger.
//   · saldo_ledger = somma dei movimenti di quella referenza (append-only, non
//     torna mai indietro: un client vecchio non puo' cancellarne uno);
//   · seed = giacenza precedente all'inizio del ledger, calcolata UNA VOLTA e
//     poi congelata in w._giacSeed (serve per le referenze storiche, i cui
//     carichi sono anteriori al ledger e quindi non sommabili).
// Cosi' due terminali che divergono convergono sullo stesso numero, perche'
// partono dagli stessi movimenti.
function _ledgerDelta(m){
  if(!m || m.deleted) return 0;
  const q=parseInt(m.qty)||0;
  switch(m.tipo){
    case "carico": case "trasferimento-entrata": return q;
    case "scarico": case "trasferimento-uscita": case "fallata": return -q;
    case "rettifica": case "correzione": {
      if(q<0) return q;                       // qty gia' firmata
      return (m.segno==="-") ? -q : q;        // qty positiva + segno esplicito
    }
    default: return 0;
  }
}
function _saldoLedgerPerVino(){
  const map=new Map();
  (movements||[]).forEach(m=>{
    if(!m || m.deleted || !m.wineId) return;
    map.set(m.wineId,(map.get(m.wineId)||0)+_ledgerDelta(m));
  });
  return map;
}
// Referenze la cui storia nel ledger comincia dall'origine (c'e' almeno un
// carico o un'entrata): per queste il seed DEVE essere 0, altrimenti dedurlo
// dalla giacenza attuale cristallizzerebbe l'errore che stiamo correggendo
// (es. bottiglie gia' trasferite ma ancora contate in casa).
function _vinoConStoriaCompleta(){
  const set=new Set();
  (movements||[]).forEach(m=>{
    if(!m || m.deleted || !m.wineId) return;
    if(m.tipo==="carico"||m.tipo==="trasferimento-entrata") set.add(m.wineId);
  });
  return set;
}
// Riallinea i lotti alla giacenza ricalcolata, consumando in FIFO (o ripristinando
// sull'ultimo lotto) cosi' l'invariante giacenza === Somma(lots.qtyRimanente) regge.
function _riallineaLotti(w,giac){
  const lots=(w.lots||[]).map(l=>({...l}));
  if(!lots.length) return lots;
  let somma=lots.reduce((a,l)=>a+(parseInt(l.qtyRimanente)||0),0);
  let diff=giac-somma;
  if(diff===0) return lots;
  if(diff<0){ // consumo FIFO dal lotto piu' vecchio
    let resto=-diff;
    for(const l of lots){
      if(resto<=0) break;
      const d=Math.min(parseInt(l.qtyRimanente)||0,resto);
      l.qtyRimanente=(parseInt(l.qtyRimanente)||0)-d; resto-=d;
    }
  } else { // rientro: si ripristina sull'ultimo lotto, senza superare il caricato
    const l=lots[lots.length-1];
    l.qtyRimanente=(parseInt(l.qtyRimanente)||0)+diff;
  }
  return lots;
}
// Ritorna {cambiate, dettaglio[]} per poter loggare cosa e' stato corretto.
// UNICO punto autorizzato a cambiare la giacenza di una referenza fuori dai
// normali carichi/scarichi. Scrive un MOVIMENTO DI RETTIFICA firmato nel ledger
// e riallinea il seed, cosi' che la derivazione (seed + saldo) restituisca
// esattamente il valore voluto anche quando il saldo storico e' negativo.
// Ritorna il delta applicato (0 se nulla da fare).
function _rettificaGiacenzaLedger(wineId, target, nota, dataMov){
  const w=(wines||[]).find(x=>x.id===wineId);
  if(!w) return 0;
  const att=parseInt(w.giacenza)||0;
  const tgt=Math.max(0, parseInt(target)||0);
  const delta=tgt-att;
  if(delta===0) return 0;
  const mov={ id:uid(), wineId:w.id, wineName:w.nome, produttore:w.produttore||"",
    nazione:w.nazione||"", tipo:"rettifica", qty:Math.abs(delta), segno: delta<0?"-":"+",
    data:dataMov||today(), fattura:"", fornitore:"", note:nota||"Rettifica giacenza",
    origine:"rettifica", ts:Date.now() };
  movements=[mov,...movements];
  const saldo=(_saldoLedgerPerVino().get(w.id))||0;
  wines=wines.map(x=> x.id!==w.id ? x
    : {...x, _giacSeed: tgt-saldo, giacenza: tgt, lots:_riallineaLotti(x,tgt)});
  return delta;
}

// BUG 24/09 — "carichi e rettifiche che spariscono": con seed forzato a 0 sulle
// referenze con un carico nel ledger, un saldo storico negativo (piu' scarichi
// che carichi registrati) veniva clampato a 0 e si MANGIAVA ogni carico o
// rettifica successiva finche' il buco non era colmato (es. Preface: +1 x3 il
// 20/09, sempre 0). Inoltre una referenza pre-ledger con seed>0 perdeva la
// giacenza pregressa al primo nuovo carico.
// FIX: fino a GIAC_CUTOFF_TS la giacenza si calcola esattamente come prima
// (nessun numero attuale cambia); dopo, ogni movimento si applica in ordine
// (ts) a partire da quel valore, con clamp a 0 passo-passo: un buco storico
// non assorbe piu' i movimenti futuri. Deterministico: ogni postazione converge.
const GIAC_CUTOFF_TS = 1790271000000; // 2026-09-24 17:30 UTC
function _reconcileGiacenze(opts){
  const silent=!!(opts&&opts.silent);
  if(!_movV2Available) return {cambiate:0,dettaglio:[]}; // ledger inaffidabile: non si tocca nulla
  const saldi=_saldoLedgerPerVino();
  const perVino=new Map(); // wid -> {pre, completoPre, post[]}
  (movements||[]).forEach(m=>{
    if(!m || m.deleted || !m.wineId) return;
    let r=perVino.get(m.wineId);
    if(!r){ r={pre:0,completoPre:false,post:[]}; perVino.set(m.wineId,r); }
    const ts=parseInt(m.ts)||0;
    if(ts<=GIAC_CUTOFF_TS){
      r.pre+=_ledgerDelta(m);
      if(m.tipo==="carico"||m.tipo==="trasferimento-entrata") r.completoPre=true;
    } else r.post.push(m);
  });
  const dett=[];
  wines=(wines||[]).map(w=>{
    const saldo=saldi.get(w.id)||0;
    const r=perVino.get(w.id)||{pre:0,completoPre:false,post:[]};
    let seed=w._giacSeed;
    if(r.completoPre){
      seed=0; // storia intera nel ledger fino al cutoff
    } else if(seed===undefined||seed===null||isNaN(parseInt(seed))){
      // Referenza anteriore al ledger: si deduce il seed una volta sola, cosi'
      // la giacenza pregressa non va persa.
      seed=(parseInt(w.giacenza)||0)-saldo;
    }
    seed=parseInt(seed)||0;
    let nuova=Math.max(0,seed+r.pre);
    if(r.post.length){
      r.post.slice().sort((x,y)=>((parseInt(x.ts)||0)-(parseInt(y.ts)||0))||String(x.id).localeCompare(String(y.id)))
        .forEach(m=>{ nuova=Math.max(0,nuova+_ledgerDelta(m)); });
    }
    const vecchia=parseInt(w.giacenza)||0;
    if(nuova===vecchia && w._giacSeed!==undefined) return w;
    if(nuova!==vecchia) dett.push({nome:w.nome,annata:w.annata,da:vecchia,a:nuova});
    return {...w,_giacSeed:seed,giacenza:nuova,lots:_riallineaLotti(w,nuova)};
  });
  if(dett.length && !silent){
    console.warn("[giacenze] riallineate dal ledger:",dett);
  }
  return {cambiate:dett.length,dettaglio:dett};
}

// ─── MOVIMENTI: LEDGER APPEND-ONLY (cm_movements_ledger) ─────────────────────────
// I movimenti NON vivono più in un blob JSONB sovrascritto per intero (causa
// storica di perdita scarichi: un client "indietro" riscriveva tutto l'array,
// azzerando giorni di scarichi). Ora ogni movimento è una RIGA in cm_movements_ledger
// (upsert per id; cancellazione = tombstone deleted=true). La sincronizzazione è
// a DELTA rispetto a una baseline PER-SESSIONE: un client può scrivere solo le
// righe che conosce e tombstonare solo quelle che aveva caricato. Non può
// fisicamente azzerare la storia che non ha mai visto. Questo elimina alla radice
// la classe di bug "scarichi persi".
let _movSyncBaseline = new Map(); // id -> hash dello stato sincronizzato l'ultima volta
let _movV2Available = false;       // true se la tabella cm_movements_ledger esiste ed è usabile

function _movHash(m){
  // hash stabile e cheap: chiavi ordinate, così un edit cambia l'hash ma un
  // semplice riordino di proprietà non genera scritture inutili.
  try{ const k=Object.keys(m).sort(); return JSON.stringify(k.map(x=>[x,m[x]])); }
  catch{ return JSON.stringify(m); }
}
function _chunk(arr,n){ const o=[]; for(let i=0;i<arr.length;i+=n) o.push(arr.slice(i,i+n)); return o; }

// Riconosce l'errore "tabella inesistente" (v2 non ancora creata su Supabase).
function _isMissingTableErr(error){
  const code=(error&&error.code)||""; const msg=((error&&error.message)||"").toLowerCase();
  return code==="42P01" || code==="PGRST205" || code==="PGRST204"
    || msg.includes("does not exist") || msg.includes("could not find the table")
    || msg.includes("relation") && msg.includes("does not exist");
}

// Carica le righe (vive + tombstone) da cm_movements_ledger.
// Se la tabella non esiste ancora, ritorna {_missing:true} → l'app usa il blob legacy.
async function _loadMovementsV2(){
  // PostgREST tronca a max-rows (default 1000) senza segnalare errore: su una
  // partizione storica ampia il ledger arrivava mutilato e i movimenti oltre la
  // soglia sparivano dalla UI. Lettura paginata esplicita finché la pagina è piena.
  const PAGE = 1000, out = [];
  for(let from = 0; ; from += PAGE){
    const { data, error } = await _sb.from("cm_movements_ledger")
      .select("id,payload,deleted")
      .eq("user_id", _effectiveDbUser())
      .order("id", { ascending:true })
      .range(from, from + PAGE - 1);
    if(error){
      if(_isMissingTableErr(error)) return { _missing:true };
      console.error("[ledger] pagina", from, error.message, error.code, error.details);
      throw error; // pagina parziale = ledger inaffidabile → cache locale
    }
    if(!data || !data.length) break;
    out.push(...data);
    if(data.length < PAGE) break;
  }
  return out;
}

// Sincronizza i movimenti a DELTA verso cm_movements_ledger (append-only-safe).
// FASE 2: il ledger è la fonte unica. Se la tabella non è disponibile NON si
// ripiega più sul blob cm_movements: _flushMovementsV2 lancia (fail visibile).
async function _flushMovementsV2(){
  if(!_sb) return;
  if(!_movV2Available){
    // FASE 2: cm_movements_ledger è la FONTE UNICA. Se il ledger non è disponibile
    // NON ripieghiamo più sul blob cm_movements (storicamente disallineato: 463 vs
    // 869 → re-inietterebbe dati stantii). Falliamo in modo visibile: il chiamante
    // (try/catch di save) mostra "Errore sync" e il backup locale resta intatto.
    throw new Error("Ledger movimenti (cm_movements_ledger) non disponibile: salvataggio movimenti annullato");
  }
  const cur = new Map(movements.map(m => [m.id, _movHash(m)]));
  const upserts = movements.filter(m => _movSyncBaseline.get(m.id) !== cur.get(m.id));
  const deletes = [..._movSyncBaseline.keys()].filter(id => !cur.has(id));

  // ── TRIPWIRE ANTI-TOMBSTONE DI MASSA ────────────────────────────────────────
  // 1055 movimenti tombstonati in un colpo (23/07/2026): il ledger era stato
  // caricato, i movimenti in memoria si sono azzerati e il save successivo ha
  // letto la differenza come "cancellati tutti". Le giacenze avevano già un
  // guard (INTEGRITY_GUARD), i movimenti no. Una cancellazione legittima è
  // puntuale: qualche riga, non un intero storico. Oltre soglia si ABORTISCE la
  // sola parte di cancellazione — gli upsert restano, così il lavoro in corso
  // non si perde — e si avvisa in modo visibile.
  const baseN = _movSyncBaseline.size;
  const troppi = deletes.length >= MOV_DELETE_ABS && baseN > 0 && (deletes.length / baseN) >= MOV_DELETE_PCT;
  if(troppi){
    console.error("[ledger] cancellazione di massa BLOCCATA:", deletes.length, "su", baseN);
    notify(`Bloccata cancellazione di ${deletes.length} movimenti su ${baseN}: sembra un azzeramento accidentale, non una tua cancellazione. Storico intatto.`,"err");
  }
  for(const c of _chunk(upserts, 500)){
    const rows = c.map(m => ({ id:m.id, user_id:_effectiveDbUser(), payload:m, deleted:false }));
    const { error } = await _sb.from("cm_movements_ledger").upsert(rows, {onConflict:"id"});
    if(error) throw error;
    _obConfirm(c.map(m => m.id));
  }
  if(!troppi){
    for(const c of _chunk(deletes, 500)){
      const { error } = await _sb.from("cm_movements_ledger")
        .update({ deleted:true }).in("id", c).eq("user_id", _effectiveDbUser());
      if(error) throw error;
    }
  }
  // Se le cancellazioni sono state bloccate, le righe sospette restano nella
  // baseline: al prossimo salvataggio il guard rivaluta anziché dimenticarsene.
  _movSyncBaseline = troppi
    ? new Map([...cur, ...[...(_movSyncBaseline)].filter(([id]) => !cur.has(id))])
    : cur;
  _obPersistSynced();
}

// ── PUBLIC API ────────────────────────────────────────────────────────────────
let saveTimer = null;
// ── SAVE MUTEX ────────────────────────────────────────────────────────────────
// Evita race condition: se un'upsert verso Supabase è in volo e arriva una nuova
// modifica, il flag _savePending garantisce un secondo salvataggio non appena
// il primo si conclude — senza sovrascrivere lo stato con dati stantii.
let _saveInFlight = false; // true mentre awaita Promise.all verso Supabase
let _savePending  = false; // true se è arrivata almeno 1 modifica durante l'invio

// ── TRIPWIRE D'INTEGRITÀ PRE-SAVE ──────────────────────────────────────────────
// Due data-loss in un mese (512 azzerati, 848 svaniti) sono un pattern, non
// sfortuna: il blob wines è sovrascrivibile e un bug a monte può azzerarlo in
// massa. Questo guard confronta l'ultimo stato buono committato con quello che si
// sta per scrivere e BLOCCA il salvataggio AUTOMATICO se rileva un azzeramento/
// sparizione di massa. Il salvataggio MANUALE ("Sync forzato") NON è guardato:
// è l'override umano esplicito. Metti a false per disattivare del tutto.
let INTEGRITY_GUARD_ENABLED = true;
const INTEGRITY_ABS = 25;    // soglia assoluta: n. vini colpiti
const INTEGRITY_PCT = 0.20;  // soglia relativa: quota dei vini con giacenza
let _lastGoodWines = null;   // [{id,giacenza}] dell'ultimo stato committato/caricato
// Stato dell'ULTIMO TENTATIVO di salvataggio (anche fallito). E la baseline del
// guard: cosi _integrityCheck misura il delta della SINGOLA operazione invece
// della deriva cumulativa dall'ultimo commit riuscito (causa dell'incidente:
// baseline stantia -> ogni salvataggio successivo bloccato a catena).
let _lastAttemptWines = null;

function _snapWines(arr){ return (arr||[]).map(w=>({id:w.id,giacenza:parseFloat(w.giacenza)||0})); }

// Ritorna {block:boolean, reason:string}. prev = ultimo buono, next = da scrivere.
// Vini toccati da movimenti non ancora committati sul ledger: sono azzeramenti
// GIUSTIFICATI (scarico, rettifica). Il guard esiste contro l'azzeramento
// INSPIEGATO — una sessione corrotta che azzera senza movimenti a supporto.
function _wineIdsSpiegatiDaMovimenti(){
  const out=new Set();
  try{
    for(const m of (movements||[])){
      if(!m||!m.wineId) continue;
      if(_movSyncBaseline.get(m.id)===_movHash(m)) continue; // già sincronizzato
      out.add(m.wineId);
    }
  }catch{}
  return out;
}

function _integrityCheck(prev, nextWines, spiegati){
  if(!INTEGRITY_GUARD_ENABLED || !prev || !prev.length) return {block:false};
  const nextMap = new Map((nextWines||[]).map(w=>[w.id, parseFloat(w.giacenza)||0]));
  let azzerati=0, spariti=0, prevNonZero=0;
  for(const pw of prev){
    if(pw.giacenza>0) prevNonZero++;
    if(!nextMap.has(pw.id)){ if(pw.giacenza>0) spariti++; continue; }
    if(pw.giacenza>0 && nextMap.get(pw.id)<=0 && !(spiegati&&spiegati.has(pw.id))) azzerati++;
  }
  const colpiti = azzerati + spariti;
  if(prevNonZero>0 && colpiti>=INTEGRITY_ABS && colpiti/prevNonZero>=INTEGRITY_PCT){
    return {block:true, reason:`${azzerati} vini azzerati SENZA movimento + ${spariti} spariti su ${prevNonZero} con giacenza (${Math.round(colpiti/prevNonZero*100)}%)`};
  }
  return {block:false};
}

// ─── VISIBILITA DEL FALLIMENTO (banner bloccante) ────────────────────────────
// L'incidente non e stato causato dal blocco in se ma dal fatto che fosse
// SILENZIOSO: l'app continuava ad accettare movimenti mentre nulla arrivava sul
// cloud. Qui uno stato non sincronizzato diventa impossibile da non notare e,
// oltre la soglia di grazia, blocca la registrazione di nuovi movimenti.
const SYNC_PENDING_GRACE_MS = 15000; // "pending" fisiologico: 400ms. Oltre 15s = guasto.
const SYNC_ERR_GRACE_MS     = 0;     // "err" = allarme immediato
const SYNC_BYPASS_MS        = 5*60*1000;

let _syncState       = "off";
let _syncBadSince    = 0;
let _syncGraceMs     = 0;    // grazia congelata all'ingresso nello stato guasto
let _syncBypassUntil = 0;
let _pendingOps      = 0;
let _syncTicker      = null;
let _syncLastLabel   = "";
let _syncBannerSig   = "";
let _syncPrevPad     = null;

// Modifiche non ancora presenti sul ledger remoto (delta reale, non stimato).
function _unsyncedMovCount(){
  let n=0;
  try{
    const cur=new Set();
    for(const m of (movements||[])){
      if(!m||!m.id) continue;
      cur.add(m.id);
      if(_movSyncBaseline.get(m.id) !== _movHash(m)) n++;
    }
    for(const id of _movSyncBaseline.keys()) if(!cur.has(id)) n++;
  }catch(e){}
  return n;
}

function _syncBadFor(){ return _syncBadSince ? Date.now()-_syncBadSince : 0; }
function _syncAlarm(){
  if(!_syncBadSince) return false;
  // La grazia e quella congelata all'ingresso nel guasto: uno stato "sync"
  // transitorio (ritentativo in corso) non deve far sparire il banner ne
  // sbloccare i movimenti finche non arriva un "ok" vero.
  return _syncBadFor() >= _syncGraceMs;
}
function _syncBlocked(){
  // Database non ancora configurato (url/chiave assenti): non e' un guasto di
  // sincronizzazione, e' una installazione nuova. Bloccare qui impedirebbe di
  // arrivare al pannello dove si inseriscono le credenziali.
  if(_dbNonConfigurato()) return false;
  return _syncAlarm() && Date.now() > _syncBypassUntil;
}
function _dbNonConfigurato(){
  try{ return !localStorage.getItem(_lsKey("sb_url")) || !localStorage.getItem(_lsKey("sb_key")); }
  catch(e){ return true; }
}

function _syncWatch(state,label){
  _syncState=state; _syncLastLabel=label||"";
  if(state==="ok"){ _syncBadSince=0; _syncGraceMs=0; _pendingOps=0; _syncBypassUntil=0; }
  else if(state==="off"){ _syncBadSince=0; _syncGraceMs=0; }
  else if(state==="err"||state==="pending"){
    if(!_syncBadSince){ _syncBadSince=Date.now(); _syncGraceMs=(state==="err"?SYNC_ERR_GRACE_MS:SYNC_PENDING_GRACE_MS); }
    else if(state==="err") _syncGraceMs=SYNC_ERR_GRACE_MS; // un errore accerta il guasto: niente piu grazia
  }
  _syncRenderBanner();
  if(!_syncTicker) _syncTicker=setInterval(_syncRenderBanner,1000);
}

function _syncEnsureCss(){
  if(document.getElementById("cm-sync-banner-css")) return;
  const st=document.createElement("style"); st.id="cm-sync-banner-css";
  st.textContent=`
#cm-sync-banner{position:fixed;top:0;left:0;right:0;z-index:2147483000;background:#7f1d1d;color:#fff;
  font:600 13px/1.35 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:10px 14px;
  box-shadow:0 2px 14px rgba(0,0,0,.45);display:flex;flex-wrap:wrap;align-items:center;gap:10px}
#cm-sync-banner.bypass{background:#78350f}
#cm-sync-banner .cm-sb-txt{flex:1 1 260px;min-width:220px}
#cm-sync-banner .cm-sb-sub{display:block;font-weight:400;opacity:.9;font-size:13px;margin-top:2px}
#cm-sync-banner button{border:0;border-radius:6px;padding:7px 11px;font:600 12px/1 inherit;cursor:pointer;color:#fff;background:#b91c1c}
#cm-sync-banner button.pri{background:#fff;color:#7f1d1d}
#cm-sync-banner button.gh{background:transparent;box-shadow:inset 0 0 0 1px rgba(255,255,255,.45)}
#cm-sync-banner button:hover{filter:brightness(1.12)}
@keyframes cmSbFlash{0%,100%{filter:none}50%{filter:brightness(1.9)}}
#cm-sync-banner.flash{animation:cmSbFlash .28s 3}
@media print{#cm-sync-banner{display:none}}`;
  document.head.appendChild(st);
}

function _syncRenderBanner(){
  if(typeof document==="undefined"||!document.body) return;
  let el=document.getElementById("cm-sync-banner");
  if(!_syncAlarm() && !_dbNonConfigurato()){
    if(el){ el.remove(); document.body.style.paddingTop=_syncPrevPad||""; _syncBannerSig=""; }
    return;
  }
  _syncEnsureCss();
  const ms=_syncBadFor(), m=Math.floor(ms/60000), sec=Math.floor(ms/1000)%60;
  const dur = m ? m+"m "+sec+"s" : sec+"s";
  const movN=_unsyncedMovCount();
  const byp = Date.now() < _syncBypassUntil;
  const bypLeft = byp ? Math.ceil((_syncBypassUntil-Date.now())/1000) : 0;
  const sig=[dur,movN,_pendingOps,byp,_syncLastLabel,_dbNonConfigurato()].join("|");
  if(el && sig===_syncBannerSig) return;
  _syncBannerSig=sig;
  if(!el){
    el=document.createElement("div"); el.id="cm-sync-banner";
    if(_syncPrevPad===null) _syncPrevPad=document.body.style.paddingTop||"";
    document.body.appendChild(el);
  }
  if(_dbNonConfigurato()){
    el.className="bypass";
    el.innerHTML='<div class="cm-sb-txt">'+ic("gear")+' DATABASE NON CONFIGURATO'
      +'<span class="cm-sb-sub">Stai lavorando solo su questo dispositivo. Inserisci URL e chiave Supabase per collegare il gestionale.</span></div>'
      +'<button class="pri" onclick="openDbConfig()">Configura database</button>'
      +'<button class="gh" onclick="_syncDownloadBackup()">Scarica backup</button>';
    try{ document.body.style.paddingTop = el.offsetHeight+"px"; }catch(e){}
    return;
  }
  el.className = byp ? "bypass" : "";
  el.innerHTML =
    '<div class="cm-sb-txt">'+(byp?ic("alert")+" SBLOCCO TEMPORANEO ATTIVO ("+bypLeft+"s)":ic("stop")+" DATI NON SALVATI SUL CLOUD")+
    '<span class="cm-sb-sub">'+(_syncLastLabel||"Sincronizzazione fallita")+
      " \u2014 da "+dur+" \u00b7 "+_pendingOps+" modifiche in attesa \u00b7 "+movN+" movimenti non sul ledger"+
      (byp?" \u00b7 stai lavorando SOLO in locale":" \u00b7 registrazione movimenti BLOCCATA")+'</span></div>'+
    '<button class="pri" onclick="_syncRetry()">Riprova ora</button>'+
    '<button onclick="_syncBypass()">'+(byp?"Prolunga sblocco":"Sblocca 5 min")+'</button>'+
    '<button class="gh" onclick="_syncDownloadBackup()">Scarica backup</button>';
  try{ document.body.style.paddingTop = el.offsetHeight+"px"; }catch(e){}
}

function _syncRetry(){ try{ forceSave(); }catch(e){ notify("Retry fallito: "+e.message,"err"); } }

function _syncBypass(){
  if(!confirm("Sbloccare la registrazione dei movimenti per 5 minuti?\n\nI dati NON sono sul cloud: tutto quello che registri resta solo su questo dispositivo finche la sincronizzazione non riprende.\nNON ricaricare la pagina e NON chiudere il browser prima di aver risincronizzato.")) return;
  _syncBypassUntil = Date.now()+SYNC_BYPASS_MS;
  _syncBannerSig=""; _syncRenderBanner();
}

// Scialuppa: esporta lo stato locale prima di qualsiasi ricarica.
function _syncDownloadBackup(){
  try{
    const payload={ts:new Date().toISOString(),user:_effectiveDbUser(),version:_localVersion,
      wines,movements,orders,fallate,soglie:alertSoglie};
    const url=URL.createObjectURL(new Blob([JSON.stringify(payload)],{type:"application/json"}));
    const a=document.createElement("a");
    a.href=url; a.download="cantina-backup-"+_effectiveDbUser()+"-"+Date.now()+".json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),4000);
    notify("\ud83d\udcbe Backup locale scaricato");
  }catch(e){ notify("Export fallito: "+e.message,"err"); }
}

// Gate: chiamato dai punti di ingresso dei movimenti.
function _syncGate(azione){
  if(!_syncBlocked()) return true;
  _syncBannerSig=""; _syncRenderBanner();
  const el=document.getElementById("cm-sync-banner");
  if(el){ el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); window.scrollTo({top:0,behavior:"smooth"}); }
  notify("\ud83d\uded1 "+(azione||"Operazione")+" bloccata: "+_unsyncedMovCount()+" movimenti non sono sul cloud. Usa \"Riprova ora\" oppure sblocca consapevolmente dal banner rosso.","err");
  return false;
}

// ── MERGE 3-VIE (lavoro simultaneo da più computer) ──────────────────────────
// I blob wines/orders/fallate sono una riga sola per user_id: due postazioni che
// salvano insieme si sovrascrivono. Il gate di versione impediva la perdita di
// dati altrui, ma SCARTAVA la modifica locale ("uno dei due viene buttato fuori").
// Qui la modifica locale non si perde più: al conflitto si fa rebase sul remoto
// (diff locale rispetto alla baseline dell'ultimo sync, riapplicato sopra lo
// stato remoto) e si ritenta il salvataggio. Granularità: per record, ultimo
// scrittore vince solo sul SINGOLO record toccato da entrambi.
let _mergeBase = { wines:[], orders:[], fallate:[], soglie:{} };
let _rebaseTries = 0;
const _REBASE_MAX = 3;
function _setMergeBase(w,o,f,s_){
  try{ _mergeBase = JSON.parse(JSON.stringify({wines:w||[], orders:o||[], fallate:f||[], soglie:s_||{}})); }
  catch{ _mergeBase = { wines:[], orders:[], fallate:[], soglie:{} }; }
}
// base/local/remote = array di record con .id
function _merge3(base, local, remote){
  const bm=new Map((base||[]).map(x=>[x.id,JSON.stringify(x)]));
  const lm=new Map((local||[]).map(x=>[x.id,x]));
  const bo=new Map((base||[]).map(x=>[x.id,x]));            // base come oggetti
  const rm=new Map((remote||[]).map(x=>[x.id,x]));
  const out=new Map((remote||[]).map(x=>[x.id,x]));
  // CANCELLAZIONE REMOTA: un record presente nella base comune e assente dal
  // remoto e' stato eliminato da un'altra postazione. Mancava il caso simmetrico
  // di "eliminato localmente": il ramo "modificato localmente" qui sotto lo
  // reinseriva a ogni rebase => referenze che resuscitano. Guard: se dal remoto
  // manca una fetta enorme della base la lettura e' sospetta (parziale/mutilata)
  // e non si deduce nessuna cancellazione, altrimenti si svuota la cantina.
  const _mancantiRem=[...bm.keys()].filter(x=>!rm.has(x)).length;
  const _delRemOk = !(bm.size>0 && _mancantiRem>=MERGE_DEL_ABS && (_mancantiRem/bm.size)>=MERGE_DEL_PCT);
  if(!_delRemOk){
    console.warn("[merge3] cancellazioni remote IGNORATE:",_mancantiRem,"su",bm.size,"- lettura remota sospetta");
    // out parte dal remoto: i record intatti e assenti dal remoto sparirebbero
    // comunque. Con lettura sospetta si ripescano dalla base; il ciclo qui sotto
    // li sovrascrive con la versione locale dove c'e' stata una modifica.
    for(const [bid,brec] of bo) if(!rm.has(bid)) out.set(bid, brec);
  }
  for(const [id,rec] of lm){
    const b=bm.get(id);
    if(b===undefined){ out.set(id, rec); continue; }        // creato localmente
    if(_delRemOk && !rm.has(id)) continue;                  // eliminato sul remoto: la cancellazione vince
    if(JSON.stringify(rec)!==b){
      // Modificato localmente: il locale vince. Ma se il remoto e' cambiato su
      // campi DIVERSI dalla giacenza (es. anagrafica da un'altra postazione),
      // li fondo, proteggendo pero' SEMPRE la giacenza/lotti locali quando il
      // locale li ha toccati rispetto alla base (=> uno scarico non regredisce).
      const rrec=rm.get(id), brec=bo.get(id);
      if(rrec && brec && _hasGiacChange(brec,rec)){
        out.set(id, _mergePreserveGiac(rrec, rec, brec));
      } else {
        out.set(id, rec);
      }
    }
  }
  for(const id of bm.keys()) if(!lm.has(id)) out.delete(id); // eliminato localmente
  return [...out.values()];
}
// true se local ha cambiato giacenza (o lotti) rispetto alla base
function _hasGiacChange(base, local){
  if((base?.giacenza) !== (local?.giacenza)) return true;
  try{ return JSON.stringify(base?.lots||[]) !== JSON.stringify(local?.lots||[]); }
  catch{ return true; }
}
// Parte dal remoto (assorbe modifiche altrui su anagrafica/prezzi) ma forza
// giacenza e lotti al valore LOCALE: lo scarico locale non puo' essere annullato
// da un blob remoto piu' vecchio. Se il remoto ha ANCH'ESSO ridotto la giacenza
// (scarico da altra postazione), prende il minimo, cosi due scarichi concorrenti
// non si annullano a vicenda.
// ─── INVARIANTE giacenza === Σ lots[].qtyRimanente ──────────────────────────
function _sumLots(lots){ return (lots||[]).reduce((s,l)=>s+(parseInt(l.qtyRimanente)||0),0); }

// Applica un delta CON SEGNO ai lotti. Negativo → storno FIFO su qtyRimanente
// (mai sotto zero). Positivo → aggiunge un lotto di rettifica (_reco). NUOVO array.
function _applyDeltaToLots(lots, delta, meta){
  let out=(lots||[]).map(l=>({...l}));
  delta=Math.trunc(Number(delta)||0);
  if(delta===0) return out;
  if(delta<0){
    let rem=-delta;
    for(const l of out){ if(rem<=0)break; const q=parseInt(l.qtyRimanente)||0; if(q<=0)continue; const c=Math.min(rem,q); l.qtyRimanente=q-c; rem-=c; }
  } else {
    out.push({
      id:((meta&&meta.id)||("reco_"+Date.now().toString(36)+Math.random().toString(36).slice(2,6)))+"_lot",
      data:(meta&&meta.data)||new Date().toISOString().slice(0,10),
      fattura:(meta&&meta.fattura)||"reco-inv",
      fornitore:(meta&&meta.fornitore)||"",
      prezzoAcq:(meta&&meta.prezzoAcq)||0,
      iva:(meta&&meta.iva)||22,
      qtyCaricata:delta, qtyRimanente:delta, _reco:true
    });
  }
  return out;
}

// Forza l'invariante: Σlots === target. Riallinea i lotti al valore di giacenza
// (storno FIFO se in eccesso, lotto _reco se in difetto). Elimina i _reco a zero.
function _healLotsToGiac(lots, target, meta){
  target=Math.max(0, Math.trunc(Number(target)||0));
  let out=_applyDeltaToLots(lots, target-_sumLots(lots), meta);
  return out.filter(l=> !(l._reco && (parseInt(l.qtyRimanente)||0)<=0));
}

function _mergePreserveGiac(remote, local, base){
  // Assorbe dal remoto tutti i campi (anagrafica, prezzi) ma la giacenza/lotti
  // partono dal LOCALE. Se anche il remoto ha modificato la giacenza rispetto
  // alla base comune (scarico concorrente da un'altra postazione), applica
  // ENTRAMBI i delta: giacenza_finale = base + delta_locale + delta_remoto.
  // Cosi due scarichi su postazioni diverse si sommano invece di annullarsi,
  // e non si scende mai sotto zero.
  // I local.lots contengono GIÀ il delta locale. Qui assorbiamo SOLO il delta
  // remoto (scarico/carico da un'altra postazione) sui lotti, poi forziamo
  // l'invariante giacenza === Σlots così i tre layer non divergono mai.
  const out={...remote, giacenza: local.giacenza, lots:(local.lots||[]).map(l=>({...l}))};
  const rg=Number(remote.giacenza), lg=Number(local.giacenza), bg=Number(base.giacenza);
  if(Number.isFinite(rg)&&Number.isFinite(lg)&&Number.isFinite(bg)){
    const dLocal=lg-bg, dRemote=rg-bg;
    const finale=Math.max(0, bg + dLocal + dRemote);
    if(dRemote!==0){
      out.lots=_applyDeltaToLots(out.lots, dRemote, {
        prezzoAcq:parseFloat(remote.prezzoAcq)||0, iva:remote.iva||22,
        fornitore:remote.fornitore||"", fattura:"reco-merge"
      });
    }
    out.giacenza=finale;
    out.lots=_healLotsToGiac(out.lots, finale, {prezzoAcq:parseFloat(remote.prezzoAcq)||0, iva:remote.iva||22});
  } else {
    // Giacenze non numeriche: allinea comunque i lotti alla giacenza locale.
    out.lots=_healLotsToGiac(out.lots, parseInt(local.giacenza)||0, {prezzoAcq:parseFloat(remote.prezzoAcq)||0, iva:remote.iva||22});
  }
  return out;
}
function _merge3Obj(base, local, remote){
  const out={...(remote||{})};
  const b=base||{}, l=local||{};
  for(const k of Object.keys(l)) if(JSON.stringify(l[k])!==JSON.stringify(b[k])) out[k]=l[k];
  for(const k of Object.keys(b)) if(!(k in l)) delete out[k];
  return out;
}
// Ricarica lo stato remoto e ci riapplica sopra le modifiche locali non ancora
// salvate. Ritorna true se il rebase è riuscito.
async function _rebaseOnRemote(){
  const [rw, rf, rs, ro, rver, movRows] = await Promise.all([
    _sbRead("cm_wines"), _sbRead("cm_fallate"), _sbRead("cm_soglie"),
    _sbRead("cm_orders"), _sbReadVersion(), _loadMovementsV2()
  ]);
  const remoteWines = (rw ?? []).map(v=>({...v, nazione: inferPaese(v.nazione, v.regione, v.zona)}));
  wines       = _merge3(_mergeBase.wines,   wines,   remoteWines);
  wines       = _stripTombstoned(wines);
  fallate     = _merge3(_mergeBase.fallate, fallate, rf ?? []);
  orders      = _merge3(_mergeBase.orders,  orders,  ro ?? []);
  await _rebaseFatture();
  if(typeof _rebaseBar==="function") await _rebaseBar();
  alertSoglie = _merge3Obj(_mergeBase.soglie, alertSoglie, rs ?? {});
  // Movimenti: il ledger è già delta-safe. Assorbiamo le righe altrui che non
  // conosciamo, così giacenza e storico restano coerenti a schermo.
  if(movRows && !movRows._missing){
    _movV2Available = true;
    const live = movRows.filter(r=>!r.deleted);
    const known = new Set(movements.map(m=>m.id));
    const incoming = live.filter(r=>!known.has(r.payload.id)).map(r=>r.payload);
    if(incoming.length){
      movements = [...incoming, ...movements]
        .sort((a,b)=> (b.ts||0)-(a.ts||0) || String(b.data||"").localeCompare(String(a.data||"")));
    }
    _movSyncBaseline = new Map(live.map(r => [r.payload.id, _movHash(r.payload)]));
  }
  try{
    const remLoc = await _sbRead("cm_locale");
    if(remLoc && typeof remLoc==="object" && !Array.isArray(remLoc)){
      localeData = _merge3Obj(_localeBase, localeData, remLoc);
      _saveLocaleLocal(localeData);
      _localeBase = JSON.parse(JSON.stringify(localeData));
    }
  }catch{}
  _localVersion  = rver ?? _localVersion;
  // La giacenza si ricava dal ledger: un blob remoto piu' vecchio non puo' piu'
  // far risorgere bottiglie gia' scaricate.
  _reconcileGiacenze({silent:true});
  _lastGoodWines = _lastAttemptWines = _snapWines(remoteWines); // tripwire valutato contro il remoto vero
  // La base del merge deve rispecchiare il remoto MA con giacenza/lotti gia'
  // derivati dal ledger dalla riconciliazione qui sopra. Fissandola sul remoto
  // grezzo, ogni referenza toccata risultava "modificata localmente" per sempre:
  // al rebase successivo il locale vinceva sempre, ed e' la deriva che teneva in
  // vita i record cancellati da un'altra postazione.
  const _giacNow = new Map((wines||[]).map(w=>[w.id,w]));
  const _baseWines = (remoteWines||[]).map(rw2=>{
    const lw=_giacNow.get(rw2.id);
    return lw ? {...rw2, _giacSeed:lw._giacSeed, giacenza:lw.giacenza, lots:lw.lots} : rw2;
  });
  _setMergeBase(_baseWines, ro ?? [], rf ?? [], rs ?? {});
  _saveLocalBackup();
  return true;
}
// Re-render sicuro: mai mentre una scheda è aperta o si sta digitando.
function _renderIfIdle(){
  if(typeof modalWine!=="undefined" && modalWine) return;
  const a=document.activeElement;
  if(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
  if(_mobActive){ _renderMobList(); _renderMobLog(); updateSidebar(); } else render();
}

async function _flushSave(){
  saveTimer = null; // il debounce e' scattato: altrimenti beforeunload crede per sempre a un salvataggio in sospeso e blocca il ricaricamento
  if(_saveInFlight){ _savePending = true; return; } // accoda — non droppa

  if(!_sb){ return; }

  if(_degradedMode){
    // Sessione non allineata al remoto: il backup locale è già stato scritto da
    // scheduleSave, quindi il lavoro non si perde, ma NON lo si propaga.
    _setDbStatus("err","Sola lettura — "+_degradedMode);
    _obPushLedger(); // i movimenti sono append-only: partono anche in sola lettura
    if(!_degradedWarned){
      _degradedWarned = true;
      notify("Sola lettura: questa sessione non è allineata al database ("+_degradedMode+"). Modifiche salvate solo qui. Ricarica la pagina per riallinearti.","err");
    }
    return;
  }

  _saveInFlight = true;
  _savePending  = false;
  // Ultimo presidio: qualunque cosa abbia toccato il blob in memoria, cio' che
  // finisce sul cloud e' sempre la giacenza derivata dal ledger.
  wines = _stripTombstoned(wines); // una referenza eliminata non torna mai sul cloud
  try{ _reconcileGiacenze({silent:true}); }catch(e){ console.warn("[giacenze] riconciliazione saltata:",e); }
  _setDbStatus("sync","Sincronizzazione…");

  // Cattura snapshot immutabile DEEP dello stato corrente prima dell'await.
  // wines.slice() è shallow: gli oggetti dentro sono condivisi per riferimento.
  // JSON round-trip garantisce che mutazioni successive non inquinino lo snapshot.
  const snapshot = JSON.parse(JSON.stringify({
    wines, movements, fallate,
    soglie: alertSoglie,
    orders,
  }));

  try{
    // 1) GATE DI VERSIONE — PRIMA di scrivere qualsiasi cosa (blob O movimenti).
    //    Se la versione remota è più alta, questa sessione è stantia: non deve
    //    scrivere NIENTE. Scrivere solo i movimenti (come faceva l'ordine precedente)
    //    e poi scartare il blob faceva divergere giacenza e movimenti → è la causa
    //    degli "scarichi che resuscitano" (movimento salvato ma riduzione di giacenza
    //    persa). Ricarica lo stato coerente e chiedi di riapplicare.
    const remoteVersion = await _sbReadVersion();
    if(remoteVersion !== null && remoteVersion > _localVersion){
      // Un'altra postazione ha salvato: NON scartiamo la modifica locale, la
      // rebasiamo sopra lo stato remoto e ritentiamo (max _REBASE_MAX giri).
      _setDbStatus("sync","Unione modifiche da altra postazione…");
      if(_rebaseTries >= _REBASE_MAX){
        _rebaseTries = 0;
        _setDbStatus("err","Conflitto persistente");
        notify("Conflitto ripetuto con un'altra postazione: modifica NON salvata. Usa \"Sync forzato\".","err");
        _obPushLedger();
        _saveInFlight = false; _savePending = false;
        return;
      }
      _rebaseTries++;
      try{ await _rebaseOnRemote(); }
      catch(e){
        _rebaseTries = 0;
        _setDbStatus("err","Errore sync");
        notify("Impossibile leggere lo stato remoto — modifica tenuta in locale","err");
        _saveInFlight = false; _savePending = false;
        return;
      }
      _saveInFlight = false; _savePending = false;
      _renderIfIdle();
      return _flushSave(); // ritenta con la versione remota aggiornata
    }
    _rebaseTries = 0;

    // 1.5) TRIPWIRE — blocca il salvataggio AUTOMATICO se il blob sta per subire
    //      un azzeramento/sparizione di massa. Non scrive NIENTE (né blob né
    //      movimenti né versione): lo stato remoto buono resta intatto. Local
    //      backup è già stato fatto da scheduleSave, quindi nulla va perso in RAM.
    const _guard = _integrityCheck(_lastAttemptWines || _lastGoodWines, snapshot.wines, _wineIdsSpiegatiDaMovimenti());
    if(_guard.block){
      _setDbStatus("err","Salvataggio bloccato");
      notify(`Modifica sospetta bloccata: ${_guard.reason}. Nulla è stato scritto sul cloud. Se è VOLUTA, premi \"Sync forzato\"; altrimenti ricarica la pagina per recuperare i dati remoti.`,"err");
      console.warn("[INTEGRITY GUARD] blocked auto-save:", _guard.reason);
      _saveInFlight = false;
      _savePending  = false; // scarta la coda: non ri-tentare in automatico
      return;
    }
    // Superato il guard: questo stato diventa il riferimento del prossimo delta.
    // NON si aggiorna sul blocco, altrimenti un azzeramento di massa passerebbe
    // al tentativo successivo.
    _lastAttemptWines = _snapWines(snapshot.wines);

    // 2) MOVIMENTI PRIMA DEL BLOB. Inversione rispetto all'ordine originale.
    //    Il movimento è l'INTENTO ("ho scaricato 2 bottiglie"), la giacenza è una
    //    conseguenza calcolabile. Con il blob per primo, un fallimento a metà
    //    lasciava giacenze committate senza movimenti: irrecuperabile, perché non
    //    resta traccia di cosa era stato fatto. Con il ledger per primo il caso
    //    peggiore è un movimento senza giacenza aggiornata: ricostruibile, ed è
    //    esattamente ciò che serviva nell'incidente degli scarichi persi.
    //    _flushMovementsV2 è delta-safe e idempotente: se il blob fallisce e si
    //    ritenta, non duplica nulla.
    await _flushMovementsV2();

    // 3) BLOB (wines/fallate/soglie/orders) + versione. Il blob contiene la giacenza.
    const newVersion = (_localVersion||0) + 1;
    await Promise.all([
      _sbUpsert("cm_wines",    { user_id:_effectiveDbUser(), data:snapshot.wines }),
      _sbUpsert("cm_fallate",  { user_id:_effectiveDbUser(), data:snapshot.fallate }),
      _sbUpsert("cm_soglie",   { user_id:_effectiveDbUser(), data:snapshot.soglie }),
      _sbUpsert("cm_orders",   { user_id:_effectiveDbUser(), data:snapshot.orders }),
      _sbWriteVersion(newVersion),
    ]);
    _localVersion = newVersion;
    _lastGoodWines = _lastAttemptWines = _snapWines(snapshot.wines); // stato buono committato
    _setMergeBase(snapshot.wines, snapshot.orders, snapshot.fallate, snapshot.soglie);
    _setDbStatus("ok","Sincronizzato");
  }catch(e){
    _setDbStatus("err","Errore sync");
    notify("Salvataggio remoto fallito — dati locali ok","err");
    _obPushLedger();
  }finally{
    _saveInFlight = false;
    if(_savePending){ _savePending = false; _flushSave(); }
  }
}

function scheduleSave(){
  clearTimeout(saveTimer);
  _pendingOps++;      // contatore modifiche non ancora confermate dal cloud
  _saveLocalBackup(); // backup locale ottimistico e immediato (sincrono)
  _setDbStatus("pending","Da sincronizzare…"); // PATCH: indica stato pendente
  saveTimer = setTimeout(_flushSave, 400);
}

async function forceSave(){
  clearTimeout(saveTimer);
  if(!_sb){ notify("Nessuna connessione Supabase","err"); return; }
  if(_degradedMode){
    // Override umano ammesso, ma mai silenzioso: qui si sovrascrive il remoto
    // con dati potenzialmente più vecchi.
    notify("Sessione non allineata ("+_degradedMode+"): ricarica la pagina prima di sincronizzare, oppure usa Sync forzato dopo un caricamento riuscito.","err");
    return;
  }
  _setDbStatus("sync","Sincronizzazione…");
  // Snapshot immutabile DEEP prima dell'await
  const snapshot = JSON.parse(JSON.stringify({
    wines, movements, fallate,
    soglie: alertSoglie,
    orders,
  }));
  try{
    _saveLocalBackup(snapshot);
    await _flushMovementsV2(); // ledger prima del blob: l'intento è la cosa da salvare per prima
    await Promise.all([
      _sbUpsert("cm_wines",    { user_id:_effectiveDbUser(), data:snapshot.wines }),
      _sbUpsert("cm_fallate",  { user_id:_effectiveDbUser(), data:snapshot.fallate }),
      _sbUpsert("cm_soglie",   { user_id:_effectiveDbUser(), data:snapshot.soglie }),
      _sbUpsert("cm_orders",   { user_id:_effectiveDbUser(), data:snapshot.orders }),
    ]);
    const newVer = (_localVersion||0) + 1;
    await _sbWriteVersion(newVer);
    _localVersion = newVer;
    _lastGoodWines = _lastAttemptWines = _snapWines(snapshot.wines); // override umano → nuova baseline buona
    _setMergeBase(snapshot.wines, snapshot.orders, snapshot.fallate, snapshot.soglie);
    _setDbStatus("ok","Sincronizzato");
    notify("Sync forzato — dati inviati a Supabase");
  }catch(e){
    _setDbStatus("err","Errore sync");
    notify("Sync fallito: "+e.message,"err");
  }
}

async function loadData(){
  if(!_sb){
    _loadLocalBackup();
    _setDbStatus("off","Solo locale");
    if(_mobActive){ _renderMobList(); _renderMobLog(); updateSidebar(); } else render();
    return;
  }
  _setDbStatus("sync","Caricamento…");
  _movLedgerVuoto = 0;
  let _obRecuperati = 0;
  _degradedMode = ""; _degradedWarned = false;
  try{
    // allSettled: una tabella secondaria che fallisce (RLS mancante, timeout,
    // tabella assente) non deve più far collassare l'intero caricamento sul
    // backup locale. Solo cm_wines è critica: senza giacenze non si opera.
    const R = await Promise.allSettled([
      _sbRead("cm_wines"), _sbRead("cm_fallate"),
      _sbRead("cm_soglie"), _sbRead("cm_orders"), _sbReadVersion(),
      _loadMovementsV2()
    ]);
    const NAMI = ["cm_wines","cm_fallate","cm_soglie","cm_orders","cm_meta","cm_movements_ledger"];
    const degradate = [];
    R.forEach((r,i)=>{ if(r.status==="rejected"){
      degradate.push(NAMI[i]);
      console.error(`[loadData] ${NAMI[i]}:`, r.reason?.message||r.reason, r.reason?.code||"", r.reason?.details||"");
    }});
    if(R[0].status==="rejected") throw R[0].reason; // wines KO → backup locale
    const val = (i,def)=> R[i].status==="fulfilled" ? R[i].value : def;

    wines       = (val(0,[]) ?? []).map(v=>({...v, nazione: inferPaese(v.nazione, v.regione, v.zona)}));
    fallate     = val(1,null) ?? fallate ?? [];
    alertSoglie = val(2,null) ?? alertSoglie ?? {};
    orders      = val(3,null) ?? orders ?? [];
    await _loadFatture(); // tollerante: se cm_fatture manca resta il locale
    if(typeof _loadBar==="function") await _loadBar(); // modulo Bar (bar.js)
    _riparaReferenzeOrdini();
    _localVersion = val(4,null) ?? 0;

    // MOVIMENTI dal ledger append-only cm_movements_ledger = FONTE UNICA (Fase 2).
    const movRows = val(5, { _missing:true });
    if(movRows && movRows._missing){
      // Ledger non raggiungibile/assente: NON ripieghiamo sul blob cm_movements
      // (fonte disallineata/stantia). Cache locale in sola lettura: nessuna
      // scrittura movimenti finché il ledger non torna.
      _movV2Available = false;
      try{ movements = JSON.parse(localStorage.getItem(_lsKey("movements"))||"[]"); }catch{ movements = []; }
      _movSyncBaseline = new Map(); // baseline vuota → nessun delta scrivibile
      notify("Ledger movimenti non disponibile — movimenti in sola lettura (cache locale)","err");
    } else {
      const live = movRows.filter(r => !r.deleted);
      let cacheLoc = [];
      try{ cacheLoc = JSON.parse(localStorage.getItem(_lsKey("movements"))||"[]"); }catch{ cacheLoc = []; }
      if(live.length === 0 && Array.isArray(cacheLoc) && cacheLoc.length){
        // Ledger raggiungibile ma VUOTO mentre in cache locale c'è storico: quasi
        // sempre partizione disallineata (user_id diverso) o migrazione dal blob
        // legacy mai eseguita. Mostrare zeri sarebbe indistinguibile da "nessuna
        // vendita". Si tiene la cache, in SOLA LETTURA, e si urla.
        _movV2Available = false;
        movements = cacheLoc;
        _movSyncBaseline = new Map(); // baseline vuota → nessuna scrittura possibile
        _movLedgerVuoto = cacheLoc.length;
      } else {
        _movV2Available = true;
        // Primo avvio di questa versione: la cache locale puo' contenere movimenti
        // mai arrivati sul ledger (le versioni precedenti li perdevano qui).
        // Si passano all'outbox: _obRecover tiene solo quelli assenti dal remoto.
        if(!localStorage.getItem(_lsKey("mov_synced")) && Array.isArray(cacheLoc) && cacheLoc.length){
          const ob=_obRead(); let n=0;
          for(const m of cacheLoc) if(m && m.id && !ob[m.id]){ ob[m.id]=m; n++; }
          if(n) _obWrite(ob);
        }
        movements = live.map(r => r.payload)
          .sort((a,b)=> (b.ts||0)-(a.ts||0) || String(b.data||"").localeCompare(String(a.data||"")));
        _movSyncBaseline = new Map(live.map(r => [r.payload.id, _movHash(r.payload)]));
        _obPersistSynced();
        _obRecuperati = _obRecover(movRows);
      }
    }

    // Referenze eliminate: il tombstone e' autorevole e vince su qualunque blob.
    const _tomb = await _sbReadTombstones();
    if(_tomb) _tombstones = _tomb;
    wines = _stripTombstoned(wines);

    _migrateOrders();
    _migrateWines();
    // Riconciliazione all'avvio: allinea le giacenze ai movimenti reali PRIMA di
    // fissare la baseline, altrimenti si consoliderebbe uno stato gia' sbagliato.
    const _rec=_reconcileGiacenze();
    if(_rec.cambiate){
      notify(`${_rec.cambiate} giacenz${_rec.cambiate===1?"a riallineata":"e riallineate"} ai movimenti registrati`);
      scheduleSave();
    }
    if(_obRecuperati){
      _obPushLedger().then(n=>{ if(n) scheduleSave(); });
      setTimeout(()=>notify(`Recuperati ${_obRecuperati} moviment${_obRecuperati===1?"o":"i"} rimast${_obRecuperati===1?"o":"i"} su questo dispositivo — inviati al database`), 3200);
    }
    _lastGoodWines = _lastAttemptWines = _snapWines(wines); // baseline integrità = stato remoto appena caricato
    _setMergeBase(wines, orders, fallate, alertSoglie); // baseline per il merge 3-vie
    await _syncLocale(); // dati di fatturazione dal cloud
    await _syncSettings(); // tipologie + rubriche fornitori dal cloud
    _saveLocalBackup(); // update local cache with remote data
    if(_movLedgerVuoto){
      _setDbStatus("err","Ledger vuoto — movimenti in sola lettura");
      notify("Ledger remoto VUOTO ma "+_movLedgerVuoto+" movimenti in cache locale: verifica user_id/migrazione. Scritture movimenti bloccate.","err");
    } else if(degradate.length){
      _degradedMode = "tabelle non lette: "+degradate.join(", ");
      _setDbStatus("err","Parziale: "+degradate.join(", "));
      notify("Caricamento parziale — non leggibili: "+degradate.join(", "),"err");
    } else {
      _setDbStatus("ok","Connesso");
    }
    if(_mobActive){
      _renderMobList();
      if(wines.length === 0){
        const list = document.getElementById("mob-list");
        if(list && list.innerHTML === "") list.innerHTML = `<div style="text-align:center;padding:32px 24px;color:var(--txt4);font-size:12px;line-height:1.8">${ic("alert")} Supabase connesso ma nessun dato trovato.<br><span style="font-size:12px;opacity:.7">Verifica l'USER_ID nella config e le policy RLS.<br>Apri la console (F12) per i dettagli.</span></div>`;
      }
      _renderMobLog(); updateSidebar();
    } else render(); // re-render after async load
  }catch(e){
    const msg = e?.message || String(e);
    _degradedMode = "caricamento remoto fallito";
    console.error("[loadData] fallito:", msg, e?.code||"", e?.details||"", "| user_id:", _effectiveDbUser());
    _setDbStatus("err","Errore lettura: "+msg.slice(0,60));
    notify("DB non raggiungibile ("+msg.slice(0,80)+") — carico backup locale","err");
    _loadLocalBackup();
    if(_mobActive){ _renderMobList(); _renderMobLog(); updateSidebar(); } else render();
  }
}

// storico ordini filtri (in-memory, no persist)
var storicoQ="", storicoForn="", storicoDataDa="", storicoDataA="", storicoCat="";


function renderBulkBar(mode, allIds){
  if(selMode!==mode) return "";
  // Salva gli ID visibili nella variabile globale per toggleSelAll
  _selAllIds = allIds||[];
  const n=selIds.size;
  const deleteLabel = mode==="wines"?"Elimina vini":mode==="movimenti"?"Elimina movimenti":"Elimina ordini";
  const deleteFn = mode==="wines"?"bulkDeleteWines()":mode==="movimenti"?"bulkDeleteMovimenti()":"bulkDeleteOrdini()";
  const editFn = `openBulkEditModal('${mode}')`;
  return `<div class="bulk-bar" id="bulk-bar">
    <span class="bulk-bar-count" id="bulk-count">${n} selezionat${n===1?"o":"i"}</span>
    <div class="bulk-bar-actions" id="bulk-bar-actions">
      <button class="btn-danger${n===0?' bulk-btn-disabled':''}" id="bulk-btn-delete" onclick="${deleteFn}" ${n===0?'disabled':''}>${ic("trash")} ${deleteLabel}</button>
      <button class="btn-bulk-edit${n===0?' bulk-btn-disabled':''}" id="bulk-btn-edit" onclick="${editFn}" ${n===0?'disabled':''}>${ic("edit")} Modifica campi</button>
      ${mode==='wines'?`<button class="btn-bulk-edit${n===0?' bulk-btn-disabled':''}" id="bulk-btn-ordine" onclick="creaBasiOrdineDatiSelezionati()" ${n===0?'disabled':''} style="background:rgba(48,209,88,.12);border-color:rgba(48,209,88,.3);color:#30D158">${ic("cart")} Crea Basi Ordine</button>`:''}
    </div>
    <button class="btn-cancel-sel" onclick="exitSel()">${ic("x")} Annulla selezione</button>
  </div>`;
}

// ─── NOTIFICATION ─────────────────────────────────────────────────────────────
function notify(msg,type="ok"){
  clearTimeout(notifTimer);
  const el=document.getElementById("notif");
  el.textContent=msg; el.className=type; el.style.display="flex";
  notifTimer=setTimeout(()=>{el.style.display="none"},3000);
}

// ─── LOGIN ───────────────────────────────────────────────────────────────────
function togglePw(){
  const i=document.getElementById("pw-input");
  i.type=i.type==="password"?"text":"password";
}

// Rate limiting: 3 tentativi falliti → lockout 30s (raddoppia ad ogni ciclo, max 10min)
var _loginRL = { attempts:0, lockedUntil:0, cooldown:30 };
function _isLoginLocked(){
  if(_loginRL.lockedUntil && Date.now() < _loginRL.lockedUntil) return true;
  if(_loginRL.lockedUntil && Date.now() >= _loginRL.lockedUntil){
    _loginRL.lockedUntil=0; _loginRL.attempts=0;
  }
  return false;
}
function _loginLockoutTick(){
  const err=document.getElementById("pw-err");
  const btn=document.querySelector(".login-box button[onclick*='doLogin']")||document.querySelector(".login-box button:last-of-type");
  const remaining=Math.ceil((_loginRL.lockedUntil-Date.now())/1000);
  if(remaining<=0){
    if(err) err.textContent="Password errata.";
    if(btn){ btn.disabled=false; btn.textContent="Accedi"; btn.style.opacity=""; }
    return;
  }
  if(err) err.textContent=`Troppi tentativi. Riprova tra ${remaining}s`;
  if(btn) btn.textContent=`Attendi ${remaining}s`;
  setTimeout(_loginLockoutTick, 1000);
}

// Ingresso nell'app dopo un login valido (password condivisa o account).
function _enterApp(){
  sessionStorage.setItem("cm_logged","1");
  document.getElementById("login-screen").style.display="none";
  _applySidebarState();
  if(!_sb) _initSupabase();
  if(_isMobile()){
    enterMobileMode();
    loadData();
  } else {
    const app=document.getElementById("app");
    app.classList.remove("hidden"); app.style.display="flex";
    loadData(); go("dashboard");
  }
}
// Schermata di login in modalita' account: aggiunge il campo email.
function _loginEmailUi(){
  if(!CONFIG.authEmail || document.getElementById("em-input")) return;
  const pw=document.getElementById("pw-input"); if(!pw) return;
  const row=pw.closest(".form-row"); if(!row) return;
  const r=document.createElement("div"); r.className="form-row";
  r.innerHTML='<label class="form-label">Email</label><input type="email" id="em-input" class="form-input" placeholder="nome@email.it" autocomplete="username" autocapitalize="off" spellcheck="false">';
  row.parentNode.insertBefore(r,row);
  r.querySelector("input").addEventListener("keydown",e=>{ if(e.key==="Enter") pw.focus(); });
}
async function _doLoginEmail(){
  const err=document.getElementById("pw-err");
  const email=(document.getElementById("em-input")?.value||"").trim().toLowerCase();
  const password=document.getElementById("pw-input").value;
  if(!email||!password){ err.textContent="Inserisci email e password."; err.classList.remove("hidden"); return; }
  if(!_sb) _initSupabase();
  if(!_sb){ err.textContent="Database non configurato su questo dispositivo."; err.classList.remove("hidden"); return; }
  const btn=document.querySelector(".login-box .btn-primary");
  if(btn){ btn.disabled=true; btn.textContent="Accesso…"; }
  try{
    const { data, error } = await _sb.auth.signInWithPassword({ email, password });
    if(error) throw error;
    _authState.session=data.session; _authState.user=data.user; _authRenderStatus();
    err.classList.add("hidden");
    _enterApp();
  }catch(e){
    const box=document.querySelector(".login-box");
    box.classList.add("shake"); setTimeout(()=>box.classList.remove("shake"),400);
    document.getElementById("pw-input").value="";
    err.textContent = /invalid/i.test(e?.message||"") ? "Email o password non corrette." : ("Accesso non riuscito: "+(e?.message||"rete assente"));
    err.classList.remove("hidden");
  }finally{
    if(btn){ btn.disabled=false; btn.textContent="Accedi"; }
  }
}

async function doLogin(){
  if(CONFIG.authEmail) return _doLoginEmail();
  if(_isLoginLocked()){ _loginLockoutTick(); return; }

  const pw=document.getElementById("pw-input").value;
  const enc=new TextEncoder();
  const buf=await crypto.subtle.digest("SHA-256",enc.encode(pw));
  const hash=Array.from(new Uint8Array(buf)).map(b=>b.toString(16).padStart(2,"0")).join("");
  if(hash===PASSWORD_HASH){
    _loginRL.attempts=0; _loginRL.lockedUntil=0; _loginRL.cooldown=30;
    _initSupabase();
    _enterApp();
  } else {
    _loginRL.attempts++;
    const err=document.getElementById("pw-err"); err.classList.remove("hidden");
    const box=document.querySelector(".login-box");
    box.classList.add("shake"); setTimeout(()=>box.classList.remove("shake"),400);
    document.getElementById("pw-input").value="";
    if(_loginRL.attempts>=3){
      _loginRL.lockedUntil=Date.now()+(_loginRL.cooldown*1000);
      _loginRL.cooldown=Math.min(_loginRL.cooldown*2, 600); // max 10min
      _loginRL.attempts=0;
      const btn=document.querySelector(".login-box button[onclick*='doLogin']")||document.querySelector(".login-box button:last-of-type");
      if(btn){ btn.disabled=true; btn.style.opacity="0.5"; }
      _loginLockoutTick();
    } else {
      err.textContent=`Password errata. Tentativo ${_loginRL.attempts}/3.`;
    }
  }
}
document.getElementById("pw-input").addEventListener("keydown",e=>{if(e.key==="Enter")doLogin()});

// ── PROTEZIONE USCITA: flush pendente su pagehide/beforeunload ───────────────
// Se saveTimer è attivo (debounce non scattato) e l'utente chiude/ricarica la
// pagina, i dati sarebbero persi su Supabase (localStorage è già aggiornato).
// pagehide è più affidabile di beforeunload su mobile Safari.
window.addEventListener("pagehide", () => {
  if(saveTimer){ clearTimeout(saveTimer); }
  // Tenta flush sincrono via sendBeacon se disponibile, altrimenti localStorage è già ok
  if(_sb && typeof navigator.sendBeacon === "function"){
    const snap = {
      wines: wines, movements: movements, fallate: fallate,
      orders: orders, soglie: alertSoglie
    };
    // sendBeacon non supporta JSON arbitrario verso Supabase — salviamo almeno localStorage
    _saveLocalBackup(snap);
  }
});
window.addEventListener("beforeunload", (e) => {
  if(saveTimer){
    // C'è un save pendente non ancora inviato a Supabase
    e.preventDefault();
    e.returnValue = "Ci sono modifiche non ancora sincronizzate con il database. Attendere un momento prima di chiudere.";
    // Tenta flush immediato (non garantito ma aumenta la probabilità)
    clearTimeout(saveTimer);
    _flushSave();
    return e.returnValue;
  }
});

// ─── SIDEBAR COLLAPSE ─────────────────────────────────────────────────────────
var _sidebarCollapsed = localStorage.getItem(_lsKey("sidebar_collapsed")) === "1";
function toggleSidebar(){
  _sidebarCollapsed = !_sidebarCollapsed;
  localStorage.setItem(_lsKey("sidebar_collapsed"), _sidebarCollapsed ? "1" : "0");
  _applySidebarState();
}
function _applySidebarState(){
  const sb = document.getElementById("sidebar");
  const main = document.getElementById("main");
  const icon = document.getElementById("sidebar-toggle-icon");
  if(_sidebarCollapsed){
    sb.classList.add("collapsed");
    main.classList.add("sidebar-collapsed");
    if(icon) icon.innerHTML = ic("chevronRight");
  } else {
    sb.classList.remove("collapsed");
    main.classList.remove("sidebar-collapsed");
    if(icon) icon.innerHTML = ic("chevronLeft");
  }
}

// ─── NAVIGATION ───────────────────────────────────────────────────────────────
// ─── ICONE UI (SVG monocromatiche, tratto sottile, colore = currentColor) ─────
// Seguono il tema del locale senza asset esterni. ic(nome) → markup inline.
const _IC={
 chart:'<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
 bottle:'<path d="M10 2h4M10.5 2v4.5C8.5 7.5 8 9 8 11v10a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V11c0-2-.5-3.5-2.5-4.5V2"/><path d="M8 14h8"/>',
 glass:'<path d="M7 2h10l-.6 6.2A4.4 4.4 0 0 1 12 12a4.4 4.4 0 0 1-4.4-3.8z"/><path d="M12 12v8M8 22h8M7.4 6h9.2"/>',
 box:'<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
 swap:'<path d="M7 20V4M3 8l4-4 4 4M17 4v16M13 16l4 4 4-4"/>',
 alert:'<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17.5v.01"/>',
 cart:'<path d="M3 4h2l2.4 11h11L21 7H6"/><circle cx="9" cy="19.5" r="1.5"/><circle cx="17" cy="19.5" r="1.5"/>',
 truck:'<path d="M2 6h12v10H2zM14 10h4l3 3v3h-7"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
 download:'<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
 euro:'<path d="M18 6.5A7 7 0 1 0 18 17.5M4 10h9M4 14h9"/>',
 gear:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
 list:'<path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
 search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
 edit:'<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13 7 4 4"/>',
 trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
 check:'<path d="m5 12 5 5L20 7"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',
 minus:'<path d="M5 12h14"/>'
};
function ic(n,cls){ return `<svg class="ic${cls?" "+cls:""}" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${_IC[n]||""}</svg>`; }
const _NAV_IC={gruppo:"layers",dashboard:"chart",inventario:"bottle",movimenti:"swap",fallate:"alert",ordini:"cart",trasferimenti:"truck",export:"download",amministrazione:"euro",bar:"glass",impostazioni:"gear"};
Object.assign(_IC,{
 checkCircle:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
 clipboard:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h4"/>',
 inbox:'<path d="M3 13h5l1.5 3h5l1.5-3h5"/><path d="M5 5h14l2 8v6H3v-6z"/>',
 upload:'<path d="M12 15V3M7 8l5-5 5 5M4 21h16"/>',
 save:'<path d="M5 3h11l4 4v14H4V3z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>',
 refresh:'<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 3v5h5M4 13a8 8 0 0 0 14.3 4.9L20 16M20 21v-5h-5"/>',
 file:'<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 13h8M9 17h6"/>',
 x:'<path d="M6 6l12 12M18 6 6 18"/>',
 dot:'<circle cx="12" cy="12" r="5" fill="currentColor" stroke="none"/>',
 gift:'<rect x="3" y="8" width="18" height="4"/><path d="M5 12v9h14v-9M12 8v13M12 8c-2-4-5-4-5-2s3 2 5 2c2 0 5 0 5-2s-3-2-5 2"/>',
 snow:'<path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 2 3-2M9 20l3-2 3 2"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 stop:'<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
 note:'<path d="M4 4h16v11l-5 5H4z"/><path d="M15 20v-5h5M8 9h8M8 13h5"/>',
 scale:'<path d="M12 3v18M7 21h10M4 7h16M4 7l-2.5 6a3 3 0 0 0 5 0zM20 7l-2.5 6a3 3 0 0 0 5 0z"/>',
 trend:'<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
 factory:'<path d="M3 21V10l6 4v-4l6 4V4h6v17z"/><path d="M7 17h2M12 17h2M17 17h2"/>',
 mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
 receipt:'<path d="M5 2h14v20l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/>',
 lock:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
 unlock:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>',
 grape:'<circle cx="12" cy="9" r="2.5"/><circle cx="8.5" cy="12.5" r="2.5"/><circle cx="15.5" cy="12.5" r="2.5"/><circle cx="12" cy="16" r="2.5"/><path d="M12 6.5V2l3 2"/>',
 adjust:'<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
 print:'<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/>',
 folder:'<path d="M3 5h6l2 3h10v12H3z"/>',
 thermo:'<path d="M10 14V4a2 2 0 0 1 4 0v10a4 4 0 1 1-4 0z"/><path d="M12 9v8"/>',
 tool:'<path d="M15 4a5 5 0 0 0-4.6 7L3 18.4 5.6 21l7.4-7.4A5 5 0 0 0 20 9l-3 3-3-1-1-3z"/>',
 trophy:'<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4a4 4 0 0 0 4 4M16 6h4a4 4 0 0 1-4 4M12 13v4M8 21h8M9 17h6"/>',
 target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
 pause:'<circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/>',
 sparkle:'<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
 home:'<path d="M3 11 12 4l9 7M5 10v10h14V10"/>',
 building:'<path d="M3 21h18M4 10h16M12 3l9 5H3zM6 10v11M10 10v11M14 10v11M18 10v11"/>',
 bulb:'<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
 eye:'<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
 globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
 link:'<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
 plug:'<path d="M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0zM12 17v5"/>',
 tag:'<path d="M3 12V3h9l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
 dotGreen:'<circle cx="12" cy="12" r="5" fill="#30D158" stroke="none"/>',
 dotRed:'<circle cx="12" cy="12" r="5" fill="#FF453A" stroke="none"/>',
 dotYellow:'<circle cx="12" cy="12" r="5" fill="#FFD60A" stroke="none"/>',
 chevronLeft:'<path d="m15 6-6 6 6 6"/>',
 chevronRight:'<path d="m9 6 6 6-6 6"/>',
 undo:'<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
 external:'<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
 bell:'<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
 ruler:'<path d="M3 17 17 3l4 4L7 21z"/><path d="m7 13 2 2M10 10l2 2M13 7l2 2"/>',
 zap:'<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
 keyboard:'<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
 backspace:'<path d="M21 5H9l-6 7 6 7h12z"/><path d="m12 9 6 6M18 9l-6 6"/>',
 hex:'<path d="M12 2.5 20.5 7.3v9.4L12 21.5l-8.5-4.8V7.3z"/>',
 arrowDown:'<path d="M12 4v15M6 13l6 6 6-6"/>',
 arrowUp:'<path d="M12 20V5M6 11l6-6 6 6"/>',
 layers:'<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>'
});
// Emoji → icona. Conversione a runtime sul DOM (MutationObserver): copre ogni
// sezione, modale, notifica e il mobile senza riscrivere i template uno per
// uno. Frecce e /tipografici restano testo. Negli <option> (che non possono
// contenere SVG) l'emoji viene solo rimossa.
const _EMO_IC={"\u{26A0}":"alert","\u{2705}":"checkCircle","\u{1F5D1}":"trash","\u{270F}":"edit","\u{270E}":"edit","\u{1F4E6}":"box","\u{1F4CB}":"clipboard","\u{1F4E5}":"inbox","\u{1F4E4}":"upload","\u{1F4BE}":"save","\u{2795}":"plus","\u{1F504}":"refresh","\u{267B}":"refresh","\u{1F4C4}":"file","\u{1F4D1}":"file","\u{274C}":"x","\u{26D4}":"stop","\u{1F6D1}":"stop","\u{1F6D2}":"cart","\u{1F7E2}":["dot","#30D158"],"\u{1F534}":["dot","#FF453A"],"\u{1F7E1}":["dot","#FFD60A"],"\u{1F381}":"gift","\u{2744}":"snow","\u{1F9CA}":"pause","\u{1F50D}":"search","\u{1F37E}":"bottle","\u{1F377}":"glass","\u{1F347}":"grape","\u{23F3}":"clock","\u{1F40C}":"clock","\u{1F4DD}":"note","\u{2696}":"scale","\u{1F4C8}":"trend","\u{1F4CA}":"chart","\u{1F4B0}":"euro","\u{1F4B6}":"euro","\u{1F3ED}":"factory","\u{2709}":"mail","\u{1F4E8}":"mail","\u{1F9FE}":"receipt","\u{1F510}":"lock","\u{1F512}":"lock","\u{1F513}":"unlock","\u{2611}":"checkCircle","\u{2714}":"check","\u{1FA79}":"adjust","\u{1F5A8}":"print","\u{1F4C1}":"folder","\u{1F5C2}":"folder","\u{1F321}":"thermo","\u{1F527}":"tool","\u{1F9F9}":"sparkle","\u{1F195}":"sparkle","\u{1F3C6}":"trophy","\u{1F3F7}":"tag","\u{1F3AF}":"target","\u{1F5D3}":"calendar","\u{1F4C5}":"calendar","\u{1F3E0}":"home","\u{1F69A}":"truck","\u{1F3DB}":"building","\u{1F4A1}":"bulb","\u{1F441}":"eye","\u{1F30D}":"globe","\u{1F310}":"globe","\u{1F517}":"link","\u{1F50C}":"plug","\u{2699}":"gear","\u{1F942}":"glass","\u{1F379}":"glass","\u{23F1}":"clock","\u{1F514}":"bell","\u{1F4D0}":"ruler","\u{26A1}":"zap","\u{1F500}":"swap","\u{2197}":"external","\u{21BA}":"refresh","\u{2B22}":"hex"};
const _EMO_RE=new RegExp("("+Object.keys(_EMO_IC).join("|")+")\\uFE0F?\\uFE0E?","gu");
function _emoIcon(e){ const v=_EMO_IC[e]; const [n,c]=Array.isArray(v)?v:[v]; return c?`<span style="color:${c};display:inline-flex">${ic(n)}</span>`:ic(n); }
function _iconize(root){
  if(!root||root.nodeType!==1&&root.nodeType!==9) return;
  const tw=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  const todo=[];
  while(tw.nextNode()){ const n=tw.currentNode; _EMO_RE.lastIndex=0; if(_EMO_RE.test(n.nodeValue)) todo.push(n); }
  todo.forEach(n=>{
    const p=n.parentNode; if(!p) return;
    if(/^(SCRIPT|STYLE|TITLE|TEXTAREA)$/.test(p.nodeName)) return;
    if(p.nodeName==="OPTION"||p.nodeName==="SELECT"){ n.nodeValue=n.nodeValue.replace(_EMO_RE,"").replace(/^\s+/,""); return; }
    const s=document.createElement("span");
    s.innerHTML=h(n.nodeValue).replace(_EMO_RE,(m,e)=>_emoIcon(e));
    p.replaceChild(document.createRange().createContextualFragment(s.innerHTML),n);
  });
}
var _icoObs=null, _icoQ=new Set();
function _iconizeStart(){
  if(_icoObs||typeof MutationObserver==="undefined") return;
  _iconize(document.body);
  _icoObs=new MutationObserver(ms=>{
    ms.forEach(m=>{ if(m.type==="characterData") _icoQ.add(m.target.parentNode); else m.addedNodes.forEach(n=>_icoQ.add(n.nodeType===3?n.parentNode:n)); });
    if(_icoQ.__raf) return;
    _icoQ.__raf=requestAnimationFrame(()=>{ const q=[..._icoQ]; _icoQ.clear(); _icoQ.__raf=0; q.forEach(_iconize); });
  });
  _icoObs.observe(document.body,{childList:true,subtree:true,characterData:true});
}
// Idempotente (gira a ogni afterRender, tocca il DOM solo la prima volta): CSS
// condiviso, icone in sidebar, rimozione del vecchio pulsante "Scarico Serata"
// dagli host HTML senza doverli modificare.
function _uiPolish(){
  if(!document.getElementById("cm-ui-css")){
    const s=document.createElement("style"); s.id="cm-ui-css";
    s.textContent=`.ic{width:1.05em;height:1.05em;display:inline-block;vertical-align:-.17em;flex-shrink:0}
.nav-icon{display:inline-flex;align-items:center;justify-content:center;min-width:18px}.nav-icon .ic{width:18px;height:18px}
.sidebar-logo h1 .ic{width:20px;height:20px;color:var(--amber)}
.cm-seg{display:flex;gap:2px;padding:3px;margin-bottom:16px;background:var(--bg2);border:1px solid var(--border);border-radius:10px;width:fit-content;max-width:100%;overflow-x:auto}
.cm-seg button{display:inline-flex;align-items:center;gap:7px;padding:7px 14px;border-radius:8px;font-size:13px;font-weight:500;color:var(--txt3);white-space:nowrap;transition:background .15s,color .15s}
.cm-seg button:hover{color:var(--txt)}.cm-seg button.active{background:var(--bg3);color:var(--amber)}
.cm-chip{font-size:12px;font-weight:500;padding:5px 11px;border:1px solid var(--border2);border-radius:999px;color:var(--txt3);background:none;transition:all .15s;white-space:nowrap}
.cm-chip:hover{color:var(--txt)}.cm-chip.active{color:var(--amber);border-color:var(--amber3);background:rgba(var(--amber-rgb,255,159,10),.08)}
.cm-search{flex:1;min-width:180px;position:relative;display:flex;align-items:center}.cm-search .ic{position:absolute;left:10px;color:var(--txt4);pointer-events:none}.cm-search .form-input{padding-left:32px}
.ssp-step{display:flex;align-items:center;gap:6px;flex-shrink:0}
.ssp-step button{width:44px;height:44px;border-radius:10px;border:1px solid var(--border2);background:var(--bg2);color:var(--txt2);display:flex;align-items:center;justify-content:center;touch-action:manipulation}
.ssp-step button.plus{border-color:var(--amber3);color:var(--amber)}.ssp-step .ic{width:18px;height:18px}
.ssp-qty{width:54px;height:44px;text-align:center;font-size:1.1rem;font-weight:600;border-radius:10px;border:1px solid var(--border2);background:var(--bg);color:var(--txt)}
.cm-actionbar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 18px;position:sticky;bottom:0;z-index:10;background:var(--bg2);border-top:1px solid var(--border)}
.cm-actionbar .btn-primary:disabled{cursor:not-allowed}
.cm-tag{font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase}
.cm-ico-btn{width:28px;height:28px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--border2);border-radius:6px;color:var(--txt3);margin-left:4px;transition:all .15s}
.cm-ico-btn:hover{color:var(--amber);border-color:var(--amber3)}.cm-ico-btn.danger:hover{color:#FF453A;border-color:rgba(255,69,58,.5)}
.cm-empty{text-align:center;padding:28px;color:var(--txt4);font-size:13px}`;
    document.head.appendChild(s);
  }
  document.querySelector('.nav-btn[data-section="scarico-serata"]')?.remove();
  document.querySelectorAll(".nav-btn[data-section]").forEach(b=>{
    const n=_NAV_IC[b.dataset.section], i=b.querySelector(".nav-icon");
    if(n&&i&&!i.dataset.ic){ i.innerHTML=ic(n); i.dataset.ic="1"; }
  });
  const lg=document.querySelector(".sidebar-logo h1");
  if(lg&&!lg.dataset.ic&&lg.firstChild&&lg.firstChild.nodeType===3){ lg.firstChild.textContent=""; lg.insertAdjacentHTML("afterbegin",ic("glass")); lg.dataset.ic="1"; }
  _iconizeStart();
}
var SECTION_TITLES={dashboard:"Plancia",inventario:"Inventario Vini",movimenti:"Movimenti",fallate:"Gestione Fallate",ordini:"Ordini Fornitore",export:"Export & Bilancio",amministrazione:"Amministrazione",bar:"Bar — Spirits, Birre, Sodati",impostazioni:"Impostazioni"};
function go(s){
  if(_isStaff()) return;
  if(s==="analytics") s="dashboard"; // sezioni fuse in "Plancia"
 if(s==="scarico-serata"||s==="report-serata"){ s="movimenti"; movUi.tab="scarico"; } // sezione fusa in Movimenti
  if(s==="trasferimenti" && !CONFIG.trasferimenti) s="dashboard"; // feature off su questo locale
  if(s==="gruppo" && !_grpEnabled()) s="dashboard"; // vista gruppo: solo admin e solo se configurata
  section=s;
  if(selMode) exitSel(); // NAV-03: resetta selezione multipla al cambio sezione
  if(s!=="inventario"){ filterTipo="tutti"; filterVitigni.clear(); filterFormato="tutti"; filterDistrib="tutti"; filterProduttore="tutti"; filterRegione="tutti"; filterNazione="tutti"; filterGiacenza="tutti"; _hideTopbarActions(); }
  document.querySelectorAll(".nav-btn").forEach(b=>b.classList.toggle("active",b.dataset.section===s));
  document.getElementById("topbar-title").textContent=SECTION_TITLES[s]||s;
  document.getElementById("btn-add-wine").classList.add("hidden");
  destroyCharts();
  render();
}
function destroyCharts(){
  Object.values(activeCharts).forEach(c=>{try{c.destroy()}catch{}});
  activeCharts={};
}

// Ricalcola altezza tabella inventario al resize finestra
window.addEventListener("resize", ()=>{ if(section==="inventario") _setInvScrollHeight(); });

// Auto-login se sessione ancora valida
async function _bootSession(){
  if(CONFIG.authEmail){
    _loginEmailUi();
    _initSupabase();
    let ok=false;
    try{
      const { data } = await _sb.auth.getSession();
      ok=!!data?.session;
      if(ok){ _authState.session=data.session; _authState.user=data.session.user; }
    }catch{}
    // Offline con sessione salvata: getSession la legge dal dispositivo.
    if(!ok) return;
    sessionStorage.setItem("cm_logged","1");
  }
  if(sessionStorage.getItem("cm_logged")!=="1") return;
  document.getElementById("login-screen").style.display="none";
  _applySidebarState();
  if(!_sb) _initSupabase();
  document.querySelectorAll(".modal-backdrop").forEach(bd=>{
    if(bd._patchedClose) return;
    bd._patchedClose = true;
    const origOnclick = bd.getAttribute("onclick");
    if(origOnclick){
      const closeFnName = origOnclick.replace(/\(.*\)/, "").trim();
      bd.removeAttribute("onclick");
      bd.addEventListener("click", e => { if(e.target === bd && window[closeFnName]) window[closeFnName](); });
    }
    const inner = bd.querySelector(".modal");
    if(inner && !inner._patchedStop){ inner._patchedStop = true; inner.addEventListener("click", e => e.stopPropagation()); }
  });
  if(_isMobile()){ enterMobileMode(); loadData(); }
  else { const app=document.getElementById("app"); app.classList.remove("hidden"); app.style.display="flex"; loadData(); go("dashboard"); }
}
// Deferito: garantisce che TUTTE le definizioni top-level (incl. _isoD/_parseD/
// _shiftD/_diffD) siano gia' assegnate e il DOM pronto prima del primo render.
if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", _bootSession);
else queueMicrotask(_bootSession);

// ─── TOPBAR CONTEXT ACTIONS ───────────────────────────────────────────────────
var _selectedWineId = null;

function selectWineRow(id){
  // Deseleziona precedente
  document.querySelectorAll(".inv-table tr.row-selected").forEach(r=>r.classList.remove("row-selected"));
  if(_selectedWineId===id){
    // secondo click sulla stessa riga → deseleziona
    _selectedWineId=null; _updateTopbarActions(null); return;
  }
  _selectedWineId=id;
  const row=document.querySelector(`.inv-table tr[data-wine-id="${id}"]`);
  if(row) row.classList.add("row-selected");
  _updateTopbarActions(id);
}

function _updateTopbarActions(id){ /* tba buttons removed — noop */ }

// ─── INVENTORY ROW DOUBLE-CLICK DROPDOWN ─────────────────────────────────────
// ─── INVENTORY CONTEXT MENUS (single-row double-click + bulk right-click) ─────
(function _setupInvDropdown(){
  // ── Single-row menu (double-click) ──────────────────────────────────────────
  const menu = document.createElement('div');
  menu.id = 'inv-row-menu';
  menu.style.cssText = 'position:fixed;z-index:9999;min-width:172px;background:var(--bg2,#1c1917);border:1px solid var(--border2,rgba(68,64,60,.6));border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.6),0 0 0 1px rgba(255,255,255,.04);padding:4px 0;display:none;user-select:none';
  menu.innerHTML = `
    <div data-action="edit"  style="padding:9px 14px;cursor:pointer;font-size:13px;color:var(--txt2,#e7e5e4);display:flex;align-items:center;gap:9px;transition:background .1s">${ic("edit")} <span>Modifica scheda</span></div>
    <div data-action="dup"   style="padding:9px 14px;cursor:pointer;font-size:13px;color:var(--txt2,#e7e5e4);display:flex;align-items:center;gap:9px;transition:background .1s">⧉ <span>Duplica scheda</span></div>
    <div data-action="note"  style="padding:9px 14px;cursor:pointer;font-size:13px;color:var(--txt2,#e7e5e4);display:flex;align-items:center;gap:9px;transition:background .1s">${ic("note")} <span>Nota veloce</span></div>
    <div data-action="rett"  style="padding:9px 14px;cursor:pointer;font-size:13px;color:#30D158;display:flex;align-items:center;gap:9px;transition:background .1s">${ic("scale")} <span>Rettifica giacenza</span></div>
    <div style="height:1px;background:var(--border,rgba(68,64,60,.4));margin:3px 8px"></div>
    <div data-action="delete" style="padding:9px 14px;cursor:pointer;font-size:13px;color:#FF453A;display:flex;align-items:center;gap:9px;transition:background .1s">${ic("trash")} <span>Elimina voce</span></div>
  `;
  document.body.appendChild(menu);

  // ── Bulk-selection menu (right-click when selIds.size > 0) ──────────────────
  const bulkMenu = document.createElement('div');
  bulkMenu.id = 'inv-bulk-menu';
  bulkMenu.style.cssText = 'position:fixed;z-index:9999;min-width:200px;background:var(--bg2,#1c1917);border:1px solid var(--border2,rgba(68,64,60,.6));border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.6),0 0 0 1px rgba(255,255,255,.04);padding:4px 0;display:none;user-select:none';
  document.body.appendChild(bulkMenu);

  function _rebuildBulkMenu(){
    const n = selIds.size;
    bulkMenu.innerHTML = `
      <div style="padding:6px 14px 4px;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--txt4,#a8a29e);font-weight:700">${n} vino${n===1?'':'i'} selezionat${n===1?'o':'i'}</div>
      <div style="height:1px;background:var(--border,rgba(68,64,60,.4));margin:3px 8px 5px"></div>
      <div data-bulk="edit"    style="padding:9px 14px;cursor:pointer;font-size:13px;color:var(--txt2,#e7e5e4);display:flex;align-items:center;gap:9px;transition:background .1s">${ic("edit")} <span>Modifica campi</span></div>
      <div data-bulk="ordine"  style="padding:9px 14px;cursor:pointer;font-size:13px;color:#30D158;display:flex;align-items:center;gap:9px;transition:background .1s">${ic("cart")} <span>Crea basi ordine</span></div>
      <div style="height:1px;background:var(--border,rgba(68,64,60,.4));margin:3px 8px"></div>
      <div data-bulk="delete"  style="padding:9px 14px;cursor:pointer;font-size:13px;color:#FF453A;display:flex;align-items:center;gap:9px;transition:background .1s">${ic("trash")} <span>Elimina selezionati</span></div>
      <div style="height:1px;background:var(--border,rgba(68,64,60,.4));margin:3px 8px"></div>
      <div data-bulk="cancel"  style="padding:8px 14px;cursor:pointer;font-size:13px;color:var(--txt4,#a8a29e);display:flex;align-items:center;gap:9px;transition:background .1s">${ic("x")} <span>Annulla selezione</span></div>
    `;
    // hover via delegation — no listener accumulation (click handler is on bulkMenu, set once below)
    bulkMenu.querySelectorAll('[data-bulk]').forEach(item=>{
      item.addEventListener('mouseenter',()=>item.style.background='rgba(255,255,255,.06)');
      item.addEventListener('mouseleave',()=>item.style.background='');
    });
  }

  // Bulk menu click — delegated, attached ONCE to the container
  bulkMenu.addEventListener('click', e=>{
    const action = e.target.closest('[data-bulk]')?.dataset.bulk;
    if(!action) return;
    closeBulkMenu();
    if(action==='edit')   openBulkEditModal('wines');
    if(action==='ordine') creaBasiOrdineDatiSelezionati();
    if(action==='delete') bulkDeleteWines();
    if(action==='cancel') exitSel();
  });

  let _targetId = null;

  function positionMenu(el, x, y){
    el.style.display='block';
    const r=el.getBoundingClientRect();
    const VW=window.innerWidth, VH=window.innerHeight;
    if(x+r.width>VW) x=VW-r.width-8;
    if(y+r.height>VH) y=VH-r.height-8;
    el.style.left=x+'px'; el.style.top=y+'px';
  }
  function closeMenu(){ menu.style.display='none'; _targetId=null; }
  function closeBulkMenu(){ bulkMenu.style.display='none'; }

  menu.querySelectorAll('[data-action]').forEach(item=>{
    item.addEventListener('mouseenter',()=>item.style.background='rgba(255,255,255,.06)');
    item.addEventListener('mouseleave',()=>item.style.background='');
  });

  menu.addEventListener('click', e=>{
    const action=e.target.closest('[data-action]')?.dataset.action;
    if(!action||!_targetId) return;
    // closeMenu() azzera _targetId: l'id va catturato PRIMA, o ogni azione
    // riceve null (edit apriva "Aggiungi Vino" al posto della scheda).
    const id=_targetId;
    closeMenu();
    if(action==='edit')   openWineModal(id);
    if(action==='dup')    duplicaWine(id);
    if(action==='note')   openNoteVeloce(id);
    if(action==='rett')   openRettificaGiacenza(id);
    if(action==='delete') deleteWine(id);
  });

  document.addEventListener('click', e=>{
    if(menu.style.display!=='none'&&!menu.contains(e.target)) closeMenu();
    if(bulkMenu.style.display!=='none'&&!bulkMenu.contains(e.target)) closeBulkMenu();
  }, true);

  document.addEventListener('keydown', e=>{ if(e.key==='Escape'){ closeMenu(); closeBulkMenu(); }});

  // Double-click → single-row menu
  document.addEventListener('dblclick', e=>{
    const tr=e.target.closest('.inv-table tr[data-wine-id]');
    if(!tr) return;
    if(e.target.closest('button,input,select,textarea')) return;
    e.preventDefault(); e.stopPropagation();
    closeBulkMenu();
    _targetId=tr.dataset.wineId;
    selectWineRow(_targetId);
    positionMenu(menu, e.clientX, e.clientY);
  });

  // Right-click on inv table row
  document.addEventListener('contextmenu', e=>{
    const tr=e.target.closest('.inv-table tr[data-wine-id]');
    if(!tr) return;
    e.preventDefault();
    const wineId=tr.dataset.wineId;
    if(selMode==='wines' && selIds.size>0){
      // Bulk menu: se il right-click è su una riga non selezionata, aggiungila
      if(!selIds.has(wineId)){ toggleSel(wineId); _updateBulkBar(); }
      closeMenu();
      _rebuildBulkMenu();
      positionMenu(bulkMenu, e.clientX, e.clientY);
    } else {
      // Nessuna selezione attiva: comporta come double-click (single-row menu)
      closeBulkMenu();
      _targetId=wineId;
      selectWineRow(_targetId);
      positionMenu(menu, e.clientX, e.clientY);
    }
  });

  // Ctrl+Click (Mac: Cmd+Click) → entra in selezione multipla e seleziona riga
  document.addEventListener('click', e=>{
    const tr=e.target.closest('.inv-table tr[data-wine-id]');
    if(!tr) return;
    if(e.target.closest('button,input,select,textarea,.cb-col')) return;
    if(!(e.ctrlKey||e.metaKey)) return;
    e.preventDefault();
    e.stopPropagation();
    const wineId=tr.dataset.wineId;
    if(selMode!=='wines'){
      // enterSel fa render() — aggiunge l'id prima così la checkbox risulta checked
      selIds.add(wineId);
      selMode='wines';
      render();
    } else {
      toggleSel(wineId); _updateBulkBar();
    }
  });
})();

function openRettificaGiacenza(id){
  const w=wines.find(x=>x.id===id);
  if(!w) return;
  const giacAttuale=parseInt(w.giacenza)||0;
  const bd=document.createElement("div");
  bd.className="modal-backdrop";
  bd.id="rett-backdrop";
  bd.style.cssText="position:fixed;inset:0;background:rgba(0,0,0,.6);backdrop-filter:blur(4px);z-index:40;display:flex;align-items:center;justify-content:center;padding:16px";
  bd.innerHTML=`
    <div class="modal" style="max-width:380px" onclick="event.stopPropagation()">
      <div class="modal-header">
        <h2>${ic("scale")} Rettifica Giacenza</h2>
        <button style="font-size:18px;color:var(--txt3)" onclick="document.getElementById('rett-backdrop').remove()">${ic("x")}</button>
      </div>
      <div class="modal-body">
        <div style="font-size:13px;font-weight:500;color:var(--txt);margin-bottom:4px">${h(w.nome)}</div>
        <div style="font-size:12px;color:var(--txt4);margin-bottom:20px">${h(w.produttore||'')}${w.annata?' · '+h(w.annata):''}</div>
        <div style="display:flex;align-items:center;gap:16px;margin-bottom:20px;padding:14px;background:var(--bg3);border-radius:var(--radius-sm)">
          <div style="text-align:center;flex:1">
            <div style="font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:var(--txt4);margin-bottom:4px">Giacenza attuale</div>
            <div style="font-family:'Montserrat',sans-serif;font-size:2rem;font-weight:300;color:var(--amber)">${giacAttuale}</div>
          </div>
          <div style="font-size:20px;color:var(--txt4)">→</div>
          <div style="text-align:center;flex:1">
            <div style="font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:var(--txt4);margin-bottom:4px">Giacenza reale</div>
            <input id="rett-qty" type="number" min="0" step="1" value="${giacAttuale}"
              class="form-input" style="text-align:center;font-family:'Montserrat',sans-serif;font-size:1.6rem;font-weight:300;color:#30D158;width:100%;padding:6px"
              oninput="document.getElementById('rett-delta').textContent=_rettDelta(this.value,${giacAttuale})">
          </div>
        </div>
        <div id="rett-delta" style="text-align:center;font-size:13px;color:var(--txt3);margin-bottom:16px">${_rettDelta(giacAttuale,giacAttuale)}</div>
        <div class="form-row">
          <label class="form-label">Nota (opzionale)</label>
          <input id="rett-note" class="form-input" placeholder="es. Inventario fisico 04/06/2026">
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn-outline" onclick="document.getElementById('rett-backdrop').remove()">Annulla</button>
        <button class="btn-primary" onclick="_confirmRettifica('${id}',${giacAttuale})">${ic("check")} Conferma rettifica</button>
      </div>
    </div>`;
  bd.addEventListener("click", function(e){ if(e.target===bd) bd.remove(); });
  document.body.appendChild(bd);
  setTimeout(()=>document.getElementById("rett-qty")?.focus(),80);
}

function _rettDelta(newVal, attuale){
  const n=parseInt(newVal)||0, diff=n-attuale;
  if(diff===0) return "Nessuna variazione";
  const sign=diff>0?"+":"";
  const col=diff>0?"#30D158":"#FF453A";
  return `<span style="color:${col};font-weight:600">${sign}${diff} bt</span> — verrà registrata una <b>rettifica giacenza</b> (${diff>0?"aumento":"diminuzione"}), non una vendita`;
}

function _confirmRettifica(id, giacAttuale){
  const newQty=parseInt(document.getElementById("rett-qty").value);
  const nota=document.getElementById("rett-note").value.trim();
  if(isNaN(newQty)||newQty<0){ notify("Quantità non valida","err"); return; }
  const diff=newQty-giacAttuale;
  if(diff===0){ document.getElementById("rett-backdrop")?.remove(); return; }
  const w=wines.find(x=>x.id===id);
  if(!w) return;
  // Crea movimento
  const mov={
    id: uid(), wineId: id, wineName: w.nome, produttore: w.produttore||"",
    nazione: w.nazione||"", annata: w.annata||"",
    tipo: "rettifica",
    segno: diff>0 ? "+" : "-",
    qty: Math.abs(diff),
    data: today(),
    note: nota || "Rettifica giacenza inventario",
    origine: "rettifica", fornitore:"", fattura:"", ts: Date.now()
  };
  movements.push(mov);
  // FIX T-B5: aggiorna anche i lotti FIFO, non solo la giacenza.
  // Carico → nuovo lotto; scarico → consuma FIFO dai lotti esistenti.
  wines=wines.map(x=>{
    if(x.id!==id) return x;
    if(diff>0){
      const pAcq=parseFloat(x.prezzoAcq)||0;
      const newLot={id:mov.id+"_lot",data:mov.data,fattura:"",fornitore:"",prezzoAcq:pAcq,iva:x.iva||22,qtyCaricata:diff,qtyRimanente:diff};
      return {...x,giacenza:newQty,lots:[...(x.lots||[]),newLot]};
    } else {
      let rem=Math.abs(diff);
      const updLots=(x.lots||[]).map(l=>{if(rem<=0||l.qtyRimanente<=0)return l;const c=Math.min(rem,l.qtyRimanente);rem-=c;return{...l,qtyRimanente:l.qtyRimanente-c};});
      return {...x,giacenza:newQty,lots:updLots};
    }
  });
  {
    const _saldo=(_saldoLedgerPerVino().get(id))||0;
    wines=wines.map(x=> x.id!==id ? x : {...x,_giacSeed:newQty-_saldo});
  }
  scheduleSave();
  // PATCH: flush immediato — rettifica giacenza è irreversibile
  clearTimeout(saveTimer); _flushSave();
  document.getElementById("rett-backdrop")?.remove();
  notify(`Rettifica registrata: ${w.nome} → ${newQty} bt (${diff>0?"+":""}${diff})`);
  render();
}

function _hideTopbarActions(){ _selectedWineId=null; }

// ─── COLUMN RESIZE ───────────────────────────────────────────────────────────
var _colWidths = {};
function initColResize(){
  document.querySelectorAll(".inv-table th").forEach(function(th){
    // Restore saved width
    const key = th.textContent.trim().slice(0,20);
    if(_colWidths[key]) th.style.width = _colWidths[key];
    // Remove old handle if present
    const old = th.querySelector(".col-rz");
    if(old) old.remove();
    // Add resize handle
    const rz = document.createElement("span");
    rz.className = "col-rz";
    th.appendChild(rz);
    let startX, startW;
    rz.addEventListener("mousedown", function(e){
      e.preventDefault(); e.stopPropagation();
      rz.classList.add("dragging");
      startX = e.clientX;
      startW = th.offsetWidth;
      function onMove(e){
        const w = Math.max(40, startW + e.clientX - startX);
        th.style.width = w + "px";
        _colWidths[key] = w + "px";
      }
      function onUp(){
        rz.classList.remove("dragging");
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
      }
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    });
  });
}

// ─── INLINE EDIT (doppio click su cella) ──────────────────────────────────────
function inlineEdit(evt, field, wineId, currentVal){
  evt.stopPropagation();
  const td = evt.currentTarget;
  if(td.querySelector(".inline-edit-input")) return; // già in edit
  const isNum = ["prezzoAcq","prezzoCarta"].includes(field);
  const orig = td.innerHTML;
  const inp = document.createElement("input");
  inp.className = "inline-edit-input form-input";
  inp.type = isNum ? "number" : "text";
  // FIX T-B7: prezzoCarta è sempre intero (coerente con saveWine e _migrateWines)
  inp.step = field==="prezzoCarta" ? "1" : (isNum ? "0.01" : undefined);
  inp.min = isNum ? "0" : undefined;
  inp.value = currentVal;
  inp.style.cssText = `width:100%;min-width:${isNum?80:120}px;font-size:13px;padding:4px 8px;font-family:inherit;text-align:${isNum?"right":"left"}`;
  td.innerHTML = "";
  td.appendChild(inp);
  inp.focus(); inp.select();
  const commit = async () => {
    const raw = inp.value.trim();
    let val = isNum ? (parseFloat(raw)||0) : raw;
    // FIX T-B7: arrotonda prezzoCarta a intero
    if(field==="prezzoCarta") val = Math.round(val);
    if(String(val) === String(currentVal)){ td.innerHTML = orig; return; }
    const idx = wines.findIndex(x=>x.id===wineId);
    if(idx === -1){ td.innerHTML = orig; return; }
    // Immutable update: sostituisce l'oggetto nell'array senza mutarlo direttamente
    // S10: traccia variazioni prezzoAcq/prezzoCarta nello storico prezzi
    const prevWine = wines[idx];
    const newAcq   = field==='prezzoAcq'   ? val : null;
    const newCarta = field==='prezzoCarta' ? val : null;
    let updWine = (newAcq!==null||newCarta!==null)
      ? _trackPriceChange(prevWine, newAcq, newCarta, 'inline_edit')
      : prevWine;
    wines[idx] = {...updWine, [field]: val};
    // B2: se si rinomina il vino, propaga il nuovo nome ai movimenti e fallate storici
    if(field === 'nome'){
      movements = movements.map(m => m.wineId===wineId ? {...m, wineName: val} : m);
      fallate   = fallate.map(f   => f.wineId===wineId ? {...f, wineName: val} : f);
    }
    scheduleSave();
    renderInventarioOnly();
    notify(`${field} aggiornato`);
  };
  inp.addEventListener("blur", commit);
  inp.addEventListener("keydown", e=>{
    if(e.key==="Enter"){ e.preventDefault(); inp.blur(); }
    if(e.key==="Escape"){ inp.removeEventListener("blur",commit); td.innerHTML=orig; }
  });
}
function getStats(){
  let giacenzaTot=0,valoreTot=0,valoreCarta=0,margineLordoTot=0,scoreBasse=0,esaurite=0;
  for(const w of wines){
    const g=parseInt(w.giacenza)||0, carta=parseFloat(w.prezzoCarta)||0;
    const vc=calcValore(w), costoMedioIva=calcCostoIvaBottiglia(w);
    giacenzaTot+=g; valoreTot+=vc; valoreCarta+=carta*g;
    if(carta&&costoMedioIva) margineLordoTot+=(carta-costoMedioIva)*g;
    // M1: esaurite e scorte basse sono conteggi separati — giacenza 0 non è "scorta bassa"
    if(g===0) esaurite++; else if(g<=(_getSoglie(w.id).min)) scoreBasse++;
  }
  const refAttive=wines.filter(w=>(parseInt(w.giacenza)||0)>0).length;
  const refEsaurite=wines.filter(w=>(parseInt(w.giacenza)||0)===0).length;
  return {referenze:wines.length,refAttive,refEsaurite,giacenzaTot,valoreTot,valoreCarta,margineLordoTot,scoreBasse,esaurite,
    fallateTot:fallate.reduce((s,f)=>s+f.qty,0)};
}
function updateSidebar(){
  const s=getStats();
  // "Referenze" mostrava il totale, esaurite comprese: numero inutile in servizio,
  // dove conta cosa puoi effettivamente versare. Ora attive / totali.
  const _elRef=document.getElementById("ss-ref");
  _elRef.textContent=s.refAttive+" / "+s.referenze;
  _elRef.title=s.refAttive+" referenze con giacenza · "+s.refEsaurite+" esaurite · "+s.referenze+" in anagrafica";
  document.getElementById("ss-bot").textContent=s.giacenzaTot;
  document.getElementById("ss-costo").textContent=fmt(s.valoreTot);
  document.getElementById("ss-pot").textContent=fmt(s.valoreCarta);
}

// ─── MOBILE FLAG (declared here so render() can reference it) ─────────────────
var _mobActive = false;

// ─── RENDER DISPATCHER ────────────────────────────────────────────────────────
function render(){
  if(_mobActive){ _renderMobList(); _renderMobLog(); updateSidebar(); return; }
  updateSidebar();
  destroyCharts();
  const c=document.getElementById("content");
  if(section==="dashboard") c.innerHTML=renderPlancia();
  else if(section==="inventario") c.innerHTML=renderInventario();
 else if(section==="scarico-serata"||section==="report-serata"){ go("movimenti"); return; }
  else if(section==="movimenti"){if(!movForm.data)movForm.data=today();if(!fallForm.data)fallForm.data=today();c.innerHTML=renderMovimenti();}
  else if(section==="fallate") c.innerHTML=renderFallate();
  else if(section==="ordini"){
    c.innerHTML=renderOrdini();
    _loadBozzeSb(); // carica bozze remote in background e aggiorna se ci sono
  }
  else if(section==="trasferimenti") c.innerHTML=renderTrasferimenti();
  else if(section==="export") c.innerHTML=renderExport();
  else if(section==="amministrazione") c.innerHTML=renderAmministrazione();
  else if(section==="bar") c.innerHTML=(typeof renderBar==="function")?renderBar():"";
  else if(section==="gruppo") c.innerHTML=renderGruppo();
  else if(section==="impostazioni") c.innerHTML=renderImpostazioni();
  afterRender();
}

function _setInvScrollHeight(){
  // Nessun calcolo JS — lo scroll è della pagina, altezza automatica
}

function afterRender(){
 _uiPolish();
  _acInit();
  if(!_idleTimer) _initIdleWatch();
  if(section==="dashboard") initPlanciaCharts();
  // Shortcut tooltip hints su bottoni topbar
  _applyShortcutTitles();
  // Auto-focus campo vino su Movimenti (evita clic manuale al cambio sezione)
  if(section==="movimenti"){
    _movLottoCartaHint(); _movNewCartaHint();
    requestAnimationFrame(()=>{
      const wineInput = document.getElementById('mov-wine-input');
      if(wineInput && !movForm.wineId) wineInput.focus();
    });
  }
  if(section==="inventario"){
    _setInvScrollHeight();
    initColResize();
    // Ripristina riga selezionata se ancora presente
    if(_selectedWineId){
      const row=document.querySelector(`.inv-table tr[data-wine-id="${_selectedWineId}"]`);
      if(row){ row.classList.add("row-selected"); _updateTopbarActions(_selectedWineId); }
      else { _selectedWineId=null; }
    }
  }
 if(section==="movimenti") _updateScaricoCounts();
}

// Aggiorna i title dei bottoni topbar con hint shortcut da tastiera
function _applyShortcutTitles(){
  const el = document.getElementById("btn-add-wine");
  if(el) el.title = "Aggiungi Vino  [N]";
}

// Funzione pura: filtra e ordina wines secondo i filtri/ordinamento correnti.
// Usata sia da renderInventario che da renderInventarioOnly (unica source of truth).
// Intestazioni di gruppo nella tabella inventario: tipologia (sort default) o
// Paese/Regione (sort sommelier). Unica sorgente per entrambe le viste tabella.
function _invGroupHdr(list,i,cntMap){
  const w=list[i], prev=i>0?list[i-1]:null;
  const cell=(inner)=>`<tr style="background:var(--bg)"><td colspan="12" style="padding:8px 16px 5px;border-top:2px solid rgba(var(--amber-rgb,255,159,10),.25);border-bottom:1px solid rgba(var(--amber-rgb,255,159,10),.12)">${inner}</td></tr>`;
  if(invSort==="sommelier"){
    const pz=_somPaese(w), rg=(w.regione||"").trim();
    const newP=!prev||_regKey(_somPaese(prev))!==_regKey(pz);
    const newR=newP||_regKey((prev.regione||"").trim())!==_regKey(rg);
    let out="";
    if(newP){
      const n=list.filter(x=>_regKey(_somPaese(x))===_regKey(pz)).length;
      out+=cell(`<span style="font-size:12px;letter-spacing:.22em;text-transform:uppercase;color:var(--amber);font-weight:700">${h(pz)}</span>&emsp;<span style="font-size:11px;color:var(--txt4)">${n} etich.</span>`);
    }
    if(newR&&rg) out+=`<tr style="background:var(--bg)"><td colspan="12" style="padding:4px 16px 4px 28px;border-bottom:1px solid var(--border)"><span style="font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--txt3);font-weight:600">${h(rg)}</span></td></tr>`;
    return out;
  }
  if(invSort==="tipologia"&&filterTipo==="tutti"&&(!prev||prev.tipologia!==w.tipologia))
    return cell(`<span style="font-size:12px;letter-spacing:.22em;text-transform:uppercase;color:var(--amber);font-weight:700">${h(w.tipologia)}</span>&emsp;<span style="font-size:11px;color:var(--txt4)">${cntMap[w.tipologia]||0} etich.</span>`);
  return "";
}

function _buildInventarioList(){
  const q=search.toLowerCase();
  const fvit=[...filterVitigni];
  let list=wines.filter(w=>{
    const mq=!q||_fuzzyMatch(q,[w.nome,w.produttore,w.distributore,w.regione,w.vitigni,w.annata,w.nazione,w.tipologia,w.denominazione].filter(Boolean).join(" "),w.sku);
    const mt=filterTipo==="tutti"||w.tipologia===filterTipo;
    const wVit=(w.vitigni||"").split(/[,;/&+]+/).map(v=>v.trim().toLowerCase());
    const mv=!fvit.length||fvit.every(g=>wVit.includes(g));
    const mf=filterFormato==="tutti"||(parseFloat(w.formato)||0.75)===parseFloat(filterFormato);
    const md=filterDistrib==="tutti"||(w.distributore||"")===filterDistrib;
    const mp=filterProduttore==="tutti"||(w.produttore||"")===filterProduttore;
    const mr=filterRegione==="tutti"||(w.regione||"")===filterRegione;
    const mn=filterNazione==="tutti"||(w.nazione||"")===filterNazione;
    const mg=filterGiacenza==="tutti"
      ||(filterGiacenza==="esaurito"&&(w.giacenza||0)===0)
      ||(filterGiacenza==="basso"&&(w.giacenza||0)>0&&(w.giacenza||0)<=(w.soglia||3))
      ||(filterGiacenza==="ok"&&(w.giacenza||0)>(w.soglia||3));
    return mq&&mt&&mv&&mf&&md&&mp&&mr&&mn&&mg;
  });
  const d=invSortDir;
  if(invSort==="sommelier"){ const sl=sommelierSort(list); return d===1?sl:sl.reverse(); }
  const tipoIdxMap=Object.fromEntries(TIPOLOGIE.map((t,i)=>[t,i]));
  const tipoIdx=t=>tipoIdxMap[t]??999;
  if(invSort==="nome") list.sort((a,b)=>d*a.nome.localeCompare(b.nome));
  else if(invSort==="produttore") list.sort((a,b)=>d*((a.produttore||"").localeCompare(b.produttore||"")||a.nome.localeCompare(b.nome)));
  else if(invSort==="regione") list.sort((a,b)=>d*((a.regione||"").localeCompare(b.regione||"")||a.nome.localeCompare(b.nome)));
  else if(invSort==="nazione") list.sort((a,b)=>d*((a.nazione||"").localeCompare(b.nazione||"")||a.nome.localeCompare(b.nome)));
  else if(invSort==="giacenza") list.sort((a,b)=>d*(b.giacenza-a.giacenza));
  else if(invSort==="prezzoAcq") list.sort((a,b)=>d*(b.prezzoAcq-a.prezzoAcq));
  else if(invSort==="prezzoCarta") list.sort((a,b)=>d*(b.prezzoCarta-a.prezzoCarta));
  else if(invSort==="distributore") list.sort((a,b)=>d*((a.distributore||"").localeCompare(b.distributore||"")||a.nome.localeCompare(b.nome)));
  else if(invSort==="annata") list.sort((a,b)=>d*((parseInt(a.annata)||0)-(parseInt(b.annata)||0)));
  else list.sort((a,b)=>d*(tipoIdx(a.tipologia)-tipoIdx(b.tipologia)||a.nome.localeCompare(b.nome)));
  return list;
}

function _resetInvFilters(){
  filterTipo="tutti"; filterVitigni.clear(); filterFormato="tutti";
  filterDistrib="tutti"; filterProduttore="tutti"; filterRegione="tutti";
  filterNazione="tutti"; filterGiacenza="tutti";
  renderInventarioOnly();
}
function _hasActiveFilters(){
  return filterTipo!=="tutti"||filterVitigni.size>0||filterFormato!=="tutti"
    ||filterDistrib!=="tutti"||filterProduttore!=="tutti"||filterRegione!=="tutti"
    ||filterNazione!=="tutti"||filterGiacenza!=="tutti";
}
// ─── MULTI-VITIGNO ───────────────────────────────────────────────────────────
function _toggleVitigno(v){
  const k=String(v).toLowerCase();
  if(filterVitigni.has(k)) filterVitigni.delete(k); else filterVitigni.add(k);
  renderInventarioOnly();
}
function _clearVitigni(){ filterVitigni.clear(); renderInventarioOnly(); }
// Stato attivo di un chip del popover — fonte unica usata sia in render sia in sync.
function _isChipActive(fkey, fval){
  switch(fkey){
    case "vitigno": return fval==="__all__" ? filterVitigni.size===0 : filterVitigni.has(fval);
    case "formato": return filterFormato===fval;
    case "distrib": return filterDistrib===fval;
    case "prod":    return filterProduttore===fval;
    case "regione": return filterRegione===fval;
    case "nazione": return filterNazione===fval;
    default: return false;
  }
}
function _applyChipStyle(btn, active){
  btn.style.borderColor = active ? "rgba(10,132,255,.5)"  : "var(--border2)";
  btn.style.background  = active ? "rgba(10,132,255,.16)" : "rgba(255,255,255,.04)";
  btn.style.color       = active ? "#0A84FF"              : "var(--txt3)";
  btn.style.fontWeight  = active ? "700" : "400";
}
function _toggleInvFilterPanel(){
  const panel = document.getElementById("inv-filter-panel");
  if(!panel) return;
  const isOpen = panel.classList.contains("inv-panel-open");
  if(isOpen){ _closeInvFilterPanel(); return; }

  // Posiziona il popover sotto il bottone "Filtri avanzati"
  const btn = document.getElementById("inv-filter-btn");
  const bar = document.getElementById("inv-filter-bar");
  if(btn){
    const btnRect = btn.getBoundingClientRect();
    const barRect = bar ? bar.getBoundingClientRect() : btnRect;
    // Posiziona a destra del bottone, sotto la barra — non a full-width
    const left = Math.min(btnRect.left, window.innerWidth - 340);
    panel.style.top = barRect.bottom + "px";
    panel.style.left = Math.max(8, left) + "px";
    panel.style.right = "auto";
    panel.style.width = "320px";
  }

  panel.style.display = "block";
  panel.classList.add("inv-panel-open");
  btn && (btn.dataset.open = "1");

  // Crea overlay leggero se non esiste
  let overlay = document.getElementById("inv-filter-overlay");
  if(!overlay){
    overlay = document.createElement("div");
    overlay.id = "inv-filter-overlay";
    overlay.style.cssText = "position:fixed;inset:0;z-index:299";
    overlay.addEventListener("click", ()=>_closeInvFilterPanel());
    document.body.appendChild(overlay);
  }
  overlay.style.display = "block";

  panel.style.opacity = "0"; panel.style.transform = "translateY(-4px) scale(.98)";
  requestAnimationFrame(()=>{
    panel.style.transition = "opacity .15s ease, transform .15s ease";
    panel.style.opacity = "1"; panel.style.transform = "translateY(0) scale(1)";
  });
}
function _closeInvFilterPanel(){
  const p = document.getElementById("inv-filter-panel");
  const overlay = document.getElementById("inv-filter-overlay");
  const btn = document.getElementById("inv-filter-btn");
  if(p){ p.style.opacity="0"; p.style.transform="translateY(-4px) scale(.98)";
    setTimeout(()=>{ if(p){ p.style.display="none"; p.classList.remove("inv-panel-open"); p.style.transition=""; p.style.opacity=""; p.style.transform=""; } }, 130); }
  if(overlay) overlay.style.display = "none";
  if(btn) delete btn.dataset.open;
}
document.addEventListener("click", function(e){
  const p = document.getElementById("inv-filter-panel");
  const btn = document.getElementById("inv-filter-btn");
  if(!p || !p.classList.contains("inv-panel-open")) return;
  if(p.contains(e.target) || (btn && btn.contains(e.target))) return;
  _closeInvFilterPanel();
});

// Aggiorna lo stato visivo dei bottoni filtro inline (segmented + tipo chips)
// senza ricostruire l'intera filter bar. Chiamata dal path chirurgico di renderInventarioOnly.
function _syncInvFilterBar(){
  // Segmented control giacenza
  document.querySelectorAll("#inv-filter-bar button[data-seg]").forEach(btn=>{
    const act = btn.dataset.seg === filterGiacenza;
    btn.style.background = act ? "var(--bg3)" : "transparent";
    btn.style.color = act ? "var(--txt1)" : "var(--txt4)";
    btn.style.fontWeight = act ? "700" : "500";
    btn.style.boxShadow = act ? "0 1px 4px rgba(0,0,0,.4)" : "none";
  });
  // Tipologia dropdown
  const tipoSel=document.getElementById("inv-tipo-select");
  if(tipoSel) tipoSel.value=filterTipo;
  const tipoWrap=document.getElementById("inv-tipo-wrap");
  if(tipoWrap){
    const act=filterTipo!=="tutti";
    tipoWrap.style.borderColor = act ? "rgba(10,132,255,.5)"  : "var(--border2)";
    tipoWrap.style.background   = act ? "rgba(10,132,255,.12)" : "var(--bg3)";
    tipoWrap.style.color        = act ? "#0A84FF"             : "var(--txt3)";
  }
  // Badge e colore bottone filtri avanzati
  const advBtn = document.getElementById("inv-filter-btn");
  if(advBtn){
    const advCount=(filterVitigni.size>0?1:0)+[filterFormato,filterDistrib,filterProduttore,filterRegione,filterNazione].filter(f=>f!=="tutti").length;
    const hasAdv = advCount>0;
    advBtn.style.borderColor = hasAdv ? "rgba(10,132,255,.5)"  : "var(--border2)";
    advBtn.style.background   = hasAdv ? "rgba(10,132,255,.12)" : "var(--bg3)";
    advBtn.style.color        = hasAdv ? "#0A84FF"             : "var(--txt3)";
    let badge = advBtn.querySelector("span[data-adv-badge]");
    if(hasAdv){
      if(!badge){ badge=document.createElement("span"); badge.dataset.advBadge="1"; badge.style.cssText="background:#0A84FF;color:#fff;border-radius:10px;padding:0 5px;font-size:10px;font-weight:700;line-height:15px;min-width:15px;text-align:center"; advBtn.appendChild(badge); }
      badge.textContent=advCount;
    } else { badge && badge.remove(); }
  }
  // Popover chip (single + multi vitigno) — ri-marca lo stato attivo senza full render
  document.querySelectorAll("#inv-filter-panel button[data-fkey]").forEach(btn=>{
    _applyChipStyle(btn, _isChipActive(btn.dataset.fkey, btn.dataset.fval));
  });
  // Sort pill — aggiorna label e freccia senza full render
  const sortSelect = document.getElementById("inv-sort-select");
  if(sortSelect) sortSelect.value = invSort;
  const sortDir = document.getElementById("inv-sort-dir");
  if(sortDir) sortDir.textContent = invSortDir===1?"↑":"↓";
  // Clear btn — crea/rimuove secondo stato filtri (il wrapper è sempre presente)
  const clearWrap = document.getElementById("inv-clear-wrap");
  if(clearWrap){
    const hasAny = _hasActiveFilters();
    if(hasAny && !clearWrap.querySelector('[data-clear-btn]')){
      clearWrap.innerHTML = `<button data-clear-btn="1" onclick="_resetInvFilters()" title="Cancella tutti i filtri" style="display:inline-flex;align-items:center;gap:3px;padding:3px 8px;border-radius:8px;border:1px solid rgba(239,68,68,.3);background:rgba(239,68,68,.07);color:#FF453A;font-size:12px;font-weight:600;cursor:pointer;flex-shrink:0;white-space:nowrap;transition:all .15s ease">${ic("x")}</button>`;
    } else if(!hasAny){
      clearWrap.innerHTML = '';
    }
  }
}

var _searchDebounce=null;
function renderInventarioOnly(){
  clearTimeout(_searchDebounce);
  _searchDebounce=setTimeout(()=>{
    updateSidebar();

    // Prova aggiornamento chirurgico: se la tabella inventario è già nel DOM
    // aggiorna solo <tbody> evitando di ricostruire KPI, filtri, header.
    const tbody=document.querySelector(".inv-table tbody");
    const invSearch=document.getElementById("inv-search");
    if(tbody && invSearch){
      // Preserva scroll e cursore
      const sy=window.scrollY;
      const pos=invSearch.selectionStart;

      // Ricalcola lista filtrata/ordinata
      const list=_buildInventarioList();
      const tipoCountMap2=Object.fromEntries(TIPOLOGIE.map(t=>[t, list.filter(x=>x.tipologia===t).length]));

      // Aggiorna contatore referenze
      const countEl=document.getElementById("inv-count");
      if(countEl) countEl.innerHTML=`${list.length}<span style="color:var(--txt5);font-weight:400"> / ${wines.length}</span>`;

      // Genera solo le righe <tbody>
      if(list.length===0){
        tbody.innerHTML=`<tr><td colspan="12" style="text-align:center;padding:40px;color:var(--txt4)">Nessun vino trovato</td></tr>`;
      } else {
        tbody.innerHTML=list.map((w,i_)=>{
          const groupHdr_=_invGroupHdr(list,i_,tipoCountMap2);
          return groupHdr_+_renderWineRow(w);
        }).join("");
      }

      // B6: aggiorna _selAllIds con la lista filtrata corrente
      if(selMode==='wines') _selAllIds = list.map(w=>w.id);

      // Sincronizza stato visivo bottoni filtro inline (chip tipo, segmented, badge)
      _syncInvFilterBar();

      // Ripristina selezione, resize handles, scroll e focus
      if(_selectedWineId){
        const row=tbody.querySelector(`tr[data-wine-id="${_selectedWineId}"]`);
        if(row){row.classList.add("row-selected");_updateTopbarActions(_selectedWineId);}
        else{_selectedWineId=null;}
      }
      _updateBulkBar();
      _setInvScrollHeight();
      initColResize();
      window.scrollTo(0,sy);
      try{invSearch.focus();if(pos!==null)invSearch.setSelectionRange(pos,pos);}catch{}
      return;
    }

    // Fallback: re-render completo se la tabella non è ancora nel DOM
    // (es. primo caricamento dopo go("inventario"))
    const c=document.getElementById("content");
    const sy=window.scrollY;
    c.innerHTML=renderInventario();
    window.scrollTo(0,sy);
    afterRender();
    const newEl=document.getElementById("inv-search");
    if(newEl){newEl.focus();}
  },120);
}

// ─── PERIODO PLANCIA ──────────────────────────────────────────────────────────
// Spina dorsale della dashboard: un solo intervallo pilota TUTTI i riquadri, con
// confronto automatico sul periodo precedente di pari durata. Prima ogni box
// usava un orizzonte diverso (30gg / 12 mesi / 90gg) e nulla era confrontabile.
var _plPer  = _lsGet("pl_periodo","mese");   // oggi | 7g | mese | meseScorso | custom
var _plGran = _lsGet("pl_gran","giorno");    // giorno | settimana | mese
var _plDa   = _lsGet("pl_da","");
var _plA    = _lsGet("pl_a","");
function _lsGet(k,d){ try{ return localStorage.getItem(_lsKey(k)) ?? d; }catch{ return d; } }
function _lsSet(k,v){ try{ localStorage.setItem(_lsKey(k),v); }catch{} }
function _plSetPer(v){ _plPer=v; _lsSet("pl_periodo",v); if(v==="oggi")_plGran="giorno"; render(); }
function _plSetGran(v){ _plGran=v; _lsSet("pl_gran",v); render(); }
function _plSetData(which,v){ if(which==="da"){_plDa=v;_lsSet("pl_da",v);} else {_plA=v;_lsSet("pl_a",v);} _plPer="custom"; _lsSet("pl_periodo","custom"); render(); }

var _isoD = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
var _parseD = s => { const [y,m,g]=String(s||"").split("-").map(Number); return new Date(y||1970,(m||1)-1,g||1); };
var _shiftD = (d,n) => { const x=new Date(d.getFullYear(),d.getMonth(),d.getDate()); x.setDate(x.getDate()+n); return x; };
var _diffD = (a,b) => Math.round((new Date(b.getFullYear(),b.getMonth(),b.getDate())-new Date(a.getFullYear(),a.getMonth(),a.getDate()))/86400000);

// Intervallo corrente + intervallo precedente di pari durata (per i delta).
function _plRange(){
  const oggi=new Date();
  let da,a,label;
  if(_plPer==="oggi"){ da=a=oggi; label="Oggi"; }
  else if(_plPer==="7g"){ a=oggi; da=_shiftD(oggi,-6); label="Ultimi 7 giorni"; }
  else if(_plPer==="meseScorso"){ da=new Date(oggi.getFullYear(),oggi.getMonth()-1,1); a=new Date(oggi.getFullYear(),oggi.getMonth(),0); label="Mese scorso"; }
  else if(_plPer==="custom"){ da=_plDa?_parseD(_plDa):new Date(oggi.getFullYear(),oggi.getMonth(),1); a=_plA?_parseD(_plA):oggi; if(a<da){const t=da;da=a;a=t;} label="Periodo scelto"; }
  else { da=new Date(oggi.getFullYear(),oggi.getMonth(),1); a=oggi; label="Mese corrente"; }
  const giorni=_diffD(da,a)+1;
  const prevA=_shiftD(da,-1), prevDa=_shiftD(prevA,-(giorni-1));
  return { da:_isoD(da), a:_isoD(a), prevDa:_isoD(prevDa), prevA:_isoD(prevA), giorni, label,
           dLabel:`${da.toLocaleDateString("it-IT")} → ${a.toLocaleDateString("it-IT")}` };
}
// Numero di SERVIZI di apertura nell'intervallo (rispetta i doppi servizi).
function _plServizi(daISO,aISO){
  const apert=new Set(CONFIG.giorniApertura||[0,1,2,3,4,5,6]);
  const extra=CONFIG.serviziGiorno||{};
  let n=0, d=_parseD(daISO); const fine=_parseD(aISO);
  while(d<=fine){ const wd=d.getDay();
    if(apert.has(wd) && !_isChiuso(_isoD(d))) n+=(parseInt(extra[wd])||1);
    d=_shiftD(d,1); }
  return n;
}
// Chiusure straordinarie (ferie, turni, festivi): giorni in cui il locale NON ha
// lavorato. Senza, i periodi di ferie entravano nel denominatore dei KPI per
// servizio e il calo sembrava una perdita di fatturato invece che una chiusura.
// Formato in CM_CONFIG: chiusure:[{da:"2026-08-07",a:"2026-08-25",nota:"Ferie"}]
function _isChiuso(dataISO){
  const list=CONFIG.chiusure;
  if(!Array.isArray(list)||!list.length) return false;
  const g=String(dataISO).slice(0,10);
  return list.some(c=>{ if(!c) return false;
    const da=String(c.da||c.dal||"").slice(0,10), a=String(c.a||c.al||da).slice(0,10);
    return da && g>=da && g<=a; });
}
function _giorniChiusi(daISO,aISO){
  let n=0, d=_parseD(daISO); const fine=_parseD(aISO);
  while(d<=fine){ if(_isChiuso(_isoD(d))) n++; d=_shiftD(d,1); }
  return n;
}
function _notaChiusure(daISO,aISO){
  const n=_giorniChiusi(daISO,aISO);
  if(!n) return "";
  const note=[...new Set((CONFIG.chiusure||[]).filter(c=>{
    const da=String(c.da||c.dal||"").slice(0,10), a=String(c.a||c.al||da).slice(0,10);
    return da<=String(aISO).slice(0,10) && a>=String(daISO).slice(0,10);
  }).map(c=>c.nota||"chiusura"))].join(", ");
  return `${n} giorn${n===1?"o":"i"} di chiusura esclus${n===1?"o":"i"}${note?" · "+note:""}`;
}
// Chiave di bucket per la granularità scelta (settimana = ISO 8601).
function _plBucket(dataISO, gran){
  if(gran==="mese") return String(dataISO).slice(0,7);
  if(gran==="settimana"){
    const d=_parseD(dataISO), jan4=new Date(d.getFullYear(),0,4);
    const w1=new Date(jan4); w1.setDate(jan4.getDate()-((jan4.getDay()+6)%7));
    const wn=Math.floor(_diffD(w1,d)/7)+1;
    return `${d.getFullYear()}-S${String(wn).padStart(2,"0")}`;
  }
  return String(dataISO).slice(0,10);
}
function _plBucketLabel(key, gran){
  if(gran==="mese"){ const [y,m]=key.split("-"); return new Date(+y,+m-1,1).toLocaleString("it-IT",{month:"short",year:"2-digit"}); }
  if(gran==="settimana") return key.replace("-","·");
  const d=_parseD(key); return d.toLocaleDateString("it-IT",{day:"2-digit",month:"2-digit"});
}
// Elenco ordinato dei bucket che coprono l'intervallo (anche quelli a zero).
function _plBuckets(daISO,aISO,gran){
  const out=[], seen=new Set(); let d=_parseD(daISO); const fine=_parseD(aISO);
  // I giorni di chiusura non generano bucket: sulla granularita' giornaliera
  // producevano una lunga linea piatta a zero, indistinguibile da giorni aperti
  // senza incasso. Su settimana/mese il bucket resta se almeno un giorno e'
  // aperto, altrimenti sparisce.
  while(d<=fine){
    const g=_isoD(d);
    if(!_isChiuso(g)){ const k=_plBucket(g,gran); if(!seen.has(k)){ seen.add(k); out.push(k); } }
    d=_shiftD(d,1);
  }
  return out;
}
// Delta % vs periodo precedente, già formattato.
function _plDelta(cur,prev){
  const c=parseFloat(cur)||0, p=parseFloat(prev)||0;
  if(!p) return c>0?`<span style="color:#30D158">nuovo</span>`:`<span style="color:var(--txt4)">—</span>`;
  const v=(c-p)/Math.abs(p)*100;
  const col=v>=0?"#30D158":"#FF453A";
  return `<span style="color:${col}">${v>=0?"▲":"▼"} ${fmtN(Math.abs(v),1)}%</span> <span style="color:var(--txt4)">vs prec.</span>`;
}

// ─── PLANCIA · UI HELPERS ─────────────────────────────────────────────────────
// Estratti da renderPlancia (M1): pura presentazione, nessuno stato locale.
function _plPf(v){ return parseFloat(v)||0; }
function _plKpiCard(k){
  return `<div class="kpi-card kpi-compact"><div class="kpi-label">${k.label}</div><div class="kpi-val ${k.cls}">${k.value}</div><div class="kpi-sub">${k.sub}</div></div>`;
}
function _plBigCard(label,val,sub,color){
  return `<div class="kpi-card kpi-compact"><div class="kpi-label">${label}</div><div class="kpi-val" style="color:${color||'var(--txt)'}">${val}</div><div class="kpi-sub">${sub}</div></div>`;
}
function _plSegBtn(attivo,val,label,fn){
  return `<button onclick="${fn}('${val}')" style="padding:6px 12px;font-size:12px;font-family:inherit;letter-spacing:.04em;cursor:pointer;border:1px solid ${attivo?"rgba(var(--amber3-rgb,180,83,9),.55)":"var(--border)"};background:${attivo?"rgba(var(--amber-rgb,255,159,10),.14)":"transparent"};color:${attivo?"var(--amber)":"var(--txt3)"}">${label}</button>`;
}
// Tabella generica top-10 (dead stock, rotazione).
function _plTbl(title,icon,rows,cols,empty){
  return `<div class="card" style="padding:0">
    <div style="padding:12px 20px;border-bottom:1px solid var(--border);display:flex;align-items:center;gap:6px"><span style="color:var(--amber3)">${icon}</span><span style="font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:var(--txt2)">${title}</span>${rows.length>10?`<span style="margin-left:auto;font-size:12px;color:var(--txt4)">top 10 di ${rows.length}</span>`:""}</div>
    ${rows.length===0?`<div style="padding:28px;text-align:center;color:#30D158;font-size:12px">${empty}</div>`:`<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12px">
      <thead><tr style="border-bottom:1px solid var(--border)">${cols.map(c=>`<th style="text-align:${c.r?'right':'left'};padding:7px ${c.r?'12px':'20px'};color:var(--txt4);font-weight:500;font-size:11px;letter-spacing:.08em;text-transform:uppercase">${c.h}</th>`).join("")}</tr></thead>
      <tbody>${rows.slice(0,10).map(row=>`<tr style="border-bottom:1px solid var(--border)">${cols.map(c=>`<td style="padding:7px ${c.r?'12px':'20px'};text-align:${c.r?'right':'left'};${c.style||'color:var(--txt2)'}">${c.render(row)}</td>`).join("")}</tr>`).join("")}</tbody>
    </table></div>`}
  </div>`;
}

// ─── PLANCIA · COMPUTE ────────────────────────────────────────────────────────
// Unico punto di calcolo della dashboard: restituisce il contesto D consumato
// dalle sezioni di render e dai grafici. Effetti collaterali ammessi: clamp
// delle pagine (planciaFornPage / planciaMagPage) sui totali correnti.
function _plCompute(){
  const s=getStats();
  const wineMap=Object.fromEntries(wines.map(w=>[w.id,w]));
  const regioni=[...new Set(wines.map(w=>w.regione).filter(Boolean))].sort();
  const tipoList=[...new Set(wines.map(w=>w.tipologia).filter(Boolean))].sort();
  const _wineNaz={}, _naz2reg={};
  wines.forEach(w=>{ const nz=inferPaese(w.nazione,w.regione,w.zona)||""; _wineNaz[w.id]=nz; if(w.regione){ (_naz2reg[nz]=_naz2reg[nz]||new Set()).add(w.regione); } });
  const nazioni=[...new Set(wines.map(w=>_wineNaz[w.id]).filter(Boolean))].sort();
  const regioniFiltrate=analyticsNazione?[...(_naz2reg[analyticsNazione]||new Set())].sort():regioni;

  const _EPOCH="2026-01-01";
  const _mov=movements.filter(m=>(m.data||"")>=_EPOCH);
  const _pf=_plPf;

  // ── VENDITE filtrate (periodo + regione/tipologia/nazione) ──
  const R=_plRange();
  const _inRange=(m,da,a)=>{const d=(m.data||"");return d>=da&&d<=a;};
  const _vendAll=_mov.filter(m=>m.tipo==="scarico").map(m=>({...m,wine:wineMap[m.wineId]||null}))
    .filter(m=>m.wine&&(!analyticsNazione||_wineNaz[m.wine.id]===analyticsNazione)&&(!analyticsRegione||m.wine.regione===analyticsRegione)&&(!analyticsTipo||m.wine.tipologia===analyticsTipo));
  const vendFilt=_vendAll.filter(m=>_inRange(m,R.da,R.a));
  const vendPrev=_vendAll.filter(m=>_inRange(m,R.prevDa,R.prevA));
  const _agg=arr=>{
    const q=arr.reduce((a,m)=>a+(parseInt(m.qty)||0),0);
    const rv=arr.reduce((a,m)=>a+calcRicavoMovimento(m,m.wine),0);
    const sv=arr.reduce((a,m)=>a+calcServizioMovimento(m),0);
    const co=arr.reduce((a,m)=>a+calcCostoMovimento(m,m.wine),0);
    return {qty:q, ricavoVino:rv, servizio:sv, ricavo:rv+sv, costo:co, margine:rv+sv-co};
  };
  const A=_agg(vendFilt), P=_agg(vendPrev);
  const serviziPer=_plServizi(R.da,R.a)||1, serviziPrev=_plServizi(R.prevDa,R.prevA)||1;
  const totQty=A.qty, totRicavoVino=A.ricavoVino, totServizio=A.servizio;
  const totRicavo=A.ricavo, totCosto=A.costo, totMargine=A.margine;
  const foodCostPct = totRicavo ? totCosto/totRicavo*100 : 0;
  const ricavoPerServizio = totRicavo/serviziPer;
  const ricavoPerBt = totQty ? totRicavo/totQty : 0;
  const btPerServizio = totQty/serviziPer;

  // Trend alla granularità scelta, sull'intervallo selezionato
  const monthMap={};
  _plBuckets(R.da,R.a,_plGran).forEach(k=>{ monthMap[k]={key:k,label:_plBucketLabel(k,_plGran),ricavo:0,costo:0,vendute:0}; });
  const wineMarginMap={};
  vendFilt.forEach(m=>{
    const key=_plBucket(m.data||"",_plGran);
    if(monthMap[key]){monthMap[key].ricavo+=calcRicavoTotaleMovimento(m,m.wine);monthMap[key].costo+=calcCostoMovimento(m,m.wine);monthMap[key].vendute+=m.qty;}
    const mb=calcRicavoMovimento(m,m.wine)-calcCostoMovimento(m,m.wine);
    if(!wineMarginMap[m.wineId]) wineMarginMap[m.wineId]={name:m.wine.nome,margine:0,qty:0};
    wineMarginMap[m.wineId].margine+=mb; wineMarginMap[m.wineId].qty+=m.qty;
  });
  const trendData=Object.values(monthMap).map(d=>({...d,margine:d.ricavo-d.costo}));
  const topMargin=Object.values(wineMarginMap).sort((a,b)=>b.margine-a.margine).slice(0,10);

  // Best sellers Top 5
  const bySales={};
  vendFilt.forEach(m=>{if(!bySales[m.wineId])bySales[m.wineId]={wineName:m.wineName,produttore:m.produttore,qty:0,ricavo:0,costo:0};bySales[m.wineId].qty+=m.qty;bySales[m.wineId].ricavo+=calcRicavoMovimento(m,m.wine);bySales[m.wineId].costo+=calcCostoMovimento(m,m.wine);});
  const bestSellers=Object.values(bySales).sort((a,b)=>b.qty-a.qty).slice(0,5);
  const maxQty=bestSellers[0]?.qty||1;

  // STOCK per tipologia (snapshot)
  const _giacByTipo=wines.reduce((acc,w)=>{if(w.giacenza>0)acc[w.tipologia]=(acc[w.tipologia]||0)+w.giacenza;return acc;},{});
  const tipoPie=TIPOLOGIE.filter(t=>_giacByTipo[t]>0).map(t=>({name:t,value:_giacByTipo[t]}));

  // ACQUISTI per periodo
  const carichi=_mov.filter(_isAcquisto); // inventario di apertura escluso dagli acquisti
  function getAcquistiPerPeriodo(periodo){
    const buckets={};
    carichi.forEach(m=>{
      const w=wineMap[m.wineId];
      const p=costoCarico(m,w);
      const iva=(parseInt(w?.iva)||22)/100;
      const data=m.data||""; if(!data) return;
      let key;
      if(periodo==="giorno") key=data;
      else if(periodo==="settimana"){const d=new Date(data);const jan4=new Date(d.getFullYear(),0,4);const w1=new Date(jan4);w1.setDate(jan4.getDate()-((jan4.getDay()+6)%7));const wn=Math.floor((d-w1)/(7*86400000))+1;key=`${d.getFullYear()}-S${String(wn).padStart(2,'0')}`;}
      else key=data.slice(0,7);
      if(!buckets[key]) buckets[key]={key,qty:0,costoNetto:0,costoConIva:0};
      buckets[key].qty+=m.qty; buckets[key].costoNetto+=p*m.qty; buckets[key].costoConIva+=p*(1+iva)*m.qty;
    });
    return Object.values(buckets).sort((a,b)=>a.key.localeCompare(b.key));
  }
  const acquistiData=getAcquistiPerPeriodo(analyticsAcquistiPeriodo);
  const periodoLabels={giorno:"Giorno",settimana:"Settimana",mese:"Mese"};

  // ordini aperti (widget)
  const ordiniOpen=orders.filter(o=>o.stato==="attesa"||o.stato==="confermato_pendente");
  const ordiniPending=orders.filter(o=>o.stato==="confermato_pendente");
  const ordiniValTot=ordiniOpen.reduce((acc,o)=>(o.referenze||[]).reduce((x,r)=>x+(parseFloat(r.prezzoAcq)||0)*(1+(parseInt(r.iva)||22)/100)*(parseInt(r.qty)||0),acc),0);
  const ordiniQtyTot=ordiniOpen.reduce((acc,o)=>(o.referenze||[]).reduce((x,r)=>x+(parseInt(r.qty)||0),acc),0);

  // KPI STATO cantina
  const kpiStato1=[
    {label:"Ref. Attive",value:s.refAttive,sub:`su ${s.referenze} totali`,cls:"c-amber"},
    {label:"Ref. Terminate",value:s.refEsaurite,sub:"giacenza esaurita",cls:"c-red"},
    {label:"Giacenza",value:s.giacenzaTot,sub:"bottiglie totali",cls:"c-amber3"},
  ];
  const kpiStato2=[
    {label:"Valore al Costo",value:fmt(s.valoreTot),sub:"costo acquisto × giacenza (escl. IVA)",cls:"c-orange"},
    {label:"Margine Lordo",value:fmt(s.margineLordoTot),sub:"potenziale vendita",cls:"c-blue"},
  ];

  // DIREZIONE — patrimonio
  const capImmob=_pf(s.valoreTot);
  const valRealizzo=_pf(s.valoreCarta);
  const margAbs=_pf(s.margineLordoTot);
  const margPct=valRealizzo>0?(margAbs/valRealizzo*100):0;

  // Conto economico ultimi 30 giorni (cassa)
  const _d30=new Date(); _d30.setDate(_d30.getDate()-30); const _cut30=_d30.toISOString().slice(0,10);
  let costo30=0,ricavo30=0,cQ30=0,sQ30=0;
  movements.filter(m=>!m.deleted&&(m.data||"")>=_cut30).forEach(m=>{
    const w=wineMap[m.wineId]; const q=parseInt(m.qty)||0;
    if(m.tipo==="carico"){ if(_isCaricoIniziale(m)) return; const p=costoCarico(m,w); const iva=(parseInt(w?.iva)||22)/100; costo30+=p*(1+iva)*q; cQ30+=q; }
    else if(m.tipo==="scarico"){ ricavo30+=_pf(calcRicavoTotaleMovimento(m,w)); sQ30+=q; }
  });
  const netto30=ricavo30-costo30;

  // APPROVVIGIONAMENTO & FORNITORI (carichi ≥ 2026-01-01)
  const _fEpoch="2026-01-01";
  const _fCarichi=movements.filter(m=>_isAcquisto(m)&&(m.data||"")>=_fEpoch);
  const _fAgg={};
  let _fTot=0,_fBt=0;
  let _fManqBt=0,_fManqRighe=0,_fManqImp=0;
  _fCarichi.forEach(m=>{
    const w=wineMap[m.wineId];
    const key=((m.fornitore||w?.distributore||"").trim())||"Fornitore Sconosciuto";
    const pLot=_pf(m.prezzoAcqLotto);
    const lotMissing=pLot<=0;
    const p=pLot||_pf(w?.prezzoAcq);
    const iva=(parseInt(w?.iva)||22)/100;
    const q=parseInt(m.qty)||0;
    const imp=p*(1+iva)*q;
    if(!_fAgg[key]) _fAgg[key]={forn:key,spesa:0,bt:0,ordini:new Set(),manqBt:0,manqRighe:0,manqImp:0};
    _fAgg[key].spesa+=imp; _fAgg[key].bt+=q;
    if(lotMissing){ _fAgg[key].manqBt+=q; _fAgg[key].manqRighe++; _fAgg[key].manqImp+=imp; _fManqBt+=q; _fManqRighe++; _fManqImp+=imp; }
    const ordKey=(m.fattura||m.data||"")+"";
    _fAgg[key].ordini.add(ordKey);
    _fTot+=imp; _fBt+=q;
  });
  const _fRank=Object.values(_fAgg).map(x=>({forn:x.forn,spesa:x.spesa,bt:x.bt,nOrdini:x.ordini.size,manqBt:x.manqBt,manqRighe:x.manqRighe,manqImp:x.manqImp})).sort((a,b)=>b.spesa-a.spesa);
  const _fCostoMedio=_fBt>0?_fTot/_fBt:0;
  const _fDiary=[..._fCarichi].sort((a,b)=>(b.data||"").localeCompare(a.data||"")||(b.ts||0)-(a.ts||0)).slice(0,5);
  const _nOrdiniPeriodo=orders.filter(o=>(o.dataOrdine||"")>=_fEpoch).length;

  // Storico Acquisti — totali
  const totAcqQty=carichi.reduce((a,m)=>a+m.qty,0);
  const totAcqNetto=carichi.reduce((a,m)=>{const w=wineMap[m.wineId];const p=costoCarico(m,w);return a+p*m.qty;},0);
  const totAcqIva=carichi.reduce((a,m)=>{const w=wineMap[m.wineId];const p=costoCarico(m,w);const iva=(parseInt(w?.iva)||22)/100;return a+p*iva*m.qty;},0);
  const totAcqConIva=totAcqNetto+totAcqIva;

  // Breakdown Ordini per Fornitore (gen→oggi) — paginato
  const spesaForn={};
  carichi.forEach(m=>{
    const w=wineMap[m.wineId];
    const forn=((m.fornitore||w?.distributore||"").trim())||"Fornitore Sconosciuto";
    const p=costoCarico(m,w);
    const iva=(parseInt(w?.iva)||22)/100;
    if(!spesaForn[forn]) spesaForn[forn]={forn,spesa:0,bottiglie:0,valMag:0};
    spesaForn[forn].spesa+=p*(1+iva)*m.qty;
    spesaForn[forn].bottiglie+=m.qty;
  });
  // Val. magazzino: sommato SOLO ai fornitori gia' attivi nel periodo, per non
  // creare righe fantasma in una tabella intitolata "gen->oggi".
  wines.forEach(w=>{
    const forn=((w.distributore||"").trim())||"Fornitore Sconosciuto";
    if(!spesaForn[forn]) return;
    spesaForn[forn].valMag+=calcValore(w);
  });
  // Tabella separata: giacenza a magazzino per TUTTI i fornitori in anagrafica,
  // indipendentemente dal periodo. Risponde a "quanto vale la cantina per fornitore".
  const magForn={};
  wines.forEach(w=>{
    const forn=((w.distributore||"").trim())||"Fornitore Sconosciuto";
    const bt=parseInt(w.giacenza)||0;
    if(!magForn[forn]) magForn[forn]={forn,bottiglie:0,valMag:0,valCarta:0,referenze:0};
    magForn[forn].referenze++;
    magForn[forn].bottiglie+=bt;
    magForn[forn].valMag+=calcValore(w);
    magForn[forn].valCarta+=(parseFloat(w.prezzoCarta)||0)*bt;
  });
  const reportMag=Object.values(magForn).filter(r=>r.bottiglie>0||r.valMag>0).sort((a,b)=>b.valMag-a.valMag);
  const totMagBt=reportMag.reduce((a,r)=>a+r.bottiglie,0);
  const totMagVal=reportMag.reduce((a,r)=>a+r.valMag,0);
  const totMagCarta=reportMag.reduce((a,r)=>a+r.valCarta,0);
  const MAG_PAGE=12;
  const nPagesM=Math.max(1,Math.ceil(reportMag.length/MAG_PAGE));
  if(planciaMagPage>=nPagesM) planciaMagPage=nPagesM-1;
  if(planciaMagPage<0) planciaMagPage=0;
  const magStart=planciaMagPage*MAG_PAGE;
  const pageMag=reportMag.slice(magStart,magStart+MAG_PAGE);
  const reportForn=Object.values(spesaForn).sort((a,b)=>b.spesa-a.spesa);
  const totSpesaForn=reportForn.reduce((a,r)=>a+r.spesa,0);
  const totBtForn=reportForn.reduce((a,r)=>a+r.bottiglie,0);
  const totValMag=reportForn.reduce((a,r)=>a+r.valMag,0);
  const FORN_PAGE=12;
  const nPagesF=Math.max(1,Math.ceil(reportForn.length/FORN_PAGE));
  if(planciaFornPage>=nPagesF) planciaFornPage=nPagesF-1;
  if(planciaFornPage<0) planciaFornPage=0;
  const pageStart=planciaFornPage*FORN_PAGE;
  const pageForn=reportForn.slice(pageStart,pageStart+FORN_PAGE);

  // GESTIONE & CARTA — derivati
  const nowD=new Date();
  const _days=(a,b)=>Math.floor((b-a)/86400000);
  const _iso=d=>d.toISOString().slice(0,10);
  const lastSale={}, sold90={};
  const cutoff90=_iso(new Date(nowD.getTime()-90*86400000));
  _mov.forEach(m=>{
    if(m.tipo!=="scarico") return;
    const d=m.data||"";
    if(d&&(!lastSale[m.wineId]||d>lastSale[m.wineId])) lastSale[m.wineId]=d;
    if(d>=cutoff90) sold90[m.wineId]=(sold90[m.wineId]||0)+m.qty;
  });
  const deadStock=[], markupRows=[];
  let inCartaCount=0, frescoCount=0, cartaSenzaPrezzo=0, capitaleFermo=0;
  wines.forEach(w=>{
    const g=parseInt(w.giacenza)||0;
    const carta=parseFloat(w.prezzoCarta)||0;
    const costo=calcCostoIvaBottiglia(w);
    if(carta>0) inCartaCount++;
    if(w.inFresco) frescoCount++;
    if(g>0&&carta<=0) cartaSenzaPrezzo++;
    if(g>0){
      const ls=lastSale[w.id];
      const giorni=ls?_days(new Date(ls),nowD):null;
      if(giorni===null||giorni>=180){ capitaleFermo+=calcValore(w); deadStock.push({nome:w.nome,produttore:w.produttore,g,valore:calcValore(w),giorni}); }
    }
    if(carta>0&&costo>0) markupRows.push(carta/costo);
  });
  deadStock.sort((a,b)=>b.valore-a.valore);

  // Rotazione (DIO), slow movers in alto
  const rotazione=wines.filter(w=>(parseInt(w.giacenza)||0)>0).map(w=>{
    const g=parseInt(w.giacenza)||0;
    const perDay=(sold90[w.id]||0)/90;
    return {nome:w.nome,produttore:w.produttore,annata:w.annata,g,venduti90:sold90[w.id]||0,dio:perDay>0?g/perDay:Infinity};
  }).sort((a,b)=>b.dio-a.dio);

  const markupMed=markupRows.length?markupRows.reduce((a,x)=>a+x,0)/markupRows.length:0;

  // Pareto margine (globale)
  const margByWine={};
  _mov.forEach(m=>{ if(m.tipo!=="scarico") return; const w=wineMap[m.wineId]; if(!w) return; margByWine[m.wineId]=(margByWine[m.wineId]||0)+(calcRicavoMovimento(m,w)-calcCostoMovimento(m,w)); });
  const margArr=Object.values(margByWine).sort((a,b)=>b-a);
  const totMargG=margArr.reduce((a,x)=>a+x,0);
  const top20n=Math.max(1,Math.ceil(margArr.length*0.2));
  const paretoPct=totMargG>0?margArr.slice(0,top20n).reduce((a,x)=>a+x,0)/totMargG*100:0;

  // Alert riordino
  let cEsaur=0,cMin=0,cRiord=0;
  wines.forEach(w=>{ const g=parseInt(w.giacenza)||0, sg=_getSoglie(w.id); if(g===0)cEsaur++; else if(g<=sg.min)cMin++; else if(g<=sg.riordino)cRiord++; });

  // Cash flow 12 mesi
  const cashMap={};
  const _cfEpoch="2026-01";
  for(let i=11;i>=0;i--){const d=new Date(nowD.getFullYear(),nowD.getMonth()-i,1);const key=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`;if(key<_cfEpoch)continue;cashMap[key]={label:d.toLocaleString("it-IT",{month:"short",year:"2-digit"}),ricavo:0,spesa:0};}
  _mov.forEach(m=>{
    const k=(m.data||"").slice(0,7); if(!cashMap[k]) return;
    const w=wineMap[m.wineId];
    if(m.tipo==="scarico"&&w) cashMap[k].ricavo+=calcRicavoTotaleMovimento(m,w);
    else if(m.tipo==="carico"&&!_isCaricoIniziale(m)){ const p=costoCarico(m,w); const iva=(parseInt(w?.iva)||22)/100; cashMap[k].spesa+=p*(1+iva)*m.qty; }
  });
  const cashData=Object.values(cashMap);

  const coperturaPct=s.refAttive?inCartaCount/s.refAttive*100:0;

  return {
    s, wineMap, nazioni, regioniFiltrate, tipoList,
    R, P, serviziPer, serviziPrev,
    totQty, totRicavoVino, totServizio, totRicavo, totCosto, totMargine,
    foodCostPct, ricavoPerServizio, ricavoPerBt, btPerServizio,
    trendData, topMargin, bestSellers, maxQty, tipoPie,
    acquistiData, periodoLabels,
    ordiniOpen, ordiniPending, ordiniValTot, ordiniQtyTot,
    kpiStato1, kpiStato2,
    capImmob, valRealizzo, margAbs, margPct,
    costo30, ricavo30, cQ30, sQ30, netto30,
    fEpoch:_fEpoch, fCarichiLen:_fCarichi.length, fTot:_fTot, fBt:_fBt,
    fManqBt:_fManqBt, fManqRighe:_fManqRighe, fManqImp:_fManqImp,
    fRank:_fRank, fCostoMedio:_fCostoMedio, fDiary:_fDiary, nOrdiniPeriodo:_nOrdiniPeriodo,
    totAcqQty, totAcqNetto, totAcqIva, totAcqConIva,
    reportForn, pageForn, pageStart, FORN_PAGE, nPagesF, totSpesaForn, totBtForn, totValMag,
    reportMag, pageMag, magStart, MAG_PAGE, nPagesM, totMagBt, totMagVal, totMagCarta,
    deadStock, capitaleFermo, rotazione,
    inCartaCount, frescoCount, cartaSenzaPrezzo, markupMed, paretoPct, top20n, coperturaPct,
    cEsaur, cMin, cRiord, cashData,
  };
}

// ─── PLANCIA · SEZIONI DI RENDER ──────────────────────────────────────────────
// §1 · DIREZIONE / PATRIMONIO
function _plSec1Direzione(D){
  return `<div class="pl-h">Patrimonio cantina · oggi</div>
    <div class="pl-mini-grid">
      ${_plBigCard("Capitale immobilizzato",fmt(D.capImmob),"costo inventario (ex IVA)","var(--amber)")}
      ${_plBigCard("Valore di realizzo",fmt(D.valRealizzo),"prezzo carta × giacenza","var(--txt)")}
      ${_plBigCard("Margine teorico medio",fmtN(D.margPct,1)+"%","≈ "+fmt(D.margAbs)+" potenziale","var(--txt)")}
      ${_plBigCard("Referenze",fmtN(D.s.refAttive,0)+" <span style=\"font-size:.7em;color:var(--txt3)\">in giacenza</span>",fmtN(D.s.referenze,0)+" in anagrafica · "+fmtN(D.s.giacenzaTot,0)+" bottiglie","var(--txt)")}
    </div>
    ${_plRipartizioneTipologie()}
    <div class="pl-h" style="margin-top:4px">Cassa · ultimi 30 giorni</div>
    <div class="pl-mini-grid">
      ${_plBigCard("Costo carichi",fmt(D.costo30),fmtN(D.cQ30,0)+" bt · IVA incl.","var(--txt)")}
      ${_plBigCard("Ricavo scarichi",fmt(D.ricavo30),fmtN(D.sQ30,0)+" bt · a carta","var(--green,#30D158)")}
      ${_plBigCard("Flusso netto",(D.netto30>=0?"+":"")+fmt(D.netto30),"ricavo − costo carichi",D.netto30>=0?"var(--green,#30D158)":"var(--red,#FF453A)")}
    </div>`;
}
function _plRipartizioneTipologie(){
  // Valore al costo per tipologia (spostato qui dall'Export: è una lettura, non un file)
  const s=getStats(); const tot=s.valoreTot||0;
  const rows=TIPOLOGIE.filter(t=>wines.some(w=>w.tipologia===t&&(w.giacenza||0)>0)).map(t=>{
    const tw=wines.filter(w=>w.tipologia===t);
    const tv=tw.reduce((a,w)=>a+calcValore(w),0), bt=tw.reduce((a,w)=>a+(w.giacenza||0),0), pct=tot?tv/tot*100:0;
    return {t,tv,bt,pct};
  }).sort((a,b)=>b.tv-a.tv);
  if(!rows.length) return "";
  return `<div class="pl-h" style="margin-top:4px">Valore al costo per tipologia</div>
    <div class="kpi-card" style="padding:14px 18px;margin-bottom:18px"><div class="pl-rip">${rows.map(r=>`<div class="pl-rip-r">
      <span class="pl-rip-b">${badge(r.t)}</span>
      <div class="mini-bar" style="flex:1"><div class="mini-bar-fill" style="width:${r.pct.toFixed(1)}%"></div></div>
      <span class="pl-rip-n">${fmtN(r.bt,0)} bt</span><span class="pl-rip-v">${fmt(r.tv)}</span><span class="pl-rip-p">${fmtN(r.pct,1)}%</span>
    </div>`).join("")}</div></div>`;
}

// §2 · VENDITE & ROTAZIONE (filtri, selettore periodo, KPI, grafici, best sellers)
function _plSec2Vendite(D){
  const {R,P}=D;
  let html=`<div class="pl-h" style="margin-top:0">Vendite & Rotazione</div>`;
  // Filtri performance
  html+=`<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;align-items:center">
    <span style="font-size:11px;letter-spacing:.22em;text-transform:uppercase;color:var(--txt4)">Performance</span>
    <select class="form-select" style="width:auto" onchange="analyticsNazione=this.value;analyticsRegione='';render()">
      <option value="">Tutte le nazioni</option>
      ${D.nazioni.map(n=>`<option value="${h(n)}" ${analyticsNazione===n?"selected":""}>${h(n)}</option>`).join("")}
    </select>
    <select class="form-select" style="width:auto" onchange="analyticsRegione=this.value;render()"${D.regioniFiltrate.length===0?" disabled":""}>
      <option value="">${analyticsNazione?"Tutte le regioni · "+h(analyticsNazione):"Tutte le regioni"}</option>
      ${D.regioniFiltrate.map(r=>`<option value="${h(r)}" ${analyticsRegione===r?"selected":""}>${h(r)}</option>`).join("")}
    </select>
    <select class="form-select" style="width:auto" onchange="analyticsTipo=this.value;render()">
      <option value="">Tutte le tipologie</option>
      ${D.tipoList.map(t=>`<option value="${t}" ${analyticsTipo===t?"selected":""}>${h(t)}</option>`).join("")}
    </select>
    ${(analyticsNazione||analyticsRegione||analyticsTipo)?`<button class="btn-outline btn-sm" onclick="analyticsNazione='';analyticsRegione='';analyticsTipo='';render()">${ic("x")} Reset</button>`:""}
    <span style="margin-left:auto;font-size:12px;color:var(--txt4)">${D.totQty} bottiglie vendute</span>
  </div>`;
  // ── SELETTORE PERIODO + GRANULARITÀ (pilota tutta la pagina) ──
  html+=`<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:14px">
    <div style="display:flex;gap:1px">
      ${[["oggi","Oggi"],["7g","7 giorni"],["mese","Mese corrente"],["meseScorso","Mese scorso"]].map(([v,l])=>_plSegBtn(_plPer===v,v,l,"_plSetPer")).join("")}
    </div>
    <div style="display:flex;gap:6px;align-items:center">
      <input type="date" class="form-input" style="width:auto;font-size:12px;padding:4px 8px" value="${h(_plDa||R.da)}" onchange="_plSetData('da',this.value)">
      <span style="color:var(--txt4);font-size:12px">→</span>
      <input type="date" class="form-input" style="width:auto;font-size:12px;padding:4px 8px" value="${h(_plA||R.a)}" onchange="_plSetData('a',this.value)">
    </div>
    <div style="display:flex;gap:1px;margin-left:auto">
      <span style="align-self:center;font-size:12px;color:var(--txt4);margin-right:8px;letter-spacing:.1em;text-transform:uppercase">Vista</span>
      ${[["giorno","Giorno"],["settimana","Settimana"],["mese","Mese"]].map(([v,l])=>_plSegBtn(_plGran===v,v,l,"_plSetGran")).join("")}
    </div>
  </div>
  <div style="font-size:12px;color:var(--txt4);margin-bottom:14px;letter-spacing:.04em">
    ${h(R.label)} · ${h(R.dLabel)} · ${R.giorni} giorni di calendario · <span style="color:var(--amber3)">${D.serviziPer} servizi di apertura</span>${(()=>{const n=_notaChiusure(R.da,R.a);return n?` · <span style="color:var(--txt4)">${h(n)}</span>`:"";})()}
    &nbsp;·&nbsp; confronto con ${h(_parseD(R.prevDa).toLocaleDateString("it-IT"))} → ${h(_parseD(R.prevA).toLocaleDateString("it-IT"))}
  </div>`;
  // Fila principale: le tre letture che decidono il periodo
  const fc=D.foodCostPct, fcOk=fc<=35, fcCol=fcOk?"var(--green,#30D158)":"var(--red,#FF453A)";
  html+=`<div class="pl-hero">
    <div class="kpi-card"><div class="kpi-label">Ricavo del periodo</div><div class="kpi-val">${fmt(D.totRicavo)}</div><div class="kpi-sub">${_plDelta(D.totRicavo,P.ricavo)}${D.totServizio>0?`<br><span style="color:var(--txt4)">vino ${fmt(D.totRicavoVino)} + servizio ${fmt(D.totServizio)}</span>`:""}</div></div>
    <div class="kpi-card"><div class="kpi-label">Margine realizzato</div><div class="kpi-val" style="color:${D.totMargine>=0?"var(--txt)":"var(--red,#FF453A)"}">${fmt(D.totMargine)}</div><div class="kpi-sub">${_plDelta(D.totMargine,P.margine)}<br><span style="color:var(--txt4)">${D.totRicavo?fmtN(D.totMargine/D.totRicavo*100,1)+"% del ricavo":"—"}</span></div></div>
    <div class="kpi-card"><div class="kpi-label">Costo merce</div><div class="kpi-val" style="color:${fcCol}">${fmtN(fc,1)}%</div>
      <div class="pl-gauge" title="obiettivo ≤ 35%"><i style="width:${Math.min(100,fc/60*100)}%;background:${fcCol}"></i><b style="left:${35/60*100}%"></b></div>
      <div class="kpi-sub">${fmt(D.totCosto)} sul venduto · <span style="color:var(--txt3)">obiettivo ≤ 35%</span></div></div>
  </div>`;
  // Il resto, compatto
  html+=`<div class="pl-mini-grid">
    ${[
      {label:"Bottiglie vendute",value:D.totQty,cls:"",sub:_plDelta(D.totQty,P.qty)+` · ${fmtN(D.btPerServizio,1)}/servizio`},
      {label:"Ricavo per servizio",value:fmt(D.ricavoPerServizio),cls:"",sub:_plDelta(D.ricavoPerServizio,P.ricavo/D.serviziPrev)},
      {label:"Ricavo medio/bottiglia",value:fmt(D.ricavoPerBt),cls:"",sub:"servizio incluso"},
      ...((parseFloat(CONFIG.servizioBottiglia)||D.totServizio)?[{label:"Peso del servizio",value:`${fmtN(D.totRicavo?D.totServizio/D.totRicavo*100:0,1)}%`,cls:"",sub:`${fmt(D.totServizio)} · margine 100%`}]:[]), // solo dove il servizio al banco esiste
      {label:"Servizi nel periodo",value:D.serviziPer,cls:"",sub:`${R.giorni} giorni di calendario`},
    ].map(_plKpiCard).join("")}
  </div>`;
  // Trend | Top 10 margine
  html+=`<div class="kpi-grid g2" style="margin-bottom:20px">
    <div class="card">
      <div class="section-label"><span>${ic("trend")} Andamento per ${_plGran==="giorno"?"Giorno":_plGran==="settimana"?"Settimana":"Mese"}</span></div>
      <div style="font-size:11px;letter-spacing:.15em;text-transform:uppercase;color:var(--txt3);margin:4px 0 4px"><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#30D158;margin-right:6px;vertical-align:middle"></span>Ricavo</div><div class="chart-container" style="height:130px"><canvas id="ch-trend"></canvas></div>
      <div style="font-size:11px;letter-spacing:.15em;text-transform:uppercase;color:var(--txt3);margin:10px 0 4px"><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#3b82f6;margin-right:6px;vertical-align:middle"></span>Margine</div><div class="chart-container" style="height:130px"><canvas id="ch-trend-margine"></canvas></div>
    </div>
    <div class="card">
      <div class="section-label"><span>${ic("euro")} Top 10 per Margine Realizzato</span></div>
      ${D.topMargin.length===0?`<div style="text-align:center;padding:24px;color:var(--txt4);font-size:12px">Nessuna vendita registrata</div>`:`<div class="chart-container" style="height:300px"><canvas id="ch-topmargin"></canvas></div>`}
    </div>
  </div>`;
  // Best Sellers Top 5
  html+=`<div class="card" style="padding:0;margin-bottom:12px">
    <div style="padding:12px 20px;border-bottom:1px solid var(--border);display:flex;align-items:center;gap:6px"><span style="color:var(--amber3)">${ic("trophy")}</span><span style="font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:var(--txt2)">Best Sellers — Top 5 per Bottiglie</span></div>
    <div style="padding:16px;display:flex;flex-direction:column;gap:12px">
      ${D.bestSellers.length===0?`<div style="text-align:center;padding:24px;color:var(--txt4);font-size:12px">Nessuna vendita registrata</div>`:
      D.bestSellers.map((b,i)=>{const marg=b.ricavo-b.costo;const mp=b.ricavo?(marg/b.ricavo*100):0;return `<div>
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px">
          <span style="font-size:12px;color:var(--txt4);width:16px">#${i+1}</span>
          <div style="flex:1;min-width:0"><div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px">${h(b.wineName)}</div><div style="color:var(--txt4);font-size:12px">${h(b.produttore)}</div></div>
          <div style="text-align:right"><div style="color:var(--amber);font-family:'Montserrat',sans-serif;font-size:1rem">${b.qty} bt</div><div style="color:${mp>=0?"#30D158":"#FF453A"};font-size:12px">${fmtN(mp,1)}% marg.</div></div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;padding-left:26px">
          <div class="mini-bar"><div class="mini-bar-fill" style="width:${Math.min(100,(b.qty/D.maxQty)*100)}%"></div></div>
          <span style="font-size:12px;color:#30D158;width:72px;text-align:right">${fmt(marg)}</span>
        </div>
      </div>`}).join("")}
    </div>
  </div>`;
  // Rotazione Lenta (subito dopo Best Sellers)
  const rotCard=_plTbl("Rotazione Lenta · giorni di giacenza (DIO, base 90 gg)",ic("clock"),D.rotazione,[
    {h:"Vino",render:r=>`<div style="max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(r.nome)}${r.annata?` <span style="color:var(--txt4);font-size:12px">${h(r.annata)}</span>`:""}</div><div style="color:var(--txt4);font-size:12px">${h(r.produttore||'—')}</div>`},
    {h:"Giac.",r:true,style:"color:var(--txt3)",render:r=>r.g},
    {h:"Venduti 90gg",r:true,style:"color:var(--txt3)",render:r=>r.venduti90},
    {h:"Giorni stock",r:true,style:"font-family:'Montserrat',sans-serif;color:var(--amber)",render:r=>r.dio===Infinity?"∞":Math.round(r.dio)},
  ],"Nessuna referenza in giacenza");
  html+=`<div style="margin-bottom:20px">${rotCard}</div>`;
  return html;
}

// §3 · APPROVVIGIONAMENTO & FORNITORI (+ cash flow uscite)
function _plSec3Fornitori(D){
  const {wineMap,periodoLabels,acquistiData}=D;
  let html=`<style>@media(max-width:640px){.pl-forn-grid{grid-template-columns:1fr!important}}</style>
  <div style="font-size:11px;letter-spacing:.22em;text-transform:uppercase;color:var(--txt4);margin:28px 0 8px">Approvvigionamento & Fornitori · da gen 2026</div>
  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-bottom:14px">
    ${_plBigCard("Totale Speso",fmt(D.fTot),"carichi IVA incl. · da gen 2026","var(--txt)")}
    ${_plBigCard("Bottiglie Comprate",fmtN(D.fBt,0),"volume acquistato · da gen 2026","var(--txt)")}
    ${_plBigCard("Ordini Effettuati",fmtN(D.nOrdiniPeriodo,0),"ordini dal 2026","var(--txt)")}
    ${_plBigCard("Costo Medio / bt",fmt(D.fCostoMedio),"IVA incl. per bottiglia","var(--txt)")}
  </div>
  <div class="pl-forn-grid" style="display:grid;grid-template-columns:3fr 2fr;gap:14px;margin-bottom:24px">
    <div class="card" style="padding:0">
      <div style="padding:12px 18px;border-bottom:1px solid var(--border);font-size:12px;letter-spacing:.16em;text-transform:uppercase;color:var(--txt2)">${ic("factory")} Classifica Fornitori · spesa</div>
      ${D.fManqRighe>0?`<div style="margin:8px 12px;padding:9px 12px;background:rgba(var(--amber-rgb,255,159,10),.12);border:1px solid rgba(var(--amber3-rgb,180,83,9),.5);border-radius:8px;font-size:12px;color:var(--amber);line-height:1.45">
        ${ic("alert")} <b>${fmtN(D.fManqRighe,0)}</b> carich${D.fManqRighe===1?'i':'i'} su <b>${fmtN(D.fCarichiLen,0)}</b> (<b>${fmtN(D.fManqBt,0)}</b> bt) senza <code>prezzoAcqLotto</code> → stimati sul costo corrente della scheda, potenzialmente svalutato.
        <span style="color:var(--txt3)">Valore su fallback: <b style="color:var(--amber)">${fmt(D.fManqImp)}</b> · ${D.fTot>0?fmtN(D.fManqImp/D.fTot*100,0):0}% del totale poggia su costi non affidabili.</span>
      </div>`:""}
      <div style="padding:4px 0">
        ${D.fRank.length===0?`<div style="padding:24px;text-align:center;color:var(--txt4);font-size:12px">Nessun carico dal ${D.fEpoch}</div>`:
        D.fRank.slice(0,12).map((r,i)=>`<div onclick="drillFornitore('${encodeURIComponent(r.forn)}')" title="Vedi i carichi e gli ordini di ${h(r.forn)}" style="display:flex;align-items:center;gap:12px;padding:9px 18px;border-bottom:1px solid var(--border);cursor:pointer;transition:background .12s" onmouseover="this.style.background='rgba(var(--amber-rgb,255,159,10),.06)'" onmouseout="this.style.background='none'">
          <span style="font-size:12px;color:var(--txt4);width:18px;font-family:'Montserrat',sans-serif">${i+1}</span>
          <div style="flex:1;min-width:0">
            <div style="font-size:13px;color:var(--txt1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${h(r.forn)}${r.manqBt>0?` <span title="${fmtN(r.manqRighe,0)} carichi senza costo lotto · ${fmt(r.manqImp)} su fallback" style="display:inline-block;font-size:11px;color:var(--amber);border:1px solid rgba(var(--amber3-rgb,180,83,9),.5);background:rgba(var(--amber-rgb,255,159,10),.12);border-radius:4px;padding:0 5px;vertical-align:middle;font-family:'Montserrat',sans-serif">${ic("alert")} ${fmtN(r.manqBt,0)}</span>`:""}</div>
            <div style="font-size:12px;color:var(--txt4)">${fmtN(r.bt,0)} bt · ${r.nOrdini} ordin${r.nOrdini===1?'e':'i'} · <span style="color:var(--amber3)">dettaglio ›</span></div>
          </div>
          <div style="font-family:'Montserrat',sans-serif;color:var(--amber);font-size:.95rem;white-space:nowrap">${fmt(r.spesa)}</div>
        </div>`).join("")}
      </div>
    </div>
    <div class="card" style="padding:0">
      <div style="padding:12px 18px;border-bottom:1px solid var(--border);font-size:12px;letter-spacing:.16em;text-transform:uppercase;color:var(--txt2)">${ic("calendar")} Ultimi Carichi</div>
      <div style="padding:4px 0">
        ${D.fDiary.length===0?`<div style="padding:24px;text-align:center;color:var(--txt4);font-size:12px">—</div>`:
        D.fDiary.map(m=>{const w=wineMap[m.wineId];const key=((m.fornitore||w?.distributore||"").trim())||"Fornitore Sconosciuto";const p=costoCarico(m,w);const iva=(parseInt(w?.iva)||22)/100;const q=parseInt(m.qty)||0;const imp=p*(1+iva)*q;return `<div style="display:flex;align-items:center;gap:10px;padding:9px 18px;border-bottom:1px solid var(--border)">
          <div style="flex:1;min-width:0">
            <div style="font-size:13px;color:var(--txt1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${h(key)}</div>
            <div style="font-size:12px;color:var(--txt4)">${_fmtDataIT(m.data)||'—'} · ${fmtN(q,0)} bt</div>
          </div>
          <div style="font-family:'Montserrat',sans-serif;color:var(--txt2);font-size:.9rem;white-space:nowrap">${fmt(imp)}</div>
        </div>`;}).join("")}
      </div>
    </div>
  </div>`;
  // widget ordini aperti
  const owColor=D.ordiniOpen.length>0?"rgba(var(--amber-rgb,255,159,10),.15)":"rgba(20,83,45,.2)";
  const owBorder=D.ordiniOpen.length>0?"rgba(var(--amber3-rgb,180,83,9),.5)":"rgba(21,128,61,.4)";
  html+=`<div style="background:${owColor};border:1px solid ${owBorder};padding:14px 20px;margin-bottom:24px;display:flex;align-items:center;gap:20px;flex-wrap:wrap">
    <div style="font-size:1.6rem">${D.ordiniOpen.length>0?ic("box"):ic("checkCircle")}</div>
    <div style="flex:1;min-width:0">
      <div style="font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:var(--txt3);margin-bottom:4px">Ordini Fornitore Aperti</div>
      ${D.ordiniOpen.length===0
        ? `<div style="font-family:'Montserrat',sans-serif;font-weight:300;font-size:1.15rem;color:#30D158">Nessun ordine in sospeso</div>`
        : `<div style="display:flex;align-items:baseline;gap:16px;flex-wrap:wrap">
            <div style="font-family:'Montserrat',sans-serif;font-weight:300;font-size:1.5rem;color:var(--amber)">${D.ordiniOpen.length} <span style="font-size:.85rem;color:var(--txt3)">ordini</span></div>
            <div style="font-size:12px;color:var(--txt2)">${D.ordiniQtyTot} bottiglie · <span style="color:var(--amber)">${fmt(D.ordiniValTot)}</span> stimato IVA incl.</div>
            ${D.ordiniPending.length>0?`<div style="font-size:12px;padding:2px 8px;background:#16a34a22;border:1px solid #16a34a55;color:#30D158">${D.ordiniPending.length} ricevut${D.ordiniPending.length===1?"o":"i"}, da caricare</div>`:""}
          </div>`}
    </div>
    <button class="btn-outline btn-sm" onclick="go('ordini')" style="${D.ordiniOpen.length>0?"border-color:var(--amber3);color:var(--amber)":"border-color:rgba(21,128,61,.5);color:#30D158"}">${D.ordiniOpen.length>0?"Vai agli ordini →":"Crea ordine →"}</button>
  </div>`;
  // Acquisti per periodo (chart, splittato)
  html+=`<div class="card" style="padding:0;margin-bottom:20px">
    <div style="padding:12px 20px;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px">
      <div style="display:flex;align-items:center;gap:6px"><span style="color:var(--amber3)">${ic("box")}</span><span style="font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:var(--txt2)">Acquisti per ${periodoLabels[analyticsAcquistiPeriodo]}</span>${(CARICO_MANUALE_NON_SPESA||CARICO_INIT_FINO)?`<span style="font-size:11px;color:var(--txt4);text-transform:none;letter-spacing:0"> \u00b7 solo carichi da ordine ricevuto</span>`:''}</div>
      <div style="display:flex;gap:4px">${["giorno","settimana","mese"].map(p=>`<button class="${analyticsAcquistiPeriodo===p?"btn-primary btn-sm":"btn-outline btn-sm"}" onclick="analyticsAcquistiPeriodo='${p}';render()">${periodoLabels[p]}</button>`).join("")}</div>
    </div>
    ${acquistiData.length===0?`<div style="padding:32px;text-align:center;color:var(--txt4);font-size:12px">Nessun carico registrato</div>`:`<div style="padding:16px 20px;display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px">
      <div><div style="font-size:11px;letter-spacing:.15em;text-transform:uppercase;color:var(--txt3);margin:0 0 4px"><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:var(--amber);margin-right:6px;vertical-align:middle"></span>Bottiglie acquistate</div><div class="chart-container" style="height:180px"><canvas id="chart-acquisti"></canvas></div></div>
      <div><div style="font-size:11px;letter-spacing:.15em;text-transform:uppercase;color:var(--txt3);margin:0 0 4px"><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#FF453A;margin-right:6px;vertical-align:middle"></span>Spesa (IVA incl.)</div><div class="chart-container" style="height:180px"><canvas id="chart-acquisti-spesa"></canvas></div></div>
    </div>`}
  </div>`;
  // Storico Acquisti (KPI + dettaglio)
  html+=`<div class="kpi-grid g4" style="margin-bottom:16px">
    ${[
      {label:"Bottiglie Acquistate",value:fmtN(D.totAcqQty,0),sub:"totale carichi",cls:"c-amber"},
      {label:"Spesa Netta (ex IVA)",value:fmt(D.totAcqNetto),sub:"imponibile totale",cls:"c-blue"},
      {label:"IVA Assolta",value:fmt(D.totAcqIva),sub:"IVA su acquisti",cls:"c-orange"},
      {label:"Spesa Totale (IVA incl.)",value:fmt(D.totAcqConIva),sub:"esborso effettivo",cls:"c-green"},
    ].map(_plKpiCard).join("")}
  </div>`;
  html+=`<div class="card" style="padding:0;margin-bottom:20px">
    <div style="padding:12px 20px;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px">
      <div style="display:flex;align-items:center;gap:6px"><span style="color:#c084fc">${ic("clipboard")}</span><span style="font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:var(--txt2)">Dettaglio Acquisti per ${periodoLabels[analyticsAcquistiPeriodo]}</span></div>
      <div style="display:flex;gap:4px">${["giorno","settimana","mese"].map(p=>`<button class="${analyticsAcquistiPeriodo===p?"btn-primary btn-sm":"btn-outline btn-sm"}" onclick="analyticsAcquistiPeriodo='${p}';render()">${periodoLabels[p]}</button>`).join("")}</div>
    </div>
    ${acquistiData.length===0?`<div style="padding:32px;text-align:center;color:var(--txt4);font-size:12px">Nessun carico registrato</div>`:`
    <div style="overflow-x:auto;max-height:300px;overflow-y:auto"><table style="width:100%;border-collapse:collapse;font-size:12px">
      <thead><tr style="border-bottom:1px solid var(--border);position:sticky;top:0;background:var(--bg2)">
        ${[periodoLabels[analyticsAcquistiPeriodo],"Bottiglie","Netto","IVA","Totale IVA incl."].map((c,i)=>`<th style="text-align:${i?'right':'left'};padding:8px ${i?'12px':'20px'};color:var(--txt4);font-weight:500;font-size:11px;letter-spacing:.1em;text-transform:uppercase">${c}</th>`).join("")}
      </tr></thead>
      <tbody>${[...acquistiData].reverse().map(d=>`<tr style="border-bottom:1px solid var(--border)">
        <td style="padding:7px 20px;color:var(--txt2)">${h(d.key)}</td>
        <td style="padding:7px 12px;text-align:right;color:var(--amber)">${fmtN(d.qty,0)}</td>
        <td style="padding:7px 12px;text-align:right;color:var(--txt2)">${fmt(d.costoNetto)}</td>
        <td style="padding:7px 12px;text-align:right;color:var(--txt3)">${fmt(d.costoConIva-d.costoNetto)}</td>
        <td style="padding:7px 12px;text-align:right;color:#30D158;font-weight:600">${fmt(d.costoConIva)}</td>
      </tr>`).join("")}</tbody>
      <tfoot><tr style="border-top:2px solid var(--border2)">
        <td style="padding:10px 20px;color:var(--txt3);font-size:11px;letter-spacing:.1em;text-transform:uppercase">Totale</td>
        <td style="padding:10px 12px;text-align:right;color:var(--amber)">${fmtN(D.totAcqQty,0)}</td>
        <td style="padding:10px 12px;text-align:right;color:var(--txt2)">${fmt(D.totAcqNetto)}</td>
        <td style="padding:10px 12px;text-align:right;color:var(--txt3)">${fmt(D.totAcqIva)}</td>
        <td style="padding:10px 12px;text-align:right;color:#30D158;font-weight:600">${fmt(D.totAcqConIva)}</td>
      </tr></tfoot>
    </table></div>`}
  </div>`;
  // Breakdown Ordini per Fornitore (paginato)
  html+=`<div class="card" style="padding:0;margin-bottom:20px">
    <div style="padding:14px 20px;border-bottom:1px solid var(--border);display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      <span style="color:#007AFF">${ic("factory")}</span>
      <span style="font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:var(--txt2)">Ordini per Fornitore · gen→oggi</span><span style="font-size:11px;color:var(--txt4)">solo fornitori con acquisti nel periodo</span>
      <span style="margin-left:auto;text-align:right"><span style="font-family:'Montserrat',sans-serif;color:#30D158;font-size:.95rem">${fmt(D.totSpesaForn)}</span><span style="color:var(--txt4);font-size:11px;letter-spacing:.1em;text-transform:uppercase;margin-left:6px">${fmtN(D.totBtForn,0)} bt · ${D.reportForn.length} fornitori</span></span>
    </div>
    ${D.reportForn.length===0?`<div style="padding:32px;text-align:center;color:var(--txt4);font-size:12px">Nessun carico registrato</div>`:`
    <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12px">
      <thead><tr style="border-bottom:1px solid var(--border)">
        <th style="text-align:left;padding:9px 20px;color:var(--txt4);font-weight:500;font-size:11px;letter-spacing:.1em;text-transform:uppercase">#</th>
        <th style="text-align:left;padding:9px 12px;color:var(--txt4);font-weight:500;font-size:11px;letter-spacing:.1em;text-transform:uppercase">Fornitore</th>
        <th style="text-align:right;padding:9px 12px;color:var(--txt4);font-weight:500;font-size:11px;letter-spacing:.1em;text-transform:uppercase">Bottiglie</th>
        <th style="text-align:right;padding:9px 12px;color:var(--txt4);font-weight:500;font-size:11px;letter-spacing:.1em;text-transform:uppercase">Importo Pagato</th>
        <th style="text-align:right;padding:9px 20px;color:var(--txt4);font-weight:500;font-size:11px;letter-spacing:.1em;text-transform:uppercase">Valore a Magazzino</th>
      </tr></thead>
      <tbody>${D.pageForn.map((r,i)=>`<tr style="border-bottom:1px solid var(--border)">
        <td style="padding:9px 20px;color:var(--txt4);font-family:'Montserrat',sans-serif;font-size:12px">${D.pageStart+i+1}</td>
        <td style="padding:9px 12px;color:var(--txt1);max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(r.forn)}</td>
        <td style="padding:9px 12px;text-align:right;color:var(--txt3)">${fmtN(r.bottiglie,0)}</td>
        <td style="padding:9px 12px;text-align:right;font-family:'Montserrat',sans-serif;color:var(--amber)">${fmt(r.spesa)}</td>
        <td style="padding:9px 20px;text-align:right;font-family:'Montserrat',sans-serif;color:var(--txt2)">${fmt(r.valMag)}</td>
      </tr>`).join("")}</tbody>
      <tfoot><tr style="border-top:2px solid var(--border2)">
        <td colspan="2" style="padding:11px 20px;color:var(--txt3);font-size:11px;letter-spacing:.1em;text-transform:uppercase">Totale (tutti)</td>
        <td style="padding:11px 12px;text-align:right;color:var(--txt2)">${fmtN(D.totBtForn,0)}</td>
        <td style="padding:11px 12px;text-align:right;font-family:'Montserrat',sans-serif;color:#30D158;font-weight:600">${fmt(D.totSpesaForn)}</td>
        <td style="padding:11px 20px;text-align:right;font-family:'Montserrat',sans-serif;color:var(--txt2)">${fmt(D.totValMag)}</td>
      </tr></tfoot>
    </table></div>
    ${D.nPagesF>1?`<div style="padding:12px 20px;border-top:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:10px">
      <button class="btn-outline btn-sm" ${planciaFornPage===0?"disabled style=\"opacity:.35;cursor:default\"":""} onclick="planciaFornPage--;render()">‹ Prec</button>
      <span style="font-size:12px;color:var(--txt4);letter-spacing:.08em">${D.pageStart+1}–${Math.min(D.pageStart+D.FORN_PAGE,D.reportForn.length)} di ${D.reportForn.length} · pag. ${planciaFornPage+1}/${D.nPagesF}</span>
      <button class="btn-outline btn-sm" ${planciaFornPage>=D.nPagesF-1?"disabled style=\"opacity:.35;cursor:default\"":""} onclick="planciaFornPage++;render()">Succ ›</button>
    </div>`:""}`}
  </div>`;
  // Valore a Magazzino per Fornitore (tutti i fornitori, indipendente dal periodo)
  html+=`<div class="card" style="padding:0;margin-bottom:20px">
    <div style="padding:14px 20px;border-bottom:1px solid var(--border);display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      <span style="color:var(--amber)">${ic("tag")}</span>
      <span style="font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:var(--txt2)">Valore a Magazzino per Fornitore</span>
      <span style="font-size:11px;color:var(--txt4)">tutti i fornitori \u00b7 giacenza attuale</span>
      <span style="margin-left:auto;text-align:right"><span style="font-family:'Montserrat',sans-serif;color:var(--txt2);font-size:.95rem">${fmt(D.totMagVal)}</span><span style="color:var(--txt4);font-size:11px;letter-spacing:.1em;text-transform:uppercase;margin-left:6px">${fmtN(D.totMagBt,0)} bt \u00b7 ${D.reportMag.length} fornitori</span></span>
    </div>
    ${D.reportMag.length===0?`<div style="padding:32px;text-align:center;color:var(--txt4);font-size:12px">Nessuna giacenza</div>`:`
    <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12px">
      <thead><tr style="border-bottom:1px solid var(--border)">
        <th style="text-align:left;padding:9px 20px;color:var(--txt4);font-weight:500;font-size:11px;letter-spacing:.1em;text-transform:uppercase">#</th>
        <th style="text-align:left;padding:9px 12px;color:var(--txt4);font-weight:500;font-size:11px;letter-spacing:.1em;text-transform:uppercase">Fornitore</th>
        <th style="text-align:right;padding:9px 12px;color:var(--txt4);font-weight:500;font-size:11px;letter-spacing:.1em;text-transform:uppercase">Ref.</th>
        <th style="text-align:right;padding:9px 12px;color:var(--txt4);font-weight:500;font-size:11px;letter-spacing:.1em;text-transform:uppercase">Bottiglie</th>
        <th style="text-align:right;padding:9px 12px;color:var(--txt4);font-weight:500;font-size:11px;letter-spacing:.1em;text-transform:uppercase">Val. Costo</th>
        <th style="text-align:right;padding:9px 20px;color:var(--txt4);font-weight:500;font-size:11px;letter-spacing:.1em;text-transform:uppercase">Val. Carta</th>
      </tr></thead>
      <tbody>${D.pageMag.map((r,i)=>`<tr style="border-bottom:1px solid var(--border)">
        <td style="padding:9px 20px;color:var(--txt4);font-family:'Montserrat',sans-serif;font-size:12px">${D.magStart+i+1}</td>
        <td style="padding:9px 12px;color:var(--txt1);max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(r.forn)}</td>
        <td style="padding:9px 12px;text-align:right;color:var(--txt4)">${fmtN(r.referenze,0)}</td>
        <td style="padding:9px 12px;text-align:right;color:var(--txt3)">${fmtN(r.bottiglie,0)}</td>
        <td style="padding:9px 12px;text-align:right;font-family:'Montserrat',sans-serif;color:var(--txt2)">${fmt(r.valMag)}</td>
        <td style="padding:9px 20px;text-align:right;font-family:'Montserrat',sans-serif;color:var(--amber)">${fmt(r.valCarta)}</td>
      </tr>`).join("")}</tbody>
      <tfoot><tr style="border-top:2px solid var(--border2)">
        <td colspan="3" style="padding:11px 20px;color:var(--txt3);font-size:11px;letter-spacing:.1em;text-transform:uppercase">Totale (tutti)</td>
        <td style="padding:11px 12px;text-align:right;color:var(--txt2)">${fmtN(D.totMagBt,0)}</td>
        <td style="padding:11px 12px;text-align:right;font-family:'Montserrat',sans-serif;color:var(--txt2);font-weight:600">${fmt(D.totMagVal)}</td>
        <td style="padding:11px 20px;text-align:right;font-family:'Montserrat',sans-serif;color:var(--amber);font-weight:600">${fmt(D.totMagCarta)}</td>
      </tr></tfoot>
    </table></div>
    ${D.nPagesM>1?`<div style="padding:12px 20px;border-top:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:10px">
      <button class="btn-outline btn-sm" ${planciaMagPage===0?"disabled style=\"opacity:.35;cursor:default\"":""} onclick="planciaMagPage--;render()">\u2039 Prec</button>
      <span style="font-size:12px;color:var(--txt4);letter-spacing:.08em">${D.magStart+1}\u2013${Math.min(D.magStart+D.MAG_PAGE,D.reportMag.length)} di ${D.reportMag.length} \u00b7 pag. ${planciaMagPage+1}/${D.nPagesM}</span>
      <button class="btn-outline btn-sm" ${planciaMagPage>=D.nPagesM-1?"disabled style=\"opacity:.35;cursor:default\"":""} onclick="planciaMagPage++;render()">Succ \u203a</button>
    </div>`:""}`}
  </div>`;
  // Cash Flow (uscite)
  html+=`<div class="card" style="margin-bottom:16px">
    <div class="section-label"><span>${ic("euro")} Cash Flow Mensile · da gen 2026</span></div>
    <div style="font-size:11px;letter-spacing:.15em;text-transform:uppercase;color:var(--txt3);margin:4px 0 4px"><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#30D158;margin-right:6px;vertical-align:middle"></span>Incassi stimati <span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#FF453A;margin:0 6px 0 10px;vertical-align:middle"></span>Uscite (IVA incl.)</div>
    <div class="chart-container" style="height:220px"><canvas id="ch-cashflow"></canvas></div>
  </div>`;
  return html;
}

// §4 · STATO CANTINA / ALERT
function _plSec4Cantina(D){
  let html=`<div style="font-size:11px;letter-spacing:.22em;text-transform:uppercase;color:var(--txt4);margin:28px 0 8px">Stato Cantina</div>
    <div class="kpi-grid g3" style="margin-bottom:12px">${D.kpiStato1.map(_plKpiCard).join("")}</div>
    <div class="kpi-grid g3" style="margin-bottom:20px">${D.kpiStato2.map(_plKpiCard).join("")}</div>`;
  // Alert riordino
  html+=`<div class="kpi-grid g3" style="margin-bottom:16px">
    ${[{l:"Esaurite",v:D.cEsaur,c:"#FF453A"},{l:"Sotto minimo",v:D.cMin,c:"#fb923c"},{l:"Da riordinare",v:D.cRiord,c:"#fbbf24"}].map(a=>`<div class="kpi-card" style="cursor:pointer" onclick="go('inventario')"><div class="kpi-label">${a.l}</div><div class="kpi-val" style="color:${a.c}">${a.v}</div><div class="kpi-sub">referenze · vai all'inventario →</div></div>`).join("")}
  </div>`;
  // Giacenza per Tipologia (pie)
  html+=`<div class="card" style="margin-bottom:16px">
    <div class="section-label"><span>${ic("target")} Giacenza per Tipologia</span></div>
    ${D.tipoPie.length===0?`<div style="text-align:center;padding:24px;color:var(--txt4);font-size:12px">Nessun dato</div>`:`
    <div style="display:flex;align-items:center;gap:16px">
      <div style="width:52%;min-width:130px;height:220px;position:relative"><canvas id="ch-pie"></canvas></div>
      <div class="pie-legend" style="flex:1">${D.tipoPie.map((d,i)=>`<div class="pie-row"><div style="display:flex;align-items:center;gap:6px"><div class="pie-dot" style="background:${PIE_COLORS[i%PIE_COLORS.length]}"></div><span style="color:var(--txt2);text-transform:uppercase">${h(d.name)}</span></div><span style="color:var(--amber)">${d.value} bt</span></div>`).join("")}</div>
    </div>`}
  </div>`;
  // Dead stock (+ footer capitale fermo)
  const dsCard=_plTbl("Capitale Fermo · nessuna vendita da 180+ gg",ic("pause"),D.deadStock,[
      {h:"Vino",render:r=>`<div style="max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(r.nome)}</div><div style="color:var(--txt4);font-size:12px">${h(r.produttore||'—')}</div>`},
      {h:"Giac.",r:true,style:"color:var(--txt3)",render:r=>r.g},
      {h:"Valore",r:true,style:"font-family:'Montserrat',sans-serif;color:#FF6B6B",render:r=>fmt(r.valore)},
      {h:"Ferma da",r:true,style:"color:var(--txt3);font-size:12px",render:r=>r.giorni===null?"mai venduto":`${r.giorni} gg`},
    ],"Nessun capitale immobilizzato");
  const dsFooter=D.deadStock.length?`<div style="padding:10px 20px;border-top:1px solid var(--border2);display:flex;justify-content:space-between;font-size:12px"><span style="color:var(--txt4);text-transform:uppercase;letter-spacing:.1em">Capitale fermo totale</span><span style="font-family:'Montserrat',sans-serif;color:#FF6B6B">${fmt(D.capitaleFermo)}</span></div>`:"";
  const dsCardFull=dsFooter?dsCard.replace(/<\/div>\s*$/,dsFooter+"</div>"):dsCard;
  html+=`<div style="margin-bottom:20px">${dsCardFull}</div>`;
  return html;
}

// §5 · CARTA / COPERTURA
function _plSec5Carta(D){
  return `<div style="font-size:11px;letter-spacing:.22em;text-transform:uppercase;color:var(--txt4);margin:28px 0 10px">Carta & Copertura</div><div class="kpi-grid g4" style="margin-bottom:8px">
    ${[
      {label:"Copertura Carta",value:`${fmtN(D.coperturaPct,0)}%`,sub:`${D.inCartaCount} in carta su ${D.s.refAttive} attive`,cls:"c-amber"},
      {label:"In Fresco "+ic("snow"),value:D.frescoCount,sub:D.cartaSenzaPrezzo?`${D.cartaSenzaPrezzo} attive senza prezzo carta`:"referenze refrigerate",cls:"c-blue"},
      {label:"Ricarico Medio",value:`${fmtN(D.markupMed,1)}×`,sub:"prezzo carta / costo+IVA",cls:"c-green"},
      {label:"Pareto Margine",value:`${fmtN(D.paretoPct,0)}%`,sub:`generato dal top ${D.top20n} (20%)`,cls:"c-orange"},
    ].map(_plKpiCard).join("")}
  </div>`;
}

// Stato esposto a initPlanciaCharts (contratto invariato).
function _plPublishChartState(D){
  window._plCash={labels:D.cashData.map(d=>d.label),ricavo:D.cashData.map(d=>Math.round(d.ricavo*100)/100),spesa:D.cashData.map(d=>Math.round(d.spesa*100)/100),saldo:D.cashData.map(d=>Math.round((d.ricavo-d.spesa)*100)/100)};
  window._plTrend=D.trendData;
  window._plTopMargin=D.topMargin;
  window._plPie=D.tipoPie;
  window._plAcquisti={labels:D.acquistiData.map(d=>d.key),qty:D.acquistiData.map(d=>d.qty),spesa:D.acquistiData.map(d=>Math.round(d.costoConIva*100)/100)};
}

// ─── DASHBOARD ────────────────────────────────────────────────────────────────
function renderPlancia(){
  const D=_plCompute();
  _plPublishChartState(D);
  return _plSec2Vendite(D)
    + _plSec1Direzione(D)
    + _plSec3Fornitori(D)
    + _plSec4Cantina(D)
    + _plSec5Carta(D);
}

function initPlanciaCharts(){
  const _eur=v=>v>=1000?`€${(v/1000).toFixed(0)}k`:`€${v}`;
  // Un grafico = una misura, un solo asse (niente doppi assi: si leggevano male).
  const _nf0=new Intl.NumberFormat("it-IT",{maximumFractionDigits:0}), _nf2=new Intl.NumberFormat("it-IT",{minimumFractionDigits:2,maximumFractionDigits:2});
  const _tt={backgroundColor:"rgba(28,25,23,.95)",titleColor:_cv("--amber","#FF9F0A"),bodyColor:"#e7e5e4",borderColor:"rgba(68,64,60,.6)",borderWidth:1,padding:8};
  const _bar1=(el,labels,data,color,fmtTick,fmtTip,colorFn)=>new Chart(el,{type:"bar",data:{labels,datasets:[{data,
      backgroundColor:colorFn?data.map(v=>colorFn(v,.55)):color+"99",borderColor:colorFn?data.map(v=>colorFn(v,1)):color,borderWidth:1,borderRadius:4,borderSkipped:"start",maxBarThickness:28}]},
    options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false},tooltip:{..._tt,callbacks:{label:c=>" "+fmtTip(c.raw,c.dataIndex)}}},
      scales:{x:{ticks:{color:"#8E8E93",font:{family:"Montserrat",size:11},maxRotation:45},grid:{display:false}},
              y:{beginAtZero:true,ticks:{color:"#8E8E93",font:{family:"Montserrat",size:11},callback:fmtTick,maxTicksLimit:5},grid:{color:"rgba(58,58,60,.35)"}}}}});
  const _euroTip=v=>"€ "+_nf0.format(v);
  const td=window._plTrend||[];
  const e1=document.getElementById("ch-trend"), e1b=document.getElementById("ch-trend-margine");
  if(e1&&td.length) activeCharts.trend=_bar1(e1,td.map(d=>d.label),td.map(d=>d.ricavo),"#30D158",_eur,_euroTip);
  if(e1b&&td.length) activeCharts.trendMargine=_bar1(e1b,td.map(d=>d.label),td.map(d=>d.margine),"#3b82f6",_eur,
    (v,i)=>{ const r=td[i]?td[i].ricavo:0; return _euroTip(v)+(r?`  (${Math.round(v/r*100)}% del ricavo)`:""); });
  // Top 10 margine (bar orizzontale)
  const tm=window._plTopMargin||[];
  const e2=document.getElementById("ch-topmargin");
  if(e2&&tm.length){
    activeCharts.topmargin=new Chart(e2,{type:"bar",data:{labels:tm.map(d=>d.name.length>24?d.name.slice(0,22)+"…":d.name),datasets:[{label:"Margine €",data:tm.map(d=>d.margine),backgroundColor:_cv("--amber","#FF9F0A"),borderColor:_cv("--amber3","#CC7000"),borderWidth:1}]},options:{indexAxis:"y",responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>` €${new Intl.NumberFormat("it-IT",{minimumFractionDigits:2}).format(c.raw)}`}}},scales:{x:{ticks:{color:"#636366",font:{family:"Montserrat",size:11},callback:v=>`€${(v/1000).toFixed(1)}k`},grid:{color:_cv("--border","#3A3A3C")}},y:{ticks:{color:"#8E8E93",font:{family:"Montserrat",size:11}},grid:{display:false}}}}});
  }
  // Doughnut giacenza per tipologia
  const pie=window._plPie||[];
  const e3=document.getElementById("ch-pie");
  if(e3&&pie.length){
    activeCharts.pie=new Chart(e3,{type:"doughnut",data:{labels:pie.map(d=>d.name),datasets:[{data:pie.map(d=>d.value),backgroundColor:PIE_COLORS.slice(0,pie.length),borderWidth:1,borderColor:"#000"}]},options:{responsive:true,maintainAspectRatio:false,cutout:"55%",plugins:{legend:{display:false},tooltip:{callbacks:{label:ctx=>`${ctx.label}: ${ctx.raw} bt`}}}}});
  }
  // Cash flow: incassi e uscite affiancati (stessa unita', un asse).
  const cf=window._plCash;
  const ecf=document.getElementById("ch-cashflow");
  if(ecf&&cf&&cf.labels&&cf.labels.length){
    activeCharts.cashflow=new Chart(ecf,{type:"bar",data:{labels:cf.labels,datasets:[
      {label:"Incassi stimati",data:cf.ricavo,backgroundColor:"#30D15899",borderColor:"#30D158",borderWidth:1,borderRadius:4,borderSkipped:"start",maxBarThickness:22},
      {label:"Uscite (IVA incl.)",data:cf.spesa,backgroundColor:"#8E8E9366",borderColor:"#8E8E93",borderWidth:1,borderRadius:4,borderSkipped:"start",maxBarThickness:22}
    ]},options:{responsive:true,maintainAspectRatio:false,interaction:{mode:"index",intersect:false},plugins:{legend:{display:false},tooltip:{..._tt,callbacks:{label:c=>` ${c.dataset.label}: ${_euroTip(c.raw)}`}}},
      scales:{x:{ticks:{color:"#8E8E93",font:{family:"Montserrat",size:11}},grid:{display:false}},y:{beginAtZero:true,ticks:{color:"#8E8E93",font:{family:"Montserrat",size:11},callback:_eur,maxTicksLimit:5},grid:{color:"rgba(58,58,60,.35)"}}}}});
  }
  // Acquisti: bottiglie e spesa in due grafici separati.
  const d=window._plAcquisti;
  if(d&&d.labels&&d.labels.length){
    const el=document.getElementById("chart-acquisti"), el2=document.getElementById("chart-acquisti-spesa");
    if(el) activeCharts.acquisti=_bar1(el,d.labels,d.qty,_cv("--amber","#FF9F0A"),v=>_nf0.format(v),v=>`${_nf0.format(v)} bt`);
    if(el2) activeCharts.acquistiSpesa=_bar1(el2,d.labels,d.spesa,"#8E8E93",_eur,v=>"€ "+_nf2.format(v));
  }
}

// ─── _renderWineRow ───────────────────────────────────────────────────────────
// Funzione pura: genera l'HTML di una <tr> dell'inventario.
// Usata sia da renderInventario (render completo) che da renderInventarioOnly
// (aggiornamento chirurgico del solo <tbody>), eliminando la duplicazione.
function _renderWineRow(w){
  const mp=calcMarginePerc(w);
  const sg=_getSoglie(w.id), isAlert=w.giacenza<=sg.min, isEmpty=w.giacenza===0, isRiordino=!isEmpty&&!isAlert&&w.giacenza<=sg.riordino;
  const mpColor=mp===null?'var(--txt4)':mp>=50?'#30D158':mp>=30?'var(--amber)':'#FF453A';
  const gColor=isEmpty?'#FF453A':isAlert?'#fb923c':isRiordino?'#fbbf24':'var(--amber)';
  const rowClass=isEmpty?'alert-empty':isAlert?'alert-low':isRiordino?'alert-riordino':'';
  const cbHtml=selMode==='wines'?`<td class="cb-col"><input type="checkbox" class="cb-sel" data-id="${w.id}" onchange="toggleSel('${w.id}');_updateBulkBar()"></td>`:'';
  const _fmtV=parseFloat(w.formato)||0.75;
  const fmtBadge=_fmtV!==0.75?` <span style="font-size:10px;font-weight:600;padding:1px 5px;border:1px solid ${_fmtV>=1.5?"rgba(0,122,255,.35)":"rgba(var(--amber-rgb,255,159,10),.4)"};color:${_fmtV>=1.5?"#60a5fa":"#fbbf24"};background:${_fmtV>=1.5?"rgba(0,122,255,.1)":"rgba(var(--amber-rgb,255,159,10),.1)"};border-radius:3px;white-space:nowrap">${_fmtV}L</span>`:'';
  const zonaHtml=w.zona?`<div class="col-zona" style="font-size:11px;color:var(--txt4)">${h(w.zona)}</div>`:'';
  const annataHtml=w.annata||`<span style="color:var(--txt4)">N.V.</span>`;
  const regioneHtml=(w.regione?`<span>${h(w.regione)}</span>`:'')+(w.nazione?`${w.regione?' · ':''}<span style="color:var(--amber3);font-weight:600">${h(w.nazione)}</span>`:'');
  const nomeEsc=h(w.nome).replace(/'/g,"\\'");
  return `<tr class="${rowClass}" data-sel-id="${w.id}" data-wine-id="${w.id}" style="cursor:pointer;vertical-align:middle">
    ${cbHtml}
    <td class="col-fornitore" style="color:var(--txt3);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:90px">${h(w.distributore||'—')}</td>
    <td class="col-prod" title="${h(w.produttore)}" style="color:var(--txt2);vertical-align:middle">${h(w.produttore)}</td>
    <td style="vertical-align:middle"><div class="col-nome" title="${h(w.nome)}">${h(w.nome)}${fmtBadge}</div>${zonaHtml}</td>
    <td class="col-annata"><span style="color:var(--amber);font-family:'Montserrat',sans-serif;white-space:nowrap;font-size:12px">${annataHtml}</span></td>
    <td class="col-vitigni" style="color:var(--txt3);font-size:12px;vertical-align:middle">${h(w.vitigni||'—')}</td>
    <td>${badge(w.tipologia)}</td>
    <td class="col-regione" style="color:var(--txt3);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:110px">${regioneHtml}</td>
    <td class="r" style="border-left:1px solid var(--border);white-space:nowrap">${fmt(w.prezzoAcq)}</td>
    <td class="r col-ivaincl" style="color:var(--txt3);white-space:nowrap">${fmtRound(calcCostoIvaBottiglia(w))}</td>
    <td class="r col-pcarta" style="white-space:nowrap;${!w.prezzoCarta?'color:var(--txt4)':''}">${w.prezzoCarta?fmt(w.prezzoCarta):'—'}</td>
    <td class="c" style="border-left:1px solid rgba(var(--amber-rgb,255,159,10),.12);background:rgba(var(--amber-rgb,255,159,10),.04);position:relative">
      <div style="display:flex;flex-direction:column;align-items:center;gap:1px">
        <div style="color:${gColor}" class="giacenza-big">${w.giacenza}</div>
        ${isEmpty?'<div style="font-size:10px;color:#dc2626;text-transform:uppercase;letter-spacing:.08em">esaurito</div>':''}
        ${!isEmpty&&isAlert?'<div style="font-size:10px;color:#ea580c;text-transform:uppercase;letter-spacing:.08em">scorta bassa</div>':''}
        ${isRiordino?'<div style="font-size:10px;color:#d97706;text-transform:uppercase;letter-spacing:.08em">riordina</div>':''}
        <button onclick="event.stopPropagation();_toggleSogliaPop('${w.id}',this)" style="font-size:11px;margin-top:2px;padding:1px 5px;border:1px solid rgba(68,64,60,.5);background:none;color:var(--txt4);cursor:pointer;font-family:inherit;line-height:1.4" title="Imposta soglie alert">
          <span style="color:#FF453A">${sg.min}</span>·<span style="color:#fbbf24">${sg.riordino}</span>
        </button>
      </div>
    </td>
  </tr>`;
}

// ─── INVENTARIO ───────────────────────────────────────────────────────────────
function renderInventario(){
  const s=getStats();
  const list=_buildInventarioList();
  // ── sort già applicato in _buildInventarioList ──
  let tfG=0;
  list.forEach(w=>{tfG+=w.giacenza});

  let html=`<div style="display:flex;gap:1px;margin-bottom:14px;border-radius:var(--radius);overflow:hidden;border:1px solid var(--border)">
    ${[
      {label:"Referenze",     v:s.referenze,          sub:"vini in lista",    cls:"c-amber"},
      {label:"Giacenza",      v:s.giacenzaTot,        sub:"bottiglie",        cls:"c-amber3"},
      {label:"Scorte Basse",  v:s.scoreBasse,         sub:`+${s.esaurite} esaurite`, cls:(s.scoreBasse>0||s.esaurite>0)?"c-red":"c-green"},
      {label:"Valore Costo",  v:fmt(s.valoreTot),     sub:"excl. IVA",        cls:"c-amber"},
      {label:"Potenziale",    v:fmt(s.valoreCarta),   sub:"valore carta",     cls:"c-green"},
      {label:"Margine",       v:fmt(s.margineLordoTot),sub:"lordo potenz.",   cls:"c-blue"},
    ].map(k=>`<div style="flex:1;min-width:0;padding:10px 14px;background:var(--bg2)">
      <div style="font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--txt4);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${k.label}</div>
      <div style="font-size:15px;font-weight:700;font-family:'Montserrat',sans-serif;margin:3px 0 1px" class="${k.cls}">${k.v}</div>
      <div style="font-size:11px;color:var(--txt5)">${k.sub}</div>
    </div>`).join("")}
  </div>`;

  const tipiPresenti=new Set(wines.map(w=>w.tipologia));
  const activeTipi=TIPOLOGIE.filter(t=>tipiPresenti.has(t));
  const tipoCountMap=Object.fromEntries(TIPOLOGIE.map(t=>[t, list.filter(x=>x.tipologia===t).length]));
  const activeVitigni=[...new Set(wines.flatMap(w=>(w.vitigni||"").split(/[,;/&+]+/).map(v=>v.trim())).filter(v=>v.length>1&&v.length<30))].sort();
  const activeFormati=[...new Set(wines.map(w=>parseFloat(w.formato)||0.75).filter(f=>f!==0.75))].sort((a,b)=>a-b);
  const activeDistrib=[...new Set(wines.map(w=>w.distributore||"").filter(Boolean))].sort();
  const activeProd=[...new Set(wines.map(w=>w.produttore||"").filter(Boolean))].sort();
  const activeRegioni=[...new Set(wines.map(w=>w.regione||"").filter(Boolean))].sort();
  const activeNazioni=[...new Set(wines.map(w=>w.nazione||"").filter(Boolean))].sort();

  const activeCount=(filterVitigni.size>0?1:0)+[filterTipo,filterFormato,filterDistrib,filterProduttore,filterRegione,filterNazione,filterGiacenza].filter(f=>f!=="tutti").length;
  // advCount: solo filtri nel popover avanzato (esclude Tipo e Giacenza che sono inline)
  const advCount=(filterVitigni.size>0?1:0)+[filterFormato,filterDistrib,filterProduttore,filterRegione,filterNazione].filter(f=>f!=="tutti").length;

  // Opzioni sort
  const sortOpts=[
    {v:"tipologia",label:"Tipologia"},{v:"sommelier",label:"Sommelier (Paese→Regione)"},{v:"nome",label:"Nome vino"},
    {v:"produttore",label:"Produttore"},{v:"annata",label:"Annata"},
    {v:"regione",label:"Regione"},{v:"nazione",label:"Nazione"},
    {v:"giacenza",label:"Giacenza"},{v:"prezzoAcq",label:"P. Acquisto"},
    {v:"prezzoCarta",label:"P. Carta"},{v:"distributore",label:"Fornitore"},
  ];
  const dirIcon=invSortDir===1?"↑":"↓";

  // ── Stile unificato controlli toolbar (look Apple, accent system-blue unico) ──
  const ctrlBase = "height:28px;display:inline-flex;align-items:center;gap:5px;border-radius:8px;padding:0 9px;font-size:12px;font-weight:600;font-family:inherit;cursor:pointer;flex-shrink:0;box-sizing:border-box;transition:all .15s ease";
  const ctrlOn   = "border:1px solid rgba(10,132,255,.5);background:rgba(10,132,255,.12);color:#0A84FF";
  const ctrlOff  = "border:1px solid var(--border2);background:var(--bg3);color:var(--txt3)";

  const _setVarMap={formato:"filterFormato",distrib:"filterDistrib",prod:"filterProduttore",regione:"filterRegione",nazione:"filterNazione"};
  function _fSection({title, opts, fkey, multi}){
    const esc=v=>String(v).replace(/'/g,"\\'");
    return `<div>
      <div style="font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--txt4);font-weight:700;margin-bottom:6px">${title}</div>
      <div style="display:flex;flex-wrap:wrap;gap:4px">
        ${opts.map(o=>{
          const isAll=o.v==="tutti";
          const fval = multi ? (isAll?"__all__":String(o.v).toLowerCase()) : String(o.v);
          const active=_isChipActive(fkey,fval);
          const click = multi
            ? (isAll?"_clearVitigni()":`_toggleVitigno('${esc(o.v)}')`)
            : `${_setVarMap[fkey]}='${esc(o.v)}';renderInventarioOnly()`;
          return `<button data-fkey="${fkey}" data-fval="${h(fval)}" onclick="${click}" style="padding:3px 10px;border-radius:20px;font-size:12px;cursor:pointer;border:1px solid ${active?'rgba(10,132,255,.5)':'var(--border2)'};background:${active?'rgba(10,132,255,.16)':'rgba(255,255,255,.04)'};color:${active?'#0A84FF':'var(--txt3)'};font-weight:${active?'700':'400'};white-space:nowrap;transition:all .12s ease">${h(o.label)}</button>`;
        }).join("")}
      </div>
    </div>`;
  }

  html+=`<div class="card" style="padding:0;position:relative">
    ${selMode==='wines'?renderBulkBar('wines', list.map(w=>w.id)):''}
    <div id="inv-filter-bar" style="position:sticky;top:${selMode==='wines'?'110px':'57px'};z-index:18;background:var(--bg2);border-bottom:1px solid var(--border)">

      <!-- SINGLE ROW: search · count · segmented · tipo chips · sort · filtri · multipla -->
      <div style="display:flex;align-items:center;gap:6px;padding:7px 12px;min-height:44px;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch">

        <!-- Search -->
        <div class="search-wrap" style="flex-shrink:0;width:200px"><span class="search-icon">${ic("search")}</span><input id="inv-search" class="form-input" style="width:100%;padding-left:28px" placeholder="Cerca vino…  [/]" value="${h(search)}" oninput="search=this.value;renderInventarioOnly()"></div>

        <!-- Count -->
        <span id="inv-count" style="font-size:12px;color:var(--txt4);letter-spacing:.05em;white-space:nowrap;flex-shrink:0">${list.length}<span style="color:var(--txt5);font-weight:400"> / ${wines.length}</span></span>

        <!-- Separatore -->
        <div style="width:1px;height:18px;background:var(--border);flex-shrink:0"></div>

        <!-- Segmented giacenza -->
        <div style="display:inline-flex;background:rgba(255,255,255,.06);border:1px solid var(--border);border-radius:8px;padding:2px;gap:1px;flex-shrink:0">
          ${[
            {v:"tutti",   label:"Tutti"},
            {v:"esaurito",label:"Esauriti"},
            {v:"basso",   label:"Basse"},
            {v:"ok",      label:"OK"},
          ].map(seg=>{
            const act = filterGiacenza===seg.v;
            return `<button data-seg="${seg.v}" onclick="filterGiacenza='${seg.v}';renderInventarioOnly()" style="padding:3px 9px;border-radius:6px;border:none;font-size:12px;font-weight:${act?'700':'500'};cursor:pointer;white-space:nowrap;transition:all .15s ease;${act?'background:var(--bg3);color:var(--txt1);box-shadow:0 1px 4px rgba(0,0,0,.4)':'background:transparent;color:var(--txt4)'}">${seg.label}</button>`;
          }).join('')}
        </div>

        <!-- Separatore -->
        <div style="width:1px;height:18px;background:var(--border);flex-shrink:0"></div>

        <!-- Tipologia dropdown -->
        <div id="inv-tipo-wrap" style="${ctrlBase};${filterTipo!=='tutti'?ctrlOn:ctrlOff};padding:0 6px 0 9px">
          <select id="inv-tipo-select" onchange="filterTipo=this.value;renderInventarioOnly()" style="background:transparent;border:none;outline:none;font-size:12px;font-weight:600;color:inherit;cursor:pointer;font-family:inherit;padding:0 2px">
            ${[{v:'tutti',label:'Tutte le tipologie'}, ...activeTipi.map(t=>({v:t,label:t}))].map(o=>`<option value="${h(o.v)}" ${filterTipo===o.v?'selected':''} style="background:var(--bg2);color:var(--txt1)">${h(o.label)}</option>`).join('')}
          </select>
        </div>

        <!-- Ordina: select + direzione -->
        <div style="${ctrlBase};${ctrlOff};gap:3px;padding:0 5px 0 8px">
          <svg width="11" height="11" viewBox="0 0 12 12" fill="none" style="flex-shrink:0;color:currentColor;opacity:.8"><path d="M1 3h10M3 6h6M5 9h2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          <select id="inv-sort-select" onchange="invSort=this.value;renderInventarioOnly()" style="background:transparent;border:none;outline:none;font-size:12px;font-weight:600;color:inherit;cursor:pointer;padding:0 2px;font-family:inherit">
            ${sortOpts.map(o=>`<option value="${o.v}" ${invSort===o.v?'selected':''} style="background:var(--bg2);color:var(--txt1)">${h(o.label)}</option>`).join('')}
          </select>
          <button id="inv-sort-dir" onclick="invSortDir*=-1;renderInventarioOnly()" style="background:none;border:none;color:currentColor;font-size:13px;cursor:pointer;padding:0 2px;font-weight:700;line-height:1" title="Inverti direzione">${dirIcon}</button>
        </div>

        <!-- Filtri Avanzati -->
        <div style="position:relative;flex-shrink:0">
          <button id="inv-filter-btn" onclick="_toggleInvFilterPanel()" style="${ctrlBase};${advCount>0?ctrlOn:ctrlOff};letter-spacing:.02em">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><circle cx="6" cy="3" r="1.5" stroke="currentColor" stroke-width="1.3"/><circle cx="6" cy="9" r="1.5" stroke="currentColor" stroke-width="1.3"/><path d="M1 3h3.5M7.5 3H11M1 9h3.5M7.5 9H11" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
            Filtri${advCount>0?` <span style="background:#0A84FF;color:#fff;border-radius:10px;padding:0 5px;font-size:10px;font-weight:700;line-height:15px;min-width:15px;text-align:center">${advCount}</span>`:''}
          </button>
        </div>

        <!-- Reset filtri (solo se attivi) -->
        <span id="inv-clear-wrap">${_hasActiveFilters()?`<button data-clear-btn="1" onclick="_resetInvFilters()" title="Cancella tutti i filtri" style="display:inline-flex;align-items:center;gap:3px;padding:3px 8px;border-radius:8px;border:1px solid rgba(239,68,68,.3);background:rgba(239,68,68,.07);color:#FF453A;font-size:12px;font-weight:600;cursor:pointer;flex-shrink:0;white-space:nowrap;transition:all .15s ease">${ic("x")}</button>`:""}</span>

        <!-- Spazio flessibile (spinge Multipla a destra) -->
        <div style="flex:1;min-width:8px"></div>

        <!-- Selezione multipla -->
        ${selMode!=='wines'?`<button onclick="enterSel('wines')" style="${ctrlBase};${ctrlOff}">${ic("checkCircle")} Multipla</button>`:''}

      </div>
    </div>

    <!-- Popover Filtri Avanzati — position:fixed, compatto, contestuale -->
    <div id="inv-filter-panel" style="display:none;position:fixed;z-index:300;background:var(--bg2);border:1px solid var(--border2);border-radius:12px;box-shadow:0 8px 32px rgba(0,0,0,.6),0 0 0 1px rgba(255,255,255,.05);padding:16px;width:320px;max-height:70vh;overflow-y:auto">

      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">
        <span style="font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--txt3)">Filtri avanzati</span>
        <div style="display:flex;gap:6px;align-items:center">
          ${advCount>0?`<button onclick="_resetInvFilters()" style="padding:3px 10px;border-radius:6px;border:1px solid rgba(239,68,68,.35);background:rgba(239,68,68,.07);color:#FF453A;font-size:11px;font-weight:600;cursor:pointer">${ic("x")} Reset</button>`:''}
          <button onclick="_closeInvFilterPanel()" style="width:24px;height:24px;border-radius:6px;border:1px solid var(--border2);background:var(--bg3);color:var(--txt3);font-size:13px;cursor:pointer;display:flex;align-items:center;justify-content:center;line-height:1">×</button>
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:14px">

        ${_fSection({title:`Vitigno${filterVitigni.size?` · ${filterVitigni.size} selez.`:''}`, multi:true, fkey:"vitigno",
          opts:[{v:"tutti",label:"Tutti"}, ...activeVitigni.map(v=>({v,label:v}))]})}

        ${_fSection({title:"Formato", fkey:"formato",
          opts:[{v:"tutti",label:"Tutti"}, ...activeFormati.map(f=>({v:String(f),label:f+"L"}))]})}

        ${_fSection({title:"Distributore", fkey:"distrib",
          opts:[{v:"tutti",label:"Tutti"}, ...activeDistrib.map(d=>({v:d,label:d}))]})}

        ${_fSection({title:"Produttore", fkey:"prod",
          opts:[{v:"tutti",label:"Tutti"}, ...activeProd.map(p=>({v:p,label:p}))]})}

        ${_fSection({title:"Regione", fkey:"regione",
          opts:[{v:"tutti",label:"Tutte"}, ...activeRegioni.map(r=>({v:r,label:r}))]})}

        ${_fSection({title:"Nazione", fkey:"nazione",
          opts:[{v:"tutti",label:"Tutte"}, ...activeNazioni.map(n=>({v:n,label:n}))]})}

      </div>
    </div>
    <div class="tbl-wrap">
      <table class="inv-table">
        <thead><tr>
          ${selMode==='wines'?`<th class="cb-col"><input type="checkbox" id="cb-sel-all" class="cb-sel" onchange="toggleSelAll()"></th>`:''}
          <th class="col-fornitore" style="color:var(--txt3)">Forn.</th><th>Produttore</th><th>Nome Vino</th><th class="col-annata" style="color:var(--txt3)">Annata</th><th class="col-vitigni" style="color:var(--txt3)">Vitigni</th><th>${badge('Tipo')}</th>
          <th class="col-regione" style="color:var(--txt3)">Regione / Nazione</th>
          <th class="r" style="border-left:1px solid var(--border)">P.Acq</th><th class="r col-ivaincl">+IVA/bt</th><th class="r col-pcarta">P.Carta</th>
          <th class="c" style="border-left:1px solid rgba(var(--amber-rgb,255,159,10),.2);background:rgba(var(--amber-rgb,255,159,10),.06);color:var(--amber3);min-width:72px">GIACENZA</th>
        </tr></thead>
        <tbody>
        ${list.length===0?`<tr><td colspan="12" style="text-align:center;padding:40px;color:var(--txt4)">Nessun vino trovato</td></tr>`:
        list.map((w,i_)=>{
          const groupHdr_=_invGroupHdr(list,i_,tipoCountMap);
          return groupHdr_+_renderWineRow(w);
        }).join("")}
        </tbody>
      </table>
    </div>
  </div>`;
  return html;
}

// Soglie di default dalla ROTAZIONE, non fisse: con min 3 / riordino 6 su una
// cantina fatta di referenze da 1–2 bottiglie quasi tutto risultava "sotto
// minimo" e l'allarme non distingueva più nulla. Ora: minimo = copertura di 14
// giorni, riordino = 30 giorni, sulle vendite degli ultimi 90. Un vino che non
// ruota non genera allarmi. Le soglie impostate a mano restano prioritarie.
var _rotCache={k:"",m:null};
function _rot90(wineId){
  const k=movements.length+"|"+today();
  if(_rotCache.k!==k){
    const d=new Date(); d.setDate(d.getDate()-90); const cut=_isoD(d), m=new Map();
    movements.forEach(x=>{ if(x&&!x.deleted&&x.tipo==="scarico"&&(x.data||"")>=cut) m.set(x.wineId,(m.get(x.wineId)||0)+(parseInt(x.qty)||0)); });
    _rotCache={k,m};
  }
  return _rotCache.m.get(wineId)||0;
}
function _getSoglie(wineId){
  const v = alertSoglie[wineId];
  if(v === undefined || v === null){
    const s=_rot90(wineId); if(!s) return {min:0, riordino:0};
    const min=Math.max(1,Math.ceil(s*14/90));
    return {min, riordino:Math.max(min+1,Math.ceil(s*30/90))};
  }
  if(typeof v === "number") return {min:v, riordino:Math.max(v+1, v*2)};
  return {min: v.min??3, riordino: v.riordino??6};
}
function _setSoglia(wineId, field, delta){
  const cur = _getSoglie(wineId);
  let {min, riordino} = cur;
  if(field==="min") min = Math.max(0, min+delta);
  else riordino = Math.max(min+1, riordino+delta);
  alertSoglie[wineId] = {min, riordino};
  scheduleSave(); renderInventarioOnly();
}


function _applyPrezzoCartaSuggerito(overwriteAll){
  const _doApply = () => {
    let count = 0;
    wines = wines.map(w => {
      if(!w.prezzoAcq) return w;
      if(!overwriteAll && w.prezzoCarta) return w;
      const suggerito = _calcPrezzoCartaSuggerito(w);
      if(!suggerito) return w;
      count++;
      return {...w, prezzoCarta: suggerito};
    });
    scheduleSave(); render();
    notify(`P.Carta aggiornato su ${count} vini`);
  };
  if(overwriteAll){
    const n = wines.filter(w=>w.prezzoAcq>0).length;
    _confirmModal(
      `Ricalcola P.Carta per <strong>${n} vini</strong> con le fasce standard?<br><span style="font-size:12px;color:var(--txt4)">I prezzi già impostati verranno sovrascritti.</span>`,
      ic("checkCircle")+" Ricalcola",
      _doApply,
      'warn'
    );
  } else {
    _doApply();
  }
}



function setSoglia(id,delta){
  // legacy shim — delegate to new dual-threshold setter
  _setSoglia(id,'min',delta);
}

function _toggleSogliaPop(wineId, btn){
  // Close any existing popover
  document.querySelectorAll('.soglia-pop').forEach(p=>p.remove());
  const sg = _getSoglie(wineId);
  const pop = document.createElement('div');
  pop.className = 'soglia-pop';
  pop.innerHTML = `
    <div class="soglia-pop-title">Alert Soglie</div>
    <div style="display:flex;flex-direction:column;gap:8px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
        <span style="font-size:12px;color:#FF453A">${ic("dotRed")} Scorta min.</span>
        <div class="soglia-ctrl">
          <button class="soglia-btn" onclick="_setSoglia('${wineId}','min',-1);_refreshPop('${wineId}',this)">−</button>
          <span class="soglia-val sp-min" style="color:#FF453A">${sg.min}</span>
          <button class="soglia-btn" onclick="_setSoglia('${wineId}','min',1);_refreshPop('${wineId}',this)">+</button>
        </div>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
        <span style="font-size:12px;color:#fbbf24">${ic("dotYellow")} Riordino</span>
        <div class="soglia-ctrl">
          <button class="soglia-btn" onclick="_setSoglia('${wineId}','riordino',-1);_refreshPop('${wineId}',this)">−</button>
          <span class="soglia-val sp-riord" style="color:#fbbf24">${sg.riordino}</span>
          <button class="soglia-btn" onclick="_setSoglia('${wineId}','riordino',1);_refreshPop('${wineId}',this)">+</button>
        </div>
      </div>
    </div>
    <div style="font-size:11px;color:var(--txt4);margin-top:8px;line-height:1.5">Rosso = togli da carta<br>Giallo = riordina dal fornitore</div>`;
  // Position below the button
  const rect = btn.getBoundingClientRect();
  pop.style.position = 'fixed';
  pop.style.top = (rect.bottom + 4) + 'px';
  pop.style.left = Math.max(4, rect.left - 60) + 'px';
  document.body.appendChild(pop);
  // Close on outside click
  setTimeout(()=>{ document.addEventListener('click', function close(e){ if(!pop.contains(e.target)&&e.target!==btn){pop.remove();document.removeEventListener('click',close);} }); }, 10);
}
function _refreshPop(wineId, el){
  const pop = el.closest('.soglia-pop');
  if(!pop) return;
  const sg = _getSoglie(wineId);
  const minEl = pop.querySelector('.sp-min');
  const riordEl = pop.querySelector('.sp-riord');
  if(minEl) minEl.textContent = sg.min;
  if(riordEl) riordEl.textContent = sg.riordino;
  // Also refresh the button in the table row
  const rowBtn = document.querySelector(`button[onclick*="_toggleSogliaPop('${wineId}'"]`);
  if(rowBtn) rowBtn.innerHTML = `<span style="color:#FF453A">${sg.min}</span>·<span style="color:#fbbf24">${sg.riordino}</span>`;
}

function _sspTot(){
  let righe=0,bt=0,ric=0;
  for(const [id,v] of Object.entries(scaricoSerata.qtys)){
    const q=parseInt(v)||0; if(q<=0) continue;
    const w=wines.find(x=>x.id===id); if(!w||!((parseInt(w.giacenza)||0)>0)) continue;
    righe++; bt+=q; ric+=q*(parseFloat(w.prezzoCarta)||0);
  }
  return {righe,bt,ric};
}
// Contatore e pulsante letti dallo STATO, non dal DOM: una card nascosta dalla
// ricerca ma con quantità resta conteggiata, esattamente come verrà registrata.
function _updateScaricoCounts(){
  const t=_sspTot(), el=document.getElementById("scarico-serata-count"), btn=document.getElementById("ssp-reg-btn");
  if(el) el.innerHTML=t.righe
    ? `<b style="color:var(--txt)">${t.righe}</b> vin${t.righe===1?"o":"i"} · <b style="color:var(--amber)">${t.bt}</b> bt${t.ric?` · <b style="color:#30D158">${fmt(t.ric)}</b>`:""}`
    : `<span style="color:var(--txt4)">Inserisci le bottiglie vendute</span>`;
  if(btn){ btn.disabled=!t.righe; btn.style.opacity=t.righe?"1":".4"; btn.innerHTML=`${ic("check")} Registra ${t.righe===1?"1 scarico":t.righe?t.righe+" scarichi":"scarichi"}`; }
}
function _sspMatch(w,q){ q=(q||"").trim(); return !q || (!!w && _fuzzyMatch(q,[w.nome,w.produttore,w.annata,w.vitigni].filter(Boolean).join(" "),w.sku)); }
function _sspFilter(v){
  scaricoSerata.q=v;
  const wm=Object.fromEntries(wines.map(w=>[w.id,w]));
  document.querySelectorAll("#ssp-list .ssp-card").forEach(c=>{ c.style.display=_sspMatch(wm[c.dataset.wid],v)?"flex":"none"; });
}


// ── Scarico serata (card mobile-first): staging qty, nessun tocco ai lotti FIFO ──
function _sspRefreshCard(wid){
  const w=wines.find(x=>x.id===wid); if(!w) return;
  const card=document.querySelector(`#ssp-list .ssp-card[data-wid="${wid}"]`); if(!card) return;
  const q=parseInt(scaricoSerata.qtys[wid])||0;
  const giac=parseInt(w.giacenza)||0;
  const carta=parseFloat(w.prezzoCarta)||0;
  const hasVal=q>0, over=q>giac;
  card.style.borderColor=hasVal?'rgba(255,69,58,.35)':'var(--border2)';
  card.style.background=hasVal?'rgba(255,69,58,.06)':'rgba(28,28,30,.5)';
  const inp=card.querySelector('.ssp-qty');
  if(inp){ inp.style.borderColor=over?'#ef4444':hasVal?'rgba(239,68,68,.5)':'var(--border2)'; inp.style.color=over?'#FF453A':hasVal?'#FF6B6B':'var(--txt)'; }
  const ric=card.querySelector('.ssp-ric');
  if(ric){ ric.textContent=hasVal&&carta?('· ricavo '+fmt(q*carta)):''; ric.style.color=hasVal&&carta?'#30D158':'var(--txt4)'; }
}
function _sspInput(wid,val){
  const q=Math.max(0,parseInt(val)||0);
  if(q>0) scaricoSerata.qtys[wid]=String(q); else delete scaricoSerata.qtys[wid];
  _sspRefreshCard(wid); _updateScaricoCounts();
}
function _sspStep(wid,delta){
  const w=wines.find(x=>x.id===wid);
  const max=w?parseInt(w.giacenza)||0:0;
  let q=parseInt(scaricoSerata.qtys[wid])||0;
  q=Math.min(max,Math.max(0,q+delta));
  if(q>0) scaricoSerata.qtys[wid]=String(q); else delete scaricoSerata.qtys[wid];
  const card=document.querySelector(`#ssp-list .ssp-card[data-wid="${wid}"]`);
  const inp=card?.querySelector('.ssp-qty');
  if(inp) inp.value=q>0?q:'';
  _sspRefreshCard(wid); _updateScaricoCounts();
}
function _ieriStr(){ const d=new Date(); d.setDate(d.getDate()-1); return _isoD(d); }
// ── GIORNATA DI SERVIZIO ─────────────────────────────────────────────────────
// Uno scarico registrato oggi si riferisce, di norma, alla SERATA PRECEDENTE:
// il conteggio bottiglie si fa a locale chiuso, il giorno dopo. Fanno eccezione
// i giorni con TURNO DIURNO (pranzo), in cui lo scarico appartiene al giorno
// stesso. Unica fonte di verita' per la data di default di OGNI scarico.
// CM_CONFIG: turniDiurni:[0]  (0=domenica … 6=sabato)
//            attribuzioneSerataPrec:false  → disattiva la regola (data = oggi)
function _turniDiurniSet(){
  const t=CONFIG.turniDiurni;
  return new Set((Array.isArray(t)?t:[0]).map(Number));
}
function _isTurnoDiurno(dataISO){
  const d=dataISO?_parseD(dataISO):new Date();
  return _turniDiurniSet().has(d.getDay());
}
// Ultimo giorno EFFETTIVAMENTE lavorato a partire da una data inclusa: salta i
// giorni fuori calendario di apertura e le chiusure straordinarie. Serve perche'
// "ieri" non e' sempre un giorno di servizio (Lagrandissima e' chiusa il lunedi':
// lo scarico del martedi' mattina compete alla domenica, non al lunedi').
function _ultimoGiornoServizio(dataISO){
  const apert=new Set(CONFIG.giorniApertura||[0,1,2,3,4,5,6]);
  let d=_parseD(dataISO);
  for(let i=0;i<14;i++){
    const g=_isoD(d);
    if(apert.has(d.getDay()) && !_isChiuso(g)) return g;
    d=_shiftD(d,-1);
  }
  return dataISO; // calendario incoerente: meglio la data grezza che un salto assurdo
}
// Regole, in ordine:
//  1. prima di CONFIG.oraStacco (default 5) si sta ancora chiudendo la serata
//     in corso → ultimo giorno di servizio precedente;
//  2. altrimenti → giorno stesso (scarico fatto a fine servizio, la sera stessa).
function _dataServizioDefault(ref){
  const d = ref instanceof Date ? new Date(ref) : new Date();
  if(CONFIG.attribuzioneSerataPrec===false) return _isoD(d);
  const stacco = CONFIG.oraStacco==null ? 5 : (parseInt(CONFIG.oraStacco)||0);
  if(d.getHours() < stacco) return _ultimoGiornoServizio(_isoD(_shiftD(d,-1)));
  // Da ottobre 2026 lo scarico si fa la sera stessa: dopo lo stacco compete al giorno corrente.
  return _isoD(d);
}
// Etichetta breve per la UI: "Serata di ven 12/09" / "Pranzo di dom 14/09".
function _labelGiornataServizio(dataISO){
  const d=_parseD(dataISO);
  const g=d.toLocaleDateString("it-IT",{weekday:"short",day:"2-digit",month:"2-digit"});
  return `${_isTurnoDiurno(dataISO)?"Servizio":"Serata"} ${g}`;
}
var scaricoSerata = {
  get data(){ return this._data || _dataServizioDefault(); },
  set data(v){ this._data = v; },
  note: "", q: "",
  sort: "nome", // 'nome' | 'tipo' | 'giacenza'
  qtys: {} // wineId → qty string
};
// Unico percorso di scarico desktop (batch dalla lista). Effetto su giacenza e
// FIFO con _applyMovEffect: lo stesso motore di modifica/eliminazione movimenti.
// Il mobile resta sul proprio percorso (registraMovimentoMobileQty): stessi
// snapshot contabili, stesso ledger, nessuno stato condiviso con questa pagina.
function registraScaricaSerata(){
  if(!_syncGate("Scarico serata")) return;
  const righe=Object.entries(scaricoSerata.qtys)
    .map(([id,v])=>({w:wines.find(x=>x.id===id), q:parseInt(v)||0}))
    .filter(r=>r.w && r.q>0);
  if(!righe.length){ notify("Inserisci almeno una quantità","err"); return; }
  const over=righe.find(r=>r.q>(parseInt(r.w.giacenza)||0));
  if(over){ notify(`Giacenza insufficiente per ${over.w.nome} (${over.w.giacenza} disponibili)`,"err"); return; }
  const data=scaricoSerata.data, note=scaricoSerata.note.trim()||"Scarico serata", ts=Date.now();
  if(_bloccaChiuso(data,"Scarico")) return;
  const nuovi=righe.map(({w,q})=>({
    id:uid(), wineId:w.id, wineName:w.nome, produttore:w.produttore, nazione:w.nazione||"",
    tipo:"scarico", qty:q, data, fattura:"", fornitore:"",
    costoUnitarioIva:calcCostoIvaBottiglia(w), servizio:_servizioSnap(data),
    prezzoCartaSnap:parseFloat(w.prezzoCarta)||0, note, ts
  }));
  const perVino=Object.fromEntries(nuovi.map(m=>[m.wineId,m]));
  wines=wines.map(w=>{
    const m=perVino[w.id]; if(!m) return w;
    const disp=(w.lots||[]).reduce((s,l)=>s+Math.max(0,parseInt(l.qtyRimanente)||0),0);
    _fifoShort(w.id, w.nome, Math.max(0,m.qty-disp));
    return _applyMovEffect(w,m);
  });
  movements=[...nuovi,...movements];
  const totBt=nuovi.reduce((s,m)=>s+m.qty,0);
  scaricoSerata.qtys={}; scaricoSerata.note=""; scaricoSerata.q="";
  scheduleSave(); clearTimeout(saveTimer); _flushSave();
  notify(`${nuovi.length} vin${nuovi.length===1?"o":"i"} scaricati — ${totBt} bottigli${totBt===1?"a":"e"}`);
  // Si atterra sul report della giornata appena registrata.
  Object.assign(movUi,{tab:"storico",tipo:"tutti",data,q:"",lim:MOV_PAGE});
  render(); window.scrollTo(0,0);
}


// ─── MOVIMENTI: sezione unica (Scarico serata · Carico/Rettifica · Storico) ──
// Fonde le ex sezioni "Scarico Serata" e "Carico / Scarico". Il mobile non passa
// di qui (render() esce prima con _mobActive) e condivide solo il ledger.
const MOV_PAGE=300;
const _MOV_MODAL=`  <div class="modal-backdrop hidden" id="mov-edit-backdrop" onclick="closeMovModal(event)">
    <div class="modal" style="max-width:560px" onclick="event.stopPropagation()">
      <div class="modal-header">
        <h2>Modifica movimento</h2>
        <button style="font-size:18px;color:var(--txt3)" onclick="closeMovModal()">${ic("x")}</button>
      </div>
      <div class="modal-body" id="mov-edit-body"></div>
      <div class="modal-footer">
        <button class="btn-outline" onclick="closeMovModal()">Annulla</button>
        <button class="btn-primary" onclick="saveMovEdit()">Salva modifiche</button>
      </div>
    </div>
  </div>`;
var movUi={tab:"scarico", tipo:"tutti", data:"", q:"", lim:MOV_PAGE};
function _movSetTab(t){ movUi.tab=t; if(selMode){ selMode=null; selIds=new Set(); } render(); window.scrollTo(0,0); }
function _movSet(k,v){ movUi[k]=v; movUi.lim=MOV_PAGE; if(selMode){ selMode=null; selIds=new Set(); } render(); }
function renderMovimenti(){
  if(movForm.tipo==="scarico") movForm.tipo="carico";
  const T=[["scarico","glass","Scarico serata"],["carico","box","Carico / Rettifica"],["storico","list","Storico"]];
  const tabs=`<div class="cm-seg" role="tablist">${T.map(([k,i,l])=>`<button role="tab" class="${movUi.tab===k?"active":""}" onclick="_movSetTab('${k}')">${ic(i)}<span>${l}</span></button>`).join("")}</div>`;
  const corpo=movUi.tab==="carico"?_renderMovCarico():movUi.tab==="storico"?_renderMovStorico():_renderMovScarico();
  return tabs+corpo+_MOV_MODAL;
}
function _renderMovScarico(){
  const sk=scaricoSerata.sort||"nome";
  const cmp={giacenza:(a,b)=>b.giacenza-a.giacenza, tipo:(a,b)=>String(a.tipologia||"").localeCompare(b.tipologia||"")};
  const list=wines.filter(w=>w&&w.id&&(parseInt(w.giacenza)||0)>0)
    .sort((a,b)=>(cmp[sk]?cmp[sk](a,b):0)||String(a.nome||"").localeCompare(b.nome||""));
  const chip=(k,l)=>`<button class="cm-chip${sk===k?" active":""}" onclick="const y=scrollY;scaricoSerata.sort='${k}';render();scrollTo(0,y)">${l}</button>`;
  const card=w=>{
    const giac=parseInt(w.giacenza)||0, carta=parseFloat(w.prezzoCarta)||0, q=parseInt(scaricoSerata.qtys[w.id])||0;
    return `<div class="ssp-card" data-wid="${w.id}" style="display:${_sspMatch(w,scaricoSerata.q)?"flex":"none"};align-items:center;gap:12px;padding:10px 14px;border-radius:12px;border:1px solid ${q?"rgba(255,69,58,.35)":"var(--border2)"};background:${q?"rgba(255,69,58,.06)":"rgba(28,28,30,.5)"}">
      <div style="flex:1;min-width:0">
        <div style="font-size:14px;font-weight:600;color:var(--txt);line-height:1.25;word-break:break-word">${h(w.nome||"— senza nome —")}</div>
        <div style="font-size:13px;color:var(--txt4);margin-top:2px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">${h((w.produttore||"").trim()||"—")}<span style="color:var(--amber)">${w.annata?h(w.annata):"N.V."}</span>${w.tipologia?badge(w.tipologia):""}</div>
        <div style="font-size:12px;color:var(--txt4);margin-top:2px">Giacenza <span class="ssp-giac" style="color:var(--amber3)">${giac}</span> bt<span class="ssp-ric" style="margin-left:8px;color:${q&&carta?"#30D158":"var(--txt4)"}">${q&&carta?"· ricavo "+fmt(q*carta):""}</span></div>
      </div>
      <div class="ssp-step">
        <button type="button" onclick="_sspStep('${w.id}',-1)" aria-label="Diminuisci">${ic("minus")}</button>
        <input type="number" inputmode="numeric" pattern="[0-9]*" min="0" max="${giac}" class="ssp-qty" value="${q||""}" placeholder="0" onfocus="this.select()" oninput="_sspInput('${w.id}',this.value)">
        <button type="button" class="plus" onclick="_sspStep('${w.id}',1)" aria-label="Aumenta">${ic("plus")}</button>
      </div>
    </div>`;
  };
  return `<div class="card" style="padding:0;overflow:hidden">
    <div style="padding:16px 18px 10px;display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end">
      <div><label class="form-label">Giornata di servizio</label>
        <input type="date" class="form-input" style="max-width:180px" value="${scaricoSerata.data}" oninput="if(this.value){scaricoSerata.data=this.value;document.getElementById('ssp-giorn').textContent=_labelGiornataServizio(this.value)}">
        <div id="ssp-giorn" style="font-size:12px;color:var(--txt4);margin-top:4px">${h(_labelGiornataServizio(scaricoSerata.data))}</div></div>
      <div style="flex:1;min-width:180px"><label class="form-label">Note</label>
        <input class="form-input" placeholder="Note serata…" value="${h(scaricoSerata.note||"")}" oninput="scaricoSerata.note=this.value"></div>
    </div>
    <div style="padding:0 18px 12px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
      ${chip("nome","Nome")}${chip("tipo","Tipologia")}${chip("giacenza","Giacenza")}
      <div class="cm-search">${ic("search")}<input type="search" class="form-input" placeholder="Cerca vino, produttore, annata…" value="${h(scaricoSerata.q||"")}" oninput="_sspFilter(this.value)"></div>
    </div>
    <div id="ssp-list" style="display:flex;flex-direction:column;gap:6px;padding:0 12px 10px">${list.map(card).join("")||`<div class="cm-empty">Nessun vino in giacenza</div>`}</div>
    <div class="cm-actionbar">
      <div id="scarico-serata-count" style="font-size:13px;color:var(--txt3)"></div>
      <button id="ssp-reg-btn" class="btn-primary" onclick="registraScaricaSerata()" disabled></button>
    </div>
  </div>`;
}
function _movMatchTipo(m,t){
  if(t==="tutti") return true;
  if(t==="rettifica") return _isRettifica(m.tipo);
  if(t==="trasferimento") return String(m.tipo||"").startsWith("trasferimento");
  return m.tipo===t;
}
function _movFiltrati(){
  const wm=Object.fromEntries(wines.map(w=>[w.id,w])), q=(movUi.q||"").trim();
  return movements.filter(m=>m && !m.deleted && _movMatchTipo(m,movUi.tipo) && (!movUi.data||m.data===movUi.data)
      && (!q||_fuzzyMatch(q,[m.wineName,m.produttore,m.fornitore,m.fattura,m.note,wm[m.wineId]?.annata].filter(Boolean).join(" "),wm[m.wineId]?.sku)))
    .sort((a,b)=>String(b.data||"").localeCompare(String(a.data||""))||(b.ts||0)-(a.ts||0));
}
function _reportSerataHtml(data){
  const wm=Object.fromEntries(wines.map(w=>[w.id,w]));
  const sc=movements.filter(m=>m&&!m.deleted&&m.tipo==="scarico"&&m.data===data);
  if(!sc.length) return "";
  let bt=0,ricV=0,srv=0,cos=0; const byT={};
  sc.forEach(m=>{ const w=wm[m.wineId], r=calcRicavoMovimento(m,w);
    bt+=m.qty; ricV+=r; srv+=calcServizioMovimento(m); cos+=calcCostoMovimento(m,w);
    const t=w?.tipologia||"—"; byT[t]=byT[t]||{bt:0,ric:0}; byT[t].bt+=m.qty; byT[t].ric+=r; });
  const ric=ricV+srv, mar=ric-cos;
  return `<div class="card" style="margin-bottom:14px">
    <div class="section-label"><span>${ic("calendar")} ${h(_labelGiornataServizio(data))}</span></div>
    <div class="kpi-grid g4" style="margin-bottom:14px">
      <div class="kpi-card"><div class="kpi-label">Bottiglie</div><div class="kpi-val c-amber">${bt}</div></div>
      <div class="kpi-card"><div class="kpi-label">Ricavo</div><div class="kpi-val c-green">${fmt(ric)}</div>${srv?`<div class="kpi-sub">vino ${fmt(ricV)} + servizio ${fmt(srv)}</div>`:""}</div>
      <div class="kpi-card"><div class="kpi-label">Costo merce</div><div class="kpi-val c-amber">${fmt(cos)}</div></div>
      <div class="kpi-card"><div class="kpi-label">Margine lordo</div><div class="kpi-val" style="color:${mar>=0?"#30D158":"#FF453A"}">${fmt(mar)}</div><div class="kpi-sub">${ric?fmtN(mar/ric*100,1)+"% sul ricavo":"—"}</div></div>
    </div>
    ${Object.entries(byT).sort((a,b)=>b[1].bt-a[1].bt).map(([t,v])=>`<div style="display:flex;align-items:center;gap:10px;margin-bottom:6px">${badge(t)}<div style="flex:1;height:4px;background:var(--bg3);border-radius:2px"><div style="height:4px;background:var(--amber);border-radius:2px;width:${Math.round(v.bt/bt*100)}%"></div></div><span style="font-size:13px;color:var(--txt2);width:44px;text-align:right">${v.bt} bt</span><span style="font-size:13px;color:var(--amber);width:84px;text-align:right">${fmt(v.ric)}</span></div>`).join("")}
  </div>`;
}
// Costo e ricavo in tabella dagli SNAPSHOT del movimento (come plancia e
// bilancio), non dai prezzi live del vino: riprezzare non altera lo storico.
function _renderMovStorico(){
  const f=_movFiltrati(), rows=f.slice(0,movUi.lim), wm=Object.fromEntries(wines.map(w=>[w.id,w]));
  const giorni=[...new Set(movements.filter(m=>m&&!m.deleted&&m.tipo==="scarico").map(m=>m.data))].sort((a,b)=>String(b).localeCompare(String(a))).slice(0,6);
  const TIPI=[["tutti","Tutti"],["scarico","Scarichi"],["carico","Carichi"],["rettifica","Rettifiche"]].concat(CONFIG.trasferimenti?[["trasferimento","Trasferimenti"]]:[]);
  const chip=(k,v,l)=>`<button class="cm-chip${movUi[k]===v?" active":""}" onclick="_movSet('${k}','${v}')">${l}</button>`;
  const riga=m=>{
    const w=wm[m.wineId], v=_movVis(m), sc=m.tipo==="scarico";
    const cU = sc ? calcCostoMovimento(m,w)/(m.qty||1) : (m.tipo==="carico"&&w) ? costoCarico(m,w)*(1+(parseInt(w.iva)||22)/100) : 0;
    const ric = sc ? calcRicavoTotaleMovimento(m,w) : 0;
    return `<tr data-sel-id="${m.id}">${selMode==="movimenti"?`<td class="cb-col"><input type="checkbox" class="cb-sel" data-id="${m.id}" onchange="toggleSel('${m.id}');_updateBulkBar()"></td>`:""}
      <td style="color:var(--txt2);white-space:nowrap">${h(_fmtDataIT(m.data))}</td>
      <td><span class="cm-tag" style="color:${v.c}">${h(_isRettifica(m.tipo)?"rettifica":String(m.tipo||"").replace("trasferimento-","trasf. ").replace("scarico-stornato","stornato"))}${_isCaricoIniziale(m)?" · inv.":""}</span></td>
      <td style="max-width:240px"><div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(m.wineName||"—")} <span style="color:var(--amber)">${w?.annata?h(w.annata):""}</span></div><div style="font-size:12px;color:var(--txt4);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(m.produttore||w?.produttore||"")}</div></td>
      <td style="color:var(--txt3);font-size:12px">${h([m.fornitore,m.fattura].filter(Boolean).join(" · ")||"—")}</td>
      <td class="r" style="color:${v.c};font-weight:600">${v.s}${m.qty}</td>
      <td class="r" style="color:var(--txt3);white-space:nowrap">${cU?fmt(cU):"—"}</td>
      <td class="r" style="color:var(--amber);white-space:nowrap">${ric?fmt(ric):"—"}</td>
      <td style="color:var(--txt4);font-size:12px;max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(m.note||"")}</td>
      <td class="c" style="white-space:nowrap"><button class="cm-ico-btn" title="Modifica" onclick="openMovModal('${m.id}')">${ic("edit")}</button><button class="cm-ico-btn danger" title="Elimina" onclick="_eliminaMov('${m.id}')">${ic("trash")}</button></td></tr>`;
  };
  return `${movUi.data?_reportSerataHtml(movUi.data):""}
  <div class="card" style="padding:0">
    ${selMode==="movimenti"?renderBulkBar("movimenti", rows.map(m=>m.id)):""}
    <div style="padding:14px 16px;display:flex;flex-direction:column;gap:10px;border-bottom:1px solid var(--border)">
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">${TIPI.map(([v,l])=>chip("tipo",v,l)).join("")}
        <div class="cm-search">${ic("search")}<input type="search" class="form-input" placeholder="Cerca vino, fornitore, fattura… (Invio)" value="${h(movUi.q||"")}" onchange="_movSet('q',this.value)"></div></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
        <input type="date" class="form-input" style="max-width:160px;padding:5px 8px" value="${movUi.data||""}" onchange="_movSet('data',this.value)">
        ${chip("data","","Tutte le date")}${giorni.map(d=>chip("data",d,h(_fmtDataIT(d)))).join("")}
        <span style="margin-left:auto;display:flex;gap:6px">
          ${selMode!=="movimenti"?`<button class="btn-outline btn-sm" onclick="enterSel('movimenti')">${ic("check")} Selezione</button>`:""}
          <button class="btn-outline btn-sm" onclick="${movUi.data?`exportReportSerataCSV('${movUi.data}')`:"exportMovimentiCSV()"}">${ic("download")} CSV</button>
        </span>
      </div>
      <div style="font-size:12px;color:var(--txt4)">${f.length} moviment${f.length===1?"o":"i"}${f.length>rows.length?` · mostrati ${rows.length}`:""}</div>
    </div>
    <div class="tbl-wrap"><table>
      <thead><tr>${selMode==="movimenti"?`<th class="cb-col"><input type="checkbox" id="cb-sel-all" class="cb-sel" onchange="toggleSelAll()"></th>`:""}<th>Data</th><th>Tipo</th><th>Vino</th><th>Fornitore · Fattura</th><th class="r">Qtà</th><th class="r">Costo+IVA/bt</th><th class="r">Ricavo</th><th>Note</th><th class="c"></th></tr></thead>
      <tbody>${rows.map(riga).join("")||`<tr><td colspan="10" class="cm-empty">Nessun movimento</td></tr>`}</tbody>
    </table></div>
    ${f.length>rows.length?`<div style="padding:12px;text-align:center"><button class="btn-outline btn-sm" onclick="movUi.lim+=MOV_PAGE;render()">Mostra altri ${Math.min(MOV_PAGE,f.length-rows.length)}</button></div>`:""}
  </div>`;
}
function _eliminaMov(id){
  const m=movements.find(x=>x.id===id); if(!m) return;
  if(_bloccaChiuso(m.data,"Eliminazione")) return;
  _confirmModal(`Eliminare <strong>${m.qty} bt</strong> — <strong>${h(m.wineName||"")}</strong> (${h(m.tipo)}, ${h(_fmtDataIT(m.data))})?<br><span style="font-size:12px;color:var(--txt4)">La giacenza del vino viene corretta invertendo l'effetto del movimento.</span>`,
    "Elimina", ()=>{
      wines=wines.map(w=>w.id===m.wineId?_reverseMovEffect(w,m):w);
      movements=movements.filter(x=>x.id!==id);
      scheduleSave(); clearTimeout(saveTimer); _flushSave();
      notify("Movimento eliminato — giacenza corretta"); render();
    }, "danger");
}
function _renderMovCarico(){
 const selW=wines.find(w=>w.id===movForm.wineId);
 const _logM=movements.filter(m=>m&&!m.deleted&&m.tipo!=="scarico"&&m.tipo!=="scarico-stornato");
   return `<div class="kpi-grid g2" style="margin-bottom:20px">
    <div class="card">
      <div class="section-label"><span>${ic("box")} Registra carico o rettifica</span></div>
      <div class="form-grid g2" style="margin-bottom:8px">
        <div><label class="form-label">Tipo</label>
          <select class="form-select" onchange="_movFormSetTipo(this.value)">
            <option value="carico" ${movForm.tipo==="carico"?"selected":""}>Carico</option>
            <option value="rettifica" ${_isRettifica(movForm.tipo)?"selected":""}>Rettifica giacenza (± senza spesa)</option>
          </select>
        </div>
        <div><label class="form-label">Data</label><input class="form-input" type="date" value="${movForm.data}" oninput="movForm.data=this.value"></div>
      </div>
      ${_isRettifica(movForm.tipo)?`
      <div class="form-row" style="margin-bottom:8px">
        <label class="form-label">Verso rettifica</label>
        <div style="display:flex;gap:8px">
          <button type="button" onclick="movForm.segno='+';render()" style="flex:1;padding:8px;border:1px solid ${movForm.segno!=='-'?'#5AC8FA':'var(--border2)'};background:${movForm.segno!=='-'?'rgba(90,200,250,.12)':'none'};color:${movForm.segno!=='-'?'#5AC8FA':'var(--txt3)'};cursor:pointer;font-family:inherit;font-weight:600;border-radius:var(--radius-sm)">＋ Aumenta giacenza</button>
          <button type="button" onclick="movForm.segno='-';render()" style="flex:1;padding:8px;border:1px solid ${movForm.segno==='-'?'#FF453A':'var(--border2)'};background:${movForm.segno==='-'?'rgba(255,69,58,.12)':'none'};color:${movForm.segno==='-'?'#FF6B6B':'var(--txt3)'};cursor:pointer;font-family:inherit;font-weight:600;border-radius:var(--radius-sm)">－ Diminuisci giacenza</button>
        </div>
        <div style="font-size:12px;color:var(--txt4);margin-top:6px">La rettifica non incide su spesa/ricavi: aggiusta solo la giacenza fisica.</div>
      </div>`:''}
      ${movForm.tipo!=="scarico"?`
      <div class="form-grid g2" style="margin-bottom:8px">
        <div>
          <label class="form-label">Fornitore <span style="color:var(--txt4);font-size:11px;text-transform:none;letter-spacing:0">— opzionale</span></label>
          <datalist id="mov-forn-dl">${[...new Set([...wines.map(w=>w.distributore),...orders.map(o=>o.fornitore)].filter(Boolean))].sort().map(v=>`<option value="${h(v)}">`).join("")}</datalist>
          <input class="form-input" list="mov-forn-dl" autocomplete="off" value="${h(movForm.fornitore)}" placeholder="es. Vini Italiani Srl" oninput="movForm.fornitore=this.value">
        </div>
        ${!selW?`<div>
          <label class="form-label">Produttore <span style="color:var(--amber3)">*</span></label>
          <datalist id="mov-prod-dl">${[...new Set(wines.map(w=>w.produttore).filter(Boolean))].sort().map(p=>`<option value="${h(p)}">`).join("")}</datalist>
          <input id="mov-prod-input" class="form-input" list="mov-prod-dl" autocomplete="off"
            placeholder="es. Giacomo Conterno" value="${movForm._newProduttore||''}"
            oninput="movForm._newProduttore=this.value">
        </div>`:'<div></div>'}
      </div>`:``}
      <div class="form-row" style="margin-bottom:8px">
        <label class="form-label">Vino <span style="color:var(--txt4);font-size:11px;text-transform:none;letter-spacing:0">— cerca per nome, produttore o annata</span></label>
        <datalist id="mov-wine-dl">
          ${wines.map(w=>`<option value="${h(_movWineLabel(w))}">`).join("")}
        </datalist>
        <div style="display:flex;gap:6px">
          <input id="mov-wine-input" class="form-input" list="mov-wine-dl" autocomplete="off"
            placeholder="es. Petricore \u2014 Valentini (2025) [Bianco]"
            value="${selW?(h(selW.nome)+' \u2014 '+h(selW.produttore)+(selW.annata?' ('+h(selW.annata)+')':'')+h(_fmtSuffix(selW))):(movForm._wineText||'')}"
            style="flex:1"
            oninput="_movWineMatchSilent(this.value.trim())"
            onchange="_movWineMatch(this.value.trim());_movWineUpdatePanel()">
          ${selW?'<button onclick="movForm.wineId=\'\';movForm._wineText=\'\';movForm._newMode=false;render()" style="flex-shrink:0;padding:0 10px;border:1px solid var(--border2);color:var(--txt3);background:none;cursor:pointer;font-size:13px;border-radius:var(--radius-sm)" title="Cambia vino">'+ic("x")+'</button>':''}
        </div>
        ${selW?`<div style="margin-top:6px;display:flex;align-items:center;gap:8px;padding:8px 12px;background:rgba(var(--amber-rgb,255,159,10),.06);border:1px solid rgba(var(--amber-rgb,255,159,10),.15);border-radius:var(--radius-sm);flex-wrap:wrap">
            ${badge(selW.tipologia)}
            <span style="color:var(--txt2);font-size:13px;font-weight:500">${h(selW.nome)}</span>
            <span style="color:var(--txt3);font-size:12px">${h(selW.produttore)}</span>
            <span style="color:var(--amber);font-family:'Montserrat',sans-serif">${selW.annata?h(selW.annata):'N.V.'}</span>
            <span style="display:inline-flex;align-items:center;gap:5px;margin-left:auto">
              <span style="font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--txt4)">Formato</span>
              <select class="form-select" style="width:auto;font-size:12px;padding:3px 6px" onchange="_movCambiaFormato(this.value)">${_formatoOptsHtml(selW.formato)}</select>
            </span>
            ${selW.vitigni?('<span style="color:var(--txt4);font-size:12px">\ud83c\udf47 '+h(selW.vitigni)+'</span>'):''}
            <span style="margin-left:auto;color:var(--amber);font-family:'Montserrat',sans-serif;font-size:1.1rem">${selW.giacenza} bt</span>
          </div>
          ${movForm.tipo!=="scarico"?('<div style="margin-top:6px"><button onclick="movForm._newMode=true;movForm.wineId=\'\';movForm._newProduttore=\''+h(selW.produttore)+'\';movForm._newTipologia=\''+selW.tipologia+'\';movForm._newVitigni=\''+h(selW.vitigni||'')+'\';movForm._newRegione=\''+h(selW.regione||'')+'\';movForm._newNazione=\''+h(selW.nazione||'Italia')+'\';movForm._newZona=\''+h(selW.zona||'')+'\';movForm._newFormato=\''+_fmtVal(selW)+'\';movForm._wineText=\'\';render()" style="font-size:12px;font-weight:600;padding:4px 12px;border:1px solid rgba(var(--amber-rgb,255,159,10),.4);color:var(--amber);background:rgba(var(--amber-rgb,255,159,10),.1);cursor:pointer;font-family:inherit;border-radius:6px">Nuova annata / variante di questo vino</button></div>'):''}`:''
        }
        ${(!selW&&movForm._wineText&&!movForm.wineId&&!movForm._newMode)?
          ('<div style="margin-top:6px;display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span style="font-size:12px;color:var(--txt3)">Vino non trovato in cantina.</span>'
          +(movForm.tipo!=="scarico"?'<button onclick="movForm._newMode=true;render()" style="font-size:12px;font-weight:600;padding:4px 12px;border:1px solid rgba(48,209,88,.35);color:#30D158;background:rgba(48,209,88,.08);cursor:pointer;font-family:inherit;border-radius:6px">'+ic("plus")+' Crea nuova referenza</button>':'<span style="color:#FF453A;font-size:12px">Impossibile scaricare \u2014 vino non in cantina</span>')
          +'</div>')
          :''}
      </div>

      ${(movForm.tipo!=="scarico"&&movForm._newMode&&!movForm.wineId)?`
      <div style="background:rgba(48,209,88,.04);border:1px solid rgba(48,209,88,.2);padding:14px;margin-bottom:8px;border-radius:var(--radius-sm)">
        <div style="font-size:12px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:#30D158;margin-bottom:12px">${ic("plus")} Nuova Referenza &mdash; dati completi per la carta vini</div>
        <div class="form-grid g2" style="margin-bottom:8px">
          <div><label class="form-label">Nome Vino *</label>
            <input class="form-input" placeholder="es. Petricore" value="${h(movForm._wineText||'')}"
              oninput="movForm._wineText=this.value;movForm.wineId='';_movUpdateCartaPreview()">
          </div>
          <div><label class="form-label">Produttore *</label>
            <datalist id="mov-prod-dl2">${[...new Set(wines.map(w=>w.produttore).filter(Boolean))].sort().map(p=>`<option value="${h(p)}">`).join("")}</datalist>
            <input class="form-input" list="mov-prod-dl2" autocomplete="off" placeholder="es. Valentini"
              value="${h(movForm._newProduttore||'')}" oninput="movForm._newProduttore=this.value;_movUpdateCartaPreview()">
          </div>
          <div><label class="form-label">Annata</label>
            <input class="form-input" placeholder="es. 2025 o N.V." value="${h(movForm._newAnnata||'')}"
              oninput="movForm._newAnnata=this.value;_movUpdateCartaPreview()">
          </div>
          <div><label class="form-label">Tipologia <span style="color:var(--amber3)">*</span></label>
            <select class="form-select" id="mov-new-tipologia" data-prev="" onchange="_addTipologiaInline(this,(v)=>_movTipologiaChange(v));if(this.value!=='__new__'){this.dataset.prev=this.value;_movTipologiaChange(this.value)}">
              ${_tipoOptsHtml(movForm._newTipologia||'')}
            </select>
          </div>
          <div><label class="form-label">Formato *</label>
            <select class="form-select" onchange="movForm._newFormato=this.value;_movUpdateCartaPreview()">
              ${_formatoOptsHtml(movForm._newFormato,true)}
            </select>
          </div>
          <div><label class="form-label">Vitigni</label>
            <input class="form-input" data-ac-src="vitigni" data-ac-multi="1" autocomplete="off" placeholder="es. Trebbiano, Chardonnay" value="${h(movForm._newVitigni||'')}"
              oninput="movForm._newVitigni=this.value;_movUpdateCartaPreview()">
          </div>
          <div><label class="form-label">Zona / Cru</label>
            <input class="form-input" placeholder="es. Vigna Gamberale" value="${h(movForm._newZona||'')}"
              oninput="movForm._newZona=this.value">
          </div>
          <div><label class="form-label">Regione</label>
            <datalist id="mov-new-reg-dl">${_ordRegioniPer(movForm._newNazione||'Italia').map(v=>`<option value="${h(v)}">`).join("")}</datalist>
            <input class="form-input" list="mov-new-reg-dl" autocomplete="off" placeholder="es. Abruzzo" value="${h(movForm._newRegione||'')}"
              oninput="movForm._newRegione=this.value">
          </div>
          <div><label class="form-label">Nazione</label>
            <datalist id="mov-new-naz-dl">${_ordNazioni().map(v=>`<option value="${h(v)}">`).join("")}</datalist>
            <input class="form-input" list="mov-new-naz-dl" autocomplete="off" placeholder="es. Italia" value="${h(movForm._newNazione||'Italia')}"
              oninput="_movSyncRegioni(this.value)">
          </div>
          <div><label class="form-label">Prezzo Acquisto (escl. IVA) €</label>
            <input class="form-input" type="number" step="0.01" min="0" placeholder="0.00"
              value="${movForm.prezzoAcqLotto||''}" oninput="movForm.prezzoAcqLotto=this.value;_movUpdateCartaPreview()">
          </div>
          <div><label class="form-label">IVA %</label>
            <select class="form-select" onchange="movForm._newIva=parseInt(this.value);_movUpdateCartaPreview()">
              ${[4,10,22].map(v=>`<option value="${v}" ${(movForm._newIva||22)===v?"selected":""}>${v}%</option>`).join("")}
            </select>
          </div>
          <div style="grid-column:span 2">
            <div id="mov-new-carta-hint" style="display:none;align-items:center;gap:8px;padding:5px 8px;background:rgba(var(--amber-rgb,255,159,10),.08);border:1px solid rgba(var(--amber-rgb,255,159,10),.12);font-size:12px;color:var(--txt3)"></div>
          </div>
          <div><label class="form-label">Prezzo in Carta \u20ac</label>
            <input id="mov-new-carta-inp" class="form-input" type="number" step="0.5" min="0" placeholder="0.00"
              value="${movForm._newPrezzoCarta||''}" oninput="movForm._newPrezzoCarta=this.value;_movUpdateCartaPreview()">
          </div>
          <div><label class="form-label">Distributore</label>
            <datalist id="mov-new-distr-dl">${[...new Set([...wines.map(w=>w.distributore),...orders.map(o=>o.fornitore)].filter(Boolean))].sort().map(v=>`<option value="${h(v)}">`).join("")}</datalist>
            <input class="form-input" list="mov-new-distr-dl" autocomplete="off" placeholder="es. Vini Italiani Srl"
              value="${h(movForm._newDistributore||'')}" oninput="movForm._newDistributore=this.value">
          </div>
          <div style="grid-column:span 2">
            <div id="mov-new-preview" style="display:none;padding:10px 14px;background:rgba(0,122,255,.06);border:1px solid rgba(0,122,255,.2);border-radius:var(--radius-sm);font-size:12px">
              <span style="font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#007AFF">${ic("clipboard")} Anteprima carta vini</span>
              <div id="mov-new-preview-body" style="margin-top:6px;color:var(--txt2)"></div>
            </div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;margin-top:4px">
          <button onclick="movForm._newMode=false;movForm.wineId='';movForm._wineText='';render()"
            style="font-size:12px;padding:4px 10px;border:1px solid var(--border2);color:var(--txt3);background:none;cursor:pointer;font-family:inherit;border-radius:6px">${ic("x")} Annulla</button>
          <span style="font-size:12px;color:var(--txt4)">La referenza verrà creata al momento del Registra Carico</span>
        </div>
      </div>`:''}

      <div class="form-grid g2" style="margin-bottom:8px">
        <div style="display:flex;align-items:center;gap:8px;padding:8px 10px;background:var(--bg3);border:1px solid var(--border);border-radius:var(--radius-sm)">
          <span style="font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--txt4)">Qtà</span>
          <input id="mov-qty-input" class="form-input" type="number" inputmode="numeric" pattern="[0-9]*" onfocus="this.select()" min="1" value="${movForm.qty}" oninput="movForm.qty=this.value" style="text-align:center;font-family:'Montserrat',sans-serif;font-size:1.2rem;background:none;border:none;padding:0;width:60px">
          <span style="font-size:12px;color:var(--txt3)">bottiglie</span>
        </div>
        <div></div>
      </div>
      ${movForm.tipo!=="scarico"?`
      ${!movForm._newMode?`
      <div class="form-grid g2" style="margin-bottom:8px">
        <div>
          <label class="form-label">Prezzo Acquisto Lotto (escl. IVA) € <span style="color:var(--txt4);font-size:11px;text-transform:none;letter-spacing:0">— vuoto = prezzo attuale</span></label>
          <input class="form-input" type="number" value="${movForm.prezzoAcqLotto}" placeholder="${selW?fmtN(selW.prezzoAcq):"0.00"}" oninput="movForm.prezzoAcqLotto=this.value;_movLottoCartaHint()">
        </div>
        <div style="grid-column:span 2">
          <div id="mov-lotto-carta-hint" style="display:none;align-items:center;gap:8px;padding:5px 8px;background:rgba(var(--amber-rgb,255,159,10),.08);border:1px solid rgba(var(--amber-rgb,255,159,10),.12);font-size:12px;color:var(--txt3)"></div>
        </div>
        <div>
          <label class="form-label">Prezzo in Carta € <span style="color:var(--txt4);font-size:11px;text-transform:none;letter-spacing:0">— opzionale</span></label>
          <input class="form-input" type="number" step="0.5" min="0" placeholder="${selW?fmtN(selW.prezzoCarta||0):"0.00"}"
            value="${selW?h(String(selW.prezzoCarta||'')):''}'"
            ${selW?'disabled':''}
            oninput="movForm._newPrezzoCarta=this.value">
        </div>
      </div>`:''
      }
      <div class="form-row" style="margin-bottom:8px">
        <label class="form-label">N° Fattura <span style="color:var(--txt4);font-size:11px;text-transform:none;letter-spacing:0">— opzionale</span></label>
        <input class="form-input" value="${h(movForm.fattura)}" placeholder="FT-2024-001" oninput="movForm.fattura=this.value">
      </div>`:`
      <div class="form-row" style="margin-bottom:8px">
        <label class="form-label">N° Fattura <span style="color:var(--txt4);font-size:11px;text-transform:none;letter-spacing:0">— opzionale</span></label>
        <input class="form-input" value="${h(movForm.fattura)}" placeholder="FT-2024-001" oninput="movForm.fattura=this.value">
      </div>`}
      ${movForm.tipo==="scarico"?``:''}
      <div class="form-row" style="margin-top:4px"><label class="form-label">Note</label><input class="form-input" value="${h(movForm.note)}" placeholder="Note aggiuntive…" oninput="movForm.note=this.value"></div>
      ${selW?`<div class="info-panel">
        <div><div style="font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:var(--txt4);margin-bottom:4px">P.Carta/bt</div><div style="color:${selW.prezzoCarta?"#30D158":"#fb923c"};font-family:'Montserrat',sans-serif;font-size:13px">${selW.prezzoCarta?fmt(parseFloat(selW.prezzoCarta)):'<span style="font-size:12px;letter-spacing:.1em">'+ic("alert")+' NON IMP.</span>'}</div></div>
        <div><div style="font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:var(--txt4);margin-bottom:4px">Costo+IVA/bt</div><div style="color:var(--amber);font-family:inherit;font-size:13px">${fmtRound(calcCostoIvaBottiglia(selW))}</div></div>
        <div><div style="font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:var(--txt4);margin-bottom:4px">Marg. Lordo/bt</div><div style="color:${(calcMargineBottiglia(selW)||0)>=0?"#007AFF":"#FF453A"};font-size:13px">${calcMargineBottiglia(selW)===null?"—":fmt(calcMargineBottiglia(selW))}</div></div>
        <div><div style="font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:var(--txt4);margin-bottom:4px">Marg. %</div><div style="color:${(calcMarginePerc(selW)||0)>=0?"#30D158":"#FF453A"};font-size:13px">${calcMarginePerc(selW)===null?"—":`${fmtN(calcMarginePerc(selW),1)}%`}</div></div>
      </div>
      ${!selW.prezzoCarta?`<div style="margin-top:8px;padding:8px 10px;background:rgba(var(--amber-rgb,255,159,10),.08);border:1px solid rgba(var(--amber3-rgb,180,83,9),.3);display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <span style="font-size:12px;color:var(--txt3);letter-spacing:.1em;text-transform:uppercase;flex-shrink:0">${ic("alert")} Imposta P.Carta ora:</span>
        <input type="number" id="mov-quick-carta" class="form-input" style="width:100px;padding:4px 8px;font-size:12px" placeholder="0.00" step="0.5" min="0">
        <button class="btn-outline btn-sm" onclick="_setQuickCarta('${selW.id}')">Salva</button>
      </div>`:""}
      `:""}
      <button class="${movForm.tipo==="scarico"?"btn-primary":"btn-green"}" style="width:100%;justify-content:center;margin-top:14px" onclick="registraMovimento()">
        ${_isRettifica(movForm.tipo)?"Registra rettifica":"Registra carico"}
      </button>
    </div>
    <div class="card">
      <div class="section-label"><span>Ultimi carichi e rettifiche</span></div>
      <div style="max-height:320px;overflow-y:auto;display:flex;flex-direction:column;gap:6px">
        ${_logM.length===0?`<div style="text-align:center;padding:28px;color:var(--txt4);font-size:12px">Nessun movimento</div>`:
        _logM.slice(0,10).map(m=>{const v=_movVis(m);return `<div class="move-log"><span style="color:${v.c}">${v.i}</span><div style="flex:1;min-width:0"><div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(m.wineName)}</div><div style="color:var(--txt4);font-size:12px">${h(_fmtDataIT(m.data))}${m.fattura?" · "+h(m.fattura):""}</div></div><span style="font-family:'Montserrat',sans-serif;color:${v.c};font-size:1rem">${v.s}${m.qty}</span></div>`;}).join("")}
      </div>
    </div>
  </div>`;
}

function exportReportSerataCSV(data){
  const wineMap=Object.fromEntries(wines.map(w=>[w.id,w]));
  const scarichi=movements.filter(m=>m.tipo==="scarico"&&m.data===data);
  const headers=["Vino","Produttore","Tipologia","Annata","Nazione","Bt","Ricavo Vino","Servizio","Ricavo Totale","Costo+IVA","Margine","Note"];
  const rows=scarichi.map(m=>{const w=wineMap[m.wineId];const ric=calcRicavoMovimento(m,w);const srv=calcServizioMovimento(m);const cos=calcCostoMovimento(m,w);return [m.wineName,m.produttore||"",w?.tipologia||"",w?.annata||"",m.nazione||w?.nazione||"",m.qty,fmtN(ric),fmtN(srv),fmtN(ric+srv),fmtN(cos),fmtN(ric+srv-cos),m.note||""];});
  const totRic=scarichi.reduce((s,m)=>s+calcRicavoMovimento(m,wineMap[m.wineId]),0);
  const totSrv=scarichi.reduce((s,m)=>s+calcServizioMovimento(m),0);
  const totCos=scarichi.reduce((s,m)=>s+calcCostoMovimento(m,wineMap[m.wineId]),0);
  rows.push([]);
  rows.push(["","","","","TOTALE",scarichi.reduce((s,m)=>s+m.qty,0),fmtN(totRic),fmtN(totSrv),fmtN(totRic+totSrv),fmtN(totCos),fmtN(totRic+totSrv-totCos),""]);
  dlCSV(toCSV([headers,...rows]),`report_serata_${data}.csv`);
  notify("Serata esportata");
}


function _movTipologiaChange(val){
  movForm._tipologia = val;
  movForm._newTipologia = val;
  _movUpdateCartaPreview();
}


// Il formato è un dato di anagrafica, non del singolo carico: cambiarlo qui
// riscrive la referenza e quindi tutta la storia già registrata su di essa.
// Con giacenza a magazzino si chiede conferma, perché l'effetto è retroattivo.
function _movCambiaFormato(v){
  const w=wines.find(x=>x.id===movForm.wineId);
  if(!w){ notify("Nessun vino selezionato","err"); return; }
  const nuovo=parseFloat(v)||0.75, attuale=parseFloat(w.formato)||0.75;
  if(nuovo===attuale) return;
  const g=parseInt(w.giacenza)||0;
  if(g>0 && !confirm(
      `"${w.nome}" ha ${g} bottiglie in giacenza.\n\n`+
      `Il formato passa da ${attuale}L a ${nuovo}L su TUTTA la referenza: `+
      `carta vini, movimenti storici e valorizzazione useranno il nuovo formato.\n\n`+
      `Se le bottiglie in giacenza sono di due formati diversi, annulla e duplica `+
      `la scheda dall'Inventario invece di modificarla.\n\nProcedere?`)){
    render(); return;
  }
  wines=wines.map(x=>x.id===w.id?{...x,formato:nuovo}:x);
  scheduleSave();
  notify("Formato aggiornato: "+_formatoLabel(nuovo));
  render();
}

function _movSyncRegioni(val){
  movForm._newNazione=val;
  const dl=document.getElementById("mov-new-reg-dl");
  if(dl) dl.innerHTML=_ordRegioniPer(val||"Italia").map(v=>`<option value="${h(v)}">`).join("");
}

function _movWineMatchSilent(val){
  movForm._wineText=val;
  // In creazione di una nuova referenza NESSUN match: il nome di fantasia può
  // coincidere con quello di un altro vino senza che il sistema riagganci la
  // referenza esistente (era il loop da cui non si usciva).
  if(movForm._newMode){ movForm.wineId=""; return; }
  const v=val.trim().toLowerCase();
  if(!v){movForm.wineId="";movForm._newProduttore="";movForm._tipologia="";movForm._newMode=false;return;}
  // Match esatto sull'etichetta completa con [tipologia]
  let found=wines.find(w=>_movWineLabel(w).toLowerCase()===v);
  // Match su nome+produttore+annata (+formato) senza tipologia
  if(!found) found=wines.find(w=>(w.nome+' — '+w.produttore+(w.annata?' ('+w.annata+')':'')+_fmtSuffix(w)).toLowerCase()===v);
  if(!found) found=wines.find(w=>(w.nome+' — '+w.produttore+(w.annata?' ('+w.annata+')':'')).toLowerCase()===v);
  // NIENTE match sul solo nome: il vincolo era che un nome uguale a uno esistente
  // agganciasse d'ufficio quella referenza, imponendone produttore e tipologia.
  // Per selezionare un vino esistente si sceglie la voce completa dalla tendina.
  movForm.wineId=found?found.id:"";
  if(found){ movForm._newProduttore=""; movForm._tipologia=found.tipologia||""; movForm._newMode=false; }
}

function _movWineMatch(val){
  _movWineMatchSilent(val);
}

function _movWineUpdatePanel(){
  render();
  // Auto-focus qty dopo selezione vino — evita click manuale extra
  if(movForm.wineId){
    requestAnimationFrame(()=>{
      const q = document.getElementById('mov-qty-input');
      if(q){ q.focus(); q.select(); }
    });
  }
}

// Suggerimento prezzo carta nei form movimenti. Stessa formula della scheda vino
// (_calcPrezzoCartaSuggerito + _getMoltLabel): il suggerimento sta SEMPRE tra il
// prezzo di acquisto e il prezzo in carta.
function _movCartaHintHtml(sug,label,applyOnclick){
  return `<span>Suggerito (${h(label)}):</span><span style="color:var(--amber);font-family:'Montserrat',sans-serif">${fmt(sug)}</span>`
    +(applyOnclick?`<button type="button" onclick="${applyOnclick}" style="margin-left:auto;font-size:11px;letter-spacing:.1em;text-transform:uppercase;padding:2px 8px;border:1px solid rgba(var(--amber3-rgb,180,83,9),.5);color:var(--amber);background:rgba(var(--amber-rgb,255,159,10),.12);cursor:pointer;font-family:inherit">Usa →</button>`:"");
}
function _movLottoCartaHint(){
  const box=document.getElementById("mov-lotto-carta-hint");
  if(!box) return;
  const w=wines.find(x=>x.id===movForm.wineId);
  const pAcq=parseFloat(movForm.prezzoAcqLotto)||parseFloat(w?.prezzoAcq)||0;
  const base={prezzoAcq:pAcq,iva:parseInt(w?.iva)||22,nome:w?.nome||"",formato:w?.formato||0.75};
  const sug=_calcPrezzoCartaSuggerito(base);
  if(!sug){ box.style.display="none"; return; }
  box.style.display="flex";
  box.innerHTML=_movCartaHintHtml(sug,_getMoltLabel(base),w?`_movApplyCartaSuggerita('${w.id}',${sug})`:"");
}
// Il campo "Prezzo in Carta" è in sola lettura sul carico di una referenza già
// in anagrafica: il suggerimento si applica direttamente alla scheda del vino.
function _movApplyCartaSuggerita(wineId,val){
  const w=wines.find(x=>x.id===wineId);
  if(!w||!val){ return; }
  wines=wines.map(x=>x.id!==wineId?x:{..._trackPriceChange(x,null,val,'suggerimento_carico'),prezzoCarta:val});
  scheduleSave();
  notify(`${w.nome}: prezzo in carta aggiornato a ${fmt(val)}`);
  render();
}
function _movNewCartaHint(){
  const box=document.getElementById("mov-new-carta-hint");
  if(!box) return;
  const base={prezzoAcq:parseFloat(movForm.prezzoAcqLotto)||0,iva:parseInt(movForm._newIva)||22,
    nome:movForm._wineText||"",formato:_fmtParse(movForm._newFormato).formato};
  const sug=_calcPrezzoCartaSuggerito(base);
  if(!sug){ box.style.display="none"; return; }
  box.style.display="flex";
  box.innerHTML=_movCartaHintHtml(sug,_getMoltLabel(base),`_movApplyNewCarta(${sug})`);
}
function _movApplyNewCarta(val){
  movForm._newPrezzoCarta=String(val);
  const inp=document.getElementById("mov-new-carta-inp");
  if(inp) inp.value=String(val);
  _movUpdateCartaPreview();
}

function _movUpdateCartaPreview(){
  _movNewCartaHint();
  const preview = document.getElementById('mov-new-preview');
  const body = document.getElementById('mov-new-preview-body');
  if(!preview||!body) return;
  const nome = (document.querySelector('#mov-wine-input') ? movForm._wineText : movForm._wineText) || '';
  const prod = movForm._newProduttore||'';
  const annata = movForm._newAnnata||'';
  const tipo = movForm._newTipologia||'';
  const vitigni = movForm._newVitigni||'';
  const zona = movForm._newZona||'';
  const regione = movForm._newRegione||'';
  const pAcq = parseFloat(movForm.prezzoAcqLotto)||0;
  const iva = movForm._newIva||22;
  const pCarta = parseFloat(movForm._newPrezzoCarta)||0;
  const formato = _fmtParse(movForm._newFormato).formato, sfusoNew = _fmtParse(movForm._newFormato).sfuso;
  const costoIva = pAcq*(1+iva/100);
  // Il moltiplicatore dipende dal formato (grandi formati ×2.0): passarlo fisso
  // a 0.75 sovrastimava il prezzo carta suggerito su ogni magnum.
  const suggerito = pAcq>0 ? Math.ceil(costoIva*_getMolt({prezzoAcq:pAcq,iva,nome,formato})) : null;
  if(!nome&&!prod){ preview.style.display='none'; return; }
  preview.style.display='block';
  body.innerHTML = `
    <div style="font-family:'Montserrat',sans-serif;font-size:1rem;font-weight:600;color:var(--txt)">${h(nome)}${annata?' <span style="color:var(--amber);font-size:.85rem">'+h(annata)+'</span>':''}</div>
    <div style="font-size:12px;color:var(--txt3);margin-top:2px">${h(prod)}${zona?' · <span style="color:var(--txt4)">'+h(zona)+'</span>':''}</div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;align-items:center">
      ${badge(tipo)}
      ${formato!==0.75||sfusoNew?`<span style="font-size:11px;font-weight:600;padding:1px 6px;border:1px solid rgba(0,122,255,.35);color:#60a5fa;background:rgba(0,122,255,.1);border-radius:3px">${h(sfusoNew?"Sfuso · "+formato+" L":_formatoLabel(formato))}</span>`:''}
      ${vitigni?`<span style="font-size:12px;color:var(--txt4)">${ic("grape")} ${h(vitigni)}</span>`:''}
      ${regione?`<span style="font-size:12px;color:var(--txt3)">${h(regione)}</span>`:''}
    </div>
    ${pAcq>0?`<div style="display:flex;gap:16px;margin-top:8px;padding-top:8px;border-top:1px solid rgba(255,255,255,.06);font-size:12px">
      <div><span style="color:var(--txt4)">Costo+IVA: </span><span style="color:var(--amber)">${fmt(costoIva)}/bt</span></div>
      <div><span style="color:var(--txt4)">P.Carta: </span><span style="color:${pCarta?'#30D158':'var(--txt4)'}">${pCarta?fmt(pCarta):'—'}</span>${suggerito&&!pCarta?` <span style="color:var(--txt4);font-size:12px">(suggerito: ${fmt(suggerito)})</span>`:''}</div>
      ${pCarta&&costoIva?`<div><span style="color:var(--txt4)">Margine: </span><span style="color:${pCarta-costoIva>=0?'#007AFF':'#FF453A'}">${fmtN((pCarta-costoIva)/pCarta*100,1)}%</span></div>`:''}
    </div>`:''}
  `;
}

// Cambio tipo movimento: per lo scarico propone la giornata di servizio, per
// carico/rettifica la data odierna. Non tocca una data scelta manualmente.
function _movFormSetTipo(v){
  const auto = movForm.data===today() || movForm.data===_dataServizioDefault();
  movForm.tipo=v;
  if(auto) movForm.data = (v==="scarico") ? _dataServizioDefault() : today();
  render();
}

function registraMovimento(){
  if(!_syncGate("Registrazione movimento")) return;
  // Refresh date if the field was left empty (e.g. session crossed midnight)
  if(!movForm.data) movForm.data=today();
  const {tipo,qty,data,fattura,fornitore,note,prezzoAcqLotto}=movForm;
  if(_bloccaChiuso(data,"Registrazione")) return;
  const segno = movForm.segno==="-" ? "-" : "+"; // solo rettifica
  let {wineId}=movForm;
  const q=parseInt(qty)||0;

  // ── Crea nuova referenza se _newMode è attivo ────────────────────────────
  if(!wineId && movForm._newMode){
    if(tipo==="scarico"){ notify("Impossibile scaricare un vino non ancora in cantina","err"); return; }
    const nomeTrimmed=(movForm._wineText||"").trim();
    const prodTrimmed=(movForm._newProduttore||"").trim();
    if(!nomeTrimmed){ notify("Inserisci il nome del vino","err"); return; }
    if(!prodTrimmed){ notify("Inserisci il produttore","err"); return; }
    // Tipologia obbligatoria: nessun default silenzioso (prima nasceva "Rosso").
    if(!(movForm._newTipologia||"").trim()){
      notify("Scegli la tipologia del vino","err");
      document.getElementById("mov-new-tipologia")?.focus();
      return;
    }
    const newWine={
      id:uid(), nome:nomeTrimmed, produttore:prodTrimmed,
      distributore:(movForm._newDistributore||fornitore||"").trim(),
      annata:(movForm._newAnnata||"").trim(),
      vitigni:_normVitigni(movForm._newVitigni),
      tipologia:movForm._newTipologia,
      regione:_regioneCanon(movForm._newRegione),
      nazione:(movForm._newNazione||"Italia").trim(),
      zona:(movForm._newZona||"").trim(),
      formato:_fmtParse(movForm._newFormato).formato,
      ...(_fmtParse(movForm._newFormato).sfuso?{sfuso:true}:{}),
      prezzoAcq:parseFloat(prezzoAcqLotto)||0,
      iva:movForm._newIva||22,
      prezzoCarta:parseFloat(movForm._newPrezzoCarta)||0,
      sku:_nextSku(),
      giacenza:0, lots:[]
    };
    newWine.nazione = inferPaese(newWine.nazione, newWine.regione, newWine.zona) || newWine.nazione || "Italia";
    wines=[...wines, newWine];
    wineId=newWine.id;
    notify("Nuova referenza creata: "+nomeTrimmed+(newWine.annata?" "+newWine.annata:""));
  } else if(!wineId){
    const nomeTrimmed=(movForm._wineText||"").trim();
    if(!nomeTrimmed){ notify("Seleziona un vino dall'elenco","err"); return; }
    notify("Vino non trovato — clicca 'Crea nuova referenza' per aggiungerlo","err"); return;
  }

  if(q<=0){notify("Inserisci una quantità valida","err");return}
  const wine=wines.find(w=>w.id===wineId);
  if(!wine){notify("Vino non trovato","err");return;}
  const _sottrae = tipo==="scarico" || (_isRettifica(tipo)&&segno==="-");
  if(_sottrae&&wine.giacenza<q){notify(`Giacenza insufficiente (${wine.giacenza} disponibili)`,"err");return}
  wines=wines.map(w=>{
    if(w.id!==wineId) return w;
    if(tipo==="carico"){
      const pAcq=parseFloat(prezzoAcqLotto)||parseFloat(w.prezzoAcq)||0;
      const newLot={id:uid(),data,fattura,fornitore,prezzoAcq:pAcq,iva:w.iva,qtyCaricata:q,qtyRimanente:q};
      const wTracked=_trackPriceChange(w, pAcq, null, 'carico');
      return{...wTracked,giacenza:w.giacenza+q,prezzoAcq:pAcq||w.prezzoAcq,lots:[...(w.lots||[]),newLot]};
    } else if(_isRettifica(tipo)&&segno!=="-"){
      // rettifica +: alza giacenza + lotto FIFO (COGS corretto), NON tocca prezzoAcq/priceHistory (non è acquisto)
      const pAcq=parseFloat(prezzoAcqLotto)||parseFloat(w.prezzoAcq)||0;
      const newLot={id:uid(),data,fattura,fornitore,prezzoAcq:pAcq,iva:w.iva,qtyCaricata:q,qtyRimanente:q};
      return{...w,giacenza:w.giacenza+q,lots:[...(w.lots||[]),newLot]};
    } else {
      // scarico OPPURE rettifica −: consuma FIFO
      let rem=q;
      const updLots=(w.lots||[]).map(l=>{if(rem<=0||l.qtyRimanente<=0)return l;const c=Math.min(rem,l.qtyRimanente);rem-=c;return{...l,qtyRimanente:l.qtyRimanente-c}});
      _fifoShort(w.id, w.nome, rem);
      return{...w,giacenza:Math.max(0,w.giacenza-q),lots:updLots};
    }
  });
  // M7: snapshot del costo medio ponderato SOLO allo scarico (vendita). La rettifica non è vendita.
  const _costoSnap = tipo==="scarico" ? calcCostoIvaBottiglia(wine) : undefined;
  const _movEntry = {id:uid(),wineId,wineName:wine.nome,produttore:wine.produttore,nazione:wine.nazione||"",tipo,qty:q,data,fattura,fornitore,note,origine:"manuale",ts:Date.now()};
  if(_isRettifica(tipo)) _movEntry.segno = segno;
  if(_costoSnap) _movEntry.costoUnitarioIva = _costoSnap;
  if(tipo==="scarico"){ _movEntry.servizio = _servizioSnap(data); _movEntry.prezzoCartaSnap = parseFloat(wine.prezzoCarta)||0; } // snapshot servizio (0 se pre servizioDal) + ricavo
  movements=[_movEntry,...movements];
  movForm={...movForm,wineId:"",_wineText:"",_newProduttore:"",_newTipologia:"",_newPrezzoCarta:"",_newVitigni:"",_newZona:"",_newAnnata:"",_newRegione:"",_newNazione:"Italia",_newIva:22,_newDistributore:"",_newFormato:"0.75",_tipologia:"",_newMode:false,qty:1,fattura:"",fornitore:"",note:"",prezzoAcqLotto:"",segno:"+"};
  scheduleSave();
  // PATCH: flush immediato per carichi/scarichi — modificano giacenza
  clearTimeout(saveTimer); _flushSave();
  notify(tipo==="scarico"?"Scarico registrato":_isRettifica(tipo)?`Rettifica giacenza registrata (${segno}${q})`:"Carico registrato"); if(section==="inventario") renderInventarioOnly(); else render();
}

// Ordinamento alfabetico reale (accenti e maiuscole ignorati) su nome+produttore.
function _fallSortKey(w){ return ((w.nome||"")+" "+(w.produttore||"")).trim(); }
// Aggancia il testo digitato a una referenza. commit=true (onchange) azzera il
// testo quando non c'e' corrispondenza; su oninput si aggiorna solo lo stato,
// senza re-render, per non perdere il focus mentre si scrive.
function _fallWineMatch(val, commit){
  const v=(val||"").trim();
  fallForm._wineText=v;
  const hit=wines.find(w=>(parseInt(w.giacenza)||0)>0 && _movWineLabel(w)===v)
        || wines.find(w=>(parseInt(w.giacenza)||0)>0 && _movWineLabel(w).toLowerCase()===v.toLowerCase());
  const prev=fallForm.wineId;
  fallForm.wineId = hit ? hit.id : "";
  if(hit){ fallForm._wineText=""; render(); return; }
  if(commit && prev) render();
}

// ─── FALLATE ─────────────────────────────────────────────────────────────────
function renderFallate(){
  let html=`<div class="kpi-grid g2" style="margin-bottom:20px">
    <div class="card">
      <div class="section-label"><span>${ic("alert")} Registra Bottiglia Fallata</span></div>
      <div class="form-row"><label class="form-label">Vino</label>
        ${(()=>{ const selF=wines.find(w=>w.id===fallForm.wineId); return `
        <datalist id="fall-wine-dl">
          ${wines.filter(w=>(parseInt(w.giacenza)||0)>0)
                 .slice().sort((a,b)=>_fallSortKey(a).localeCompare(_fallSortKey(b),"it",{sensitivity:"base"}))
                 .map(w=>`<option value="${h(_movWineLabel(w))}">${h((parseInt(w.giacenza)||0)+" bt disponibili")}</option>`).join("")}
        </datalist>
        <div style="display:flex;gap:6px">
          <input id="fall-wine-input" class="form-input" list="fall-wine-dl" data-t9="vini" autocomplete="off"
            placeholder="Scrivi nome, produttore o annata\u2026"
            value="${selF?h(_movWineLabel(selF)):(fallForm._wineText||"")}"
            style="flex:1"
            oninput="_fallWineMatch(this.value.trim(),false)"
            onchange="_fallWineMatch(this.value.trim(),true)">
          ${selF?`<button onclick="fallForm.wineId='';fallForm._wineText='';render()" style="flex-shrink:0;padding:0 10px;border:1px solid var(--border2);color:var(--txt3);background:none;cursor:pointer;font-size:13px;border-radius:var(--radius-sm)" title="Cambia vino">${ic("x")}</button>`:""}
        </div>
        ${selF?`<div style="margin-top:6px;display:flex;align-items:center;gap:8px;padding:8px 12px;background:rgba(var(--amber-rgb,255,159,10),.06);border:1px solid rgba(var(--amber-rgb,255,159,10),.15);border-radius:var(--radius-sm);flex-wrap:wrap">
          <span style="font-size:12px;color:var(--txt2)">${h(selF.nome)}${selF.annata?` <span style="color:var(--amber)">${h(selF.annata)}</span>`:""}</span>
          <span style="font-size:12px;color:var(--txt3)">${h(selF.produttore||"")}</span>
          <span style="margin-left:auto;font-size:12px;color:${(parseInt(selF.giacenza)||0)>0?"#30D158":"#FF6B6B"}">${parseInt(selF.giacenza)||0} bt disponibili</span>
        </div>`:(fallForm._wineText&&fallForm._wineText.trim()?`<div style="margin-top:6px;font-size:12px;color:#FF6B6B">Nessuna corrispondenza \u2014 scegli una voce dall'elenco</div>`:"")}
        `;})()}
      </div>
      <div class="form-grid g2">
        <div><label class="form-label">Quantità</label><input class="form-input" type="number" inputmode="numeric" pattern="[0-9]*" onfocus="this.select()" value="${fallForm.qty}" oninput="fallForm.qty=this.value"></div>
        <div><label class="form-label">Data</label><input class="form-input" type="date" value="${fallForm.data}" oninput="fallForm.data=this.value"></div>
      </div>
      <div class="form-row" style="margin-top:10px"><label class="form-label">Motivo</label>
        <select class="form-select" onchange="fallForm.motivo=this.value">
          ${FALLATA_MOTIVI.map(m=>`<option ${fallForm.motivo===m?"selected":""}>${h(m)}</option>`).join("")}
        </select>
      </div>
      <div class="form-row" style="margin-top:10px"><label class="form-label">Note</label><input class="form-input" value="${h(fallForm.note)}" placeholder="Note aggiuntive…" oninput="fallForm.note=this.value"></div>
      <button class="btn-primary" style="background:var(--amber3);width:100%;justify-content:center;margin-top:14px" onclick="registraFallata()">${ic("alert")} Registra Fallata</button>
    </div>
    <div class="card">
      <div class="section-label"><span>${ic("clipboard")} Log Recenti</span></div>
      <div style="max-height:320px;overflow-y:auto;display:flex;flex-direction:column;gap:6px">
        ${fallate.length===0?`<div style="text-align:center;padding:28px;color:var(--txt4);font-size:12px">Nessuna fallata registrata</div>`:
        fallate.slice(0,10).map(f=>`<div class="fallate-log"><span style="color:#fb923c">${ic("alert")}</span><div style="flex:1;min-width:0"><div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(f.wineName)}</div><div style="color:var(--txt4);font-size:12px">${h(_fmtDataIT(f.data))} · ${h(f.motivo)}</div></div><span style="font-family:'Montserrat',sans-serif;color:#fb923c;font-size:1rem">${f.qty}bt</span></div>`).join("")}
      </div>
    </div>
  </div>
  <div class="card" style="padding:0">
    <div class="tbl-header"><span style="font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:var(--txt3)">Registro Completo — ${fallate.length} fallate</span><button class="btn-outline btn-sm" onclick="exportFallateCSV()">↓ CSV</button></div>
    <div class="tbl-wrap"><table>
      <thead><tr><th>Data</th><th>Vino</th><th>Produttore</th><th>Nazione</th><th>Motivo</th><th class="r">Qtà</th><th>Note</th></tr></thead>
      <tbody>
        ${fallate.length===0?`<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--txt4)">Nessuna fallata</td></tr>`:
        (()=>{ const wMap=Object.fromEntries(wines.map(w=>[w.id,w])); return fallate.map(f=>{const wF=wMap[f.wineId];return`<tr><td style="color:var(--txt2)">${h(_fmtDataIT(f.data))}</td><td>${h(f.wineName)}</td><td style="color:var(--txt2)">${h(f.produttore||"—")}</td><td style="color:var(--amber3);font-size:12px">${h(wF?.nazione||"—")}</td><td style="color:var(--txt3)">${h(f.motivo)}</td><td class="r" style="color:#fb923c;font-family:'Montserrat',sans-serif">${f.qty}</td><td style="color:var(--txt4);font-size:12px">${h(f.note||"—")}</td></tr>`}).join(""); })()}
      </tbody>
    </table></div>
  </div>`;
  return html;
}

function registraFallata(){
  const {wineId,qty,motivo,data,note}=fallForm;
  const q=parseInt(qty)||0;
  if(!wineId||q<=0){notify("Seleziona un vino e inserisci la quantità","err");return}
  if(data > today()){notify("La data non può essere nel futuro","err");return}
  const wine=wines.find(w=>w.id===wineId);
  if(!wine){notify("Vino non trovato","err");return;}
  if(wine.giacenza<q){notify(`Giacenza insufficiente (${wine.giacenza} disponibili)`,"err");return}
  wines=wines.map(w=>{
    if(w.id!==wineId) return w;
    let rem=q;
    const updLots=(w.lots||[]).map(l=>{if(rem<=0||l.qtyRimanente<=0)return l;const c=Math.min(rem,l.qtyRimanente);rem-=c;return{...l,qtyRimanente:l.qtyRimanente-c}});
    _fifoShort(w.id, w.nome, rem);
    return{...w,giacenza:w.giacenza-q,lots:updLots};
  });
  fallate=[{id:uid(),wineId,wineName:wine.nome,produttore:wine.produttore,qty:q,motivo,data,note,ts:Date.now()},...fallate];
  fallForm={...fallForm,wineId:"",_wineText:"",qty:1,note:""};
  scheduleSave();
  // PATCH: flush immediato per fallate — modificano giacenza
  clearTimeout(saveTimer); _flushSave();
  notify("Fallata registrata, giacenza aggiornata"); if(section==="inventario") renderInventarioOnly(); else render();
}

// ─── ANALYTICS ───────────────────────────────────────────────────────────────
function _buildComboOpts(items, inputId, listId){
  return `<input id="${inputId}" class="form-input" list="${listId}" autocomplete="off" style="width:100%" placeholder="Scrivi o scegli…">
<datalist id="${listId}">${[...new Set(items.filter(Boolean))].sort().map(v=>`<option value="${h(v)}">`).join("")}</datalist>`;
}

function renderOrdini(){
  // Compute unique dropdown lists from existing wines + past orders
  const allFornitori=[...new Set([...wines.map(w=>w.distributore),...orders.map(o=>o.fornitore)].filter(Boolean))].sort();
  const allProduttori=[...new Set([...wines.map(w=>w.produttore),...orders.flatMap(o=>(o.referenze||[]).map(r=>r.produttore))].filter(Boolean))].sort();
  const allNomiVino=[...new Set(wines.map(w=>w.nome).filter(Boolean))].sort();

  // Active orders (not fully loaded) — include bozze remote da ordini_testata
  const _bozzeLocali=_bozzeSb.filter(b=>!orders.some(o=>o._sbTestataId===b.id));
  const ordiniAttivi=[..._bozzeLocali.map(_ordineFromBozzaSb).filter(Boolean),...orders.filter(o=>o.stato!=="caricato")];
  const ordiniAttesa=ordiniAttivi.filter(o=>o.stato==="attesa");

  const ordiniRows=ordiniAttivi.length ? ordiniAttivi.map(o=>{
    const ref=o.referenze||[];
    const totQty=ref.reduce((s,r)=>s+(parseInt(r.qty)||0),0);
    const totLordo=ref.reduce((s,r)=>{const p=parseFloat(r.prezzoAcq)||0;const iva=(parseInt(r.iva)||22)/100;return s+p*(1+iva)*(parseInt(r.qty)||0);},0);
    const _sconto=parseFloat(o.sconto)||0;
    const totNetto=totLordo*(1-_sconto/100);
    const valCell=_sconto>0
      ? `<span style="color:var(--txt4);text-decoration:line-through;font-size:12px">${fmt(totLordo)}</span> <span style="color:#30D158;font-weight:600">${fmt(totNetto)}</span> <span style="font-size:11px;color:#FF453A">−${_sconto}%</span>`
      : fmt(totLordo);
    const isPending=o.stato==="confermato_pendente";
    const statoCell=isPending
      ? `<span style="display:inline-flex;align-items:center;gap:4px;background:#16a34a22;color:#30D158;border:1px solid #16a34a55;padding:2px 8px;font-size:.75rem;font-weight:600">${ic("check")} Ricevuto</span>`
      : `<span style="display:inline-flex;align-items:center;gap:4px;background:var(--amber3)22;color:var(--amber);border:1px solid var(--amber3)55;padding:2px 8px;font-size:.75rem;font-weight:600">${ic("clock")} In attesa</span>`;
    const invBadge = o.inviatoVia
      ? (o.inviatoVia==='email'     ? `<span title="Inviato via email il ${o.dataInvio||'—'}" style="display:inline-flex;align-items:center;gap:3px;background:rgba(var(--amber-rgb,255,159,10),.12);color:var(--amber);border:1px solid rgba(var(--amber-rgb,255,159,10),.3);padding:2px 7px;font-size:.7rem;font-weight:600;border-radius:5px">${ic("mail")} Inviato</span>`
        : o.inviatoVia==='whatsapp' ? `<span title="Inviato via WhatsApp il ${o.dataInvio||'—'}" style="display:inline-flex;align-items:center;gap:3px;background:rgba(37,211,102,.1);color:#25D366;border:1px solid rgba(37,211,102,.3);padding:2px 7px;font-size:.7rem;font-weight:600;border-radius:5px">${ic("dotGreen")} Inviato</span>`
        : `<span title="Inviato via email e WhatsApp il ${o.dataInvio||'—'}" style="display:inline-flex;align-items:center;gap:3px;background:rgba(0,122,255,.1);color:#007AFF;border:1px solid rgba(0,122,255,.3);padding:2px 7px;font-size:.7rem;font-weight:600;border-radius:5px">${ic("mail")} Inviato</span>`)
      : `<span style="display:inline-flex;align-items:center;gap:3px;background:rgba(142,142,147,.1);color:var(--txt4);border:1px solid rgba(142,142,147,.2);padding:2px 7px;font-size:.7rem;font-weight:600;border-radius:5px">${ic("clipboard")} Bozza</span>`;
    return `<tr id="ord-row-${o.id}" class="${isPending?'lot-active':''}" data-sel-id="${o.id}">
      ${selMode==='ordini'?`<td class="cb-col"><input type="checkbox" class="cb-sel" data-id="${o.id}" onchange="toggleSel('${o.id}');_updateBulkBar()"></td>`:''}
      <td><input type="checkbox" class="ord-check" data-id="${o.id}" ${isPending?'checked':''} onchange="toggleOrdineArrivato('${o.id}',this.checked)" style="width:18px;height:18px;cursor:pointer"></td>
      <td>${h(_fmtDataIT(o.dataOrdine))}</td>
      <td style="font-weight:500">${h(o.fornitore||'—')}${_spBadge(o)}</td>
      <td style="color:var(--txt3);font-size:12px">${ref.length} ref.</td>
      <td style="color:var(--amber)">${totQty} bt</td>
      <td style="color:var(--txt2)">${valCell}</td>
      <td><input type="date" class="form-input" style="font-size:12px;padding:3px 6px;width:130px;background:${o.dataArrivo?'rgba(48,209,88,.06)':'rgba(var(--amber-rgb,255,159,10),.06)'};border-color:${o.dataArrivo?'rgba(48,209,88,.25)':'rgba(var(--amber-rgb,255,159,10),.2)'}" value="${o.dataArrivo||''}" placeholder="—" title="Data arrivo prevista" onchange="_setDataArrivo('${o.id}',this.value)"></td>
      <td><div style="display:flex;flex-direction:column;gap:4px">${statoCell}${invBadge}</div></td>
      <td style="display:flex;gap:6px;align-items:center;padding:6px 14px">
        <button class="btn-outline btn-sm" onclick="apriModalRicezione('${o.id}')" title="Conferma arrivo" style="border-color:rgba(22,163,74,.4);color:#30D158">${ic("box")} Ricevi</button>
        <button class="btn-outline btn-sm" onclick="apriOrdineModal('${o.id}')" title="Modifica ordine">${ic("edit")}</button>
        <button class="btn-outline btn-sm" onclick="duplicaOrdine('${o.id}')" title="Duplica ordine" style="border-color:rgba(191,95,255,.35);color:#bf5fff">⧉</button>
        <button class="btn-outline btn-sm" onclick="stampaOrdine('${o.id}')" title="Stampa / Salva PDF" style="border-color:rgba(0,122,255,.3);color:#007AFF">${ic("print")}</button>
        <button class="btn-outline btn-sm" onclick="emailOrdine('${o.id}')" title="Invia via email" style="border-color:rgba(var(--amber-rgb,255,159,10),.3);color:var(--amber)">${ic("mail")}</button>
        <button class="btn-outline btn-sm" onclick="whatsappOrdine('${o.id}')" title="Invia su WhatsApp" style="border-color:rgba(37,211,102,.3);color:#25D366">${ic("dotGreen")}</button>
        ${CONFIG.trasferimenti?`<button class="btn-outline btn-sm" onclick="inviaOrdineAdAltroLocale('${o.id}')" title="Passa l'ordine a un altro locale (manifesto)" style="border-color:rgba(90,200,250,.4);color:#5AC8FA">${ic("refresh")}</button>`:''}
        <button class="btn-icon" onclick="deleteOrdine('${o.id}')" title="Elimina" style="color:var(--txt4);font-size:14px">${ic("trash")}</button>
      </td>
    </tr>`;
  }).join("") : `<tr><td colspan="8" style="text-align:center;color:var(--txt4);padding:24px">Nessun ordine aperto</td></tr>`;

  // Historic orders
  const _ordMeseKey=o=>(o.dataOrdine||o.dataArrivo||o.dataCarico||"");
  const evasi=orders.filter(o=>o.stato==="caricato").sort((a,b)=>_ordMeseKey(b).localeCompare(_ordMeseKey(a)));
  const q=storicoQ.toLowerCase().trim();
  const filteredEvasi=evasi.filter(o=>{
    const testo=[o.fornitore,...(o.referenze||[]).map(r=>r.nomeVino+r.produttore)].join(" ").toLowerCase();
    if(q&&!testo.includes(q)) return false;
    if(storicoForn&&o.fornitore!==storicoForn) return false;
    if(storicoCat==='vini'&&_isBar(o)) return false;
    if(storicoCat&&storicoCat!=='vini'&&_ordCat(o)!==storicoCat) return false;
    if(storicoDataDa&&(o.dataArrivo||o.dataOrdine||"")<storicoDataDa) return false;
    if(storicoDataA&&(o.dataArrivo||o.dataOrdine||"")>storicoDataA) return false;
    return true;
  });
  const fornEvasi=[...new Set(evasi.map(o=>o.fornitore).filter(Boolean))].sort();
  let _lastMese=null;
  const righeEvasi=filteredEvasi.map(o=>{
    const ref=o.referenze||[];
    const totQty=ref.reduce((s,r)=>s+(parseInt(r.qtyArr??r.qty)||0),0);
    // Divisore mensile su Data Ordine (stessa chiave dell'ordinamento → gruppi coerenti con la colonna visibile)
    const _meseKey=_ordMeseKey(o).slice(0,7);
    let _divider="";
    if(_meseKey && _meseKey!==_lastMese){
      _lastMese=_meseKey;
      _divider=`<tr class="ord-mese-divider"><td colspan="9" style="padding:8px 14px;background:var(--bg3);border-top:1px solid var(--border);border-bottom:1px solid var(--border);font-family:'Montserrat',sans-serif;font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--amber3)">${h(_meseLabelIT(_meseKey))}</td></tr>`;
    }
    return _divider+`<tr>
      <td style="padding:6px 8px;text-align:center"><input type="checkbox" class="cb-sel evaso-check" data-id="${o.id}" style="width:13px;height:13px;accent-color:var(--amber);cursor:pointer"></td>
      <td style="color:var(--txt3);font-size:.8rem">${h(_fmtDataIT(o.dataOrdine))}</td>
      <td style="font-weight:500">${h(o.fornitore||'—')}${_spBadge(o)}</td>
      <td style="color:var(--txt3)">${ref.length} referenze</td>
      <td style="color:var(--txt2)">${totQty} bt</td>
      <td style="color:var(--txt3);font-size:.8rem">${h(_fmtDataIT(o.dataArrivo))||"—"}</td>
      <td style="color:var(--amber);font-size:.8rem">
        <span id="fatt-val-${o.id}" style="cursor:pointer" title="Clicca per modificare" onclick="editFattura('${o.id}')">${h(o.numeroFattura||o.fattura)||'<span style="color:var(--txt4)">— modifica</span>'}</span>
        <input id="fatt-inp-${o.id}" class="form-input" style="display:none;width:120px;font-size:12px;padding:2px 6px" value="${h(o.numeroFattura||o.fattura||'')}" placeholder="Es. FT-2025-001"
          onblur="saveFattura('${o.id}',this.value)"
          onkeydown="if(event.key==='Enter')this.blur();if(event.key==='Escape'){this.value=orders.find(x=>x.id==='${o.id}')?.numeroFattura||'';this.blur()}">
      </td>
      <td style="color:var(--txt4);font-size:.75rem">${h(_fmtDataIT(o.dataCarico))||"—"}</td>
      <td style="white-space:nowrap">
        <button class="btn-outline btn-sm" onclick="mostraDettaglioOrdine('${o.id}')" style="font-size:11px;padding:2px 8px;color:var(--txt4)">dettaglio</button>
        <button class="btn-outline btn-sm" onclick="apriOrdineEvasoModal('${o.id}')" style="font-size:11px;padding:2px 8px;color:var(--amber);border-color:rgba(var(--amber-rgb,255,159,10),.25)">${ic("edit")}</button>
        <button class="btn-outline btn-sm" onclick="duplicaOrdine('${o.id}')" style="font-size:11px;padding:2px 8px;color:#bf5fff;border-color:rgba(191,95,255,.25)" title="Duplica in nuovo ordine">⧉</button>
        <button class="btn-outline btn-sm" onclick="annullaRicezione('${o.id}')" style="font-size:11px;padding:2px 8px;color:#30D158;border-color:rgba(22,163,74,.3)" title="Annulla ricezione e rimetti in attesa">${ic("undo")} ricezione</button>
        <button onclick="deleteEvaso('${o.id}')" style="color:#FF453A;font-size:13px;background:none;border:none;cursor:pointer;margin-left:4px;padding:2px 4px" title="Elimina ordine evaso">${ic("trash")}</button>
      </td>
    </tr>
    <tr id="det-${o.id}" class="hidden" style="background:rgba(28,28,30,.6)">
      <td colspan="9" style="padding:0 14px 10px">
        <table style="width:100%;font-size:12px;border-collapse:collapse">
          <tr style="color:var(--txt4)">${["Produttore","Vino","Annata","Vitigni","Tipo","Ord.","Arriv.","P.Acq","P.Carta"].map(c=>`<td style="padding:4px 8px">${c}</td>`).join("")}</tr>
          ${ref.map(r=>`<tr style="border-top:1px solid var(--border)">
            <td style="padding:4px 8px;color:var(--txt3)">${h(r.produttore||'—')}</td>
            <td style="padding:4px 8px">${h(r.nomeVino)}</td>
            <td style="padding:4px 8px;color:var(--amber);font-family:'Montserrat',sans-serif;font-size:12px;text-align:center">${r.annata?h(r.annata):'<span style="color:var(--txt4)">N.V.</span>'}</td>
            <td style="padding:4px 8px;color:var(--txt3);font-size:12px">${h(r.vitigni||'—')}</td>
            <td style="padding:4px 8px">${badge(r.tipologia)}</td>
            <td style="padding:4px 8px;color:var(--txt2)">${r.qty}</td>
            <td style="padding:4px 8px;color:${(r.qtyArr!==undefined&&r.qtyArr!==r.qty)?"#fb923c":"#30D158"}">${r.qtyArr??r.qty}</td>
            <td style="padding:4px 8px;color:var(--amber)">${fmtN(r.prezzoAcq)}</td>
            ${(()=>{const w=_ordRefWine(r), pc=parseFloat(w?.prezzoCarta)||0, po=parseFloat(r.prezzoCarta)||0;return `<td style="padding:4px 8px;color:var(--txt2);white-space:nowrap">${pc?fmtN(pc):po?`<span style="color:var(--txt4)" title="Vino non trovato in inventario: prezzo indicato nell'ordine">${fmtN(po)}</span>`:'<span style="color:var(--txt4)" title="Vino non trovato in inventario">—</span>'}</td>`;})()}
          </tr>`).join("")}
        </table>
      </td>
    </tr>`;
  }).join("");

  return `
  <!-- Datalists globali -->
  <datalist id="dl-fornitori">${allFornitori.map(v=>`<option value="${h(v)}">`).join("")}</datalist>
  <datalist id="dl-produttori">${allProduttori.map(v=>`<option value="${h(v)}">`).join("")}</datalist>
  <datalist id="dl-wine-names">${allNomiVino.map(v=>`<option value="${h(v)}">`).join("")}</datalist>

  <!-- Header nuovo ordine -->
  <div class="card" style="margin-bottom:16px">
    ${selMode==='ordini'?renderBulkBar('ordini', ordiniAttivi.map(o=>o.id)):''}
    <div class="card-header" style="display:flex;align-items:center;justify-content:space-between">
      <span>${ic("clipboard")} Ordini Fornitore (${ordiniAttivi.length} aperti, ${ordiniAttesa.length} in attesa)</span>
      <div style="display:flex;gap:8px">
        ${selMode!=='ordini'?`<button class="btn-outline btn-sm" onclick="enterSel('ordini')" style="border-color:rgba(59,130,246,.5);color:#93c5fd">${ic("checkCircle")} Selezione multipla</button>`:''}
        <button class="btn-outline btn-sm" onclick="_pulisciDateOrdiniImportati()" title="Rimuove date arrivo/carico errate dagli ordini importati" style="border-color:rgba(255,69,58,.3);color:#FF453A;font-size:11px">${ic("sparkle")} Pulisci date import</button>
        ${typeof xiCarica==="function"?`<label class="btn-outline btn-sm" style="cursor:pointer;display:inline-flex;align-items:center;gap:4px" title="Crea ordini e schede vino da un file Excel (un foglio per fornitore)">${ic("list")} Importa Excel<input type="file" accept=".xlsx,.xls,.ods,.csv" onchange="xiCarica(event)" style="display:none"></label>`:''}
        <button class="btn-primary" onclick="apriOrdineModal(null)">${ic("plus")} Nuovo Ordine</button>
      </div>
    </div>
    <div style="overflow-x:auto">
      <table class="wine-table">
        <thead><tr>
          ${selMode==='ordini'?`<th class="cb-col"><input type="checkbox" id="cb-sel-all" class="cb-sel" onchange="toggleSelAll()"></th>`:''}
          <th style="width:36px"></th>
          <th>Data Ordine</th><th>Fornitore</th><th>Referenze</th><th>Tot. Bottiglie</th><th>Valore stimato</th>
          <th>Data Arrivo</th><th>Stato</th><th></th>
        </tr></thead>
        <tbody>${ordiniRows}</tbody>
      </table>
    </div>
    <div style="padding:12px 16px;display:flex;justify-content:flex-end">
      <button class="btn-primary" onclick="apriModalRicezioneGlobale()" style="background:linear-gradient(135deg,#16a34a,#15803d);gap:8px;display:flex;align-items:center">
        ${ic("checkCircle")} Conferma Ricezione Multipla
      </button>
    </div>
  </div>

  <!-- Modal Nuovo/Modifica Ordine -->
  <div id="ordine-modal-backdrop" class="modal-backdrop hidden" onclick="chiudiOrdineModal(event)">
    <div class="modal cm-modal-xl" onclick="event.stopPropagation()">
      <div class="modal-header">
        <h2 id="ordine-modal-title">${ic("plus")} Nuovo Ordine</h2>
        <button style="font-size:18px;color:var(--txt3)" onclick="chiudiOrdineModal()">${ic("x")}</button>
      </div>
      <div class="modal-body" id="ordine-modal-body"></div>
      <div class="modal-footer">
        <button class="btn-outline" onclick="chiudiOrdineModal()">Annulla</button>
        <button class="btn-outline" onclick="stampaOrdine(ordineModalData?.id)" title="Stampa / Salva PDF" style="border-color:rgba(0,122,255,.3);color:#007AFF">${ic("print")} Stampa / PDF</button>
        <button class="btn-outline" onclick="emailOrdine(ordineModalData?.id)" title="Invia via email" style="border-color:rgba(var(--amber-rgb,255,159,10),.3);color:var(--amber)">${ic("mail")} Email fornitore</button>
        <button class="btn-outline" onclick="whatsappOrdine(ordineModalData?.id)" title="Invia su WhatsApp" style="border-color:rgba(37,211,102,.3);color:#25D366">${ic("dotGreen")} WhatsApp</button>
        ${CONFIG.trasferimenti?`<button class="btn-outline" onclick="inviaOrdineAdAltroLocale(ordineModalData?.id)" title="Passa l'ordine a un altro locale" style="border-color:rgba(90,200,250,.4);color:#5AC8FA">${ic("refresh")} Passa a un locale</button>`:''}
        <button class="btn-primary" onclick="salvaOrdine()">${ic("save")} Salva Ordine</button>
      </div>
    </div>
  </div>

  <!-- Modal Ricezione Singola Ordine -->
  <div id="ricezione-modal-backdrop" class="modal-backdrop hidden" onclick="chiudiRicezioneModal(event)">
    <div class="modal cm-modal-xl" onclick="event.stopPropagation()">
      <div class="modal-header">
        <h2>${ic("box")} Conferma Arrivo Ordine</h2>
        <button style="font-size:18px;color:var(--txt3)" onclick="chiudiRicezioneModal()">${ic("x")}</button>
      </div>
      <div class="modal-body" id="ricezione-modal-body"></div>
      <div class="modal-footer">
        <button class="btn-outline" onclick="chiudiRicezioneModal()">Annulla</button>
        <button class="btn-primary" onclick="confermaRicezioneOrdine()" style="background:linear-gradient(135deg,#16a34a,#15803d)">${ic("checkCircle")} Carica in Magazzino</button>
      </div>
    </div>
  </div>

  <!-- Modal Ricezione Globale (multipla) -->
  <div id="ricezione-globale-backdrop" class="modal-backdrop hidden" onclick="chiudiRicezioneGlobale(event)">
    <div class="modal" onclick="event.stopPropagation()">
      <div class="modal-header">
        <h2>${ic("box")} Conferma Ricezione Multipla</h2>
        <button style="font-size:18px;color:var(--txt3)" onclick="chiudiRicezioneGlobale()">${ic("x")}</button>
      </div>
      <div class="modal-body">
        <p style="color:var(--txt3);margin-bottom:16px;font-size:.9rem">Verranno processati gli ordini con la spunta attiva. Per modificare quantità o aggiungere referenze usa "${ic("box")} Ricevi" sul singolo ordine.</p>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:16px">
          <div><label class="form-label">Data Arrivo</label><input id="ric-glob-data" type="date" class="form-input" value="${today()}"></div>
          <div><label class="form-label">Numero Fattura <span style="color:var(--txt4)">(opzionale)</span></label><input id="ric-glob-fattura" type="text" class="form-input" placeholder="Es. FT-2025-001"></div>
        </div>
        <div id="ric-glob-preview" style="background:var(--bg3);border:1px solid var(--border);padding:12px;font-size:.85rem;color:var(--txt3);max-height:300px;overflow-y:auto"></div>
      </div>
      <div class="modal-footer">
        <button class="btn-outline" onclick="chiudiRicezioneGlobale()">Annulla</button>
        <button class="btn-primary" onclick="confermaRicezioneGlobale()" style="background:linear-gradient(135deg,#16a34a,#15803d)">${ic("checkCircle")} Conferma Tutti</button>
      </div>
    </div>
  </div>

  ${_renderSpesaBeverage()}

  ${evasi.length ? `
  <div class="card" style="margin-top:20px;border-color:rgba(68,64,60,.4)">
    <div class="card-header" style="background:rgba(41,37,36,.5);flex-wrap:wrap;gap:8px">
      <span style="color:var(--txt3)">${ic("folder")} Storico Ordini Evasi (${evasi.length}${filteredEvasi.length!==evasi.length?` · ${filteredEvasi.length} mostrati`:""})</span>
      <div style="display:flex;gap:8px;align-items:center">
        <button class="btn-danger btn-sm" onclick="deleteEvasiSelezionati()" style="font-size:11px;padding:3px 10px">${ic("trash")} Elimina selezionati</button>
        <button class="btn-outline btn-sm" onclick="exportStoricoOrdiniCSV()" style="color:var(--txt3);border-color:var(--border)">↓ CSV</button>
      </div>
    </div>
    <div style="padding:12px 16px;border-bottom:1px solid var(--border);display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end">
      <div class="search-wrap" style="flex:1;min-width:160px"><span class="search-icon">${ic("search")}</span><input id="storico-search" class="form-input" style="padding-left:28px;font-size:12px" placeholder="Cerca vino, fornitore…" value="${h(storicoQ)}" oninput="storicoQ=this.value;renderOrdiniOnly()"></div>
      <div style="min-width:120px"><select class="form-select" style="font-size:12px" onchange="storicoCat=this.value;render()">
        <option value="" ${!storicoCat?"selected":""}>Tutti i tipi</option>
        <option value="vini" ${storicoCat==="vini"?"selected":""}>Solo vini</option>
        ${Object.entries(ORD_CAT).map(([k,c])=>`<option value="${k}" ${storicoCat===k?"selected":""}>${h(c.label)}</option>`).join("")}
      </select></div>
      <div style="min-width:140px"><select class="form-select" style="font-size:12px" onchange="storicoForn=this.value;render()">
        <option value="">Tutti i fornitori</option>
        ${fornEvasi.map(f=>`<option value="${h(f)}" ${storicoForn===f?"selected":""}>${h(f)}</option>`).join("")}
      </select></div>
      <div style="display:flex;align-items:center;gap:6px">
        <input type="date" class="form-input" style="font-size:12px;width:130px" value="${storicoDataDa}" onchange="storicoDataDa=this.value;render()">
        <span style="color:var(--txt4);font-size:12px">→</span>
        <input type="date" class="form-input" style="font-size:12px;width:130px" value="${storicoDataA}" onchange="storicoDataA=this.value;render()">
      </div>
      ${(storicoQ||storicoForn||storicoDataDa||storicoDataA||storicoCat)?`<button class="btn-outline btn-sm" onclick="storicoQ='';storicoForn='';storicoDataDa='';storicoDataA='';storicoCat='';render()" style="color:var(--txt4)">${ic("x")} Reset</button>`:""}
    </div>
    <div style="overflow-x:auto">
      <table class="wine-table" style="opacity:.85">
        <thead><tr><th style="width:32px"></th><th>Data Ordine</th><th>Fornitore</th><th>Referenze</th><th>Bottiglie</th><th>Data Arrivo</th><th>Proforma/Fattura</th><th>Caricato il</th><th></th></tr></thead>
        <tbody>${filteredEvasi.length?righeEvasi:`<tr><td colspan="9" style="text-align:center;padding:24px;color:var(--txt4);font-size:12px">Nessun risultato</td></tr>`}</tbody>
      </table>
    </div>
  </div>` : ""}

  <!-- MODAL MODIFICA ORDINE EVASO -->
  <div class="modal-backdrop hidden" id="ordine-evaso-modal-backdrop" onclick="chiudiOrdineEvasoModal(event)">
    <div class="modal" style="max-width:820px" onclick="event.stopPropagation()">
      <div class="modal-header">
        <h2>${ic("edit")} Modifica Ordine Evaso</h2>
        <button style="font-size:18px;color:var(--txt3)" onclick="chiudiOrdineEvasoModal()">${ic("x")}</button>
      </div>
      <div class="modal-body" id="ordine-evaso-modal-body"></div>
      <div class="modal-footer">
        <button class="btn-outline" onclick="chiudiOrdineEvasoModal()">Annulla</button>
        <button class="btn-primary" onclick="salvaOrdineEvaso()">${ic("save")} Salva Modifiche</button>
      </div>
    </div>
  </div>`;
}

// Re-render chirurgico della sezione Ordini con debounce e ripristino focus/caret
// sul campo di ricerca storico — evita la perdita di focus dopo il primo carattere.
var _storicoDebounce=null;
function renderOrdiniOnly(){
  clearTimeout(_storicoDebounce);
  _storicoDebounce=setTimeout(()=>{
    if(section!=="ordini") return;
    const c=document.getElementById("content");
    if(!c) return;
    const inp=document.getElementById("storico-search");
    const pos=inp?inp.selectionStart:null;
    const sy=window.scrollY;
    c.innerHTML=renderOrdini();
    afterRender();
    window.scrollTo(0,sy);
    const n=document.getElementById("storico-search");
    if(n){ n.focus(); if(pos!==null){ try{n.setSelectionRange(pos,pos);}catch{} } }
  },160);
}

// Duplica un ordine (attivo, bozza o evaso) in un NUOVO ordine in attesa.
// Apre la modale precompilata: qtyArr azzerate, data ordine = oggi, id nuovo alla salvataggio.
function duplicaOrdine(id){
  const src = orders.find(o=>o.id===id) || _bozzeSb.find(b=>b.id===id);
  if(!src){ notify("Ordine non trovato","err"); return; }
  const allFornitori=[...new Set([...wines.map(w=>w.distributore),...orders.map(o=>o.fornitore)].filter(Boolean))].sort();
  const allProduttori=[...new Set([...wines.map(w=>w.produttore),...orders.flatMap(o=>(o.referenze||[]).map(r=>r.produttore))].filter(Boolean))].sort();
  const allNomi=[...new Set(wines.map(w=>w.nome).filter(Boolean))].sort();
  const srcRefs = src.referenze || (src.righe||[]).map(_refFromRigaSb);
  ordineModalData={
    id:null,
    dataOrdine:today(),
    fornitore:src.fornitore||src.distributore||"",
    note:src.note||"",
    sconto:parseFloat(src.sconto)||0,
    categoria:_ordCat(src),
    referenze:srcRefs.map(r=>{ const {qtyArr,id:_,...rest}=r; return {...rest,id:uid(),scontoRef:parseFloat(r.scontoRef)||0}; })
  };
  if(!ordineModalData.referenze.length) ordineModalData.referenze.push(_newRef());
  document.getElementById("ordine-modal-title").textContent="Nuovo Ordine (copia)";
  _renderOrdineModalBody(allFornitori, allProduttori, allNomi);
  document.getElementById("ordine-modal-backdrop").classList.remove("hidden");
}

// Annulla la ricezione di un ordine evaso: storna il carico dal magazzino
// (giacenze, lotti, movimenti) e riporta l'ordine "in attesa" per poterlo
// ricevere di nuovo correttamente.
function annullaRicezione(id){
  const o=orders.find(x=>x.id===id);
  if(!o){ notify("Ordine non trovato","err"); return; }
  if(o.stato!=="caricato" && o.stato!=="confermato_pendente"){ notify("L'ordine non risulta ricevuto","err"); return; }
  const totQty=(o.referenze||[]).reduce((s,r)=>s+(parseInt(r.qtyArr??r.qty)||0),0);
  _confirmModal(
    `Annullare la ricezione di <strong>${h(o.fornitore||'—')}</strong> del ${h(o.dataOrdine||'—')}?<br><span style="color:var(--txt3);font-size:13px">Verranno stornate ${totQty} bottiglie dal magazzino e l'ordine tornerà «in attesa» per una nuova ricezione.</span>`,
    ic("refresh")+" Annulla ricezione",
    ()=>{
      _rollbackOrdine(o);
      (o.referenze||[]).forEach(r=>{ delete r.qtyArr; });
      o.stato="attesa";
      o.dataArrivo=""; o.dataCarico="";
      delete o.numeroFattura; delete o.fattura;
      scheduleSave(); clearTimeout(saveTimer); _flushSave();
      notify(`Ricezione annullata (−${totQty} bt) · ordine di nuovo in attesa`);
      render();
    },
    'danger'
  );
}

function editFattura(id){
  document.getElementById("fatt-val-"+id).style.display="none";
  const inp=document.getElementById("fatt-inp-"+id);
  inp.style.display="inline-block";inp.focus();inp.select();
}
function saveFattura(id,val){
  const o=orders.find(x=>x.id===id);
  if(o){o.numeroFattura=val.trim();scheduleSave();}
  const span=document.getElementById("fatt-val-"+id);
  if(span){span.innerHTML=val.trim()||'<span style="color:var(--txt4)">— modifica</span>';span.style.display="";}
  const inp=document.getElementById("fatt-inp-"+id);
  if(inp) inp.style.display="none";
}
// Vino in inventario collegato a una riga d'ordine. Ordine: wineId valido (stessa annata/formato),
// poi produttore+nome normalizzati (accenti, maiuscole, punteggiatura, SA=NV=vuoto, annata ripetuta nel nome),
// poi nome contenuto, poi parole in comune >=75% — sempre a match UNICO, altrimenti null.
function _ordNorm(s){ return String(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim(); }
function _ordAnn(s){ const x=_ordNorm(s).replace(/ /g,""); return /^(|sa|nv|sanv|na|sansannee)$/.test(x)?"nv":x; }
function _ordRefWine(r){
  const fm=v=>String(parseFloat(v)||0.75), a=_ordAnn(r.annata);
  let f=fm(r.formato), n=_ordNorm(r.nomeVino);
  if(f==="0.75" && /\bmagnum\b/.test(n)) f="1.5";
  if(r.wineId){ const w=wines.find(x=>x.id===r.wineId); if(w && fm(w.formato)===f && (_ordAnn(w.annata)===a || a==="nv")) return w; }
  if(!n) return null;
  if(a!=="nv") n=n.replace(new RegExp("\\b"+a+"\\b","g"),"").replace(/\s+/g," ").trim();
  const p=_ordNorm(r.produttore);
  const c=wines.filter(w=>fm(w.formato)===f && _ordAnn(w.annata)===a && (!p || _ordNorm(w.produttore)===p));
  const uno=L=>L.length===1?L[0]:null;
  const ex=uno(c.filter(w=>_ordNorm(w.nome)===n)); if(ex) return ex;
  const inc=uno(c.filter(w=>{const wn=_ordNorm(w.nome); return wn && (wn.includes(n)||n.includes(wn));})); if(inc) return inc;
  const nt=n.split(" ").filter(t=>t.length>2); if(!nt.length) return null;
  const sc=c.map(w=>{const wt=new Set(_ordNorm(w.nome).split(" ").filter(t=>t.length>2)); return [nt.filter(t=>wt.has(t)).length/Math.max(nt.length,wt.size), w];}).sort((x,y)=>y[0]-x[0]);
  return sc[0] && sc[0][0]>=0.75 && (!sc[1] || sc[1][0]<sc[0][0]) ? sc[0][1] : null;
}
function mostraDettaglioOrdine(id){
  const el=document.getElementById("det-"+id);
  if(el) el.classList.toggle("hidden");
}
function _setQuickCarta(wineId){
  const val=parseFloat(document.getElementById("mov-quick-carta")?.value)||0;
  if(!val){notify("Inserisci un prezzo valido","err");return;}
  wines=wines.map(w=>{
    if(w.id!==wineId) return w;
    const wt=_trackPriceChange(w, null, val, 'carta_rapida');
    return {...wt, prezzoCarta:val};
  });
  scheduleSave(); notify(`Prezzo carta aggiornato: ${fmt(val)}`); render();
}

function _rollbackOrdine(ordine){
  if(_isBar(ordine)) return;
  // Find and remove movements created from this order
  const notePattern="Da ordine "+ordine.dataOrdine;
  const movsDaRimuovere=movements.filter(m=>m.note===notePattern&&m.tipo==="carico"&&m.fornitore===ordine.fornitore);
  const movsIds=new Set(movsDaRimuovere.map(m=>m.id));
  // For each referenza, decrement giacenza and remove lot
  // FIX FORMATO: match per wineId quando disponibile, con fallback nome+formato
  // (evita di scalare la voce sbagliata quando esistono più formati dello stesso vino)
  (ordine.referenze||[]).forEach(r=>{
    const rFmt=String(parseFloat(r.formato)||0.75);
    const sameFmt=w=>String(parseFloat(w.formato)||0.75)===rFmt;
    const sameAnnata=w=>(w.annata||"").toLowerCase().trim()===(r.annata||"").toLowerCase().trim();
    // Cerca per wineId con validazione annata (stesso fix di confermaRicezioneOrdine)
    let wine = r.wineId ? wines.find(w=>w.id===r.wineId&&sameFmt(w)&&sameAnnata(w)) : null;
    // fallback NV: se non ha annata, il wineId è affidabile senza check annata
    if(!wine && r.wineId && !(r.annata||"").trim()) wine = wines.find(w=>w.id===r.wineId&&sameFmt(w));
    // fallback nome+produttore+annata
    if(!wine){
      const nn=r.nomeVino.toLowerCase(), rp=(r.produttore||"").toLowerCase(), ra=(r.annata||"").toLowerCase().trim();
      if(ra) wine=wines.find(w=>w.nome.toLowerCase()===nn&&(w.produttore||"").toLowerCase()===rp&&(w.annata||"").toLowerCase().trim()===ra&&sameFmt(w));
      else wine=wines.find(w=>w.nome.toLowerCase()===nn&&(w.produttore||"").toLowerCase()===rp&&sameFmt(w));
    }
    if(!wine) return;
    const qtyToRemove=parseInt(r.qtyArr??r.qty)||0;
    if(!qtyToRemove) return;
    const newGiac=Math.max(0,(parseInt(wine.giacenza)||0)-qtyToRemove);
    // Remove the lot linked to this order (match by fattura+data+qty)
    const newLots=(wine.lots||[]).filter(l=>!(l.fattura===(ordine.numeroFattura||ordine.fattura||"")&&l.data===ordine.dataArrivo&&l.qtyCaricata===qtyToRemove));
    wines=wines.map(w=>w.id===wine.id?{...w,giacenza:newGiac,lots:newLots}:w);
  });
  movements=movements.filter(m=>!movsIds.has(m.id));
}

function deleteEvaso(id){
  const o=orders.find(x=>x.id===id);
  if(!o) return;
  const totQty=(o.referenze||[]).reduce((s,r)=>s+(parseInt(r.qtyArr??r.qty)||0),0);
  _confirmModal2(
    `Eliminare l'ordine <strong>${o.fornitore||'—'}</strong> del ${o.dataOrdine||'—'}?`,
    { label:`${ic("refresh")} Annulla carico (−${totQty} bt)`, cb:()=>{ _rollbackOrdine(o); orders=orders.filter(x=>x.id!==id); scheduleSave(); clearTimeout(saveTimer); _flushSave(); notify(`Ordine e carico annullati (−${totQty} bt)`); render(); } },
    { label:ic("trash")+" Solo storico",                  cb:()=>{ orders=orders.filter(x=>x.id!==id); scheduleSave(); clearTimeout(saveTimer); _flushSave(); notify("Ordine rimosso dallo storico"); render(); } }
  );
}

function deleteEvasiSelezionati(){
  const checked=[...document.querySelectorAll(".evaso-check:checked")].map(cb=>cb.dataset.id);
  if(!checked.length){notify("Seleziona almeno un ordine","err");return;}
  const selOrdini=orders.filter(o=>checked.includes(o.id));
  const totQty=selOrdini.reduce((s,o)=>(o.referenze||[]).reduce((s2,r)=>s2+(parseInt(r.qtyArr??r.qty)||0),s),0);
  const ids=new Set(checked);
  _confirmModal2(
    `Eliminare <strong>${checked.length} ordin${checked.length===1?'e':'i'}</strong>?`,
    { label:`${ic("refresh")} Annulla carichi (−${totQty} bt)`, cb:()=>{ selOrdini.forEach(o=>_rollbackOrdine(o)); orders=orders.filter(o=>!ids.has(o.id)); scheduleSave(); notify(`${checked.length} ordini e carichi annullati`); render(); } },
    { label:ic("trash")+" Solo storico",                   cb:()=>{ orders=orders.filter(o=>!ids.has(o.id)); scheduleSave(); notify(`${checked.length} ordini rimossi`); render(); } }
  );
}

// ── MODAL MODIFICA ORDINE EVASO ───────────────────────────────────────────────
var _editOrdineEvasoId = null;

function apriOrdineEvasoModal(id){
  const o = orders.find(x => x.id === id);
  if(!o){ notify("Ordine non trovato","err"); return; }
  _editOrdineEvasoId = id;

  const allFornitori=[...new Set([...wines.map(w=>w.distributore),...orders.map(x=>x.fornitore)].filter(Boolean))].sort();
  const TIPOLOGIE_OPTS = _tipoOptsHtml("");
  const IVA_OPTS = IVA_OPTIONS.map(v=>`<option value="${v}">${v}%</option>`).join("");

  const refsHtml = (o.referenze||[]).map((r,i)=>`
    <tr data-evaso-ref-id="${r.id}" style="border-top:1px solid var(--border)">
      <td style="padding:5px 8px"><input class="form-input" style="font-size:12px" value="${h(r.produttore||'')}" placeholder="Produttore"></td>
      <td style="padding:5px 8px"><input class="form-input" style="font-size:12px" value="${h(r.nomeVino||'')}" placeholder="Nome vino"></td>
      <td style="padding:5px 8px"><input class="form-input" style="font-size:12px;width:80px" value="${h(r.annata||'')}" placeholder="Anno"></td>
      <td style="padding:5px 8px"><select class="form-select" style="font-size:12px" data-prev="${h(r.tipologia)}" onchange="_addTipologiaInline(this);if(this.value!=='__new__')this.dataset.prev=this.value">${_tipoOptsHtml(r.tipologia)}</select></td>
      <td style="padding:5px 8px;text-align:center"><input type="number" class="form-input" style="font-size:12px;width:60px;text-align:center" value="${r.qty||0}" min="0"></td>
      <td style="padding:5px 8px;text-align:center"><input type="number" class="form-input" style="font-size:12px;width:60px;text-align:center" value="${r.qtyArr??r.qty??0}" min="0"></td>
      <td style="padding:5px 8px"><input type="number" class="form-input" style="font-size:12px;width:80px" value="${r.prezzoAcq||''}" step="0.01" min="0" placeholder="0.00"></td>
      <td style="padding:5px 8px;text-align:center"><button onclick="this.closest('tr').remove()" style="background:none;border:none;color:#FF453A;font-size:14px;cursor:pointer" title="Rimuovi riga">${ic("trash")}</button></td>
    </tr>`).join("");

  document.getElementById("ordine-evaso-modal-body").innerHTML = `
    <datalist id="oev-forn-dl">${allFornitori.map(v=>`<option value="${h(v)}">`).join("")}</datalist>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin-bottom:16px">
      <div>
        <label class="form-label">Fornitore</label>
        <input class="form-input" id="oev-fornitore" list="oev-forn-dl" value="${h(o.fornitore||'')}" placeholder="Fornitore">
      </div>
      <div>
        <label class="form-label">Data Ordine</label>
        <input type="date" class="form-input" id="oev-dataOrdine" value="${h(o.dataOrdine||'')}">
      </div>
      <div>
        <label class="form-label">Data Arrivo</label>
        <input type="date" class="form-input" id="oev-dataArrivo" value="${h(o.dataArrivo||'')}">
      </div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px">
      <div>
        <label class="form-label">N° Fattura / Proforma</label>
        <input class="form-input" id="oev-fattura" value="${h(o.numeroFattura||o.fattura||'')}" placeholder="Es. FT-2025-001">
      </div>
      <div>
        <label class="form-label">Note</label>
        <input class="form-input" id="oev-note" value="${h(o.note||'')}" placeholder="Note…">
      </div>
    </div>
    <div style="overflow-x:auto;margin-bottom:10px">
      <table style="width:100%;border-collapse:collapse;min-width:700px">
        <thead><tr style="font-size:11px;letter-spacing:.15em;text-transform:uppercase;color:var(--txt4);background:rgba(41,37,36,.5)">
          <td style="padding:6px 8px">Produttore</td>
          <td style="padding:6px 8px">Nome Vino</td>
          <td style="padding:6px 8px">Annata</td>
          <td style="padding:6px 8px">Tipo</td>
          <td style="padding:6px 8px;text-align:center">Ord.</td>
          <td style="padding:6px 8px;text-align:center;color:var(--amber)">Arriv.</td>
          <td style="padding:6px 8px">P.Acq €</td>
          <td style="padding:6px 8px"></td>
        </tr></thead>
        <tbody id="oev-refs-body">${refsHtml}</tbody>
      </table>
    </div>
    <button onclick="_addEvasoRefRow()" class="btn-outline btn-sm" style="margin-bottom:8px">+ Aggiungi referenza</button>
    <div style="padding:10px;background:rgba(28,28,30,.6);border:1px solid var(--border);font-size:12px;color:var(--txt4)">
      ${ic("alert")} Modificare quantità arrivate aggiorna lo storico ma <strong style="color:var(--amber3)">non ricalcola automaticamente le giacenze</strong>. Per correggere le giacenze usa un movimento manuale.
    </div>`;

  document.getElementById("ordine-evaso-modal-backdrop").classList.remove("hidden");
}

function _addEvasoRefRow(){
  const tbody = document.getElementById("oev-refs-body");
  if(!tbody) return;
  const newId = uid();
  tbody.insertAdjacentHTML("beforeend",`
    <tr data-evaso-ref-id="${newId}" style="border-top:1px solid var(--border)">
      <td style="padding:5px 8px"><input class="form-input" style="font-size:12px" value="" placeholder="Produttore"></td>
      <td style="padding:5px 8px"><input class="form-input" style="font-size:12px" value="" placeholder="Nome vino"></td>
      <td style="padding:5px 8px"><input class="form-input" style="font-size:12px;width:80px" value="" placeholder="Anno"></td>
      <td style="padding:5px 8px"><select class="form-select" style="font-size:12px" data-prev="Rosso" onchange="_addTipologiaInline(this);if(this.value!=='__new__')this.dataset.prev=this.value">${_tipoOptsHtml("")}</select></td>
      <td style="padding:5px 8px;text-align:center"><input type="number" class="form-input" style="font-size:12px;width:60px;text-align:center" value="0" min="0"></td>
      <td style="padding:5px 8px;text-align:center"><input type="number" class="form-input" style="font-size:12px;width:60px;text-align:center" value="0" min="0"></td>
      <td style="padding:5px 8px"><input type="number" class="form-input" style="font-size:12px;width:80px" value="" step="0.01" min="0" placeholder="0.00"></td>
      <td style="padding:5px 8px;text-align:center"><button onclick="this.closest('tr').remove()" style="background:none;border:none;color:#FF453A;font-size:14px;cursor:pointer">${ic("trash")}</button></td>
    </tr>`);
}

function chiudiOrdineEvasoModal(e){
  if(e && e.target !== document.getElementById("ordine-evaso-modal-backdrop")) return;
  document.getElementById("ordine-evaso-modal-backdrop").classList.add("hidden");
  _editOrdineEvasoId = null;
}

function salvaOrdineEvaso(){
  if(!_editOrdineEvasoId) return;
  const tbody = document.getElementById("oev-refs-body");
  if(!tbody){ notify("Errore: tabella non trovata","err"); return; }

  const refs = [];
  tbody.querySelectorAll("tr[data-evaso-ref-id]").forEach(row => {
    const inps = row.querySelectorAll("input");
    const sels = row.querySelectorAll("select");
    refs.push({
      id: row.dataset.evasoRefId || uid(),
      produttore: inps[0]?.value.trim() || "",
      nomeVino:   inps[1]?.value.trim() || "",
      annata:     inps[2]?.value.trim() || "",
      tipologia:  sels[0]?.value || "Rosso",
      qty:        parseInt(inps[3]?.value)||0,
      qtyArr:     parseInt(inps[4]?.value)||0,
      prezzoAcq:  parseFloat(inps[5]?.value)||0,
      iva: 22
    });
  });

  orders = orders.map(o => {
    if(o.id !== _editOrdineEvasoId) return o;
    return {
      ...o,
      fornitore:    (document.getElementById("oev-fornitore")?.value||"").trim(),
      dataOrdine:   document.getElementById("oev-dataOrdine")?.value || o.dataOrdine,
      dataArrivo:   document.getElementById("oev-dataArrivo")?.value || o.dataArrivo,
      numeroFattura:document.getElementById("oev-fattura")?.value.trim() || "",
      note:         document.getElementById("oev-note")?.value.trim() || "",
      referenze:    refs
    };
  });

  document.getElementById("ordine-evaso-modal-backdrop").classList.add("hidden");
  _editOrdineEvasoId = null;
  scheduleSave();
  notify("Ordine aggiornato");
  render();
}


// ── MODAL NUOVO/MODIFICA ORDINE ──────────────────────────────────────────────
// ─── BOZZE SUPABASE: riga DB → referenza ordine (mapper unico) ───────────────
// ordini_righe salva solo i campi base. Tipologia/vitigni/regione/zona/nazione/
// prezzo carta si recuperano dall'anagrafica vino via wine_id (fonte di verità).
// Se le colonne estese esistono a DB, hanno precedenza. Nessun default inventato
// (niente "Rosso"/"Italia" a caso): campo vuoto resta vuoto.
// ─── RIPARAZIONE REFERENZE ORDINI ────────────────────────────────────────────
// Gli ordini creati prima della correzione hanno referenze incomplete o con
// default errati ("Rosso"/"Italia" scritti a prescindere dal vino reale).
// Qui i campi vengono riallineati all'anagrafica tramite wineId: si riempiono i
// campi vuoti e si corregge il default sbagliato SOLO quando contraddice
// l'anagrafica. Un valore inserito a mano dall'utente non viene mai toccato.
function _riparaReferenzeOrdini(list){
  const src = list || (typeof orders!=="undefined" ? orders : []) || [];
  const anag = (typeof wines!=="undefined" ? wines : []) || [];
  let fix = 0;
  src.forEach(o=>{
    if(_isBar(o)) return;
    (o && o.referenze || []).forEach(r=>{
      const w = anag.find(x=>x && x.id===r.wineId);
      if(!w) return;
      const set=(campo, valW, bogus)=>{
        if(valW===undefined || valW===null || valW==="") return;
        const cur=r[campo];
        const vuoto = (cur===undefined || cur===null || cur==="");
        const daDefaultErrato = (bogus!==undefined && cur===bogus && valW!==bogus);
        if(vuoto || daDefaultErrato){ r[campo]=valW; fix++; }
      };
      set("nomeVino",   w.nome);
      set("produttore", w.produttore);
      set("annata",     w.annata);
      set("vitigni",    w.vitigni);
      set("tipologia",  w.tipologia, "Rosso");
      set("regione",    w.regione);
      set("zona",       w.zona);
      set("nazione",    w.nazione, "Italia");
      set("prezzoCarta",w.prezzoCarta);
      set("formato",    w.formato);
    });
  });
  if(fix) console.info("[ordini] "+fix+" campi referenza riallineati all'anagrafica");
  return fix;
}

function _refFromRigaSb(r){
  r = r || {};
  const w = (typeof wines!=="undefined" ? (wines||[]) : []).find(x=>x && x.id===r.wine_id) || {};
  const pick=(a,b)=>{ let v=(a===undefined||a===null||a==="")?b:a; return (v===undefined||v===null)?"":v; };
  const reg=pick(r.regione, w.regione), zon=pick(r.zona, w.zona);
  let naz=pick(r.nazione, w.nazione);
  if(!naz && (reg||zon)){ try{ naz=inferPaese("", reg, zon)||""; }catch(e){ naz=""; } }
  return {
    id: r.id, wineId: r.wine_id,
    nomeVino:    pick(r.nome_vino, w.nome),
    produttore:  pick(r.produttore, w.produttore),
    annata:      pick(r.annata, w.annata),
    tipologia:   pick(r.tipologia, w.tipologia),
    vitigni:     pick(r.vitigni, w.vitigni),
    prezzoAcq:   pick(r.prezzo_acq, w.prezzoAcq),
    iva:         parseInt(pick(r.iva, w.iva))||22,
    qty:         parseInt(r.qty_ordinata)||1,
    formato:     pick(r.formato, w.formato),
    regione:     reg,
    zona:        zon,
    nazione:     naz,
    prezzoCarta: pick(r.prezzo_carta, w.prezzoCarta),
    scontoRef:   pick(r.sconto_ref, ""),
    note_riga:   r.note_riga||"",
    note:        r.note_riga||""
  };
}

// UNICA fonte di verità per convertire una bozza Supabase in oggetto ordine.
// Tutti i consumer (render, modale, ricezione, stampa, email, duplica) devono
// passare da qui: mapping parziali duplicati erano la causa dei dati mancanti.
function _ordineFromBozzaSb(b){
  if(!b) return null;
  const o = {
    id: b.id,
    _sbTestataId: b.id,
    _isBozzaSb: true,
    fornitore: b.distributore || '',
    dataOrdine: b.data_ordine || today(),
    note: b.note || '',
    sconto: parseFloat(b.sconto) || 0,
    dataArrivo: b.data_arrivo || '',
    stato: 'attesa',
    referenze: (b.righe || []).map(_refFromRigaSb)
  };
  _riparaReferenzeOrdini([o]);
  return o;
}

// Risolve un id in un ordine completo: prima gli ordini locali, poi le bozze SB.
function _resolveOrdine(id){
  if(!id) return null;
  const local = (typeof orders!=="undefined" ? orders : []).find(o=>o.id===id);
  if(local){ _riparaReferenzeOrdini([local]); return local; }
  return _ordineFromBozzaSb((typeof _bozzeSb!=="undefined" ? _bozzeSb : []).find(b=>b.id===id));
}

// Promuove una bozza SB in ordine locale (idempotente): necessario per i flussi
// che mutano l'ordine (ricezione, data arrivo, stato invio).
function _promuoviBozzaSb(id){
  const esistente = orders.find(o=>o.id===id);
  if(esistente) return esistente;
  const b = _bozzeSb.find(x=>x.id===id);
  if(!b) return null;
  const o = _ordineFromBozzaSb(b);
  orders.push(o);
  _bozzeSb = _bozzeSb.filter(x=>x.id!==id);
  scheduleSave();
  // Allineamento con salvaOrdine: la testata remota va rimossa, altrimenti
  // resta orfana in stato 'bozza' e riappare su altri dispositivi.
  if(_sb) _sb.from('ordini_testata').delete().eq('id',id)
            .then(()=>{}, e=>console.warn('delete bozza promossa fallita:',e));
  return o;
}

function apriOrdineModal(idOrNull){
  const allFornitori=[...new Set([...wines.map(w=>w.distributore),...orders.map(o=>o.fornitore)].filter(Boolean))].sort();
  const allProduttori=[...new Set([...wines.map(w=>w.produttore),...orders.flatMap(o=>(o.referenze||[]).map(r=>r.produttore))].filter(Boolean))].sort();
  const allNomi=[...new Set(wines.map(w=>w.nome).filter(Boolean))].sort();

  // Cerca prima in orders locali, poi nelle bozze Supabase (_bozzeSb)
  const ordine = idOrNull ? _resolveOrdine(idOrNull) : null;
  ordineModalData={
    id: ordine?.id||null,
    dataOrdine: ordine?.dataOrdine||today(),
    fornitore: ordine?.fornitore||"",
    note: ordine?.note||"",
    sconto: parseFloat(ordine?.sconto)||0,
    categoria: _ordCat(ordine),
    referenze: ordine?.referenze ? ordine.referenze.map(r=>({...r})) : []
  };
  if(ordineModalData.referenze.length===0) ordineModalData.referenze.push(_newRef());

  document.getElementById("ordine-modal-title").textContent=idOrNull?"Modifica Ordine":"Nuovo Ordine";
  _renderOrdineModalBody(allFornitori, allProduttori, allNomi);
  document.getElementById("ordine-modal-backdrop").classList.remove("hidden");
}

function _newRef(produttore="",nomeVino="",annata="",tipologia="Rosso",prezzoAcq="",iva=22,qty=6,regione="",zona="",nazione="Italia",prezzoCarta="",formato="",wineId=""){
  return {id:uid(),wineId,produttore,nomeVino,annata,tipologia,prezzoAcq,iva,qty,regione,zona,nazione,prezzoCarta,formato,scontoRef:0};
}

function _renderOrdineModalBody(allFornitori, allProduttori, allNomi){
  const tipoOpts=_tipoOptsHtml("");
  const ivaOpts=IVA_OPTIONS.map(v=>`<option value="${v}">${v}%</option>`).join("");

  const allRegioni=[...new Set(wines.map(w=>w.regione).filter(Boolean))].sort();
  let refsHtml=ordineModalData.referenze.map((r,i)=>_refRowHtml(r,i,tipoOpts,ivaOpts,allProduttori,allNomi)).join("");

  document.getElementById("ordine-modal-body").innerHTML=`
    <datalist id="omd-forn-dl">${allFornitori.map(v=>`<option value="${h(v)}">`).join("")}</datalist>
    <datalist id="omd-prod-dl">${allProduttori.map(v=>`<option value="${h(v)}">`).join("")}</datalist>
    <datalist id="omd-wine-dl">${allNomi.map(v=>`<option value="${h(v)}">`).join("")}</datalist>
    <datalist id="omd-reg-dl">${allRegioni.map(v=>`<option value="${h(v)}">`).join("")}</datalist>
    <datalist id="omd-naz-dl">${_ordNazioni().map(v=>`<option value="${h(v)}">`).join("")}</datalist>
    ${_ordBarDatalists(_ordCat(ordineModalData))}
    <!-- Header ordine -->
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr 2fr;gap:12px;margin-bottom:20px">
      <div>
        <label class="form-label">Tipo ordine</label>
        <select id="omd-categoria" class="form-input" onchange="_setOrdineCategoria(this.value)">
          <option value="" ${_isBar(ordineModalData)?"":"selected"}>Vini</option>
          ${Object.entries(ORD_CAT).map(([k,c])=>`<option value="${k}" ${_ordCat(ordineModalData)===k?"selected":""}>${h(c.label)}</option>`).join("")}
        </select>
      </div>
      <div>
        <label class="form-label">Data Ordine</label>
        <input id="omd-data" type="date" class="form-input" value="${h(ordineModalData.dataOrdine)}">
      </div>
      <div>
        <label class="form-label">Fornitore *</label>
        <input id="omd-fornitore" class="form-input" list="omd-forn-dl" autocomplete="off" value="${h(ordineModalData.fornitore)}" placeholder="Scrivi o scegli…" oninput="_syncFornitoreToRefs(this.value)">
      </div>
      <div>
        <label class="form-label">Sconto Fornitore %</label>
        <div style="display:flex;align-items:center;gap:6px">
          <input id="omd-sconto" type="number" class="form-input" min="0" max="100" step="0.1" value="${ordineModalData.sconto||0}" placeholder="0" style="text-align:right" oninput="ordineModalData.sconto=parseFloat(this.value)||0;_updateOrdineModalTotale()">
          <span style="color:var(--txt3);font-size:13px;white-space:nowrap">%</span>
        </div>
      </div>
      <div>
        <label class="form-label">Note ordine</label>
        <input id="omd-note" class="form-input" value="${h(ordineModalData.note)}" placeholder="es. Ordine per settembre">
      </div>
    </div>
    <!-- Referenze -->
    <div class="modal-section-label">${ic("bottle")} Referenze dell'ordine</div>
    <style>.cm-ord-tbl{min-width:900px!important}.cm-ord-tbl td{overflow-wrap:normal!important;word-break:normal!important}.cm-ord-tbl tr.cm-grid-head td{letter-spacing:.03em}.cm-ord-tbl td>div[id^="ref-"]{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cm-ord-tbl .cm-carta-sug{background:none;border:none;color:#30D158;font-size:11px;cursor:pointer;padding:0;font-family:inherit;text-decoration:underline;text-underline-offset:2px}</style>
    <div class="cm-grid-wrap">
      <table class="cm-grid-tbl cm-ord-tbl">
${_ordGridHead(_ordCat(ordineModalData))}
        <tbody id="omd-refs-body">${refsHtml}</tbody>
      </table>
    </div>
    <button class="btn-outline btn-sm" style="margin-top:10px" onclick="_addRefRow()">+ Aggiungi referenza</button>
    <div id="omd-totale" style="margin-top:12px;text-align:right;font-size:12px;color:var(--txt2)"></div>`;
  _updateOrdineModalTotale();
  // Inizializza suggerimenti P.Carta per righe con prezzoAcq già valorizzato (es. ordine in modifica)
  if(!_isBar(ordineModalData)) ordineModalData.referenze.forEach(r=>{ if(r.prezzoAcq) _updateRefCartaSuggerita(r.id); });
}


// Intestazione griglia ordine: vino (storica) o colonne della categoria bar
function _ordGridHead(cat){
  if(!cat) return `        <colgroup>
          <col style="width:11%"><col style="width:12%"><col style="width:8.5%"><col style="width:6%">
          <col style="width:8%"><col style="width:7.5%"><col style="width:7%"><col style="width:7.5%">
          <col style="width:0">
          <col style="width:6.5%"><col style="width:6.5%">
          <col style="width:5%"><col style="width:5%"><col style="width:7%"><col style="width:2.5%">
        </colgroup>
        <thead>
          <tr class="cm-grid-head">
            <td>Produttore</td>
            <td>Nome Vino</td>
            <td>Vitigni</td>
            <td>Annata</td>
            <td>Tipologia</td>
            <td>Formato</td>
            <td>Nazione</td>
            <td>Regione</td>
            <td class="cm-col-hidden"></td>
            <td>P.Acq</td>
            <td>P.Carta</td>
            <td style="text-align:center">Qty</td>
            <td style="text-align:center;background:rgba(255,69,58,.04)">Sc.%</td>
            <td style="text-align:right;background:rgba(48,209,88,.04)">Tot. riga</td>
            <td></td>
          </tr>
        </thead>`;
  const C=ORD_COLS[cat], tail=[["P.Acq ex IVA",9],["Qty",6,"text-align:center"],["Sc.%",6,"text-align:center;background:rgba(255,69,58,.04)"],["Tot. riga",8,"text-align:right;background:rgba(48,209,88,.04)"],["",3]];
  return `<colgroup>${[...C.map(c=>c[2]),...tail.map(t=>t[1])].map(w=>`<col style="width:${w}%">`).join("")}</colgroup>
        <thead><tr class="cm-grid-head">${C.map(c=>`<td>${h(c[1])}</td>`).join("")}${tail.map(t=>`<td${t[2]?` style="${t[2]}"`:""}>${t[0]}</td>`).join("")}</tr></thead>
`;
}
// Datalist prodotti/produttori già ordinati nella categoria bar
function _ordBarDatalists(cat){
  const P=new Set(), N=new Set();
  if(cat) (orders||[]).forEach(o=>{ if(_ordCat(o)===cat) (o.referenze||[]).forEach(r=>{ if(r.produttore) P.add(r.produttore); if(r.nomeVino) N.add(r.nomeVino); }); });
  const dl=(id,S)=>`<datalist id="${id}">${[...S].sort((x,y)=>x.localeCompare(y,"it")).map(v=>`<option value="${h(v)}">`).join("")}</datalist>`;
  return dl("omd-barprod-dl",P)+dl("omd-barnome-dl",N);
}


// Celle prezzo/quantità/sconto/totale della riga bar (layout Osteria, senza P.Carta)
function _refTailHtml(r){
  const scontoRef = parseFloat(r.scontoRef)||0, scontoOrd = parseFloat(ordineModalData?.sconto)||0;
  const ivaIncl = r.prezzoAcq ? (parseFloat(r.prezzoAcq)*(1+(parseInt(r.iva)||22)/100)) : 0;
  const totRiga = ivaIncl*(parseInt(r.qty)||0), totRigaNetto = totRiga*(1-scontoRef/100)*(1-scontoOrd/100);
  const totRigaHtml = totRiga
    ? (scontoRef>=100 ? `<span style="color:#30D158;font-weight:600;font-size:12px">${ic("gift")} OMAGGIO</span>`
      : (scontoRef>0||scontoOrd>0) ? `<span style="color:var(--txt4);text-decoration:line-through;font-size:12px">${fmtRound(totRiga)}</span><br><span style="color:#30D158">${fmtRound(totRigaNetto)}</span>`
      : `<span style="color:var(--txt2)">${fmtRound(totRiga)}</span>`) : "—";
  const scBg = scontoRef>=100 ? "rgba(48,209,88,.12)" : scontoRef>0 ? "rgba(255,69,58,.06)" : "transparent";
  return `<td style="padding:5px 6px"><input type="number" class="form-input" style="font-size:12px;min-width:80px;width:100%" value="${r.prezzoAcq||''}" step="0.01" min="0" placeholder="0.00" onchange="_refChange('${r.id}','prezzoAcq',parseFloat(this.value)||0)" oninput="_refChange('${r.id}','prezzoAcq',parseFloat(this.value)||0);_updateOrdineModalTotale()"></td>
    <td style="padding:5px 6px"><input type="number" class="form-input" style="font-size:13px;text-align:center;min-width:52px;width:100%" inputmode="numeric" pattern="[0-9]*" onfocus="this.select()" value="${r.qty||6}" min="1" step="1" oninput="_refChange('${r.id}','qty',parseInt(this.value)||1);_updateOrdineModalTotale()"></td>
    <td style="padding:3px 4px;background:${scBg};border-left:1px solid rgba(255,69,58,.15)">
      <input type="number" class="form-input" id="ref-sc-${r.id}" style="font-size:12px;text-align:center;min-width:52px;width:100%;background:transparent;border-color:rgba(255,69,58,.2)" min="0" max="100" step="1" value="${scontoRef||''}" placeholder="0" oninput="_refChange('${r.id}','scontoRef',parseFloat(this.value)||0)" title="Sconto referenza % (100 = omaggio)">
      ${scontoRef>=100?`<div style="font-size:10px;color:#30D158;text-align:center;margin-top:1px">${ic("gift")}</div>`:scontoRef>0?`<div style="font-size:10px;color:#FF453A;text-align:center;margin-top:1px">−${scontoRef}%</div>`:''}
    </td>
    <td id="ref-tot-${r.id}" style="padding:5px 8px;text-align:right;font-size:12px;white-space:nowrap;background:rgba(48,209,88,.04);border-left:1px solid rgba(48,209,88,.12)">${totRigaHtml}</td>
    <td style="padding:5px 6px;text-align:right"><button onclick="_removeRefRow('${r.id}')" style="color:var(--txt4);font-size:13px;background:none;border:none;cursor:pointer" title="Rimuovi">${ic("x")}</button></td>`;
}
// Riga ordine Spirits / Birre / Sodati: solo i campi che servono alla categoria
function _refRowBarHtml(r,cat){
  const td=x=>`<td style="padding:5px 6px">${x}</td>`, st="font-size:12px;width:100%";
  const inp=(f,ph,extra="")=>`<input class="form-input" style="${st}" autocomplete="off" value="${h(r[f]??"")}" placeholder="${h(ph||"")}" ${extra} onchange="_refChange('${r.id}','${f}',this.value.trim())">`;
  const cells=ORD_COLS[cat].map(([f,,,ph])=>{
    if(f==="produttore") return td(`<input class="form-input" style="${st}" list="omd-barprod-dl" autocomplete="off" value="${h(r.produttore||"")}" placeholder="${h(ph)}" onchange="_refChange('${r.id}','produttore',this.value.trim());_refAutofillBar('${r.id}')">`);
    if(f==="nomeVino") return td(`<input class="form-input" style="${st}" list="omd-barnome-dl" autocomplete="off" value="${h(r.nomeVino||"")}" placeholder="${h(ph)}" onchange="_refChange('${r.id}','nomeVino',this.value.trim());_refAutofillBar('${r.id}')">`);
    if(f==="tipologia") return td(`<select class="form-input" style="${st}" onchange="_refChange('${r.id}','tipologia',this.value)">${_spTipoOptsHtml(r.tipologia)}</select>`);
    if(f==="formato") return td(`<select class="form-input" style="${st}" onchange="_refChange('${r.id}','formato',parseFloat(this.value)||${ORD_FMT_DEF[cat]})">${_ordFmtOptsHtml(cat,r.formato)}</select>`);
    if(f==="gradazione") return td(`<input type="number" class="form-input" style="${st};text-align:center" min="0" max="100" step="0.1" value="${r.gradazione||""}" placeholder="${ph}" onchange="_refChange('${r.id}','gradazione',parseFloat(String(this.value).replace(',','.'))||'')">`);
    if(f==="nazione") return td(inp("nazione",ph,`list="omd-naz-dl"`));
    return td(inp(f,ph));
  }).join("");
  return `<tr data-ref-id="${r.id}" style="border-top:1px solid var(--border)">${cells}
    ${_refTailHtml(r)}
  </tr>`;
}
// Autofill bar: riprende i campi vuoti dall'ultimo ordine della stessa categoria con lo stesso prodotto
function _refAutofillBar(refId){
  const cat=_ordCat(ordineModalData), r=ordineModalData?.referenze?.find(x=>x.id===refId);
  if(!cat||!r||!r.nomeVino) return;
  const lc=x=>String(x||"").toLowerCase().trim();
  let src=null, dt="";
  (orders||[]).forEach(o=>{ if(_ordCat(o)!==cat||o.id===ordineModalData.id) return;
    (o.referenze||[]).forEach(x=>{ if(lc(x.nomeVino)===lc(r.nomeVino) && (!lc(r.produttore)||lc(x.produttore)===lc(r.produttore)) && (o.dataOrdine||"")>=dt){ src=x; dt=o.dataOrdine||""; } }); });
  if(!src) return;
  const vuoto=v=>v===undefined||v===null||String(v).trim()==="", t=_refTouched(refId), fatti=[];
  ["produttore","eta","gradazione","nazione","prezzoAcq"].forEach(k=>{ if(vuoto(r[k])&&!vuoto(src[k])){ r[k]=src[k]; fatti.push(k); } });
  if(!t.has("tipologia")&&src.tipologia&&r.tipologia!==src.tipologia){ r.tipologia=src.tipologia; fatti.push("tipologia"); }
  if(!t.has("formato")&&src.formato&&parseFloat(r.formato)!==parseFloat(src.formato)){ r.formato=parseFloat(src.formato); fatti.push("formato"); }
  if(!t.has("iva")&&src.iva&&parseInt(r.iva)!==parseInt(src.iva)){ r.iva=parseInt(src.iva); fatti.push("IVA"); }
  if(!fatti.length) return;
  const tr=document.querySelector(`tr[data-ref-id="${refId}"]`);
  if(tr){ const campi=[...tr.querySelectorAll("input,select")], fi=campi.indexOf(document.activeElement);
    tr.outerHTML=_refRowBarHtml(r,cat);
    if(fi>=0){ const el=document.querySelector(`tr[data-ref-id="${refId}"]`)?.querySelectorAll("input,select")[fi]; if(el) el.focus(); } }
  _updateOrdineModalTotale();
  notify(`Dall'ultimo ordine: ${fatti.join(", ")}`,"info");
}


function _refRowHtml(r,i,tipoOpts,ivaOpts,allProduttori,allNomi){
  const _cat=_ordCat(ordineModalData);
  if(_cat) return _refRowBarHtml(r,_cat);
  const selTipo=_tipoOptsHtml(r.tipologia);
  const ivaIncl = r.prezzoAcq ? (parseFloat(r.prezzoAcq)*(1+(parseInt(r.iva)||22)/100)) : 0;
  const scontoRef = parseFloat(r.scontoRef)||0;
  const scontoOrd = parseFloat(ordineModalData?.sconto)||0;
  // Sconto cumulativo: prima sconto referenza, poi sconto ordine sul residuo
  const fattore = (1-scontoRef/100)*(1-scontoOrd/100);
  const totRiga = ivaIncl*(parseInt(r.qty)||0);
  const totRigaNetto = totRiga*fattore;
  const hasDiscount = scontoRef>0||scontoOrd>0;
  const isOmaggio = scontoRef>=100;
  const totRigaHtml = totRiga
    ? (isOmaggio
        ? `<span style="color:#30D158;font-weight:600;font-size:12px">${ic("gift")} OMAGGIO</span>`
        : hasDiscount
          ? `<span style="color:var(--txt4);text-decoration:line-through;font-size:12px">${fmtRound(totRiga)}</span><br><span style="color:#30D158">${fmtRound(totRigaNetto)}</span>`
          : `<span style="color:var(--txt2)">${fmtRound(totRiga)}</span>`)
    : "—";
  // Colore sfondo cella sconto referenza
  const scBg = scontoRef>=100 ? "rgba(48,209,88,.12)" : scontoRef>0 ? "rgba(255,69,58,.06)" : "transparent";
  return `<tr data-ref-id="${r.id}" style="border-top:1px solid var(--border)">
    <td style="padding:5px 6px"><input class="form-input" style="font-size:12px;min-width:110px;width:100%" list="omd-prod-dl" autocomplete="off" value="${h(r.produttore)}" placeholder="Produttore" onchange="_refChange('${r.id}','produttore',this.value);_refAutofillSafe('${r.id}')"></td>
    <td style="padding:5px 6px"><input class="form-input" style="font-size:12px;min-width:110px;width:100%" list="omd-wine-dl" autocomplete="off" value="${h(r.nomeVino)}" placeholder="Nome vino" onchange="_refChange('${r.id}','nomeVino',this.value);_showRefGiacenza('${r.id}',this.value);_refAutofillSafe('${r.id}')"><div id="ref-giac-${r.id}" style="font-size:11px;margin-top:2px"></div></td>
    <td style="padding:5px 6px"><input class="form-input" style="font-size:12px;min-width:80px;width:100%" data-ac-src="vitigni" data-ac-multi="1" autocomplete="off" value="${h(r.vitigni||'')}" placeholder="es. Nebbiolo" onchange="_refChange('${r.id}','vitigni',this.value.trim())"></td>
    <td style="padding:5px 6px"><input class="form-input" style="font-size:12px;text-align:center;min-width:52px;width:100%" value="${h(r.annata||'')}" placeholder="es. 2021" onchange="_refChange('${r.id}','annata',this.value.trim());_refAutofillSafe('${r.id}')"></td>
    <td style="padding:5px 6px"><select class="form-input" style="font-size:12px;min-width:80px;width:100%" data-prev="${h(r.tipologia)}" onchange="_addTipologiaInline(this,(v)=>_refChange('${r.id}','tipologia',v));if(this.value!=='__new__'){this.dataset.prev=this.value;_refChange('${r.id}','tipologia',this.value)}">${selTipo}</select></td>
    <td style="padding:5px 6px"><select class="form-input" style="font-size:12px;min-width:72px;width:100%" onchange="_refChange('${r.id}','formato',parseFloat(this.value)||0.75);_updateRefCartaSuggerita('${r.id}')">
      ${_formatoOptsHtml(r.formato)}
    </select></td>
    <td style="padding:5px 6px"><input class="form-input" style="font-size:12px;min-width:80px;width:100%" list="omd-naz-dl" autocomplete="off" value="${h(r.nazione||'')}" placeholder="es. Italia" onchange="_refChangeNazione('${r.id}',this.value.trim())"></td>
    <td style="padding:5px 6px"><input class="form-input" style="font-size:12px;min-width:90px;width:100%" list="omd-reg-dl-${r.id}" autocomplete="off" value="${h(r.regione||'')}" placeholder="es. Piemonte" onchange="_refChange('${r.id}','regione',this.value.trim())"><datalist id="omd-reg-dl-${r.id}">${_ordRegioniPer(r.nazione||'Italia').map(v=>`<option value="${h(v)}">`).join("")}</datalist></td>
    <td style="padding:0;width:0;overflow:hidden;max-width:0"><input class="form-input" style="font-size:12px;width:0;border:none;padding:0;background:none" value="${h(r.zona||'')}" onchange="_refChange('${r.id}','zona',this.value.trim())"></td>
    <td style="padding:5px 6px"><input type="number" class="form-input" style="font-size:12px;min-width:80px;width:100%" value="${r.prezzoAcq||''}" step="0.01" min="0" placeholder="0.00" onchange="_refChange('${r.id}','prezzoAcq',parseFloat(this.value)||0);_updateRefIvaIncl('${r.id}');_updateRefCartaSuggerita('${r.id}')" oninput="_refChange('${r.id}','prezzoAcq',parseFloat(this.value)||0);_updateRefIvaIncl('${r.id}');_updateRefCartaSuggerita('${r.id}');_updateOrdineModalTotale()"></td>
    <td style="padding:5px 6px"><input type="number" id="ref-carta-inp-${r.id}" class="form-input" style="font-size:12px;text-align:right;min-width:72px;width:100%" value="${r.prezzoCarta||''}" step="1" min="0" placeholder="0" oninput="this.dataset.auto=''" onchange="_refChange('${r.id}','prezzoCarta',parseFloat(this.value)||0)"><div id="ref-carta-hint-${r.id}" style="font-size:11px;margin-top:2px;white-space:nowrap"></div></td>
    <td style="padding:5px 6px"><input type="number" class="form-input" style="font-size:13px;text-align:center;min-width:52px;width:100%" inputmode="numeric" pattern="[0-9]*" onfocus="this.select()" value="${r.qty||6}" min="1" step="1" oninput="_refChange('${r.id}','qty',parseInt(this.value)||1);_updateOrdineModalTotale()"></td>
    <td style="padding:3px 4px;background:${scBg};border-left:1px solid rgba(255,69,58,.15)">
      <input type="number" class="form-input" id="ref-sc-${r.id}" style="font-size:12px;text-align:center;min-width:52px;width:100%;background:transparent;border-color:rgba(255,69,58,.2)" min="0" max="100" step="1" value="${scontoRef||''}" placeholder="0"
        oninput="_refChange('${r.id}','scontoRef',parseFloat(this.value)||0)"
        title="Sconto referenza % (100 = omaggio)">
      ${scontoRef>=100?`<div style="font-size:10px;color:#30D158;text-align:center;margin-top:1px">${ic("gift")}</div>`:scontoRef>0?`<div style="font-size:10px;color:#FF453A;text-align:center;margin-top:1px">−${scontoRef}%</div>`:''}
    </td>
    <td id="ref-tot-${r.id}" style="padding:5px 8px;text-align:right;font-size:12px;white-space:nowrap;background:rgba(48,209,88,.04);border-left:1px solid rgba(48,209,88,.12)">${totRigaHtml}</td>
    <td style="padding:5px 6px;text-align:right"><button onclick="_removeRefRow('${r.id}')" style="color:var(--txt4);font-size:13px;background:none;border:none;cursor:pointer" title="Rimuovi">${ic("x")}</button></td>
  </tr>`;
}


function _syncFornitoreToRefs(val){
  ordineModalData.fornitore=val;
}

function _refChange(refId,field,value){
  const r=ordineModalData.referenze.find(x=>x.id===refId);
  if(r){
    _refTouched(refId).add(field);
    r[field]=field==='vitigni'?value.split(",").map(v=>v.trim()).filter(Boolean).join(", "):value;
    // FIX FORMATO: se cambia il formato, il wineId assegnato (per nome) non è più valido
    if(field==='formato'){ r.wineId=""; _showRefGiacenza(refId, r.nomeVino); }
  }
  _updateOrdineModalTotale();
}

function _refChangeNazione(refId,val){
  _refChange(refId,'nazione',val);
  const dl=document.getElementById('omd-reg-dl-'+refId);
  if(dl) dl.innerHTML=_ordRegioniPer(val).map(x=>`<option value="${h(x)}">`).join("");
}

// Autofill SICURO da inventario (il vecchio _refAutofill fu rimosso perche' match
// parziali sovrascrivevano campi compilati a mano). Regole:
//  · match solo ESATTO sul nome (+ produttore se gia' scritto); se il nome esiste
//    presso piu' produttori e il produttore e' vuoto, non si tocca nulla;
//  · si riempiono SOLO i campi vuoti o lasciati al valore di default e mai toccati
//    (tipologia "Rosso", nazione "Italia", IVA 22, formato vuoto); l'annata no;
//  · a parita' di nome vince la scheda con la stessa annata, altrimenti la piu' recente.
const _refTouchedMap = new Map();
function _refTouched(id){ let s=_refTouchedMap.get(id); if(!s){ s=new Set(); _refTouchedMap.set(id,s); } return s; }
function _refAutofillSafe(refId){
  const r=ordineModalData?.referenze?.find(x=>x.id===refId);
  if(!r) return;
  const lc=x=>String(x||"").toLowerCase().trim();
  const nn=lc(r.nomeVino); if(!nn) return;
  let cand=(wines||[]).filter(w=>lc(w.nome)===nn && (!lc(r.produttore) || lc(w.produttore)===lc(r.produttore)));
  if(!cand.length) return;
  if(!lc(r.produttore) && new Set(cand.map(w=>lc(w.produttore))).size>1) return; // ambiguo
  const annN=w=>parseInt(w.annata)||0;
  const src=cand.find(w=>lc(r.annata) && lc(w.annata)===lc(r.annata))
    || cand.slice().sort((a,b)=>annN(b)-annN(a))[0];
  const touched=_refTouched(refId), vuoto=v=>v===undefined||v===null||String(v).trim()==="";
  const fatti=[];
  const put=(k,v,etichetta,cond)=>{ if(vuoto(v)) return; if(cond){ r[k]=v; fatti.push(etichetta); } };
  put("produttore", src.produttore, "produttore", vuoto(r.produttore));
  put("vitigni",    src.vitigni,    "vitigni",    vuoto(r.vitigni));
  put("regione",    src.regione,    "regione",    vuoto(r.regione));
  put("zona",       src.zona,       "zona",       vuoto(r.zona));
  put("nazione",    src.nazione,    "nazione",    (vuoto(r.nazione)||r.nazione==="Italia") && !touched.has("nazione") && r.nazione!==src.nazione);
  put("tipologia",  src.tipologia,  "tipologia",  (vuoto(r.tipologia)||r.tipologia==="Rosso") && !touched.has("tipologia") && r.tipologia!==src.tipologia);
  put("iva",        parseInt(src.iva)||"", "IVA", !touched.has("iva") && (parseInt(r.iva)||22)===22 && (parseInt(src.iva)||22)!==22);
  put("formato",    parseFloat(src.formato)||"", "formato", vuoto(r.formato));
  put("prezzoAcq",  parseFloat(src.prezzoAcq)||"", "prezzo acquisto", vuoto(r.prezzoAcq));
  put("prezzoCarta",parseFloat(src.prezzoCarta)||"", "prezzo carta", vuoto(r.prezzoCarta));
  if(!fatti.length) return;
  const tr=document.querySelector(`tr[data-ref-id="${refId}"]`);
  if(tr){
    const i=ordineModalData.referenze.indexOf(r);
    // Il change scatta uscendo dal campo: si ripristina il focus sul campo raggiunto.
    const campi=[...tr.querySelectorAll("input,select")], fi=campi.indexOf(document.activeElement);
    tr.outerHTML=_refRowHtml(r,i,"","",[],[]);
    if(fi>=0){ const nt=document.querySelector(`tr[data-ref-id="${refId}"]`); const el=nt&&nt.querySelectorAll("input,select")[fi]; if(el) el.focus(); }
    _showRefGiacenza(refId, r.nomeVino);
    try{ _updateRefCartaSuggerita(refId); }catch{}
  }
  _updateOrdineModalTotale();
  notify(`Da inventario (${src.nome}${src.annata?" "+src.annata:""}): ${fatti.join(", ")}`);
}

function _addRefRow(){
  const _rc=_ordCat(ordineModalData), _nr=_newRef();
  if(_rc){ _nr.tipologia=ORD_CAT[_rc].tipi[0]; _nr.formato=ORD_FMT_DEF[_rc]; _nr.nazione=ORD_COLS[_rc].some(c=>c[0]==="nazione")?"Italia":""; }
  ordineModalData.referenze.push(_nr);
  const allProd=[...new Set([...wines.map(w=>w.produttore),...orders.flatMap(o=>(o.referenze||[]).map(r=>r.produttore))].filter(Boolean))].sort();
  const allNomi=[...new Set(wines.map(w=>w.nome).filter(Boolean))].sort();
  const tbody=document.getElementById("omd-refs-body");
  if(tbody){
    const r=ordineModalData.referenze[ordineModalData.referenze.length-1];
    const i=ordineModalData.referenze.length-1;
    const tipoOpts=_tipoOptsHtml("");
    const ivaOpts=IVA_OPTIONS.map(v=>`<option value="${v}">${v}%</option>`).join("");
    const tr=document.createElement("tr");
    tr.outerHTML; // not used, just insert HTML
    tbody.insertAdjacentHTML("beforeend",_refRowHtml(r,i,tipoOpts,ivaOpts,allProd,allNomi));
    // update datalists
    const dl=document.getElementById("omd-prod-dl");
    if(dl) dl.innerHTML=allProd.map(v=>`<option value="${h(v)}">`).join("");
    const dlw=document.getElementById("omd-wine-dl");
    if(dlw) dlw.innerHTML=allNomi.map(v=>`<option value="${h(v)}">`).join("");
    const dlr=document.getElementById("omd-reg-dl");
    const allReg=[...new Set(wines.map(w=>w.regione).filter(Boolean))].sort();
    if(dlr) dlr.innerHTML=allReg.map(v=>`<option value="${h(v)}">`).join("");
  }
  _updateOrdineModalTotale();
}

function _updateRefIvaIncl(refId){
  const r=ordineModalData?.referenze.find(x=>x.id===refId);
  const el=document.getElementById(`ref-ivaincl-${refId}`);
  if(!r||!el) return;
  const v=(parseFloat(r.prezzoAcq)||0)*(1+(parseInt(r.iva)||22)/100);
  el.textContent=v?fmtRound(v):"—";
}

// P.Carta di default per una referenza d'ordine senza prezzo: prima il prezzo già in
// carta del vino collegato, altrimenti il suggerito dal ricarico. Usato da ordine e ricezione
// così i due modali mostrano sempre lo stesso valore.
function _refCartaDefault(r){
  const pc=parseFloat(r&&r.prezzoCarta)||0; if(pc) return pc;
  const w=r&&r.wineId?wines.find(x=>x.id===r.wineId):null;
  const wpc=w?parseFloat(w.prezzoCarta)||0:0; if(wpc) return wpc;
  return _calcPrezzoCartaSuggerito({prezzoAcq:parseFloat(r&&r.prezzoAcq)||0,iva:parseInt(r&&r.iva)||22,formato:parseFloat(r&&r.formato)||0.75})||"";
}

function _updateRefCartaSuggerita(refId){
  const r=ordineModalData?.referenze.find(x=>x.id===refId);
  const hint=document.getElementById(`ref-carta-hint-${refId}`);
  const inp=document.getElementById(`ref-carta-inp-${refId}`);
  if(!r||!hint) return;
  const p=parseFloat(r.prezzoAcq)||0;
  const auto=!!inp&&inp.dataset.auto==="1";
  if(!p){
    hint.textContent="";
    if(auto){ inp.value=""; _refChange(refId,'prezzoCarta',""); }
    return;
  }
  const pseudo={prezzoAcq:p, iva:parseInt(r.iva)||22, formato:parseFloat(r.formato)||0.75};
  const sug=_calcPrezzoCartaSuggerito(pseudo);
  const label=_getMoltLabel(pseudo);
  if(!sug){ hint.textContent=""; return; }
  const cur=inp?parseFloat(inp.value)||0:0;
  hint.innerHTML=(cur&&cur!==sug&&!auto)?`<button type="button" class="cm-carta-sug" title="Prezzo suggerito (${label})" onclick="_applyCartaSuggerita('${refId}',${sug})">sugg. €${sug}</button>`:"";
  // Pre-compila se vuoto, e continua ad aggiornare finché il valore è ancora quello automatico
  if(inp && (!inp.value || auto)){
    const w=r.wineId?wines.find(x=>x.id===r.wineId):null;
    const def=(!auto&&w&&parseFloat(w.prezzoCarta))||sug;
    inp.value=def;
    inp.dataset.auto="1";
    _refChange(refId,'prezzoCarta',def);
  }
}
function _applyCartaSuggerita(refId, val){
  const inp=document.getElementById(`ref-carta-inp-${refId}`);
  if(inp){ inp.value=val; inp.dataset.auto=''; inp.focus(); }
  _refChange(refId,'prezzoCarta',val);
  const hint=document.getElementById(`ref-carta-hint-${refId}`);
  if(hint) hint.innerHTML=`<span style="color:#30D158;font-size:11px">${ic("check")} applicato</span>`;
}

function _showRefGiacenza(refId, nomeVino){
  const el = document.getElementById("ref-giac-"+refId);
  if(!el) return;
  const ref = ordineModalData?.referenze?.find(r=>r.id===refId);
  // FIX FORMATO: cerca il vino con lo stesso nome E lo stesso formato della referenza
  const _fmt = String(parseFloat(ref?.formato)||0.75);
  const _p = String(ref?.produttore||"").toLowerCase().trim();
  const w = wines.find(x => x.nome.toLowerCase() === (nomeVino||"").toLowerCase().trim()
    && String(parseFloat(x.formato)||0.75) === _fmt
    && (!_p || String(x.produttore||"").toLowerCase().trim() === _p));
  if(!w){ el.textContent=""; return; }
  // T-B6: salva wineId nella referenza — T-B5 userà match stabile per id alla ricezione
  if(ref && !ref.wineId) ref.wineId = w.id;
  const g = parseInt(w.giacenza)||0;
  const color = g===0?"#FF453A":g<=3?"#fb923c":"#30D158";
  el.innerHTML = `<span style="color:${color}">${ic("hex")} ${g} bt in cantina</span>`;
}
function _removeRefRow(refId){
  if(ordineModalData.referenze.length<=1){notify("L'ordine deve avere almeno una referenza","err");return;}
  ordineModalData.referenze=ordineModalData.referenze.filter(r=>r.id!==refId);
  const row=document.querySelector(`tr[data-ref-id="${refId}"]`);
  if(row) row.remove();
  _updateOrdineModalTotale();
}

function _updateOrdineModalTotale(){
  const el=document.getElementById("omd-totale");
  if(!el) return;
  if(!ordineModalData?.referenze){el.textContent="";return;}
  const scontoOrd=parseFloat(ordineModalData.sconto)||0;
  let totQty=0,totLordo=0,totNetto=0;
  ordineModalData.referenze.forEach(r=>{
    const q=parseInt(r.qty)||0;
    const p=parseFloat(r.prezzoAcq)||0;
    const iva=(parseInt(r.iva)||22);
    const scontoRef=parseFloat(r.scontoRef)||0;
    const fattore=(1-scontoRef/100)*(1-scontoOrd/100);
    const rigaLorda=p*(1+iva/100)*q;
    const rigaNetta=rigaLorda*fattore;
    totQty+=q;
    totLordo+=rigaLorda;
    totNetto+=rigaNetta;
    // Aggiorna cella tot riga
    const rigaEl=document.getElementById(`ref-tot-${r.id}`);
    if(rigaEl){
      const isOmaggio=scontoRef>=100;
      const hasDiscount=scontoRef>0||scontoOrd>0;
      rigaEl.innerHTML = rigaLorda
        ? (isOmaggio
            ? `<span style="color:#30D158;font-weight:600;font-size:12px">${ic("gift")} OMAGGIO</span>`
            : hasDiscount
              ? `<span style="color:var(--txt4);text-decoration:line-through;font-size:12px">${fmtRound(rigaLorda)}</span><br><span style="color:#30D158">${fmtRound(rigaNetta)}</span>`
              : `<span style="color:var(--txt2)">${fmtRound(rigaLorda)}</span>`)
        : "—";
    }
    // Aggiorna mini-badge sotto input sconto referenza
    const scEl=document.getElementById(`ref-sc-${r.id}`);
    if(scEl){
      const badge=scEl.nextElementSibling;
      if(badge){
        badge.innerHTML=scontoRef>=100
          ?`<div style="font-size:10px;color:#30D158;text-align:center;margin-top:1px">${ic("gift")}</div>`
          :scontoRef>0
            ?`<div style="font-size:10px;color:#FF453A;text-align:center;margin-top:1px">−${scontoRef}%</div>`
            :'';
      }
    }
  });
  const importoSconto=totLordo-totNetto;
  const hasAnyDiscount=totLordo>totNetto;
  const scontoHtml=hasAnyDiscount
    ? ` <span style="color:#FF453A;margin:0 6px">− ${fmt(importoSconto)}</span><span style="color:var(--txt4)">→</span> <strong style="color:#30D158;font-size:13px;margin-left:6px">${fmt(totNetto)}</strong> netto`
    : '';
  el.innerHTML=`Lordo IVA incl.: <span style="color:var(--amber)">${fmt(totLordo)}</span>${scontoHtml} · <span style="color:var(--txt2)">${totQty} ${_isBar(ordineModalData)?"pezzi":"bottiglie"}</span>`;
}

function salvaOrdine(){
  // Read header from DOM
  const fornitore=(document.getElementById("omd-fornitore")?.value||"").trim();
  const dataOrdine=document.getElementById("omd-data")?.value||today();
  const note=(document.getElementById("omd-note")?.value||"").trim();
  if(!fornitore){notify("Inserisci il fornitore","err");return;}
  // Read refs from in-memory ordineModalData.referenze (kept in sync by _refChange)
  // instead of fragile positional DOM selectors.
  const refs=[];
  let ok=true;
  (ordineModalData?.referenze||[]).forEach(r=>{
    const nomeVino=(r.nomeVino||"").trim();
    if(!nomeVino){ok=false;return;}
    // FIX FORMATO: il wineId assegnato per nome deve rispettare anche il formato
    const _fmt=String(parseFloat(r.formato)||0.75);
    const wineId=_isBar(ordineModalData)?"":(r.wineId||(wines.find(w=>w.nome.toLowerCase()===nomeVino.toLowerCase()&&String(parseFloat(w.formato)||0.75)===_fmt)?.id||""));
    refs.push({
      id:r.id||uid(), wineId,
      produttore:(r.produttore||"").trim(),
      nomeVino,
      vitigni:_normVitigni(r.vitigni),
      annata:(r.annata||"").trim(),
      tipologia:r.tipologia||"Rosso",
      formato:parseFloat(r.formato)||0.75,
      regione:(r.regione||"").trim(),
      zona:(r.zona||"").trim(),
      nazione:(r.nazione||(_isBar(ordineModalData)?"":"Italia")).trim(),
      prezzoAcq:parseFloat(r.prezzoAcq)||0,
      iva:parseInt(r.iva)||22,
      prezzoCarta:parseFloat(r.prezzoCarta)||0,
      qty:parseInt(r.qty)||1,
      scontoRef:parseFloat(r.scontoRef)||0,
      ...(_isBar(ordineModalData)?{eta:(r.eta||"").trim(), gradazione:parseFloat(r.gradazione)||""}:{})
    });
  });
  if(!ok){notify(_isBar(ordineModalData)?"Inserisci il nome prodotto per tutte le referenze":"Inserisci il nome vino per tutte le referenze","err");return;}
  if(!refs.length){notify("Aggiungi almeno una referenza","err");return;}
  const categoria=_ordCat(ordineModalData);

  const _bozzaId = _bozzeSb.some(b=>b.id===ordineModalData.id) ? ordineModalData.id : null;
  if(ordineModalData.id){
    // Update existing
    const idx=orders.findIndex(o=>o.id===ordineModalData.id);
    if(idx>=0){
      orders[idx]={...orders[idx],categoria,fornitore,dataOrdine,note,sconto:parseFloat(document.getElementById("omd-sconto")?.value)||ordineModalData.sconto||0,referenze:refs};
    } else {
      // Bozza remota (_bozzeSb): promuovi a ordine normale in orders.
      // _sbTestataId mantiene il dedup in renderOrdini (riga ~2884) finché la
      // bozza Supabase non è cancellata; _bozzeSb viene ripulito subito.
      orders.push({id:ordineModalData.id,_sbTestataId:ordineModalData.id,categoria,fornitore,dataOrdine,note,sconto:parseFloat(document.getElementById("omd-sconto")?.value)||ordineModalData.sconto||0,referenze:refs,stato:"attesa"});
      _bozzeSb=_bozzeSb.filter(b=>b.id!==ordineModalData.id);
    }
  } else {
    orders.push({id:uid(),categoria,fornitore,dataOrdine,note,sconto:parseFloat(document.getElementById("omd-sconto")?.value)||ordineModalData.sconto||0,referenze:refs,stato:"attesa"});
  }
  scheduleSave();
  // PATCH: flush immediato per ordini — non aspettare il debounce da 400ms.
  // Il mutex _saveInFlight in _flushSave gestisce la concorrenza correttamente.
  clearTimeout(saveTimer);
  _flushSave();
  // Cancella la bozza Supabase (ordini_testata + righe via cascade) così non
  // riappare al prossimo _loadBozzeSb(). Fire-and-forget: l'ordine è già in cm_orders.
  if(_bozzaId && _sb){
    _sb.from('ordini_testata').delete().eq('id',_bozzaId)
      .then(()=>{}, e=>console.warn('delete bozza fallita:',e));
  }
  chiudiOrdineModal();
  notify("Ordine salvato");
  render();
}

function chiudiOrdineModal(e){
  if(e&&e.target!==document.getElementById("ordine-modal-backdrop")) return;
  document.getElementById("ordine-modal-backdrop").classList.add("hidden");
  ordineModalData=null;
}

// ── MODAL RICEZIONE SINGOLO ORDINE ───────────────────────────────────────────
function apriModalRicezione(ordineId){
  // Le bozze create da inventario vivono in _bozzeSb: vanno promosse a ordine
  // locale prima della ricezione, altrimenti il carico non è tracciabile.
  const ordine=orders.find(o=>o.id===ordineId)||_promuoviBozzaSb(ordineId);
  if(!ordine){notify("Ordine non trovato","err");return;}
  _riparaReferenzeOrdini([ordine]);
  const allFornitori=[...new Set([...wines.map(w=>w.distributore),...orders.map(o=>o.fornitore)].filter(Boolean))].sort();
  const allProduttori=[...new Set([...wines.map(w=>w.produttore),...orders.flatMap(o=>(o.referenze||[]).map(r=>r.produttore))].filter(Boolean))].sort();
  const allNomi=[...new Set(wines.map(w=>w.nome).filter(Boolean))].sort();

  // Pre-populate with existing arrival data if already confirmed
  ricezioneModalData={
    ordineId,
    dataArrivo: ordine.dataArrivo || today(),
    fattura: ordine.numeroFattura || ordine.fattura || "",
    righe: (ordine.referenze||[]).map(r=>({...r, qtyArr: r.qtyArr ?? r.qty, prezzoCarta: _refCartaDefault(r)}))
  };
  _renderRicezioneModalBody(ordine, allFornitori, allProduttori, allNomi);
  document.getElementById("ricezione-modal-backdrop").classList.remove("hidden");
}

function _renderRicezioneModalBody(ordine, allForn, allProd, allNomi){
  const tipoOpts=_tipoOptsHtml("");
  const ivaOpts=IVA_OPTIONS.map(v=>`<option value="${v}">${v}%</option>`).join("");

  const righeHtml=ricezioneModalData.righe.map(r=>_ricRowHtml(r)).join("");

  document.getElementById("ricezione-modal-body").innerHTML=`
    <datalist id="ric-prod-dl">${allProd.map(v=>`<option value="${h(v)}">`).join("")}</datalist>
    <datalist id="ric-wine-dl">${allNomi.map(v=>`<option value="${h(v)}">`).join("")}</datalist>
    <div style="background:rgba(var(--amber-rgb,255,159,10),.08);border:1px solid rgba(var(--amber3-rgb,180,83,9),.3);padding:10px 14px;margin-bottom:16px;font-size:12px">
      <span style="color:var(--amber3);font-weight:600">Fornitore:</span> <span style="color:var(--txt2)">${h(ordine.fornitore)}</span>${_spBadge(ordine)}${_isBar(ordine)?` <span style="color:var(--txt4)">— registrazione arrivo, nessun carico a magazzino</span>`:""}
      &nbsp;·&nbsp;<span style="color:var(--amber3);font-weight:600">Ordine del:</span> <span style="color:var(--txt2)">${h(ordine.dataOrdine)}</span>
      ${ordine.note?`&nbsp;·&nbsp;<span style="color:var(--txt4)">${h(ordine.note)}</span>`:""}
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:16px">
      <div><label class="form-label">Data Arrivo Effettiva</label>
        <input id="ric-data-input" type="date" class="form-input" value="${h(ricezioneModalData.dataArrivo||today())}" onchange="ricezioneModalData.dataArrivo=this.value"></div>
      <div><label class="form-label">Numero Fattura <span style="color:var(--txt4)">(opzionale)</span></label>
        <input id="ric-fattura-input" type="text" class="form-input" placeholder="Es. FT-2025-001" value="${h(ricezioneModalData.fattura||'')}" onchange="ricezioneModalData.fattura=this.value.trim()"></div>
    </div>
    <style>.cm-ric-tbl{min-width:0!important}.cm-ric-tbl td{overflow-wrap:normal!important;word-break:normal!important}.cm-ric-tbl tr.cm-grid-head td{letter-spacing:.03em}.cm-ric-tbl tbody td{height:44px}.cm-ric-tbl .cm-clamp{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.3}.cm-ric-tbl .cm-1l{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cm-ric-tbl td:nth-child(6)>*{display:inline-block;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;vertical-align:middle}</style>
    <div class="cm-grid-wrap">
      <table class="cm-grid-tbl cm-ric-tbl">
        <colgroup><col style="width:10.5%"><col style="width:12%"><col style="width:5%"><col style="width:5%"><col style="width:9.5%"><col style="width:9.5%"><col style="width:7%"><col style="width:8.5%"><col style="width:3.5%"><col style="width:6.5%"><col style="width:7%"><col style="width:6.5%"><col style="width:7%"><col style="width:2.5%"></colgroup>
        <thead><tr class="cm-grid-head">
          ${_isBar(ordine)?`<td>${h(ORD_COLS[_ordCat(ordine)][0][1])}</td>
          <td>${h(ORD_COLS[_ordCat(ordine)][1][1])}</td>
          <td style="text-align:center">% vol</td>
          <td style="text-align:center">Form.</td>
          <td>Età / Affin.</td>
          <td>Tipo</td>
          <td>Nazione</td>
          <td></td>`:`<td>Produttore</td>
          <td>Nome Vino</td>
          <td style="text-align:center;color:var(--amber)">Annata</td>
          <td style="text-align:center">Form.</td>
          <td>Vitigni</td>
          <td>Tipo</td>
          <td>Nazione</td>
          <td>Regione</td>`}
          <td style="text-align:center">Ord.</td>
          <td style="text-align:center;color:var(--amber)">Arr. ${ic("edit")}</td>
          <td>P.Acq ${ic("edit")}</td>
          <td>${_isBar(ordine)?"":`P.Carta ${ic("edit")}`}</td>
          <td style="text-align:right;background:rgba(48,209,88,.04)">Tot. riga</td>
          <td></td>
        </tr></thead>
        <tbody id="ric-righe-body">${righeHtml}</tbody>
      </table>
    </div>
    <button class="btn-outline btn-sm" style="margin-top:10px" onclick="_addRicezioneRow()">+ Referenza non prevista</button>
    <div id="ric-totale" style="margin-top:12px;text-align:right;font-size:12px;color:var(--txt2)"></div>`;
  _aggiornaRicTotale();
}

function _aggiornaRicTotale(){
  const el=document.getElementById("ric-totale");
  if(!el||!ricezioneModalData) return;
  const totQty=ricezioneModalData.righe.reduce((s,r)=>s+(parseInt(r.qtyArr)||0),0);
  const totVal=ricezioneModalData.righe.reduce((s,r)=>s+(parseFloat(r.prezzoAcq)||0)*(1+(parseInt(r.iva)||22)/100)*(parseInt(r.qtyArr)||0),0);
  el.innerHTML=`Totale arrivo: <span style="color:var(--amber)">${fmt(totVal)}</span> IVA incl. · <span style="color:var(--txt2)">${totQty} ${_isBar(orders.find(o=>o.id===ricezioneModalData.ordineId))?"pezzi":"bottiglie"}</span>`;
}

// Una sola fonte di verità per la riga di ricezione: le referenze non previste
// usano lo stesso layout a 10 colonne delle righe d'ordine (prima venivano
// inserite 6 celle in una tabella a 9 colonne ⇒ campi sotto le intestazioni
// sbagliate). I dati completi si inseriscono nella scheda, non in linea.
function _ricRowHtml(r){
  const ex=!!r._extra;
  const iva=parseInt(r.iva)||22;
  const ivaIncl=(parseFloat(r.prezzoAcq)||0)*(1+iva/100);
  const tot=ivaIncl*(parseInt(r.qtyArr)||0);
  const short=(parseInt(r.qtyArr)||0)<(parseInt(r.qty)||0) && !ex;
  const _rc=_ordCat(orders.find(o=>o.id===ricezioneModalData?.ordineId));
  return `
    <tr data-ric-id="${r.id}" style="border-top:1px solid var(--border)${ex?";background:rgba(var(--amber-rgb,255,159,10),.05)":""}">
      <td style="color:var(--txt3)" title="${h(r.produttore||'')}"><div class="cm-clamp">${h(r.produttore||'—')}</div></td>
      <td title="${h(r.nomeVino||'')}"><div class="cm-clamp">${h(r.nomeVino||'—')}${ex?` <span style="font-size:11px;color:var(--amber3);letter-spacing:.1em">NON PREVISTA</span>`:""}</div></td>
      ${_rc?`<td style="color:var(--txt3);text-align:center">${r.gradazione?h(String(r.gradazione).replace(".",","))+"%":"—"}</td>
      <td style="color:var(--txt3);text-align:center;white-space:nowrap">${h(_ordFmtLabel(_rc,r.formato))}</td>
      <td style="color:var(--txt3)">${h(r.eta||'—')}</td>
      <td style="color:var(--txt3)">${h(r.tipologia||'—')}</td>
      <td style="color:var(--txt3)">${h(r.nazione||'—')}</td>
      <td></td>`:`<td style="color:var(--amber);text-align:center;white-space:nowrap">${r.annata?h(r.annata):'<span style="color:var(--txt4)">N.V.</span>'}</td>
      <td style="color:var(--txt3);text-align:center;white-space:nowrap">${parseFloat(r.formato)||0.75}L</td>
      <td style="color:var(--txt3)" title="${h(r.vitigni||'')}"><div class="cm-clamp">${h(r.vitigni||'—')}</div></td>
      <td title="${h(r.tipologia||'')}">${badge(r.tipologia)}</td>
      <td style="color:var(--txt3)" title="${h(r.nazione||'')}"><div class="cm-1l">${h(r.nazione||'—')}</div></td>
      <td style="color:var(--txt3)" title="${h(r.regione||'')}"><div class="cm-1l">${h(r.regione||'—')}</div></td>`}
      <td style="color:var(--txt2);text-align:center">${ex?'<span style="color:var(--txt4)">—</span>':r.qty}</td>
      <td>
        <input type="number" class="form-input${short?" cm-ric-short":""}" style="text-align:center" inputmode="numeric" pattern="[0-9]*" onfocus="this.select()" value="${r.qtyArr}" min="0" step="1"
          oninput="_ricRefChange('${r.id}','qtyArr',parseInt(this.value)||0);_ricRowRecalc('${r.id}')">
      </td>
      <td>
        <input type="number" class="form-input" style="text-align:right" value="${r.prezzoAcq||''}" step="0.01" min="0" placeholder="0.00"
          oninput="_ricRefChange('${r.id}','prezzoAcq',parseFloat(this.value)||0);_ricRowRecalc('${r.id}')">
      </td>
      <td>${_rc?"":`
        <input type="number" class="form-input" style="text-align:right" value="${r.prezzoCarta||''}" step="1" min="0" placeholder="0"
          oninput="_ricRefChange('${r.id}','prezzoCarta',parseFloat(this.value)||0)">`}
      </td>
      <td id="ric-tot-${r.id}" style="text-align:right;white-space:nowrap;background:rgba(48,209,88,.04)">${tot?fmtRound(tot):"—"}</td>
      <td style="text-align:right;white-space:nowrap">${ex?`<button class="btn-outline btn-sm" style="padding:2px 5px;font-size:12px" onclick="_addRicezioneRow('${r.id}')" title="Modifica scheda">${ic("edit")}</button> <button style="color:var(--txt4);font-size:13px;background:none;border:none;cursor:pointer" onclick="_ricRemoveRow('${r.id}')" title="Rimuovi">${ic("x")}</button>`:""}</td>
    </tr>`;
}

// Ricalcolo chirurgico della singola riga di ricezione (IVA incl., totale riga,
// evidenza quantita' mancante) senza rigenerare l'intera tabella: evita la
// perdita di focus mentre si digitano le quantita' arrivate.
function _ricRowRecalc(id){
  const r=ricezioneModalData?.righe.find(x=>x.id===id);
  if(!r) return;
  const ivaIncl=(parseFloat(r.prezzoAcq)||0)*(1+(parseInt(r.iva)||22)/100);
  const tot=ivaIncl*(parseInt(r.qtyArr)||0);
  const a=document.getElementById(`ric-ivaincl-${id}`);
  if(a) a.textContent=ivaIncl?fmtRound(ivaIncl):"—";
  const b=document.getElementById(`ric-tot-${id}`);
  if(b) b.textContent=tot?fmtRound(tot):"—";
  const row=document.querySelector(`tr[data-ric-id="${id}"]`);
  const inp=row?row.querySelector('td:nth-child(10) input'):null;
  if(inp) inp.classList.toggle("cm-ric-short", !r._extra && (parseInt(r.qtyArr)||0)<(parseInt(r.qty)||0));
  _aggiornaRicTotale();
}

function _ricRenderRighe(){
  const tbody=document.getElementById("ric-righe-body");
  if(tbody) tbody.innerHTML=ricezioneModalData.righe.map(r=>_ricRowHtml(r)).join("");
  _aggiornaRicTotale();
}
function _ricRemoveRow(id){
  if(!ricezioneModalData) return;
  ricezioneModalData.righe=ricezioneModalData.righe.filter(r=>r.id!==id);
  _ricRenderRighe();
}

// Scheda referenza non prevista: stessi campi della composizione ordine, così il
// vino creato in inventario nasce completo (annata, formato, vitigni, origine,
// IVA, prezzo di carta) invece di ereditare i default.
function _addRicezioneRow(editId){
  if(!ricezioneModalData) return;
  // Ordini bar: scheda breve (bar.js), non la scheda vino
  if(typeof _ricAddBarRow==="function" && _isBar(orders.find(x=>x.id===ricezioneModalData.ordineId))) return _ricAddBarRow(editId);
  const r=editId?ricezioneModalData.righe.find(x=>x.id===editId):null;
  const d=r||{id:"",produttore:"",nomeVino:"",annata:"",formato:0.75,vitigni:"",tipologia:"",
    nazione:"Italia",regione:"",zona:"",prezzoAcq:"",iva:22,prezzoCarta:"",qtyArr:6};
  const allProd=[...new Set(wines.map(w=>w.produttore).filter(Boolean))].sort();
  const allNomi=[...new Set(wines.map(w=>w.nome).filter(Boolean))].sort();
  const allNaz=[...new Set(wines.map(w=>w.nazione).filter(Boolean))].sort();
  const ivaOpts=IVA_OPTIONS.map(v=>`<option value="${v}"${(parseInt(d.iva)||22)===v?" selected":""}>${v}%</option>`).join("");
  document.getElementById("ric-newref-backdrop")?.remove();
  const bd=document.createElement("div");
  bd.id="ric-newref-backdrop"; bd.className="modal-backdrop";
  bd.style.cssText="position:fixed;inset:0;background:rgba(0,0,0,.7);backdrop-filter:blur(6px);z-index:46;display:flex;align-items:center;justify-content:center;padding:16px";
  bd.innerHTML=`
    <div class="modal" style="max-width:720px;width:100%" onclick="event.stopPropagation()">
      <div class="modal-header"><h2>${r?ic("edit")+" Modifica referenza non prevista":ic("plus")+" Referenza non prevista"}</h2>
        <button style="font-size:18px;color:var(--txt3)" onclick="_ricNewRefChiudi()">${ic("x")}</button></div>
      <div class="modal-body">
        <div style="font-size:12px;color:var(--txt3);margin-bottom:14px">Compila la scheda come in composizione ordine: questi dati creano la referenza in inventario.</div>
        <datalist id="ricnr-prod-dl">${allProd.map(v=>`<option value="${h(v)}">`).join("")}</datalist>
        <datalist id="ricnr-wine-dl">${allNomi.map(v=>`<option value="${h(v)}">`).join("")}</datalist>
        <datalist id="ricnr-naz-dl">${allNaz.map(v=>`<option value="${h(v)}">`).join("")}</datalist>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
          <div><label class="form-label">Nome vino *</label>
            <input id="ricnr-nome" class="form-input" list="ricnr-wine-dl" autocomplete="off" value="${h(d.nomeVino)}" placeholder="es. Barolo Cannubi"></div>
          <div><label class="form-label">Produttore</label>
            <input id="ricnr-prod" class="form-input" list="ricnr-prod-dl" autocomplete="off" value="${h(d.produttore)}" placeholder="es. Sandrone"></div>
          <div><label class="form-label">Annata</label>
            <input id="ricnr-annata" class="form-input" value="${h(d.annata)}" placeholder="es. 2021 (vuoto = N.V.)"></div>
          <div><label class="form-label">Formato</label>
            <select id="ricnr-formato" class="form-input">${_formatoOptsHtml(d.formato)}</select></div>
          <div><label class="form-label">Vitigni</label>
            <input id="ricnr-vitigni" class="form-input" data-ac-src="vitigni" data-ac-multi="1" autocomplete="off" value="${h(d.vitigni)}" placeholder="es. Nebbiolo, Barbera"></div>
          <div><label class="form-label">Tipologia</label>
            <select id="ricnr-tipologia" class="form-input" data-prev="${h(d.tipologia)}" onchange="_addTipologiaInline(this)">${_tipoOptsHtml(d.tipologia)}</select></div>
          <div><label class="form-label">Nazione</label>
            <input id="ricnr-nazione" class="form-input" list="ricnr-naz-dl" autocomplete="off" value="${h(d.nazione)}" placeholder="es. Italia" oninput="_ricNewRefSyncRegioni(this.value)"></div>
          <div><label class="form-label">Regione</label>
            <input id="ricnr-regione" class="form-input" list="ricnr-reg-dl" autocomplete="off" value="${h(d.regione)}" placeholder="es. Piemonte">
            <datalist id="ricnr-reg-dl">${_ordRegioniPer(d.nazione||"Italia").map(v=>`<option value="${h(v)}">`).join("")}</datalist></div>
          <div><label class="form-label">Zona <span style="color:var(--txt4)">(opzionale)</span></label>
            <input id="ricnr-zona" class="form-input" value="${h(d.zona)}" placeholder="es. Langhe"></div>
          <div><label class="form-label">Bottiglie arrivate *</label>
            <input id="ricnr-qty" type="number" class="form-input" min="1" step="1" inputmode="numeric" onfocus="this.select()" value="${parseInt(d.qtyArr)||6}"></div>
          <div><label class="form-label">Prezzo acquisto (IVA escl.)</label>
            <input id="ricnr-pacq" type="number" class="form-input" step="0.01" min="0" value="${d.prezzoAcq||''}" placeholder="0.00" oninput="_ricNewCartaHint()"></div>
          <div><label class="form-label">IVA</label>
            <select id="ricnr-iva" class="form-input" onchange="_ricNewCartaHint()">${ivaOpts}</select></div>
          <div style="grid-column:span 2">
            <div id="ricnr-carta-hint" style="display:none;align-items:center;gap:8px;padding:5px 8px;background:rgba(var(--amber-rgb,255,159,10),.08);border:1px solid rgba(var(--amber-rgb,255,159,10),.12);font-size:12px;color:var(--txt3)"></div>
          </div>
          <div><label class="form-label">Prezzo di carta <span style="color:var(--txt4)">(opzionale)</span></label>
            <input id="ricnr-pcarta" type="number" class="form-input" step="1" min="0" value="${d.prezzoCarta||''}" placeholder="0"></div>
        </div>
      </div>
      <div class="modal-footer" style="display:flex;justify-content:flex-end;gap:8px">
        <button class="btn-outline" onclick="_ricNewRefChiudi()">Annulla</button>
        <button class="btn-primary" onclick="_ricNewRefSalva('${r?r.id:""}')">${r?"Salva modifiche":"Aggiungi alla ricezione"}</button>
      </div>
    </div>`;
  document.body.appendChild(bd);
  document.getElementById("ricnr-nome")?.focus();
}
function _ricNewRefChiudi(){ document.getElementById("ric-newref-backdrop")?.remove(); }
function _ricNewCartaHint(){
  const box=document.getElementById("ricnr-carta-hint");
  if(!box) return;
  const v=id=>(document.getElementById(id)?.value||"").trim();
  const base={prezzoAcq:parseFloat(v("ricnr-pacq"))||0,iva:parseInt(v("ricnr-iva"))||22,
    nome:v("ricnr-nome"),formato:parseFloat(v("ricnr-formato"))||0.75};
  const sug=_calcPrezzoCartaSuggerito(base);
  if(!sug){ box.style.display="none"; return; }
  box.style.display="flex";
  box.innerHTML=_movCartaHintHtml(sug,_getMoltLabel(base),`_ricApplyCartaSuggerita(${sug})`);
}
function _ricApplyCartaSuggerita(val){
  const inp=document.getElementById("ricnr-pcarta");
  if(inp) inp.value=String(val);
}
function _ricNewRefSyncRegioni(naz){
  const dl=document.getElementById("ricnr-reg-dl");
  if(dl) dl.innerHTML=_ordRegioniPer(naz||"Italia").map(v=>`<option value="${h(v)}">`).join("");
}
function _ricNewRefSalva(editId){
  if(!ricezioneModalData) return;
  const val=id=>(document.getElementById(id)?.value||"").trim();
  const nomeVino=val("ricnr-nome");
  if(!nomeVino){ notify("Il nome del vino è obbligatorio","err"); document.getElementById("ricnr-nome")?.focus(); return; }
  const qtyArr=parseInt(val("ricnr-qty"))||0;
  if(qtyArr<=0){ notify("Indica quante bottiglie sono arrivate","err"); document.getElementById("ricnr-qty")?.focus(); return; }
  const nazione=inferPaese(val("ricnr-nazione"),val("ricnr-regione"),val("ricnr-zona"))||val("ricnr-nazione")||"Italia";
  const dati={produttore:val("ricnr-prod"),nomeVino,annata:val("ricnr-annata"),
    formato:parseFloat(val("ricnr-formato"))||0.75,vitigni:_normVitigni(val("ricnr-vitigni")),
    tipologia:val("ricnr-tipologia")||"Rosso",nazione,regione:val("ricnr-regione"),zona:val("ricnr-zona"),
    prezzoAcq:parseFloat(val("ricnr-pacq"))||0,iva:parseInt(val("ricnr-iva"))||22,
    prezzoCarta:parseFloat(val("ricnr-pcarta"))||0,qty:0,qtyArr,_extra:true};
  const ex=editId?ricezioneModalData.righe.find(x=>x.id===editId):null;
  if(ex) Object.assign(ex,dati);
  else ricezioneModalData.righe.push({id:uid(),...dati});
  _ricNewRefChiudi();
  _ricRenderRighe();
  notify(ex?`Referenza aggiornata: ${nomeVino}`:`${nomeVino} aggiunta alla ricezione (${qtyArr}bt)`);
}

function _ricRefChange(refId,field,value){
  const r=ricezioneModalData.righe.find(x=>x.id===refId);
  if(r) r[field]=value;
}

// _ricRefAutofill rimosso insieme a _refAutofill.

function confermaRicezioneOrdine(){
  if(!ricezioneModalData){notify("Errore: dati ricezione mancanti","err");return;}
  const dataArrivo=document.getElementById("ric-data-input")?.value||today();
  const fattura=(document.getElementById("ric-fattura-input")?.value||"").trim();
  ricezioneModalData.dataArrivo=dataArrivo;
  ricezioneModalData.fattura=fattura;

  const daProcessare=ricezioneModalData.righe.filter(r=>(parseInt(r.qtyArr)||0)>0);
  if(!daProcessare.length){notify("Nessuna bottiglia da caricare","err");return;}

  // Spirits & Amari: si registra l'arrivo sull'ordine, nessun movimento/scheda.
  const _ordSp=orders.find(o=>o.id===ricezioneModalData.ordineId);
  if(_isBar(_ordSp)){
    ricezioneModalData.righe.forEach(r=>{
      const ref=(_ordSp.referenze||[]).find(x=>x.id===r.id);
      if(ref) ref.qtyArr=parseInt(r.qtyArr)||0;
      else if(r._extra&&(parseInt(r.qtyArr)||0)>0) _ordSp.referenze.push({...r});
    });
    _ordSp.stato="caricato"; _ordSp.dataArrivo=dataArrivo; _ordSp.dataCarico=today();
    if(fattura) _ordSp.numeroFattura=fattura;
    scheduleSave(); clearTimeout(saveTimer); _flushSave();
    chiudiRicezioneModal();
    notify(`Ordine ${ORD_CAT[_ordCat(_ordSp)].label} registrato (${daProcessare.length} referenze, fuori magazzino)`);
    render();
    return;
  }

  // Eccedenze: il fornitore manda spesso qualche bottiglia in piu' per compensare
  // referenze mancanti. NON e' un errore bloccante — si carica quel che e'
  // arrivato davvero e si avvisa, cosi' la differenza resta visibile.
  const _ecced=daProcessare.filter(r=>!r._extra && (parseInt(r.qtyArr)||0)>(parseInt(r.qty)||0))
    .map(r=>`${r.nomeVino} +${(parseInt(r.qtyArr)||0)-(parseInt(r.qty)||0)}`);
  if(_ecced.length){
    notify(`Ricevute in eccedenza rispetto all'ordine: ${_ecced.slice(0,3).join(" · ")}${_ecced.length>3?` · +altre ${_ecced.length-3}`:""}`,"info");
  }

  daProcessare.forEach(r=>{
    // T-B4: prefer stable wineId stored at order creation; fall back to name-match for legacy orders
    // T-B5: fallback a 3 livelli — evita match sbagliato su stesso nome ma annata/produttore diversi
    // FIX FORMATO: il match deve considerare anche il formato bottiglia — una magnum (1.5)
    // NON deve matchare la voce 0.75 dello stesso vino. Default formato: 0.75.
    const rFmt=String(parseFloat(r.formato)||0.75);
    const sameFmt=w=>String(parseFloat(w.formato)||0.75)===rFmt;
    const sameAnnata=w=>(w.annata||"").toLowerCase().trim()===(r.annata||"").toLowerCase().trim();

    _dbg(`[Ricezione] matching "${r.nomeVino}" annata="${r.annata||'NV'}" prod="${r.produttore||''}" fmt=${rFmt} wineId="${r.wineId||'—'}"`);

    // Prima cerca per wineId — ma valida ANCHE annata e formato per evitare di caricare
    // su un vino omonimo di annata diversa (es. ordine Syrah 2023 con wineId che punta a Syrah 2021)
    let existingIdx = r.wineId ? wines.findIndex(w=>w.id===r.wineId&&sameFmt(w)&&sameAnnata(w)) : -1;

    // Se wineId c'è ma annata/formato non combaciano, tenta comunque il match per id ignorando annata
    // SOLO se la referenza non ha annata (NV): in quel caso il wineId è affidabile
    if(existingIdx<0 && r.wineId && !(r.annata||"").trim()){
      existingIdx=wines.findIndex(w=>w.id===r.wineId&&sameFmt(w));
    }

    if(existingIdx < 0){
      const nn=r.nomeVino.toLowerCase(), rp=(r.produttore||"").toLowerCase(), ra=(r.annata||"").toLowerCase().trim();
      // Match nome+produttore+annata (caso principale con annata)
      if(rp&&ra) existingIdx=wines.findIndex(w=>w.nome.toLowerCase()===nn&&(w.produttore||"").toLowerCase()===rp&&(w.annata||"").toLowerCase().trim()===ra&&sameFmt(w));
      // fallback nome+produttore SOLO se la referenza è NV e il vino in inventario è NV
      if(existingIdx<0&&rp&&!ra) existingIdx=wines.findIndex(w=>w.nome.toLowerCase()===nn&&(w.produttore||"").toLowerCase()===rp&&!(w.annata||"").trim()&&sameFmt(w));
      // ultimo fallback nome solo se né produttore né annata specificati
      if(existingIdx<0&&!rp&&!ra) existingIdx=wines.findIndex(w=>w.nome.toLowerCase()===nn&&sameFmt(w));
    }
    let wine = existingIdx >= 0 ? wines[existingIdx] : null;

    const ordine=orders.find(o=>o.id===ricezioneModalData.ordineId);
    const fornitureName = ordine?.fornitore||"";

    if(!wine){
      // Nessun match trovato — crea nuovo vino in inventario
      // Log visibile: avvisa l'utente che è stato creato un nuovo vino (non aggiornato uno esistente)
      console.warn(`[Ricezione] Nessun match per "${r.nomeVino}" ${r.annata||'NV'} (wineId=${r.wineId||'—'}, fmt=${rFmt}) — creato come nuovo vino`);
      notify(`Nuovo vino creato: ${r.nomeVino}${r.annata?' '+r.annata:''}`, "info");
      const newWine = {id:uid(),nome:r.nomeVino,produttore:r.produttore||"",distributore:fornitureName,
        annata:r.annata||"",vitigni:r.vitigni||"",tipologia:r.tipologia||"Bianco",regione:r.regione||"",nazione:r.nazione||"Italia",zona:r.zona||"",
        formato:parseFloat(r.formato)||0.75,
        prezzoAcq:r.prezzoAcq||0,iva:r.iva||22,prezzoCarta:r.prezzoCarta||0,giacenza:0,lots:[],sku:_nextSku()};
      wines = [...wines, newWine];
      wine = wines[wines.length - 1];
    }

    const pAcq=parseFloat(r.prezzoAcq)||parseFloat(wine.prezzoAcq)||0;
    const qtyArr=parseInt(r.qtyArr)||0;
    const newLot={id:uid(),data:dataArrivo,fattura,fornitore:fornitureName||wine.distributore||"",
      prezzoAcq:pAcq,iva:r.iva||wine.iva||22,qtyCaricata:qtyArr,qtyRimanente:qtyArr};

    // Traccia variazione prezzi sull'oggetto corrente (non muta)
    const trackedRic=_trackPriceChange(wine, pAcq, null, 'ricezione_ordine');

    // Aggiornamento immutabile del vino nell'array globale
    // FIX FORNITORE: aggiorna distributore se il vino non ce l'ha già
    const updatedWine = {
      ...trackedRic,
      distributore: wine.distributore || fornitureName,
      giacenza: (parseInt(wine.giacenza)||0) + qtyArr,
      prezzoAcq: pAcq,
      lots: [...(wine.lots||[]), newLot],
    };
    wines = wines.map(w => w.id === updatedWine.id ? updatedWine : w);
    // Aggiorna riferimento locale per le operazioni successive (ordine, referenze)
    wine = updatedWine;

    movements.unshift({id:uid(),wineId:wine.id,wineName:wine.nome,produttore:wine.produttore,nazione:wine.nazione||"",
      tipo:"carico",qty:qtyArr,data:dataArrivo,fattura,prezzoAcqLotto:pAcq,
      origine:"ordine",ordineId:ordine?.id||ricezioneModalData.ordineId||"",
      fornitore:fornitureName,note:"Da ordine "+ordine?.dataOrdine,ts:Date.now()});

    // Aggiorna qtyArr sulla referenza nell'ordine (oggetto ordine, mutazione locale accettabile)
    const refInOrd=(ordine?.referenze||[]).find(x=>x.id===r.id);
    if(refInOrd) refInOrd.qtyArr=qtyArr;
    if(r._extra&&ordine) ordine.referenze.push({...r});
  });
  const ordine=orders.find(o=>o.id===ricezioneModalData.ordineId);
  if(ordine){
    ordine.stato="caricato";
    ordine.dataArrivo=dataArrivo;
    ordine.dataCarico=today();
    if(fattura) ordine.numeroFattura=fattura;
  }
  scheduleSave();
  // PATCH: flush immediato — ricezione ordine è irreversibile
  clearTimeout(saveTimer);
  _flushSave();
  chiudiRicezioneModal();
  notify(`${daProcessare.length} referenze caricate in magazzino!`);
  render();
}

function chiudiRicezioneModal(e){
  if(e&&e.target!==document.getElementById("ricezione-modal-backdrop")) return;
  document.getElementById("ricezione-modal-backdrop").classList.add("hidden");
  ricezioneModalData=null;
}

// ── MODAL RICEZIONE MULTIPLA (globale) ───────────────────────────────────────
function apriModalRicezioneGlobale(){
  const selezionati=orders.filter(o=>{
    const cb=document.querySelector(`.ord-check[data-id="${o.id}"]`);
    return cb&&cb.checked&&o.stato!=="caricato";
  });
  if(!selezionati.length){notify("Seleziona almeno un ordine dalla lista","err");return;}
  const prev=document.getElementById("ric-glob-preview");
  if(prev){
    prev.innerHTML=selezionati.map(o=>{
      const ref=o.referenze||[];
      const totQty=ref.reduce((s,r)=>s+(parseInt(r.qty)||0),0);
      return `<div style="padding:8px 0;border-bottom:1px solid var(--border)">
        <div style="font-weight:600;color:var(--txt2);margin-bottom:4px">${h(o.fornitore)} <span style="color:var(--txt4);font-weight:400;font-size:12px">(${h(o.dataOrdine)})</span></div>
        ${ref.map(r=>`<div style="padding:2px 8px;font-size:12px;display:flex;justify-content:space-between"><span>${h(r.nomeVino)}${r.annata?` <span style="color:var(--amber)">${h(r.annata)}</span>`:''}</span><span style="color:var(--txt3)">× ${r.qty} bt.</span></div>`).join("")}
        <div style="font-size:12px;color:var(--amber);text-align:right;margin-top:2px">${totQty} bottiglie totali</div>
      </div>`;}).join("");
  }
  document.getElementById("ric-glob-data").value=today();
  document.getElementById("ricezione-globale-backdrop").classList.remove("hidden");
}

function chiudiRicezioneGlobale(e){
  if(e&&e.target!==document.getElementById("ricezione-globale-backdrop")) return;
  document.getElementById("ricezione-globale-backdrop").classList.add("hidden");
}

function confermaRicezioneGlobale(){
  if(!_syncGate("Conferma ricezione ordine")) return;
  const dataArrivo=document.getElementById("ric-glob-data").value||today();
  const fattura=(document.getElementById("ric-glob-fattura").value||"").trim();
  const selezionati=orders.filter(o=>{
    const cb=document.querySelector(`.ord-check[data-id="${o.id}"]`);
    return cb&&cb.checked&&o.stato!=="caricato";
  });
  if(!selezionati.length){notify("Nessun ordine selezionato","err");return;}
  let totRef=0;
  const newMovsGlob=[];
  selezionati.forEach(ordine=>{
    if(_isBar(ordine)){
      (ordine.referenze||[]).forEach(r=>{ if(r.qtyArr==null) r.qtyArr=parseInt(r.qty)||0; });
    } else
    (ordine.referenze||[]).forEach(r=>{
      const qty=parseInt(r.qty)||0;
      if(!qty) return;

      // T-B4: prefer stable wineId stored at order creation; fall back to name-match for legacy orders
      // T-B5: fallback a 3 livelli — evita match sbagliato su stesso nome ma annata/produttore diversi
      // FIX FORMATO: il match deve considerare anche il formato bottiglia
      const rFmt=String(parseFloat(r.formato)||0.75);
      const sameFmt=w=>String(parseFloat(w.formato)||0.75)===rFmt;
      let existingIdx = r.wineId ? wines.findIndex(w=>w.id===r.wineId&&sameFmt(w)) : -1;
      if(existingIdx < 0){
        const nn=r.nomeVino.toLowerCase(), rp=(r.produttore||"").toLowerCase(), ra=(r.annata||"").toLowerCase();
        // FIX ANNATA: se l'ordine ha un'annata, il match senza annata è vietato
        if(rp&&ra) existingIdx=wines.findIndex(w=>w.nome.toLowerCase()===nn&&(w.produttore||"").toLowerCase()===rp&&(w.annata||"").toLowerCase()===ra&&sameFmt(w));
        // fallback nome+produttore SOLO se l'ordine non ha annata (NV)
        if(existingIdx<0&&rp&&!ra) existingIdx=wines.findIndex(w=>w.nome.toLowerCase()===nn&&(w.produttore||"").toLowerCase()===rp&&!(w.annata||"").trim()&&sameFmt(w));
        // ultimo fallback nome solo se né produttore né annata specificati
        if(existingIdx<0&&!rp&&!ra) existingIdx=wines.findIndex(w=>w.nome.toLowerCase()===nn&&sameFmt(w));
      }
      let wine = existingIdx>=0 ? wines[existingIdx] : null;

      const fornitureName = ordine.fornitore||"";

      if(!wine){
        const newWine={id:uid(),nome:r.nomeVino,produttore:r.produttore||"",distributore:fornitureName,
          annata:r.annata||"",vitigni:r.vitigni||"",tipologia:r.tipologia||"Bianco",regione:r.regione||"",nazione:r.nazione||"Italia",zona:r.zona||"",
          formato:parseFloat(r.formato)||0.75,
          prezzoAcq:r.prezzoAcq||0,iva:r.iva||22,prezzoCarta:_refCartaDefault(r)||0,giacenza:0,lots:[],sku:_nextSku()};
        wines=[...wines,newWine];
        wine=wines[wines.length-1];
      }

      const pAcq=parseFloat(r.prezzoAcq)||parseFloat(wine.prezzoAcq)||0;
      const newLot={id:uid(),data:dataArrivo,fattura,fornitore:fornitureName||wine.distributore||"",
        prezzoAcq:pAcq,iva:r.iva||wine.iva||22,qtyCaricata:qty,qtyRimanente:qty};

      // Traccia variazione prezzo e aggiorna immutabilmente
      const trackedGlob=_trackPriceChange(wine, pAcq, null, 'ricezione_globale');
      const updatedWine={
        ...trackedGlob,
        distributore: wine.distributore || fornitureName,
        giacenza:(parseInt(wine.giacenza)||0)+qty,
        prezzoAcq:pAcq,
        lots:[...(wine.lots||[]),newLot],
      };
      wines=wines.map(w=>w.id===updatedWine.id?updatedWine:w);
      wine=updatedWine;

      newMovsGlob.push({id:uid(),wineId:wine.id,wineName:wine.nome,produttore:wine.produttore,nazione:wine.nazione||"",
        tipo:"carico",qty,data:dataArrivo,fattura,prezzoAcqLotto:pAcq,
        origine:"ordine",ordineId:ordine.id||"",
        fornitore:fornitureName,note:"Da ordine "+ordine.dataOrdine,ts:Date.now()});
      totRef++;
    });
    // Mutazione locale accettabile sull'oggetto ordine (non è nell'array wines)
    ordine.stato="caricato";
    ordine.dataArrivo=dataArrivo;
    ordine.dataCarico=today();
    if(fattura) ordine.numeroFattura=fattura;
  });
  movements=[...newMovsGlob,...movements];
  scheduleSave();
  // PATCH: flush immediato — ricezione globale è irreversibile
  clearTimeout(saveTimer);
  _flushSave();
  chiudiRicezioneGlobale();
  notify(`${selezionati.length} ordini (${totRef} referenze) caricati in magazzino!`);
  render();
}

function _setDataArrivo(id,val){
  const o=orders.find(x=>x.id===id)||_promuoviBozzaSb(id);
  if(!o){ notify("Ordine non trovato","err"); return; }
  o.dataArrivo=val; scheduleSave(); notify('Data arrivo aggiornata');
}

function toggleOrdineArrivato(id,checked){
  const row=document.getElementById("ord-row-"+id);
  if(row) row.classList.toggle("lot-active",checked);
}

function deleteOrdine(id){
  // Cerca prima in orders locali, poi nelle bozze remote
  const o=orders.find(x=>x.id===id) || _bozzeSb.find(b=>b.id===id);
  if(!o) return;
  if(o.stato==="caricato"){notify("Gli ordini evasi non possono essere eliminati","err");return;}
  _confirmModal(
    `Eliminare l'ordine <strong>${o.fornitore||o.distributore||'—'}</strong> del ${o.dataOrdine||o.data_ordine||'—'}?`,
    ic("trash")+" Elimina",
    async ()=>{
      orders=orders.filter(x=>x.id!==id);
      if(_bozzeSb.some(b=>b.id===id)){
        _bozzeSb=_bozzeSb.filter(b=>b.id!==id);
        if(_sb) await _sb.from('ordini_testata').delete().eq('id',id);
      }
      scheduleSave(); render();
    },
    'danger'
  );
}

function _getOrdineById(id){
  if(!id) {
    // Se chiamato dalla modale senza id salvato (ordine nuovo non ancora salvato), usa ordineModalData
    if(ordineModalData && ordineModalData.referenze) return {
      id: 'preview',
      fornitore: document.getElementById("omd-fornitore")?.value || ordineModalData.fornitore || "—",
      dataOrdine: document.getElementById("omd-data")?.value || ordineModalData.dataOrdine || today(),
      note: document.getElementById("omd-note")?.value || ordineModalData.note || "",
      referenze: ordineModalData.referenze
    };
    return null;
  }
  return _resolveOrdine(id);
}

// ─── DATI LOCALE + EMAIL FORNITORI ───────────────────────────────────────────
// localeData: dati del locale — usati in stampaOrdine, emailOrdine
// e nella sezione Impostazioni. Persistiti in localStorage.
// Sovrascrive solo con valori realmente compilati: una stringa vuota in arrivo
// da storage o cloud non deve cancellare un dato cablato in configurazione.
function _mergeNonEmpty(base, over){
  const out = { ...(base||{}) };
  for(const [k,v] of Object.entries(over||{})){
    if(v !== null && v !== undefined && String(v).trim() !== "") out[k] = v;
  }
  return out;
}
function _loadLocale(){
  const _def={
    nome:"", ragioneSociale:"",
    indirizzo:"", cap:"", citta:"", provincia:"",                   // indirizzo di consegna
    sedeIndirizzo:"", sedeCap:"", sedeCitta:"", sedeProvincia:"",   // sede legale
    piva:"", cf:"", sdi:"", pec:"", email:"", telefono:"", noteConsegna:""
  };
  const _base=_mergeNonEmpty(_def, CONFIG.localeDefault);
  try{ const s=localStorage.getItem(_lsKey("locale")); return s?_mergeNonEmpty(_base, JSON.parse(s)):_base; }catch{ return _base; }
}
// Sede legale assente ⇒ si ricade sull'indirizzo di consegna: i dati storici
// (che avevano un solo indirizzo) continuano a stampare fatturazione corretta.
function _fmtAddr(via,cap,citta,prov){
  const l2=[cap,citta,prov?`(${prov})`:""].filter(Boolean).join(" ");
  return [via,l2].filter(Boolean).join(", ");
}
function _addrConsegna(l){ l=l||localeData; return _fmtAddr(l.indirizzo,l.cap,l.citta,l.provincia); }
function _addrSede(l){ l=l||localeData; return _fmtAddr(l.sedeIndirizzo,l.sedeCap,l.sedeCitta,l.sedeProvincia); }
function _addrFatt(l){ return _addrSede(l)||_addrConsegna(l); }
function _ragione(l){ l=l||localeData; return (l.ragioneSociale||"").trim()||l.nome||NOME_LOCALE; }
function _saveLocaleLocal(d){ try{ localStorage.setItem(_lsKey("locale"),JSON.stringify(d)); }catch{} }
var _localeBase = {}; // baseline per il merge campo-per-campo tra postazioni
// I dati di fatturazione seguono il locale, non il browser: localStorage resta per
// l'offline, la verità sta su Supabase (tabella cm_locale, stesso pattern dei blob).
function _saveLocale(d){
  _saveLocaleLocal(d);
  if(!_sb) return;
  _sbUpsert("cm_locale", { user_id:_effectiveDbUser(), data:d })
    .then(()=>{ _localeBase = JSON.parse(JSON.stringify(d)); })
    .catch(e=>{
      const m = [e?.code, e?.message, e?.details].filter(Boolean).join(" · ") || String(e);
      console.warn("[locale] upsert fallito:", m, "| tabella: cm_locale | user_id:", _effectiveDbUser());
      notify("Fatturazione solo in locale — cm_locale: "+m.slice(0,90),"err");
    });
}
// Allineamento all'avvio e dopo un rebase.
async function _syncLocale(){
  if(!_sb) return;
  try{
    const remoto = await _sbRead("cm_locale");
    if(remoto && typeof remoto==="object" && !Array.isArray(remoto)){
      localeData = _mergeNonEmpty(localeData, remoto);
      _saveLocaleLocal(localeData);
      _localeBase = JSON.parse(JSON.stringify(localeData));
    }else{
      // Tabella ancora vuota: se in locale c'è già qualcosa, la si porta sul cloud
      // una volta sola, così i dati già inseriti non restano prigionieri del browser.
      const compilato = Object.values(localeData||{}).some(v=>String(v||"").trim());
      if(compilato){
        await _sbUpsert("cm_locale", { user_id:_effectiveDbUser(), data:localeData });
        _localeBase = JSON.parse(JSON.stringify(localeData));
      }
    }
  }catch(e){ console.warn("[locale] sync fallita:", e?.message||e); }
}
var localeData = _loadLocale();

// Rubrica email fornitori — oggetto {nome_fornitore_lowercase: "email@..."}
function _loadFornEmails(){ try{ const s=localStorage.getItem(_lsKey("forn_emails")); return s?JSON.parse(s):{}; }catch{ return {}; } }
function _saveFornEmails(obj){ try{ localStorage.setItem(_lsKey("forn_emails"),JSON.stringify(obj)); }catch{} _pushSettings(); }
var _fornEmails = (typeof _fornEmails!=='undefined' && _fornEmails) ? _fornEmails : _loadFornEmails();
function _getFornEmail(forn){ return _fornEmails[(forn||"").toLowerCase().trim()]||""; }
function _setFornEmail(forn, email){ _fornEmails[(forn||"").toLowerCase().trim()]=email.trim(); _saveFornEmails(_fornEmails); }
function _getAllFornEmails(){ return _fornEmails; }

// Rubrica telefoni fornitori
function _loadFornTelefoni(){ try{ const s=localStorage.getItem(_lsKey("forn_tel")); return s?JSON.parse(s):{}; }catch{ return {}; } }
function _saveFornTelefoni(obj){ try{ localStorage.setItem(_lsKey("forn_tel"),JSON.stringify(obj)); }catch{} _pushSettings(); }
var _fornTelefoni = (typeof _fornTelefoni!=='undefined' && _fornTelefoni) ? _fornTelefoni : _loadFornTelefoni();
function _getFornTelefono(forn){ return _fornTelefoni[(forn||"").toLowerCase().trim()]||""; }
function _setFornTelefono(forn, tel){ _fornTelefoni[(forn||"").toLowerCase().trim()]=tel.trim(); _saveFornTelefoni(_fornTelefoni); }
function _getAllFornTelefoni(){ return _fornTelefoni; }

// ─── PERIODO CONTABILE CHIUSO ─────────────────────────────────────────────────
// Data fino alla quale (compresa) i numeri sono già stati consegnati al
// commercialista: quei movimenti non si registrano, modificano, eliminano o
// stornano più. Le correzioni si fanno con una rettifica datata oggi.
// Condivisa tra postazioni via cm_settings, copia locale per l'offline.
var _chiusoFino=(()=>{ try{ return localStorage.getItem(_lsKey("chiuso_fino"))||""; }catch{ return ""; } })();
function _periodoChiuso(data){ return !!_chiusoFino && !!data && String(data).slice(0,10)<=_chiusoFino; }
function _bloccaChiuso(data, azione){
  if(!_periodoChiuso(data)) return false;
  const msg=`${azione} bloccato: periodo chiuso fino al ${_fmtDataIT(_chiusoFino)}. Per correggere registra una rettifica con data di oggi.`;
  if(typeof _mobActive!=="undefined"&&_mobActive) alert(msg); else notify(msg,"err");
  return true;
}
function _setChiusoFino(v){
  _chiusoFino=String(v||"").slice(0,10);
  try{ localStorage.setItem(_lsKey("chiuso_fino"),_chiusoFino); }catch{}
  _pushSettings();
  notify(_chiusoFino?`Periodo chiuso fino al ${_fmtDataIT(_chiusoFino)}`:"Blocco del periodo rimosso");
  render();
}
// ─── REGIONI: varianti di scrittura ──────────────────────────────────────────
// "Friuli Venezia-Giulia" e "Friuli Venezia Giulia" spezzavano filtri,
// statistiche e intestazioni della carta. Stessa chiave = stessa regione:
// vince la forma dell'elenco ufficiale (_ordRegioniPer), altrimenti la più usata.
const _REG_ALIAS={"vento":"Veneto"};
function _regKey(s){ return String(s||"").normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase().replace(/[\s\-–—_]+/g," ").trim(); }
function _regCanonMap(){
  const uff=new Set(); _ordNazioni().forEach(n=>{ try{ _ordRegioniPer(n).forEach(r=>uff.add(r)); }catch{} });
  const g={};
  wines.forEach(w=>{ const r=String(w.regione||"").trim(); if(!r) return; const k=_regKey(r); (g[k]=g[k]||{})[r]=(g[k][r]||0)+1; });
  const map={};
  Object.entries(g).forEach(([k,vs])=>{
    const nomi=Object.keys(vs);
    map[k]=_REG_ALIAS[k]||nomi.find(n=>uff.has(n))||nomi.sort((a,b)=>vs[b]-vs[a])[0];
  });
  uff.forEach(r=>{ const k=_regKey(r); if(!map[k]) map[k]=r; });
  return map;
}
function _regioneCanon(s){ const r=String(s||"").trim(); if(!r) return ""; return _regCanonMap()[_regKey(r)]||_REG_ALIAS[_regKey(r)]||r; }
function normalizzaRegioni(){
  const map=_regCanonMap(), cambi={};
  wines.forEach(w=>{ const r=String(w.regione||"").trim(); if(!r) return; const c=map[_regKey(r)]||r; if(c!==r){ const k=r+"→"+c; cambi[k]=cambi[k]||{da:r,a:c,n:0}; cambi[k].n++; } });
  const distr=new Set(wines.map(w=>_regKey(w.distributore)).filter(Boolean));
  const sospette=[...new Set(wines.map(w=>String(w.regione||"").trim()).filter(r=>r&&distr.has(_regKey(r))))];
  const lista=Object.values(cambi);
  const sosp=sospette.length?`<div style="margin-top:12px;font-size:12px;color:var(--txt3)">Da verificare a mano (la regione coincide con un distributore): <strong>${sospette.map(h).join(", ")}</strong> — ${wines.filter(w=>sospette.includes(String(w.regione||"").trim())).length} referenze. Filtra l'inventario per regione per correggerle.</div>`:"";
  if(!lista.length){ _confirmModal(`Nessuna variante da unificare.${sosp}`,"OK",()=>{},"warn"); return; }
  _confirmModal(`<div style="margin-bottom:8px">Unificare queste varianti di regione?</div>${lista.map(c=>`<div style="font-size:13px">${h(c.da)} → <strong>${h(c.a)}</strong> <span style="color:var(--txt4)">(${c.n})</span></div>`).join("")}${sosp}`,
    "Unifica", ()=>{
      wines=wines.map(w=>{ const r=String(w.regione||"").trim(); const c=r&&map[_regKey(r)]; return c&&c!==r?{...w,regione:c}:w; });
      scheduleSave(); clearTimeout(saveTimer); _flushSave();
      notify(`Regioni unificate: ${lista.reduce((s,c)=>s+c.n,0)} referenze`); render();
    },"warn");
}

// ─── IMPOSTAZIONI PERSISTENTI SUL CLOUD (cm_settings) ────────────────────────
// Tipologie e rubriche fornitori vivevano SOLO in localStorage: su origine
// file:// Chrome lo azzera con facilità (pulizia dati, cambio profilo/cartella)
// e su una seconda postazione erano comunque sempre vuote. Ora seguono il locale,
// non il browser. Tabella assente ⇒ degradazione silenziosa al comportamento
// precedente, nessuna rottura.

function _settingsSnapshot(){
  return {
    tipologie:    [...TIPOLOGIE],
    fornEmails:   { ..._fornEmails },
    fornTelefoni: { ..._fornTelefoni },
    chiusoFino: _chiusoFino
  };
}
async function _sbReadSettings(){
  if(!_sb) return null;
  try{
    const { data, error } = await _sb.from("cm_settings").select("data").eq("user_id", _effectiveDbUser());
    if(error){ _settingsTableOk = false; return { _missing:true }; }
    _settingsTableOk = true;
    if(!data || !data.length) return {};
    return data[0].data ?? {};
  }catch{ _settingsTableOk = false; return { _missing:true }; }
}
async function _sbUpsertSettings(){
  if(!_sb || !_settingsTableOk) return;
  try{
    const { error } = await _sb.from("cm_settings")
      .upsert({ user_id:_effectiveDbUser(), data:_settingsSnapshot() }, { onConflict:"user_id" });
    if(error){ _settingsTableOk = false; console.warn("[settings] upsert:", error.message); }
  }catch(e){ _settingsTableOk = false; console.warn("[settings] upsert:", e?.message||e); }
}
// Debounce: una raffica di onchange sui campi rubrica = una sola scrittura.
function _pushSettings(){
  clearTimeout(_settingsPushTimer);
  _settingsPushTimer = setTimeout(_sbUpsertSettings, 600);
}
// Allineamento all'avvio. Rubriche: UNIONE per chiave (il remoto vince sui
// conflitti) — una postazione non cancella più le voci inserite sull'altra.
async function _syncSettings(){
  const r = await _sbReadSettings();
  if(!r || r._missing) return; // tabella non creata: resta il comportamento locale
  let dirty = false;

  if(Array.isArray(r.tipologie) && r.tipologie.length){
    TIPOLOGIE.length = 0;
    r.tipologie.forEach(t=>TIPOLOGIE.push(t));
    try{ localStorage.setItem(_lsKey("tipologie"), JSON.stringify(TIPOLOGIE)); }catch{}
  } else if(TIPOLOGIE.length){ dirty = true; }

  const remE = r.fornEmails   || {};
  const remT = r.fornTelefoni || {};
  const _curE = (typeof _fornEmails!=='undefined' && _fornEmails) ? _fornEmails : {};
  const _curT = (typeof _fornTelefoni!=='undefined' && _fornTelefoni) ? _fornTelefoni : {};
  const mE = { ..._curE,   ...remE };
  const mT = { ..._curT, ...remT };
  if(Object.keys(mE).length !== Object.keys(remE).length) dirty = true;
  if(Object.keys(mT).length !== Object.keys(remT).length) dirty = true;
  _fornEmails   = mE; try{ localStorage.setItem(_lsKey("forn_emails"), JSON.stringify(_fornEmails)); }catch{}
  _fornTelefoni = mT; try{ localStorage.setItem(_lsKey("forn_tel"),    JSON.stringify(_fornTelefoni)); }catch{}

  // Periodo chiuso: il cloud vince (vale per tutte le postazioni).
  if(typeof r.chiusoFino==="string"){ if(r.chiusoFino!==_chiusoFino){ _chiusoFino=r.chiusoFino; try{ localStorage.setItem(_lsKey("chiuso_fino"),_chiusoFino); }catch{} } }
  else if(_chiusoFino) dirty = true;

  if(dirty) await _sbUpsertSettings(); // porta sul cloud ciò che esisteva solo qui
}

// Converte numero telefono in formato wa.me (solo cifre + eventuale +)
function _waNum(tel){ return (tel||"").replace(/[\s\-().]/g,""); }

// Formato bottiglia nella stampa ordini vino: dalla riga ordine, fallback alla
// scheda vino per gli ordini storici salvati senza formato.
function _ordFmtVino(r){
  const w=r&&r.wineId?wines.find(x=>x.id===r.wineId):null;
  const f=(r&&r.formato!=null&&r.formato!=="")?r.formato:(w&&w.formato);
  const v=parseFloat(f)||0.75;
  return w&&w.sfuso?"Sfuso "+v+"L":_formatoLabel(v);
}
function stampaOrdine(id) {
  const o = _getOrdineById(id);
  if(!o){ notify("Salva prima l'ordine per stamparlo","err"); return; }
  const ref = o.referenze || [];
  const _pc = _ordCat(o), _u = _pc ? "pz" : "bt";
  const scontoOrd = parseFloat(o.sconto)||0;
  const totQty = ref.reduce((s,r) => s+(parseInt(r.qty)||0), 0);

  // Calcola totali considerando sia scontoRef che scontoOrd
  let totLordo=0, totNetto=0;
  ref.forEach(r=>{
    const pIva=(parseFloat(r.prezzoAcq)||0)*(1+(parseInt(r.iva)||22)/100);
    const lordo=pIva*(parseInt(r.qty)||0);
    const scontoRef=parseFloat(r.scontoRef)||0;
    const fattore=(1-scontoRef/100)*(1-scontoOrd/100);
    totLordo+=lordo;
    totNetto+=lordo*fattore;
  });
  const importoScontoTot=totLordo-totNetto;
  const hasAnyDiscount=importoScontoTot>0.001;

  // Mostra colonna Sc.% e Netto riga solo se almeno una referenza ha sconto o c'è sconto ordine
  const hasRefDiscount=ref.some(r=>parseFloat(r.scontoRef)>0);
  const showExtraCol=hasRefDiscount||scontoOrd>0;

  const righe = ref.map(r => {
    const pIva = (parseFloat(r.prezzoAcq)||0)*(1+(parseInt(r.iva)||22)/100);
    const tot = pIva*(parseInt(r.qty)||0);
    const scontoRef=parseFloat(r.scontoRef)||0;
    const fattore=(1-scontoRef/100)*(1-scontoOrd/100);
    const totNettaRiga=tot*fattore;
    const isOmaggio=scontoRef>=100;
    const scLabel=scontoRef>0?(isOmaggio?'100%':`${scontoRef}%`):(scontoOrd>0?`ord.${scontoOrd}%`:'—');
    return `<tr>
      <td>${h(r.produttore||'—')}</td>
      <td>${h(r.nomeVino)}</td>
      ${_pc?`<td>${h(r.eta||'—')}</td>
      <td style="text-align:center">${r.gradazione?h(String(r.gradazione).replace(".",","))+'%':'—'}</td>
      <td>${h(r.tipologia||'—')}</td>
      <td>${h(_ordFmtLabel(_pc,r.formato))}</td>`:`<td>${h(r.vitigni||'—')}</td>
      <td style="text-align:center">${h(r.annata||'—')}</td>
      <td>${h(_ordFmtVino(r))}</td>
      <td>${h(r.tipologia||'—')}</td>
      <td>${h(r.regione||'—')}</td>`}
      <td>${h(r.nazione||'—')}</td>
      <td style="text-align:right">${r.prezzoAcq ? '€ '+parseFloat(r.prezzoAcq).toFixed(2) : '—'}</td>
      <td style="text-align:center">${r.iva||22}%</td>
      <td style="text-align:right">${pIva ? '€ '+pIva.toFixed(2) : '—'}</td>
      <td style="text-align:center;font-weight:600">${r.qty||0}</td>
      <td style="text-align:right;font-weight:600">${isOmaggio?'<span style="color:#1a6b35">OMAGGIO</span>':tot?'€ '+tot.toFixed(2):'—'}</td>
      ${showExtraCol?`<td style="text-align:center;font-size:10px;color:#c0392b">${scLabel}</td><td style="text-align:right;font-weight:600;color:#1a6b35">${isOmaggio?'€ 0.00':totNettaRiga?'€ '+totNettaRiga.toFixed(2):'—'}</td>`:''}
    </tr>`;
  }).join("");

  const scontoColHead = showExtraCol ? `<th class="c">Sc.%</th><th class="r">Netto riga</th>` : '';
  const colspan=(showExtraCol?14:12)+(_pc?0:1); // +1: colonna Formato nei vini
  const scontoTfootRows = hasAnyDiscount ? `
    <tr style="background:#fff8e1">
      <td colspan="${colspan-2}" style="text-align:right;font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:#888">Sconti totali (righe + ordine)</td>
      <td style="text-align:center;color:#c0392b">${totQty} ${_u}</td>
      <td style="text-align:right;color:#c0392b">− € ${importoScontoTot.toFixed(2)}</td>
    </tr>
    <tr>
      <td colspan="${colspan-2}" style="text-align:right;font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:#666;font-weight:700">TOTALE NETTO</td>
      <td style="text-align:center;font-weight:700">${totQty} ${_u}</td>
      <td style="text-align:right;font-weight:700">€ ${totNetto.toFixed(2)}</td>
    </tr>` : '';

  const html = `<!DOCTYPE html><html lang="it"><head><meta charset="UTF-8">
  <title>Ordine ${h(o.fornitore)} — ${h(o.dataOrdine)}</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:'Helvetica Neue',Arial,sans-serif;font-size:11px;color:#1a1a1a;padding:32px 40px;background:#fff}
    .header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:28px;padding-bottom:16px;border-bottom:2px solid #1a1a1a}
    .brand{font-size:18px;font-weight:700;letter-spacing:.05em;text-transform:uppercase}
    .brand-sub{font-size:9px;letter-spacing:.25em;text-transform:uppercase;color:#888;margin-top:3px}
    .order-meta{text-align:right}
    .order-meta h2{font-size:15px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;margin-bottom:8px}
    .meta-grid{display:grid;grid-template-columns:auto auto;gap:3px 16px;font-size:10px}
    .meta-label{color:#888;text-align:right}
    .meta-val{font-weight:600}
    table{width:100%;border-collapse:collapse;margin-bottom:20px}
    thead tr{background:#1a1a1a;color:#fff}
    thead th{padding:7px 8px;font-size:9px;letter-spacing:.12em;text-transform:uppercase;text-align:left;white-space:nowrap}
    thead th.r{text-align:right}
    thead th.c{text-align:center}
    tbody tr:nth-child(even){background:#f7f7f7}
    tbody td{padding:6px 8px;border-bottom:1px solid #e8e8e8;vertical-align:middle}
    tfoot tr{background:#f0f0f0;font-weight:700}
    tfoot td{padding:8px;border-top:2px solid #1a1a1a}
    .total-box{text-align:right;margin-top:8px;padding:14px 20px;background:#f7f7f7;border:1px solid #ddd;display:inline-block;float:right}
    .total-label{font-size:10px;letter-spacing:.15em;text-transform:uppercase;color:#888;margin-bottom:4px}
    .total-val{font-size:20px;font-weight:700}
    .note{margin-top:32px;clear:both;padding-top:16px;border-top:1px solid #ddd;font-size:10px;color:#888}
    .footer{margin-top:40px;padding-top:12px;border-top:1px solid #ddd;font-size:9px;color:#aaa;display:flex;justify-content:space-between}
    @media print{body{padding:16px 20px}@page{margin:1cm}}
  </style></head><body>
  <div class="header">
    <div>
      <div class="brand">${ic("glass")} ${localeData.nome||NOME_LOCALE}</div>
      <div class="brand-sub">${(()=>{const r=_ragione(localeData),a=_addrFatt(localeData);const rs=(r&&r!==(localeData.nome||NOME_LOCALE))?r:'';return [rs,a].filter(Boolean).join(' — ')||'Gestione Cantina';})()}</div>
      ${localeData.piva?`<div style="font-size:9px;color:#888;margin-top:2px">P.IVA: ${localeData.piva}${localeData.cf?' &middot; C.F.: '+localeData.cf:''}</div>`:''}
      ${(localeData.email||localeData.telefono)?`<div style="font-size:9px;color:#888">${[localeData.email,localeData.telefono].filter(Boolean).join(' &middot; ')}</div>`:''}
      ${(()=>{const c=_addrConsegna(localeData);const b=[c,localeData.noteConsegna].filter(Boolean).join(' — ');return b?`<div style="font-size:9px;color:#888;margin-top:4px;max-width:280px"><strong>Consegna:</strong> ${b}</div>`:'';})()}
    </div>
    <div class="order-meta">
      <h2>Ordine Fornitore</h2>
      <div class="meta-grid">
        <span class="meta-label">Fornitore</span><span class="meta-val">${h(o.fornitore||'—')}</span>
        <span class="meta-label">Data ordine</span><span class="meta-val">${h(o.dataOrdine)}</span>
        <span class="meta-label">N° referenze</span><span class="meta-val">${ref.length}</span>
        ${scontoOrd>0?`<span class="meta-label">Sconto</span><span class="meta-val" style="color:#c0392b">${scontoOrd}%</span>`:''}
        ${o.note?`<span class="meta-label">Note</span><span class="meta-val">${h(o.note)}</span>`:''}
      </div>
    </div>
  </div>
  <table>
    <thead><tr>
      ${_pc?`<th>${h(ORD_COLS[_pc][0][1])}</th><th>${h(ORD_COLS[_pc][1][1])}</th><th>Età</th>
      <th class="c">% vol</th><th>${_pc==="birre"?"Stile":"Tipologia"}</th><th>Formato</th><th>Nazione</th>`:`<th>Produttore</th><th>Nome Vino</th><th>Vitigni</th>
      <th class="c">Annata</th><th>Formato</th><th>Tipologia</th><th>Regione</th><th>Nazione</th>`}
      <th class="r">P.Acq excl.</th><th class="c">IVA</th><th class="r">P.Acq+IVA</th>
      <th class="c">Qty</th><th class="r">Totale lordo</th>${scontoColHead}
    </tr></thead>
    <tbody>${righe}</tbody>
    <tfoot>
      <tr>
        <td colspan="${colspan-2}" style="text-align:right;font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:#666">Totale lordo IVA incl.</td>
        <td style="text-align:center">${totQty} ${_u}</td>
        <td style="text-align:right">€ ${totLordo.toFixed(2)}</td>
      </tr>
      ${scontoTfootRows}
    </tfoot>
  </table>
  <div class="total-box">
    <div class="total-label">${scontoOrd>0||hasAnyDiscount?'Totale Netto':'Totale IVA inclusa'}</div>
    <div class="total-val">€ ${(hasAnyDiscount?totNetto:totLordo).toFixed(2)}</div>
    ${hasAnyDiscount?`<div style="font-size:9px;color:#c0392b;margin-top:2px">Sconti${scontoOrd>0?` (ordine ${scontoOrd}%)`:''} (− € ${importoScontoTot.toFixed(2)})</div>`:''}
    <div style="font-size:9px;color:#888;margin-top:4px">${totQty} ${_pc?'pezzi':'bottiglie'} · ${ref.length} referenze</div>
  </div>
  <div class="note">
    ${o.note ? `<strong>Note:</strong> ${h(o.note)}<br>` : ''}
    Documento generato il ${new Date().toLocaleDateString('it-IT')} — Cantina Manager
  </div>
  <div class="footer">
    <span>${NOME_LOCALE} — Ordine del ${h(o.dataOrdine)}</span>
    <span>Fornitore: ${h(o.fornitore||'—')}</span>
  </div>
  </body></html>`;

  _printHtml(html);
}

// Stampa via iframe nascosto: immune al blocco pop-up (Safari/iOS bloccano
// window.open+document.write) e non richiede permessi aggiuntivi.
function _printHtml(html){
  try{ document.getElementById('cm-print-frame')?.remove(); }catch(e){}
  const f=document.createElement('iframe');
  f.id='cm-print-frame';
  f.setAttribute('aria-hidden','true');
  f.style.cssText='position:fixed;right:0;bottom:0;width:1px;height:1px;opacity:0;border:0;pointer-events:none';
  f.onload=()=>{
    let done=false;
    const cleanup=()=>{ if(done) return; done=true; setTimeout(()=>{ try{f.remove();}catch(e){} },500); };
    try{
      const cw=f.contentWindow;
      cw.onafterprint=cleanup;
      cw.focus();
      cw.print();
      setTimeout(cleanup,60000);
    }catch(err){
      console.error('print error',err);
      notify("Stampa non disponibile: usa Condividi → Stampa","err");
      cleanup();
    }
  };
  document.body.appendChild(f);
  if('srcdoc' in f) f.srcdoc=html;
  else { const d=f.contentWindow.document; d.open(); d.write(html); d.close(); }
}

async function emailOrdine(id) {
  const o = _getOrdineById(id);
  if(!o){ notify("Salva prima l'ordine per inviarlo","err"); return; }
  const ref = o.referenze || [];
  const _pc = _ordCat(o);
  const scontoOrd = parseFloat(o.sconto)||0;
  const totQty = ref.reduce((s,r) => s+(parseInt(r.qty)||0), 0);
  let totLordo=0, totNetto=0;
  ref.forEach(r=>{ const l=(parseFloat(r.prezzoAcq)||0)*(1+(parseInt(r.iva)||22)/100)*(parseInt(r.qty)||0); const sr=parseFloat(r.scontoRef)||0; totLordo+=l; totNetto+=l*(1-sr/100)*(1-scontoOrd/100); });
  const importoSconto = totLordo-totNetto;

  const righeText = ref.map((r,i) => {
    const pIva = (parseFloat(r.prezzoAcq)||0)*(1+(parseInt(r.iva)||22)/100);
    const totRiga = pIva*(r.qty||0);
    const scontoRef=parseFloat(r.scontoRef)||0;
    const fattore=(1-scontoRef/100)*(1-scontoOrd/100);
    const totRigaNetto = totRiga*fattore;
    const isOmaggio=scontoRef>=100;
    return `${i+1}. ${r.produttore||'—'} — ${r.nomeVino}${r.annata?' ('+r.annata+')':''}`
      + (_pc ? `\n   ${r.tipologia||'—'} | ${_ordBarDett(r,_pc)}${r.nazione?' | '+r.nazione:''}`
             : `\n   Tipologia: ${r.tipologia||'—'} | Regione: ${r.regione||'—'} | Nazione: ${r.nazione||'—'}`)
      + `\n   P.Acq: € ${parseFloat(r.prezzoAcq||0).toFixed(2)} + IVA ${r.iva||22}% = € ${pIva.toFixed(2)}/${_pc?'pz':'bt'}`
      + (isOmaggio
          ? `\n   Quantità: ${r.qty||0} ${_pc?'pezzi':'bottiglie'} — OMAGGIO (100%)`
          : `\n   Quantità: ${r.qty||0} ${_pc?'pezzi':'bottiglie'} — Lordo: € ${totRiga.toFixed(2)}`
            + (scontoRef>0||scontoOrd>0 ? ` → Netto: € ${totRigaNetto.toFixed(2)}`+(scontoRef>0?` (sc.ref ${scontoRef}%`+(scontoOrd>0?`+ord ${scontoOrd}%`:'')+')':'') : ''))
      + (r.note ? `\n   Note: ${r.note}` : '');
  }).join('\n\n');

  const subject = encodeURIComponent(`Ordine del ${o.dataOrdine} — ${NOME_LOCALE}`);
  const hasDiscount=importoSconto>0.001;
  const scontoBlock = hasDiscount
    ? `Totale lordo IVA incl.: € ${totLordo.toFixed(2)}\nSconti totali: − € ${importoSconto.toFixed(2)}\nTOTALE NETTO: € ${totNetto.toFixed(2)}\n`
    : `TOTALE IVA INCLUSA: € ${totLordo.toFixed(2)}\n`;
  const body = encodeURIComponent(
    `Gentili ${o.fornitore||'Fornitori'},\n\n` +
    `Vi inviamo il nostro ordine del ${o.dataOrdine}:\n\n` +
    `══════════════════════════════════\n` +
    `ORDINE FORNITORE — ${o.dataOrdine}\n` +
    `══════════════════════════════════\n\n` +
    righeText +
    `\n\n──────────────────────────────────\n` +
    `RIEPILOGO: ${ref.length} referenze · ${totQty} ${_pc?'pezzi':'bottiglie'}\n` +
    (hasDiscount ? `Totale lordo IVA incl.: € ${totLordo.toFixed(2)}\n` : '') +
    scontoBlock +
    `──────────────────────────────────\n` +
    (o.note ? `\nNote: ${o.note}\n` : '') +
    `\nCordiali saluti,\n${NOME_LOCALE}`
  );

  const fornEmail=_getFornEmail(o.fornitore||"");
  const loc=_loadLocale();
  const _sede=_addrSede(loc), _cons=_addrConsegna(loc);
  const mittente=[
    _ragione(loc),
    (loc.nome && loc.nome!==_ragione(loc))?"Insegna: "+loc.nome:"",
    (_sede||_cons)?"Sede legale: "+(_sede||_cons):"",
    (_sede&&_cons&&_cons!==_sede)?"Indirizzo di consegna: "+_cons:"",
    loc.piva?"P.IVA: "+loc.piva:"",
    loc.cf?"C.F.: "+loc.cf:"",
    loc.sdi?"SDI: "+loc.sdi:"",
    loc.pec?"PEC: "+loc.pec:"",
    loc.email?"Email: "+loc.email:"",
    loc.telefono?"Tel: "+loc.telefono:""
  ].filter(Boolean).join("\n");
  const consegnaBlock=(_cons||loc.noteConsegna)
    ?"\n\n──────────────────────────────────\nINDICAZIONI CONSEGNA:\n"+[_cons,loc.noteConsegna].filter(Boolean).join("\n")
    :"";
  const testoCompleto = decodeURIComponent(body)+consegnaBlock+"\n\n──────────────────────────────────\n"+mittente;

  // Versione compatta usata se il mailto completo supera il limite del browser
  // (oltre ~2000 caratteri Chrome/Safari ignorano la navigazione senza errori:
  //  era questa la causa del bottone "che non fa niente").
  const righeCompatte = ref.map(r=>`• ${r.qty||0}× ${r.produttore||''} ${r.nomeVino||''}${r.annata?' '+r.annata:''}`.replace(/\s+/g,' ').trim()).join('\n');
  const testoCompatto =
    `Gentili ${o.fornitore||'Fornitori'},\n\nordine del ${o.dataOrdine} — ${NOME_LOCALE}\n\n`+
    righeCompatte+
    `\n\n${ref.length} referenze · ${totQty} ${_pc?'pezzi':'bottiglie'} · totale € ${(hasDiscount?totNetto:totLordo).toFixed(2)}`+
    (o.note?`\nNote: ${o.note}`:'')+
    `\n\nCordiali saluti,\n${loc.nome||NOME_LOCALE}`;

  const MAX_URL = 1900;
  const build = t => `mailto:${encodeURIComponent(fornEmail)}?subject=${subject}&body=${encodeURIComponent(t)}`;
  let _mailto = build(testoCompleto);
  let troncato = false;
  if(_mailto.length > MAX_URL){
    _mailto = build(testoCompatto);
    troncato = true;
    if(_mailto.length > MAX_URL){
      _mailto = build(`Gentili ${o.fornitore||'Fornitori'},\n\nin allegato l'ordine del ${o.dataOrdine} (${ref.length} referenze, ${totQty} ${_pc?'pezzi':'bottiglie'}).\nIl dettaglio è negli appunti: incollatelo qui sotto.\n\n${loc.nome||NOME_LOCALE}`);
    }
  }

  // La copia negli appunti DEVE avvenire nello stesso gesto utente del click
  // (prima di qualsiasi await), altrimenti il browser nega il permesso.
  if(troncato){
    try{ navigator.clipboard?.writeText(testoCompleto); }catch(e){}
  }

  // Apertura client mail nel gesto utente.
  const _a=document.createElement('a'); _a.href=_mailto; _a.rel='noopener'; _a.style.display='none';
  document.body.appendChild(_a); _a.click(); setTimeout(()=>{ try{_a.remove();}catch(e){} },0);

  if(troncato) notify("Ordine lungo: inviata versione sintetica · dettaglio completo negli appunti","err");

  const _oe = orders.find(x => x.id === id) || _promuoviBozzaSb(id);
  if(_oe){ _oe.inviatoVia = _oe.inviatoVia === 'whatsapp' ? 'entrambi' : 'email'; _oe.dataInvio = _oe.dataInvio || today(); scheduleSave(); render(); }
  if(_sb && saveTimer){ clearTimeout(saveTimer); await _flushSave(); }
}

function whatsappOrdine(id) {
  const o = _getOrdineById(id);
  if(!o){ notify("Salva prima l'ordine per inviarlo","err"); return; }

  const tel = _getFornTelefono(o.fornitore||"");
  const ref = o.referenze || [];
  const _pc = _ordCat(o);
  const scontoOrd = parseFloat(o.sconto)||0;
  const totQty = ref.reduce((s,r) => s+(parseInt(r.qty)||0), 0);
  let totLordo=0, totNetto=0;
  ref.forEach(r=>{ const l=(parseFloat(r.prezzoAcq)||0)*(1+(parseInt(r.iva)||22)/100)*(parseInt(r.qty)||0); const sr=parseFloat(r.scontoRef)||0; totLordo+=l; totNetto+=l*(1-sr/100)*(1-scontoOrd/100); });
  const hasAnyDiscount=totLordo>totNetto+0.001;
  const loc = _loadLocale();

  const righeWa = ref.map((r,i) => {
    const scontoRef=parseFloat(r.scontoRef)||0;
    const isOmaggio=scontoRef>=100;
    const scTag=isOmaggio?' OMAGGIO':scontoRef>0?` (−${scontoRef}%)`:'';
    return `${i+1}. *${r.produttore||'—'} — ${r.nomeVino}*${_pc?' ('+_ordBarDett(r,_pc)+')':(r.annata?' ('+r.annata+')':'')} × ${r.qty||0} ${_pc?'pz':'bt'}${scTag}`;
  }).join('\n');

  const mittente = [loc.nome||NOME_LOCALE, loc.telefono?'Tel: '+loc.telefono:''].filter(Boolean).join(' · ');
  const consegna = (()=>{const c=_addrConsegna(loc);const b=[c,loc.noteConsegna].filter(Boolean).join(' — ');return b?'\n\n*Consegna:* '+b:'';})();
  const totaleWa = hasAnyDiscount
    ? `*Lordo: ${fmt(totLordo)}* — sconti applicati → *Netto: ${fmt(totNetto)}* · ${totQty} ${_pc?'pezzi':'bottiglie'}`
    : `*Totale: ${totQty} ${_pc?'pezzi':'bottiglie'}*`;

  const testo =
    `Gentili ${o.fornitore||'Fornitori'},\n\n` +
    `Vi inviamo il nostro ordine del *${o.dataOrdine}*:\n\n` +
    righeWa +
    `\n\n${totaleWa}` +
    (o.note ? `\nNote: ${o.note}` : '') +
    consegna +
    `\n\nCordiali saluti,\n${mittente}`;

  const url = `https://wa.me/${tel?_waNum(tel):''}?text=${encodeURIComponent(testo)}`;

  if(!tel){
    notify("Nessun telefono per questo fornitore — aggiungi il numero in Impostazioni → Rubrica Fornitori","err");
    window.open(`https://web.whatsapp.com/send?text=${encodeURIComponent(testo)}`,'_blank');
    const _owb = orders.find(x => x.id === id) || _promuoviBozzaSb(id);
    if(_owb){ _owb.inviatoVia = _owb.inviatoVia === 'email' ? 'entrambi' : 'whatsapp'; _owb.dataInvio = _owb.dataInvio || today(); scheduleSave(); render(); }
    return;
  }
  window.open(url, '_blank');
  const _ow = orders.find(x => x.id === id) || _promuoviBozzaSb(id);
  if(_ow){ _ow.inviatoVia = _ow.inviatoVia === 'email' ? 'entrambi' : 'whatsapp'; _ow.dataInvio = _ow.dataInvio || today(); scheduleSave(); render(); }
}

function _pulisciDateOrdiniImportati(){
  // S7/S8 FIX: la soglia non è più hardcoded. L'utente indica la data limite
  // oltre la quale le date sono considerate reali (non da import automatico).
  // Default = oggi, così "pulisci" rimuove date di arrivo/carico future sospette.
  const defaultSoglia = today();
  const input = prompt(
    "Rimuovi date arrivo/carico sospette dagli ordini NON ancora caricati.\n\n" +
    "Inserisci la data limite (YYYY-MM-DD).\n" +
    "Verranno azzerate le date ≤ questa data sugli ordini con stato 'attesa'.\n\n" +
    "Lascia vuoto per usare oggi come soglia.",
    defaultSoglia
  );
  if(input === null) return; // annullato
  const soglia = (input.trim() || defaultSoglia);
  // Validazione formato data
  if(!/^\d{4}-\d{2}-\d{2}$/.test(soglia)){
    notify("Formato data non valido (usa YYYY-MM-DD)","err");
    return;
  }
  let n = 0;
  orders = orders.map(o => {
    const updated = {...o};
    let changed = false;
    // Se dataArrivo ≤ soglia e l'ordine NON è stato ricevuto tramite ricezione reale → pulisci
    if(o.dataArrivo && o.dataArrivo <= soglia && o.stato !== "caricato") {
      updated.dataArrivo = "";
      changed = true;
    }
    // Se dataCarico ≤ soglia su ordini non caricati → pulisci
    if(o.dataCarico && o.dataCarico <= soglia && o.stato !== "caricato") {
      updated.dataCarico = "";
      changed = true;
    }
    if(changed) n++;
    return updated;
  });
  if(n > 0){ scheduleSave(); render(); notify(`Corrette le date su ${n} ordin${n===1?"e":"i"} (soglia: ${soglia})`); }
  else notify(`Nessuna data da correggere trovata con soglia ${soglia}`);
}

function exportStoricoOrdiniCSV(){
  const evasi=orders.filter(o=>o.stato==="caricato");
  if(!evasi.length){notify("Nessun ordine evaso","err");return;}
  const rows=[["Data Ordine","Fornitore","Produttore","Nome Vino","Tipologia","Prezzo Acq","IVA","Qty Ord.","Qty Arrivata","Data Arrivo","Fattura","Data Carico"]];
  evasi.forEach(o=>(o.referenze||[]).forEach(r=>rows.push([
    o.dataOrdine,o.fornitore||"",r.produttore||"",r.nomeVino,r.tipologia,r.prezzoAcq,(r.iva||22)+"%",r.qty,r.qtyArr??r.qty,o.dataArrivo||"",o.numeroFattura||"",o.dataCarico||""
  ])));
  const csv=rows.map(r=>r.map(v=>'"'+String(v||"").replace(/"/g,'""')+'"').join(",")).join("\n");
  const a=document.createElement("a");
  a.href="data:text/csv;charset=utf-8,﻿"+encodeURIComponent(csv);
  a.download="storico_ordini_"+today()+".csv";
  a.click();
  notify("CSV storico esportato");
}

// ─── EXPORT ───────────────────────────────────────────────────────────────────
// ─── IMPOSTAZIONI LOCALE ─────────────────────────────────────────────────────
function renderImpostazioni(){
  const d=localeData;
  const emails=_getAllFornEmails();
  const forniTel=_getAllFornTelefoni();
  const fornitori=[...new Set([...wines.map(w=>w.distributore),...orders.map(o=>o.fornitore)].filter(Boolean))].sort();
  const fornRighe = fornitori.length===0
    ? '<div style="text-align:center;padding:28px;color:var(--txt4);font-size:12px">Nessun fornitore trovato — aggiungilo tramite un ordine</div>'
    : `<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;font-size:11px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:var(--txt4);padding:0 0 6px;border-bottom:1px solid var(--border);margin-bottom:8px"><span>Fornitore</span><span>Email</span><span>Telefono / WhatsApp</span></div>
<div style="display:flex;flex-direction:column;gap:8px">${fornitori.map(f=>{
  const fk=(f||'').toLowerCase().trim();
  const fe=h(emails[fk]||'');
  const ft=h(forniTel[fk]||'');
  const fh=h(f);
  const waBtn=forniTel[fk]?`<a href="https://wa.me/${_waNum(forniTel[fk])}" target="_blank" title="Apri WhatsApp" style="flex-shrink:0;display:flex;align-items:center;justify-content:center;width:30px;height:30px;background:rgba(37,211,102,.15);border:1px solid rgba(37,211,102,.3);border-radius:6px;font-size:15px;text-decoration:none"></a>`:'';
  return `<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;align-items:center">
    <span style="font-size:13px;color:var(--txt2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${fh}">${fh}</span>
    <input class="form-input" style="font-size:12px" placeholder="email@fornitore.it" value="${fe}" onchange="_setFornEmail('${fh}',this.value);notify('Email salvata')">
    <div style="display:flex;gap:4px;align-items:center"><input class="form-input" style="font-size:12px;flex:1" placeholder="+39 333 1234567" value="${ft}" onchange="_setFornTelefono('${fh}',this.value);notify('Telefono salvato')">${waBtn}</div>
  </div>`;
}).join('')}</div>`;
  return `<div class="card" style="margin-bottom:20px">
  <div class="section-label"><span>${ic("lock")} Chiusura periodo contabile</span></div>
  <p style="font-size:12px;color:var(--txt3);margin-bottom:10px;line-height:1.5">I movimenti con data fino a questo giorno (compreso) non si possono più registrare, modificare, eliminare o stornare: sono i numeri già consegnati al commercialista. Le correzioni si registrano con una rettifica datata oggi.</p>
  <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
    <input type="date" class="form-input" style="max-width:180px" value="${h(_chiusoFino)}" onchange="_setChiusoFino(this.value)">
    ${_chiusoFino?`<button class="btn-outline btn-sm" onclick="_setChiusoFino('')">Rimuovi blocco</button>`:""}
    <span style="font-size:12px;color:var(--txt4)">di norma l'ultimo giorno del mese inviato</span>
  </div>
  <div class="section-label" style="margin-top:20px"><span>${ic("globe")} Regioni</span></div>
  <p style="font-size:12px;color:var(--txt3);margin-bottom:10px">Unifica le varianti di scrittura (trattini, accenti, maiuscole) che spezzano filtri, statistiche e carta vini. Mostra l'anteprima prima di modificare.</p>
  <button class="btn-outline btn-sm" onclick="normalizzaRegioni()">Analizza e unifica regioni</button>
</div>
<div class="kpi-grid g2" style="gap:20px">
    <div class="card">
      <div class="section-label"><span>${ic("home")} Dati del Locale</span></div>
      <div class="form-grid g2">
        <div><label class="form-label">Nome Locale <span style="color:var(--txt4);font-size:11px;text-transform:none;letter-spacing:0">— insegna</span></label><input class="form-input" id="loc-nome" value="${h(d.nome)}" placeholder="Palinurobar"></div>
        <div><label class="form-label">Ragione Sociale</label><input class="form-input" id="loc-ragioneSociale" value="${h(d.ragioneSociale||'')}" placeholder="es. Palinuro S.r.l."></div>
        <div><label class="form-label">Email locale</label><input class="form-input" id="loc-email" value="${h(d.email)}" placeholder="info@palinurobar.it"></div>
        <div><label class="form-label">Telefono</label><input class="form-input" id="loc-telefono" value="${h(d.telefono)}" placeholder="+39 02 1234567"></div>
      </div>

      <div class="section-label" style="margin-top:20px"><span>${ic("truck")} Indirizzo di Consegna</span></div>
      <div class="form-grid g2">
        <div class="col-span-2"><label class="form-label">Indirizzo</label><input class="form-input" id="loc-indirizzo" value="${h(d.indirizzo)}" placeholder="es. Via Roma 1"></div>
        <div><label class="form-label">CAP</label><input class="form-input" id="loc-cap" value="${h(d.cap)}" placeholder="20100"></div>
        <div><label class="form-label">Città</label><input class="form-input" id="loc-citta" value="${h(d.citta)}" placeholder="Milano"></div>
        <div><label class="form-label">Provincia</label><input class="form-input" id="loc-provincia" value="${h(d.provincia)}" placeholder="MI"></div>
      </div>
      <label class="form-label" style="margin-top:12px;display:block">Indicazioni Consegna</label>
      <textarea class="form-input" id="loc-noteConsegna" rows="3" style="resize:vertical" placeholder="es. Consegnare martedì 8–12. Suonare citofono Cucina. Ingresso merci su Via Verdi.">${h(d.noteConsegna)}</textarea>

      <div class="section-label" style="margin-top:20px"><span>${ic("building")} Sede Legale</span></div>
      <p style="font-size:12px;color:var(--txt4);margin-bottom:8px">Se lasciata vuota, per la fatturazione viene usato l'indirizzo di consegna.</p>
      <div class="form-grid g2">
        <div class="col-span-2"><label class="form-label">Indirizzo</label><input class="form-input" id="loc-sedeIndirizzo" value="${h(d.sedeIndirizzo||'')}" placeholder="es. Via Verdi 10"></div>
        <div><label class="form-label">CAP</label><input class="form-input" id="loc-sedeCap" value="${h(d.sedeCap||'')}" placeholder="20100"></div>
        <div><label class="form-label">Città</label><input class="form-input" id="loc-sedeCitta" value="${h(d.sedeCitta||'')}" placeholder="Milano"></div>
        <div><label class="form-label">Provincia</label><input class="form-input" id="loc-sedeProvincia" value="${h(d.sedeProvincia||'')}" placeholder="MI"></div>
      </div>

      <div class="section-label" style="margin-top:20px"><span>${ic("receipt")} Dati Fatturazione</span></div>
      <div class="form-grid g2">
        <div><label class="form-label">Partita IVA</label><input class="form-input" id="loc-piva" value="${h(d.piva)}" placeholder="IT12345678901"></div>
        <div><label class="form-label">Codice Fiscale</label><input class="form-input" id="loc-cf" value="${h(d.cf)}" placeholder="Codice fiscale società"></div>
        <div><label class="form-label">Codice SDI <span style="color:var(--txt4);font-size:11px;text-transform:none;letter-spacing:0">— per fatture elettroniche</span></label><input class="form-input" id="loc-sdi" value="${h(d.sdi||'')}" placeholder="es. ABC1234"></div>
        <div><label class="form-label">PEC <span style="color:var(--txt4);font-size:11px;text-transform:none;letter-spacing:0">— alternativa a SDI</span></label><input class="form-input" id="loc-pec" value="${h(d.pec||'')}" placeholder="es. azienda@pec.it"></div>
        <div style="grid-column:1/-1"><label class="form-label">IBAN <span style="color:var(--txt4);font-size:11px;text-transform:none;letter-spacing:0">— conto del locale</span></label><input class="form-input" id="loc-iban" value="${h(d.iban||'')}" placeholder="IT00 X000 0000 0000 0000 0000 000" autocomplete="off" spellcheck="false" style="letter-spacing:.04em"></div>
      </div>
      <button class="btn-primary" style="margin-top:16px;width:100%;justify-content:center" onclick="salvaImpostazioni()">${ic("save")} Salva Impostazioni</button>
    </div>
    <div class="card">
      <div class="section-label"><span>${ic("clipboard")} Rubrica Fornitori</span></div>
      <p style="font-size:12px;color:var(--txt4);margin-bottom:16px;line-height:1.6">Email e telefono di ogni fornitore. L'email si compila in automatico nell'ordine; il ${ic("dotGreen")} apre WhatsApp direttamente.</p>
      ${fornRighe}
      ${fornitori.length>0?'<div style="margin-top:14px;padding:10px 12px;background:rgba(0,122,255,.08);border:1px solid rgba(0,122,255,.2);font-size:12px;color:var(--txt3);line-height:1.6">'+ic("bulb")+' Formato telefono internazionale: <strong>+39 333 1234567</strong>. Il tasto '+ic("dotGreen")+' apre WhatsApp Web o l\'app mobile.</div>':''}
    </div>
  </div>`;
}
function salvaImpostazioni(){
  localeData={
    nome:(document.getElementById("loc-nome")?.value||"").trim()||NOME_LOCALE,
    ragioneSociale:(document.getElementById("loc-ragioneSociale")?.value||"").trim(),
    indirizzo:(document.getElementById("loc-indirizzo")?.value||"").trim(),
    cap:(document.getElementById("loc-cap")?.value||"").trim(),
    citta:(document.getElementById("loc-citta")?.value||"").trim(),
    provincia:(document.getElementById("loc-provincia")?.value||"").trim(),
    sedeIndirizzo:(document.getElementById("loc-sedeIndirizzo")?.value||"").trim(),
    sedeCap:(document.getElementById("loc-sedeCap")?.value||"").trim(),
    sedeCitta:(document.getElementById("loc-sedeCitta")?.value||"").trim(),
    sedeProvincia:(document.getElementById("loc-sedeProvincia")?.value||"").trim(),
    piva:(document.getElementById("loc-piva")?.value||"").trim(),
    cf:(document.getElementById("loc-cf")?.value||"").trim(),
    sdi:(document.getElementById("loc-sdi")?.value||"").trim(),
    pec:(document.getElementById("loc-pec")?.value||"").trim(),
iban:(document.getElementById("loc-iban")?.value||"").replace(/\s+/g,"").toUpperCase().replace(/(.{4})(?=.)/g,"$1 "), // IBAN del locale, a gruppi di 4
    email:(document.getElementById("loc-email")?.value||"").trim(),
    telefono:(document.getElementById("loc-telefono")?.value||"").trim(),
    noteConsegna:(document.getElementById("loc-noteConsegna")?.value||"").trim(),
  };
  _saveLocale(localeData);
  notify("Impostazioni salvate");
}


function renderExport(){
  const dateStr=new Date().toLocaleDateString("it-IT");
  // Una sola lista, raggruppata per uso. Ogni voce: cosa contiene, un bottone.
  const row=(t,d,fn,lbl)=>`<div class="ex-row"><div class="ex-main"><div class="ex-t">${t}</div><div class="ex-d">${d}</div></div><button class="btn-outline btn-sm ex-btn" onclick="${fn}">${ic("download")} ${lbl||"CSV"}</button></div>`;
  const grp=(t,rows)=>`<div class="pl-h">${t}</div><div class="ex-list">${rows.join("")}</div>`;
  return `<div class="ex-wrap">
    <div class="ex-head">Situazione al ${dateStr}</div>
    ${grp("Contabilità · per il commercialista",[
      row("Bilancio completo","Un unico file con sommario, giacenze, acquisti, perdite e ricavi (IVA scorporata).","exportBilancioCSV()"),
      row("Registro acquisti","Acquisti in ordine di data (solo carichi da ordine, come in Plancia): fattura, fornitore, imponibile, IVA e totale per riga.","exportAcquistiCSV()"),
      row("Carichi per fornitore","Dal 1° gennaio: data, fornitore, riferimento, bottiglie e totale IVA inclusa. Testi senza virgole, pronti per Excel.","exportFornitoriCSV()"),
      row("Registro perdite","Bottiglie fallate: valore al costo, IVA sulla merce persa, motivo.","exportFallateCSV()"),
    ])}
    ${grp("Magazzino",[
      row("Giacenze al "+dateStr,"Inventario con prezzi, IVA, margini e valore al costo e a carta per referenza.","exportInventarioCSV()"),
      row("Tutti i movimenti","Storico completo di carichi, scarichi, trasferimenti e rettifiche.","exportMovimentiCSV()"),
    ])}
    ${grp("Dati",[
      row("Backup completo","Tutti i dati del gestionale in un file JSON, per sicurezza o per ripristino.","exportBackupJSON()","JSON"),
      `<div class="ex-row"><div class="ex-main"><div class="ex-t">Ripristina da backup</div><div class="ex-d">Carica un file JSON salvato in precedenza.</div></div><label class="btn-outline btn-sm ex-btn" style="cursor:pointer">${ic("list")} Scegli file<input type="file" accept=".json" onchange="importBackupJSON(event)" style="display:none"></label></div>`,
      `<div class="ex-row"><div class="ex-main"><div class="ex-t">Trova duplicati</div><div class="ex-d">Cerca referenze inserite due volte e permette di fonderle.</div></div><button class="btn-outline btn-sm ex-btn" onclick="openDuplicatiModal()">${ic("search")} Cerca</button></div>`,
    ])}
  </div>`;
}

// ─── SCHEDA VINO — SOLA LETTURA ───────────────────────────────────────────────
// Pannello di consultazione rapida: mostra tutti i dati del vino, lotti,
// storico prezzi e movimenti recenti senza entrare in modalità modifica.
// Si apre con un doppio click sulla riga (o dal bottone futuro).
function openWineDetail(id){
  const w = wines.find(x=>x.id===id);
  if(!w) return;
  const mp = calcMarginePerc(w);
  const mb = calcMargineBottiglia(w);
  const costoIva = calcCostoIvaBottiglia(w);
  const sg = _getSoglie(id);
  const isEmpty = w.giacenza===0, isAlert = w.giacenza<=sg.min && !isEmpty;

  // Lotti attivi
  const lotsHtml = (w.lots||[]).length ? (() => {
    const attivi = [...w.lots].reverse().filter(l=>l.qtyRimanente>0);
    const esauriti = [...w.lots].reverse().filter(l=>l.qtyRimanente===0).slice(0,3);
    const all = [...attivi, ...esauriti];
    return `<div style="margin-top:20px">
      <div class="modal-section-label">${ic("box")} Lotti FIFO${attivi.length>0?` <span style="font-size:12px;color:#30D158;font-weight:400;letter-spacing:0;text-transform:none">${attivi.length} attivi</span>`:''}</div>
      <div style="display:grid;grid-template-columns:90px 80px 1fr 90px 70px 70px;gap:0;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--txt4);padding:6px 10px;background:rgba(41,37,36,.4)">
        <span>Data</span><span>Fattura</span><span>Fornitore</span><span style="text-align:right">P.Acq</span><span style="text-align:right">Caricato</span><span style="text-align:right">Rimanente</span>
      </div>
      ${all.map(l=>{const done=l.qtyRimanente===0;return `<div style="display:grid;grid-template-columns:90px 80px 1fr 90px 70px 70px;gap:0;padding:7px 10px;border-bottom:1px solid rgba(41,37,36,.5);font-size:12px;align-items:center;${done?'opacity:.5':''}">
        <span style="color:var(--txt3)">${l.data||'—'}</span>
        <span style="color:var(--txt3);overflow:hidden;text-overflow:ellipsis">${l.fattura||'—'}</span>
        <span style="color:var(--txt3);overflow:hidden;text-overflow:ellipsis">${l.fornitore||'—'}</span>
        <span style="text-align:right;color:var(--amber)">${fmt(l.prezzoAcq)}</span>
        <span style="text-align:right;color:var(--txt3)">${l.qtyCaricata} bt</span>
        <span style="text-align:right;${done?'color:var(--txt4);text-decoration:line-through':l.qtyRimanente<=3?'color:#fb923c':'color:#30D158'}">${l.qtyRimanente} bt</span>
      </div>`}).join('')}
      <div style="display:flex;justify-content:space-between;padding:8px 10px;border-top:1px solid var(--border);font-size:12px;color:var(--txt3)">
        <span>Prezzo medio ponderato lotti attivi</span>
        <span style="color:var(--amber)">${fmt(calcPrezzoMedioLotti(w))}/bt</span>
      </div>
    </div>`;
  })() : '';

  // Movimenti recenti (ultimi 6)
  const wMovs = [...movements].filter(m=>m.wineId===id).sort((a,b)=>b.data.localeCompare(a.data)||b.ts-a.ts).slice(0,6);
  const movsHtml = wMovs.length ? `<div style="margin-top:20px">
    <div class="modal-section-label">Movimenti Recenti</div>
    ${wMovs.map(m=>`<div style="display:flex;align-items:center;gap:10px;padding:8px 10px;border-bottom:1px solid rgba(41,37,36,.4);font-size:13px">
      <span style="color:${_movVis(m).c}">${_movVis(m).i}</span>
      <span style="color:var(--txt3);width:88px;flex-shrink:0">${m.data||'—'}</span>
      <span style="flex:1;color:var(--txt3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${m.note||m.fattura||'—'}</span>
      <span style="font-family:'Montserrat',sans-serif;color:${_movVis(m).c}">${_movVis(m).s}${m.qty}</span>
    </div>`).join('')}
  </div>` : '';

  // Storico prezzi
  const histHtml = w.priceHistory?.length ? `<div style="margin-top:20px">
    <div class="modal-section-label">${ic("trend")} Storico Prezzi (ultimi ${Math.min(w.priceHistory.length,5)})</div>
    ${[...w.priceHistory].reverse().slice(0,5).map(e=>`<div style="display:flex;align-items:center;gap:12px;padding:6px 10px;border-bottom:1px solid rgba(41,37,36,.4);font-size:12px">
      <span style="color:var(--txt4);width:88px;flex-shrink:0">${e.data}</span>
      <span style="color:var(--txt3);flex:1;font-size:12px;letter-spacing:.06em;text-transform:uppercase">${e.source||'manuale'}</span>
      ${e.prezzoAcq!==e.prevAcq?`<span style="color:var(--amber)">Acq: ${fmt(e.prezzoAcq)}</span>`:''}
      ${e.prezzoCarta!==e.prevCarta?`<span style="color:#30D158">Carta: ${fmt(e.prezzoCarta)}</span>`:''}
    </div>`).join('')}
  </div>` : '';

  const giacenzaColor = isEmpty?'#FF453A':isAlert?'#fb923c':'var(--amber)';

  // Crea il modal se manca nel DOM (es. index.html non aggiornato)
  if (!document.getElementById('wine-detail-backdrop')) {
    const bd = document.createElement('div');
    bd.id = 'wine-detail-backdrop';
    bd.className = 'modal-backdrop hidden';
    // FIX: chiudi SOLO se il click è sul backdrop stesso, non su nessun figlio
    bd.addEventListener('click', e => { if(e.target === bd) closeWineDetail(); });
    bd.innerHTML = `<div class="modal" style="max-width:820px;width:calc(100% - 24px);overflow-y:auto;max-height:92dvh;overscroll-behavior:contain" onclick="event.stopPropagation()">
      <div class="modal-header" style="position:sticky;top:0;z-index:1;background:var(--bg2);border-bottom:1px solid var(--border)">
        <h2 id="wine-detail-title" style="font-size:clamp(13px,3.5vw,17px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0">${ic("bottle")} Scheda Vino</h2>
        <button style="font-size:22px;color:var(--txt3);background:none;border:none;cursor:pointer;padding:4px 8px;flex-shrink:0;line-height:1" onclick="closeWineDetail()" aria-label="Chiudi">${ic("x")}</button>
      </div>
      <div class="modal-body" id="wine-detail-body" style="padding-bottom:8px"></div>
      <div class="modal-footer" style="position:sticky;bottom:0;z-index:1;background:var(--bg2);border-top:1px solid var(--border);gap:10px">
        <button class="btn-outline" onclick="closeWineDetail()">Chiudi</button>
        <button class="btn-primary" id="wine-detail-edit-btn" onclick="closeWineDetail();openWineModal(document.getElementById('wine-detail-backdrop').dataset.wineId)">${ic("edit")} Modifica</button>
      </div>
    </div>`;
    document.body.appendChild(bd);
  }
  // Popola il body DOPO che il nodo è nel DOM
  document.getElementById('wine-detail-body').innerHTML = `
    <!-- Header identità -->
    <div style="display:flex;align-items:flex-start;gap:20px;margin-bottom:24px;flex-wrap:wrap">
      <div style="flex:1;min-width:200px">
        <div style="font-family:'Montserrat',sans-serif;font-weight:600;font-size:1.3rem;color:var(--txt);margin-bottom:4px">${h(w.nome)}</div>
        <div style="font-size:13px;color:var(--txt2);margin-bottom:8px">${h(w.produttore)}${w.distributore?` <span style="color:var(--txt4);font-size:12px">via ${h(w.distributore)}</span>`:''}</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
          ${badge(w.tipologia)}
          ${w.sku?`<span style="font-family:ui-monospace,monospace;font-size:12px;letter-spacing:.05em;color:var(--txt3);background:var(--bg3);border:1px solid var(--border2);border-radius:5px;padding:2px 7px" title="Codice referenza (SKU)">${h(w.sku)}</span>`:''}
          ${w.annata?`<span style="color:var(--amber);font-family:'Montserrat',sans-serif;font-size:1rem">${h(w.annata)}</span>`:'<span style="color:var(--txt4);font-size:12px">N.V.</span>'}
          ${(()=>{const _fv=parseFloat(w.formato)||0.75;return _fv!==0.75?`<span style="font-size:12px;padding:2px 7px;border:1px solid ${_fv>=1.5?"rgba(0,122,255,.3)":"rgba(var(--amber-rgb,255,159,10),.35)"};color:${_fv>=1.5?"#60a5fa":"#fbbf24"};background:${_fv>=1.5?"rgba(0,122,255,.08)":"rgba(var(--amber-rgb,255,159,10),.08)"};border-radius:4px">${_fv}L</span>`:''})()}
          ${w.vitigni?`<span style="font-size:12px;color:var(--txt3)">${ic("grape")} ${h(w.vitigni)}</span>`:''}
        </div>
        ${(w.regione||w.nazione)?`<div style="margin-top:8px;font-size:12px;color:var(--txt3)">${[w.regione,w.zona,w.nazione].filter(Boolean).map((v,i)=>i===2?`<span style="color:var(--amber3);font-weight:600">${h(v)}</span>`:h(v)).join(' · ')}</div>`:''}
      </div>
      <!-- Giacenza big -->
      <div style="text-align:center;padding:16px 24px;background:rgba(var(--amber-rgb,255,159,10),.06);border:1px solid rgba(var(--amber-rgb,255,159,10),.2);border-radius:var(--radius);min-width:110px">
        <div style="font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:var(--txt4);margin-bottom:6px">Giacenza</div>
        <div style="font-family:'Montserrat',sans-serif;font-weight:300;font-size:2.4rem;color:${giacenzaColor}">${w.giacenza}</div>
        <div style="font-size:11px;color:var(--txt4);margin-top:2px">bottiglie</div>
        ${isEmpty?`<div style="font-size:10px;color:#dc2626;text-transform:uppercase;letter-spacing:.08em;margin-top:4px">esaurito</div>`:''}
        ${isAlert?`<div style="font-size:10px;color:#ea580c;text-transform:uppercase;letter-spacing:.08em;margin-top:4px">scorta bassa (min ${sg.min})</div>`:''}
        ${w.noteVeloce?`<div style="margin-top:8px;font-size:12px;color:var(--amber);font-style:italic;text-align:left;max-width:120px">"${h(w.noteVeloce)}"</div>`:''}
      </div>
    </div>

    <!-- KPI prezzi -->
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:20px">
      <div style="background:var(--bg3);border:1px solid var(--border);padding:12px;border-radius:var(--radius-sm)">
        <div style="font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:var(--txt4);margin-bottom:6px">P.Acquisto</div>
        <div style="font-family:'Montserrat',sans-serif;font-size:1.15rem;color:var(--amber)">${w.prezzoAcq?fmt(w.prezzoAcq):'—'}</div>
        <div style="font-size:12px;color:var(--txt4);margin-top:3px">IVA ${w.iva||22}% escl.</div>
      </div>
      <div style="background:var(--bg3);border:1px solid var(--border);padding:12px;border-radius:var(--radius-sm)">
        <div style="font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:var(--txt4);margin-bottom:6px">Costo+IVA/bt</div>
        <div style="font-family:'Montserrat',sans-serif;font-size:1.15rem;color:var(--amber)">${costoIva?fmtRound(costoIva):'—'}</div>
        <div style="font-size:12px;color:var(--txt4);margin-top:3px">IVA inclusa</div>
      </div>
      <div style="background:var(--bg3);border:1px solid var(--border);padding:12px;border-radius:var(--radius-sm)">
        <div style="font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:var(--txt4);margin-bottom:6px">P.Carta</div>
        <div style="font-family:'Montserrat',sans-serif;font-size:1.15rem;color:${w.prezzoCarta?'#30D158':'var(--txt4)'}">${w.prezzoCarta?fmt(w.prezzoCarta):'—'}</div>
        <div style="font-size:12px;color:var(--txt4);margin-top:3px">al cliente</div>
      </div>
      <div style="background:var(--bg3);border:1px solid var(--border);padding:12px;border-radius:var(--radius-sm);border-color:${mp!==null?(mp>=50?'rgba(48,209,88,.25)':mp>=30?'rgba(var(--amber-rgb,255,159,10),.25)':'rgba(255,69,58,.25)'):'var(--border)'}">
        <div style="font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:var(--txt4);margin-bottom:6px">Margine %</div>
        <div style="font-family:'Montserrat',sans-serif;font-size:1.15rem;color:${mp===null?'var(--txt4)':mp>=50?'#30D158':mp>=30?'var(--amber)':'#FF453A'}">${mp===null?'—':`${fmtN(mp,1)}%`}</div>
        <div style="font-size:12px;color:var(--txt4);margin-top:3px">${mb!==null?fmt(mb)+'/bt':'—'}</div>
      </div>
    </div>

    ${lotsHtml}
    ${movsHtml}
    ${histHtml}
  `;
  document.getElementById('wine-detail-backdrop').dataset.wineId = id;
  document.getElementById('wine-detail-backdrop').classList.remove('hidden');
}
function closeWineDetail(){
  document.getElementById('wine-detail-backdrop')?.classList.add('hidden');
}

// ─── WINE MODAL ───────────────────────────────────────────────────────────────
function openWineModal(idOrNull){
  // idOrNull può essere: id esistente (modifica), null (nuovo), oppure un oggetto
  // bozza (duplicazione). La bozza compila il form ma NON è ancora in `wines`:
  // modalWine resta null, così il salvataggio crea una referenza nuova con SKU nuovo.
  const isDraft = !!idOrNull && typeof idOrNull==="object";
  const wine = isDraft ? idOrNull : (idOrNull?wines.find(w=>w.id===idOrNull):null);
  modalWine = isDraft ? null : wine;
  document.getElementById("modal-title").textContent = isDraft ? "Duplica Vino" : (wine?"Modifica Vino":"Aggiungi Vino");
  document.getElementById("modal-body").innerHTML=renderModalBody(wine);
  // Bottone elimina: solo in modalità modifica
  let delBtn=document.getElementById("modal-delete-btn");
  if(modalWine){
    if(!delBtn){
      delBtn=document.createElement("button");
      delBtn.id="modal-delete-btn";
      delBtn.className="btn-danger";
      delBtn.style.marginRight="auto";
      delBtn.innerHTML=ic("trash")+" Elimina vino";
      const footer=document.querySelector("#wine-modal .modal-footer");
      footer.insertBefore(delBtn,footer.firstChild);
    }
    delBtn.onclick=()=>{ const _id=modalWine.id; closeWineModal(); deleteWine(_id); };
  } else {
    if(delBtn) delBtn.remove();
  }

  // FIX: assicura che il .modal interno blocchi la propagazione al backdrop,
  // indipendentemente da come è scritto index.html
  const backdrop = document.getElementById("wine-modal-backdrop");
  if(backdrop){
    // Rimuovi il vecchio handler onclick sull'backdrop e usa addEventListener
    // per poter filtrare correttamente solo i click sul backdrop stesso
    if(!backdrop._patchedClose){
      backdrop._patchedClose = true;
      backdrop.removeAttribute("onclick");
      backdrop.addEventListener("click", e => {
        if(e.target === backdrop) closeWineModal();
      });
    }
    // Assicura che il .modal figlio blocchi propagazione
    const innerModal = backdrop.querySelector(".modal");
    if(innerModal && !innerModal._patchedStop){
      innerModal._patchedStop = true;
      innerModal.addEventListener("click", e => e.stopPropagation());
    }
  }

  document.getElementById("wine-modal-backdrop").classList.remove("hidden");
  updateModalCalc();
}
function closeWineModal(e){
  if(e && e.target !== document.getElementById("wine-modal-backdrop")) return;
  document.getElementById("wine-modal-backdrop").classList.add("hidden");
  const delBtn=document.getElementById("modal-delete-btn"); if(delBtn) delBtn.remove();
}
// Autocomplete geo/produttori nella scheda vino: datalist rigenerati a ogni
// apertura del modal (sorgente = valori distinti dai dati + seed regioni).
function _mfSyncRegioni(naz){
  const dl=document.getElementById("mf-reg-dl");
  if(dl) dl.innerHTML=_ordRegioniPer((naz||"").trim()).map(v=>`<option value="${h(v)}">`).join("");
}
function _mfInferNazione(reg){
  const el=document.getElementById("mf-nazione");
  if(!el) return;
  const cur=(el.value||"").trim();
  const p=inferPaese("",(reg||"").trim(),"");
  if(p&&p!==cur&&(!cur||_regKey(cur)==="italia")){ el.value=p; }
  _mfSyncRegioni(el.value);
}
function renderModalBody(wine){
  const f=wine||{nome:"",produttore:"",distributore:"",annata:"",vitigni:"",tipologia:"Rosso",regione:"",nazione:"Italia",zona:"",prezzoAcq:"",iva:22,prezzoCarta:"",prezzoCalice:"",giacenza:0};
  const lotsHtml=wine?.lots?.length?`
    <div style="margin-top:4px">
      <div class="modal-section-label">${ic("box")} Storico Lotti (FIFO)</div>
      <div class="lot-grid" style="color:var(--txt4);font-size:11px"><span>Data</span><span>Fattura</span><span>Fornitore</span><span style="text-align:right">P.Acq</span><span style="text-align:right">Caricato</span><span style="text-align:right">Rimanente</span></div>
      ${[...wine.lots].reverse().map(l=>{const done=l.qtyRimanente===0;return `<div class="lot-row ${done?"lot-done":"lot-active"}" style="margin-bottom:2px">
        <span>${l.data}</span><span style="overflow:hidden;text-overflow:ellipsis">${l.fattura||"—"}</span><span style="overflow:hidden;text-overflow:ellipsis;color:${done?"var(--txt4)":"var(--txt3)"}">${l.fornitore||"—"}</span>
        <span style="text-align:right;${done?"color:var(--txt4)":"color:var(--amber)"}">${fmt(l.prezzoAcq)}</span>
        <span style="text-align:right;color:var(--txt3)">${l.qtyCaricata} bt</span>
        <span style="text-align:right;${done?"color:var(--txt4);text-decoration:line-through":l.qtyRimanente<=3?"color:#fb923c":"color:#30D158"}">${l.qtyRimanente} bt</span>
      </div>`}).join("")}
      <div style="display:flex;justify-content:space-between;padding:8px 12px;border-top:1px solid var(--border);font-size:12px;color:var(--txt3)">
        <span>Prezzo medio ponderato lotti attivi</span>
        <span style="color:var(--amber)">${fmt(calcPrezzoMedioLotti(wine))}/bt</span>
      </div>
    </div>`:"";

  const _dlProd=[...new Set(wines.map(x=>x.produttore).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"it"));
  const _dlDistr=[...new Set([...wines.map(x=>x.distributore),...orders.map(o=>o.fornitore)].filter(Boolean))].sort((a,b)=>a.localeCompare(b,"it"));
  const _dlOpts=arr=>arr.map(v=>`<option value="${h(v)}">`).join("");

  const FORMATI_OPTS = [
    {v:"0.375",l:"0.375 L (Mezza)"},{v:"0.5",l:"0.50 L (50 cl)"},{v:"0.75",l:"0.75 L (Standard)"},
    {v:"1.0",l:"1.0 L (Litro)"},{v:"1.5",l:"1.5 L (Magnum)"},
    {v:"2.0",l:"2.0 L (Jeroboam)"},{v:"3.0",l:"3.0 L (Double Magnum)"},{v:"4.5",l:"4.5 L (Réhoboam)"},
    {v:"6.0",l:"6.0 L (Mathusalem)"},{v:"altro",l:"Altro formato"}
  ].map(x=>{const sel=(!f.sfuso&&x.v!=="altro"&&parseFloat(f.formato||"0.75")===parseFloat(x.v));return `<option value="${x.v}" ${sel?"selected":""}>${x.l}</option>`;}).join("")
    +_sfusoOpts(_fmtVal(f));
  return `
    <div class="modal-section">
      <div class="modal-section-label">${ic("glass")} Identità del Vino</div>
      <div class="form-grid g2">
        <div><label class="form-label">Nome Vino *</label><input class="form-input" id="mf-nome" value="${h(f.nome)}" placeholder="es. Barolo Cannubi" oninput="updateModalCalc()"></div>
        <div><label class="form-label">Produttore *</label><input class="form-input" id="mf-produttore" list="mf-prod-dl" autocomplete="off" value="${h(f.produttore)}" placeholder="es. Giacomo Conterno"><datalist id="mf-prod-dl">${_dlOpts(_dlProd)}</datalist></div>
        <div><label class="form-label">Distributore</label><input class="form-input" id="mf-distributore" list="mf-distr-dl" autocomplete="off" value="${h(f.distributore)}" placeholder="es. Vini Italiani Srl"><datalist id="mf-distr-dl">${_dlOpts(_dlDistr)}</datalist></div>
        <div><label class="form-label">Annata</label><input class="form-input" id="mf-annata" value="${h(f.annata)}" placeholder="es. 2019 o N.V."></div>
        <div><label class="form-label">Vitigni</label><input class="form-input" id="mf-vitigni" data-ac-src="vitigni" data-ac-multi="1" autocomplete="off" value="${h(f.vitigni)}" placeholder="es. Nebbiolo, Barbera"></div>
        <div><label class="form-label">Tipologia</label><select class="form-select" id="mf-tipologia" data-prev="${f.tipologia}" onchange="_addTipologiaInline(this);if(this.value!=='__new__'){this.dataset.prev=this.value}">${TIPOLOGIE.map(t=>`<option value="${t}" ${f.tipologia===t?"selected":""}>${t}</option>`).join("")+'<option value="__new__">+ Nuova tipologia…</option>'}</select></div>
        <div><label class="form-label">Formato <span style="color:var(--txt4);font-size:11px;text-transform:none;letter-spacing:0">— lascia vuoto per 750ml standard</span></label><select class="form-select" id="mf-formato" onchange="_mfSfusoToggle();updateModalCalc()">${FORMATI_OPTS}</select></div>
      </div>
    </div>
    <div class="modal-section">
      <div class="modal-section-label">${ic("globe")} Provenienza</div>
      <div class="form-grid g2">
        <div><label class="form-label">Regione</label><input class="form-input" id="mf-regione" list="mf-reg-dl" autocomplete="off" value="${h(f.regione)}" placeholder="es. Piemonte" onchange="_mfInferNazione(this.value)"><datalist id="mf-reg-dl">${_dlOpts(_ordRegioniPer(f.nazione||"Italia"))}</datalist></div>
        <div><label class="form-label">Nazione</label><input class="form-input" id="mf-nazione" list="mf-naz-dl" autocomplete="off" value="${h(f.nazione||"Italia")}" placeholder="es. Italia" onchange="_mfSyncRegioni(this.value)"><datalist id="mf-naz-dl">${_dlOpts(_ordNazioni())}</datalist></div>
        <div class="col-span-2"><label class="form-label">Zona / Cru</label><input class="form-input" id="mf-zona" value="${h(f.zona)}" placeholder="es. Cannubi, Vigna Rionda…"></div>
      </div>
    </div>
    <div class="modal-section">
      <div class="modal-section-label">${ic("euro")} Prezzi & Giacenza</div>
      <div class="form-grid g2">
        <div><label class="form-label">Prezzo Acquisto (escl. IVA) €</label><input class="form-input" id="mf-prezzoAcq" type="number" inputmode="decimal" onfocus="this.select()" value="${f.prezzoAcq}" placeholder="0.00" oninput="updateModalCalc()"></div>
        <div><label class="form-label">IVA %</label><select class="form-select" id="mf-iva" onchange="updateModalCalc()">${IVA_OPTIONS.map(v=>`<option value="${v}" ${parseInt(f.iva)===v?"selected":""}>${v}%</option>`).join("")}</select></div>
        <div style="grid-column:span 2">
          <div id="mc-carta-hint" style="display:none;align-items:center;gap:8px;padding:5px 8px;background:rgba(var(--amber-rgb,255,159,10),.08);border:1px solid rgba(var(--amber-rgb,255,159,10),.12);font-size:12px;color:var(--txt3)">
            <span>Suggerito (<span id="mc-carta-molt-label"></span>):</span><span class="mc-carta-val" style="color:var(--amber);font-family:'Montserrat',sans-serif"></span>
            <button type="button" onclick="applyCartaSuggerita()" style="margin-left:auto;font-size:11px;letter-spacing:.1em;text-transform:uppercase;padding:2px 8px;border:1px solid rgba(var(--amber3-rgb,180,83,9),.5);color:var(--amber);background:rgba(var(--amber-rgb,255,159,10),.12);cursor:pointer;font-family:inherit">Usa →</button>
          </div>
        </div>
        <div><label class="form-label">Prezzo in Carta €</label><input class="form-input" id="mf-prezzoCarta" type="number" inputmode="decimal" onfocus="this.select()" value="${f.prezzoCarta}" placeholder="0.00" oninput="document.getElementById('mf-prezzoCarta')._userEdited=true;updateModalCalc()">
        </div>
        <div><label class="form-label">Prezzo al Calice € <span style="color:var(--txt4);font-size:11px;text-transform:none;letter-spacing:0">— opzionale</span></label><input class="form-input" id="mf-prezzoCalice" type="number" inputmode="decimal" onfocus="this.select()" value="${f.prezzoCalice||''}" placeholder="es. 8.00"></div>
        <div><label class="form-label">Calici per bottiglia <span style="color:var(--txt4);font-size:11px;text-transform:none;letter-spacing:0">— vuoto = ${_caliciBt({formato:f.formato})} (125 ml)</span></label><input class="form-input" id="mf-caliciBt" type="number" inputmode="numeric" pattern="[0-9]*" onfocus="this.select()" value="${parseInt(f.caliciBt)||''}" placeholder="${_caliciBt({formato:f.formato})}"></div>
        <div id="mf-quartino-wrap" style="display:${f.sfuso?"":"none"}"><label class="form-label">Prezzo al Quartino € <span style="color:var(--txt4);font-size:11px;text-transform:none;letter-spacing:0">— ${parseFloat(CONFIG.mlQuartino)||250} ml, solo sfuso</span></label><input class="form-input" id="mf-prezzoQuartino" type="number" inputmode="decimal" onfocus="this.select()" value="${parseFloat(f.prezzoQuartino)||''}" placeholder="es. 10.00"></div>
        <div><label class="form-label">Giacenza (bottiglie)</label><input class="form-input" id="mf-giacenza" type="number" inputmode="numeric" pattern="[0-9]*" onfocus="this.select()" value="${f.giacenza||0}" placeholder="0" oninput="updateModalCalc()" ${wine&&(wine.lots||[]).some(l=>l.qtyRimanente>0)?'title="Vino con lotti FIFO attivi: modifica tramite carico/scarico per non desincronizzare i lotti" style="border-color:rgba(var(--amber3-rgb,180,83,9),.5)"':''} ><\/div>${wine&&(wine.lots||[]).some(l=>l.qtyRimanente>0)?'<div style="font-size:11px;color:rgba(251,146,60,.8);margin-top:3px;letter-spacing:.05em">Lotti FIFO attivi — usa carico/scarico per aggiornare la giacenza<\/div>':''}
      </div>
      ${(()=>{const on=!!f.inFresco;return `<div style="margin-top:12px">
        <label class="form-label">Servizio in carta</label>
        <div id="mf-fresco-toggle" role="switch" tabindex="0" aria-checked="${on}" onclick="_toggleFresco()" onkeydown="if(event.key===' '||event.key==='Enter'){event.preventDefault();_toggleFresco()}"
          style="display:flex;align-items:center;gap:12px;cursor:pointer;padding:12px 16px;border:1.5px solid ${on?'#30D158':'#FF453A'};border-radius:10px;user-select:none;transition:all .2s;background:${on?'rgba(48,209,88,.10)':'rgba(255,69,58,.08)'}">
          <span id="mf-fresco-dot" style="width:16px;height:16px;border-radius:50%;flex-shrink:0;transition:all .2s;background:${on?'#30D158':'#FF453A'};box-shadow:0 0 8px ${on?'rgba(48,209,88,.7)':'rgba(255,69,58,.6)'}"></span>
          <span id="mf-fresco-txt" style="font-size:13px;font-weight:700;font-family:'Montserrat',sans-serif;letter-spacing:.02em;color:${on?'#30D158':'#FF6B6B'}">${on?'In fresco':'Non in fresco'}</span>
          <span id="mf-fresco-ico" style="margin-left:auto;font-size:18px">${on?ic("snow"):ic("thermo")}</span>
        </div>
        <input type="checkbox" id="mf-infresco" ${on?'checked':''} style="display:none">
      </div>`})()}
      ${(()=>{const on=!!f.cartaBreve;return `<label style="display:flex;align-items:center;gap:12px;margin-top:10px;padding:12px 16px;border:1.5px solid var(--border2);border-radius:10px;cursor:pointer;user-select:none">
        <input type="checkbox" id="mf-cartabreve" ${on?'checked':''} style="width:18px;height:18px;flex-shrink:0;accent-color:var(--amber)">
        <span style="font-size:13px;font-weight:700;letter-spacing:.02em">In carta breve</span>
        <span style="margin-left:auto;font-size:11px;color:var(--txt4)">la mette nella carta breve, qualunque sia il prezzo</span>
      </label>`})()}
      <div class="calc-panel">
        <div><div class="calc-label">Costo+IVA/bottiglia</div><div class="calc-val c-amber" id="mc-costoiva">—</div></div>
        <div><div class="calc-label">Margine Lordo/bottiglia</div><div class="calc-val" id="mc-margine">—</div></div>
        <div><div class="calc-label">Valore al Costo (stock)</div><div class="calc-val" style="color:rgba(245,158,11,.7)" id="mc-valore">—</div></div>
        <div><div class="calc-label">Margine % (su prezzo carta)</div><div class="calc-val" id="mc-margperc">—</div></div>
        ${(parseFloat(CONFIG.servizioBottiglia)||0)>0?`
        <div><div class="calc-label">Servizio al banco</div><div class="calc-val" style="color:var(--txt2)" id="mc-servizio">${fmt(parseFloat(CONFIG.servizioBottiglia)||0)}</div></div>
        <div><div class="calc-label">Totale al cliente (bt stappata)</div><div class="calc-val c-green" id="mc-totcliente">—</div></div>`:""}
      </div>
    </div>
    ${lotsHtml}
    ${(()=>{
      if(!wine?.priceHistory?.length) return '';
      const hist=[...wine.priceHistory].reverse();
      const SOURCE_LABEL={'carico':'Carico','modifica_scheda':'Modifica scheda','carta_rapida':'P.Carta rapida','ricezione_ordine':'Ricezione ordine','ricezione_globale':'Ricezione globale','manuale':'Manuale'};
      return `<div style="margin-top:4px">
        <div class="modal-section-label">${ic("trend")} Storico Prezzi</div>
        <div style="display:grid;grid-template-columns:90px 1fr 110px 110px 110px 110px;gap:0;font-size:11px;letter-spacing:.15em;text-transform:uppercase;color:var(--txt4);padding:6px 12px;background:rgba(41,37,36,.4)">
          <span>Data</span><span>Evento</span><span style="text-align:right">P.Acq nuovo</span><span style="text-align:right">P.Acq prec.</span><span style="text-align:right">P.Carta nuovo</span><span style="text-align:right">P.Carta prec.</span>
        </div>
        ${hist.map(e=>{
          const acqChanged=e.prezzoAcq!==e.prevAcq;
          const cartaChanged=e.prezzoCarta!==e.prevCarta;
          return `<div style="display:grid;grid-template-columns:90px 1fr 110px 110px 110px 110px;gap:0;padding:7px 12px;border-bottom:1px solid rgba(41,37,36,.5);font-size:12px;align-items:center">
            <span style="color:var(--txt3)">${e.data}</span>
            <span style="color:var(--txt2);font-size:12px;letter-spacing:.08em;text-transform:uppercase">${SOURCE_LABEL[e.source]||e.source}</span>
            <span style="text-align:right;${acqChanged?'color:var(--amber)':'color:var(--txt4)'}">${e.prezzoAcq?fmt(e.prezzoAcq):'—'}</span>
            <span style="text-align:right;color:var(--txt4);font-size:12px">${e.prevAcq?fmt(e.prevAcq):'—'}</span>
            <span style="text-align:right;${cartaChanged?'color:#30D158':'color:var(--txt4)'}">${e.prezzoCarta?fmt(e.prezzoCarta):'—'}</span>
            <span style="text-align:right;color:var(--txt4);font-size:12px">${e.prevCarta?fmt(e.prevCarta):'—'}</span>
          </div>`;
        }).join('')}
      </div>`;
    })()}
    `;
}
function updateModalCalc(){
  const pAcq=parseFloat(document.getElementById("mf-prezzoAcq")?.value)||0;
  const iva=parseInt(document.getElementById("mf-iva")?.value)||22;
  const cartaInput=document.getElementById("mf-prezzoCarta");
  const carta=parseFloat(cartaInput?.value)||0;
  const giac=parseInt(document.getElementById("mf-giacenza")?.value)||0;
  const costoIva=pAcq*(1+iva/100);
  // formula suggerita: fascia su prezzoAcq con IVA inclusa
  const _wTmp = {prezzoAcq: pAcq, iva, nome: document.getElementById("mf-nome")?.value||"", formato: _fmtParse(document.getElementById("mf-formato")?.value).formato};
  const molt = _getMolt(_wTmp);
  const cartaSuggerita = pAcq>0 ? Math.ceil(costoIva * molt) : null;
  const cartaSuggeritaLabel = pAcq>0 ? _getMoltLabel(_wTmp) : "";
  const marg=carta&&costoIva?carta-costoIva:null;
  const margP=carta&&costoIva?((carta-costoIva)/carta)*100:null;
  const val=pAcq*giac; // valore stimato al costo nel modal (lotti non ancora salvati)
  const el=id=>document.getElementById(id);
  if(el("mc-costoiva")) el("mc-costoiva").textContent=fmtRound(costoIva);
  if(el("mc-valore")) el("mc-valore").textContent=fmt(val);
  if(el("mc-margine")){el("mc-margine").textContent=marg===null?"—":fmt(marg);el("mc-margine").style.color=marg===null?"var(--txt4)":marg>=0?"#007AFF":"#FF453A";}
  if(el("mc-totcliente")){const srv=parseFloat(CONFIG.servizioBottiglia)||0;el("mc-totcliente").textContent=carta?fmt(carta+srv):"—";}
  if(el("mc-margperc")){el("mc-margperc").textContent=margP===null?"—":`${fmtN(margP,1)}%`;el("mc-margperc").style.color=margP===null?"var(--txt4)":margP>=0?"#30D158":"#FF453A";}
  // mostra/aggiorna hint prezzo carta suggerito + auto-applica se vuoto
  const hint=el("mc-carta-hint");
  if(hint){
    if(cartaSuggerita){
      hint.style.display="flex";
      hint.querySelector(".mc-carta-val").textContent=fmt(cartaSuggerita);
      const lbl=document.getElementById("mc-carta-molt-label");
      if(lbl) lbl.textContent=cartaSuggeritaLabel;
      // auto-applica solo se il campo è ancora vuoto e l'utente non l'ha modificato
      // S3: usa String() non fmtN() — fmtN produce "45,50" (locale it-IT) che parseFloat tronca a 45
      if(cartaInput&&carta===0&&!cartaInput._userEdited){
        cartaInput.value=String(cartaSuggerita);
        cartaInput.dispatchEvent(new Event('input',{bubbles:true}));
      }
    } else {
      hint.style.display="none";
    }
  }
  const nome=document.getElementById("mf-nome")?.value.trim()||"";
  const prod=document.getElementById("mf-produttore")?.value.trim()||"";
  document.getElementById("modal-save").disabled=!nome||!prod;
}
function _mfSfusoToggle(){
  const sf=_fmtParse(document.getElementById("mf-formato")?.value).sfuso, el=document.getElementById("mf-quartino-wrap");
  if(el) el.style.display=sf?"":"none";
}
function applyCartaSuggerita(){
  const pAcq=parseFloat(document.getElementById("mf-prezzoAcq")?.value)||0;
  const iva=parseInt(document.getElementById("mf-iva")?.value)||22;
  const nome=document.getElementById("mf-nome")?.value||"";
  const formato=_fmtParse(document.getElementById("mf-formato")?.value).formato;
  // S3+S4: usa _calcPrezzoCartaSuggerito (Math.ceil, euro intero) — formula unica coerente
  // con _applyPrezzoCartaSuggerito globale; String() evita virgola locale di fmtN
  const suggerito=_calcPrezzoCartaSuggerito({prezzoAcq:pAcq,iva,nome,formato});
  const inp=document.getElementById("mf-prezzoCarta");
  if(inp&&suggerito){inp.value=String(suggerito);inp._userEdited=false;updateModalCalc();}
}
// ─── VITIGNI NORMALIZATION ───────────────────────────────────────────────────
// Split su tutti i separatori comuni, trim, collapse whitespace interno,
// dedup case-insensitive (preserva la prima grafia incontrata), re-join ", ".
// NON forza il casing (eviterebbe "Nero d'Avola" → "Nero D'avola").
function _normVitigni(str){
  if(!str) return "";
  const seen = new Map();
  String(str).split(/[,;/&+]+/).forEach(raw=>{
    const v = raw.trim().replace(/\s+/g,' ');
    if(!v) return;
    const k = v.toLowerCase();
    if(!seen.has(k)) seen.set(k, v);
  });
  return [...seen.values()].join(", ");
}

function _paintFresco(){
  const cb=document.getElementById("mf-infresco"); if(!cb) return;
  const on=cb.checked, box=document.getElementById("mf-fresco-toggle");
  box.setAttribute("aria-checked",on);
  box.style.borderColor=on?"#30D158":"#FF453A";
  box.style.background=on?"rgba(48,209,88,.10)":"rgba(255,69,58,.08)";
  const dot=document.getElementById("mf-fresco-dot");
  dot.style.background=on?"#30D158":"#FF453A";
  dot.style.boxShadow=on?"0 0 8px rgba(48,209,88,.7)":"0 0 8px rgba(255,69,58,.6)";
  const txt=document.getElementById("mf-fresco-txt");
  txt.textContent=on?"In fresco":"Non in fresco"; txt.style.color=on?"#30D158":"#FF6B6B";
  document.getElementById("mf-fresco-ico").innerHTML=on?ic("snow"):ic("thermo");
}
function _toggleFresco(){
  const cb=document.getElementById("mf-infresco"); if(!cb) return;
  cb.checked=!cb.checked; _paintFresco();
}
function saveWine(){
  const get=id=>document.getElementById(id)?.value||"";
  let wine={
    ...(modalWine||{}),   // preserva i campi fuori dal form (noteVeloce, priceHistory, …)
    id:modalWine?.id||uid(),
    nome:get("mf-nome").trim(),produttore:get("mf-produttore").trim(),distributore:get("mf-distributore"),
    annata:get("mf-annata"),vitigni:_normVitigni(get("mf-vitigni")),tipologia:get("mf-tipologia"),formato:_fmtParse(get("mf-formato")).formato,sfuso:_fmtParse(get("mf-formato")).sfuso,
    regione:get("mf-regione"),nazione:get("mf-nazione"),zona:get("mf-zona"),
    prezzoAcq:parseFloat(get("mf-prezzoAcq"))||0,iva:parseInt(get("mf-iva"))||22,
    prezzoCarta:parseFloat(get("mf-prezzoCarta"))||0,
    prezzoCalice:_pCalice(get("mf-prezzoCalice")),
    caliciBt:parseInt(get("mf-caliciBt"))||0,
    prezzoQuartino:_fmtParse(get("mf-formato")).sfuso?_pCalice(get("mf-prezzoQuartino")):0,
    caliciAperta:parseInt(modalWine?.caliciAperta)||0,
    giacenza: modalWine ? (parseInt(modalWine.giacenza)||0) : 0, // vedi _rettificaGiacenzaLedger sotto
    inFresco:document.getElementById("mf-infresco")?.checked||false,
cartaBreve:document.getElementById("mf-cartabreve")?.checked||false, // carta breve componibile (07/12/2026)
    sku:modalWine?.sku,
    frescoRicTs:modalWine?.frescoRicTs,
    lots:modalWine?.lots||[]
  };
  if(!wine.nome||!wine.produttore){ notify("Nome e Produttore sono obbligatori","err"); return; }
  // Auto-inferisce la nazione dalla regione se non compilata
  if(!wine.nazione && wine.regione){
    wine.nazione = inferPaese("", wine.regione, wine.zona);
  }
  // Se ancora mancante, usa default Italia
  if(!wine.nazione) wine.nazione = "Italia";
  if(modalWine){
    const prev=wines.find(w=>w.id===wine.id)||{};
    const wTracked=_trackPriceChange(prev, wine.prezzoAcq, wine.prezzoCarta, 'modifica_scheda');
    wine={...wine, priceHistory:wTracked.priceHistory};
    wines=wines.map(w=>w.id===wine.id?wine:w);
    // La giacenza digitata in scheda NON sovrascrive piu' il valore: genera una
    // rettifica tracciata nel ledger, come qualsiasi altra variazione.
    const _gForm=parseInt(get("mf-giacenza"));
    let _d=0;
    if(!isNaN(_gForm)) _d=_rettificaGiacenzaLedger(wine.id, _gForm, "Rettifica da scheda vino");
    notify(_d ? `Vino aggiornato · rettifica giacenza ${_d>0?"+":""}${_d} registrata` : "Vino aggiornato");
  }
  else{
    if(!wine.sku) wine.sku=_nextSku();
    wines=[...wines,wine];
    // Anche la giacenza iniziale di una nuova referenza nasce da un movimento:
    // senza, la bottiglia esisterebbe solo nel blob e non sarebbe ricostruibile.
    const _gNew=parseInt(get("mf-giacenza"))||0;
    if(_gNew>0) _rettificaGiacenzaLedger(wine.id, _gNew, "Giacenza iniziale referenza");
    notify("Vino aggiunto in cantina");
  }
  const _scrollY = window.scrollY;
  closeWineModal();
  scheduleSave();
  if(section==="inventario"){ renderInventarioOnly(); requestAnimationFrame(()=>window.scrollTo(0,_scrollY)); }
  else render();
}

// ─── BULK DELETE ──────────────────────────────────────────────────────────────
function bulkDeleteWines(){
  if(selIds.size===0) return;
  const n = selIds.size;
  const snap = new Set(selIds); // snapshot — selIds può cambiare durante callback
  _confirmModal(
    `Eliminare <strong>${n} vin${n===1?'o':'i'}</strong>?<br><span style="font-size:12px;color:var(--txt4)">Verranno rimossi anche movimenti e fallate collegati.</span>`,
    `${ic("trash")} Elimina ${n} ${n===1?'vino':'vini'}`,
    () => {
      _tombstonaVini([...snap].map(_id=>{
        const _w=wines.find(x=>x.id===_id);
        return {id:_id, nome:(_w&&_w.nome)||""};
      }));
      wines=wines.filter(w=>!snap.has(w.id));
      movements=movements.filter(m=>!snap.has(m.wineId));
      fallate=fallate.filter(f=>!snap.has(f.wineId));
      snap.forEach(id=>{ delete alertSoglie[id]; delete scaricoSerata.qtys[id]; });
      notify(`${n} vin${n===1?'o':'i'} eliminati`);
      exitSel(); scheduleSave();
      // PATCH: flush immediato — eliminazione irreversibile
      clearTimeout(saveTimer); _flushSave();
      render();
    },
    'danger'
  );
}
function bulkDeleteMovimenti(){
  if(selIds.size===0) return;
  const n=selIds.size;
  const snap = new Set(selIds);
  const _inChiuso=movements.find(m=>snap.has(m.id)&&_periodoChiuso(m.data));
  if(_inChiuso && _bloccaChiuso(_inChiuso.data,"Eliminazione")) return;
  _confirmModal(
    `Eliminare <strong>${n} moviment${n===1?'o':'i'}</strong>?<br><span style="font-size:12px;color:var(--txt4)">La giacenza dei soli vini coinvolti verrà corretta invertendo l'effetto dei movimenti eliminati.</span>`,
    `${ic("trash")} Elimina`,
    () => {
      // FIX DATA-LOSS: NIENTE rebuild globale (azzerava i vini con giacenza non
      // coperta da carichi in memoria → import/edit manuali). Delta-reversal
      // scoped: si toccano solo i vini dei movimenti eliminati, invertendo
      // l'effetto sul valore CORRENTE. Import-seed-safe.
      const deleted=movements.filter(m=>snap.has(m.id));
      movements=movements.filter(m=>!snap.has(m.id));
      const byId=Object.fromEntries(wines.map((w,i)=>[w.id,i]));
      const patch={}; // idx -> nuovo oggetto vino (accumula più movimenti/vino)
      deleted.forEach(m=>{
        const idx=byId[m.wineId]; if(idx==null) return;
        patch[idx]=_reverseMovEffect(patch[idx]||wines[idx], m);
      });
      wines=wines.map((w,i)=>patch[i]||w);
      const nVini=Object.keys(patch).length;
      notify(`${n} movimenti eliminati — giacenza corretta su ${nVini} vin${nVini===1?'o':'i'}`);
      exitSel(); scheduleSave();
      // PATCH: flush immediato — eliminazione + ricalcolo FIFO è irreversibile
      clearTimeout(saveTimer); _flushSave();
      render();
    },
    'danger'
  );
}
function bulkDeleteOrdini(){
  if(selIds.size===0) return;
  const n=selIds.size;
  const snap=new Set(selIds);
  _confirmModal(
    `Eliminare <strong>${n} ordin${n===1?'e':'i'}</strong>?`,
    `${ic("trash")} Elimina ${n} ${n===1?'ordine':'ordini'}`,
    async ()=>{
      // Ordini locali
      orders=orders.filter(o=>!snap.has(o.id));
      // Bozze remote su ordini_testata
      const bozzeIds=[...snap].filter(id=>_bozzeSb.some(b=>b.id===id));
      if(bozzeIds.length && _sb){
        await _sb.from('ordini_testata').delete().in('id', bozzeIds);
        _bozzeSb=_bozzeSb.filter(b=>!snap.has(b.id));
      }
      notify(`${n} ordin${n===1?'e':'i'} eliminati`);
      exitSel(); scheduleSave();
      // PATCH: flush immediato — eliminazione irreversibile
      clearTimeout(saveTimer); _flushSave();
      render();
    },
    'danger'
  );
}

// ─── BULK EDIT MODAL ──────────────────────────────────────────────────────────
var _bulkMode=null;
var _bulkFields={
  wines:[
    {key:"produttore",label:"Produttore",type:"text"},
    {key:"distributore",label:"Distributore",type:"text"},
    {key:"nome",label:"Nome Vino",type:"text"},
    {key:"tipologia",label:"Tipologia",type:"select",opts:[...TIPOLOGIE,"__new__"],labels:{...Object.fromEntries(TIPOLOGIE.map(t=>[t,t])),__new__:"+ Nuova tipologia…"}},
    {key:"annata",label:"Annata",type:"text"},
    {key:"regione",label:"Regione",type:"text"},
    {key:"nazione",label:"Nazione",type:"text"},
    {key:"zona",label:"Zona/Cru",type:"text"},
    {key:"vitigni",label:"Vitigni",type:"text"},
    {key:"prezzoAcq",label:"Prezzo Acquisto (€)",type:"number"},
    {key:"prezzoCarta",label:"Prezzo Carta (€)",type:"number"},
    {key:"iva",label:"IVA %",type:"select",opts:["4","10","22"]},
    {key:"giacenza",label:"Giacenza",type:"number"},
  ],
  movimenti:[
    {key:"wineName",label:"Nome Vino",type:"text"},
    {key:"produttore",label:"Produttore",type:"text"},
    {key:"tipo",label:"Tipo",type:"select",opts:["carico","scarico"]},
    {key:"qty",label:"Quantità",type:"number"},
    {key:"data",label:"Data",type:"date"},
    {key:"fattura",label:"N° Fattura",type:"text"},
    {key:"fornitore",label:"Fornitore",type:"text"},
    {key:"note",label:"Note",type:"text"},
    {key:"annata",label:"Annata",type:"text"},
    {key:"vitigni",label:"Vitigni",type:"text"},
    {key:"regione",label:"Regione",type:"text"},
    {key:"nazione",label:"Nazione",type:"text"},
    {key:"zona",label:"Zona/Cru",type:"text"},
  ],
  ordini:[
    {key:"fornitore",label:"Fornitore",type:"text"},
    {key:"dataOrdine",label:"Data Ordine",type:"date"},
    {key:"note",label:"Note",type:"text"},
    {key:"stato",label:"Stato",type:"select",opts:["attesa","confermato_pendente","caricato"]},
  ],
};

function openBulkEditModal(mode){
  if(selIds.size===0){ notify("Seleziona almeno una riga","err"); return; }
  _bulkMode=mode;
  const fields=_bulkFields[mode]||[];
  const n=selIds.size;
  document.getElementById("bulk-modal-title").textContent=`Modifica in blocco — ${n} element${n===1?"o":"i"}`;
  const body=document.getElementById("bulk-modal-body");
  body.innerHTML=`
    <p style="font-size:12px;color:var(--txt3);margin-bottom:16px">Attiva i campi che vuoi modificare. I campi non attivati resteranno invariati.</p>
    ${fields.map(f=>`
    <div class="bulk-field-row" id="bfr-${f.key}">
      <label class="bulk-field-toggle">
        <input type="checkbox" id="bf-active-${f.key}" onchange="document.getElementById('bf-val-${f.key}').disabled=!this.checked">
        <span class="bulk-toggle-slider"></span>
      </label>
      <span class="bulk-field-label">${f.label}</span>
      <div class="bulk-field-input">
        ${f.type==="select"
          ? `<select id="bf-val-${f.key}" class="form-select" disabled>${f.opts.map(o=>`<option value="${o}">${o}</option>`).join("")}</select>`
          : `<input id="bf-val-${f.key}" type="${f.type==="number"?"number":f.type==="date"?"date":"text"}" class="form-input" disabled placeholder="${f.label}…"${f.type==="number"?' step="any"':''}>`
        }
      </div>
    </div>`).join("")}
  `;
  document.getElementById("bulk-modal-backdrop").classList.remove("hidden");
}

function closeBulkModal(e){
  if(e&&e.target!==document.getElementById("bulk-modal-backdrop")) return;
  document.getElementById("bulk-modal-backdrop").classList.add("hidden");
  _bulkMode=null;
}

function applyBulkEdit(){
  if(!_bulkMode) return;
  const fields=_bulkFields[_bulkMode]||[];
  const changes={};
  fields.forEach(f=>{
    const active=document.getElementById(`bf-active-${f.key}`)?.checked;
    if(!active) return;
    let val=document.getElementById(`bf-val-${f.key}`)?.value;
    if(f.type==="number") val=parseFloat(val)||0;
    changes[f.key]=val;
  });
  if(Object.keys(changes).length===0){ notify("Nessun campo selezionato","err"); return; }
  let count=0;
  if(_bulkMode==="wines"){
    wines=wines.map(w=>{
      if(!selIds.has(w.id)) return w;
      count++;
      return {...w,...changes};
    });
    notify(`${count} vini aggiornati`);
  } else if(_bulkMode==="movimenti"){
    // vitigni e annata appartengono al vino, non al movimento — aggiorna il wine corrispondente
    const wineChanges={};
    ["vitigni","annata","regione","nazione","zona"].forEach(k=>{
      if(changes[k]!==undefined){ wineChanges[k]=changes[k]; delete changes[k]; }
    });
    const affectedWineIds=new Set();
    // FIX T-B4: se tipo o qty cambiano in bulk, serve FIFO replay completo
    const needsFifoReplay = changes.tipo!==undefined || changes.qty!==undefined;
    const fifoWineIds=new Set();
    movements=movements.map(m=>{
      if(!selIds.has(m.id)) return m;
      count++;
      if(Object.keys(wineChanges).length) affectedWineIds.add(m.wineId);
      if(needsFifoReplay) fifoWineIds.add(m.wineId);
      return {...m,...changes};
    });
    if(affectedWineIds.size){
      wines=wines.map(w=>affectedWineIds.has(w.id)?{...w,...wineChanges}:w);
    }
    // FIX T-B4: replay FIFO completo per i vini i cui movimenti hanno cambiato tipo/qty
    if(needsFifoReplay && fifoWineIds.size){
      wines=wines.map(w=>fifoWineIds.has(w.id)?{...w,giacenza:0,lots:[]}:w);
      const sorted=[...movements].filter(m=>fifoWineIds.has(m.wineId))
        .sort((a,b)=>(a.data||"").localeCompare(b.data||"")||(a.ts||0)-(b.ts||0));
      sorted.forEach(m=>{
        const wIdx=wines.findIndex(w=>w.id===m.wineId);
        if(wIdx<0) return;
        const w=wines[wIdx];
        const q=parseInt(m.qty)||0;
        if(q<=0) return;
        if(m.tipo==="carico"||(_isRettifica(m.tipo)&&m.segno!=="-")){
          const pAcq=costoCarico(m,w);
          const lot={id:m.id+"_lot",data:m.data,fattura:m.fattura||"",fornitore:m.fornitore||"",prezzoAcq:pAcq,iva:w.iva||22,qtyCaricata:q,qtyRimanente:q};
          wines[wIdx]={...w,giacenza:w.giacenza+q,lots:[...(w.lots||[]),lot]};
        } else {
          let rem=q;
          const updLots=(w.lots||[]).map(l=>{if(rem<=0||l.qtyRimanente<=0)return l;const c=Math.min(rem,l.qtyRimanente);rem-=c;return{...l,qtyRimanente:l.qtyRimanente-c};});
          wines[wIdx]={...w,giacenza:Math.max(0,w.giacenza-q),lots:updLots};
        }
      });
      // Applica anche le fallate dei vini coinvolti (FIFO consistency)
      fallate.filter(f=>fifoWineIds.has(f.wineId)).forEach(f=>{
        const wIdx=wines.findIndex(w=>w.id===f.wineId);
        if(wIdx<0) return;
        const w=wines[wIdx]; const q=parseInt(f.qty)||0;
        let rem=q;
        const updLots=(w.lots||[]).map(l=>{if(rem<=0||l.qtyRimanente<=0)return l;const c=Math.min(rem,l.qtyRimanente);rem-=c;return{...l,qtyRimanente:l.qtyRimanente-c};});
        wines[wIdx]={...w,giacenza:Math.max(0,w.giacenza-q),lots:updLots};
      });
    }
    notify(`${count} movimenti aggiornati`);
  } else if(_bulkMode==="ordini"){
    orders=orders.map(o=>{
      if(!selIds.has(o.id)) return o;
      count++;
      return {...o,...changes};
    });
    notify(`${count} ordini aggiornati`);
  }
  scheduleSave();
  // PATCH: flush immediato se la bulk edit ha toccato giacenze
  clearTimeout(saveTimer); _flushSave();
  closeBulkModal();
  exitSel();
  render();
}

// ─── CONFIRM MODAL (sostituisce window.confirm per azioni distruttive) ─────────
// Uso: _confirmModal("Testo?", "Label bottone OK", callbackFn)
// Non blocca il thread, non viene soppresso in iframe/WebView, supporta Escape.
function _confirmModal(message, okLabel, onOk, dangerLevel='warn'){
  // rimuovi eventuali dialog precedenti
  const old = document.getElementById('cm-confirm-modal');
  if(old) old.remove();

  const colors = dangerLevel === 'danger'
    ? { bg:'rgba(255,69,58,.12)', border:'rgba(255,69,58,.35)', btnBg:'#FF453A', btnColor:'#fff' }
    : { bg:'rgba(var(--amber-rgb,255,159,10),.08)', border:'rgba(var(--amber-rgb,255,159,10),.3)', btnBg:'var(--amber)', btnColor:'#000' };

  const el = document.createElement('div');
  el.id = 'cm-confirm-modal';
  el.style.cssText = `position:fixed;inset:0;background:rgba(0,0,0,.55);backdrop-filter:blur(4px);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px`;
  el.innerHTML = `
    <div style="background:var(--bg2);border:1px solid ${colors.border};border-radius:12px;max-width:400px;width:100%;padding:24px;font-family:'Montserrat',system-ui,sans-serif;box-shadow:0 16px 48px rgba(0,0,0,.5)">
      <div style="font-size:13px;color:var(--txt);line-height:1.6;margin-bottom:20px">${message}</div>
      <div style="display:flex;justify-content:flex-end;gap:10px">
        <button id="cm-conf-cancel" style="padding:8px 18px;border:1px solid var(--border2);background:none;color:var(--txt2);cursor:pointer;font-family:inherit;font-size:13px;border-radius:8px">Annulla</button>
        <button id="cm-conf-ok" style="padding:8px 18px;background:${colors.btnBg};color:${colors.btnColor};border:none;cursor:pointer;font-family:inherit;font-size:13px;font-weight:700;border-radius:8px">${okLabel}</button>
      </div>
    </div>`;

  const close = () => el.remove();
  el.querySelector('#cm-conf-cancel').addEventListener('click', close);
  el.querySelector('#cm-conf-ok').addEventListener('click', () => { close(); onOk(); });
  el.addEventListener('click', e => { if(e.target === el) close(); });
  el.addEventListener('keydown', e => { if(e.key==='Escape') close(); if(e.key==='Enter'){close();onOk();} });

  document.body.appendChild(el);
  // Focus sul bottone OK per Enter immediato se intenzionale, Cancel con Tab
  setTimeout(()=>{ el.querySelector('#cm-conf-cancel').focus(); }, 40);
}

// ─── CONFIRM MODAL 2 — tre bottoni (azione-A / azione-B / annulla) ────────────
// Uso: _confirmModal2("Testo?", {label:"Btn A", cb:fnA}, {label:"Btn B", cb:fnB})
// Entrambe le azioni sono evidenziate; "Annulla" è il pulsante neutro.
function _confirmModal2(message, actionA, actionB){
  const old = document.getElementById('cm-confirm-modal2');
  if(old) old.remove();
  const el = document.createElement('div');
  el.id = 'cm-confirm-modal2';
  el.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);backdrop-filter:blur(4px);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px';
  el.innerHTML = `
    <div style="background:var(--bg2);border:1px solid rgba(var(--amber-rgb,255,159,10),.3);border-radius:12px;max-width:420px;width:100%;padding:24px;font-family:'Montserrat',system-ui,sans-serif;box-shadow:0 16px 48px rgba(0,0,0,.5)">
      <div style="font-size:13px;color:var(--txt);line-height:1.6;margin-bottom:20px">${message}</div>
      <div style="display:flex;flex-direction:column;gap:8px">
        <button id="cm2-a" style="width:100%;padding:10px 16px;background:rgba(255,69,58,.12);border:1px solid rgba(255,69,58,.35);color:#FF6B6B;cursor:pointer;font-family:inherit;font-size:13px;font-weight:600;border-radius:8px;text-align:left">${actionA.label}</button>
        <button id="cm2-b" style="width:100%;padding:10px 16px;background:rgba(var(--amber-rgb,255,159,10),.1);border:1px solid rgba(var(--amber-rgb,255,159,10),.3);color:var(--amber);cursor:pointer;font-family:inherit;font-size:13px;font-weight:600;border-radius:8px;text-align:left">${actionB.label}</button>
        <button id="cm2-cancel" style="width:100%;padding:8px 16px;border:1px solid var(--border2);background:none;color:var(--txt3);cursor:pointer;font-family:inherit;font-size:13px;border-radius:8px">Annulla</button>
      </div>
    </div>`;
  const close = () => el.remove();
  el.querySelector('#cm2-a').addEventListener('click', ()=>{ close(); actionA.cb(); });
  el.querySelector('#cm2-b').addEventListener('click', ()=>{ close(); actionB.cb(); });
  el.querySelector('#cm2-cancel').addEventListener('click', close);
  el.addEventListener('click', e=>{ if(e.target===el) close(); });
  el.addEventListener('keydown', e=>{ if(e.key==='Escape') close(); });
  document.body.appendChild(el);
  setTimeout(()=>{ el.querySelector('#cm2-cancel').focus(); }, 40);
}


// Duplica l'anagrafica di una referenza: stessi dati, giacenza e lotti azzerati.
// Caso d'uso: nuova annata o stesso vino in un formato diverso, che deve restare
// una referenza separata (FIFO, costi e carta vini ragionano per referenza).
function duplicaWine(id){
  const w=wines.find(x=>x.id===id);
  if(!w){ notify("Vino non trovato","err"); return; }
  const copia={...w, id:uid(), sku:"", giacenza:0, lots:[], noteVeloce:"" };
  delete copia.priceHistory; // lo storico prezzi appartiene alla referenza originale
  openWineModal(copia);
  notify("⧉ Scheda duplicata — cambia annata o formato, poi salva");
}

function deleteWine(id){
  const w = wines.find(x=>x.id===id);
  if(!w) return;
  _confirmModal(
    `Eliminare <strong>${w.nome}</strong>${w.produttore?' ('+w.produttore+')':''}?<br><span style="font-size:12px;color:var(--txt4)">Verranno rimossi anche movimenti e fallate collegati.</span>`,
    ic("trash")+" Elimina",
    () => {
      _tombstonaVini([{id:id, nome:w.nome||""}]);
      wines=wines.filter(x=>x.id!==id);
      movements=movements.filter(m=>m.wineId!==id);
      fallate=fallate.filter(f=>f.wineId!==id);
      delete alertSoglie[id];
      delete scaricoSerata.qtys[id];
      _selectedWineId=null;
      _updateTopbarActions(null);
      // PATCH: flush immediato — eliminazione irreversibile
      clearTimeout(saveTimer); _flushSave();
      notify("Vino eliminato"); render();
    },
    'danger'
  );
}

// ─── CSV EXPORTS ──────────────────────────────────────────────────────────────
function dlCSV(content,filename){
  const blob=new Blob(["\uFEFF"+content],{type:"text/csv;charset=utf-8"});
  const url=URL.createObjectURL(blob);
  Object.assign(document.createElement("a"),{href:url,download:filename}).click();
  URL.revokeObjectURL(url);
}
function toCSV(rows){return rows.map(r=>r.map(v=>esc(v)).join(";")).join("\n")}

function exportInventarioCSV(){
  const dateStr=new Date().toLocaleDateString("it-IT");
  const headers=["Distributore","Produttore","Nome Vino","Vitigni","Annata","Zona/Cru","Regione","Tipologia","P.Acq (escl.IVA)","IVA %","Costo+IVA/bt","P.Carta","Marg.Lordo/bt","Marg.%","Giacenza","Val.Costo","IVA su Stock","Val.Potenziale Carta","IVA Pot.Vendita","Nota Veloce"];
  const rows=wines.map(w=>{const mb=calcMargineBottiglia(w);const mp=calcMarginePerc(w);const vc=calcValore(w);return [w.distributore||"",w.produttore,w.nome,w.vitigni||"",w.annata||"",w.zona||"",w.regione||"",w.tipologia,fmtN(w.prezzoAcq),w.iva+"%",fmtN(calcCostoIvaBottiglia(w)),fmtN(w.prezzoCarta),mb!==null?fmtN(mb):"—",mp!==null?fmtN(mp,1)+"%":"—",w.giacenza,fmtN(vc),fmtN(vc*(parseInt(w.iva)||22)/100),fmtN(calcValoreCarta(w)),fmtN(calcValoreCarta(w)*(parseInt(w.iva)||22)/100),w.noteVeloce||""];});
  dlCSV(toCSV([headers,...rows]),`giacenze_al_${dateStr.replace(/\//g,"-")}.csv`);
  notify("Giacenze esportate");
}
function exportAcquistiCSV(){
  const dateStr=new Date().toLocaleDateString("it-IT");
  const wineMap=Object.fromEntries(wines.map(w=>[w.id,w]));
  const carichi=[...movements].filter(_isAcquisto).sort((a,b)=>(a.data||"").localeCompare(b.data||""));
  const headers=["Data","N° Fattura","Fornitore/Distributore","Produttore","Nome Vino","Annata","Tipologia","Qtà","P.Acquisto/bt","IVA %","Imponibile","IVA Assolta","Totale Riga","Note"];
  let totQty=0,totImp=0,totIva=0;
  const rows=carichi.map(m=>{const w=wineMap[m.wineId];const p=costoCarico(m,w);const iva=parseInt(w?.iva)||22;const imp=p*m.qty;const iv=imp*(iva/100);totQty+=m.qty;totImp+=imp;totIva+=iv;return [m.data,m.fattura||"—",m.fornitore||w?.distributore||"—",m.produttore||w?.produttore||"",m.wineName,w?.annata||"",w?.tipologia||"",m.qty,fmtN(p),iva+"%",fmtN(imp),fmtN(iv),fmtN(imp+iv),m.note||""];});
  dlCSV(toCSV([headers,...rows,[],["","","","","","","TOTALE",totQty,"","",fmtN(totImp),fmtN(totIva),fmtN(totImp+totIva),""]]),`registro_acquisti_${dateStr.replace(/\//g,"-")}.csv`);
  notify("Acquisti esportati");
}
// ── BACKFILL COSTI LOTTO ────────────────────────────────────────────────────────
// Ripara i carichi legacy privi di prezzoAcqLotto (che ricadono su w.prezzoAcq
// corrente, potenz. svalutato → totali fornitori sgonfiati ~€40.911). Recupera il
// costo storico VERO in cascata: (1) lotto FIFO per id "mov.id+_lot", (2) lotto per
// match data+fattura+qtyCaricata, (3) riga ordine collegato via fattura (prezzoAcq
// al netto di scontoRef riga e o.sconto ordine).
//   backfillCostiLotto()      → DRY-RUN: stampa tabella + impatto sui totali, non scrive
//   backfillCostiLotto(true)  → APPLICA: muta movements (immutabile) + scheduleSave()
// PRIMA DI APPLICARE fai un backup (export JSON o cm_take_backup()).
function backfillCostiLotto(apply=false){
  const EPOCH="2026-01-01";
  const _n=v=>parseFloat(v)||0;
  const wineMap=Object.fromEntries(wines.map(w=>[w.id,w]));
  const ordByFatt={};
  (orders||[]).forEach(o=>{const k=String(o.numeroFattura||o.fattura||"").trim(); if(k)(ordByFatt[k]=ordByFatt[k]||[]).push(o);});

  const resolve=(m,w)=>{
    const lots=(w&&w.lots)||[];
    let l=lots.find(x=>x.id===m.id+"_lot");                                   // 1) id deterministico
    if(l&&_n(l.prezzoAcq)>0) return {p:_n(l.prezzoAcq),src:"lotId"};
    l=lots.find(x=>(x.data||"")===(m.data||"")&&String(x.fattura||"")===String(m.fattura||"")&&_n(x.qtyCaricata)===_n(m.qty)&&_n(x.prezzoAcq)>0); // 2) match
    if(l) return {p:_n(l.prezzoAcq),src:"lotMatch"};
    for(const o of (ordByFatt[String(m.fattura||"").trim()]||[])){            // 3) riga ordine
      const scOrd=_n(o.sconto);
      const r=(o.referenze||[]).find(x=>x.wineId===m.wineId||String(x.nomeVino||"").trim()===String(m.wineName||"").trim());
      if(r&&_n(r.prezzoAcq)>0){
        const net=_n(r.prezzoAcq)*(1-_n(r.scontoRef)/100)*(1-scOrd/100);
        if(net>0) return {p:net,src:"ordine"};
      }
    }
    return null;
  };

  const patch=new Map(), irr=[];
  movements.forEach(m=>{
    if(m.deleted||m.tipo!=="carico"||_n(m.prezzoAcqLotto)>0) return;
    const w=wineMap[m.wineId]; const r=resolve(m,w);
    if(r) patch.set(m.id,{...r,fornitore:(m.fornitore||w?.distributore||"?"),wine:m.wineName,qty:_n(m.qty),fallback:_n(w?.prezzoAcq)});
    else irr.push({id:m.id,vino:m.wineName,data:m.data,fattura:m.fattura||"",fornitore:(m.fornitore||w?.distributore||"?")});
  });

  const totEpoch=useLot=>movements.filter(m=>!m.deleted&&m.tipo==="carico"&&(m.data||"")>=EPOCH).reduce((s,m)=>{
    const w=wineMap[m.wineId]; const iva=(parseInt(w?.iva)||22)/100; const q=_n(m.qty);
    let p=_n(m.prezzoAcqLotto)||_n(w?.prezzoAcq); if(useLot&&patch.has(m.id)) p=patch.get(m.id).p;
    return s+p*(1+iva)*q;
  },0);
  const totPre=totEpoch(false), totPost=totEpoch(true);

  console.log(`[BACKFILL COSTI LOTTO] apply=${apply} — risolti ${patch.size}, irrisolti ${irr.length}`);
  console.table([...patch].map(([id,v])=>({id,vino:v.wine,fornitore:v.fornitore,qty:v.qty,fallback_svalutato:v.fallback.toFixed(2),costo_recuperato:v.p.toFixed(2),fonte:v.src})));
  if(irr.length){ console.log("Irrisolti (richiedono correzione manuale):"); console.table(irr); }
  console.log(`Totale fornitori (≥${EPOCH})  PRIMA € ${totPre.toFixed(2)}  →  DOPO € ${totPost.toFixed(2)}  (Δ +€ ${(totPost-totPre).toFixed(2)})`);

  if(!apply){ console.log("Dry-run: nessuna scrittura. Rilancia backfillCostiLotto(true) per applicare (dopo backup)."); return {risolti:patch.size,irrisolti:irr.length,totPre,totPost}; }
  if(!patch.size){ notify("Backfill: nessun carico da correggere","ok"); return {risolti:0,irrisolti:irr.length}; }
  movements=movements.map(m=> patch.has(m.id) ? {...m,prezzoAcqLotto:patch.get(m.id).p,_backfill:patch.get(m.id).src} : m);
  scheduleSave();
  notify(`Backfill: ${patch.size} carichi corretti, ${irr.length} irrisolti · totale fornitori +€${(totPost-totPre).toFixed(0)}`,"ok");
  return {risolti:patch.size,irrisolti:irr.length,totPre,totPost};
}

// ── DIAGNOSTICO CARICHI SOSPETTI ────────────────────────────────────────────────
// Classifica i carichi in "acquisto" (nota inizia "Da ordine" OPPURE fattura che
// matcha un ordine in `orders`) vs "sospetta correzione" (carico manuale senza
// aggancio a un ordine reale → gonfia la spesa del mese senza acquisto vero).
// READ-ONLY: non muta nulla, stampa tabelle + riepilogo spesa per mese e ritorna i dati.
//   listCarichiSospetti()            → tutti i carichi
//   listCarichiSospetti("2026-07")   → solo luglio 2026
// Copia gli `id` della colonna "classe=SOSPETTA" e passali a convertiCaricoInCorrezione([...]).
function listCarichiSospetti(mese){
  const _n=v=>parseFloat(v)||0;
  const wineMap=Object.fromEntries(wines.map(w=>[w.id,w]));
  const _norm=s=>String(s??"").trim().toLowerCase().replace(/\s+/g," ");
  // set fatture note dagli ordini (per match "acquisto")
  const ordFatt=new Set();
  (orders||[]).forEach(o=>{[o.numeroFattura,o.fattura].forEach(f=>{const k=_norm(f);if(k)ordFatt.add(k);});});
  const isAcquisto=m=>{
    if(_norm(m.note).startsWith("da ordine")) return true;
    const kf=_norm(m.fattura); if(kf&&ordFatt.has(kf)) return true;
    return false;
  };
  const carichi=movements.filter(m=>!m.deleted&&m.tipo==="carico"&&(!mese||String(m.data||"").slice(0,7)===mese))
    .sort((a,b)=>String(b.data||"").localeCompare(String(a.data||"")));
  const righe=carichi.map(m=>{
    const w=wineMap[m.wineId];
    const p=costoCarico(m,w); const iva=(parseInt(w?.iva)||22)/100; const q=parseInt(m.qty)||0;
    const acquisto=isAcquisto(m);
    return {id:m.id,data:m.data||"",vino:m.wineName,produttore:m.produttore||w?.produttore||"",qty:q,
      pAcq:_n(p).toFixed(2),tot_iva:(p*(1+iva)*q).toFixed(2),fattura:m.fattura||"",fornitore:m.fornitore||w?.distributore||"",
      note:m.note||"",classe:acquisto?"acquisto":"SOSPETTA"};
  });
  // riepilogo spesa per mese (con IVA) suddivisa acquisto vs sospetta
  const perMese={};
  righe.forEach(r=>{const k=r.data.slice(0,7)||"—";perMese[k]=perMese[k]||{mese:k,acquisto:0,sospetta:0,n_acq:0,n_sosp:0};
    if(r.classe==="acquisto"){perMese[k].acquisto+=_n(r.tot_iva);perMese[k].n_acq++;}else{perMese[k].sospetta+=_n(r.tot_iva);perMese[k].n_sosp++;}});
  const perMeseArr=Object.values(perMese).sort((a,b)=>a.mese.localeCompare(b.mese))
    .map(x=>({mese:x.mese,carichi_acquisto:x.n_acq,spesa_acquisto:x.acquisto.toFixed(2),carichi_SOSPETTI:x.n_sosp,spesa_SOSPETTA:x.sospetta.toFixed(2)}));
  const sospette=righe.filter(r=>r.classe==="SOSPETTA");
  console.log(`[CARICHI SOSPETTI]${mese?" mese "+mese:""} — ${righe.length} carichi · ${sospette.length} sospetti · ${righe.length-sospette.length} acquisti`);
  console.log("Riepilogo spesa per mese (con IVA):"); console.table(perMeseArr);
  console.log("Dettaglio carichi (ordinati per data desc):"); console.table(righe);
  if(sospette.length){ console.log(`ID dei ${sospette.length} SOSPETTI (copiabili):`); console.log(JSON.stringify(sospette.map(r=>r.id))); }
  console.log("→ Rivedi i SOSPETTI: quelli che sono solo aggiornamento giacenza vanno convertiti con convertiCaricoInCorrezione([...id]) (dry-run di default).");
  return {righe,perMese:perMeseArr,idSospetti:sospette.map(r=>r.id)};
}

// ── CONVERSIONE CARICO → CORREZIONE ──────────────────────────────────────────────
// Riclassifica i carichi indicati in `tipo:"rettifica"` (segno +): NON tocca giacenza né lotti
// (le bottiglie restano in cantina, FIFO/COGS intatti al costo reale del lotto) — cambia
// solo la classificazione, così i movimenti NON contano più come spesa/acquisto in
// plancia, fornitori ed export. Questa è la via SICURA (il modale ricalcola il FIFO
// e su carichi creati da UI può desincronizzare i lotti: non usarlo per convertire).
//   convertiCaricoInCorrezione(["id1","id2"])        → DRY-RUN (nessuna scrittura)
//   convertiCaricoInCorrezione(["id1","id2"], true)  → APPLICA (fa prima un backup JSON automatico)
function convertiCaricoInCorrezione(ids, apply=false){
  const _n=v=>parseFloat(v)||0;
  if(!Array.isArray(ids)||!ids.length){ console.log("Passa un array di id: convertiCaricoInCorrezione([\"id\",...]). Ricavali da listCarichiSospetti()."); return; }
  const idSet=new Set(ids.map(String));
  const wineMap=Object.fromEntries(wines.map(w=>[w.id,w]));
  const target=[],skip=[];
  ids.forEach(id=>{
    const m=movements.find(x=>x.id===String(id));
    if(!m){ skip.push({id,motivo:"non trovato"}); return; }
    if(m.deleted){ skip.push({id,motivo:"deleted"}); return; }
    if(m.tipo!=="carico"){ skip.push({id,motivo:`tipo=${m.tipo} (non carico)`}); return; }
    const w=wineMap[m.wineId]; const p=costoCarico(m,w); const iva=(parseInt(w?.iva)||22)/100; const q=parseInt(m.qty)||0;
    target.push({id:m.id,data:m.data,vino:m.wineName,qty:q,spesa_rimossa_iva:(p*(1+iva)*q).toFixed(2),mese:String(m.data||"").slice(0,7)});
  });
  const perMese={};
  target.forEach(t=>{perMese[t.mese]=(perMese[t.mese]||0)+_n(t.spesa_rimossa_iva);});
  console.log(`[CONVERTI CARICO→CORREZIONE] apply=${apply} — ${target.length} da convertire, ${skip.length} saltati`);
  if(target.length) console.table(target);
  if(skip.length){ console.log("Saltati:"); console.table(skip); }
  console.log("Spesa (con IVA) che verrà tolta dai mesi:"); console.table(Object.entries(perMese).map(([mese,v])=>({mese,spesa_rimossa:v.toFixed(2)})));
  console.log("NB: la giacenza e i lotti NON cambiano — solo la classificazione del movimento.");
  if(!apply){ console.log("Dry-run: nessuna scrittura. Rilancia con true per applicare: convertiCaricoInCorrezione(ids, true)"); return {daConvertire:target.length,saltati:skip.length,perMese}; }
  if(!target.length){ notify("Conversione: nessun carico valido","err"); return {daConvertire:0,saltati:skip.length}; }
  try{ exportBackupJSON(); }catch(e){ console.warn("Backup JSON non riuscito:",e); }
  const ts=Date.now();
  movements=movements.map(m=> (idSet.has(m.id)&&!m.deleted&&m.tipo==="carico")
    ? {...m,tipo:"rettifica",segno:"+",_rettificaDa:"carico",_rettificaTs:ts} : m);
  scheduleSave(); clearTimeout(saveTimer); _flushSave();
  const tolta=Object.values(perMese).reduce((s,v)=>s+v,0);
  notify(`${target.length} carichi → correzione · spesa tolta €${tolta.toFixed(0)} (backup JSON scaricato)`,"ok");
  if(section==="movimenti"||section==="dashboard") render();
  return {convertiti:target.length,saltati:skip.length,perMese};
}

// ── RETTIFICA CARICHI LUGLIO 2026 ────────────────────────────────────────────────
// A luglio 2026 NON ci sono stati ordini reali: i carichi datati luglio 2026 sono
// aggiustamenti di giacenza e vanno riclassificati come RETTIFICA (segno +) — così
// NON contano più come spesa/acquisto in plancia, fornitori ed export, mentre la
// giacenza e i lotti FIFO restano intatti. I carichi con data ≠ 2026-07 NON vengono
// toccati.
//   rettificaCarichiLuglio()      → DRY-RUN (nessuna scrittura)
//   rettificaCarichiLuglio(true)  → APPLICA (backup JSON automatico)
function rettificaCarichiLuglio(apply=false){
  const ids=movements.filter(m=>m.tipo==="carico"&&!m.deleted&&String(m.data||"").slice(0,7)==="2026-07").map(m=>m.id);
  if(!ids.length){ console.log("Nessun carico datato 2026-07 da riclassificare."); notify("Nessun carico di luglio 2026 trovato","err"); return; }
  console.log(`[RETTIFICA LUGLIO] ${ids.length} carichi datati 2026-07 → rettifica giacenza (apply=${apply})`);
  return convertiCaricoInCorrezione(ids, apply);
}

// ── RICOSTRUZIONE ORDINI DA CARICHI ORFANI ───────────────────────────────────────
// Trova i carichi (≥ 2026-01-01) NON collegati ad alcun ordine (inseriti a mano,
// non tramite la sezione Ordini) e crea i record ordine mancanti con stato "caricato".
// È PURAMENTE ADDITIVO: NON tocca giacenza, lotti né movimenti — crea solo il record
// ordine (metadati), che poi appare negli Ordini evasi ed è modificabile lì.
// Idempotente: non ricrea ordini già ricostruiti/esistenti.
//   ricostruisciOrdiniDaCarichi()            → DRY-RUN, tutti i mesi
//   ricostruisciOrdiniDaCarichi("2026-07")   → DRY-RUN, solo quel mese
//   ricostruisciOrdiniDaCarichi(null, true)  → APPLICA (backup JSON automatico)
function ricostruisciOrdiniDaCarichi(mese, apply=false){
  const _n=v=>parseFloat(v)||0;
  const _norm=s=>String(s??"").trim().toLowerCase().replace(/\s+/g," ");
  const wineMap=Object.fromEntries(wines.map(w=>[w.id,w]));
  const EPOCH="2026-01-01";
  // fatture già coperte da ordini esistenti
  const ordFatt=new Set();
  (orders||[]).forEach(o=>{[o.numeroFattura,o.fattura].forEach(f=>{const k=_norm(f);if(k)ordFatt.add(k);});});
  // "copertura" fornitore|data|wineId da referenze di ordini esistenti (idempotenza)
  const covered=new Set();
  (orders||[]).forEach(o=>{ const forn=_norm(o.fornitore); const dc=String(o.dataArrivo||o.dataCarico||"").slice(0,10);
    (o.referenze||[]).forEach(r=>{ if(r.wineId) covered.add(forn+"|"+dc+"|"+r.wineId); }); });
  const isOrphan=m=>{
    if(_norm(m.note).startsWith("da ordine")) return false;              // creato da un ordine
    const kf=_norm(m.fattura); if(kf&&ordFatt.has(kf)) return false;     // fattura già in un ordine
    const w=wineMap[m.wineId]; const forn=_norm(m.fornitore||w?.distributore||"");
    if(covered.has(forn+"|"+String(m.data||"").slice(0,10)+"|"+m.wineId)) return false; // già rappresentato
    return true;
  };
  const carichi=movements.filter(m=>!m.deleted&&m.tipo==="carico"&&(m.data||"")>=EPOCH
    &&(!mese||String(m.data||"").slice(0,7)===mese)&&isOrphan(m));
  if(!carichi.length){ console.log(`[RICOSTRUISCI ORDINI] Nessun carico orfano${mese?" nel mese "+mese:""} (≥ ${EPOCH}).`); return {gruppi:0,carichi:0}; }

  // raggruppa per fornitore + (fattura || data)
  const groups={};
  carichi.forEach(m=>{ const w=wineMap[m.wineId];
    const forn=((m.fornitore||w?.distributore||"").trim())||"Fornitore Sconosciuto";
    const fatt=(m.fattura||"").trim();
    const key=forn+"||"+(fatt||("data:"+String(m.data||"").slice(0,10)));
    (groups[key]=groups[key]||{forn,fatt,mov:[]}).mov.push(m);
  });
  const plan=Object.values(groups).map(g=>{
    const datas=g.mov.map(m=>String(m.data||"").slice(0,10)).filter(Boolean).sort();
    const dataOrdine=datas[0]||today(), dataArrivo=datas[datas.length-1]||dataOrdine;
    let bt=0,spesa=0;
    const referenze=g.mov.map(m=>{ const w=wineMap[m.wineId];
      const q=parseInt(m.qty)||0, p=costoCarico(m,w), iva=(parseInt(w?.iva)||22)/100;
      bt+=q; spesa+=p*(1+iva)*q;
      return {id:uid(),wineId:m.wineId,nomeVino:m.wineName||w?.nome||"—",produttore:m.produttore||w?.produttore||"",
        annata:w?.annata||"",tipologia:w?.tipologia||"Rosso",formato:parseFloat(w?.formato)||0.75,
        qty:q,qtyArr:q,prezzoAcq:_n(p),iva:parseInt(w?.iva)||22};
    });
    return {forn:g.forn,fatt:g.fatt,dataOrdine,dataArrivo,n_ref:referenze.length,bt,spesa:_n(spesa),referenze};
  }).sort((a,b)=>a.dataOrdine.localeCompare(b.dataOrdine));

  console.log(`[RICOSTRUISCI ORDINI] apply=${apply} — ${plan.length} ordini da creare da ${carichi.length} carichi orfani${mese?" (mese "+mese+")":""}`);
  console.table(plan.map(p=>({fornitore:p.forn,fattura:p.fatt||"—",dataOrdine:p.dataOrdine,referenze:p.n_ref,bottiglie:p.bt,spesa_IVA:p.spesa.toFixed(2)})));
  console.log("→ Verranno creati con stato 'caricato' (già ricevuti). NON toccano giacenza/lotti/movimenti: solo il record ordine, poi modificabile/eliminabile dalla sezione Ordini.");
  if(!apply){ console.log(`Dry-run: nessuna scrittura. Applica con: ricostruisciOrdiniDaCarichi(${mese?`"${mese}", `:"null, "}true)`); return {gruppi:plan.length,carichi:carichi.length}; }

  try{ exportBackupJSON(); }catch(e){ console.warn("Backup JSON non riuscito:",e); }
  const nuovi=plan.map(p=>({id:uid(),fornitore:p.forn,dataOrdine:p.dataOrdine,dataArrivo:p.dataArrivo,dataCarico:p.dataArrivo,
    numeroFattura:p.fatt||"",note:"Ricostruito da carichi",stato:"caricato",sconto:0,referenze:p.referenze}));
  orders=[...orders,...nuovi];
  scheduleSave(); clearTimeout(saveTimer); _flushSave();
  notify(`${nuovi.length} ordini ricostruiti da ${carichi.length} carichi (backup scaricato)`,"ok");
  if(section==="ordini"||section==="dashboard") render();
  return {creati:nuovi.length,carichi:carichi.length};
}

// ── BACKFILL SKU ─────────────────────────────────────────────────────────────────
// Assegna un SKU alle referenze che ne sono prive, in ordine d'inserimento,
// proseguendo dal numero massimo esistente. Immutabile una volta assegnato.
//   backfillSku()      → DRY-RUN (nessuna scrittura)
//   backfillSku(true)  → APPLICA (backup JSON automatico prima di scrivere)
function backfillSku(apply=false){
  let mx=0; wines.forEach(w=>{const n=_skuNum(w.sku); if(n>mx)mx=n;});
  const plan=[];
  wines.forEach(w=>{ if(!w.sku){ mx++; plan.push({id:w.id,vino:w.nome,produttore:w.produttore,sku:SKU_PREFIX+String(mx).padStart(4,"0")}); } });
  console.log(`[BACKFILL SKU] apply=${apply} — ${plan.length} referenze senza SKU su ${wines.length}`);
  if(plan.length) console.table(plan);
  if(!apply){ console.log("Dry-run: nessuna scrittura. Rilancia backfillSku(true) per assegnare (backup automatico)."); return {daAssegnare:plan.length}; }
  if(!plan.length){ notify("SKU: tutte le referenze ne hanno già uno","ok"); return {assegnati:0}; }
  try{ exportBackupJSON(); }catch(e){ console.warn("Backup JSON non riuscito:",e); }
  const map=Object.fromEntries(plan.map(p=>[p.id,p.sku]));
  wines=wines.map(w=> map[w.id]?{...w,sku:map[w.id]}:w );
  scheduleSave(); clearTimeout(saveTimer); _flushSave();
  notify(`SKU assegnati a ${plan.length} referenze (backup scaricato)`,"ok");
  if(section==="inventario") render();
  return {assegnati:plan.length};
}

// ── DRILL-DOWN FORNITORE (plancia → click su riga classifica) ────────────────────
// Scompone il "Totale Speso" di un fornitore nei singoli carichi, raggruppati per
// bolla/fattura (o data), e aggancia gli ordini reali collegati (match su fattura).
function drillFornitore(encForn){
  const forn=decodeURIComponent(encForn||"");
  const EPOCH="2026-01-01";
  const _pf=v=>parseFloat(v)||0;
  const wineMap=Object.fromEntries(wines.map(w=>[w.id,w]));
  const _key=m=>(((m.fornitore||wineMap[m.wineId]?.distributore||"").trim())||"Fornitore Sconosciuto");
  const carichi=movements.filter(m=>!m.deleted&&m.tipo==="carico"&&(m.data||"")>=EPOCH&&_key(m)===forn);
  const groups={};
  carichi.forEach(m=>{
    const w=wineMap[m.wineId];
    const pLot=_pf(m.prezzoAcqLotto); const p=pLot||_pf(w?.prezzoAcq); const iva=(parseInt(w?.iva)||22)/100; const q=parseInt(m.qty)||0;
    const imp=p*(1+iva)*q;
    const gk=String(m.fattura||("(senza fattura) "+(m.data||"—")));
    const g=groups[gk]||(groups[gk]={fattura:m.fattura||"",data:m.data||"",bt:0,tot:0,righe:[]});
    g.bt+=q; g.tot+=imp; if((m.data||"")>g.data) g.data=m.data||g.data;
    g.righe.push({vino:m.wineName,annata:w?.annata||"",qty:q,imp,pAcq:p,manca:pLot<=0,note:m.note||""});
  });
  const ordByFatt={};
  (orders||[]).forEach(o=>{[o.numeroFattura,o.fattura].forEach(f=>{const k=String(f||"").trim();if(k)(ordByFatt[k]=ordByFatt[k]||[]).push(o);});});
  const groupArr=Object.values(groups).sort((a,b)=>(b.data||"").localeCompare(a.data||""));
  const tot=groupArr.reduce((s,g)=>s+g.tot,0), bt=groupArr.reduce((s,g)=>s+g.bt,0);
  const _statoLabel={attesa:"in attesa",confermato_pendente:"ricevuto da caricare",caricato:"caricato",annullato:"annullato"};

  const groupsHtml=groupArr.map(g=>{
    const ord=(ordByFatt[String(g.fattura).trim()]||[]);
    const ordBadge=ord.length?`<span style="font-size:11px;padding:1px 7px;border-radius:4px;background:rgba(0,122,255,.14);border:1px solid rgba(0,122,255,.4);color:#7cc0ff;white-space:nowrap">${ic("link")} ${ord.length} ordine${ord.length>1?"i":""} · ${h(_statoLabel[ord[0].stato]||ord[0].stato||"—")}</span>`
      : (g.fattura?`<span style="font-size:11px;padding:1px 7px;border-radius:4px;background:rgba(var(--amber-rgb,255,159,10),.1);border:1px solid rgba(var(--amber3-rgb,180,83,9),.4);color:var(--amber);white-space:nowrap">nessun ordine collegato</span>`:"");
    const righeHtml=g.righe.map(r=>`<div style="display:flex;gap:10px;align-items:baseline;padding:4px 0;font-size:13px;border-top:1px dashed var(--border)">
        <span style="flex:1;min-width:0;color:var(--txt2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${h(r.vino)}${r.annata?` <span style="color:var(--txt4)">${h(r.annata)}</span>`:""}${r.manca?` <span title="costo lotto mancante: stima su costo scheda" style="color:var(--amber);font-size:11px">${ic("alert")}</span>`:""}</span>
        <span style="font-family:'Montserrat',sans-serif;color:var(--txt3);white-space:nowrap">${fmtN(r.qty,0)}bt × ${fmt(r.pAcq)}</span>
        <span style="font-family:'Montserrat',sans-serif;color:var(--amber);white-space:nowrap;min-width:70px;text-align:right">${fmt(r.imp)}</span>
      </div>`).join("");
    return `<div style="padding:10px 14px;border:1px solid var(--border);border-radius:8px;margin-bottom:10px;background:var(--bg2)">
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:6px">
        <span style="font-size:13px;color:var(--txt1);font-weight:600">${g.fattura?(ic("receipt")+" "+h(g.fattura)):"(senza fattura)"}</span>
        <span style="font-size:12px;color:var(--txt4)">${h(g.data||"—")}</span>
        ${ordBadge}
        <span style="margin-left:auto;font-family:'Montserrat',sans-serif;color:var(--amber);font-size:.95rem">${fmt(g.tot)}</span>
      </div>
      <div style="font-size:12px;color:var(--txt4);margin-bottom:2px">${fmtN(g.bt,0)} bottiglie</div>
      ${righeHtml}
    </div>`;
  }).join("");

  const old=document.getElementById("forn-drill-backdrop"); if(old) old.remove();
  const bd=document.createElement("div");
  bd.id="forn-drill-backdrop";
  bd.style.cssText="position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:9999;display:flex;align-items:flex-start;justify-content:center;padding:40px 16px;overflow:auto";
  bd.onclick=e=>{ if(e.target===bd) bd.remove(); };
  bd.innerHTML=`<div style="background:var(--bg1,#14110d);border:1px solid var(--border);border-radius:14px;max-width:640px;width:100%;padding:20px 22px;box-shadow:0 20px 60px rgba(0,0,0,.5)">
    <div style="display:flex;align-items:flex-start;gap:12px;margin-bottom:14px">
      <div style="flex:1;min-width:0">
        <div style="font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:var(--txt4);margin-bottom:4px">Dettaglio fornitore · da ${EPOCH.slice(0,4)}</div>
        <div style="font-size:1.2rem;color:var(--txt1);font-family:'Montserrat',sans-serif;font-weight:300">${h(forn)}</div>
        <div style="font-size:12px;color:var(--txt3);margin-top:4px">${fmt(tot)} · ${fmtN(bt,0)} bottiglie · ${groupArr.length} boll${groupArr.length===1?"a":"e"}/date</div>
      </div>
      <button onclick="document.getElementById('forn-drill-backdrop').remove()" style="background:none;border:1px solid var(--border2);color:var(--txt3);font-size:16px;line-height:1;padding:4px 10px;cursor:pointer;border-radius:8px">${ic("x")}</button>
    </div>
    <div style="max-height:60vh;overflow:auto">${groupsHtml||'<div style="padding:24px;text-align:center;color:var(--txt4);font-size:13px">Nessun carico trovato.</div>'}</div>
  </div>`;
  document.body.appendChild(bd);
}

function exportFornitoriCSV(){
  const dateStr=new Date().toLocaleDateString("it-IT");
  const wineMap=Object.fromEntries(wines.map(w=>[w.id,w]));
  const EPOCH="2026-01-01";
  const carichi=movements.filter(m=>_isAcquisto(m)&&(m.data||"")>=EPOCH)
    .sort((a,b)=>(a.data||"").localeCompare(b.data||""));
  const clean=s=>String(s??"").replace(/[;,\r\n]+/g," ").trim(); // pulizia virgole/pv interne
  const headers=["Data","Fornitore","ID_Ordine","Bottiglie_Totali","Totale_Speso_Euro"];
  let tQ=0,tT=0;
  const rows=carichi.map(m=>{
    const w=wineMap[m.wineId];
    const forn=clean((m.fornitore||w?.distributore||"").trim()||"Fornitore Sconosciuto");
    const p=costoCarico(m,w);
    const iva=(parseInt(w?.iva)||22)/100;
    const q=parseInt(m.qty)||0;
    const tot=p*(1+iva)*q;
    tQ+=q; tT+=tot;
    return [m.data||"",forn,clean(m.fattura||m.data||"—"),q,fmtN(tot,2)];
  });
  dlCSV(toCSV([headers,...rows,[],["","","TOTALE",tQ,fmtN(tT,2)]]),`fornitori_${EPOCH.slice(0,4)}_al_${dateStr.replace(/\//g,"-")}.csv`);
  notify("Report fornitori esportato");
}
function exportFallateCSV(){
  const dateStr=new Date().toLocaleDateString("it-IT");
  const wineMap=Object.fromEntries(wines.map(w=>[w.id,w]));
  const sorted=[...fallate].sort((a,b)=>(a.data||"").localeCompare(b.data||""));
  const headers=["Data","Nome Vino","Produttore","Nazione","Tipologia","Annata","Qtà","Costo/bt","IVA %","Val.Costo Perdita","IVA su Perdita","Val.Totale Perdita","Motivazione","Note"];
  let tQ=0,tC=0,tI=0;
  const rows=sorted.map(f=>{const w=wineMap[f.wineId];const p=parseFloat(w?.prezzoAcq)||0;const iva=parseInt(w?.iva)||22;const vc=p*f.qty;const iv=vc*(iva/100);tQ+=f.qty;tC+=vc;tI+=iv;return [f.data,f.wineName,f.produttore||"",w?.nazione||"",w?.tipologia||"",w?.annata||"",f.qty,fmtN(p),iva+"%",fmtN(vc),fmtN(iv),fmtN(vc+iv),f.motivo,f.note||""];});
  // M6: allinea riga totali alle 14 colonne dell'header (Data,Nome,Prod,Naz,Tipo,Annata,Qtà,Costo/bt,IVA%,ValCosto,IVAPerdita,Totale,Motivo,Note)
  dlCSV(toCSV([headers,...rows,[],["","","","","","",tQ,"","",fmtN(tC),fmtN(tI),fmtN(tC+tI),"",""]]),`registro_fallate_${dateStr.replace(/\//g,"-")}.csv`);
  notify("Fallate esportate");
}
function exportMovimentiCSV(){
  const dateStr=new Date().toLocaleDateString("it-IT");
  const wineMap=Object.fromEntries(wines.map(w=>[w.id,w]));
  const sorted=[...movements].sort((a,b)=>(a.data||"").localeCompare(b.data||""));
  const headers=["Data","Tipo","N° Fattura","Fornitore","Nome Vino","Produttore","Nazione","Annata","Qtà","P.Acq/bt","IVA%","Valore Mov.","Ricavo Vino","Servizio","Ricavo Totale","Note"];
  const rows=sorted.map(m=>{const w=wineMap[m.wineId];
    // M7: per scarichi usa costoUnitarioIva snapshot; per carichi usa prezzoAcqLotto del lotto
    const p=m.tipo==="scarico"
      ? (m.costoUnitarioIva || parseFloat(w?.prezzoAcq)||0)
      : _isRettifica(m.tipo) ? 0
      : (costoCarico(m,w));
    const ric=m.tipo==="scarico"?calcRicavoMovimento(m,w):0;
    const srv=calcServizioMovimento(m);
    return [m.data,(m.tipo||"").toUpperCase(),m.fattura||"",m.fornitore||"",m.wineName,m.produttore||"",m.nazione||w?.nazione||"",w?.annata||"",_movVis(m).s+m.qty,fmtN(p),(parseInt(w?.iva)||22)+"%",fmtN(p*m.qty),m.tipo==="scarico"?fmtN(ric):"",srv?fmtN(srv):"",m.tipo==="scarico"?fmtN(ric+srv):"",m.note||""];});
  dlCSV(toCSV([headers,...rows]),`movimenti_${dateStr.replace(/\//g,"-")}.csv`);
  notify("Movimenti esportati");
}
// ─── MODALITÀ MOBILE ─────────────────────────────────────────────────────────

// ── CSS injection per classi mobile ──────────────────────────────────────────
// Le classi mob-step-btn, mob-confirm-btn, mob-acc-* non sono in index.html CSS
// (refactoring incrementale). Le iniettiamo qui una volta sola al caricamento JS.
(function _injectMobCSS(){
  if(document.getElementById('cm-mob-css')) return; // già iniettato
  const style = document.createElement('style');
  style.id = 'cm-mob-css';
  style.textContent = `
/* ── Accordion tipologia ── */
.mob-acc-group { border-bottom: 1px solid var(--border); }
.mob-acc-header {
  width: 100%; display: flex; align-items: center; justify-content: space-between;
  padding: 12px 14px; background: var(--bg2); border: none; cursor: pointer;
  font-family: 'Montserrat', system-ui, sans-serif; gap: 8px;
  -webkit-tap-highlight-color: transparent;
}
.mob-acc-header:active { background: rgba(255,255,255,.06); }
.mob-acc-title {
  font-size:12px; font-weight: 700; letter-spacing: .18em; text-transform: uppercase;
  color: var(--amber); flex: 1; text-align: left;
}
.mob-acc-meta { font-size:12px; color: var(--txt4); flex-shrink: 0; }
.mob-acc-arrow { font-size:12px; color: var(--txt4); flex-shrink: 0; }
.mob-acc-body { background: var(--bg); }

/* ── Riga vino ── */
.mob-wine-sub {
  font-size:12px; color: var(--txt4); margin-top: 2px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}

/* ── Stepper quantità ── */
.mob-stepper {
  display: flex; align-items: center; gap: 0;
  border: 1px solid var(--border2); border-radius: 8px; overflow: hidden;
}
.mob-step-btn {
  min-width: 44px; min-height: 44px; width: 44px; height: 44px;
  display: flex; align-items: center; justify-content: center;
  font-size: 20px; font-weight: 300; background: var(--bg3); border: none;
  color: var(--txt2); cursor: pointer; font-family: inherit;
  -webkit-tap-highlight-color: transparent; user-select: none;
  transition: background .1s;
}
.mob-step-btn:active { background: rgba(var(--amber-rgb,255,159,10),.2); color: var(--amber); }
.mob-step-val {
  min-width: 32px; text-align: center; font-family: 'Montserrat', sans-serif;
  font-size: 1rem; font-weight: 500; color: var(--txt); padding: 0 4px;
  background: var(--bg3);
}

/* ── Bottone Scarica ── */
.mob-confirm-btn {
  min-height: 44px; padding: 0 16px; font-size:13px; font-weight: 700;
  letter-spacing: .04em; text-transform: uppercase; font-family: inherit;
  background: rgba(255,69,58,.15); border: 1px solid rgba(255,69,58,.35);
  color: #FF6B6B; cursor: pointer; border-radius: 8px;
  -webkit-tap-highlight-color: transparent; transition: background .1s;
  white-space: nowrap;
}
.mob-confirm-btn:active:not(:disabled) { background: rgba(255,69,58,.35); color: #fff; }
.mob-confirm-btn.disabled,
.mob-confirm-btn:disabled {
  opacity: .3; cursor: not-allowed; background: var(--bg3);
  border-color: var(--border2); color: var(--txt4);
}

/* ── Scrollbar sottile inv-scroll-body (Webkit / macOS overlay) ── */
#inv-scroll-body::-webkit-scrollbar { width: 5px; }
#inv-scroll-body::-webkit-scrollbar-track { background: transparent; }
#inv-scroll-body::-webkit-scrollbar-thumb { background: var(--border2); border-radius: 3px; }
#inv-scroll-body::-webkit-scrollbar-thumb:hover { background: var(--txt4); }

/* ── Tab Bar Scarico / Storico ── */
#mob-tab-bar {
  display: flex; border-bottom: 1px solid var(--border);
  background: var(--bg2); flex-shrink: 0;
}
.mob-tab-btn {
  flex: 1; padding: 12px 0; font-size:13px; font-weight: 600;
  letter-spacing: .06em; text-transform: uppercase; border: none;
  background: none; color: var(--txt3); cursor: pointer;
  font-family: 'Montserrat', system-ui, sans-serif;
  border-bottom: 2px solid transparent; transition: color .15s, border-color .15s;
  -webkit-tap-highlight-color: transparent;
}
.mob-tab-btn.active { color: var(--amber); border-bottom-color: var(--amber); }
#mob-scarico-pane, #mob-storico-pane { flex: 1; overflow: hidden; display: flex; flex-direction: column; }
#mob-storico-pane { display: none; }

/* ── Storico rows ── */
#mob-storico-list { flex: 1; overflow-y: auto; -webkit-overflow-scrolling: touch; }
.mob-stor-row {
  display: flex; align-items: center; gap: 10px;
  padding: 13px 14px; border-bottom: 1px solid var(--border);
  transition: background .1s;
}
.mob-stor-row.annullato { opacity: .38; }
.mob-stor-row:active:not(.annullato) { background: rgba(255,255,255,.04); }
.mob-stor-info { flex: 1; min-width: 0; }
.mob-stor-name {
  font-size: 13px; font-weight: 600; color: var(--txt);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.mob-stor-meta { font-size:12px; color: var(--txt4); margin-top: 2px; }
.mob-stor-qty {
  font-size: 18px; font-weight: 700; font-family: 'Montserrat', sans-serif;
  color: var(--txt2); min-width: 28px; text-align: center; flex-shrink: 0;
}
.mob-stor-actions { display: flex; gap: 6px; flex-shrink: 0; }
.mob-stor-btn {
  min-height: 36px; min-width: 36px; padding: 0 10px;
  font-size:12px; font-weight: 700; letter-spacing: .04em;
  text-transform: uppercase; font-family: inherit; border-radius: 8px;
  border: 1px solid; cursor: pointer; background: none;
  -webkit-tap-highlight-color: transparent; transition: background .1s, opacity .1s;
  display: flex; align-items: center; justify-content: center;
}
.mob-stor-btn-edit {
  color: var(--amber); border-color: rgba(var(--amber-rgb,255,159,10),.35);
  background: rgba(var(--amber-rgb,255,159,10),.08);
}
.mob-stor-btn-edit:active { background: rgba(var(--amber-rgb,255,159,10),.25); }
.mob-stor-btn-del {
  color: #FF6B6B; border-color: rgba(255,69,58,.3);
  background: rgba(255,69,58,.08);
}
.mob-stor-btn-del:active { background: rgba(255,69,58,.28); }
.mob-stor-btn:disabled { opacity: .3; cursor: not-allowed; }
.mob-stor-annullato-badge {
  font-size:11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase;
  color: var(--txt4); border: 1px solid var(--border2); border-radius: 4px; padding: 2px 6px;
}
.mob-stor-empty {
  padding: 48px 24px; text-align: center; color: var(--txt4);
  font-size:13px; line-height: 2;
}

/* ── Bottom sheet modifica qty ── */
#mob-edit-sheet {
  position: fixed; bottom: 0; left: 0; right: 0; z-index: 9999;
  background: var(--bg2); border-radius: 20px 20px 0 0;
  box-shadow: 0 -8px 40px rgba(0,0,0,.45);
  padding: 0 0 env(safe-area-inset-bottom,16px);
  transform: translateY(100%); transition: transform .28s cubic-bezier(.32,.72,0,1);
  pointer-events: none;
}
#mob-edit-sheet.open { transform: translateY(0); pointer-events: all; }
.mob-sheet-handle {
  width: 36px; height: 4px; background: var(--border2); border-radius: 2px;
  margin: 10px auto 0;
}
.mob-sheet-title {
  font-size:12px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase;
  color: var(--txt3); text-align: center; padding: 14px 20px 0;
}
.mob-sheet-wine {
  font-size: 15px; font-weight: 600; color: var(--txt); text-align: center;
  padding: 6px 20px 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.mob-sheet-stepper {
  display: flex; align-items: center; justify-content: center; gap: 0;
  margin: 20px auto; width: 180px;
  border: 1px solid var(--border2); border-radius: 12px; overflow: hidden;
}
.mob-sheet-step-btn {
  width: 56px; height: 56px; font-size: 26px; font-weight: 300;
  background: var(--bg3); border: none; color: var(--txt2); cursor: pointer;
  font-family: inherit; -webkit-tap-highlight-color: transparent;
  display: flex; align-items: center; justify-content: center;
  transition: background .1s;
}
.mob-sheet-step-btn:active { background: rgba(var(--amber-rgb,255,159,10),.2); color: var(--amber); }
#mob-sheet-val {
  flex: 1; text-align: center; font-size: 22px; font-weight: 700;
  font-family: 'Montserrat', sans-serif; color: var(--txt);
  background: var(--bg3);
}
.mob-sheet-actions {
  display: flex; gap: 10px; padding: 0 16px 16px;
}
.mob-sheet-cancel {
  flex: 1; height: 50px; border-radius: 12px; border: 1px solid var(--border2);
  background: var(--bg3); color: var(--txt3); font-size: 14px; font-weight: 600;
  font-family: inherit; cursor: pointer; -webkit-tap-highlight-color: transparent;
}
.mob-sheet-confirm {
  flex: 2; height: 50px; border-radius: 12px; border: none;
  background: var(--amber); color: #000; font-size: 14px; font-weight: 700;
  font-family: inherit; cursor: pointer; letter-spacing: .02em;
  -webkit-tap-highlight-color: transparent;
}
#mob-sheet-overlay {
  position: fixed; inset: 0; z-index: 9998; background: rgba(0,0,0,.4);
  display: none; backdrop-filter: blur(2px);
}
#mob-sheet-overlay.open { display: block; }

/* ── Storico header totale serata ── */
.mob-stor-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 10px 14px; background: var(--bg2); border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}
.mob-stor-header-label { font-size:12px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; color: var(--txt4); }
.mob-stor-header-val { font-size: 13px; font-weight: 700; color: var(--txt); font-family: 'Montserrat', sans-serif; }

/* ── FIX troncamento nome: fino a 2 righe invece di ellissi su 1 ── */
.mob-wine-info { min-width: 0; flex: 1; }
.mob-wine-name {
  white-space: normal; overflow: hidden;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
  line-height: 1.25; word-break: break-word;
}
/* indicatore SOLA LETTURA nella lista scarico (toggle sta nella scheda Fresco) */
.mob-fresco-flag {
  display: inline-block; margin-left: 6px; font-size: .92em; vertical-align: baseline;
  color: #4fc3f7; text-shadow: 0 0 5px rgba(79,195,247,.6);
}
/* confirm scarico: da "Scarica" a compatto, ma tap target pieno */
.mob-confirm-btn { min-width: 46px; padding: 0 12px; font-size: 20px; letter-spacing: 0; }

/* ── SCHEDA FRESCO ── */
#mob-fresco-pane { flex: 1; overflow: hidden; display: none; flex-direction: column; }
#mob-fresco-list { flex: 1; overflow-y: auto; -webkit-overflow-scrolling: touch; }
.mob-fresco-row {
  display: flex; align-items: center; gap: 12px;
  padding: 12px 14px; border-bottom: 1px solid var(--border);
}
.mob-fresco-info { flex: 1; min-width: 0; }
.mob-fresco-name {
  font-size: 14px; font-weight: 600; color: var(--txt);
  line-height: 1.25; word-break: break-word;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.mob-fresco-sub { font-size:12px; color: var(--txt4); margin-top: 2px; }
.mob-fresco-toggle {
  flex-shrink: 0; min-width: 92px; min-height: 44px; border-radius: 10px;
  display: flex; align-items: center; justify-content: center; gap: 7px;
  font-size:13px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase;
  font-family: inherit; cursor: pointer; border: 1px solid; transition: all .12s;
  -webkit-tap-highlight-color: transparent;
}
.mob-fresco-toggle .fx { font-size: 17px; line-height: 1; }
.mob-fresco-toggle.off { background: var(--bg3); border-color: var(--border2); color: var(--txt4); }
.mob-fresco-toggle.off .fx { opacity: .45; }
.mob-fresco-toggle.on {
  background: rgba(48,209,88,.15); border-color: rgba(48,209,88,.5); color: #30D158;
}
.mob-fresco-toggle.on .fx { color: #4fc3f7; text-shadow: 0 0 6px rgba(79,195,247,.7); }
.mob-fresco-toggle:active { transform: scale(.96); }
.mob-ric-box { margin: 10px 12px 6px; border: 1px solid rgba(79,195,247,.45); border-radius: 12px; background: rgba(79,195,247,.07); overflow: hidden; }
.mob-ric-head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; font-size: 13px; font-weight: 700; color: #4fc3f7; }
.mob-ric-head .sp { flex: 1; }
.mob-ric-all { background: none; border: 1px solid rgba(79,195,247,.5); color: #4fc3f7; border-radius: 8px; padding: 5px 9px; font-size: 12px; font-weight: 600; }
.mob-ric-row { display: flex; align-items: center; gap: 10px; padding: 9px 12px; border-top: 1px solid var(--border); }
.mob-ric-info { flex: 1; min-width: 0; }
.mob-ric-sub { font-size: 12px; color: var(--txt4); margin-top: 2px; }
.mob-ric-ok { flex-shrink: 0; display: flex; align-items: center; gap: 5px; background: var(--bg3); border: 1px solid var(--border2); color: var(--txt2); border-radius: 9px; padding: 8px 10px; font-size: 12px; font-weight: 600; }
.mob-ric-ok:active { transform: scale(.96); }
  `;
  document.head.appendChild(style);
})();

function _isMobile(){
  if(_isStaff()) return true; // account dipendente: sempre Inventario Rapido
  // Considera mobile se larghezza < 768px OPPURE se è un dispositivo touch con schermo piccolo
  const w = window.innerWidth || document.documentElement.clientWidth;
  const isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
  return w < 768 || (isTouch && w < 1024);
}

function enterMobileMode(){
  _mobActive = true;
  const _xb=document.getElementById("mob-exit-btn");
  if(_xb){
    if(_isStaff()){ _xb.textContent="Esci"; _xb.title=authWhoAmI()||""; _xb.onclick=function(e){ e.preventDefault(); authSignOut(); }; }
    else if(CONFIG.authEmail){ _xb.title=authWhoAmI()||""; }
  }
  document.getElementById("mob-screen").style.display = "flex";
  document.getElementById("app").style.display = "none";

  // Inietta tab bar + storico pane se non già presenti
  if(!document.getElementById("mob-tab-bar")){
    _injectMobStoricoDom();
  }

  _renderMobLog();
  _renderMobStorico();
  // Carica subito il backup locale (se esiste) così la lista appare immediatamente.
  _loadLocalBackup();
  if(wines.length > 0){
    _renderMobList();
  } else {
    // Nessun dato locale: mostra messaggio di attesa esplicito
    const list = document.getElementById("mob-list");
    if(list) list.innerHTML = `<div style="text-align:center;padding:48px 24px;color:var(--txt4);font-size:13px;line-height:2">${ic("clock")} Connessione a Supabase…<br><span style="font-size:12px;color:var(--txt4);opacity:.6">Attendere qualche secondo</span></div>`;
  }
}

function exitMobileMode(){
  if(_isStaff()){ notify("Il tuo account può usare solo Scarico e Fresco","err"); return; }
  _mobActive = false;
  document.getElementById("mob-screen").style.display = "none";
  const app = document.getElementById("app");
  app.classList.remove("hidden");
  app.style.display = "flex";
  _hideMobToast();
}

function mobFilter(q){
  _mobQuery = q.toLowerCase().trim();
  if(_mobView === "fresco") _renderMobFrescoList();
  else if(_mobView === "storico") _renderMobStorico();
  else _renderMobList();
}

function _renderMobList(){
  const q = _mobQuery;
  const filtered = wines.filter(w => {
    const giac = parseInt(w.giacenza)||0;
    if(giac <= 0 && !((parseInt(w.caliciAperta)||0)>0 && (parseInt(w.caliciAperta)||0)<_caliciBt(w))) return false;
    if(!q) return true;
    const hay = w.nome+" "+w.produttore+" "+(w.annata||"")+" "+(w.denominazione||"")+" "+(w.tipologia||"")+" "+(w.vitigni||"")+" "+(w.regione||"")+" "+(w.nazione||"");
    return _fuzzyMatch(q, hay, w.sku);
  });

  const list = document.getElementById("mob-list");
  const empty = document.getElementById("mob-empty");
  if(!list) return;

  if(filtered.length === 0){
    list.innerHTML = "";
    empty.style.display = "block";
    empty.textContent = q ? "Nessun vino trovato" : "Nessun vino disponibile in cantina";
    return;
  }
  empty.style.display = "none";

  // Raggruppa per tipologia seguendo ordine TIPOLOGIE
  const groups = {};
  TIPOLOGIE.forEach(t => { groups[t] = []; });
  filtered.forEach(w => {
    const t = w.tipologia || "Altro";
    if(!groups[t]) groups[t] = [];
    groups[t].push(w);
  });

  // Inizializza accordion: aperto di default se non ancora impostato
  TIPOLOGIE.forEach(t => {
    if(_mobAccordionOpen[t] === undefined) _mobAccordionOpen[t] = true;
  });

  let html = "";
  TIPOLOGIE.forEach(t => {
    const grp = groups[t];
    if(!grp || grp.length === 0) return;
    grp.sort((a,b) => a.nome.localeCompare(b.nome));

    const isOpen = _mobAccordionOpen[t] !== false;
    html += `<div class="mob-acc-group">
      <button class="mob-acc-header" onclick="mobToggleAccordion(${JSON.stringify(t)})">
        <span class="mob-acc-title">${h(t.toUpperCase())}</span>
        <span class="mob-acc-meta">${grp.length} ${grp.length===1?"referenza":"referenze"} &nbsp; ${grp.reduce((s,w)=>s+(parseInt(w.giacenza)||0),0)} bt</span>
        <span class="mob-acc-arrow">${isOpen?"▲":"▼"}</span>
      </button>`;

    if(isOpen){
      html += `<div class="mob-acc-body">`;
      grp.forEach(w => {
        const giac = parseInt(w.giacenza)||0;
        const sg = _getSoglie(w.id);
        const gClass = giac <= 0 ? "zero" : giac <= sg.min ? "low" : "";
        const qty = _mobSteppers[w.id] || 1;
        const canScarica = giac >= qty;
        html += `<div class="mob-wine-row" data-mob-id="${w.id}">
          <div class="mob-wine-info">
            <div class="mob-wine-name">${h(w.nome)}${w.annata ? `<span class="mob-wine-annata"> ${h(w.annata)}</span>` : ""}${w.inFresco ? ` <span class="mob-fresco-flag" title="In fresco">${ic("snow")}</span>` : ""}</div>
            ${w.produttore || w.denominazione ? `<div class="mob-wine-sub">${[w.produttore,w.denominazione].filter(Boolean).map(s=>h(s)).join(" — ")}</div>` : ""}
          </div>
          <div class="mob-wine-right">
            <span class="mob-giacenza ${gClass}" id="mob-giac-${w.id}">${giac}</span>
            <div class="mob-stepper">
              <button class="mob-step-btn" onclick="mobStepChange('${w.id}',-1)" aria-label="Diminuisci">−</button>
              <span class="mob-step-val" id="mob-step-${w.id}">${qty}</span>
              <button class="mob-step-btn" onclick="mobStepChange('${w.id}',1)" aria-label="Aumenta">+</button>
            </div>
            ${(parseFloat(w.prezzoCalice)||0)>0 ? (()=>{ const cp=_caliciBt(w), ap=parseInt(w.caliciAperta)||0, open=ap>0&&ap<cp, can=open||giac>0;
              return `<button class="mob-step-btn" style="width:auto;padding:0 10px;font-size:12px;letter-spacing:.04em${can?"":";opacity:.4"}" onclick="registraCaliceMobile('${w.id}')" ${can?"":"disabled"} title="Scarica 1 calice${open?` — aperta ${ap}/${cp}`:""}">Calice${open?` ${ap}/${cp}`:""}</button>`; })() : ""}
            ${w.sfuso && (parseFloat(w.prezzoQuartino)||0)>0 ? (()=>{ const cp=_caliciBt(w), ap=parseInt(w.caliciAperta)||0, open=ap>0&&ap<cp, can=open||giac>0;
              return `<button class="mob-step-btn" style="width:auto;padding:0 10px;font-size:12px;letter-spacing:.04em${can?"":";opacity:.4"}" onclick="registraCaliceMobile('${w.id}',1,true)" ${can?"":"disabled"} title="Scarica 1 quartino${open?` — aperta ${ap}/${cp} calici`:""}">Quartino</button>`; })() : ""}
            <button class="mob-confirm-btn${canScarica?"":" disabled"}" onclick="mobScaricaConfirm('${w.id}')" ${canScarica?"":"disabled"} aria-label="Scarica" title="Scarica">${ic("check")}</button>
          </div>
        </div>`;
      });
      html += `</div>`;
    }
    html += `</div>`;
  });

  list.innerHTML = html;
}

function mobToggleAccordion(tipo){
  _mobAccordionOpen[tipo] = !(_mobAccordionOpen[tipo] !== false);
  _renderMobList();
}

function mobStepChange(wineId, delta){
  const cur = _mobSteppers[wineId] || 1;
  const wine = wines.find(w => w.id === wineId);
  const maxGiac = wine ? (parseInt(wine.giacenza)||0) : 999;
  const next = Math.max(1, Math.min(cur + delta, maxGiac));
  _mobSteppers[wineId] = next;
  const el = document.getElementById("mob-step-"+wineId);
  if(el) el.textContent = next;
  const rowEl = el && el.closest(".mob-wine-row");
  const btn = rowEl && rowEl.querySelector(".mob-confirm-btn");
  if(btn){
    const canScarica = maxGiac >= next;
    btn.disabled = !canScarica;
    btn.classList.toggle("disabled", !canScarica);
  }
}

function mobScaricaConfirm(wineId){
  const qty = _mobSteppers[wineId] || 1;
  _mobSteppers[wineId] = 1;
  registraMovimentoMobileQty(wineId, -qty);
}

// Versione ottimistica non-await: aggiorna UI subito, sync in background
function registraMovimentoMobileQty(wineId, delta){
  if(!_syncGate("Movimento rapido")) return;
  _hideMobToast();
  const wine = wines.find(w => w.id === wineId);
  if(!wine) return;
  const qty = Math.abs(delta);
  if(delta < 0 && wine.giacenza < qty) return;

  const prevGiacenza = wine.giacenza;
  const prevLots = JSON.parse(JSON.stringify(wine.lots||[]));
  const tipo = delta > 0 ? "carico" : "scarico";
  const dateStr = today();
  // Lo scarico appartiene alla giornata di servizio (serata precedente, salvo
  // turni diurni); il carico resta datato al giorno in cui entra la merce.
  const dataMov = tipo === "scarico" ? _dataServizioDefault() : dateStr;
  const fattura = `MOB-${dateStr}`;
  const movId = uid();

  // 1. Aggiornamento immediato in memoria
  wines = wines.map(w => {
    if(w.id !== wineId) return w;
    if(delta > 0){
      const pAcq = parseFloat(w.prezzoAcq)||0;
      const newLot = {id:uid(), data:dateStr, fattura, fornitore:"", prezzoAcq:pAcq, iva:w.iva, qtyCaricata:qty, qtyRimanente:qty};
      return {...w, giacenza:w.giacenza+qty, lots:[...(w.lots||[]),newLot]};
    } else {
      let rem = qty;
      const updLots = (w.lots||[]).map(l => {
        if(rem<=0||l.qtyRimanente<=0) return l;
        const c = Math.min(rem,l.qtyRimanente); rem-=c;
        return {...l, qtyRimanente:l.qtyRimanente-c};
      });
      _fifoShort(w.id, w.nome, rem);
    return {...w, giacenza:w.giacenza-qty, lots:updLots};
    }
  });
  const newMov = {id:movId, wineId, wineName:wine.nome, produttore:wine.produttore,
    tipo, qty, data:dataMov, fattura, fornitore:"", note:"[mobile]", ts:Date.now(), nazione:wine.nazione||"",
    ...(tipo==="scarico" ? {costoUnitarioIva:calcCostoIvaBottiglia(wine), servizio:_servizioSnap(dataMov), prezzoCartaSnap:parseFloat(wine.prezzoCarta)||0} : {})};
  movements = [newMov, ...movements];

  // 2. Aggiornamento ottimistico UI (solo il valore giacenza, senza re-render completo)
  const giacEl = document.getElementById("mob-giac-"+wineId);
  const newGiac = parseInt(wines.find(w=>w.id===wineId)?.giacenza)||0;
  if(giacEl){
    giacEl.textContent = newGiac;
    const sg = _getSoglie(wineId);
    giacEl.className = "mob-giacenza" + (newGiac<=0?" zero":newGiac<=sg.min?" low":"");
  }
  // Aggiorna stepper max e bottone
  const stepEl = document.getElementById("mob-step-"+wineId);
  const rowEl = stepEl && stepEl.closest(".mob-wine-row");
  if(rowEl){
    const confirmBtn = rowEl.querySelector(".mob-confirm-btn");
    const curStep = _mobSteppers[wineId]||1;
    if(confirmBtn){
      const canNow = newGiac >= curStep;
      confirmBtn.disabled = !canNow;
      confirmBtn.classList.toggle("disabled",!canNow);
    }
    if(newGiac <= 0){
      // Rimuovi la riga se giacenza esaurita
      setTimeout(()=>{ if(rowEl.parentNode) rowEl.remove(); }, 300);
    }
  }

  // 3. Persist in background (non blocca la UI)
  _saveLocalBackup();
  scheduleSave();

  // 4. Log & toast
  const ts = new Date().toLocaleTimeString("it-IT",{hour:"2-digit",minute:"2-digit"});
  const desc = `Scaricato ${qty}× ${wine.nome}${wine.annata?" "+wine.annata:""}`;
  _mobLog = [{ts, desc, movId, wineId, qty, annullato:false, prevGiacenza, prevLots}, ..._mobLog];
  _renderMobLog();
  _mobUndoData = {wineId, delta, movId, prevGiacenza, prevLots};
  _showMobToast(desc);
  _renderMobStorico();
  updateSidebar();
}

function registraCaliceMobile(wineId, n, quartino){
  if(!_syncGate("Calice")) return;
  _hideMobToast();
  const wine = wines.find(w => w.id === wineId);
  if(!wine) return;
  n = Math.max(1, parseInt(n)||1);
  const qrt = !!quartino, nq = qrt ? n : 0;
  if(qrt){
    if(!wine.sfuso || !((parseFloat(wine.prezzoQuartino)||0)>0)){ notify("Prezzo al quartino mancante in scheda","err"); return; }
    n = nq * _quartinoUnits(wine);
  } else if(!((parseFloat(wine.prezzoCalice)||0)>0)){ notify("Prezzo al calice mancante in scheda","err"); return; }
  const p = _caliciPiano(wine, n);
  if(p.bt > (parseInt(wine.giacenza)||0)){ notify(`Nessuna bottiglia da aprire per ${wine.nome}`,"err"); return; }
  const prevGiacenza = wine.giacenza, prevLots = JSON.parse(JSON.stringify(wine.lots||[])), prevCalici = p.prima;
  const dateStr = today(), dataMov = _dataServizioDefault(), fattura = `MOB-${dateStr}`, movId = uid();
  const costo = calcCostoIvaBottiglia(wine);
  wines = wines.map(w => {
    if(w.id !== wineId) return w;
    let rem = p.bt;
    const updLots = (w.lots||[]).map(l => { if(rem<=0||l.qtyRimanente<=0) return l; const c=Math.min(rem,l.qtyRimanente); rem-=c; return {...l, qtyRimanente:l.qtyRimanente-c}; });
    _fifoShort(w.id, w.nome, rem);
    return {...w, giacenza:(parseInt(w.giacenza)||0)-p.bt, lots:updLots, caliciAperta:p.dopo};
  });
  const newMov = {id:movId, wineId, wineName:wine.nome, produttore:wine.produttore, tipo:"scarico", qty:p.bt,
    calici:n, caliciBt:p.cpb, caliciPrima:p.prima, caliciDopo:p.dopo,
    data:dataMov, fattura, fornitore:"", note:`[mobile] ${qrt?`${nq} quartin${nq>1?"i":"o"}`:`${n} calic${n>1?"i":"e"}`}${p.bt?` · aperta ${p.bt} bt`:""}`, ts:Date.now(), nazione:wine.nazione||"",
    costoUnitarioIva:costo, servizio:0, prezzoCartaSnap:parseFloat(wine.prezzoCarta)||0, prezzoCaliceSnap:parseFloat(wine.prezzoCalice)||0,
    ...(qrt?{quartini:nq, prezzoQuartinoSnap:parseFloat(wine.prezzoQuartino)||0}:{})};
  movements = [newMov, ...movements];
  _saveLocalBackup();
  scheduleSave();
  const ts = new Date().toLocaleTimeString("it-IT",{hour:"2-digit",minute:"2-digit"});
  const desc = `${qrt?"Quartino":"Calice"} ${wine.nome}${wine.annata?" "+wine.annata:""} · ${p.dopo}/${p.cpb}${p.bt?(wine.sfuso?" (nuovo contenitore aperto)":" (bottiglia aperta)"):""}`;
  _mobLog = [{ts, desc, movId, wineId, qty:p.bt, calici:n, annullato:false, prevGiacenza, prevLots, prevCalici}, ..._mobLog];
  _renderMobLog();
  _mobUndoData = {wineId, delta:-p.bt, movId, prevGiacenza, prevLots, prevCalici};
  _showMobToast(desc);
  _renderMobList();
  _renderMobStorico();
  updateSidebar();
}

function _renderMobLog(){
  const el = document.getElementById("mob-log");
  if(!el) return;
  const visible = _mobLog.filter(e => !e.annullato).slice(0,4);
  if(visible.length === 0){ el.innerHTML = `<div class="mob-log-item" style="color:var(--txt4)">Nessuna azione ancora</div>`; return; }
  el.innerHTML = visible.map(entry =>
    `<div class="mob-log-item"><span>${entry.ts}</span> — ${h(entry.desc)}</div>`
  ).join("");
}

async function registraMovimentoMobile(wineId, delta){
  if(!_syncGate("Movimento rapido")) return;
  _hideMobToast();

  const wine = wines.find(w => w.id === wineId);
  if(!wine){ return; }
  if(delta < 0 && wine.giacenza < 1){ return; }

  // Save undo snapshot
  const prevGiacenza = wine.giacenza;
  const prevLots = JSON.parse(JSON.stringify(wine.lots||[]));

  const tipo = delta > 0 ? "carico" : "scarico";
  const qty = Math.abs(delta);
  const dateStr = today();
  const dataMov = tipo === "scarico" ? _dataServizioDefault() : dateStr;
  const fattura = `MOB-${dateStr}`;

  // Update wine in memory
  wines = wines.map(w => {
    if(w.id !== wineId) return w;
    if(delta > 0){
      const pAcq = parseFloat(w.prezzoAcq)||0;
      const newLot = {id:uid(), data:dateStr, fattura, fornitore:"", prezzoAcq:pAcq, iva:w.iva, qtyCaricata:qty, qtyRimanente:qty};
      return {...w, giacenza:w.giacenza+qty, lots:[...(w.lots||[]),newLot]};
    } else {
      let rem = qty;
      const updLots = (w.lots||[]).map(l => {
        if(rem<=0||l.qtyRimanente<=0) return l;
        const c = Math.min(rem,l.qtyRimanente); rem-=c;
        return {...l, qtyRimanente:l.qtyRimanente-c};
      });
      _fifoShort(w.id, w.nome, rem);
    return {...w, giacenza:w.giacenza-qty, lots:updLots};
    }
  });

  const movId = uid();
  const newMov = {id:movId, wineId, wineName:wine.nome, produttore:wine.produttore,
    tipo, qty, data:dataMov, fattura, fornitore:"", note:"[mobile]", ts:Date.now(), nazione:wine.nazione||"",
    ...(tipo==="scarico" ? {costoUnitarioIva:calcCostoIvaBottiglia(wine), servizio:_servizioSnap(dataMov), prezzoCartaSnap:parseFloat(wine.prezzoCarta)||0} : {})};
  movements = [newMov, ...movements];

  // Persistenza tramite il path sicuro condiviso `_flushSave`:
  //  • GATE DI VERSIONE (non sovrascrive modifiche fatte da un'altra sessione)
  //  • MUTEX anti-concorrenza (scarichi rapidi ripetuti vengono serializzati)
  //  • scrive il BLOB giacenza = stato locale ACCUMULATO, poi i movimenti.
  // Il vecchio "read-before-write" rileggeva il blob remoto e riapplicava UN SOLO
  // delta su di esso: con scarichi rapidi/ripetuti sullo stesso vino i decrementi
  // locali già accumulati andavano persi → giacenza che "resuscitava". Risolto.
  _saveLocalBackup();
  if(_sb){ clearTimeout(saveTimer); await _flushSave(); }

  // Log entry
  const ts = new Date().toLocaleTimeString("it-IT",{hour:"2-digit",minute:"2-digit"});
  const desc = delta < 0
    ? `Scaricato 1× ${wine.nome}${wine.annata?" "+wine.annata:""}`
    : `Caricato 1× ${wine.nome}${wine.annata?" "+wine.annata:""}`;
  _mobLog = [{ts, desc, movId, wineId, qty:Math.abs(delta), annullato:false, prevGiacenza, prevLots}, ..._mobLog];
  _renderMobLog();

  // Store undo data
  _mobUndoData = {wineId, delta, movId, prevGiacenza, prevLots};

  // Show toast
  _showMobToast(desc);

  // Re-render list
  _renderMobList();
  _renderMobStorico();
  updateSidebar();
}

function _showMobToast(msg){
  const toast = document.getElementById("mob-toast");
  const msgEl = document.getElementById("mob-toast-msg");
  const bar = document.getElementById("mob-toast-bar");
  if(!toast||!msgEl||!bar) return;

  msgEl.textContent = (msg.startsWith("Scaricato") ? "" : "") + msg;
  toast.classList.add("visible");

  // Barra da 100% a 0 sulla finestra di undo (MOB_UNDO_MS)
  bar.style.transition = "none";
  bar.style.width = "100%";
  requestAnimationFrame(()=>{
    requestAnimationFrame(()=>{
      bar.style.transition = `width ${MOB_UNDO_MS/1000}s linear`;
      bar.style.width = "0%";
    });
  });

  clearTimeout(_mobToastTimer);
  _mobUndoDeadline = Date.now() + MOB_UNDO_MS;
  _mobToastTimer = setTimeout(()=>{ _hideMobToast(); _mobUndoData = null; }, MOB_UNDO_MS);
}

function _hideMobToast(){
  clearTimeout(_mobToastTimer);
  _mobToastTimer = null;
  const toast = document.getElementById("mob-toast");
  if(toast) toast.classList.remove("visible");
}

async function mobUndo(){
  if(!_mobUndoData || Date.now() > _mobUndoDeadline){ _mobUndoData = null; _hideMobToast(); return; }
  _hideMobToast();
  const {wineId, prevGiacenza, prevLots, movId, prevCalici} = _mobUndoData;
  _mobUndoData = null;

  // Restore wine
  wines = wines.map(w => w.id===wineId ? {...w, giacenza:prevGiacenza, lots:prevLots, ...(prevCalici!=null?{caliciAperta:prevCalici}:{})} : w);
  // Remove movement
  movements = movements.filter(m => m.id !== movId);

  // Write to Supabase immediately
  _saveLocalBackup();
  if(_sb){ clearTimeout(saveTimer); await _flushSave(); }

  // Log undo
  const ts = new Date().toLocaleTimeString("it-IT",{hour:"2-digit",minute:"2-digit"});
  _mobLog = _mobLog.map(e => e.movId === movId ? {...e, annullato:true} : e);
  _mobLog = [{ts, desc:"Annullato", annullato:false, movId:null, wineId:null, qty:0}, ..._mobLog];
  _renderMobLog();
  _renderMobList();
  _renderMobStorico();
  updateSidebar();
}

// ─── MOBILE STORICO SCARICHI ──────────────────────────────────────────────────

var _mobView = "scarico"; // "scarico" | "storico"
var _sheetMovId = null;
var _sheetQty = 1;

function _injectMobStoricoDom(){
  const screen = document.getElementById("mob-screen");
  if(!screen) return;

  // Trova il contenitore principale del mob (primo child flex-col dopo header)
  // Struttura attesa: mob-screen > [mob-header] [mob-body/main-area]
  // Iniettiamo tab bar appena prima di mob-list (o del suo contenitore)
  const mobList = document.getElementById("mob-list");
  if(!mobList) return;

  // Wrap mob-list + mob-empty in un pane scarico
  const existingParent = mobList.parentNode;

  // Crea tab bar
  const tabBar = document.createElement("div");
  tabBar.id = "mob-tab-bar";
  tabBar.innerHTML = `
    <button class="mob-tab-btn active" id="mob-tab-scarico" onclick="mobSwitchView('scarico')">${ic("bottle")} Scarico</button>
    <button class="mob-tab-btn" id="mob-tab-fresco" onclick="mobSwitchView('fresco')">${ic("snow")} Fresco</button>
    <button class="mob-tab-btn" id="mob-tab-storico" onclick="mobSwitchView('storico')">${ic("clipboard")} Storico</button>`;

  // Crea storico pane
  const storicoPaneHTML = `
    <div id="mob-storico-pane">
      <div class="mob-stor-header">
        <span class="mob-stor-header-label">Serata</span>
        <span class="mob-stor-header-val" id="mob-stor-totale">0 bottiglie</span>
      </div>
      <div id="mob-storico-list"></div>
    </div>`;

  // Trova scarico pane (il contenitore di mob-list)
  // Avvolgi mobList e mob-empty in un div#mob-scarico-pane
  const scaricoPane = document.createElement("div");
  scaricoPane.id = "mob-scarico-pane";
  existingParent.insertBefore(scaricoPane, mobList);
  scaricoPane.appendChild(mobList);
  const emptyEl = document.getElementById("mob-empty");
  if(emptyEl) scaricoPane.appendChild(emptyEl);

  // Inserisci tab bar prima dello scarico pane
  existingParent.insertBefore(tabBar, scaricoPane);

  // Inserisci storico pane dopo scarico pane
  scaricoPane.insertAdjacentHTML("afterend", storicoPaneHTML);

  // Fresco pane (gestione in-fresco da mobile) — tra scarico e storico
  const frescoPaneHTML = `
    <div id="mob-fresco-pane">
      <div class="mob-stor-header">
        <span class="mob-stor-header-label">Serviti in fresco</span>
        <span class="mob-stor-header-val" id="mob-fresco-count">0 vini</span>
      </div>
      <div id="mob-fresco-list"></div>
    </div>`;
  scaricoPane.insertAdjacentHTML("afterend", frescoPaneHTML);

  // Bottom sheet overlay + sheet
  document.body.insertAdjacentHTML("beforeend", `
    <div id="mob-sheet-overlay" onclick="mobCloseSheet()"></div>
    <div id="mob-edit-sheet">
      <div class="mob-sheet-handle"></div>
      <div class="mob-sheet-title">Modifica quantità</div>
      <div class="mob-sheet-wine" id="mob-sheet-wine-name">—</div>
      <div class="mob-sheet-stepper">
        <button class="mob-sheet-step-btn" onclick="mobSheetStep(-1)">−</button>
        <span id="mob-sheet-val">1</span>
        <button class="mob-sheet-step-btn" onclick="mobSheetStep(1)">+</button>
      </div>
      <div class="mob-sheet-actions">
        <button class="mob-sheet-cancel" onclick="mobCloseSheet()">Annulla</button>
        <button class="mob-sheet-confirm" onclick="mobConfirmEdit()">Salva</button>
      </div>
    </div>`);
}

function mobSwitchView(view){
  _mobView = view;
  const panes = {
    scarico: document.getElementById("mob-scarico-pane"),
    fresco:  document.getElementById("mob-fresco-pane"),
    storico: document.getElementById("mob-storico-pane")
  };
  const tabs = {
    scarico: document.getElementById("mob-tab-scarico"),
    fresco:  document.getElementById("mob-tab-fresco"),
    storico: document.getElementById("mob-tab-storico")
  };
  if(!panes.scarico || !panes.storico) return;
  Object.keys(panes).forEach(k => {
    const p = panes[k], t = tabs[k];
    if(p){
      const active = (k === view);
      p.style.display = active ? "flex" : "none";
      if(active) p.style.flexDirection = "column";
    }
    if(t) t.classList.toggle("active", k === view);
  });
  // Il log azioni ha senso solo su Scarico: nascondilo altrove (evita "Nessuna azione ancora" fuori contesto)
  const logEl = document.getElementById("mob-log");
  if(logEl) logEl.style.display = (view === "scarico") ? "" : "none";
  const searchEl = document.getElementById("mob-search");
  if(searchEl) searchEl.placeholder = (view === "fresco")
    ? "Cerca vino da mettere/togliere dal fresco…"
    : (view === "storico") ? "Cerca negli scarichi…"
    : "Cerca vino, produttore, annata…";
  if(view === "storico") _renderMobStorico();
  else if(view === "fresco") _renderMobFrescoList();
  else _renderMobList();
  _updateStoricoBadge();
}

function _renderMobFrescoList(){
  const el = document.getElementById("mob-fresco-list");
  if(!el) return;
  let list = wines.filter(w => (parseInt(w.giacenza)||0) > 0);
  const cnt = list.filter(w => w.inFresco).length; // stato: totale in fresco (non filtrato dalla ricerca)
  const cntEl = document.getElementById("mob-fresco-count");
  if(cntEl) cntEl.textContent = cnt + (cnt===1 ? " vino" : " vini");

  const q = _mobQuery;
  if(q) list = list.filter(w => _fuzzyMatch(q, [w.nome,w.produttore,w.annata,w.denominazione,w.tipologia,w.vitigni].filter(Boolean).join(" "), w.sku));
  list.sort((a,b) => {
    const fa = a.inFresco?0:1, fb = b.inFresco?0:1;
    if(fa !== fb) return fa - fb;
    return (a.nome||"").localeCompare(b.nome||"");
  });

  if(list.length === 0){
    el.innerHTML = `<div class="mob-stor-empty">${q ? "Nessun vino trovato per «"+h(q)+"»" : "Nessun vino disponibile in cantina"}</div>`;
    return;
  }
  el.innerHTML = (q ? "" : _frescoRicaricaHTML()) + list.map(w => {
    const on = !!w.inFresco;
    return `<div class="mob-fresco-row">
      <div class="mob-fresco-info">
        <div class="mob-fresco-name">${h(w.nome)}${w.annata ? ` <span style="color:var(--txt4);font-weight:400;font-size:12px">${h(w.annata)}</span>` : ""}</div>
        ${w.produttore ? `<div class="mob-fresco-sub">${h(w.produttore)}</div>` : ""}
      </div>
      <button class="mob-fresco-toggle ${on?"on":"off"}" onclick="mobToggleFresco('${w.id}')" aria-pressed="${on}" aria-label="${on?"Servito in fresco":"Non in fresco"}">
        <span class="fx">${ic("snow")}</span>
      </button>
    </div>`;
  }).join("");
}

function mobToggleFresco(id){
  const w = wines.find(x => x.id === id);
  if(!w) return;
  const nv = !w.inFresco;
  wines = wines.map(x => x.id === id ? (nv ? {...x, inFresco: true, frescoRicTs: Date.now()} : {...x, inFresco: false}) : x);
  scheduleSave();
  _renderMobFrescoList();
  _renderMobList(); // sincronizza il flag nella lista scarico
}

/* Promemoria frigo: vini "in fresco" venduti (bottiglie uscite) dopo l'ultima ricarica, con giacenza residua.
   frescoRicTs = timestamp dell'ultima ricarica confermata (sincronizzato con la scheda vino). Senza conferma: ultimi 3 giorni. */
function _frescoDaRicaricare(){
  const lim = Date.now() - 3*864e5, byW = new Map();
  wines.forEach(w => { if(w.inFresco && (parseInt(w.giacenza)||0) > 0) byW.set(w.id, { w, since: Math.max(lim, +w.frescoRicTs||0), bt: 0, last: 0 }); });
  if(!byW.size) return [];
  movements.forEach(m => {
    if(m.deleted || m.tipo !== "scarico") return;
    const r = byW.get(m.wineId); if(!r) return;
    const q = parseInt(m.qty)||0; if(q <= 0) return;
    const t = +m.ts || Date.parse(String(m.data||"").slice(0,10)+"T23:00") || 0;
    if(t <= r.since) return;
    r.bt += q; if(t > r.last) r.last = t;
  });
  return [...byW.values()].filter(r => r.bt > 0).sort((a,b) => b.last - a.last);
}
function _frescoRicaricaHTML(){
  const L = _frescoDaRicaricare();
  if(!L.length) return "";
  return `<div class="mob-ric-box">
    <div class="mob-ric-head">${ic("snow")}<span>Da ricaricare in frigo (${L.length})</span><span class="sp"></span>
      ${L.length > 1 ? `<button class="mob-ric-all" onclick="mobFrescoRicaricato()">Tutti fatti</button>` : ""}</div>
    ${L.map(r => `<div class="mob-ric-row">
      <div class="mob-ric-info">
        <div class="mob-fresco-name">${h(r.w.nome)}${r.w.annata ? ` <span style="color:var(--txt4);font-weight:400;font-size:12px">${h(r.w.annata)}</span>` : ""}</div>
        <div class="mob-ric-sub">${r.w.produttore ? h(r.w.produttore)+" · " : ""}vendute ${r.bt} bt · in cantina ${parseInt(r.w.giacenza)||0}</div>
      </div>
      <button class="mob-ric-ok" onclick="mobFrescoRicaricato('${r.w.id}')">${ic("check")} Ricaricato</button>
    </div>`).join("")}
  </div>`;
}
function mobFrescoRicaricato(id){
  const ids = new Set(id ? [id] : _frescoDaRicaricare().map(r => r.w.id));
  if(!ids.size) return;
  const now = Date.now();
  wines = wines.map(x => ids.has(x.id) ? {...x, frescoRicTs: now} : x);
  scheduleSave();
  _renderMobFrescoList();
  _updateStoricoBadge();
}

function _updateStoricoBadge(){
  const tabFr = document.getElementById("mob-tab-fresco");
  if(tabFr){ const n = _frescoDaRicaricare().length; tabFr.innerHTML = `${ic("snow")} Fresco${n ? ` (${n})` : ""}`; }
  const tabStor = document.getElementById("mob-tab-storico");
  if(!tabStor) return;
  const count = _mobLog.filter(e => e.movId && !e.annullato).length;
  tabStor.textContent = count > 0 ? `Storico (${count})` : "Storico";
}

function _renderMobStorico(){
  const el = document.getElementById("mob-storico-list");
  const totEl = document.getElementById("mob-stor-totale");
  if(!el) return;

  const wineMap = Object.fromEntries(wines.map(w => [w.id, w]));
  // Scarichi di questa sessione mobile (hanno lo snapshot per annulla/modifica sicuri)
  const sessById = {};
  _mobLog.forEach(e => { if(e.movId) sessById[e.movId] = e; });

  // Storico REALE dal ledger: tutti gli scarichi non eliminati, recenti prima
  let righe = movements
    .filter(m => !m.deleted && m.tipo === "scarico")
    .sort((a,b) => String(b.data||"").localeCompare(String(a.data||"")) || (b.ts||0)-(a.ts||0));

  // Totale = bottiglie scaricate nella giornata di servizio corrente
  const gs = _dataServizioDefault();
  const totOggi = righe.filter(m => String(m.data||"").slice(0,10) === gs).reduce((s,m) => s + (parseInt(m.qty)||0), 0);
  if(totEl) totEl.textContent = `${totOggi} bt · ${_labelGiornataServizio(gs)}`;

  _updateStoricoBadge();

  const q = _mobQuery;
  if(q) righe = righe.filter(m => {
    const w = wineMap[m.wineId];
    const hay = [m.wineName, w?.nome, m.produttore, w?.produttore, w?.annata, w?.vitigni].filter(Boolean).join(" ");
    return _fuzzyMatch(q, hay, w?.sku);
  });

  if(righe.length === 0){
    el.innerHTML = `<div class="mob-stor-empty">${q ? "Nessuno scarico trovato per «"+h(q)+"»" : "Nessuno scarico registrato"}</div>`;
    return;
  }

  const MAX = 300;
  el.innerHTML = righe.slice(0, MAX).map(m => {
    const wine = wineMap[m.wineId];
    const wineName = wine ? (wine.nome + (wine.annata ? " " + wine.annata : "")) : (m.wineName || "—");
    const produttore = wine ? (wine.produttore || "") : (m.produttore || "");
    const sess = sessById[m.id];
    const annullabile = sess && !sess.annullato;
    const meta = (_fmtDataIT(m.data) || (sess ? sess.ts : "")) + (produttore ? " · " + h(produttore) : "");
    return `<div class="mob-stor-row" data-movid="${m.id}">
      <div class="mob-stor-info">
        <div class="mob-stor-name">${h(wineName)}</div>
        <div class="mob-stor-meta">${meta}</div>
      </div>
      <div class="mob-stor-qty">${(parseInt(m.quartini)||0)>0 ? `${parseInt(m.quartini)} qrt.` : (parseInt(m.calici)||0)>0 ? `${parseInt(m.calici)} cal.` : (parseInt(m.qty)||0)}</div>
      <div class="mob-stor-actions">
        ${annullabile
          ? `${(parseInt(m.calici)||0)>0 ? "" : `<button class="mob-stor-btn mob-stor-btn-edit" onclick="mobOpenSheet('${m.id}')" title="Modifica">${ic("edit")}</button>`}
             <button class="mob-stor-btn mob-stor-btn-del" onclick="mobAnnullaStorico('${m.id}')" title="Annulla">${ic("x")}</button>`
          : ``}
      </div>
    </div>`;
  }).join("");
}

// Annullare uno scarico CANCELLANDO la riga di ledger fa riapparire la bottiglia
// senza lasciare traccia del perche': e' la meccanica con cui una referenza
// "resuscita" da sola il giorno dopo. La sessione mobile resta aperta per giorni,
// quindi la X di annullo era a un tap di distanza anche su scarichi vecchi.
// Oltre la finestra a caldo l'annullo diventa uno STORNO: il movimento originale
// resta, la giacenza torna su e in storico si legge quando e perche'.
const MOB_STORNO_MS = 20*60*1000;
function _movEta(m){ const t=parseInt(m&&m.ts)||0; return t ? (Date.now()-t) : Infinity; }
// Storno. Uno SCARICO stornato non è mai stato una vendita: il movimento stesso
// diventa "scarico-stornato" — resta nello storico (traccia: quando e perché) ma
// esce da ricavi, costo merce, bottiglie vendute e saldo giacenza (_ledgerDelta
// → 0), perché ogni aggregato filtra tipo==="scarico". Prima si aggiungeva una
// rettifica +: la bottiglia tornava in giacenza ma la vendita restava a ricavo.
// Per gli altri tipi resta la rettifica di segno opposto.
function _stornoMovimento(mov, motivo){
  if(!mov) return null;
  const q=Math.abs(parseInt(mov.qty)||0);
  if(!q && !((parseInt(mov.calici)||0)>0 && mov.tipo==="scarico")) return null;
  if(_periodoChiuso(mov.data)) return null; // periodo contabile chiuso
  if(mov.tipo==="scarico"){
    const st={...mov, tipo:"scarico-stornato", stornatoIl:today(),
      note:[mov.note,(motivo||"Storno")+" il "+_fmtDataIT(today())].filter(Boolean).join(" · ")};
    wines=wines.map(w=>{ if(w.id!==mov.wineId) return w; const r=_reverseMovEffect(w,mov);
      if((parseInt(mov.calici)||0)>0 && mov.caliciPrima!=null && (parseInt(w.caliciAperta)||0)===(parseInt(mov.caliciDopo)||0)) r.caliciAperta=parseInt(mov.caliciPrima)||0;
      return r; });
    movements=movements.map(m=>m.id===mov.id?st:m);
    return st;
  }
  const d=_ledgerDelta(mov);
  if(!d) return null;
  const st={ id:uid(), wineId:mov.wineId, wineName:mov.wineName||"", produttore:mov.produttore||"",
    nazione:mov.nazione||"", tipo:"rettifica", qty:q, segno: d<0 ? "+" : "-",
    data:today(), fattura:"", fornitore:"",
    note:(motivo||"Storno")+" - movimento del "+(mov.data||"?"),
    origine:"storno", stornoDi:mov.id, ts:Date.now() };
  movements=[st,...movements];
  try{ _reconcileGiacenze({silent:true}); }catch(e){ console.warn("[storno] riconciliazione saltata:",e); }
  return st;
}

async function mobAnnullaStorico(movId){
  const entry = _mobLog.find(e => e.movId === movId);
  if(!entry || entry.annullato) return;

  const {wineId, prevGiacenza, prevLots, prevCalici} = entry;
  const _mov = movements.find(m => m.id === movId);
  if(_mov && _bloccaChiuso(_mov.data,"Annullo")) return;
  const _nomeW = (wines.find(w => w.id === wineId)||{}).nome || "questo vino";
  if(!confirm(`Annullare lo scarico di ${_nomeW}?\n\nLa bottiglia torna in giacenza.`)) return;

  if(_mov && _movEta(_mov) > MOB_STORNO_MS){
    _stornoMovimento(_mov, "Annullo scarico da mobile");
  } else {
    // Restore wine state
    wines = wines.map(w => w.id === wineId ? {...w, giacenza:prevGiacenza, lots:prevLots, ...(prevCalici!=null?{caliciAperta:prevCalici}:{})} : w);
    movements = movements.filter(m => m.id !== movId);
  }

  // Marca come annullato nel log
  _mobLog = _mobLog.map(e => e.movId === movId ? {...e, annullato:true} : e);

  _saveLocalBackup();
  if(_sb){ clearTimeout(saveTimer); await _flushSave(); }

  const wine = wines.find(w => w.id === wineId);
  const wineName = wine ? wine.nome : "";
  const ts = new Date().toLocaleTimeString("it-IT",{hour:"2-digit",minute:"2-digit"});
  _mobLog = [{ts, desc:`Annullato: ${wineName}`, annullato:false, movId:null, wineId:null, qty:0}, ..._mobLog];

  _renderMobLog();
  _renderMobList();
  _renderMobStorico();
  updateSidebar();

  // Feedback toast
  _showMobToast(`Annullato: ${wineName}`);
}

function mobOpenSheet(movId){
  const entry = _mobLog.find(e => e.movId === movId);
  if(!entry || entry.annullato) return;
  _sheetMovId = movId;
  _sheetQty = entry.qty || 1;

  const wine = wines.find(w => w.id === entry.wineId);
  const wineName = wine ? (wine.nome + (wine.annata ? " " + wine.annata : "")) : entry.desc;

  const nameEl = document.getElementById("mob-sheet-wine-name");
  const valEl = document.getElementById("mob-sheet-val");
  if(nameEl) nameEl.textContent = wineName;
  if(valEl) valEl.textContent = _sheetQty;

  document.getElementById("mob-edit-sheet").classList.add("open");
  document.getElementById("mob-sheet-overlay").classList.add("open");
}

function mobCloseSheet(){
  _sheetMovId = null;
  document.getElementById("mob-edit-sheet").classList.remove("open");
  document.getElementById("mob-sheet-overlay").classList.remove("open");
}

function mobSheetStep(delta){
  const entry = _sheetMovId ? _mobLog.find(e => e.movId === _sheetMovId) : null;
  const wine = entry ? wines.find(w => w.id === entry.wineId) : null;
  // Max = giacenza attuale (post-ripristino) + qty già scaricata (perché stiamo rimpiazzando)
  const curGiacenza = wine ? (parseInt(wine.giacenza)||0) : 999;
  const origQty = entry ? (entry.qty||1) : 1;
  const maxQty = curGiacenza + origQty; // giacenza disponibile se annullassimo il mov corrente
  _sheetQty = Math.max(1, Math.min(_sheetQty + delta, maxQty));
  const valEl = document.getElementById("mob-sheet-val");
  if(valEl) valEl.textContent = _sheetQty;
}

async function mobConfirmEdit(){
  if(!_sheetMovId) return;
  const movId = _sheetMovId;
  const newQty = _sheetQty;
  mobCloseSheet();

  const entry = _mobLog.find(e => e.movId === movId);
  if(!entry) return;

  // 1. Annulla il vecchio movimento: a caldo si cancella, dopo si storna
  const _movOld = movements.find(m => m.id === movId);
  if(_movOld && _bloccaChiuso(_movOld.data,"Correzione")) return;
  if(_movOld && _movEta(_movOld) > MOB_STORNO_MS){
    _stornoMovimento(_movOld, "Correzione quantita da mobile");
  } else {
    wines = wines.map(w => w.id === entry.wineId ? {...w, giacenza:entry.prevGiacenza, lots:entry.prevLots} : w);
    movements = movements.filter(m => m.id !== movId);
  }
  _mobLog = _mobLog.map(e => e.movId === movId ? {...e, annullato:true} : e);

  // 2. Registra nuovo scarico con qty aggiornata
  await registraMovimentoMobileQty(entry.wineId, -newQty);
  // registraMovimentoMobileQty aggiunge già il nuovo entry in _mobLog e chiama _renderMobStorico

  _renderMobStorico();
}

// ─── MODIFICA MOVIMENTO ───────────────────────────────────────────────────────
var _editMovId = null;

function openMovModal(id){
  const m = movements.find(x => x.id === id);
  if(!m) return;
  _editMovId = id;
  const wMap = Object.fromEntries(wines.map(w=>[w.id,w]));
  const wObj = wMap[m.wineId];
  const allFornitori = [...new Set([...wines.map(w=>w.distributore),...movements.map(x=>x.fornitore)].filter(Boolean))].sort();

  document.getElementById("mov-edit-body").innerHTML = `
    <div class="form-grid g2" style="margin-bottom:12px">
      <div>
        <label class="form-label">Data</label>
        <input class="form-input" type="date" id="me-data" value="${h(m.data)}">
      </div>
      <div>
        <label class="form-label">Tipo</label>
        <select class="form-select" id="me-tipo">
          <option value="carico" ${m.tipo==="carico"?"selected":""}>Carico</option>
          <option value="scarico" ${m.tipo==="scarico"?"selected":""}>Scarico</option>
          ${_isRettifica(m.tipo)?'<option value="'+m.tipo+'" selected>Rettifica giacenza (± senza spesa)</option>':''}
            ${m.tipo==="scarico-stornato"?'<option value="scarico-stornato" selected>Scarico stornato (nessun ricavo)</option>':''}
        </select>
      </div>
    </div>
    <div class="form-grid g2" style="margin-bottom:12px">
      <div>
        <label class="form-label">Fornitore</label>
        <datalist id="me-forn-dl">${allFornitori.map(v=>`<option value="${h(v)}">`).join("")}</datalist>
        <input class="form-input" id="me-fornitore" list="me-forn-dl" value="${h(m.fornitore||'')}" placeholder="es. Vini Italiani Srl">
      </div>
      <div>
        <label class="form-label">Produttore</label>
        <input class="form-input" id="me-produttore" value="${h(m.produttore||wObj?.produttore||'')}" placeholder="es. Giacomo Conterno">
      </div>
    </div>
    <div class="form-row" style="margin-bottom:12px">
      <label class="form-label">Nazione</label>
      <input class="form-input" id="me-nazione" value="${h(m.nazione||wObj?.nazione||'')}" placeholder="es. Italia">
    </div>
    <div class="form-row" style="margin-bottom:12px">
      <label class="form-label">Nome Vino</label>
      <input class="form-input" id="me-winename" value="${h(m.wineName||'')}" placeholder="Nome vino">
    </div>
    <div class="form-grid g2" style="margin-bottom:12px">
      <div>
        <label class="form-label">Quantità</label>
        <input class="form-input" type="number" inputmode="numeric" pattern="[0-9]*" onfocus="this.select()" min="1" id="me-qty" value="${m.qty}">
      </div>
      <div>
        <label class="form-label">N° Fattura</label>
        <input class="form-input" id="me-fattura" value="${h(m.fattura||'')}" placeholder="FT-2024-001">
      </div>
    </div>
    <div class="form-row" style="margin-bottom:12px">
      <label class="form-label">Note</label>
      <input class="form-input" id="me-note" value="${h(m.note||'')}" placeholder="Note aggiuntive…">
    </div>
    <div style="padding:10px;background:rgba(28,28,30,.6);border:1px solid var(--border);font-size:12px;color:var(--txt4)">
      <span style="color:var(--txt3)">Vino collegato:</span> ${h(wObj?.nome||m.wineName||"—")} · ${h(wObj?.produttore||"—")} · ${wObj?.annata||"N.V."}
      <span style="margin-left:12px;color:var(--txt4)">ID: ${m.id.slice(0,8)}…</span>
    </div>`;

  document.getElementById("mov-edit-backdrop").classList.remove("hidden");
}

function closeMovModal(e){
  if(e && e.target !== document.getElementById("mov-edit-backdrop")) return;
  document.getElementById("mov-edit-backdrop").classList.add("hidden");
  _editMovId = null;
}

function saveMovEdit(){
  if(!_editMovId) return;
  const get = id => document.getElementById(id)?.value ?? "";
  const qty = parseInt(get("me-qty"))||0;
  if(qty <= 0){ notify("Inserisci una quantità valida","err"); return; }

  const oldMov = movements.find(m => m.id === _editMovId);
  const oldTipo = oldMov?.tipo;
  const oldQty  = oldMov?.qty || 0;
  const oldData = oldMov?.data || "";
  const newTipo = get("me-tipo");
  const newQty  = qty;
  const newData = get("me-data") || oldData;
  if(oldMov && (_bloccaChiuso(oldMov.data,"Modifica")||_bloccaChiuso(newData,"Modifica"))) return;

  // B1 + B6 FIX: ricalcola giacenza E lotti FIFO se tipo, qty O data cambiano.
  // La data cambia l'ordine cronologico del replay FIFO, quindi è necessario
  // rifare il replay anche in quel caso (prima era ignorata — bug B6).
  if(oldMov && (oldTipo !== newTipo || oldQty !== newQty || oldData !== newData)){
    // FIX DATA-LOSS: delta invece di zero+replay (che azzerava i vini con
    // giacenza seeded senza carico). Annulla il vecchio effetto, applica il nuovo,
    // sul valore CORRENTE. Le fallate NON vanno ritoccate: erano già applicate.
    const idx = wines.findIndex(w => w.id === oldMov.wineId);
    if(idx >= 0){
      let w = wines[idx];
      w = _reverseMovEffect(w, oldMov);
      w = _applyMovEffect(w, {...oldMov, tipo:newTipo, qty:newQty, data:newData});
      wines = wines.map((x,i)=> i===idx ? w : x);
    }
  }

  movements = movements.map(m => {
    if(m.id !== _editMovId) return m;
    return {
      ...m,
      data:     get("me-data") || m.data,
      tipo:     newTipo,
      qty:      newQty,
      nazione:  get("me-nazione") || m.nazione || "",
      fattura:  get("me-fattura"),
      fornitore:get("me-fornitore"),
      produttore:get("me-produttore"),
      wineName: get("me-winename") || m.wineName,
      note:     get("me-note"),
    };
  });

  document.getElementById("mov-edit-backdrop").classList.add("hidden");
  _editMovId = null;
  scheduleSave();
  // PATCH: flush immediato — saveMovEdit modifica giacenza via FIFO replay
  clearTimeout(saveTimer); _flushSave();
  notify("Movimento aggiornato");
  render();
}

function exportBilancioCSV(){
  const dateStr=new Date().toLocaleDateString("it-IT");
  const wineMap=Object.fromEntries(wines.map(w=>[w.id,w]));
  const carichi=[...movements].filter(_isAcquisto).sort((a,b)=>(a.data||"").localeCompare(b.data||""));
  const fallSorted=[...fallate].sort((a,b)=>(a.data||"").localeCompare(b.data||""));
  let totImpAcq=0,totIvaAcq=0;carichi.forEach(m=>{const w=wineMap[m.wineId];const p=costoCarico(m,w);const imp=p*m.qty;totImpAcq+=imp;totIvaAcq+=imp*((parseInt(w?.iva)||22)/100);});
  let totValStock=0,totIvaStock=0;wines.forEach(w=>{const vc=calcValore(w);totValStock+=vc;totIvaStock+=vc*((parseInt(w.iva)||22)/100);});
  let totPerdite=0,totIvaPerd=0;fallSorted.forEach(f=>{const w=wineMap[f.wineId];const p=parseFloat(w?.prezzoAcq)||0;const vc=p*f.qty;totPerdite+=vc;totIvaPerd+=vc*((parseInt(w?.iva)||22)/100);});
  // RICAVI: scarichi = vendite. Prezzi al pubblico → IVA inclusa, qui scorporata.
  const scarichiB=[...movements].filter(m=>m.tipo==="scarico").sort((a,b)=>(a.data||"").localeCompare(b.data||""));
  const _ivaVino=parseFloat(CONFIG.ivaSomministrazione)||10, _ivaSrv=parseFloat(CONFIG.servizioIva)||10;
  let totRicVinoL=0,totSrvL=0;
  scarichiB.forEach(m=>{ totRicVinoL+=calcRicavoMovimento(m,wineMap[m.wineId]); totSrvL+=calcServizioMovimento(m); });
  const _scVino=_scorporo(totRicVinoL,_ivaVino), _scSrv=_scorporo(totSrvL,_ivaSrv);
  const s=getStats();const lines=[];
  const row=(...cols)=>cols.map(v=>esc(v)).join(";");
  lines.push(row("BILANCIO DI MAGAZZINO — "+dateStr)); lines.push("");
  lines.push(row("A — SOMMARIO","","Imponibile","IVA","Totale IVA inclusa"));
  lines.push(row("Totale acquisti (da ordini ricevuti)","",fmtN(totImpAcq),fmtN(totIvaAcq),fmtN(totImpAcq+totIvaAcq)));
  lines.push(row("Perdite / Fallate","",fmtN(totPerdite),fmtN(totIvaPerd),fmtN(totPerdite+totIvaPerd)));
  lines.push(row("Valore giacenza attuale","",fmtN(totValStock),fmtN(totIvaStock),fmtN(totValStock+totIvaStock)));
  lines.push(row("Ricavi vino (scarichi, IVA "+_ivaVino+"%)","",fmtN(_scVino.imp),fmtN(_scVino.iva),fmtN(totRicVinoL)));
  lines.push(row("Ricavi servizio al banco (IVA "+_ivaSrv+"%)","",fmtN(_scSrv.imp),fmtN(_scSrv.iva),fmtN(totSrvL)));
  lines.push(row("Totale ricavi","",fmtN(_scVino.imp+_scSrv.imp),fmtN(_scVino.iva+_scSrv.iva),fmtN(totRicVinoL+totSrvL)));
  lines.push(row("Valore potenziale di vendita (carta)","",fmtN(s.valoreCarta),"",fmtN(s.valoreCarta)));
  lines.push(""); lines.push("");
  lines.push(row("B — GIACENZE AL "+dateStr));
  lines.push(row("Produttore","Nome Vino","Tipologia","Annata","P.Acq","IVA%","P.Carta","Giacenza","Val.Costo","IVA Stock","Val.Carta","Nota Veloce"));
  wines.forEach(w=>{const vc=calcValore(w);lines.push(row(w.produttore,w.nome,w.tipologia,w.annata||"",fmtN(w.prezzoAcq),w.iva+"%",fmtN(w.prezzoCarta),w.giacenza,fmtN(vc),fmtN(vc*(parseInt(w.iva)||22)/100),fmtN(calcValoreCarta(w)),w.noteVeloce||""));});
  lines.push(row("","TOTALE","","","","",wines.reduce((s2,w)=>s2+w.giacenza,0),fmtN(totValStock),fmtN(totIvaStock),fmtN(s.valoreCarta),""));
  lines.push(""); lines.push("");
  lines.push(row("C — REGISTRO ACQUISTI"));
  lines.push(row("Data","N° Fattura","Fornitore","Nome Vino","Annata","Qtà","P.Acq/bt","IVA%","Imponibile","IVA Assolta","Totale Riga"));
  carichi.forEach(m=>{const w=wineMap[m.wineId];const p=costoCarico(m,w);const iva=parseInt(w?.iva)||22;const imp=p*m.qty;const iv=imp*(iva/100);lines.push(row(m.data,m.fattura||"—",m.fornitore||w?.distributore||"—",m.wineName,w?.annata||"",m.qty,fmtN(p),iva+"%",fmtN(imp),fmtN(iv),fmtN(imp+iv)));});
  lines.push(""); lines.push("");
  lines.push(row("D — REGISTRO PERDITE / FALLATE"));
  lines.push(row("Data","Nome Vino","Produttore","Tipologia","Qtà","P.Acq/bt","Val.Costo Perdita","IVA su Perdita","Totale Perdita","Motivazione","Note"));
  fallSorted.forEach(f=>{const w=wineMap[f.wineId];const p=parseFloat(w?.prezzoAcq)||0;const vc=p*f.qty;const iv=vc*((parseInt(w?.iva)||22)/100);lines.push(row(f.data,f.wineName,f.produttore||"",w?.tipologia||"",f.qty,fmtN(p),fmtN(vc),fmtN(iv),fmtN(vc+iv),f.motivo,f.note||""));});
  lines.push(""); lines.push("");
  lines.push(row("E — REGISTRO RICAVI (SCARICHI / VENDITE)"));
  lines.push(row("Aliquote applicate: vino "+_ivaVino+"% · servizio al banco "+_ivaSrv+"% · servizio "+fmtN(parseFloat(CONFIG.servizioBottiglia)||0)+" € a bottiglia dal "+(CONFIG.servizioDal||"—")));
  lines.push(row("Data","Nome Vino","Produttore","Annata","Qtà","P.Carta/bt","Ricavo Vino (lordo)","Servizio (lordo)","Totale Lordo","Imponibile","IVA","Costo Merce+IVA","Margine Lordo"));
  scarichiB.forEach(m=>{
    const w=wineMap[m.wineId];
    const rv=calcRicavoMovimento(m,w), sv=calcServizioMovimento(m), cs=calcCostoMovimento(m,w);
    const a=_scorporo(rv,_ivaVino), b=_scorporo(sv,_ivaSrv);
    lines.push(row(m.data,m.wineName,m.produttore||"",w?.annata||"",m.qty,fmtN(parseFloat(w?.prezzoCarta)||0),fmtN(rv),fmtN(sv),fmtN(rv+sv),fmtN(a.imp+b.imp),fmtN(a.iva+b.iva),fmtN(cs),fmtN(rv+sv-cs)));
  });
  lines.push(row("","TOTALE","","",scarichiB.reduce((x,m)=>x+(parseInt(m.qty)||0),0),"",fmtN(totRicVinoL),fmtN(totSrvL),fmtN(totRicVinoL+totSrvL),fmtN(_scVino.imp+_scSrv.imp),fmtN(_scVino.iva+_scSrv.iva),"",""));
  const blob=new Blob(["\uFEFF"+lines.join("\n")],{type:"text/csv;charset=utf-8"});
  const url=URL.createObjectURL(blob);
  Object.assign(document.createElement("a"),{href:url,download:`bilancio_cantina_${dateStr.replace(/\//g,"-")}.csv`}).click();
  URL.revokeObjectURL(url);
  notify("Bilancio completo esportato");
}

// ─── BACKUP JSON ──────────────────────────────────────────────────────────────
function exportBackupJSON(){
  const dateStr = new Date().toISOString().slice(0,10);
  const backup = {
    version: 2,
    exportedAt: new Date().toISOString(),
    wines,
    movements,
    movements_ledger: movements, // ledger append-only completo (chiave canonica)
    fallate,
    orders,
    alertSoglie,
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], {type:"application/json"});
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement("a"), {
    href: url,
    download: `cantina-backup-${dateStr}.json`
  }).click();
  URL.revokeObjectURL(url);
  notify("Backup esportato");
}

// ─── IMPORT NAZIONI DA ODS/XLSX ──────────────────────────────────────────────
// Normalizza stringa: minuscolo, trim, rimuove accenti, collassa spazi multipli, rimuove articoli iniziali
function _normStr(s){
  return String(s||"")
    .toLowerCase().trim()
    .normalize("NFD").replace(/[\u0300-\u036f]/g,"") // rimuove accenti
    .replace(/\s+/g," ")                              // spazi multipli
    .replace(/^(il |la |lo |l'|i |le |gli |the |la |le |les |les |de |di )/,"") // articoli iniziali
    .trim();
}

function importNazioniDaFile(event){
  const file=event.target.files[0];
  if(!file) return;
  event.target.value="";
  const reader=new FileReader();
  reader.onload=function(e){
    try{
      const wb=XLSX.read(e.target.result,{type:"array"});
      const ws=wb.Sheets[wb.SheetNames[0]];
      const rows=XLSX.utils.sheet_to_json(ws,{header:1,defval:""});
      let hdrIdx=rows.findIndex(r=>r.some(c=>String(c).toLowerCase()==="nazione"));
      if(hdrIdx<0){notify("Colonna 'Nazione' non trovata nel file","err");return;}
      const hdr=rows[hdrIdx].map(c=>String(c).toLowerCase().trim());
      const iNaz=hdr.indexOf("nazione");
      const iReg=hdr.indexOf("regione");
      const iDist=["distributore","distributor"].map(k=>hdr.indexOf(k)).find(i=>i>=0)??-1;
      const iProd=["produttore","producer"].map(k=>hdr.indexOf(k)).find(i=>i>=0)??-1;
      const iNome=["nome vino","nome","wine","vino"].map(k=>hdr.indexOf(k)).find(i=>i>=0)??-1;
      if(iNaz<0||iProd<0||iNome<0){notify("Colonne richieste non trovate (Produttore, Nome vino, Nazione)","err");return;}

      // Build lookup maps: exact + normalized
      const lookup=new Map();       // "norm_prod§norm_nome" → entry
      const lookupNome=new Map();   // "norm_nome" → entry (solo nome, fallback)
      for(let i=hdrIdx+1;i<rows.length;i++){
        const r=rows[i];
        const prod=String(r[iProd]||"").trim();
        const nome=String(r[iNome]||"").trim();
        const naz=String(r[iNaz]||"").trim();
        const reg=iReg>=0?String(r[iReg]||"").trim():"";
        const dist=iDist>=0?String(r[iDist]||"").trim():"";
        if(!naz) continue;
        const entry={nazione:naz,regione:reg,distributore:dist,prodRaw:prod,nomeRaw:nome};
        if(prod&&nome){
          const k=_normStr(prod)+"§"+_normStr(nome);
          lookup.set(k,entry);
          // anche solo nome normalizzato (per fallback)
          if(!lookupNome.has(_normStr(nome))) lookupNome.set(_normStr(nome),entry);
        }
      }

      let updated=0,updatedFallback=0,notFound=[];
      wines=wines.map(w=>{
        // 1) exact normalized match (prod+nome)
        const k=_normStr(w.produttore)+"§"+_normStr(w.nome);
        let match=lookup.get(k);
        let source="exact";
        // 2) fallback: solo nome normalizzato
        if(!match){
          match=lookupNome.get(_normStr(w.nome));
          source="nome";
        }
        if(match){
          if(source==="exact") updated++; else updatedFallback++;
          return{...w,
            nazione:match.nazione||w.nazione||"",
            regione:w.regione||match.regione||"",
            distributore:w.distributore||match.distributore||""
          };
        }
        notFound.push(w.produttore+" – "+w.nome);
        return w;
      });
      scheduleSave(); render();
      let msg=`Nazioni aggiornate: ${updated} (exact) + ${updatedFallback} (solo nome)`;
      if(notFound.length) msg+=` | Non trovati: ${notFound.length} (${notFound.slice(0,3).join(", ")}${notFound.length>3?"…":""})`;
      notify(msg, (updated+updatedFallback)>0?"ok":"warn");
      if(notFound.length) notify(`Non trovati nell'import: ${notFound.slice(0,5).join(", ")}${notFound.length>5?"…":""}`, "warn");
    }catch(err){notify("Errore lettura file: "+err.message,"err");}
  };
  reader.readAsArrayBuffer(file);
}

// ─── IMPORT BACKUP JSON ──────────────────────────────────────────────────────
function importBackupJSON(event){
  const file = event.target.files[0];
  if(!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const data = JSON.parse(e.target.result);
      // ── Validazione strutturale robusta: blocca prima di qualsiasi commit distruttivo ──
      if(!data || typeof data!=="object" || Array.isArray(data)) throw new Error("File non valido o vuoto");
      if(!Array.isArray(data.wines) || data.wines.length===0) throw new Error("Nessun vino nel backup (file vuoto o corrotto)");
      if(!data.wines.every(w=>w && typeof w==="object" && w.id)) throw new Error("Struttura vini non valida (id mancante)");
      // ledger: chiave canonica movements_ledger, fallback storico movements
      const mov = Array.isArray(data.movements_ledger) ? data.movements_ledger
                : Array.isArray(data.movements) ? data.movements : null;
      if(mov && !mov.every(m=>m && typeof m==="object")) throw new Error("Struttura movimenti non valida");
      // _confirmModal è non-blocking: la catch gestisce solo il parse JSON
      _confirmModal(
        `Importare <strong>${data.wines.length} vini</strong>${mov?` e <strong>${mov.length} movimenti</strong>`:""}?<br><span style="font-size:12px;color:var(--txt4)">I dati esistenti verranno sostituiti.</span>`,
        ic("inbox")+" Importa",
        () => {
          wines = data.wines;
          if(mov) movements = mov;
          if(data.fallate) fallate = data.fallate;
          if(data.orders) orders = data.orders;
          if(data.alertSoglie) alertSoglie = data.alertSoglie;
          // B4: esegui migration per garantire compatibilità con backup da versioni precedenti
          _migrateOrders();
          _migrateWines();
          scheduleSave();
          render();
          notify(`Importati ${wines.length} vini`);
          event.target.value = '';
        },
        'danger'
      );
    } catch(err) {
      notify("Errore: " + err.message, "err");
    }
    event.target.value = '';
  };
  reader.readAsText(file);
}

// ─── NOTE VELOCI ──────────────────────────────────────────────────────────────
var _noteVeloceId = null;
function openNoteVeloce(wineId){
  const w = wines.find(x=>x.id===wineId);
  if(!w) return;
  _noteVeloceId = wineId;
  document.getElementById("nv-wine-name").textContent = w.nome + (w.produttore ? ' — ' + w.produttore : '');
  document.getElementById("nv-text").value = w.noteVeloce || '';
  document.getElementById("note-veloce-backdrop").classList.remove("hidden");
  setTimeout(()=>document.getElementById("nv-text").focus(), 80);
}
function closeNoteVeloce(e){
  if(e && e.target !== document.getElementById("note-veloce-backdrop")) return;
  document.getElementById("note-veloce-backdrop").classList.add("hidden");
  _noteVeloceId = null;
}
function saveNoteVeloce(){
  if(!_noteVeloceId) return;
  const nota = document.getElementById("nv-text").value.trim();
  wines = wines.map(w => w.id===_noteVeloceId ? {...w, noteVeloce: nota} : w);
  document.getElementById("note-veloce-backdrop").classList.add("hidden");
  _noteVeloceId = null;
  scheduleSave();
  notify("Nota salvata");
  render();
}

// ─── TROVA E FONDI DUPLICATI ──────────────────────────────────────────────────
var _dupGroups = []; // array di gruppi [[wine, wine, ...], ...]
var _dupGroupIdx = 0; // gruppo attualmente visualizzato nel modal

function _normDup(s){
  return String(s||"").toLowerCase().trim()
    .normalize("NFD").replace(/[\u0300-\u036f]/g,"")  // rimuovi accenti
    .replace(/[-_''.]/g," ")                           // punteggiatura → spazio
    .replace(/\b(le|la|il|lo|i|gli|le|di|del|della|dei|degli|delle|de|du|von|van|the|domaine|chateau|clos|mas|finca)\b/g,"") // stopword vino
    .replace(/[^a-z0-9 ]/g," ").replace(/\s+/g," ").trim();
}

// Trigram similarity [0..1] tra due stringhe normalizzate
function _trigramSim(a, b){
  if(!a && !b) return 1;
  if(!a || !b) return 0;
  const tg = s => {
    const p = "  "+s+"  ";
    const set = new Set();
    for(let i=0;i<p.length-2;i++) set.add(p.slice(i,i+3));
    return set;
  };
  const ta = tg(a), tb = tg(b);
  let inter = 0;
  ta.forEach(t => { if(tb.has(t)) inter++; });
  return (2*inter) / (ta.size + tb.size);
}

// Soglia fuzzy: 0.82 = ~82% di trigram in comune (empiricamente calibrato su nomi vino)
var _DUP_FUZZY_THRESHOLD = 0.82;

// ── FUZZY SEARCH CONDIVISO (identico in carta.js) ────────────────────────────
// Edit-distance (Levenshtein) — corregge refusi su token singoli
function _lev(a,b){
  if(a===b) return 0;
  const m=a.length,n=b.length;
  if(!m) return n; if(!n) return m;
  let prev=new Array(n+1),cur=new Array(n+1);
  for(let j=0;j<=n;j++) prev[j]=j;
  for(let i=1;i<=m;i++){
    cur[0]=i;
    for(let j=1;j<=n;j++){
      const cost=a[i-1]===b[j-1]?0:1;
      cur[j]=Math.min(cur[j-1]+1,prev[j]+1,prev[j-1]+cost);
    }
    const t=prev; prev=cur; cur=t;
  }
  return prev[n];
}
// Match typo-tollerante. sku (opzionale) = match esatto/prefisso prioritario.
function _fuzzyMatch(q, haystack, sku){
  q=_normDup(q); if(!q) return true;
  if(sku){
    const skNorm=String(sku).toLowerCase().replace(/[^a-z0-9]/g,"");
    const qNorm=q.replace(/[^a-z0-9]/g,"");
    if(qNorm && (skNorm===qNorm || skNorm.startsWith(qNorm)
        || skNorm.replace(/^lg/,"")===qNorm.replace(/^lg/,""))) return true;
  }
  const hayNorm=_normDup(haystack);
  if(hayNorm.includes(q)) return true;                 // substring diretto
  const qt=q.split(" ").filter(Boolean);
  const ht=hayNorm.split(" ").filter(Boolean);
  if(!ht.length) return false;
  return qt.every(tok=>{
    if(tok.length<=2) return ht.some(x=>x.includes(tok));
    return ht.some(x=>{
      if(x.includes(tok)) return true;
      if(_trigramSim(tok,x)>=0.82) return true;
      return _lev(tok,x) <= (tok.length<=6?1:2);
    });
  });
}

function _dupExactKey(w){
  return _normDup(w.produttore) + "|" + _normDup(w.nome) + "|" + _normDup(w.annata||"nv");
}

function _findDuplicateGroups(){
  // ── PASS 1: match esatto su chiave normalizzata ──────────────────────────────
  const exactMap = new Map();
  wines.forEach(w => {
    const k = _dupExactKey(w);
    if(!exactMap.has(k)) exactMap.set(k,[]);
    exactMap.get(k).push(w);
  });
  const exactGroups = [...exactMap.values()].filter(g => g.length >= 2);

  // Set degli ID già raggruppati in pass1
  const grouped = new Set(exactGroups.flatMap(g => g.map(w => w.id)));

  // Arricchisci ogni gruppo con metadata match
  const result = exactGroups.map(g => ({ wines: g, score: 1, matchType: "exact" }));

  // ── PASS 2: fuzzy — confronta coppie tra vini non ancora raggruppati ────────
  const ungrouped = wines.filter(w => !grouped.has(w.id));

  // Chiave di pre-bucket: stessa tipologia O primo trigram produttore — riduce O(n²)
  // Usiamo il primo token di produttore normalizzato come bucket approssimativo
  const buckets = new Map();
  ungrouped.forEach(w => {
    const prod = _normDup(w.produttore);
    // Bucket = prime 3 lettere produttore (fallback "???" per vuoto)
    const bk = prod.slice(0,3) || "???";
    if(!buckets.has(bk)) buckets.set(bk,[]);
    buckets.get(bk).push(w);
  });

  const fuzzyGrouped = new Set();
  const fuzzyGroups = [];

  // Confronto dentro ogni bucket + bucket adiacenti (single-char tolerance)
  const allBuckets = [...buckets.keys()];
  allBuckets.forEach(bk => {
    const candidates = buckets.get(bk);
    // includi bucket che differiscono di 1 char nella prima lettera (es "mon"/"bon")
    // ma per sicurezza confrontiamo solo dentro lo stesso bucket
    for(let i=0;i<candidates.length;i++){
      for(let j=i+1;j<candidates.length;j++){
        const wi = candidates[i], wj = candidates[j];
        if(fuzzyGrouped.has(wi.id) || fuzzyGrouped.has(wj.id)) continue;

        const normNomeI = _normDup(wi.nome), normNomeJ = _normDup(wj.nome);
        const normProdI = _normDup(wi.produttore), normProdJ = _normDup(wj.produttore);

        // Produttore deve essere simile (≥0.75) — filtro forte per evitare falsi positivi
        const prodSim = _trigramSim(normProdI, normProdJ);
        if(prodSim < 0.75) continue;

        // Nome: trigram similarity principale
        const nomeSim = _trigramSim(normNomeI, normNomeJ);

        // Score composito: nome pesa 70%, produttore 30%
        const score = nomeSim * 0.7 + prodSim * 0.3;
        if(score < _DUP_FUZZY_THRESHOLD) continue;

        // Annata: se entrambe presenti e diverse, abbassa lo score (non blocca)
        const annI = (wi.annata||"").trim(), annJ = (wj.annata||"").trim();
        const annataConflict = annI && annJ && annI !== annJ;
        if(annataConflict && score < 0.91) continue; // annate diverse → soglia più alta

        fuzzyGrouped.add(wi.id);
        fuzzyGrouped.add(wj.id);
        fuzzyGroups.push({ wines: [wi, wj], score: Math.round(score*100)/100, matchType: "fuzzy" });
      }
    }
  });

  return [...result, ...fuzzyGroups];
}

function openDuplicatiModal(){
  _dupGroups = _findDuplicateGroups();
  if(_dupGroups.length === 0){
    notify("Nessun duplicato trovato nel database");
    return;
  }
  _dupGroupIdx = 0;
  _renderDupModal();
  document.getElementById("dup-modal-backdrop").classList.remove("hidden");
}

function closeDuplicatiModal(e){
  if(e && e.target !== document.getElementById("dup-modal-backdrop")) return;
  document.getElementById("dup-modal-backdrop").classList.add("hidden");
  _dupGroups = [];
  _dupGroupIdx = 0;
}

function _renderDupModal(){
  const total = _dupGroups.length;
  const grp = _dupGroups[_dupGroupIdx];
  const group = grp.wines;
  const matchType = grp.matchType;
  const score = grp.score;

  // Header contatore
  document.getElementById("dup-counter").textContent = `Gruppo ${_dupGroupIdx+1} di ${total}`;
  document.getElementById("dup-prev-btn").disabled = _dupGroupIdx === 0;
  document.getElementById("dup-next-btn").disabled = _dupGroupIdx === total-1;

  const badgeHtml = matchType === "exact"
    ? `<span style="display:inline-block;padding:2px 8px;border-radius:4px;font-size:12px;font-weight:600;background:rgba(48,209,88,.15);color:#30D158;letter-spacing:.06em">${ic("check")} ESATTO</span>`
    : `<span style="display:inline-block;padding:2px 8px;border-radius:4px;font-size:12px;font-weight:600;background:rgba(var(--amber-rgb,255,159,10),.15);color:var(--amber);letter-spacing:.06em">~ FUZZY ${Math.round(score*100)}%</span>`;

  // Corpo: tabella dei vini nel gruppo con campi selezionabili
  const fields = [
    {key:"produttore",label:"Produttore"},
    {key:"nome",label:"Nome vino"},
    {key:"annata",label:"Annata"},
    {key:"tipologia",label:"Tipologia"},
    {key:"regione",label:"Regione"},
    {key:"nazione",label:"Nazione"},
    {key:"zona",label:"Zona/Cru"},
    {key:"vitigni",label:"Vitigni"},
    {key:"distributore",label:"Distributore"},
    {key:"prezzoAcq",label:"P.Acquisto"},
    {key:"prezzoCarta",label:"P.Carta"},
    {key:"iva",label:"IVA %"},
  ];

  // Conta i movimenti per wine ID in O(n) una volta sola, evitando O(n×m) nel forEach
  const _movCountMap = {};
  movements.forEach(m=>{ _movCountMap[m.wineId] = (_movCountMap[m.wineId]||0) + 1; });

  // Header riga con nome vino+produttore per ogni duplicato
  let headerCols = `<th style="width:120px;color:var(--txt4);font-size:12px;letter-spacing:.1em;text-transform:uppercase;font-weight:500;padding:8px 10px;text-align:left">Campo</th>`;
  group.forEach((w,i) => {
    const giac = w.giacenza||0;
    const movCount = _movCountMap[w.id]||0;
    headerCols += `<th style="padding:8px 10px;text-align:left;min-width:180px">
      <div style="font-size:13px;color:var(--txt);font-weight:600">${h(w.nome)}</div>
      <div style="font-size:12px;color:var(--txt3);margin-top:2px">${h(w.produttore)}</div>
      <div style="font-size:12px;color:var(--amber);margin-top:3px">${ic("hex")} ${giac} bt &nbsp;·&nbsp; ${movCount} mov.</div>
    </th>`;
  });

  // Righe campi
  let rows = "";
  fields.forEach(f => {
    const vals = group.map(w => String(w[f.key]||""));
    const allSame = vals.every(v => v === vals[0]);
    rows += `<tr style="border-bottom:1px solid var(--border)">
      <td style="padding:7px 10px;font-size:12px;color:var(--txt4);letter-spacing:.08em;text-transform:uppercase;white-space:nowrap">${f.label}</td>`;
    group.forEach((w,i) => {
      const val = String(w[f.key]||"—");
      const isDiff = !allSame;
      rows += `<td style="padding:7px 10px">
        <label style="display:flex;align-items:center;gap:7px;cursor:pointer">
          <input type="radio" name="dup-field-${f.key}" value="${i}" style="accent-color:#bf5fff;cursor:pointer" ${i===0?"checked":""}>
          <span style="font-size:13px;${isDiff?"color:var(--txt)":"color:var(--txt3)"}">${h(val)}</span>
        </label>
      </td>`;
    });
    rows += `</tr>`;
  });

  // Riga giacenza (solo info, non selezionabile — viene sommata)
  rows += `<tr style="border-bottom:1px solid var(--border);background:rgba(var(--amber-rgb,255,159,10),.05)">
    <td style="padding:7px 10px;font-size:12px;color:var(--amber);letter-spacing:.08em;text-transform:uppercase">Giacenza</td>`;
  group.forEach(w => {
    rows += `<td style="padding:7px 10px;font-size:13px;color:var(--amber);font-weight:600">${w.giacenza||0} bt <span style="font-size:11px;color:var(--txt4)">(verrà sommata)</span></td>`;
  });
  rows += `</tr>`;

  // Riga lotti
  rows += `<tr style="background:rgba(48,209,88,.04)">
    <td style="padding:7px 10px;font-size:12px;color:#30D158;letter-spacing:.08em;text-transform:uppercase">Lotti FIFO</td>`;
  group.forEach(w => {
    const lots = (w.lots||[]).filter(l=>l.qtyRimanente>0);
    rows += `<td style="padding:7px 10px;font-size:12px;color:#30D158">${lots.length > 0 ? lots.length+" lott"+(lots.length===1?"o":"i")+" attivi" : "nessuno"} <span style="font-size:11px;color:var(--txt4)">(verranno uniti)</span></td>`;
  });
  rows += `</tr>`;

  document.getElementById("dup-modal-body").innerHTML = `
    <div style="margin-bottom:12px;padding:10px 14px;background:rgba(191,95,255,.08);border:1px solid rgba(191,95,255,.2);border-radius:8px;font-size:12px;color:var(--txt3);line-height:1.7;display:flex;align-items:flex-start;gap:10px">
      <div style="flex:1">Seleziona per ogni campo il valore da tenere nel vino risultante.<br>
      <span style="color:var(--amber)">Giacenze e lotti FIFO</span> vengono sempre <strong style="color:var(--txt)">sommati automaticamente</strong>. Movimenti e fallate vengono riepilogati sul vino tenuto.</div>
      <div style="flex-shrink:0;padding-top:2px">${badgeHtml}</div>
    </div>
    <div style="overflow-x:auto;max-height:55vh;overflow-y:auto">
      <table style="border-collapse:collapse;width:100%;min-width:500px">
        <thead style="background:var(--bg3);position:sticky;top:0;z-index:1"><tr>${headerCols}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

function dupPrev(){
  if(_dupGroupIdx > 0){ _dupGroupIdx--; _renderDupModal(); }
}
function dupNext(){
  if(_dupGroupIdx < _dupGroups.length-1){ _dupGroupIdx++; _renderDupModal(); }
}

function mergeDuplicati(){
  const grp = _dupGroups[_dupGroupIdx];
  if(!grp || !grp.wines || grp.wines.length < 2){ notify("Gruppo non valido","err"); return; }
  const group = grp.wines;

  const fields = ["produttore","nome","annata","tipologia","regione","nazione","zona","vitigni","distributore","prezzoAcq","prezzoCarta","iva"];

  // Ricostruisce merged dai radio button selezionati
  const mergedWine = {};
  fields.forEach(f => {
    const selected = document.querySelector(`input[name="dup-field-${f}"]:checked`);
    const idx = selected ? parseInt(selected.value) : 0;
    mergedWine[f] = group[idx][f] ?? group[0][f];
  });

  // ID da mantenere = vino con più movimenti (o il primo) — lookup O(1) su conteggio pre-calcolato
  const _mergeMovCountMap = {};
  movements.forEach(m=>{ _mergeMovCountMap[m.wineId] = (_mergeMovCountMap[m.wineId]||0) + 1; });
  const movCounts = group.map(w => _mergeMovCountMap[w.id]||0);
  const keepIdx = movCounts.indexOf(Math.max(...movCounts));
  const keepWine = group[keepIdx];
  const removeIds = group.filter((_,i)=>i!==keepIdx).map(w=>w.id);

  // Somma giacenze e unisci lotti
  const totalGiacenza = group.reduce((s,w)=>(s + (parseInt(w.giacenza)||0)),0);
  const allLots = group.flatMap(w=>(w.lots||[]));

  // Unisci price history
  const allHistory = group.flatMap(w=>(w.priceHistory||[]));

  // Wine finale
  const finalWine = {
    ...keepWine,
    ...mergedWine,
    id: keepWine.id,
    giacenza: totalGiacenza,
    lots: allLots,
    priceHistory: allHistory.sort((a,b)=>(a.ts||0)-(b.ts||0)),
  };

  // Aggiorna movimenti e fallate: rilega i wineId rimossi al keepWine
  movements = movements.map(m =>
    removeIds.includes(m.wineId) ? {...m, wineId:keepWine.id, wineName:finalWine.nome, produttore:finalWine.produttore} : m
  );
  fallate = fallate.map(f =>
    removeIds.includes(f.wineId) ? {...f, wineId:keepWine.id, wineName:finalWine.nome, produttore:finalWine.produttore} : f
  );

  // Aggiorna lista vini: sostituisci keepWine, rimuovi gli altri
  wines = wines.map(w => w.id===keepWine.id ? finalWine : w).filter(w=>!removeIds.includes(w.id));

  scheduleSave();

  // Rimuovi il gruppo fuso dalla lista e aggiorna il modal
  _dupGroups.splice(_dupGroupIdx, 1);
  notify(`Vini fusi — ${removeIds.length} duplicat${removeIds.length===1?"o":"i"} rimoss${removeIds.length===1?"o":"i"}`);

  if(_dupGroups.length === 0){
    document.getElementById("dup-modal-backdrop").classList.add("hidden");
    _dupGroupIdx = 0;
    render();
    notify("Tutti i duplicati sono stati risolti");
  } else {
    if(_dupGroupIdx >= _dupGroups.length) _dupGroupIdx = _dupGroups.length-1;
    _renderDupModal();
    render();
  }
}

// ─── EVENT DELEGATION — INVENTARIO ───────────────────────────────────────────
// Click singolo  → seleziona la riga (highlight + topbar actions)
// Doppio click   → apre la modal di MODIFICA (openWineModal) su tutta la riga
document.getElementById("content").addEventListener("click", function(e){
  if(e.target.closest("button,input,select,a,label")) return;
  const tr = e.target.closest("tr[data-wine-id]");
  if(!tr) return;
  selectWineRow(tr.dataset.wineId);
});

document.getElementById("content").addEventListener("dblclick", function(e){
  if(e.target.closest("button,input,select,a,label")) return;
  const tr = e.target.closest("tr[data-wine-id]");
  if(!tr) return;
  e.preventDefault();
  e.stopPropagation();
  openWineModal(tr.dataset.wineId);
});

// ─── BRIDGE ORDINI_TESTATA → renderOrdini ────────────────────────────────────
/**
 * Carica le bozze da ordini_testata + ordini_righe in background.
 * Aggiorna _bozzeSb e fa re-render della sezione ordini se siamo lì.
 * Chiamata ogni volta che si apre la sezione Ordini.
 */
async function _loadBozzeSb() {
  if (!_sb) return;
  try {
    const { data: testate, error } = await _sb
      .from('ordini_testata')
      .select('*')
      .eq('user_id', _effectiveDbUser())
      .eq('stato', 'bozza');
    if (error || !testate || !testate.length) { _bozzeSb = []; return; }

    // Carica tutte le righe di queste bozze in un'unica query
    const ids = testate.map(t => t.id);
    const { data: righe } = await _sb
      .from('ordini_righe')
      .select('*')
      .in('testata_id', ids);

    // Associa le righe alla testata
    _bozzeSb = testate.map(t => ({
      ...t,
      righe: (righe || []).filter(r => r.testata_id === t.id)
    }));

    // Se siamo ancora nella sezione ordini, aggiorna silenziosamente
    if (section === 'ordini') {
      const c = document.getElementById('content');
      if (c) c.innerHTML = renderOrdini();
      afterRender();
    }
  } catch(e) {
    console.warn('_loadBozzeSb error:', e);
    _bozzeSb = [];
  }
}

// ─── BASI D'ORDINE AUTOMATICHE ────────────────────────────────────────────────

/**
 * Calcola la quantità da ordinare:
 * usa (soglia − giacenza) arrotondata alla cassetta (6bt), fallback 6.
 */
function _qtyDaOrdinare(w) {
  const soglia = parseInt(alertSoglie[w.id] ?? w.soglia ?? 0);
  const giac   = parseInt(w.giacenza ?? 0);
  if (soglia > 0 && soglia > giac) {
    const diff = soglia - giac;
    return Math.ceil(diff / 6) * 6;
  }
  return 6;
}

/**
 * Raggruppa i vini selezionati per distributore,
 * crea/trova la bozza su Supabase e fa batch-insert delle righe.
 * Fallback offline: aggiunge agli ordini locali.
 */
async function creaBasiOrdineDatiSelezionati() {
  if (!selIds.size) { notify('Nessun vino selezionato', 'err'); return; }

  const viniSel = [...selIds].map(id => wines.find(w => w.id === id)).filter(Boolean);
  if (!viniSel.length) { notify('Vini non trovati', 'err'); return; }

  // Raggruppa per distributore (fallback fornitore → "—")
  const byDist = {};
  viniSel.forEach(w => {
    const dist = (w.distributore || w.fornitore || '—').trim();
    (byDist[dist] = byDist[dist] || []).push(w);
  });

  if (_sb) {
    // ── ONLINE ──────────────────────────────────────────────────────────────
    let totRighe = 0;
    try {
      for (const [dist, wList] of Object.entries(byDist)) {
        // 1. Cerca bozza attiva
        let testataId;
        const { data: existing, error: errSel } = await _sb
          .from('ordini_testata')
          .select('id')
          .eq('user_id', _effectiveDbUser())
          .eq('distributore', dist)
          .eq('stato', 'bozza')
          .maybeSingle();
        if (errSel) throw errSel;

        if (existing) {
          testataId = existing.id;
        } else {
          const { data: newT, error: errIns } = await _sb
            .from('ordini_testata')
            .insert({ user_id: _effectiveDbUser(), distributore: dist, stato: 'bozza',
                      data_ordine: today(), note: '' })
            .select('id')
            .single();
          if (errIns) throw errIns;
          testataId = newT.id;
        }

        // 2. Evita duplicati wine_id già presenti nella bozza
        const { data: giaPres } = await _sb
          .from('ordini_righe')
          .select('wine_id')
          .eq('testata_id', testataId);
        const presentiSet = new Set((giaPres || []).map(r => r.wine_id));

        const wNuovi = wList.filter(w => !presentiSet.has(w.id));
        // Schema ordini_righe allineato (migrazione ordini_colonne_estese):
        // tutti i campi sono persistiti, non più ricostruiti dall'anagrafica.
        const _riga = w => ({
          testata_id:  testataId,
          wine_id:     w.id,
          nome_vino:   w.nome || '',
          produttore:  w.produttore || '',
          distributore: dist,
          annata:      w.annata || '',
          formato:     parseFloat(w.formato) || 0.75,
          prezzo_acq:  parseFloat(w.prezzoAcq) || null,
          iva:         parseInt(w.iva) || 22,
          qty_ordinata: _qtyDaOrdinare(w),
          note_riga:   '',
          tipologia:   w.tipologia || '',
          vitigni:     w.vitigni || '',
          regione:     w.regione || '',
          zona:        w.zona || '',
          nazione:     w.nazione || (()=>{ try{ return inferPaese("", w.regione, w.zona)||''; }catch(e){ return ''; } })(),
          prezzo_carta: parseFloat(w.prezzoCarta) || null,
          sconto_ref:  0
        });

        if (wNuovi.length) {
          // Rete di sicurezza per schemi non allineati (es. secondo locale):
          // si rimuove SOLO la colonna assente e si ritenta, senza perdere il resto.
          let payload = wNuovi.map(_riga);
          let errR = null;
          for (let tentativo = 0; tentativo < 10; tentativo++) {
            errR = (await _sb.from('ordini_righe').insert(payload)).error;
            if (!errR) break;
            const msg = String(errR.message || errR);
            const col = (msg.match(/'([a-z_]+)' column/i) || msg.match(/column "([a-z_]+)"/i) || [])[1];
            if (!col || !(col in payload[0])) break;
            console.warn(`ordini_righe: colonna "${col}" assente, la escludo e ritento`);
            payload = payload.map(p => { const q = { ...p }; delete q[col]; return q; });
          }
          if (errR) throw errR;
          totRighe += wNuovi.length;
        }
      }
      notify(`${totRighe} righe aggiunte a ${Object.keys(byDist).length} bozze ordine`);
      exitSel();
      await _loadBozzeSb(); // aggiorna il bridge così la sezione Ordini è subito allineata
    } catch(err) {
      console.error('creaBasiOrdine error:', err);
      notify('Errore: ' + (err.message || err), 'err');
    }
  } else {
    // ── OFFLINE: popola array locale orders ──────────────────────────────────
    for (const [dist, wList] of Object.entries(byDist)) {
      let ordine = orders.find(o =>
        (o.fornitore || o.distributore || '—') === dist && o.stato === 'attesa'
      );
      if (!ordine) {
        ordine = { id: uid(), fornitore: dist, dataOrdine: today(),
                   note: '', referenze: [], stato: 'attesa' };
        orders.push(ordine);
      }
      const presentiIds = new Set((ordine.referenze || []).map(r => r.wineId));
      wList.filter(w => !presentiIds.has(w.id)).forEach(w => {
        ordine.referenze.push({
          id: uid(), wineId: w.id,
          produttore: w.produttore || '', nomeVino: w.nome || '',
          annata: w.annata || '', tipologia: w.tipologia || '',
          vitigni: w.vitigni || '',
          prezzoAcq: w.prezzoAcq || '', iva: w.iva || 22,
          qty: _qtyDaOrdinare(w),
          regione: w.regione || '', zona: w.zona || '',
          nazione: w.nazione || 'Italia',
          prezzoCarta: w.prezzoCarta || '', formato: w.formato || ''
        });
      });
    }
    scheduleSave();
    notify(`Bozze offline: ${Object.keys(byDist).length} distrib., vai in Ordini`);
    exitSel();
    if (section === 'ordini') render();
  }
}

// ─── SHORTCUTS MODAL ─────────────────────────────────────────────────────────
function openShortcutsModal(){
  const sections = [
    {
      label: 'Globali',
      icon: ic("globe"),
      rows: [
        ['Esc', 'Chiude qualsiasi modal aperto'],
      ]
    },
    {
      label: 'Inventario',
      icon: ic("glass"),
      note: 'Solo fuori dai campi di testo',
      rows: [
        ['↑ ↓', 'Naviga riga per riga, scrolla automaticamente'],
        ['Space', 'Toggle checkbox riga selezionata (modalità multipla)'],
        ['/', 'Focus sulla barra di ricerca'],
        ['N', 'Nuovo vino'],
        ['E', 'Modifica vino selezionato'],
        ['P', 'Nota veloce sul vino selezionato'],
        ['Del /', 'Elimina vino selezionato'],
      ]
    },
    {
      label: 'Movimenti',
      icon: ic("box"),
      rows: [
        ['Ctrl + Enter', 'Registra carico / scarico'],
      ]
    },
  ];

  const html = sections.map(s => `
    <div style="margin-bottom:20px">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px">
        <span style="font-size:13px">${s.icon}</span>
        <span style="font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--txt3)">${s.label}</span>
        ${s.note ? `<span style="font-size:12px;color:var(--txt4);font-style:italic">— ${s.note}</span>` : ''}
        <div style="flex:1;height:1px;background:var(--border)"></div>
      </div>
      <div style="display:flex;flex-direction:column;gap:4px">
        ${s.rows.map(([k,d]) => `
        <div style="display:flex;align-items:center;gap:12px;padding:6px 10px;border-radius:var(--radius-sm);background:rgba(58,58,60,.3)">
          <kbd style="display:inline-flex;align-items:center;justify-content:center;min-width:80px;padding:3px 10px;background:var(--bg3);border:1px solid var(--border2);border-bottom:2px solid var(--border2);border-radius:6px;font-family:'Montserrat',monospace;font-size:12px;font-weight:600;color:var(--txt2);white-space:nowrap;flex-shrink:0">${k}</kbd>
          <span style="font-size:13px;color:var(--txt2)">${d}</span>
        </div>`).join('')}
      </div>
    </div>
  `).join('');

  document.getElementById('shortcuts-modal-body').innerHTML = html;
  document.getElementById('shortcuts-modal-backdrop').classList.remove('hidden');
}

function closeShortcutsModal(e){
  if(e && e.target !== document.getElementById('shortcuts-modal-backdrop')) return;
  document.getElementById('shortcuts-modal-backdrop').classList.add('hidden');
}

// ─── KEYBOARD SHORTCUTS GLOBALI ───────────────────────────────────────────────
// Escape → chiude qualsiasi modal aperto
// /      → focus ricerca inventario (solo se sezione inventario)
// N      → apre modal Aggiungi Vino (solo se sezione inventario, fuori da input)
document.addEventListener('keydown', function(e){
  // Escape: chiude modal aperto — funziona sempre, anche dentro input
  if(e.key === 'Escape'){
    const modals = [
      'wine-modal-backdrop','bulk-modal-backdrop','dup-modal-backdrop',
      'note-veloce-backdrop','db-config-backdrop','shortcuts-modal-backdrop'
    ];
    let closed = false;
    modals.forEach(id => {
      const el = document.getElementById(id);
      if(el && !el.classList.contains('hidden')){ el.classList.add('hidden'); closed = true; }
    });
    // chiude anche modal dinamici iniettati da renderMovimenti / renderOrdini
    ['mov-edit-backdrop','ordine-modal-backdrop','ricezione-modal-backdrop','ordine-evaso-modal-backdrop'].forEach(id => {
      const el = document.getElementById(id);
      if(el && !el.classList.contains('hidden')){ el.classList.add('hidden'); closed = true; }
    });
    if(closed) return;
  }

  // Shortcut solo se loggato e fuori da campi di testo
  if(!sessionStorage.getItem('cm_logged')) return;
  if(e.target.matches('input,select,textarea')) return;
  if(e.ctrlKey || e.metaKey || e.altKey) return;

  // Ctrl+Enter → conferma form Movimenti (registra carico/scarico)
  if((e.key === 'Enter') && (e.ctrlKey || e.metaKey) && section === 'movimenti'){
    e.preventDefault();
    registraMovimento();
    return;
  }

  // / → focus barra di ricerca inventario
  if(e.key === '/' && section === 'inventario'){
    e.preventDefault();
    const inv = document.getElementById('inv-search');
    if(inv){ inv.focus(); inv.select(); }
    return;
  }
  // N → nuovo vino (solo inventario, modal non aperto)
  if((e.key === 'n' || e.key === 'N') && section === 'inventario'){
    const anyOpen = ['wine-modal-backdrop','bulk-modal-backdrop'].some(id => {
      const el = document.getElementById(id);
      return el && !el.classList.contains('hidden');
    });
    if(!anyOpen) openWineModal(null);
    return;
  }
  // E → modifica vino selezionato (inventario)
  if((e.key === 'e' || e.key === 'E') && section === 'inventario'){
    if(_selectedWineId){ openWineModal(_selectedWineId); }
    return;
  }
  // P → nota veloce su vino selezionato (inventario)
  if((e.key === 'p' || e.key === 'P') && section === 'inventario'){
    if(_selectedWineId){ openNoteVeloce(_selectedWineId); }
    return;
  }
  // Delete / Backspace → elimina vino selezionato (inventario)
  if((e.key === 'Delete' || e.key === 'Backspace') && section === 'inventario'){
    if(_selectedWineId){ deleteWine(_selectedWineId); }
    return;
  }
  // ArrowDown / ArrowUp → naviga le righe inventario con tastiera
  if((e.key === 'ArrowDown' || e.key === 'ArrowUp') && section === 'inventario'){
    e.preventDefault();
    const ids = _selAllIds.length ? _selAllIds
      : [...document.querySelectorAll('.inv-table tr[data-wine-id]')].map(r=>r.dataset.wineId);
    if(!ids.length) return;
    const cur = ids.indexOf(_selectedWineId);
    const next = e.key === 'ArrowDown'
      ? (cur < 0 ? 0 : Math.min(cur+1, ids.length-1))
      : (cur < 0 ? ids.length-1 : Math.max(cur-1, 0));
    selectWineRow(ids[next]);
    // scroll morbido alla riga
    const row = document.querySelector(`.inv-table tr[data-wine-id="${ids[next]}"]`);
    if(row) row.scrollIntoView({block:'nearest',behavior:'smooth'});
    return;
  }
  // Space → toggle checkbox selezione multipla sulla riga focalizzata (non hover)
  if(e.key === ' ' && section === 'inventario' && selMode === 'wines' && _selectedWineId){
    e.preventDefault();
    toggleSel(_selectedWineId);
    _updateBulkBar();
    return;
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// MODULO OFFLINE — sopravvivenza a sessioni lunghe senza rete (PC in cantina)
// Non tocca la logica di salvataggio: la avvolge.
//  • _saveLocalBackup() già scrive su localStorage a ogni modifica (sincrono):
//    i dati NON si perdono. Qui aggiungiamo ciò che mancava:
//  • flag di "modifiche pendenti" che sopravvive a reload e chiusura browser
//  • ri-tentativo automatico al ritorno della rete + retry periodico
//  • banner sempre visibile con quante modifiche e da quanto
//  • avviso se si chiude la pagina con la coda piena
// ══════════════════════════════════════════════════════════════════════════════
(function(){
  const K_SINCE = _lsKey("pending_since");
  let _bannerEl = null, _tick = null;

  function _pendingSince(){
    const v = parseInt(localStorage.getItem(K_SINCE)||"0",10);
    return v > 0 ? v : 0;
  }
  function _markPending(){
    if(!_pendingSince()){ try{ localStorage.setItem(K_SINCE, String(Date.now())); }catch{} }
    _renderBanner();
  }
  function _clearPending(){
    try{ localStorage.removeItem(K_SINCE); }catch{}
    _renderBanner();
  }

  // Quante modifiche ai movimenti non sono ancora sul ledger
  function _pendingCount(){
    try{
      let n = 0;
      const base = _movSyncBaseline;
      movements.forEach(m => { if(base.get(m.id) !== _movHash(m)) n++; });
      return n;
    }catch{ return 0; }
  }

  function _minutes(ms){ return Math.max(1, Math.round(ms/60000)); }

  function _renderBanner(){
    const since = _pendingSince();
    const offline = !navigator.onLine;
    if(!since && !offline){ if(_bannerEl){ _bannerEl.remove(); _bannerEl=null; } return; }

    if(!_bannerEl){
      _bannerEl = document.createElement("div");
      _bannerEl.id = "cm-offline-banner";
      _bannerEl.style.cssText =
        "position:fixed;left:0;right:0;bottom:0;z-index:9999;"+
        "display:flex;align-items:center;justify-content:center;gap:14px;"+
        "padding:10px 16px;font-size:13px;font-weight:600;letter-spacing:.02em;"+
        "font-family:inherit;color:#fff;box-shadow:0 -4px 18px rgba(0,0,0,.35)";
      document.body.appendChild(_bannerEl);
    }
    const n = _pendingCount();
    const t = since ? " · in attesa da "+_minutes(Date.now()-since)+" min" : "";
    _bannerEl.style.background = offline ? "#8a1420" : (since ? "#8a5b14" : "#14603a");
    _bannerEl.innerHTML =
      (offline ? ic("plug")+" Offline" : ic("clock")+" Da sincronizzare") +
      (n ? " · "+n+" moviment"+(n===1?"o":"i") : "") + t +
      (navigator.onLine
        ? ' <button id="cm-ob-retry" style="margin-left:10px;padding:5px 12px;border:1px solid rgba(255,255,255,.5);background:transparent;color:#fff;border-radius:6px;cursor:pointer;font:inherit">Invia ora</button>'
        : ' <span style="opacity:.75;font-weight:400">i dati restano salvati sul computer</span>');
    const b = document.getElementById("cm-ob-retry");
    if(b) b.onclick = function(){ cmFlushOutbox(true); };
  }

  // ── Flush: riusa forceSave(), che è il percorso di scrittura completo ────────
  window.cmFlushOutbox = async function(manuale){
    if(!navigator.onLine || !_sb) return;
    if(!_pendingSince() && !manuale) return;
    if(typeof _saveInFlight !== "undefined" && _saveInFlight) return;
    try{
      await forceSave();
      if(_dbStatusState !== "err") _clearPending();
    }catch(e){ console.warn("[OFFLINE] flush fallito:", e); }
  };

  // ── Aggancio allo stato DB esistente: unica fonte di verità ─────────────────
  let _dbStatusState = "";
  const _origSetDbStatus = _setDbStatus;
  _setDbStatus = function(state, label){
    _dbStatusState = state;
    try{
      if(state === "ok") _clearPending();
      else if(state === "pending" || state === "err") _markPending();
    }catch{}
    return _origSetDbStatus.apply(this, arguments);
  };

  // ── Ritorno della rete + retry periodico ───────────────────────────────────
  window.addEventListener("online",  function(){ _renderBanner(); setTimeout(cmFlushOutbox, 1200); });
  window.addEventListener("offline", function(){ _renderBanner(); });
  setInterval(function(){ if(_pendingSince() && navigator.onLine) cmFlushOutbox(); }, 60000);
  _tick = setInterval(_renderBanner, 30000);

  // ── Avviso se si chiude con roba non sincronizzata ─────────────────────────
  window.addEventListener("beforeunload", function(e){
    if(!_pendingSince()) return;
    e.preventDefault(); e.returnValue = "";
    return "";
  });

  document.addEventListener("DOMContentLoaded", _renderBanner);
  setTimeout(_renderBanner, 1500);

  // ── POLL MULTI-POSTAZIONE ──────────────────────────────────────────────────
  // Ogni 25s controlla la versione remota: se un'altra postazione ha salvato,
  // assorbe le sue modifiche via rebase (le nostre non salvate restano sopra).
  // Salta se: offline, salvataggio in corso/in coda, scheda in background,
  // modal aperto o si sta digitando (_rebaseOnRemote + _renderIfIdle).
  setInterval(async function(){
    try{
      if(!navigator.onLine || !_sb) return;
      if(_saveInFlight || _savePending || saveTimer) return;
      // FIX RESURREZIONE: se ci sono modifiche locali non ancora sul cloud
      // (giacenze scaricate in attesa di flush del blob), NON rebasare: il
      // remoto ha giacenze vecchie e le sovrascriverebbe. Il ledger e' gia'
      // salvo, ma la giacenza del blob si perderebbe. Aspetta il commit.
      if(typeof _unsyncedMovCount==="function" && _unsyncedMovCount()>0) return;
      if(_pendingOps>0) return;
      if(document.hidden) return;
      if(typeof modalWine !== "undefined" && modalWine) return;
      const a = document.activeElement;
      if(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
      const rv = await _sbReadVersion();
      if(rv === null || rv <= _localVersion) return;
      await _rebaseOnRemote();
      _renderIfIdle();
      notify("Aggiornato con le modifiche di un'altra postazione");
    }catch{}
  }, 25000);
})();

// ─── TRASFERIMENTI TRA LOCALI — pagina dedicata (ricerca + carrello + storico) ─
// Isolamento totale: nessuna credenziale cross-project. Comunicazione SOLO via
// manifesto base64/.json. Costo-neutro: i lotti viaggiano col costo originale e
// i tipi "trasferimento-uscita"/"trasferimento-entrata" NON sono carico/scarico
// ⇒ _isAcquisto()/_isCaricoIniziale() li ignorano già, il P&L resta pulito.
// Ogni movimento porta con sé la propria riga di manifesto (tLine + snapshot
// lotti): lo storico è ricostruibile e il manifesto ri-generabile senza tabelle
// aggiuntive. Idempotenza per transferId verificata sul ledger movimenti.
var TRANSFER_MANIFEST_V = 2;

var _tfQ        = "";              // query ricerca referenze
var _tfSel      = new Set();       // wineId spuntati nei risultati
var _tfCart     = [];              // [{wineId, qty}] righe dell'invio in preparazione
var _tfMeta     = {dest:"", data:"", note:"", mode:"bottiglie"};  // mode: "bottiglie" | "scheda"
var _tfHistQ    = "";
var _tfHistTab  = "tutti";         // tutti | inviati | ricevuti
var _tfOpen     = new Set();       // gruppi storico espansi (transferId|dir)

function _tfNorm(s){ return (s==null?"":String(s)).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,""); }
// Una referenza gia' presente ma incompleta (creata da un manifesto vecchio, o
// a mano in fretta) va ARRICCHITA con i dati che arrivano, senza mai sovrascrivere
// un valore gia' inserito: il locale ricevente e' padrone dei propri prezzi.
function _tfArricchisci(w,line){
  const out={...w};
  const vuoto=v=>v===undefined||v===null||String(v).trim()==="";
  ["distributore","produttore","annata","vitigni","tipologia","regione","nazione","zona"].forEach(k=>{
    if(vuoto(out[k]) && !vuoto(line[k])) out[k]=k==="vitigni"?_normVitigni(line[k]):line[k];
  });
  if(!(parseFloat(out.formato)>0) && parseFloat(line.formato)>0) out.formato=parseFloat(line.formato);
  if(!(parseInt(out.iva)>0) && parseInt(line.iva)>0) out.iva=parseInt(line.iva);
  [["prezzoCarta","prezzoCarta"],["prezzoCalice","prezzoCalice"],["prezzoAcq","prezzoAcq"]].forEach(([k,src])=>{
    if(!(parseFloat(out[k])>0) && parseFloat(line[src])>0) out[k]=k==="prezzoCalice"?_pCalice(line[src]):parseFloat(line[src]);
  });
  if(vuoto(out.nazione)) out.nazione="Italia";
  return out;
}
function _transferMatchKey(o){
  // Il FORMATO fa parte dell'identita' della referenza: senza, un Magnum in
  // arrivo si fondeva con la 0.75 omonima, sommando giacenze e mescolando lotti
  // a prezzi diversi (stesso difetto trovato sul Barolo Le Coste 2020).
  return [(o.produttore||"").trim().toLowerCase(),
          (o.nome||"").trim().toLowerCase(),
          (o.annata||"").toString().trim().toLowerCase(),
          (parseFloat(o.formato)||0.75).toString()].join("|");
}
function _b64EncodeUtf8(str){ return btoa(unescape(encodeURIComponent(str))); }
function _b64DecodeUtf8(b64){ return decodeURIComponent(escape(atob(b64))); }
function _tfIsTransfer(m){ return !!m && !m.deleted && (m.tipo==="trasferimento-uscita"||m.tipo==="trasferimento-entrata"); }

// ── RICERCA REFERENZE ────────────────────────────────────────────────────────
function _tfResults(){
  const q=_tfNorm(_tfQ).trim();
  if(q.length<1) return [];
  const toks=q.split(/\s+/).filter(Boolean);
  if(_tfMeta.mode==="bar"){
    // Schede bar (bar.js): anagrafica prodotti, nessuna giacenza in viaggio
    const ps=(typeof _barTfProdotti==="function"?_barTfProdotti():[]).map(_tfBarItem)
      .filter(w=>{ const hay=_tfNorm([w.nome,w.produttore,w._bar.tipo,w._bar.fornitore,w.regione].join(" ")); return toks.every(t=>hay.includes(t)); });
    ps.sort((a,b)=>_tfNorm(a.nome).localeCompare(_tfNorm(b.nome)));
    return ps.slice(0,80);
  }
  const out=wines.filter(w=>{
    if(_tfMeta.mode!=="scheda" && (parseInt(w.giacenza)||0)<=0) return false;
    const hay=_tfNorm([w.nome,w.produttore,w.annata,w.vitigni,w.tipologia,w.regione,w.nazione,w.zona,w.sku,w.distributore].join(" "));
    return toks.every(t=>hay.includes(t));
  });
  out.sort((a,b)=>{
    const an=_tfNorm(a.nome), bn=_tfNorm(b.nome), t0=toks[0];
    const as=an.startsWith(t0)?0:1, bs=bn.startsWith(t0)?0:1;
    return as!==bs ? as-bs : an.localeCompare(bn);
  });
  return out.slice(0,80);
}
function _tfBarItem(p){ return {id:p.tfId,nome:p.nome,produttore:p.produttore||"",annata:"",regione:_barCatLbl(p.cat),sku:"",giacenza:parseInt(p.giacTf)||0,_bar:p}; }
function _tfItem(id){
  if(_tfMeta.mode==="bar"){ const p=(typeof _barTfProdotti==="function"?_barTfProdotti():[]).find(x=>x.tfId===id); return p?_tfBarItem(p):null; }
  return wines.find(x=>x.id===id);
}
function _tfSetQ(v){ _tfQ=v; _tfRenderResults(); }
function _tfToggleSel(id){ if(_tfSel.has(id)) _tfSel.delete(id); else _tfSel.add(id); _tfRenderResults(); }
function _tfSelAll(on){ if(on) _tfResults().forEach(w=>_tfSel.add(w.id)); else _tfResults().forEach(w=>_tfSel.delete(w.id)); _tfRenderResults(); }
function _tfAddOne(id){ _tfAddIds([id]); }
function _tfAddSelected(){
  const ids=_tfResults().filter(w=>_tfSel.has(w.id)).map(w=>w.id);
  if(!ids.length){ notify("Nessuna referenza selezionata","err"); return; }
  _tfAddIds(ids);
}
function _tfAddIds(ids){
  // In modalità "solo scheda" la giacenza è irrilevante (si clona la referenza,
  // nessuna bottiglia si muove): il guard su g<=0 vale solo per le bottiglie.
  const scheda=_tfMeta.mode!=="bottiglie";
  let added=0, skipped=0;
  ids.forEach(id=>{
    const w=_tfItem(id); if(!w) return;
    const g=parseInt(w.giacenza)||0;
    if(!scheda && g<=0){ skipped++; return; }
    const ex=_tfCart.find(l=>l.wineId===id);
    if(ex){ ex.qty=Math.min(g,(parseInt(ex.qty)||0)+1); }
    else { _tfCart.push({wineId:id,qty:Math.min(g,1)}); added++; }
    _tfSel.delete(id);
  });
  if(added) notify(`${added} referenz${added===1?"a aggiunta":"e aggiunte"} all'invio`);
  else if(skipped) notify(`${skipped} referenz${skipped===1?"a senza giacenza":"e senza giacenza"}: usa "Solo scheda" per inviare la sola anagrafica`,"err");
  else notify("Quantità aggiornata");
  _tfRenderResults(); _tfRenderCart();
}
function _tfSetQty(id,v){
  const l=_tfCart.find(x=>x.wineId===id); if(!l) return;
  const w=_tfItem(id); const g=parseInt(w?.giacenza)||0;
  let q=parseInt(v)||0; if(q<0)q=0; if(q>g)q=g;
  l.qty=q; _tfRenderCart();
}
function _tfStepQty(id,d){ const l=_tfCart.find(x=>x.wineId===id); if(!l) return; _tfSetQty(id,(parseInt(l.qty)||0)+d); }
function _tfRemove(id){ _tfCart=_tfCart.filter(l=>l.wineId!==id); _tfRenderCart(); _tfRenderResults(); }
function _tfClearCart(){ if(!_tfCart.length) return; _tfCart=[]; _tfRenderCart(); _tfRenderResults(); }
// oninput su "destinazione" NON deve ri-renderare #tf-cart: l'input vive dentro
// quel container e il re-render lo ricrea perdendo il focus a ogni lettera.
// Si aggiorna il solo stato del pulsante Genera.
function _tfMetaSet(k,v){ _tfMeta[k]=v; if(k==="dest") _tfSyncGenBtn(); }
function _tfReady(){
  const scheda=_tfMeta.mode!=="bottiglie";
  if(!(_tfMeta.dest||"").trim() || !_tfCart.length) return false;
  if(_tfMeta.mode==="bar"){ // pezzi opzionali: 0 = solo scheda
    return _tfCart.every(l=>{ const g=parseInt(_tfItem(l.wineId)?.giacenza)||0, q=parseInt(l.qty)||0; return q>=0 && q<=g; });
  }
  if(scheda) return true;
  let tot=0;
  for(const l of _tfCart){
    const g=parseInt(wines.find(x=>x.id===l.wineId)?.giacenza)||0, q=parseInt(l.qty)||0;
    if(q<=0||q>g) return false;
    tot+=q;
  }
  return tot>0;
}
function _tfSyncGenBtn(){
  const b=document.getElementById("tf-genera"); if(!b) return;
  const ok=_tfReady();
  b.style.opacity=ok?"":"0.4";
  b.style.pointerEvents=ok?"":"none";
}

// ── STORICO (derivato dai movimenti, nessuna tabella aggiuntiva) ─────────────
function _tfHistory(){
  const g=new Map();
  if(typeof _barTfHistory==="function") _barTfHistory().forEach(x=>g.set(x.key,x));
  movements.forEach(m=>{
    if(!_tfIsTransfer(m)) return;
    const dir=m.tipo==="trasferimento-uscita"?"out":"in";
    const tid=m.transferId||("legacy-"+m.id);
    const k=tid+"|"+dir;
    if(!g.has(k)) g.set(k,{key:k,transferId:tid,dir,data:m.data||"",ts:m.ts||0,
      controparte:(dir==="out"?(m.dest||""):(m.from||"")),note:m.transferNote||"",lines:[],tot:0});
    const grp=g.get(k);
    grp.ts=Math.max(grp.ts,m.ts||0);
    if(!grp.controparte) grp.controparte=(dir==="out"?(m.dest||""):(m.from||_tfFromNote(m.note)));
    if(!grp.note && m.transferNote) grp.note=m.transferNote;
    const q=parseInt(m.qty)||0;
    grp.lines.push({movId:m.id,wineId:m.wineId,nome:m.wineName||"",produttore:m.produttore||"",annata:(m.tLine&&m.tLine.annata)||"",qty:q,tLine:m.tLine||null});
    grp.tot+=q;
  });
  return [...g.values()].sort((a,b)=> (b.ts||0)-(a.ts||0) || (b.data||"").localeCompare(a.data||""));
}
function _tfFromNote(n){ const s=String(n||""); return s.startsWith("da ")?s.slice(3).trim():""; }
function _tfHistFiltered(){
  const q=_tfNorm(_tfHistQ).trim();
  return _tfHistory().filter(g=>{
    if(_tfHistTab==="inviati" && g.dir!=="out") return false;
    if(_tfHistTab==="ricevuti" && g.dir!=="in") return false;
    if(!q) return true;
    const hay=_tfNorm([g.controparte,g.note,g.data,g.transferId,...g.lines.map(l=>l.nome+" "+l.produttore+" "+l.annata)].join(" "));
    return q.split(/\s+/).every(t=>hay.includes(t));
  });
}
function _tfHistSetQ(v){ _tfHistQ=v; _tfRenderHist(); }
function _tfHistSetTab(t){ _tfHistTab=t; _tfRenderHist(); }
function _tfToggleOpen(k){ if(_tfOpen.has(k)) _tfOpen.delete(k); else _tfOpen.add(k); _tfRenderHist(); }
function _tfDestKnown(){
  const s=new Set();
  _tfHistory().forEach(g=>{ if(g.controparte) s.add(g.controparte); });
  return [...s].sort();
}

// ── PAGINA ───────────────────────────────────────────────────────────────────
function renderTrasferimenti(){
  if(!_tfMeta.data) _tfMeta.data=today();
  return `
  <div class="card" style="margin-bottom:20px;border-color:rgba(90,200,250,.35)">
    <div style="font-size:12px;letter-spacing:.25em;text-transform:uppercase;color:#5AC8FA;margin-bottom:4px">${ic("refresh")} Trasferimenti tra locali</div>
    <div style="font-size:13px;color:var(--txt3)">Costo-neutro · isolamento totale · nessun impatto su acquisti, ricavi e P&amp;L. Cerca le referenze, componi l'invio, genera il manifesto e passalo al locale ricevente.</div>
  </div>

  <div class="card" style="margin-bottom:20px">
    <div style="font-size:12px;letter-spacing:.25em;text-transform:uppercase;color:var(--txt2);margin-bottom:12px">${ic("upload")} Nuovo invio</div>
    <input id="tf-q" class="form-input" style="width:100%" placeholder="Cerca referenza: nome, produttore, annata, vitigno, regione, SKU…"
      value="${h(_tfQ)}" oninput="_tfSetQ(this.value)" autocomplete="off">
    <div id="tf-results" style="margin-top:10px">${_tfResultsHtml()}</div>
    <div id="tf-cart" style="margin-top:18px">${_tfCartHtml()}</div>
  </div>

  <div class="card" style="margin-bottom:20px">
    <div style="font-size:12px;letter-spacing:.25em;text-transform:uppercase;color:var(--txt2);margin-bottom:10px">${ic("inbox")} Ricevi un manifesto</div>
    <textarea id="tf-ricev" class="form-input" style="width:100%;height:90px;font-family:monospace;font-size:12px;resize:vertical"
      placeholder="Incolla qui il codice manifesto (base64 o JSON)…" oninput="_tfRicevPreview()"></textarea>
    <div style="display:flex;align-items:center;gap:10px;margin-top:8px;flex-wrap:wrap">
      <label class="btn-outline btn-sm" style="cursor:pointer;display:inline-flex;align-items:center;gap:4px;padding:6px 12px">
        ${ic("folder")} Carica file .json <input type="file" accept=".json,.txt" onchange="_tfRicevFile(event)" style="display:none"></label>
      <button class="btn-primary btn-sm" id="tf-ricev-btn" onclick="_tfConfermaRicevi()" disabled style="opacity:.4;pointer-events:none">${ic("inbox")} Importa</button>
    </div>
    <div id="tf-ricev-preview" style="margin-top:12px;font-size:13px;color:var(--txt2)"></div>
  </div>

  <div class="card">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px">
      <div style="font-size:12px;letter-spacing:.25em;text-transform:uppercase;color:var(--txt2)">${ic("folder")} Storico trasferimenti</div>
      <button class="btn-outline btn-sm" onclick="_tfExportStoricoCSV()">↓ Esporta CSV</button>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px">
      <input id="tf-hist-q" class="form-input" style="flex:1;min-width:200px" placeholder="Filtra storico: locale, referenza, data, nota…" value="${h(_tfHistQ)}" oninput="_tfHistSetQ(this.value)" autocomplete="off">
      ${["tutti","inviati","ricevuti"].map(t=>`<button class="btn-outline btn-sm" onclick="_tfHistSetTab('${t}')" style="${_tfHistTab===t?"border-color:#5AC8FA;color:#5AC8FA":""}">${t==="tutti"?"Tutti":t==="inviati"?ic("upload")+" Inviati":ic("inbox")+" Ricevuti"}</button>`).join("")}
    </div>
    <div id="tf-hist">${_tfHistHtml()}</div>
  </div>`;
}

function _tfResultsHtml(){
  const schedaMode=_tfMeta.mode!=="bottiglie";
  if(!_tfQ.trim()) return `<div style="font-size:12px;color:var(--txt4);padding:6px 0">Scrivi almeno una parola per cercare ${schedaMode?"tra tutte le referenze in anagrafica (anche esaurite)":"tra le referenze con giacenza disponibile"}.</div>`;
  const res=_tfResults();
  if(!res.length) return `<div style="font-size:12px;color:#fb923c;padding:6px 0">Nessuna referenza ${schedaMode?"in anagrafica":"disponibile"} per «${h(_tfQ)}».</div>`;
  const nSel=res.filter(w=>_tfSel.has(w.id)).length;
  const rows=res.map(w=>{
    const g=parseInt(w.giacenza)||0;
    const inCart=_tfCart.find(l=>l.wineId===w.id);
    const on=_tfSel.has(w.id);
    return `<div style="display:flex;align-items:center;gap:10px;padding:7px 8px;border-bottom:1px solid var(--border);${on?"background:rgba(90,200,250,.07)":""}">
      <input type="checkbox" ${on?"checked":""} onchange="_tfToggleSel('${w.id}')" style="cursor:pointer">
      <div style="flex:1;min-width:0;cursor:pointer" onclick="_tfToggleSel('${w.id}')">
        <div style="font-size:13px;color:var(--txt);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(w.nome)}${w.annata?` <span style="color:var(--amber)">${h(w.annata)}</span>`:""}</div>
        <div style="font-size:12px;color:var(--txt3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(w.produttore||"—")}${w.regione?" · "+h(w.regione):""}${w.sku?" · "+h(w.sku):""}</div>
      </div>
      <div style="font-size:12px;color:var(--txt2);white-space:nowrap">${_tfMeta.mode==="bar"?g+"pz":g+"bt"}${inCart?` <span style="color:#5AC8FA">· ${inCart.qty+" "}in invio</span>`:""}</div>
      <button class="btn-outline btn-sm" style="padding:3px 9px" onclick="_tfAddOne('${w.id}')">＋</button>
    </div>`;
  }).join("");
  return `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
      <span style="font-size:12px;color:var(--txt4)">${res.length} risultat${res.length===1?"o":"i"}${res.length===80?" (primi 80)":""}</span>
      <button class="btn-outline btn-sm" style="padding:2px 8px;font-size:12px" onclick="_tfSelAll(true)">Seleziona tutti</button>
      <button class="btn-outline btn-sm" style="padding:2px 8px;font-size:12px" onclick="_tfSelAll(false)">Deseleziona</button>
      <button class="btn-primary btn-sm" style="padding:2px 10px;font-size:12px;${nSel?"":"opacity:.4;pointer-events:none"}" onclick="_tfAddSelected()">${ic("plus")} Aggiungi selezionati (${nSel})</button>
    </div>
    <div style="max-height:340px;overflow:auto;border:1px solid var(--border)">${rows}</div>`;
}
function _tfRenderResults(){ const el=document.getElementById("tf-results"); if(el) el.innerHTML=_tfResultsHtml(); }

function _tfSchedaLine(w){
  return {nome:w.nome,produttore:w.produttore||"",distributore:w.distributore||"",annata:w.annata||"",
    vitigni:w.vitigni||"",tipologia:w.tipologia||"Rosso",formato:parseFloat(w.formato)||0.75,
    regione:w.regione||"",nazione:w.nazione||"Italia",zona:w.zona||"",
    prezzoAcq:parseFloat(w.prezzoAcq)||0,iva:parseInt(w.iva)||22,
    prezzoCarta:parseFloat(w.prezzoCarta)||0,prezzoCalice:_pCalice(w.prezzoCalice),qty:0,lots:[]};
}
function _tfSchedaCreate(line){
  const nz=inferPaese(line.nazione,line.regione,line.zona)||line.nazione||"Italia";
  return {id:uid(),nome:line.nome,produttore:line.produttore||"",distributore:line.distributore||"",
    annata:line.annata||"",vitigni:_normVitigni(line.vitigni||""),tipologia:line.tipologia||"Rosso",
    formato:parseFloat(line.formato)||0.75,regione:line.regione||"",nazione:nz,zona:line.zona||"",
    prezzoAcq:parseFloat(line.prezzoAcq)||0,iva:parseInt(line.iva)||22,
    prezzoCarta:parseFloat(line.prezzoCarta)||0,prezzoCalice:_pCalice(line.prezzoCalice),
    sku:_nextSku(),giacenza:0,lots:[]};
}
function _tfSetMode(m){
  const prev=_tfMeta.mode;
  _tfMeta.mode=(m==="scheda"||m==="bar")?m:"bottiglie";
  // vini e prodotti bar hanno id diversi: cambiando famiglia l'invio riparte vuoto
  if((prev==="bar")!==(_tfMeta.mode==="bar")){ _tfCart=[]; _tfSel.clear(); }
  if(_tfMeta.mode==="bottiglie"){ // tornando alle bottiglie riporta le righe a una qty sensata
    _tfCart.forEach(l=>{ const g=parseInt(wines.find(x=>x.id===l.wineId)?.giacenza)||0; l.qty=Math.min(g,Math.max(1,parseInt(l.qty)||0)); });
  }
  _tfRenderResults(); _tfRenderCart();
}
function _tfCartHtml(){
  const dl=_tfDestKnown();
  const scheda=_tfMeta.mode!=="bottiglie";
  const _mb=(k,icn,l)=>`<button class="btn-outline btn-sm" style="${_tfMeta.mode===k?"border-color:#5AC8FA;color:#5AC8FA":""}" onclick="_tfSetMode('${k}')">${ic(icn)} ${l}</button>`;
  const modeSw=`<div style="display:flex;gap:6px;margin-bottom:12px;flex-wrap:wrap">${_mb("bottiglie","box","Bottiglie")}${_mb("scheda","file","Solo scheda")}${typeof _barTfProdotti==="function"?_mb("bar","file","Schede bar"):""}</div>`;
  const head=`<div style="font-size:12px;letter-spacing:.25em;text-transform:uppercase;color:var(--txt2);margin-bottom:8px">${ic("box")} Invio in preparazione</div>`+modeSw;
  if(!_tfCart.length) return head+`<div style="font-size:12px;color:var(--txt4)">Nessuna referenza nell'invio. Cerca qui sopra e aggiungi con ＋ o in blocco.</div>`;
  let tot=0, err=false;
  const isBar=_tfMeta.mode==="bar";
  const rows=_tfCart.map(l=>{
    const w=_tfItem(l.wineId);
    const g=parseInt(w?.giacenza)||0, q=parseInt(l.qty)||0;
    if(!scheda){ tot+=q; if(q<=0||q>g) err=true; }
    if(isBar){ tot+=q; if(q<0||q>g) err=true; }
    const qtyCell=(scheda&&!isBar)?`<span style="font-size:12px;padding:2px 8px;border:1px solid #3a86a8;color:#5AC8FA;white-space:nowrap">${ic("file")} scheda</span>`:`<button class="btn-outline btn-sm" style="padding:2px 7px" onclick="_tfStepQty('${l.wineId}',-1)">−</button><input class="form-input" type="number" min="${isBar?0:1}" max="${g}" step="1" value="${q}" onfocus="this.select()" oninput="_tfSetQtySoft('${l.wineId}',this.value)" onchange="_tfSetQty('${l.wineId}',this.value)" style="width:64px;display:inline-block;text-align:center;margin:0 4px"><button class="btn-outline btn-sm" style="padding:2px 7px" onclick="_tfStepQty('${l.wineId}',1)">＋</button>`;
    return `<tr>
      <td style="padding:6px 8px">${h(w?.nome||"?")}${w?.annata?` <span style="color:var(--amber)">${h(w.annata)}</span>`:""}<div style="font-size:12px;color:var(--txt3)">${h(w?.produttore||"")}</div></td>
      <td class="r" style="padding:6px 8px;color:var(--txt3);white-space:nowrap">${isBar?h(w?.regione||"")+" · "+g+"pz":g+"bt"}</td>
      <td class="r" style="padding:6px 8px;white-space:nowrap">${qtyCell}</td>
      <td class="c" style="padding:6px 8px"><button class="btn-outline btn-sm" style="padding:2px 8px;border-color:rgba(255,69,58,.4);color:#FF6B6B" onclick="_tfRemove('${l.wineId}')">${ic("x")}</button></td>
    </tr>`;
  }).join("");
  const ready=_tfReady();
  const footer=isBar?(err?"Quantità non valida su una o più righe (max = giacenza di oggi).":`${_tfCart.length} prodotti · <b style="color:#5AC8FA">${tot}pz</b> · 0 pezzi = invia solo la scheda · costo-neutro`):scheda?`${_tfCart.length} schede · <b style="color:#5AC8FA">nessuno spostamento di giacenza</b> · clona la referenza completa`:(err?"Quantità non valida su una o più righe (max = giacenza).":`${_tfCart.length} referenze · <b style="color:#5AC8FA">${tot}bt</b> · costo lotti trasferito invariato (costo-neutro)`);
  return head+`
    <table style="width:100%;border-collapse:collapse;font-size:13px">
      <thead><tr style="font-size:11px;letter-spacing:.15em;text-transform:uppercase;color:var(--txt4);border-bottom:1px solid var(--border)">
        <th style="text-align:left;padding:4px 8px">Referenza</th><th class="r" style="padding:4px 8px">Disp.</th><th class="r" style="padding:4px 8px">${(scheda&&!isBar)?"Tipo":"Qtà invio"}</th><th style="width:40px"></th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="form-grid g2" style="margin-top:14px">
      <div><label class="form-label">Locale destinazione *</label>
        <input class="form-input" list="tf-dest-list" placeholder="es. Portland" value="${h(_tfMeta.dest)}" oninput="_tfMetaSet('dest',this.value)">
        <datalist id="tf-dest-list">${dl.map(d=>`<option value="${h(d)}">`).join("")}</datalist></div>
      <div><label class="form-label">Data invio</label>
        <input class="form-input" type="date" value="${h(_tfMeta.data||today())}" onchange="_tfMetaSet('data',this.value)"></div>
    </div>
    <div class="form-row" style="margin-top:10px"><label class="form-label">Nota (opzionale)</label>
      <input class="form-input" placeholder="es. rifornimento sala" value="${h(_tfMeta.note)}" oninput="_tfMetaSet('note',this.value)"></div>
    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:14px">
      <div style="font-size:12px;color:${err?"#FF453A":"var(--txt3)"}">${footer}</div>
      <div style="display:flex;gap:8px">
        <button class="btn-outline btn-sm" onclick="_tfClearCart()">Svuota</button>
        <button class="btn-primary" id="tf-genera" style="${ready?"":"opacity:.4;pointer-events:none"}" onclick="_tfGenera()">${(scheda&&!(isBar&&tot>0))?ic("file")+" Genera manifesto schede":ic("box")+" Genera manifesto"}</button>
      </div>
    </div>`;
}
function _tfRenderCart(){ const el=document.getElementById("tf-cart"); if(el) el.innerHTML=_tfCartHtml(); }
// oninput non deve ri-renderare (perderebbe il focus): aggiorna solo il modello.
function _tfSetQtySoft(id,v){ const l=_tfCart.find(x=>x.wineId===id); if(l) l.qty=parseInt(v)||0; _tfSyncGenBtn(); }

// ── GENERAZIONE MANIFESTO + USCITA ───────────────────────────────────────────
function _tfLotsSnapshot(w,qty){
  let rem=qty; const snap=[];
  const upd=(w.lots||[]).map(l=>{
    if(rem<=0||(parseInt(l.qtyRimanente)||0)<=0) return l;
    const c=Math.min(rem,parseInt(l.qtyRimanente)||0); rem-=c;
    snap.push({prezzoAcq:parseFloat(l.prezzoAcq)||0,iva:parseInt(l.iva)||parseInt(w.iva)||22,qty:c,data:l.data||"",fattura:l.fattura||"",fornitore:l.fornitore||""});
    return {...l,qtyRimanente:(parseInt(l.qtyRimanente)||0)-c};
  });
  if(rem>0){ // vino legacy senza lotti sufficienti: snapshot al costo scheda
    snap.push({prezzoAcq:parseFloat(w.prezzoAcq)||0,iva:parseInt(w.iva)||22,qty:rem,data:today(),fattura:"",fornitore:""});
  }
  return {snap,upd};
}
function _tfManifestLine(w,qty,snap){
  // Deve trasportare gli STESSI campi di _tfSchedaLine: prima mancavano
  // distributore, formato e prezzoCalice, quindi il locale ricevente creava
  // una scheda monca (distributore vuoto, formato forzato a 0.75).
  return {nome:w.nome,produttore:w.produttore||"",distributore:w.distributore||"",
    annata:w.annata||"",vitigni:w.vitigni||"",tipologia:w.tipologia||"Rosso",
    formato:parseFloat(w.formato)||0.75,
    regione:w.regione||"",nazione:w.nazione||"Italia",zona:w.zona||"",iva:parseInt(w.iva)||22,
    prezzoAcq:parseFloat(w.prezzoAcq)||0,
    prezzoCarta:parseFloat(w.prezzoCarta)||0,prezzoCalice:_pCalice(w.prezzoCalice),qty,lots:snap};
}
function _tfGenera(){
  if(!_syncGate("Carico da fattura")) return;
  const dest=(_tfMeta.dest||"").trim();
  if(!dest){ notify("Indica il locale destinazione","err"); return; }
  if(!_tfCart.length){ notify("Nessuna referenza nell'invio","err"); return; }
  const data=_tfMeta.data||today();
  const note=(_tfMeta.note||"").trim();
  if(_tfMeta.mode==="bar"){
    const lines=[], righe=[];
    for(const l of _tfCart){
      const w=_tfItem(l.wineId);
      if(!w){ notify("Prodotto non trovato, rimuovilo dall'invio","err"); return; }
      const q=parseInt(l.qty)||0, g=parseInt(w.giacenza)||0;
      if(q<0||q>g){ notify(`Giacenza insufficiente su ${w.nome} (${g} disponibili)`,"err"); return; }
      const line=_barSchedaLine(w._bar,q);
      lines.push(line); righe.push({p:w._bar,line});
    }
    const transferId=uid();
    const tot=lines.reduce((s,l)=>s+(parseInt(l.qty)||0),0);
    const manifest={v:TRANSFER_MANIFEST_V,type:"cantina-transfer",mode:"bar",transferId,
      from:NOME_LOCALE,fromDbUser:_effectiveDbUser(),dest,data,note,lines};
    const fine=()=>{
      _tfCart=[]; _tfMeta={dest:"",data:today(),note:"",mode:"bar"}; _tfSel.clear(); _tfQ="";
      notify(tot?`Trasferimento registrato: ${tot}pz → ${dest}`:`${lines.length} schede bar pronte per ${dest}`);
      render(); _tfShowManifesto(manifest);
    };
    if(tot>0) _barTfUscita(righe,{transferId,dest,data,note}).then(fine);
    else fine();
    return;
  }
  if(_tfMeta.mode==="scheda"){
    const lines=[];
    for(const l of _tfCart){
      const w=wines.find(x=>x.id===l.wineId);
      if(!w){ notify("Referenza non trovata, rimuovila dall'invio","err"); return; }
      lines.push(_tfSchedaLine(w));
    }
    const manifest={v:TRANSFER_MANIFEST_V,type:"cantina-transfer",mode:"scheda",transferId:uid(),
      from:NOME_LOCALE,fromDbUser:_effectiveDbUser(),dest,data,note,lines};
    _tfCart=[]; _tfMeta={dest:"",data:today(),note:"",mode:"scheda"}; _tfSel.clear(); _tfQ="";
    notify(`${lines.length} schede pronte per ${dest} (nessuna bottiglia spostata)`);
    render(); _tfShowManifesto(manifest); return;
  }
  const prepared=[];
  for(const l of _tfCart){
    const w=wines.find(x=>x.id===l.wineId);
    if(!w){ notify("Referenza non trovata, rimuovila dall'invio","err"); return; }
    const q=parseInt(l.qty)||0, g=parseInt(w.giacenza)||0;
    if(q<=0){ notify(`Quantità non valida su ${w.nome}`,"err"); return; }
    if(q>g){ notify(`Giacenza insufficiente su ${w.nome} (${g} disponibili)`,"err"); return; }
    prepared.push({w,q});
  }
  const transferId=uid();
  const lines=[], newMovs=[];
  let winesNext=wines;
  prepared.forEach(({w,q})=>{
    const cur=winesNext.find(x=>x.id===w.id);
    const {snap,upd}=_tfLotsSnapshot(cur,q);
    const line=_tfManifestLine(cur,q,snap);
    lines.push(line);
    winesNext=winesNext.map(x=> x.id!==cur.id ? x : {...x,giacenza:Math.max(0,(parseInt(x.giacenza)||0)-q),lots:upd});
    newMovs.push({id:uid(),wineId:cur.id,wineName:cur.nome,produttore:cur.produttore,nazione:cur.nazione||"",
      tipo:"trasferimento-uscita",qty:q,data,fattura:"",fornitore:"",
      note:"→ "+dest+(note?" · "+note:""),ts:Date.now(),
      origine:"trasferimento",transferId,dest,transferNote:note,tLine:line});
  });
  const tot=lines.reduce((s,l)=>s+l.qty,0);
  wines=winesNext;
  movements=[...newMovs,...movements];
  scheduleSave(); clearTimeout(saveTimer); _flushSave();
  const manifest={v:TRANSFER_MANIFEST_V,type:"cantina-transfer",transferId,
    from:NOME_LOCALE,fromDbUser:_effectiveDbUser(),dest,data,note,lines};
  _tfCart=[]; _tfMeta={dest:"",data:today(),note:"",mode:"bottiglie"}; _tfSel.clear(); _tfQ="";
  notify(`Trasferimento registrato: ${tot}bt → ${dest}`);
  render();
  _tfShowManifesto(manifest);
}
function _tfManifestFromGroup(g){
  const lines=g.lines.map(l=>l.tLine).filter(Boolean);
  if(!lines.length) return null;
  return {v:TRANSFER_MANIFEST_V,type:"cantina-transfer",...(g.mode?{mode:g.mode}:{}),transferId:g.transferId,
    from:NOME_LOCALE,fromDbUser:_effectiveDbUser(),dest:g.controparte||"",data:g.data||today(),note:g.note||"",lines};
}
function _tfShowManifestoGroup(key){
  const g=_tfHistory().find(x=>x.key===key);
  if(!g){ notify("Trasferimento non trovato","err"); return; }
  const man=_tfManifestFromGroup(g);
  if(!man){ notify("Manifesto non ricostruibile (trasferimento antecedente all'aggiornamento)","err"); return; }
  _tfShowManifesto(man);
}
function _tfShowManifesto(manifest){
  const json=JSON.stringify(manifest,null,2);
  const b64=_b64EncodeUtf8(json);
  const tot=manifest.lines.reduce((s,l)=>s+(parseInt(l.qty)||0),0);
  const isScheda=manifest.mode==="scheda"||(manifest.mode==="bar"&&!tot);
  const un=manifest.mode==="bar"?"pz":"bt";
  const isOrdine=manifest.type==="cantina-order";
  const fname=`trasferimento_${(NOME_LOCALE||"cantina").replace(/[^a-z0-9]+/gi,"-").toLowerCase()}_${String(manifest.transferId).slice(0,8)}.json`;
  document.getElementById("man-backdrop")?.remove();
  const bd=document.createElement("div");
  bd.className="modal-backdrop"; bd.id="man-backdrop";
  bd.style.cssText="position:fixed;inset:0;background:rgba(0,0,0,.6);backdrop-filter:blur(4px);z-index:41;display:flex;align-items:center;justify-content:center;padding:16px";
  bd.innerHTML=`
    <div class="modal" style="max-width:560px" onclick="event.stopPropagation()">
      <div class="modal-header"><h2>${ic("checkCircle")} Manifesto pronto</h2>
        <button style="font-size:18px;color:var(--txt3)" onclick="document.getElementById('man-backdrop').remove()">${ic("x")}</button></div>
      <div class="modal-body">
        <div style="font-size:13px;color:var(--txt2);margin-bottom:10px">${isOrdine?`${ic("cart")} Ordine <b>${h(manifest.ordine?.fornitore||"")}</b> · `:""}${manifest.lines.length} referenze · ${isScheda?"solo schede · nessuna bottiglia":tot+un}${isOrdine?" da ordinare":""} → <b>${h(manifest.dest||"destinazione")}</b>. Consegna questo codice al locale ricevente (incolla in <b>Ricevi</b>) oppure scarica il file.</div>
        <div style="max-height:130px;overflow:auto;border:1px solid var(--border);margin-bottom:10px">${manifest.lines.map(l=>`<div style="padding:4px 8px;border-bottom:1px solid var(--border);font-size:12px">${(isScheda||!(parseInt(l.qty)>0))?ic("file"):`${parseInt(l.qty)||0}${un}`} · <b>${h(l.nome)}</b>${l.annata?" "+h(l.annata):""} — ${h(l.produttore||"")}</div>`).join("")}</div>
        <textarea id="man-b64" readonly class="form-input" style="width:100%;height:110px;font-family:monospace;font-size:12px;resize:vertical" onclick="this.select()">${b64}</textarea>
        <div style="font-size:12px;color:var(--txt4);margin-top:6px">transferId: ${h(manifest.transferId)}</div>
      </div>
      <div class="modal-footer">
        <button class="btn-outline" onclick="navigator.clipboard.writeText(document.getElementById('man-b64').value).then(()=>notify('Codice copiato'))">${ic("clipboard")} Copia codice</button>
        <button class="btn-primary" onclick="_downloadManifesto(${JSON.stringify(fname)})">${ic("save")} Scarica .json</button>
      </div>
    </div>`;
  bd._json=json;
  bd.addEventListener("click",e=>{ if(e.target===bd) bd.remove(); });
  document.body.appendChild(bd);
}
function _downloadManifesto(fname){
  const bd=document.getElementById("man-backdrop"); if(!bd) return;
  const blob=new Blob([bd._json],{type:"application/json"});
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a"); a.href=url; a.download=fname; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}

// ── MANIFESTO ORDINE ─────────────────────────────────────────────────────────
// Passa un ORDINE COMPILATO da un locale all'altro (es. Aviner: Lagrandissima →
// Palinurobar). Viaggia la sola testata + referenze: nessuna giacenza, nessun
// lotto, nessun costo. Il ricevente ottiene un ordine "in attesa" identico, che
// caricherà a magazzino con il normale flusso di ricezione.
// Idempotente: l'import è bloccato se orders contiene già lo stesso transferId.
var ORDER_MANIFEST_V = 1;
function _ordManifestRef(r){
  return {
    produttore:(r.produttore||"").trim(), nomeVino:(r.nomeVino||"").trim(),
    vitigni:r.vitigni||"", annata:(r.annata||"").trim(), tipologia:r.tipologia||"Rosso",
    formato:parseFloat(r.formato)||0.75, nazione:(r.nazione||"Italia").trim(),
    regione:(r.regione||"").trim(), zona:(r.zona||"").trim(),
    prezzoAcq:parseFloat(r.prezzoAcq)||0, iva:parseInt(r.iva)||22,
    prezzoCarta:parseFloat(r.prezzoCarta)||0, qty:parseInt(r.qty)||1,
    scontoRef:parseFloat(r.scontoRef)||0
  };
}
function inviaOrdineAdAltroLocale(id){
  if(!CONFIG.trasferimenti){ notify("Trasferimenti non attivi su questo locale","err"); return; }
  const src=(orders||[]).find(o=>o.id===id) || (_bozzeSb||[]).find(b=>b.id===id);
  if(!src){ notify("Ordine non trovato","err"); return; }
  const refs=(src.referenze||(src.righe||[]).map(_refFromRigaSb)||[]).map(_ordManifestRef).filter(r=>r.nomeVino);
  if(!refs.length){ notify("Ordine senza referenze","err"); return; }
  const dest=(prompt("Locale destinazione (es. Palinurobar):", "")||"").trim();
  if(!dest) return;
  const manifest={
    v:ORDER_MANIFEST_V, type:"cantina-order", mode:"ordine", transferId:uid(),
    from:NOME_LOCALE, fromDbUser:_effectiveDbUser(), dest, data:today(),
    ordine:{ dataOrdine:src.dataOrdine||today(), fornitore:src.fornitore||src.distributore||"",
             note:src.note||"", sconto:parseFloat(src.sconto)||0, categoria:_ordCat(src), referenze:refs },
    // riepilogo per l'anteprima/modale, stesso formato dei manifesti referenza
    lines:refs.map(r=>({nome:r.nomeVino,produttore:r.produttore,annata:r.annata,qty:r.qty}))
  };
  _tfShowManifesto(manifest);
}
function _ordImportaManifesto(man){
  if((orders||[]).some(o=>o._importId===man.transferId)){ notify("Ordine già importato","err"); return; }
  const o=man.ordine||{};
  const refs=(o.referenze||[]).filter(r=>r&&r.nomeVino).map(r=>{
    const fmt=String(parseFloat(r.formato)||0.75);
    // Aggancio alla referenza locale solo se nome + produttore + annata + formato
    // coincidono: col solo nome un "Langhe Nebbiolo 2023" si agganciava al primo
    // omonimo di un altro produttore e la ricezione caricava sulla scheda sbagliata.
    // Senza match il wineId resta vuoto e la ricezione creerà la scheda.
    const _lc=x=>String(x||"").toLowerCase().trim();
    const wineId=(wines.find(w=>_lc(w.nome)===_lc(r.nomeVino)
      && _lc(w.produttore)===_lc(r.produttore) && _lc(w.annata)===_lc(r.annata)
      && String(parseFloat(w.formato)||0.75)===fmt)||{}).id||"";
    return {..._ordManifestRef(r), id:uid(), wineId};
  });
  if(!refs.length){ notify("Manifesto ordine senza referenze","err"); return; }
  orders.push({ id:uid(), fornitore:o.fornitore||"", dataOrdine:o.dataOrdine||today(),
    note:[o.note,`importato da ${man.from||"altro locale"}`].filter(Boolean).join(" · "),
    sconto:parseFloat(o.sconto)||0, referenze:refs, stato:"attesa",
    _importId:man.transferId, _importFrom:man.from||"", categoria:_ordCat(o) });
  scheduleSave();
  try{ clearTimeout(saveTimer); _flushSave(); }catch{}
  const ta=document.getElementById("tf-ricev"); if(ta) ta.value="";
  notify(`Ordine importato da ${man.from||"altro locale"} — ${refs.length} referenze, in attesa`);
  go("ordini");
}

// ── RICEZIONE ────────────────────────────────────────────────────────────────
function _parseManifesto(raw){
  raw=(raw||"").trim(); if(!raw) return null;
  let obj=null;
  try{ obj=JSON.parse(raw); }catch{
    try{ obj=JSON.parse(_b64DecodeUtf8(raw.replace(/\s+/g,""))); }catch{ return null; }
  }
  if(!obj) return null;
  // Manifesto ORDINE: stesso involucro, payload in obj.ordine. `lines` resta
  // popolato (anteprima/riepilogo) così il resto della pipeline non cambia.
  if(obj.type==="cantina-order") return (obj.ordine && Array.isArray(obj.lines)) ? obj : null;
  if(obj.type!=="cantina-transfer"||!Array.isArray(obj.lines)||!obj.lines.length) return null;
  return obj;
}
function _tfRicevFile(ev){
  const f=ev.target.files&&ev.target.files[0]; if(!f) return;
  const r=new FileReader();
  r.onload=()=>{ const ta=document.getElementById("tf-ricev"); if(ta){ ta.value=(r.result||"").toString(); _tfRicevPreview(); } };
  r.readAsText(f); ev.target.value="";
}
function _tfRicevPreview(){
  const raw=document.getElementById("tf-ricev")?.value||"";
  const el=document.getElementById("tf-ricev-preview");
  const btn=document.getElementById("tf-ricev-btn");
  const enable=b=>{ if(!btn)return; btn.disabled=!b; btn.style.opacity=b?"1":".4"; btn.style.pointerEvents=b?"auto":"none"; };
  const man=_parseManifesto(raw);
  if(!man){ if(el) el.innerHTML=raw.trim()?`<span style="color:#FF453A">Manifesto non valido o illeggibile</span>`:""; enable(false); return; }
  if(man.type==="cantina-order"){
    const o=man.ordine||{};
    const dup=(orders||[]).some(x=>x._importId===man.transferId);
    const self=man.fromDbUser && man.fromDbUser===_effectiveDbUser();
    const tot=(o.referenze||[]).reduce((s2,r)=>s2+(parseInt(r.qty)||0),0);
    const rows=(o.referenze||[]).map(r=>`<div style="padding:4px 0;border-bottom:1px solid var(--border)">${parseInt(r.qty)||0}bt · <b>${h(r.nomeVino||"?")}</b>${r.annata?" "+h(r.annata):""} — ${h(r.produttore||"")}</div>`).join("");
    if(el) el.innerHTML=`
      <div style="margin-bottom:8px">${ic("cart")} <b>Ordine</b> da <b>${h(man.from||"?")}</b> · fornitore <b>${h(o.fornitore||"—")}</b> · ${h(_fmtDataIT(o.dataOrdine||man.data||""))} · ${(o.referenze||[]).length} referenze · ${tot}bt${o.sconto?` · sconto ${o.sconto}%`:""}</div>
      ${rows}
      <div style="margin-top:8px;font-size:12px;color:var(--txt4)">Verrà creato un ordine <b>in attesa</b>. Nessuna giacenza e nessun costo finché non confermi l'arrivo.</div>
      ${dup?`<div style="margin-top:10px;color:#fb923c">${ic("alert")} Ordine già importato (transferId ${h(String(man.transferId).slice(0,8))})</div>`:""}
      ${self?`<div style="margin-top:10px;color:#FF453A">${ic("alert")} Manifesto generato da questa stessa cantina</div>`:""}`;
    enable(!dup && !self); return;
  }
  if(man.mode==="bar"){
    const self=man.fromDbUser && man.fromDbUser===_effectiveDbUser();
    const ok=typeof _barImportaSchede==="function";
    const totPz=man.lines.reduce((s,l)=>s+(parseInt(l.qty)||0),0);
    const dupBar=totPz>0 && typeof _barTfRicevuto==="function" && _barTfRicevuto(man.transferId);
    const keys=new Set(ok?_barProdotti().map(p=>p.key):[]);
    const rows=man.lines.map(l=>{
      const known=keys.has(_barKey(l.produttore,l.nome,l.formato));
      const q=parseInt(l.qty)||0;
      return `<div style="padding:4px 0;border-bottom:1px solid var(--border)">${ok?_barCatDot(l.cat):""}${q>0?q+"pz · ":""}<b>${h(l.nome)}</b> — ${h(l.produttore||"")}${l.formato?" · "+h(String(l.formato))+" L":""} <span style="color:${known?"var(--txt4)":"#30D158"};font-size:12px">${known?"· già presente":"· nuova scheda bar"}</span></div>`;
    }).join("");
    if(el) el.innerHTML=`
      <div style="margin-bottom:8px">${ic("file")} Bar · da <b>${h(man.from||"?")}</b> · ${h(_fmtDataIT(man.data||""))} · ${man.lines.length} prodotti · ${totPz?`<b>${totPz}pz</b>`:"nessuna giacenza"}${man.note?" · "+h(man.note):""}</div>
      ${rows}
      <div style="margin-top:8px;font-size:12px;color:var(--txt4)">Prezzi di vendita restano quelli di questo locale.${totPz?" I pezzi entrano in giacenza bar oggi, senza contare come acquisto.":" Arrivano solo le schede."}</div>
      ${dupBar?`<div style="margin-top:10px;color:#fb923c">${ic("alert")} Trasferimento già ricevuto (transferId ${h(String(man.transferId).slice(0,8))}) — reimportazione bloccata</div>`:""}
      ${ok?"":`<div style="margin-top:10px;color:#FF453A">${ic("alert")} Modulo Bar non disponibile su questo locale</div>`}
      ${self?`<div style="margin-top:10px;color:#FF453A">${ic("alert")} Manifesto generato da questa stessa cantina</div>`:""}`;
    enable(ok && !self && !dupBar); return;
  }
  if(man.mode==="scheda"){
    const self=man.fromDbUser && man.fromDbUser===_effectiveDbUser();
    const rows=man.lines.map(l=>{
      const known=wines.some(w=>_transferMatchKey(w)===_transferMatchKey(l));
      return `<div style="padding:4px 0;border-bottom:1px solid var(--border)"><b>${h(l.nome)}</b>${l.annata?" "+h(l.annata):""} — ${h(l.produttore||"")} <span style="color:${known?"var(--txt4)":"#30D158"};font-size:12px">${known?"· già presente":"· clona scheda"}</span></div>`;
    }).join("");
    if(el) el.innerHTML=`
      <div style="margin-bottom:8px">${ic("file")} Solo schede · da <b>${h(man.from||"?")}</b> · ${h(_fmtDataIT(man.data||""))} · ${man.lines.length} referenze · nessuna bottiglia${man.note?" · "+h(man.note):""}</div>
      ${rows}
      ${self?`<div style="margin-top:10px;color:#FF453A">${ic("alert")} Manifesto generato da questa stessa cantina</div>`:""}`;
    enable(!self); return;
  }
  const dup=movements.some(m=>m.tipo==="trasferimento-entrata"&&m.transferId===man.transferId);
  const self=man.fromDbUser && man.fromDbUser===_effectiveDbUser();
  const tot=man.lines.reduce((s,l)=>s+(parseInt(l.qty)||0),0);
  const rows=man.lines.map(l=>{
    const key=_transferMatchKey(l);
    const known=wines.some(w=>_transferMatchKey(w)===key);
    return `<div style="padding:4px 0;border-bottom:1px solid var(--border)">${parseInt(l.qty)||0}bt · <b>${h(l.nome)}</b>${l.annata?" "+h(l.annata):""} — ${h(l.produttore||"")} <span style="color:${known?"var(--txt4)":"#30D158"};font-size:12px">${known?"· aggiorna esistente":"· nuova referenza"}</span></div>`;
  }).join("");
  if(el) el.innerHTML=`
    <div style="margin-bottom:8px">Da <b>${h(man.from||"?")}</b> · ${h(_fmtDataIT(man.data||""))} · ${man.lines.length} referenze · ${tot}bt${man.note?" · "+h(man.note):""}</div>
    ${rows}
    ${dup?`<div style="margin-top:10px;color:#fb923c">${ic("alert")} Trasferimento già ricevuto (transferId ${h(String(man.transferId).slice(0,8))}) — reimportazione bloccata</div>`:""}
    ${self?`<div style="margin-top:10px;color:#FF453A">${ic("alert")} Questo manifesto è stato generato da questa stessa cantina — importarlo duplicherebbe le bottiglie</div>`:""}`;
  enable(!dup && !self);
}
function _tfConfermaRicevi(){
  if(!_syncGate("Importazione fattura")) return;
  const raw=document.getElementById("tf-ricev")?.value||"";
  const man=_parseManifesto(raw);
  if(!man){ notify("Manifesto non valido","err"); return; }
  if(man.fromDbUser && man.fromDbUser===_effectiveDbUser()){ notify("Manifesto emesso da questa stessa cantina","err"); return; }
  if(man.type==="cantina-order"){ _ordImportaManifesto(man); return; }
  if(man.mode==="bar"){
    if(typeof _barImportaSchede!=="function"){ notify("Modulo Bar non disponibile","err"); return; }
    const conPz=man.lines.some(l=>(parseInt(l.qty)||0)>0);
    (conPz? _barTfEntrata(man) : _barImportaSchede(man.lines)).then(r=>{
      if(r.gia){ notify("Trasferimento già ricevuto","err"); return; }
      const ta=document.getElementById("tf-ricev"); if(ta) ta.value="";
      const coda=(r.presenti?` · ${r.presenti} già presenti`:"")+(r.completate?` · ${r.completate} completate`:"");
      if(r.pz) notify(`Ricevuti ${r.pz}pz bar da ${man.from||"?"}${r.nuove?` · ${r.nuove} schede nuove`:""}`);
      else notify(r.nuove||r.completate? `${r.nuove} schede bar create${coda}` : `Nessuna scheda nuova: ${r.presenti} già presenti`);
      render();
    });
    return;
  }
  if(movements.some(m=>m.tipo==="trasferimento-entrata"&&m.transferId===man.transferId)){
    notify("Trasferimento già ricevuto","err"); return;
  }
  if(man.mode==="scheda"){
    let clonate=0, presenti=0, arricchite=0;
    man.lines.forEach(line=>{
      if(!line||!line.nome) return;
      const key=_transferMatchKey(line);
      const idx=wines.findIndex(w=>_transferMatchKey(w)===key);
      if(idx>=0){
        // Gia' presente: non si duplica, ma si completano i campi rimasti vuoti.
        const prima=JSON.stringify(wines[idx]);
        const dopo=_tfArricchisci(wines[idx],line);
        if(JSON.stringify(dopo)!==prima){ wines=wines.map((x,i)=>i===idx?dopo:x); arricchite++; }
        presenti++; return;
      }
      wines=[...wines,_tfSchedaCreate(line)]; clonate++;
    });
    const coda=(presenti?` · ${presenti} già presenti`:"")+(arricchite?` · ${arricchite} completate`:"");
    if(clonate===0 && arricchite===0){ notify(`Nessuna scheda nuova: ${presenti} già presenti`); }
    else { scheduleSave(); clearTimeout(saveTimer); _flushSave(); notify(`${clonate} schede clonate${coda}`); }
    if(section==="trasferimenti") render(); else if(section==="inventario") renderInventarioOnly(); else render();
    return;
  }
  let created=0, updated=0, totBt=0;
  const newMovs=[];
  const data=today();
  man.lines.forEach(line=>{
    const qtyLine=parseInt(line.qty)||0; if(qtyLine<=0) return;
    const recLots=(Array.isArray(line.lots)&&line.lots.length?line.lots:[{prezzoAcq:0,iva:line.iva||22,qty:qtyLine}])
      .map(s=>({id:uid(),data:s.data||data,fattura:s.fattura||"",fornitore:s.fornitore||"",prezzoAcq:parseFloat(s.prezzoAcq)||0,iva:parseInt(s.iva)||parseInt(line.iva)||22,qtyCaricata:parseInt(s.qty)||0,qtyRimanente:parseInt(s.qty)||0}));
    const key=_transferMatchKey(line);
    const idx=wines.findIndex(w=>_transferMatchKey(w)===key);
    let target;
    if(idx>=0){
      target=_tfArricchisci(wines[idx],line);
      wines=wines.map((x,i)=> i!==idx ? x : {..._tfArricchisci(x,line),giacenza:(parseInt(x.giacenza)||0)+qtyLine,lots:[...(x.lots||[]),...recLots]});
      updated++;
    } else {
      const nz=inferPaese(line.nazione,line.regione,line.zona)||line.nazione||"Italia";
      target={id:uid(),nome:line.nome,produttore:line.produttore||"",
        distributore:line.distributore||"",annata:line.annata||"",vitigni:_normVitigni(line.vitigni||""),
        tipologia:line.tipologia||"Rosso",formato:parseFloat(line.formato)||0.75,
        regione:line.regione||"",nazione:nz,zona:line.zona||"",
        prezzoAcq:parseFloat(recLots[0]?.prezzoAcq)||parseFloat(line.prezzoAcq)||0,
        iva:parseInt(line.iva)||22,prezzoCarta:parseFloat(line.prezzoCarta)||0,
        prezzoCalice:_pCalice(line.prezzoCalice),
        sku:_nextSku(),giacenza:qtyLine,lots:recLots};
      wines=[...wines,target];
      created++;
    }
    newMovs.push({id:uid(),wineId:target.id,wineName:target.nome,produttore:target.produttore,nazione:target.nazione||"",
      tipo:"trasferimento-entrata",qty:qtyLine,data,fattura:"",fornitore:"",
      note:"da "+(man.from||"?")+(man.note?" · "+man.note:""),ts:Date.now(),
      origine:"trasferimento",transferId:man.transferId,from:man.from||"",transferNote:man.note||"",tLine:line});
    totBt+=qtyLine;
  });
  if(totBt===0){ notify("Nessuna riga valida nel manifesto","err"); return; }
  movements=[...newMovs,...movements];
  scheduleSave(); clearTimeout(saveTimer); _flushSave();
  notify(`Ricevuti ${totBt}bt · ${updated} referenze aggiornate, ${created} nuove`);
  if(section==="trasferimenti") render();
  else if(section==="inventario") renderInventarioOnly(); else render();
}

// ── STORICO: HTML ────────────────────────────────────────────────────────────
function _tfHistHtml(){
  const gs=_tfHistFiltered();
  if(!gs.length) return `<div style="font-size:12px;color:var(--txt4);padding:6px 0">Nessun trasferimento${_tfHistQ?" per «"+h(_tfHistQ)+"»":""}.</div>`;
  return gs.map(g=>{
    const out=g.dir==="out";
    const col=out?"#5AC8FA":"#30D158";
    const open=_tfOpen.has(g.key);
    const det=open?`<div style="margin-top:8px;border-top:1px solid var(--border)">
        ${g.lines.map(l=>`<div style="display:flex;justify-content:space-between;gap:10px;padding:4px 0;border-bottom:1px solid var(--border);font-size:12px">
          <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(l.nome)}${l.annata?` <span style="color:var(--amber)">${h(l.annata)}</span>`:""} <span style="color:var(--txt3)">${h(l.produttore||"")}</span></span>
          <span style="color:${col};white-space:nowrap">${out?"−":"+"}${l.qty}${g.mode==="bar"?"pz":"bt"}</span></div>`).join("")}
        <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <span style="font-size:12px;color:var(--txt4)">ID ${h(String(g.transferId).slice(0,8))}</span>
          ${out?`<button class="btn-outline btn-sm" style="padding:2px 8px;font-size:12px" onclick="_tfShowManifestoGroup('${g.key}')">${ic("clipboard")} Rivedi manifesto</button>`:""}
        </div></div>`:"";
    return `<div style="border:1px solid var(--border);border-left:2px solid ${col};padding:10px 12px;margin-bottom:8px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;cursor:pointer" onclick="_tfToggleOpen('${g.key}')">
        <div style="min-width:0">
          <div style="font-size:13px;color:var(--txt)"><span style="color:${col}">${out?ic("upload")+" Inviato a":ic("inbox")+" Ricevuto da"}</span> <b>${h(g.controparte||"—")}</b></div>
          <div style="font-size:12px;color:var(--txt3)">${h(_fmtDataIT(g.data))} · ${g.lines.length} referenze${g.note?" · "+h(g.note):""}</div>
        </div>
        <div style="font-family:'Montserrat',sans-serif;font-size:1.05rem;color:${col};white-space:nowrap">${out?"−":"+"}${g.tot}${g.mode==="bar"?"pz":"bt"} <span style="font-size:12px;color:var(--txt4)">${open?"▲":"▼"}</span></div>
      </div>${det}</div>`;
  }).join("");
}
function _tfRenderHist(){ const el=document.getElementById("tf-hist"); if(el) el.innerHTML=_tfHistHtml(); }

function _tfExportStoricoCSV(){
  const gs=_tfHistFiltered();
  if(!gs.length){ notify("Nessun trasferimento da esportare","err"); return; }
  const headers=["Data","Direzione","Locale","Referenza","Produttore","Annata","Bottiglie","Nota","TransferID"];
  const rows=[];
  gs.forEach(g=>g.lines.forEach(l=>rows.push([
    g.data,g.dir==="out"?"INVIATO":"RICEVUTO",g.controparte||"",l.nome,l.produttore||"",l.annata||"",
    (g.dir==="out"?"-":"+")+l.qty,g.note||"",g.transferId])));
  dlCSV(toCSV([headers,...rows]),`trasferimenti_${new Date().toLocaleDateString("it-IT").replace(/\//g,"-")}.csv`);
  notify("Storico trasferimenti esportato");
}

// Registrazione voce di menu + titolo sezione: la differenza tra i tre locali
// resta interamente in CONFIG.trasferimenti, manager.js è identico ovunque.
// La vecchia versione era un IIFE one-shot su #sidebar-nav: se manager.js
// veniva eseguito prima che la sidebar esistesse (o se l'host HTML usava un
// contenitore con id diverso) la voce non veniva MAI installata e la sezione
// diventava irraggiungibile. Ora: ricerca su piu' selettori + ritentativi.
function _tfInstallNav(){
  if(!CONFIG.trasferimenti) return true;
  SECTION_TITLES.trasferimenti="Trasferimenti";
  const nav=document.getElementById("sidebar-nav")
    || document.querySelector('.sidebar-nav, #sidebar nav, nav.sidebar, #sidebar')
    || (document.querySelector('.nav-btn')||{}).parentNode;
  if(!nav) return false;
  if(nav.querySelector('[data-section="trasferimenti"]')) return true;
  const btn=document.createElement("button");
  btn.className="nav-btn";
  btn.setAttribute("data-section","trasferimenti");
  btn.setAttribute("data-label","Trasferimenti");
  btn.setAttribute("onclick","go('trasferimenti')");
  btn.innerHTML='<span class="nav-icon">'+ic("refresh")+'</span><span class="nav-btn-label"> Trasferimenti</span>';
  const ref=nav.querySelector('[data-section="export"]');
  if(ref) ref.parentNode.insertBefore(btn,ref); else nav.appendChild(btn);
  return true;
}
(function _tfInstallNavRetry(){
  if(typeof document==="undefined") return;
  let n=0;
  const go=()=>{ if(_tfInstallNav()||++n>20) return; setTimeout(go,300); };
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",go,{once:true});
  else go();
  window.addEventListener("load",()=>_tfInstallNav(),{once:true});
})();

// ═══════════════════════════════════════════════════════════════════════════════
// AMMINISTRAZIONE — Scadenzario fatture fornitore
// Scadenzario di CONTROLLO, non una contabilità: la verità sta in banca.
// Lo stato (soluto / parziale / insoluto / scaduto) è sempre DERIVATO da
// importoPagato e scadenza — mai memorizzato, così non può divergere.
// Le fatture vivono nel blob cm_fatture, con lo stesso pattern di cm_orders.
// Se la tabella non esiste ancora sul progetto, il modulo lavora in locale e
// segnala: nessun errore bloccante, nessuna perdita.
// ═══════════════════════════════════════════════════════════════════════════════

var COND_PAGAMENTO = [
  ["anticipato", "Anticipato / Contanti"],
  ["0",          "Vista fattura"],
  ["30",         "30 gg data fattura"],
  ["60",         "60 gg data fattura"],
  ["90",         "90 gg data fattura"],
  ["fm",         "Fine mese"],
  ["30fm",       "30 gg d.f. fine mese"],
  ["60fm",       "60 gg d.f. fine mese"],
  ["90fm",       "90 gg d.f. fine mese"],
];

// ─── Lettura/scrittura tolleranti: la tabella può non esistere ancora ─────────
async function _sbReadFatture(){
  if(!_sb) return null;
  try{
    const { data, error } = await _sb.from("cm_fatture").select("data").eq("user_id", _effectiveDbUser());
    if(error){ _fattTableOk = false; return { _missing:true }; }
    _fattTableOk = true;
    if(!data || data.length === 0) return [];
    return data[0].data ?? [];
  }catch{ _fattTableOk = false; return { _missing:true }; }
}
async function _sbUpsertFatture(){
  if(!_sb || !_fattTableOk) return;
  try{
    const { error } = await _sb.from("cm_fatture")
      .upsert({ user_id:_effectiveDbUser(), data:JSON.parse(JSON.stringify(fatture)) }, { onConflict:"user_id" });
    if(error){ _fattTableOk = false; return; }
    _fattBase = JSON.parse(JSON.stringify(fatture));
  }catch{ _fattTableOk = false; }
}
async function _loadFatture(){
  const r = await _sbReadFatture();
  if(r && r._missing){
    try{ fatture = JSON.parse(localStorage.getItem(_lsKey("fatture"))||"[]"); }catch{ fatture = []; }
  } else if(Array.isArray(r)){
    if(r.length === 0){
      // Tabella appena creata o partizione ancora vuota: NON azzerare le fatture
      // già inserite su questo computer. Si promuovono sul cloud una volta sola
      // (stesso pattern di _syncLocale), altrimenti restano prigioniere del browser.
      let loc = [];
      try{ loc = JSON.parse(localStorage.getItem(_lsKey("fatture"))||"[]"); }catch{ loc = []; }
      if(Array.isArray(loc) && loc.length){
        fatture = loc;
        _fattBase = JSON.parse(JSON.stringify(fatture));
        await _sbUpsertFatture();
      } else {
        fatture = [];
      }
    } else {
      fatture = r;
    }
  }
  _fattBase = JSON.parse(JSON.stringify(fatture));
}

async function _rebaseFatture(){
  const r = await _sbReadFatture();
  if(r && !r._missing && Array.isArray(r)){
    fatture = _merge3(_fattBase, fatture, r);
    _fattBase = JSON.parse(JSON.stringify(fatture));
  }
}

// ─── Scadenza e stato: sempre calcolati ──────────────────────────────────────
function _fineMese(d){ const x=new Date(d.getFullYear(), d.getMonth()+1, 0); return x; }
function _isoDate(d){ // componenti LOCALI: toISOString() sposterebbe la data indietro nei fusi a est di Greenwich
  const m=String(d.getMonth()+1).padStart(2,"0"), g=String(d.getDate()).padStart(2,"0");
  return `${d.getFullYear()}-${m}-${g}`; }

// Convenzione italiana: "30 gg data fattura fine mese" = +30 giorni, poi si
// scivola all'ultimo giorno del mese in cui si cade.
function _fattScadenza(f){
  if(f.scadenzaManuale) return f.scadenzaManuale;
  if(!f.dataFattura) return "";
  const cond = String(f.condizioniPagamento ?? "30");
  const base = new Date(f.dataFattura + "T00:00:00");
  if(isNaN(base)) return "";
  if(cond === "anticipato") return f.dataFattura;
  if(cond === "fm") return _isoDate(_fineMese(base));
  const gg = parseInt(cond) || 0;
  const d = new Date(base); d.setDate(d.getDate() + gg);
  return cond.endsWith("fm") ? _isoDate(_fineMese(d)) : _isoDate(d);
}
function _fattTotale(f){ return Math.round((parseFloat(f.totale)||0)*100)/100; }
function _fattPagato(f){ return Math.round((parseFloat(f.importoPagato)||0)*100)/100; }
function _fattResiduo(f){ return Math.round((_fattTotale(f) - _fattPagato(f))*100)/100; }
function _fattStato(f){
  const res = _fattResiduo(f);
  if(res <= 0.005) return "soluto";
  const sc = _fattScadenza(f);
  const scaduta = sc && sc < today();
  if(_fattPagato(f) > 0) return scaduta ? "parziale_scaduta" : "parziale";
  return scaduta ? "scaduta" : "insoluta";
}
var _STATO_META = {
  soluto:            { lbl:"Saldata",           col:"var(--green)" },
  parziale:          { lbl:"Parziale",          col:"var(--orange)" },
  parziale_scaduta:  { lbl:"Parziale scaduta",  col:"var(--red)" },
  insoluta:          { lbl:"Da pagare",         col:"var(--txt2)" },
  scaduta:           { lbl:"Scaduta",           col:"var(--red)" },
};
function _fattGiorniAScadenza(f){
  const sc = _fattScadenza(f); if(!sc) return null;
  return Math.round((new Date(sc+"T00:00:00") - new Date(today()+"T00:00:00")) / 86400000);
}

// ─── Stato UI della sezione ──────────────────────────────────────────────────
var amFiltri = { fornitore:"tutti", stato:"aperte", anno:"tutti", q:"" };
var amForm = null; // null = form chiuso

function _amFornitori(){
  const s = new Set();
  (fatture||[]).forEach(f=>{ if(f.fornitore) s.add(f.fornitore); });
  (orders||[]).forEach(o=>{ if(o.fornitore) s.add(o.fornitore); });
  (wines||[]).forEach(w=>{ if(w.distributore) s.add(w.distributore); });
  return [...s].sort((a,b)=>a.localeCompare(b,"it"));
}
function _amAnni(){
  const s = new Set((fatture||[]).map(f=>String(f.dataFattura||"").slice(0,4)).filter(Boolean));
  return [...s].sort().reverse();
}
function _amFiltrate(){
  return (fatture||[]).filter(f=>{
    if(amFiltri.fornitore!=="tutti" && f.fornitore!==amFiltri.fornitore) return false;
    if(amFiltri.anno!=="tutti" && String(f.dataFattura||"").slice(0,4)!==amFiltri.anno) return false;
    const st = _fattStato(f);
    if(amFiltri.stato==="aperte" && st==="soluto") return false;
    if(amFiltri.stato==="scadute" && st!=="scaduta" && st!=="parziale_scaduta") return false;
    if(amFiltri.stato==="saldate" && st!=="soluto") return false;
    if(amFiltri.stato==="in60"){ const g=_fattGiorniAScadenza(f); if(st==="soluto"||g===null||g<0||g>60) return false; }
    if(amFiltri.q){
      const q = amFiltri.q.toLowerCase();
      const blob = [f.fornitore,f.numero,f.note].join(" ").toLowerCase();
      if(!blob.includes(q)) return false;
    }
    return true;
  }).sort((a,b)=>{
    const sa=_fattScadenza(a)||"9999", sb=_fattScadenza(b)||"9999";
    return sa.localeCompare(sb) || String(a.fornitore||"").localeCompare(String(b.fornitore||""),"it");
  });
}

function _amSetFiltro(k,v){ amFiltri[k]=v; render(); }

// ─── Render sezione ──────────────────────────────────────────────────────────
function renderAmministrazione(){
  const tutte = fatture||[];
  const aperte = tutte.filter(f=>_fattStato(f)!=="soluto");
  const esposizione = aperte.reduce((s,f)=>s+_fattResiduo(f),0);
  const scaduto = aperte.filter(f=>{const s=_fattStato(f);return s==="scaduta"||s==="parziale_scaduta";})
                        .reduce((s,f)=>s+_fattResiduo(f),0);
  const in30 = aperte.filter(f=>{const g=_fattGiorniAScadenza(f);return g!==null&&g>=0&&g<=30;})
                     .reduce((s,f)=>s+_fattResiduo(f),0);
  const in60 = aperte.filter(f=>{const g=_fattGiorniAScadenza(f);return g!==null&&g>=0&&g<=60;})
                     .reduce((s,f)=>s+_fattResiduo(f),0);
  const annoCorr = String(new Date().getFullYear());
  const pagatoAnno = tutte.filter(f=>String(f.dataFattura||"").slice(0,4)===annoCorr)
                          .reduce((s,f)=>s+_fattPagato(f),0);

  const kpi = (lbl,val,col,sub)=>`<div class="card" style="padding:14px">
    <div style="font-size:12px;letter-spacing:.16em;text-transform:uppercase;color:var(--txt3);margin-bottom:6px">${lbl}</div>
    <div style="font-family:'Montserrat',sans-serif;font-size:1.4rem;color:${col}">${fmt(val)}</div>
    <div style="font-size:12px;color:var(--txt4);margin-top:4px">${sub}</div></div>`;

  let html = `<div class="kpi-grid g4" style="margin-bottom:20px;display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px">
    ${kpi("Esposizione totale", esposizione, "var(--txt)", aperte.length+" fatture aperte")}
    ${kpi("Scaduto", scaduto, scaduto>0?"var(--red)":"var(--txt3)", "oltre la data di scadenza")}
    ${kpi("In scadenza 30 gg", in30, in30>0?"var(--orange)":"var(--txt3)", "da pagare entro un mese")}
    ${kpi("In scadenza 60 gg", in60, in60>0?"var(--orange)":"var(--txt3)", "da pagare nei prossimi due mesi")}
    ${kpi("Pagato "+annoCorr, pagatoAnno, "var(--green)", "somma degli acconti e saldi")}
  </div>`;

  if(!_fattTableOk){
    html += `<div class="card" style="margin-bottom:16px;border-left:3px solid var(--orange)">
      <div style="font-size:13px;color:var(--txt2)">${ic("alert")} Tabella <code>cm_fatture</code> non raggiungibile su questo progetto Supabase.
      Le fatture sono salvate <strong>solo su questo computer</strong> finché non viene creata.
      Va creata con lo stesso SQL delle altre tabelle blob.</div></div>`;
  }

  html += amForm ? _amRenderForm() : `<div style="margin-bottom:16px;display:flex;gap:8px;flex-wrap:wrap">
    <button class="btn-primary" onclick="amNuovaFattura()">+ Nuova fattura</button>
    <button class="btn-outline btn-sm" onclick="amExportCSV()">↓ CSV scadenzario</button>
  </div>`;

  // Filtri
  const fornitori = _amFornitori(), anni = _amAnni();
  html += `<div class="card" style="margin-bottom:16px">
    <div class="form-grid g2" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px">
      <div><label class="form-label">Stato</label>
        <select class="form-select" onchange="_amSetFiltro('stato',this.value)">
          <option value="aperte" ${amFiltri.stato==="aperte"?"selected":""}>Da pagare</option>
          <option value="scadute" ${amFiltri.stato==="scadute"?"selected":""}>Solo scadute</option>
          <option value="in60" ${amFiltri.stato==="in60"?"selected":""}>In scadenza 60 gg</option>
          <option value="saldate" ${amFiltri.stato==="saldate"?"selected":""}>Saldate</option>
          <option value="tutte" ${amFiltri.stato==="tutte"?"selected":""}>Tutte</option>
        </select></div>
      <div><label class="form-label">Fornitore</label>
        <select class="form-select" onchange="_amSetFiltro('fornitore',this.value)">
          <option value="tutti">Tutti</option>
          ${fornitori.map(f=>`<option ${amFiltri.fornitore===f?"selected":""}>${h(f)}</option>`).join("")}
        </select></div>
      <div><label class="form-label">Anno</label>
        <select class="form-select" onchange="_amSetFiltro('anno',this.value)">
          <option value="tutti">Tutti</option>
          ${anni.map(a=>`<option ${amFiltri.anno===a?"selected":""}>${h(a)}</option>`).join("")}
        </select></div>
      <div><label class="form-label">Cerca</label>
        <input class="form-input" value="${h(amFiltri.q)}" placeholder="numero, fornitore, note…"
          oninput="amFiltri.q=this.value" onchange="render()"></div>
    </div></div>`;

  // Tabella
  const righe = _amFiltrate();
  const totRes = righe.reduce((s,f)=>s+_fattResiduo(f),0);
  html += `<div class="card" style="padding:0;margin-bottom:20px">
    <div class="tbl-header"><span style="font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:var(--txt3)">Scadenzario — ${righe.length} fatture · residuo ${fmt(totRes)}</span></div>
    <div class="tbl-wrap"><table>
      <thead><tr><th>Scadenza</th><th>Fornitore</th><th>Numero</th><th>Data fatt.</th>
        <th class="r">Totale</th><th class="r">Pagato</th><th class="r">Residuo</th><th>Stato</th><th></th></tr></thead>
      <tbody>${righe.length===0
        ? `<tr><td colspan="9" style="text-align:center;padding:28px;color:var(--txt4)">Nessuna fattura con questi filtri</td></tr>`
        : righe.map(f=>{
            const st=_fattStato(f), m=_STATO_META[st], g=_fattGiorniAScadenza(f), res=_fattResiduo(f);
            const gLbl = (st==="soluto"||g===null) ? "" :
              g<0 ? `<div style="font-size:12px;color:var(--red)">${-g} gg fa</div>`
                  : `<div style="font-size:12px;color:var(--txt4)">fra ${g} gg</div>`;
            return `<tr>
              <td style="color:var(--txt2)">${h(_fmtDataIT(_fattScadenza(f)))}${gLbl}</td>
              <td>${h(f.fornitore||"—")}${f.orderId?`<div style="font-size:12px;color:var(--txt4)">da ordine CM</div>`:""}</td>
              <td style="color:var(--txt3)">${h(f.numero||"—")}</td>
              <td style="color:var(--txt3);font-size:.8rem">${h(_fmtDataIT(f.dataFattura))}</td>
              <td class="r" style="font-family:'Montserrat',sans-serif">${fmt(_fattTotale(f))}</td>
              <td class="r" style="color:var(--green)">${_fattPagato(f)?fmt(_fattPagato(f)):"—"}</td>
              <td class="r" style="font-family:'Montserrat',sans-serif;color:${res>0?m.col:"var(--txt4)"}">${res>0?fmt(res):"—"}</td>
              <td><span style="color:${m.col};font-size:12px;letter-spacing:.08em;text-transform:uppercase">${m.lbl}</span></td>
              <td style="white-space:nowrap">
                ${st!=="soluto"?`<button class="btn-outline btn-sm" onclick="amSaldaFattura('${f.id}')" title="Segna saldata">${ic("check")}</button>`:""}
                <button class="btn-outline btn-sm" onclick="amModificaFattura('${f.id}')" title="Modifica">${ic("edit")}</button>
                <button class="btn-outline btn-sm" onclick="amEliminaFattura('${f.id}')" title="Elimina">${ic("trash")}</button>
              </td></tr>`;
          }).join("")}
      </tbody></table></div></div>`;

  // Riepilogo per fornitore
  const perForn = {};
  tutte.forEach(f=>{
    const k=f.fornitore||"—";
    if(!perForn[k]) perForn[k]={tot:0,pag:0,res:0,scad:0,n:0};
    const st=_fattStato(f);
    perForn[k].tot+=_fattTotale(f); perForn[k].pag+=_fattPagato(f);
    perForn[k].res+=_fattResiduo(f); perForn[k].n++;
    if(st==="scaduta"||st==="parziale_scaduta") perForn[k].scad+=_fattResiduo(f);
  });
  const rows = Object.entries(perForn).sort((a,b)=>b[1].res-a[1].res);
  html += `<div class="card" style="padding:0">
    <div class="tbl-header"><span style="font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:var(--txt3)">Posizione per fornitore</span></div>
    <div class="tbl-wrap"><table>
      <thead><tr><th>Fornitore</th><th class="r">Fatture</th><th class="r">Fatturato</th><th class="r">Pagato</th><th class="r">Da pagare</th><th class="r">di cui scaduto</th></tr></thead>
      <tbody>${rows.length===0
        ? `<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--txt4)">Nessuna fattura registrata</td></tr>`
        : rows.map(([k,v])=>`<tr>
            <td>${h(k)}</td>
            <td class="r" style="color:var(--txt3)">${v.n}</td>
            <td class="r">${fmt(v.tot)}</td>
            <td class="r" style="color:var(--green)">${fmt(v.pag)}</td>
            <td class="r" style="font-family:'Montserrat',sans-serif;color:${v.res>0.005?"var(--amber)":"var(--txt4)"}">${fmt(v.res)}</td>
            <td class="r" style="color:${v.scad>0.005?"var(--red)":"var(--txt4)"}">${v.scad>0.005?fmt(v.scad):"—"}</td>
          </tr>`).join("")}
      </tbody></table></div></div>`;

  return html;
}

// ─── Form nuova/modifica ─────────────────────────────────────────────────────
function _amRenderForm(){
  const f = amForm;
  const ordiniSel = (orders||[])
    .filter(o=>!fatture.some(x=>x.orderId===o.id && x.id!==f.id))
    .sort((a,b)=>String(b.dataOrdine||"").localeCompare(String(a.dataOrdine||"")))
    .slice(0,60);
  return `<div class="card" style="margin-bottom:16px;border-left:3px solid var(--amber)">
    <div class="section-label"><span>${f._nuova?ic("plus")+" Nuova fattura":ic("edit")+" Modifica fattura"}</span></div>
    ${f._nuova?`<div class="form-row" style="margin-bottom:12px">
      <label class="form-label">Collega a un ordine (facoltativo — precompila i campi)</label>
      <select class="form-select" onchange="amPrefillDaOrdine(this.value)">
        <option value="">— Fattura non legata a un ordine di Cantina Manager —</option>
        ${ordiniSel.map(o=>`<option value="${o.id}" ${f.orderId===o.id?"selected":""}>${h(o.fornitore||"—")} · ${h(_fmtDataIT(o.dataOrdine))} · ${fmt(_amTotOrdine(o))}</option>`).join("")}
      </select></div>`:""}
    <div class="form-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px">
      <div><label class="form-label">Fornitore *</label>
        <input class="form-input" list="am-fornitori" value="${h(f.fornitore||"")}" oninput="amForm.fornitore=this.value">
        <datalist id="am-fornitori">${_amFornitori().map(x=>`<option value="${h(x)}">`).join("")}</datalist></div>
      <div><label class="form-label">Numero fattura</label>
        <input class="form-input" value="${h(f.numero||"")}" oninput="amForm.numero=this.value" placeholder="es. 2024/128"></div>
      <div><label class="form-label">Data fattura *</label>
        <input class="form-input" type="date" value="${h(f.dataFattura||"")}" onchange="amForm.dataFattura=this.value;render()"></div>
      <div><label class="form-label">Importo totale € *</label>
        <input class="form-input" type="number" step="0.01" inputmode="decimal" onfocus="this.select()"
          value="${f.totale??""}" oninput="amForm.totale=this.value"></div>
      <div><label class="form-label">Condizioni di pagamento</label>
        <select class="form-select" onchange="amForm.condizioniPagamento=this.value;render()">
          ${COND_PAGAMENTO.map(([v,l])=>`<option value="${v}" ${String(f.condizioniPagamento)===v?"selected":""}>${l}</option>`).join("")}
        </select></div>
      <div><label class="form-label">Scadenza ${f.scadenzaManuale?"(forzata)":"(calcolata)"}</label>
        <input class="form-input" type="date" value="${h(f.scadenzaManuale||_fattScadenza(f)||"")}"
          oninput="amForm.scadenzaManuale=this.value"></div>
      <div><label class="form-label">Importo già pagato €</label>
        <input class="form-input" type="number" step="0.01" inputmode="decimal" onfocus="this.select()"
          value="${f.importoPagato??""}" oninput="amForm.importoPagato=this.value"></div>
      <div><label class="form-label">Data pagamento</label>
        <input class="form-input" type="date" value="${h(f.dataPagamento||"")}" oninput="amForm.dataPagamento=this.value"></div>
    </div>
    <div class="form-row" style="margin-top:10px"><label class="form-label">Note</label>
      <input class="form-input" value="${h(f.note||"")}" placeholder="es. fattura cartacea 2023, bonifico 15/03…" oninput="amForm.note=this.value"></div>
    <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap">
      <button class="btn-primary" onclick="amSalvaFattura()">${ic("save")} Salva fattura</button>
      <button class="btn-outline" onclick="amAnnullaForm()">Annulla</button>
    </div>
  </div>`;
}

function _amTotOrdine(o){
  return (o.referenze||[]).reduce((s,r)=>
    s + (parseFloat(r.prezzoAcq)||0) * (1+(parseInt(r.iva)||22)/100) * (parseInt(r.qtyArr ?? r.qty)||0), 0);
}
function amPrefillDaOrdine(id){
  if(!id){ amForm.orderId=null; render(); return; }
  const o = (orders||[]).find(x=>x.id===id); if(!o) return;
  amForm.orderId    = o.id;
  amForm.fornitore  = o.fornitore || amForm.fornitore || "";
  amForm.dataFattura= o.dataArrivo || o.dataOrdine || amForm.dataFattura || today();
  amForm.totale     = Math.round(_amTotOrdine(o)*100)/100;
  render();
}
function amNuovaFattura(){
  amForm = { id:uid(), _nuova:true, fornitore:"", numero:"", dataFattura:today(),
             totale:"", condizioniPagamento:"30", scadenzaManuale:"", importoPagato:"",
             dataPagamento:"", note:"", orderId:null };
  render();
}
function amModificaFattura(id){
  const f = (fatture||[]).find(x=>x.id===id); if(!f) return;
  amForm = { ...f, _nuova:false };
  render();
}
function amAnnullaForm(){ amForm=null; render(); }

function amSalvaFattura(){
  const f = amForm; if(!f) return;
  if(!f.fornitore || !String(f.fornitore).trim()){ notify("Indica il fornitore","err"); return; }
  if(!f.dataFattura){ notify("Indica la data della fattura","err"); return; }
  const tot = parseFloat(f.totale);
  if(!(tot > 0)){ notify("L'importo deve essere maggiore di zero","err"); return; }
  const pag = parseFloat(f.importoPagato)||0;
  if(pag > tot + 0.005){ notify("L'importo pagato supera il totale della fattura","err"); return; }

  const rec = {
    id: f.id, fornitore: String(f.fornitore).trim(), numero: String(f.numero||"").trim(),
    dataFattura: f.dataFattura, totale: Math.round(tot*100)/100,
    condizioniPagamento: String(f.condizioniPagamento ?? "30"),
    scadenzaManuale: f.scadenzaManuale || "",
    importoPagato: Math.round(pag*100)/100,
    dataPagamento: f.dataPagamento || "",
    note: String(f.note||"").trim(), orderId: f.orderId || null,
    ts: f.ts || Date.now(),
  };
  const i = (fatture||[]).findIndex(x=>x.id===rec.id);
  if(i >= 0) fatture[i] = rec; else fatture = [...(fatture||[]), rec];
  amForm = null;
  _amPersist();
  notify(i>=0 ? "Fattura aggiornata" : "Fattura registrata");
  render();
}

function amSaldaFattura(id){
  const f = (fatture||[]).find(x=>x.id===id); if(!f) return;
  _confirmModal(
    `Segnare come <strong>saldata</strong> la fattura ${h(f.numero||"—")} di ${h(f.fornitore||"—")} da ${fmt(_fattTotale(f))}?<br>
     <span style="color:var(--txt3);font-size:13px">Residuo attuale ${fmt(_fattResiduo(f))}. La data di pagamento sarà oggi.</span>`,
    ic("check")+" Segna saldata",
    ()=>{
      f.importoPagato = _fattTotale(f);
      f.dataPagamento = f.dataPagamento || today();
      _amPersist(); notify("Fattura saldata"); render();
    }
  );
}
function amEliminaFattura(id){
  const f = (fatture||[]).find(x=>x.id===id); if(!f) return;
  _confirmModal(
    `Eliminare la fattura ${h(f.numero||"—")} di <strong>${h(f.fornitore||"—")}</strong> da ${fmt(_fattTotale(f))}?`,
    ic("trash")+" Elimina",
    ()=>{ fatture = fatture.filter(x=>x.id!==id); _amPersist(); notify("Fattura eliminata"); render(); },
    "danger"
  );
}

function _amPersist(){
  try{ localStorage.setItem(_lsKey("fatture"), JSON.stringify(fatture)); }catch{}
  _sbUpsertFatture();
}

function amExportCSV(){
  const righe = _amFiltrate();
  const head = ["Scadenza","Fornitore","Numero","Data fattura","Condizioni","Totale","Pagato","Residuo","Stato","Data pagamento","Note"];
  const body = righe.map(f=>[
    _fattScadenza(f), f.fornitore||"", f.numero||"", f.dataFattura||"",
    (COND_PAGAMENTO.find(c=>c[0]===String(f.condizioniPagamento))||["",""])[1],
    _fattTotale(f).toFixed(2), _fattPagato(f).toFixed(2), _fattResiduo(f).toFixed(2),
    _STATO_META[_fattStato(f)].lbl, f.dataPagamento||"", (f.note||"").replace(/[\r\n;]/g," ")
  ]);
  const csv = [head, ...body].map(r=>r.map(c=>`"${String(c).replace(/"/g,'""')}"`).join(";")).join("\r\n");
  const blob = new Blob(["\uFEFF"+csv], {type:"text/csv;charset=utf-8"});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `scadenzario_${NOME_LOCALE.replace(/\s+/g,"_")}_${today()}.csv`;
  a.click(); URL.revokeObjectURL(a.href);
}

// ─── SUGGERIMENTI INLINE STILE T9 ─────────────────────────────────────────────
// Completamento inline su tutti i campi testuali: mentre si digita, la parte
// mancante della proposta compare già scritta e selezionata (grigio/ambra).
// SPAZIO (o Tab / →) accetta, si continua a digitare per ignorarla, ESC/Backspace
// la annulla. Delegato su document: funziona anche sui DOM rigenerati a ogni
// render, senza toccare il markup esistente. Il vocabolario è quello dei
// <datalist> già presenti, più i valori realmente inseriti (apprendimento
// locale) e le sorgenti dichiarate con data-t9.
(function(){
  const T9_TYPES  = new Set(["text","search","url",""]);
  const T9_MAX    = 400;                 // voci apprese per campo
  const T9_MIN    = 2;                   // caratteri minimi prima di proporre
  // Mitigazione mobile: le tastiere predittive Android/iOS gestiscono male la
  // selezione programmatica (ghost cancellato, caratteri duplicati). Sotto
  // pointer:coarse il motore resta spento; _t9Coarse è live, così un 2-in-1 che
  // passa da tablet a laptop lo riattiva senza reload.
  // CONFIG.t9Mobile === true forza l'attivazione anche su touch.
  const _t9MQ = (window.matchMedia ? window.matchMedia("(pointer:coarse)") : null);
  let   _t9Coarse = !!(_t9MQ && _t9MQ.matches);
  if(_t9MQ){
    const _upd = e => { _t9Coarse = e.matches; if(_t9Coarse) _t9Clear(); };
    if(_t9MQ.addEventListener) _t9MQ.addEventListener("change", _upd);
    else if(_t9MQ.addListener) _t9MQ.addListener(_upd);
  }
  const _t9Off = () => _t9Coarse && CONFIG.t9Mobile !== true;

  let   _t9El     = null;                // campo con proposta attiva
  let   _t9Typed  = "";                  // ciò che l'utente ha realmente scritto
  let   _t9Busy   = false;

  // Sorgenti extra: <input data-t9="produttori">
  const T9_SRC = {
    produttori:  ()=>wines.map(w=>w.produttore),
    fornitori:   ()=>[...wines.map(w=>w.distributore), ...orders.map(o=>o.fornitore)],
    vini:        ()=>wines.map(w=>w.nomeVino),
    vitigni:     ()=>wines.flatMap(w=>String(w.vitigni||"").split(/[,;]/)),
    tipologie:   ()=>TIPOLOGIE,
    regioni:     ()=>wines.map(w=>w.regione),
    nazioni:     ()=>wines.map(w=>w.nazione)
  };

  function _t9Key(el){ return el.getAttribute("list") || el.dataset.t9 || el.id || ""; }
  function _t9Store(){ try{ return JSON.parse(localStorage.getItem(_lsKey("t9"))||"{}"); }catch{ return {}; } }
  function _t9Learn(el, val){
    const k=_t9Key(el), v=String(val||"").trim();
    if(!k || v.length<T9_MIN) return;
    const st=_t9Store(); const arr=st[k]||[];
    const i=arr.findIndex(x=>x.toLowerCase()===v.toLowerCase());
    if(i>=0) arr.splice(i,1);
    arr.unshift(v);                       // più recente = più probabile
    st[k]=arr.slice(0,T9_MAX);
    try{ localStorage.setItem(_lsKey("t9"), JSON.stringify(st)); }catch{}
  }

  function _t9Field(el){
    return !!el && el.tagName==="INPUT" && !el.readOnly && !el.disabled
      && T9_TYPES.has((el.type||"").toLowerCase())
      && el.id!=="auth-email" && el.id!=="auth-pw"
      && el.dataset.t9!=="off"
      && typeof el.setSelectionRange==="function";
  }
  // Il completamento inline si spegne su touch, l'apprendimento del vocabolario
  // no: ciò che si digita da telefono resta disponibile come suggerimento su
  // desktop (e viceversa).
  function _t9Enabled(el){ return !_t9Off() && _t9Field(el); }

  function _t9Vocab(el){
    const out=[];
    const lid=el.getAttribute("list");
    if(lid){ const dl=document.getElementById(lid); if(dl) for(const o of dl.options) if(o.value) out.push(o.value); }
    const src=el.dataset.t9 && T9_SRC[el.dataset.t9];
    if(src){ try{ out.push(...src()); }catch{} }
    const learned=_t9Store()[_t9Key(el)];
    if(learned) out.push(...learned);
    return out;
  }

  // ── MOTORE SUGGERIMENTI (stile barra di ricerca) ───────────────────────────
  // Il campo contiene SEMPRE e SOLO cio' che l'utente ha digitato: nessun testo
  // iniettato, nessuna selezione fantasma. I candidati compaiono in un pannello
  // sotto al campo e si accettano solo esplicitamente (frecce+Invio, Tab, click).
  // Space, lettere e punteggiatura non accettano mai nulla.
  const T9_LIST_MAX = 8;
  let _t9Box=null, _t9Items=[], _t9Idx=-1;

  function _t9Clear(){ _t9CloseBox(); _t9El=null; _t9Typed=""; _t9Items=[]; _t9Idx=-1; }

  function _t9CloseBox(){ if(_t9Box){ _t9Box.remove(); _t9Box=null; } _t9Idx=-1; }

  // Match: prefisso sul valore intero o su una parola successiva
  // ("cont" -> "Giacomo Conterno"), ordinati per lunghezza crescente.
  function _t9Matches(el, typed){
    const q=typed.toLowerCase().trim(); if(!q) return [];
    const seen=new Set(); const head=[], mid=[];
    for(const raw of _t9Vocab(el)){
      const v=String(raw||"").trim(); if(!v) continue;
      const lv=v.toLowerCase();
      if(seen.has(lv)||lv===q) continue; seen.add(lv);
      if(lv.startsWith(q)) head.push(v);
      else if(lv.split(/\s+/).some(word=>word.startsWith(q))) mid.push(v);
    }
    const byLen=(a,b)=>a.length-b.length||a.localeCompare(b);
    return [...head.sort(byLen), ...mid.sort(byLen)].slice(0,T9_LIST_MAX);
  }

  function _t9Highlight(v, typed){
    const q=typed.toLowerCase().trim();
    const lv=v.toLowerCase();
    let i=lv.startsWith(q)?0:-1;
    if(i<0){ const p=lv.split(/\s+/); let off=0;
      for(const w of p){ if(w.startsWith(q)){ i=lv.indexOf(w,off); break; } off+=w.length+1; } }
    const esc=s=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
    if(i<0) return esc(v);
    return esc(v.slice(0,i))+"<b style=\"color:var(--amber);font-weight:600\">"+esc(v.slice(i,i+q.length))+"</b>"+esc(v.slice(i+q.length));
  }

  function _t9RenderBox(el){
    _t9CloseBox();
    if(!_t9Items.length) return;
    const r=el.getBoundingClientRect();
    const box=document.createElement("div");
    box.className="t9-box";
    box.style.cssText="position:fixed;z-index:9999;background:var(--bg2,#1c1c1e);border:1px solid var(--border2,#3a3a3c);"
      +"box-shadow:0 8px 24px rgba(0,0,0,.5);border-radius:8px;overflow:hidden;font-size:13px;"
      +"max-height:260px;overflow-y:auto;left:"+r.left+"px;top:"+(r.bottom+4)+"px;width:"+Math.max(r.width,180)+"px";
    _t9Items.forEach((v,i)=>{
      const row=document.createElement("div");
      row.className="t9-row";
      row.style.cssText="padding:7px 11px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"
        +"color:var(--txt1,#f2f2f7);border-bottom:1px solid var(--border,#2c2c2e)";
      row.innerHTML=_t9Highlight(v,_t9Typed);
      row.addEventListener("mouseenter",()=>{ _t9Idx=i; _t9Paint(); });
      row.addEventListener("mousedown",ev=>{ ev.preventDefault(); _t9Accept(el,v); });
      box.appendChild(row);
    });
    document.body.appendChild(box);
    _t9Box=box;
    // se non ci sta sotto, ribalta sopra il campo
    const bb=box.getBoundingClientRect();
    if(bb.bottom>window.innerHeight-8) box.style.top=Math.max(8,r.top-bb.height-4)+"px";
    _t9Paint();
  }

  function _t9Paint(){
    if(!_t9Box) return;
    [..._t9Box.children].forEach((c,i)=>{
      c.style.background = (i===_t9Idx) ? "rgba(var(--amber-rgb,255,159,10),.16)" : "transparent";
    });
  }

  function _t9Accept(el, val){
    el.value=val;
    _t9Clear();
    _t9Learn(el, val);
    _t9Fire(el);
    try{ el.focus(); el.setSelectionRange(val.length,val.length); }catch{}
  }

  function _t9Fire(el){
    _t9Busy=true;
    // Solo "input": un "change" qui rigenererebbe il DOM con perdita del focus.
    el.dispatchEvent(new Event("input",{bubbles:true}));
    _t9Busy=false;
  }

  // Proposta ad ogni digitazione: nessuna scrittura nel campo, solo il pannello.
  document.addEventListener("input", e=>{
    const el=e.target;
    if(_t9Busy || !_t9Enabled(el)) return;
    if(e.isComposing){ _t9Clear(); return; }
    const typed=el.value;
    if(typed.trim().length<T9_MIN){ _t9Clear(); return; }
    const ms=_t9Matches(el, typed);
    if(!ms.length){ _t9Clear(); return; }
    _t9El=el; _t9Typed=typed; _t9Items=ms; _t9Idx=-1;
    _t9RenderBox(el);
  }, false);

  document.addEventListener("keydown", e=>{
    const el=e.target;
    if(el!==_t9El || !_t9Box) return;
    if(e.key==="ArrowDown"){ e.preventDefault(); _t9Idx=(_t9Idx+1)%_t9Items.length; _t9Paint(); return; }
    if(e.key==="ArrowUp"){   e.preventDefault(); _t9Idx=(_t9Idx-1+_t9Items.length)%_t9Items.length; _t9Paint(); return; }
    if(e.key==="Escape"){    e.preventDefault(); _t9Clear(); return; }
    // Accettazione SOLO con selezione esplicita gia' evidenziata.
    if((e.key==="Enter"||e.key==="Tab") && _t9Idx>=0){
      e.preventDefault(); _t9Accept(el,_t9Items[_t9Idx]); return;
    }
    // Tab/Enter senza selezione, spazio, lettere: il pannello si chiude e il
    // testo digitato resta intatto.
    if(e.key==="Enter"||e.key==="Tab") _t9Clear();
  }, true);

  document.addEventListener("blur", e=>{
    const el=e.target;
    if(!_t9Field(el)) return;
    if(el===_t9El) _t9Clear();
    _t9Learn(el, el.value);
  }, true);

  window.addEventListener("scroll", ()=>{ if(_t9El&&_t9Box) _t9RenderBox(_t9El); }, true);
  window.addEventListener("resize", ()=>_t9CloseBox());
  document.addEventListener("mousedown", e=>{ if(_t9Box && !_t9Box.contains(e.target) && e.target!==_t9El) _t9Clear(); }, true);

  const st=document.createElement("style");
  st.textContent=".t9-box .t9-row:last-child{border-bottom:none}.t9-box{scrollbar-width:thin}";
  document.head.appendChild(st);
})();

// ═══════════════════════════════════════════════════════════════════════════
// STRUMENTI DI BONIFICA GIACENZE (console) — dry-run di default.
//   window.__cmAuditGiac()            → elenca divergenze giacenza vs Σlots
//   window.__cmAuditGiac({fix:true})  → riallinea TUTTI i lotti alla giacenza + flush
//   window.__cmFixGiac()              → dry-run delle 12 correzioni confermate
//   window.__cmFixGiac(null,{apply:true})     → applica le confermate + flush
//   window.__cmFixGiac([...],{apply:true})    → applica una lista custom (dry-run del resto)
// ═══════════════════════════════════════════════════════════════════════════
(function(){
  const _norm = s => String(s||"").toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/\s+/g," ").trim();
  const _fmt = f => { const v=parseFloat(f); return Number.isFinite(v)?v:0.75; };

  function _resolve(c){
    const nN=_norm(c.nome), nP=_norm(c.produttore);
    return (typeof wines!=="undefined"?wines:[]).filter(w=>{
      if(c.nome      && !_norm(w.nome).includes(nN)) return false;
      if(c.produttore&& !_norm(w.produttore).includes(nP)) return false;
      if(c.annata    && String(w.annata||"")!==String(c.annata)) return false;
      if(c.formato   && _fmt(w.formato)!==_fmt(c.formato)) return false;
      return true;
    });
  }

  const CONFERMATE = [
    {nome:"Les Hautes Terres", produttore:"Cèleste", annata:"2023", formato:"0.75", giac:6},
    {nome:"Les Hautes Terres", produttore:"Cèleste", annata:"2023", formato:"1.5",  giac:1},
    {nome:"Les Hautes Terres", produttore:"Louis",   annata:"2024", formato:"0.75", giac:0},
    {nome:"Les Hautes Terres", produttore:"Louis",   annata:"2024", formato:"1.5",  giac:2},
    {nome:"Syrah",          annata:"2023", produttore:"Amerighi",         giac:18},
    {nome:"Syrah",          annata:"2023", produttore:"Souhaut",          giac:1},
    {nome:"Chablis",        annata:"2024", produttore:"Laurent Tribut",   giac:3},
    {nome:"Chablis",        annata:"2024", produttore:"Solange Tribut",   giac:2},
    {nome:"Barbera d'Asti", annata:"2021", produttore:"Sette",            giac:0},
    {nome:"Langhe Freisa",  annata:"2024", produttore:"Cascina Fontana",  giac:5},
    {nome:"Langhe Nebbiolo",annata:"2023", produttore:"Cascina Fontana",  giac:4},
    {nome:"Barbaresco",     annata:"2021", produttore:"Cantina del Pino", giac:2},
    // Scanzonato 2023 Le Driadi → gestito in [2] (doppione): NON correggere qui.
  ];

  function _backup(){
    try{
      const ts=new Date().toISOString().replace(/[:.]/g,"-");
      localStorage.setItem(_lsKey("wines_backup_"+ts), JSON.stringify(wines));
      console.log("backup salvato:", _lsKey("wines_backup_"+ts));
    }catch(e){ console.warn("backup fallito", e); }
  }
  function _flush(){
    try{ scheduleSave(); if(typeof saveTimer!=="undefined") clearTimeout(saveTimer); _flushSave(); }
    catch(e){ console.warn("flush fallito", e); }
  }

  window.__cmAuditGiac = function(opts){
    opts=opts||{};
    const bad=[];
    (wines||[]).forEach(w=>{
      const g=parseInt(w.giacenza)||0, s=_sumLots(w.lots);
      if(g!==s) bad.push({sku:w.sku||"—", ref:`${w.produttore||""} ${w.nome||""} ${w.annata||""}`.trim(), giacenza:g, sommaLotti:s, delta:g-s});
    });
    console.table(bad);
    console.log(`${bad.length} referenze con giacenza ≠ Σlots (su ${(wines||[]).length}).`);
    if(opts.fix && bad.length){
      _backup();
      wines.forEach(w=>{ const g=parseInt(w.giacenza)||0; if(g!==_sumLots(w.lots)) w.lots=_healLotsToGiac(w.lots,g,{prezzoAcq:parseFloat(w.prezzoAcq)||0,iva:w.iva||22}); });
      _flush();
      console.log("invariante ripristinata su tutte le referenze + flush.");
    }
    return bad;
  };

  window.__cmFixGiac = function(list, opts){
    opts=opts||{}; const apply=!!opts.apply;
    const corr = list || CONFERMATE;
    const report=[]; const targets=[];
    corr.forEach(c=>{
      const m=_resolve(c);
      if(m.length!==1){
        report.push({ref:`${c.produttore||""} ${c.nome||""} ${c.annata||""} ${c.formato||""}`.trim(), esito:m.length===0?"non trovato":`ambiguo (${m.length})`, da:"—", a:c.giac});
        return;
      }
      const w=m[0], g0=parseInt(w.giacenza)||0, s0=_sumLots(w.lots);
      report.push({ref:`${w.produttore||""} ${w.nome||""} ${w.annata||""}`.trim(), sku:w.sku||"—", giacPrima:g0, lotPrima:s0, giacDopo:c.giac, deltaLotti:c.giac-s0, esito:"ok"});
      targets.push({w, giac:c.giac});
    });
    console.table(report);
    const ok=targets.length, ko=report.length-ok;
    console.log(`${apply?"APPLICO":"DRY-RUN"} — ${ok} risolte, ${ko} da rivedere.`);
    if(apply && ok){
      _backup();
      targets.forEach(({w,giac})=>{ w.giacenza=giac; w.lots=_healLotsToGiac(w.lots, giac, {prezzoAcq:parseFloat(w.prezzoAcq)||0, iva:w.iva||22}); });
      _flush();
      console.log("correzioni applicate + flush. Verifica con __cmAuditGiac().");
    } else if(!apply){
      console.log("Nessuna modifica scritta. Per applicare: __cmFixGiac(null,{apply:true})");
    }
    return report;
  };
})();

// ─── AUTOCOMPLETE UNIFICATO ──────────────────────────────────────────────────
// I <datalist> nativi hanno UI incoerente tra browser (e quasi inusabile su
// Safari/iOS). Qui il datalist resta la sorgente dati, ma la tendina è nostra:
// un solo pannello posizionato SOTTO la casella, con testo libero sempre
// consentito (nessun valore imposto). Nessun markup esistente va cambiato:
// _acInit() intercetta ogni input[list], memorizza l'id in data-ac-list e
// rimuove l'attributo list per spegnere la tendina nativa.
var _acPanel=null, _acInput=null, _acIdx=-1, _acObs=null;

function _acNorm(s){ return String(s==null?"":s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,""); }
// Vitigni: la sorgente è virtuale (nessun <datalist> da tenere aggiornato).
// Base curata + tutti i vitigni già usati in cantina, spezzati uno per uno.
var VITIGNI_BASE=["Aglianico","Albarossa","Albariño","Aleatico","Alicante","Ansonica","Arneis","Barbera","Bombino","Bonarda","Cabernet Franc","Cabernet Sauvignon","Cannonau","Carignano","Carmenère","Carricante","Catarratto","Chardonnay","Chenin Blanc","Ciliegiolo","Coda di Volpe","Corvina","Croatina","Dolcetto","Falanghina","Fiano","Frappato","Freisa","Friulano","Fumin","Gamay","Garganega","Gewürztraminer","Glera","Greco","Grenache","Grignolino","Grillo","Groppello","Inzolia","Lagrein","Lambrusco","Malbec","Malvasia","Marzemino","Merlot","Molinara","Monica","Montepulciano","Moscato","Müller Thurgau","Nebbiolo","Negroamaro","Nerello Cappuccio","Nerello Mascalese","Nero d'Avola","Nosiola","パ","Passerina","Pecorino","Pelaverga","Perricone","Petit Verdot","Petite Arvine","Picolit","Pigato","Pignolo","Pinot Bianco","Pinot Grigio","Pinot Nero","Primitivo","Prugnolo Gentile","Raboso","Refosco","Ribolla Gialla","Riesling","Rossese","Ruché","Sagrantino","Sangiovese","Sauvignon Blanc","Schiava","Schioppettino","Semillon","Sylvaner","Syrah","Tempranillo","Teroldego","Timorasso","Tocai","Traminer","Trebbiano","Uva di Troia","Verdeca","Verdicchio","Verduzzo","Vermentino","Vernaccia","Vespaiola","Vespolina","Viognier","Zibibbo","Zinfandel"].filter(v=>v!=="パ");
function _vitigniNoti(){
  const seen=new Map();
  const push=v=>{ const s=String(v||"").trim().replace(/\s+/g," "); if(!s) return; const k=_acNorm(s); if(!seen.has(k)) seen.set(k,s); };
  VITIGNI_BASE.forEach(push);
  wines.forEach(w=>String(w.vitigni||"").split(/[,;/&+]+/).forEach(push));
  return [...seen.values()].sort((a,b)=>a.localeCompare(b,"it"));
}
function _acListOf(inp){
  if(inp.getAttribute("data-ac-src")==="vitigni") return _vitigniNoti();
  const id=inp.getAttribute("data-ac-list");
  const dl=id?document.getElementById(id):null;
  if(!dl) return [];
  return [...dl.querySelectorAll("option")].map(o=>o.getAttribute("value")||o.value||o.textContent||"").filter(Boolean);
}
// Modalità multi: si suggerisce SOLO il segmento dopo l'ultima virgola, così
// ogni vitigno si inserisce uno alla volta e dopo la virgola la tendina ricompare.
function _acIsMulti(inp){ return inp.getAttribute("data-ac-multi")==="1"; }
function _acQuery(inp){
  const v=String(inp.value||"");
  return _acIsMulti(inp)?v.slice(v.lastIndexOf(",")+1):v;
}
function _acEnsurePanel(){
  if(_acPanel && _acPanel.isConnected) return _acPanel;
  const p=document.createElement("div");
  p.id="ac-panel";
  p.style.cssText="position:fixed;z-index:9999;display:none;max-height:240px;overflow-y:auto;background:var(--bg2,#1c1c1e);border:1px solid var(--border2,#3a3a3c);box-shadow:0 8px 28px rgba(0,0,0,.55);font-family:inherit;font-size:13px;border-radius:6px";
  p.addEventListener("mousedown",e=>{
    const it=e.target.closest?e.target.closest("[data-ac-val]"):null;
    if(!it) return;
    e.preventDefault();            // preventDefault: il blur chiuderebbe prima del click
    _acPick(it.getAttribute("data-ac-val"));
  });
  document.body.appendChild(p);
  _acPanel=p;
  return p;
}
function _acPos(){
  if(!_acPanel||!_acInput||_acPanel.style.display==="none") return;
  const r=_acInput.getBoundingClientRect();
  if(r.width===0&&r.height===0){ _acClose(); return; }
  _acPanel.style.left=r.left+"px";
  _acPanel.style.width=Math.max(160,r.width)+"px";
  const sotto=window.innerHeight-r.bottom;
  if(sotto<140 && r.top>sotto){ _acPanel.style.top=""; _acPanel.style.bottom=(window.innerHeight-r.top+2)+"px"; }
  else { _acPanel.style.bottom=""; _acPanel.style.top=(r.bottom+2)+"px"; }
}
function _acClose(){
  if(_acPanel) _acPanel.style.display="none";
  _acInput=null; _acIdx=-1;
}
function _acOpen(inp){
  const multi=_acIsMulti(inp);
  const opts=_acListOf(inp);
  const q=_acNorm(_acQuery(inp)).trim();
  // In multi i termini già presenti non vengono riproposti.
  const gia=multi?new Set(String(inp.value||"").split(",").slice(0,-1).map(s=>_acNorm(s.trim())).filter(Boolean)):null;
  const start=[], contains=[];
  opts.forEach(o=>{
    const n=_acNorm(o);
    if(gia&&gia.has(n)) return;
    if(!q||n.startsWith(q)) start.push(o); else if(n.includes(q)) contains.push(o);
  });
  const list=[...start,...contains].slice(0,80);
  if(!list.length){ _acClose(); return; }
  const p=_acEnsurePanel();
  _acInput=inp; _acIdx=-1;
  p.innerHTML=list.map((o,i)=>`<div data-ac-val="${h(o)}" data-ac-i="${i}" style="padding:7px 10px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--txt2,#d1d1d6);border-bottom:1px solid var(--border,#2c2c2e)">${h(o)}</div>`).join("")
    +`<div style="padding:5px 10px;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--txt4,#6b6b70)">↑↓ scegli · Invio conferma${multi?" · virgola = vitigno successivo":" · testo libero ammesso"}</div>`;
  p.style.display="block";
  _acPos();
}
function _acItems(){ return _acPanel?[..._acPanel.querySelectorAll("[data-ac-val]")]:[]; }
function _acHighlight(){
  _acItems().forEach((el,i)=>{
    const on=i===_acIdx;
    el.style.background=on?"rgba(var(--amber-rgb,255,159,10),.14)":"transparent";
    el.style.color=on?"var(--amber,#FF9F0A)":"var(--txt2,#d1d1d6)";
    if(on&&el.scrollIntoView) el.scrollIntoView({block:"nearest"});
  });
}
function _acMove(d){
  const items=_acItems();
  if(!items.length) return;
  _acIdx=_acIdx+d;
  if(_acIdx<0) _acIdx=items.length-1;
  if(_acIdx>=items.length) _acIdx=0;
  _acHighlight();
}
function _acPick(val){
  const inp=_acInput;
  if(!inp) return;
  const multi=_acIsMulti(inp);
  if(multi){
    const v=String(inp.value||"");
    const i=v.lastIndexOf(",");
    inp.value=(i<0?"":v.slice(0,i+1)+" ")+val+", ";
  } else {
    inp.value=val;
  }
  _acClose();
  inp.dispatchEvent(new Event("input",{bubbles:true}));
  inp.dispatchEvent(new Event("change",{bubbles:true}));
  if(inp.isConnected){
    inp.focus();
    // In multi il cursore resta in coda e la tendina si riapre sul vitigno
    // successivo: inserimento a catena senza toccare il mouse.
    if(multi){ try{ inp.setSelectionRange(inp.value.length,inp.value.length); }catch(e){} _acOpen(inp); }
  }
}
function _acBind(inp){
  if(inp.getAttribute("data-ac-bound")) return;
  const id=inp.getAttribute("list");
  if(id){ inp.setAttribute("data-ac-list",id); inp.removeAttribute("list"); }
  if(!inp.getAttribute("data-ac-list") && !inp.getAttribute("data-ac-src")) return;
  inp.setAttribute("data-ac-bound","1");
  inp.setAttribute("autocomplete","off");
  inp.addEventListener("focus",()=>_acOpen(inp));
  inp.addEventListener("click",()=>_acOpen(inp));
  inp.addEventListener("input",()=>_acOpen(inp));
  inp.addEventListener("blur",()=>{ setTimeout(()=>{ if(_acInput===inp) _acClose(); },120); });
  inp.addEventListener("keydown",e=>{
    if(_acInput!==inp||!_acPanel||_acPanel.style.display==="none"){
      if(e.key==="ArrowDown"){ _acOpen(inp); e.preventDefault(); }
      return;
    }
    if(e.key==="ArrowDown"){ e.preventDefault(); _acMove(1); }
    else if(e.key==="ArrowUp"){ e.preventDefault(); _acMove(-1); }
    else if(e.key==="Enter"){
      // Invio senza riga evidenziata = conferma del testo libero.
      if(_acIdx>=0){ e.preventDefault(); const it=_acItems()[_acIdx]; if(it) _acPick(it.getAttribute("data-ac-val")); }
      else _acClose();
    }
    else if(e.key==="Escape"){ _acClose(); }
    else if(e.key==="Tab"){ _acClose(); }
  });
}
function _acInit(root){
  const scope=root||document;
  if(!scope.querySelectorAll) return;
  scope.querySelectorAll("input[list],input[data-ac-src]:not([data-ac-bound]),input[data-ac-list]:not([data-ac-bound])").forEach(_acBind);
  if(!_acObs && typeof MutationObserver!=="undefined" && document.body){
    // I modali sono iniettati fuori dal ciclo di render: l'observer li copre
    // senza dover agganciare _acInit a ogni punto di apertura.
    _acObs=new MutationObserver(muts=>{
      for(const m of muts){
        if(!m.addedNodes||!m.addedNodes.length) continue;
        for(const n of m.addedNodes){
          if(n.nodeType!==1||n.id==="ac-panel") continue;
          if(n.matches&&n.matches("input[list],input[data-ac-src]")) _acBind(n);
          if(n.querySelectorAll) n.querySelectorAll("input[list],input[data-ac-src]").forEach(_acBind);
        }
      }
    });
    _acObs.observe(document.body,{childList:true,subtree:true});
    window.addEventListener("scroll",()=>_acPos(),true);
    window.addEventListener("resize",()=>_acPos());
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// MODALI A TUTTA LARGHEZZA (composizione ordine / ricezione ordine)
// Griglia a layout fisso: tutte le colonne visibili senza scroll orizzontale.
(function(){
  if(typeof document==="undefined"||document.getElementById("cm-modal-xl-css")) return;
  const st=document.createElement("style"); st.id="cm-modal-xl-css";
  st.textContent=`
.cm-modal-xl{width:98vw!important;max-width:1900px!important;max-height:94vh!important;
  display:flex!important;flex-direction:column!important}
.cm-modal-xl>.modal-header,.cm-modal-xl>.modal-footer{flex:0 0 auto}
.cm-modal-xl>.modal-body{flex:1 1 auto;overflow-y:auto;overflow-x:hidden;max-height:none}
.cm-grid-wrap{overflow-x:auto;overflow-y:visible}
.cm-grid-tbl{width:100%;border-collapse:collapse;table-layout:fixed;min-width:1080px}
.cm-grid-tbl td{padding:4px 4px!important;vertical-align:middle;font-size:12px;
  overflow-wrap:anywhere;word-break:break-word}
.cm-grid-tbl .cm-col-hidden{width:0;padding:0!important;overflow:hidden;max-width:0}
.cm-grid-tbl tr.cm-grid-head td{position:sticky;top:0;z-index:3;background:var(--bg2,#1c1917);
  font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--txt4);
  padding:7px 4px!important;border-bottom:1px solid var(--border);white-space:nowrap;
  overflow:hidden;text-overflow:ellipsis}
.cm-grid-tbl .form-input{width:100%!important;min-width:0!important;max-width:100%!important;
  box-sizing:border-box;font-size:12px;padding-left:5px;padding-right:5px}
.cm-grid-tbl select.form-input{padding-right:2px;text-overflow:ellipsis}
.cm-grid-tbl input.cm-ric-short{border-color:rgba(var(--amber-rgb,255,159,10),.55)!important;color:var(--amber)!important}
@media(max-width:1024px){
  .cm-modal-xl{width:100vw!important;max-width:100vw!important;max-height:100vh!important}
  .cm-grid-tbl{min-width:940px}
}`;
  (document.head||document.documentElement).appendChild(st);
})();

// ═══════════════════════════════════════════════════════════════════════════
// BONIFICA DATE SCARICHI (console) — riallinea gli scarichi storici alla
// giornata di servizio. Dry-run di default.
//   window.__cmFixDateScarichi()                  → report, nessuna scrittura
//   window.__cmFixDateScarichi({apply:true})      → applica + backup + flush
//   window.__cmFixDateScarichi({tutti:true})      → include anche gli scarichi
//                                                    non mobile (form/serata)
//   window.__cmFixDateScarichi({da:"2026-07-01"}) → limita il periodo
(function(){
  function _isMobileMov(m){
    return String(m.note||"").includes("[mobile]") || String(m.fattura||"").startsWith("MOB-");
  }
  window.__cmFixDateScarichi = function(opts){
    opts=opts||{};
    const apply=!!opts.apply, tutti=!!opts.tutti;
    const da=opts.da?String(opts.da).slice(0,10):"", a=opts.a?String(opts.a).slice(0,10):"";
    const report=[], targets=[];
    (movements||[]).forEach(m=>{
      if(m.deleted || m.tipo!=="scarico") return;
      if(!tutti && !_isMobileMov(m)) return;
      const d=String(m.data||"").slice(0,10);
      if(!d) return;
      if(da && d<da) return;
      if(a && d>a) return;
      if(!m.ts) return;                                  // senza ts non so quando fu registrato
      const reg=_isoD(new Date(m.ts));                   // giorno di REGISTRAZIONE
      if(d!==reg) return;                                // data gia' diversa → gia' attribuita a mano
      const nuova=_dataServizioDefault(new Date(m.ts)); // stessa regola dei nuovi scarichi
      if(nuova===d) return;                             // gia' corretto (turno diurno, ecc.)
      const apertoDopo=(new Set(CONFIG.giorniApertura||[0,1,2,3,4,5,6])).has(_parseD(nuova).getDay()) && !_isChiuso(nuova);
      void apertoDopo;
      report.push({vino:m.wineName||"—", qty:m.qty, da:d, a:nuova,
        origine:_isMobileMov(m)?"mobile":"altro", avviso:apertoDopo?"":"giorno chiuso/non di apertura"});
      targets.push({m, nuova});
    });
    console.table(report);
    console.log(`${apply?"APPLICO":"DRY-RUN"} — ${targets.length} scarichi da spostare alla serata precedente.`);
    if(!apply || !targets.length) return report;
    try{
      const ts=new Date().toISOString().replace(/[:.]/g,"-");
      localStorage.setItem(_lsKey("movements_backup_"+ts), JSON.stringify(movements));
      console.log("backup salvato:", _lsKey("movements_backup_"+ts));
    }catch(e){ console.warn("backup fallito", e); }
    targets.forEach(({m,nuova})=>{
      m.data=nuova;
      // Lo snapshot servizio segue la nuova data: se scivola prima di
      // CONFIG.servizioDal il servizio al banco non va conteggiato.
      if(m.servizio!=null && CONFIG.servizioDal && nuova<CONFIG.servizioDal) m.servizio=0;
      m.noteBonifica=(m.noteBonifica||"")+`|dataServizio→${nuova}`;
    });
    movements=[...movements];
    try{ scheduleSave(); if(typeof saveTimer!=="undefined") clearTimeout(saveTimer); _flushSave(); }
    catch(e){ console.warn("flush fallito", e); }
    console.log("date riallineate + flush. Ricarica la pagina per aggiornare i KPI.");
    return report;
  };
})();

// ═══════════════════════════════════════════════════════════════════════════
// RETTIFICA MASSIVA GIACENZE (console) — allinea le referenze a una lista di
// valori reali generando MOVIMENTI DI RETTIFICA firmati nel ledger. Non tocca
// mai la giacenza "a mano": la correzione resta tracciata, sopravvive alle
// risincronizzazioni e non puo' essere annullata da un terminale rimasto aperto.
//   lista: [{id:"<wineId>", q:<giacenza reale>}, ...]
//   window.__cmRettificaMassiva(lista)                  → dry-run
//   window.__cmRettificaMassiva(lista,{apply:true})     → applica + backup + flush
//   opzioni: {data:"2026-09-02", nota:"Conta fisica"}
(function(){
  window.__cmRettificaMassiva = function(lista, opts){
    opts=opts||{};
    const apply=!!opts.apply;
    const data=opts.data||today();
    const nota=opts.nota||"Rettifica inventario";
    if(!Array.isArray(lista)||!lista.length){ console.warn("Lista vuota"); return []; }
    const report=[], azioni=[];
    lista.forEach(x=>{
      const w=(wines||[]).find(y=>y.id===x.id);
      if(!w){ report.push({id:x.id, esito:"non trovata"}); return; }
      const att=parseInt(w.giacenza)||0, target=parseInt(x.q)||0, delta=target-att;
      if(delta===0){ report.push({ref:`${w.produttore||""} ${w.nome||""} ${w.annata||""}`.trim(), da:att, a:target, delta:0, esito:"gia' allineata"}); return; }
      report.push({ref:`${w.produttore||""} ${w.nome||""} ${w.annata||""}`.trim(), da:att, a:target, delta, esito:"da rettificare"});
      azioni.push({w, delta, target});
    });
    console.table(report);
    const n=azioni.length, tot=azioni.reduce((a,b)=>a+b.delta,0);
    console.log(`${apply?"APPLICO":"DRY-RUN"} — ${n} referenze, saldo ${tot>0?"+":""}${tot} bottiglie.`);
    if(!apply || !n) return report;
    try{
      const ts=new Date().toISOString().replace(/[:.]/g,"-");
      localStorage.setItem(_lsKey("wines_backup_"+ts), JSON.stringify(wines));
      localStorage.setItem(_lsKey("movements_backup_"+ts), JSON.stringify(movements));
      console.log("backup salvato:", _lsKey("wines_backup_"+ts));
    }catch(e){ console.warn("backup fallito", e); }
    const nuovi=[];
    azioni.forEach(({w,delta,target})=>{
      const q=Math.abs(delta);
      nuovi.push({ id:uid(), wineId:w.id, wineName:w.nome, produttore:w.produttore||"",
        nazione:w.nazione||"", tipo:"rettifica", qty:q, segno: delta<0?"-":"+",
        data, fattura:"", fornitore:"", note:nota, origine:"rettifica-massiva",
        ts:Date.now() });
      // Il valore corrente si allinea subito, MA la giacenza vera e' derivata
      // (seed + saldo) e viene ricalcolata a ogni reconcile. Sulle referenze con
      // saldo negativo (piu' scarichi storici che carichi nel ledger) il clamp
      // Math.max(0,...) mangerebbe la rettifica e la correzione tornerebbe a 0.
      // Percio' si riallinea anche il SEED, che e' esattamente la sua funzione:
      // la giacenza pre-ledger. Il movimento di rettifica resta come traccia.
    });
    movements=[...nuovi, ...movements];
    // Seed = target − saldo del ledger: cosi' la derivazione (seed + saldo) da'
    // esattamente il valore contato, anche dove il saldo e' negativo.
    const _saldi=_saldoLedgerPerVino();
    const _targets=new Map(azioni.map(a=>[a.w.id,a.target]));
    wines=wines.map(x=>{
      if(!_targets.has(x.id)) return x;
      const t=_targets.get(x.id);
      return {...x, _giacSeed:t-(_saldi.get(x.id)||0), giacenza:t, lots:_riallineaLotti(x,t)};
    });
    try{ scheduleSave(); clearTimeout(saveTimer); _flushSave(); }
    catch(e){ console.warn("flush fallito", e); }
    console.log(`${n} rettifiche scritte nel ledger + flush. Ricarica la pagina.`);
    return report;
  };
})();

// ═══════════════════════════════════════════════════════════════════════════
// AUDIT SEED (console) — quanta parte della giacenza NON e' spiegata da
// movimenti ma poggia sul seed dedotto alla migrazione. E' il residuo storico:
// l'unico modo di azzerarlo e' contare le bottiglie e rettificare.
//   window.__cmSeedAudit()          → riepilogo + tabella delle referenze
//   window.__cmSeedAudit({csv:true}) → stringa CSV pronta da incollare
(function(){
  window.__cmSeedAudit = function(opts){
    opts=opts||{};
    const saldi=_saldoLedgerPerVino();
    const righe=[];
    (wines||[]).forEach(w=>{
      const g=parseInt(w.giacenza)||0;
      if(g<=0) return;
      const seed=parseInt(w._giacSeed)||0;
      if(seed<=0) return;                       // giacenza tutta spiegata dai movimenti
      righe.push({ sku:w.sku||"—",
        ref:`${w.produttore||""} ${w.nome||""} ${w.annata||""}`.trim(),
        giacenza:g, seed, daMovimenti:(saldi.get(w.id)||0), id:w.id });
    });
    righe.sort((a,b)=>b.seed-a.seed);
    const bt=righe.reduce((a,r)=>a+r.seed,0);
    const tot=(wines||[]).reduce((a,w)=>a+(parseInt(w.giacenza)||0),0);
    console.log(`${righe.length} referenze poggiano sul seed · ${bt} bottiglie non ricostruibili su ${tot} totali (${tot?Math.round(bt/tot*100):0}%).`);
    if(opts.csv){
      const csv=["sku;referenza;giacenza;da_seed;da_movimenti;id",
        ...righe.map(r=>[r.sku,r.ref,r.giacenza,r.seed,r.daMovimenti,r.id].join(";"))].join("\n");
      console.log(csv); return csv;
    }
    console.table(righe.slice(0,50));
    return righe;
  };
})();

// ═══════════════════════════════════════════════════════════════════════════
// ALLINEA STORICO (console) — chiude i "buchi" del ledger: referenze con piu'
// scarichi che carichi registrati fino a GIAC_CUTOFF_TS (bottiglie presenti in
// cantina ma mai caricate). Per ognuna scrive UNA rettifica "+" pari al buco,
// datata al primo movimento della referenza (ts subito prima), cosi' lo storico
// non va mai sotto zero e carichi + rettifiche − scarichi = giacenza.
// Le giacenze attuali NON cambiano (il buco era gia' assorbito dal clamp a 0).
//   window.__cmAllineaStorico()              → dry-run (tabella)
//   window.__cmAllineaStorico({apply:true})  → applica + backup + flush
(function(){
  window.__cmAllineaStorico = function(opts){
    opts=opts||{};
    const apply=!!opts.apply;
    const per=new Map();
    (movements||[]).forEach(m=>{
      if(!m || m.deleted || !m.wineId) return;
      const ts=parseInt(m.ts)||0;
      if(ts>GIAC_CUTOFF_TS) return;
      let r=per.get(m.wineId);
      if(!r){ r={pre:0,completo:false,minTs:Infinity,minData:""}; per.set(m.wineId,r); }
      r.pre+=_ledgerDelta(m);
      if(m.tipo==="carico"||m.tipo==="trasferimento-entrata") r.completo=true;
      if(ts<r.minTs) r.minTs=ts;
      if(m.data && (!r.minData || m.data<r.minData)) r.minData=m.data;
    });
    const azioni=[];
    (wines||[]).forEach(w=>{
      const r=per.get(w.id);
      if(!r || !r.completo || r.pre>=0) return;
      azioni.push({w, buco:-r.pre, data:r.minData||today(), ts:(r.minTs>1 && isFinite(r.minTs)) ? r.minTs-1 : 1});
    });
    const giacPrima=new Map((wines||[]).map(w=>[w.id,parseInt(w.giacenza)||0]));
    const report=azioni.map(a=>({sku:a.w.sku||"—",
      ref:`${a.w.produttore||""} ${a.w.nome||""} ${a.w.annata||""}`.trim(),
      bottiglie:a.buco, data:a.data, giacenza:giacPrima.get(a.w.id)}));
    console.table(report);
    const tot=azioni.reduce((s,a)=>s+a.buco,0);
    console.log(`${apply?"APPLICO":"DRY-RUN"} — ${azioni.length} referenze, ${tot} bottiglie di giacenza iniziale non registrata.`);
    if(!apply || !azioni.length) return report;
    try{
      const k=new Date().toISOString().replace(/[:.]/g,"-");
      localStorage.setItem(_lsKey("movements_backup_"+k), JSON.stringify(movements));
      console.log("backup salvato:", _lsKey("movements_backup_"+k));
    }catch(e){ console.warn("backup fallito", e); }
    const nuovi=azioni.map(a=>({ id:uid(), wineId:a.w.id, wineName:a.w.nome, produttore:a.w.produttore||"",
      nazione:a.w.nazione||"", tipo:"rettifica", qty:a.buco, segno:"+", data:a.data,
      fattura:"", fornitore:"", note:"Allineamento storico: giacenza iniziale non registrata",
      origine:"allineamento-storico", ts:a.ts }));
    movements=[...nuovi, ...movements];
    _reconcileGiacenze({silent:true});
    const cambiate=(wines||[]).filter(w=>(parseInt(w.giacenza)||0)!==giacPrima.get(w.id));
    if(cambiate.length){
      // Tripwire: l'allineamento non deve MAI spostare una giacenza. Si annulla.
      movements=movements.filter(m=>!nuovi.includes(m));
      _reconcileGiacenze({silent:true});
      console.error("Annullato: "+cambiate.length+" giacenze sarebbero cambiate.", cambiate.map(w=>w.nome));
      return report;
    }
    try{ scheduleSave(); if(typeof saveTimer!=="undefined") clearTimeout(saveTimer); _flushSave(); }
    catch(e){ console.warn("flush fallito", e); }
    console.log(`${nuovi.length} rettifiche di allineamento scritte nel ledger + flush. Giacenze invariate.`);
    return report;
  };
})();

// ═══════════════════════════════════════════════════════════════════════════════
// GRUPPO — vista consolidata multi-locale (SOLA LETTURA)
// Stessa ragione sociale, magazzini separati: questo locale legge i database
// degli altri locali elencati in CONFIG.gruppo e li affianca ai propri dati.
// Non scrive MAI sui database remoti. Visibile solo agli amministratori.
//   CONFIG.gruppo = [{ id:"portland", nome:"Portland",
//                      url:"https://<ref>.supabase.co", key:"sb_publishable_…",
//                      dbUser:"portland" }]
// Se il database remoto richiede login (RLS chiusa), la sezione chiede le
// credenziali di QUEL progetto; la sessione resta separata (storageKey propria).
// ═══════════════════════════════════════════════════════════════════════════════
var _grp = { remote:{}, per:"mese", loading:false };
_IC.layers = '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>';
SECTION_TITLES.gruppo = "Gruppo";

function _grpEnabled(){ return Array.isArray(CONFIG.gruppo) && CONFIG.gruppo.length>0 && !_isStaff(); }

function _grpRemote(cfg){
  let r=_grp.remote[cfg.id];
  if(!r) r=_grp.remote[cfg.id]={ cfg, sb:null, data:null, err:null, ts:0, needLogin:false, email:"" };
  if(!r.sb && typeof supabase!=="undefined"){
    r.sb=supabase.createClient(cfg.url, cfg.key, { auth:{ persistSession:true, autoRefreshToken:true,
      detectSessionInUrl:false, storageKey:_lsKey("grp_"+cfg.id+"_auth") } });
  }
  return r;
}

async function _grpFetch(r){
  const sb=r.sb, u=r.cfg.dbUser;
  const { data:sess } = await sb.auth.getSession();
  r.email = sess?.session?.user?.email || "";
  // Il progetto remoto non concede nulla senza login: senza sessione si chiede l'accesso.
  if(!r.email){ r.needLogin=true; r.data=null; r.err=null; r.ts=Date.now(); return; }
  const [w,f] = await Promise.all([
    sb.from("cm_wines").select("data").eq("user_id",u),
    sb.from("cm_fatture").select("data").eq("user_id",u)
  ]);
  if(w.error) throw w.error;
  const rWines=(w.data||[]).flatMap(x=>Array.isArray(x.data)?x.data:[]);
  const fatt = f.error ? null : (f.data||[]).flatMap(x=>Array.isArray(x.data)?x.data:[]);
  const PAGE=1000, mov=[];
  for(let from=0;;from+=PAGE){
    const { data, error } = await sb.from("cm_movements_ledger").select("payload,deleted")
      .eq("user_id",u).order("id",{ascending:true}).range(from,from+PAGE-1);
    if(error) throw error;
    if(!data||!data.length) break;
    data.forEach(x=>{ if(!x.deleted && x.payload && !x.payload.deleted) mov.push(x.payload); });
    if(data.length<PAGE) break;
  }
  // RLS chiusa + nessuna sessione = risposta vuota senza errore: serve il login
  r.needLogin = !r.email && rWines.length===0;
  // La giacenza nel blob remoto puo' essere indietro: la verita' e' il ledger.
  // Si applica la STESSA riconciliazione del gestionale remoto, scambiando per un
  // istante (sincrono, nessun salvataggio) i globali locali, poi ripristinati.
  let wr=rWines;
  if(_movV2Available && rWines.length){
    const W=wines, M=movements;
    try{ wines=wr.map(x=>({...x})); movements=mov; _reconcileGiacenze({silent:true}); wr=wines; }
    catch(e){ console.warn("[gruppo] riconciliazione giacenze remota:",e); }
    finally{ wines=W; movements=M; }
  }
  r.data = { wines:wr, movements:mov, fatture:fatt };
  r.err=null; r.ts=Date.now();
}

async function _grpLoadAll(force){
  if(_grp.loading || !_grpEnabled()) return;
  const stale=CONFIG.gruppo.some(c=>{ const r=_grp.remote[c.id]; return !r||!r.ts||Date.now()-r.ts>60000; });
  if(!force && !stale) return;
  _grp.loading=true;
  await Promise.all(CONFIG.gruppo.map(async c=>{
    const r=_grpRemote(c);
    if(!r.sb){ r.err="Libreria Supabase non disponibile"; return; }
    try{ await _grpFetch(r); }catch(e){ r.err=(e&&e.message)||String(e); console.warn("[gruppo]",c.id,r.err); }
  }));
  _grp.loading=false;
  if(section==="gruppo") render();
}
function grpRefresh(){ _grpLoadAll(true); notify("Aggiornamento dati di gruppo…"); }

async function grpLogin(id){
  const cfg=(CONFIG.gruppo||[]).find(c=>c.id===id); if(!cfg) return;
  const r=_grpRemote(cfg);
  const em=(document.getElementById("grp-em-"+id)||{}).value||"";
  const pw=(document.getElementById("grp-pw-"+id)||{}).value||"";
  if(!em||!pw){ notify("Inserisci email e password","err"); return; }
  const { error } = await r.sb.auth.signInWithPassword({ email:em.trim(), password:pw });
  if(error){ notify("Accesso "+cfg.nome+" non riuscito: "+error.message,"err"); return; }
  notify("Collegata a "+cfg.nome);
  _grpLoadAll(true);
}
async function grpLogout(id){
  const r=_grp.remote[id]; if(!r||!r.sb) return;
  await r.sb.auth.signOut(); r.ts=0; r.data=null; _grpLoadAll(true);
}

function _grpSetPer(p){ _grp.per=p; render(); }
function _grpRange(){
  const o=new Date(); let da=new Date(o.getFullYear(),o.getMonth(),1), a=o, lbl="Mese corrente";
  if(_grp.per==="oggi"){ da=o; lbl="Oggi"; }
  else if(_grp.per==="7g"){ da=new Date(o); da.setDate(o.getDate()-6); lbl="Ultimi 7 giorni"; }
  else if(_grp.per==="meseScorso"){ da=new Date(o.getFullYear(),o.getMonth()-1,1); a=new Date(o.getFullYear(),o.getMonth(),0); lbl="Mese scorso"; }
  else if(_grp.per==="anno"){ da=new Date(o.getFullYear(),0,1); lbl="Anno "+o.getFullYear(); }
  return { da:_isoDate(da), a:_isoDate(a), lbl };
}

// Statistiche di un locale. Ricavo e costo usano gli snapshot fotografati allo
// scarico (stessa regola della Plancia), con fallback alla scheda vino.
function _grpStats(d, rg){
  const wines=d.wines||[], wm={}; wines.forEach(w=>{ if(w&&w.id) wm[w.id]=w; });
  const st={ ref:0, bt:0, valCosto:0, valCarta:0, venduteBt:0, ricavo:0, costo:0, top:{}, mesi:{},
             esposizione:0, scaduto:0, in30:0, aperte:0, fattOk:Array.isArray(d.fatture) };
  wines.forEach(w=>{ const g=parseInt(w.giacenza)||0; if(g<=0) return;
    st.ref++; st.bt+=g; st.valCosto+=calcValore(w); st.valCarta+=calcValoreCarta(w); });
  (d.movements||[]).forEach(m=>{
    if(!m||m.deleted||m.tipo!=="scarico") return;
    const q=parseInt(m.qty)||0, dt=String(m.data||"").slice(0,10), w=wm[m.wineId];
    const mk=dt.slice(0,7); st.mesi[mk]=(st.mesi[mk]||0)+q;
    if(dt<rg.da||dt>rg.a) return;
    st.venduteBt+=q;
    st.ricavo+=calcRicavoMovimento(m,w)+(m.servizio!=null?q*(parseFloat(m.servizio)||0):0);
    st.costo+=q*(m.costoUnitarioIva!=null?(parseFloat(m.costoUnitarioIva)||0):(w?calcCostoIvaBottiglia(w):0));
    const k=w?((w.produttore?w.produttore+" · ":"")+(w.nome||"")+(w.annata?" "+w.annata:"")):(m.wineName||"—");
    st.top[k]=(st.top[k]||0)+q;
  });
  (d.fatture||[]).forEach(f=>{
    const s=_fattStato(f); if(s==="soluto") return;
    const res=_fattResiduo(f), g=_fattGiorniAScadenza(f);
    st.aperte++; st.esposizione+=res;
    if(s==="scaduta"||s==="parziale_scaduta") st.scaduto+=res;
    else if(g!==null&&g>=0&&g<=30) st.in30+=res;
  });
  return st;
}

function renderGruppo(){
  if(!_grpEnabled()) return `<div class="card">Vista di gruppo non configurata.</div>`;
  _grpLoadAll(false);
  const rg=_grpRange();
  const locali=[{ id:"_local", nome:CONFIG.nomeLocale||"Questo locale", data:{ wines, movements, fatture }, local:true }];
  CONFIG.gruppo.forEach(c=>{ const r=_grpRemote(c); locali.push({ id:c.id, nome:c.nome, r, data:r.data }); });
  const ok=locali.filter(l=>l.data && !(l.r&&l.r.needLogin));
  ok.forEach(l=>l.st=_grpStats(l.data,rg));

  const sum=k=>ok.reduce((s,l)=>s+(l.st[k]||0),0);
  const cell=(v,col)=>`<td class="r" style="font-family:'Montserrat',sans-serif;${col?"color:"+col:""}">${v}</td>`;
  const pct=(n,d)=>d?fmtN(n/d*100,1)+"%":"—";

  let html=`<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:16px">
    ${[["oggi","Oggi"],["7g","7 giorni"],["mese","Mese"],["meseScorso","Mese scorso"],["anno","Anno"]]
      .map(([v,l])=>`<button class="${_grp.per===v?"btn-primary":"btn-outline"} btn-sm" onclick="_grpSetPer('${v}')">${l}</button>`).join("")}
    <span style="flex:1"></span>
    <span style="font-size:12px;color:var(--txt4)">${_grp.loading?"Caricamento…":""}</span>
    <button class="btn-outline btn-sm" onclick="grpRefresh()">${ic("refresh")} Aggiorna</button>
  </div>`;

  // Stato connessione / login dei locali remoti
  locali.filter(l=>!l.local).forEach(l=>{
    const r=l.r;
    if(r.err) html+=`<div class="card" style="margin-bottom:12px;border-left:3px solid var(--red)"><strong>${h(l.nome)}</strong>: errore di lettura — ${h(r.err)}</div>`;
    else if(r.needLogin) html+=`<div class="card" style="margin-bottom:12px;border-left:3px solid var(--orange)">
      <div style="margin-bottom:8px"><strong>${h(l.nome)}</strong> richiede l'accesso con il tuo account amministratore di ${h(l.nome)}.</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <input class="form-input" style="max-width:240px" id="grp-em-${l.id}" type="email" placeholder="email" autocomplete="username">
        <input class="form-input" style="max-width:200px" id="grp-pw-${l.id}" type="password" placeholder="password" autocomplete="current-password">
        <button class="btn-primary btn-sm" onclick="grpLogin('${l.id}')">Accedi</button></div></div>`;
    else if(!r.data) html+=`<div class="card" style="margin-bottom:12px;color:var(--txt3)">${h(l.nome)}: caricamento…</div>`;
  });

  const head=`<thead><tr><th></th>${ok.map(l=>`<th class="r">${h(l.nome)}</th>`).join("")}${ok.length>1?`<th class="r">Totale</th>`:""}</tr></thead>`;
  const row=(lbl,k,f,col)=>`<tr><td>${lbl}</td>${ok.map(l=>cell(f(l.st[k]),col)).join("")}${ok.length>1?cell(f(sum(k)),col):""}</tr>`;
  const rowC=(lbl,fn)=>`<tr><td>${lbl}</td>${ok.map(l=>cell(fn(l.st))).join("")}${ok.length>1?cell(fn(ok.reduce((a,l)=>{Object.keys(l.st).forEach(k=>{if(typeof l.st[k]==="number")a[k]=(a[k]||0)+l.st[k];});return a;},{}))):""}</tr>`;
  const card=(title,body)=>`<div class="card" style="padding:0;margin-bottom:20px">
    <div class="tbl-header"><span style="font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:var(--txt3)">${title}</span></div>
    <div class="tbl-wrap"><table>${head}<tbody>${body}</tbody></table></div></div>`;

  html+=card("Fatture fornitori — da pagare",
    row("Esposizione totale","esposizione",fmt)+
    row("Scaduto","scaduto",fmt,"var(--red)")+
    row("In scadenza 30 gg","in30",fmt,"var(--orange)")+
    row("Fatture aperte","aperte",v=>fmtN(v,0)));
  html+=card("Magazzino — situazione attuale",
    row("Referenze in giacenza","ref",v=>fmtN(v,0))+
    row("Bottiglie","bt",v=>fmtN(v,0))+
    row("Valore a costo (netto IVA)","valCosto",fmt)+
    row("Valore potenziale carta","valCarta",fmt,"var(--green)"));
  html+=card("Vendite — "+h(rg.lbl)+` <span style="text-transform:none;letter-spacing:0;color:var(--txt4)">(${h(_fmtDataIT(rg.da))} → ${h(_fmtDataIT(rg.a))})</span>`,
    row("Bottiglie vendute","venduteBt",v=>fmtN(v,0))+
    row("Ricavo (IVA incl.)","ricavo",fmt)+
    row("Costo merce venduta","costo",fmt)+
    rowC("Costo merce %",s=>pct(s.costo,s.ricavo)));

  // Trend bottiglie vendute: ultimi 6 mesi
  const oggi=new Date(), mesi=[];
  for(let i=5;i>=0;i--){ const d=new Date(oggi.getFullYear(),oggi.getMonth()-i,1); mesi.push(_isoDate(d).slice(0,7)); }
  html+=`<div class="card" style="padding:0;margin-bottom:20px">
    <div class="tbl-header"><span style="font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:var(--txt3)">Bottiglie vendute per mese</span></div>
    <div class="tbl-wrap"><table><thead><tr><th>Mese</th>${ok.map(l=>`<th class="r">${h(l.nome)}</th>`).join("")}${ok.length>1?`<th class="r">Totale</th>`:""}</tr></thead><tbody>
    ${mesi.map(mk=>`<tr><td>${h(_meseLabelIT(mk))}</td>${ok.map(l=>cell(fmtN(l.st.mesi[mk]||0,0))).join("")}${ok.length>1?cell(fmtN(ok.reduce((s,l)=>s+(l.st.mesi[mk]||0),0),0)):""}</tr>`).join("")}
    </tbody></table></div></div>`;

  // Scadenzario consolidato
  const righe=[];
  ok.forEach(l=>(l.data.fatture||[]).forEach(f=>{ if(_fattStato(f)!=="soluto") righe.push({l,f}); }));
  righe.sort((a,b)=>(_fattScadenza(a.f)||"9999").localeCompare(_fattScadenza(b.f)||"9999"));
  html+=`<div class="card" style="padding:0;margin-bottom:20px">
    <div class="tbl-header"><span style="font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:var(--txt3)">Scadenzario consolidato — ${righe.length} fatture aperte</span></div>
    <div class="tbl-wrap"><table><thead><tr><th>Scadenza</th><th>Locale</th><th>Fornitore</th><th>Numero</th><th class="r">Residuo</th><th>Stato</th></tr></thead><tbody>
    ${righe.length===0?`<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--txt4)">Nessuna fattura aperta</td></tr>`
      : righe.map(({l,f})=>{ const s=_fattStato(f), m=_STATO_META[s], g=_fattGiorniAScadenza(f);
        return `<tr><td style="color:var(--txt2)">${h(_fmtDataIT(_fattScadenza(f)))}${g===null?"":`<div style="font-size:12px;color:${g<0?"var(--red)":"var(--txt4)"}">${g<0?(-g)+" gg fa":"fra "+g+" gg"}</div>`}</td>
          <td>${h(l.nome)}</td><td>${h(f.fornitore||"—")}</td><td style="color:var(--txt3)">${h(f.numero||"—")}</td>
          <td class="r" style="font-family:'Montserrat',sans-serif;color:${m.col}">${fmt(_fattResiduo(f))}</td>
          <td><span style="color:${m.col};font-size:12px;letter-spacing:.08em;text-transform:uppercase">${m.lbl}</span></td></tr>`; }).join("")}
    </tbody></table></div></div>`;

  // Top 5 vini venduti nel periodo per locale
  html+=`<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px;margin-bottom:20px">
    ${ok.map(l=>{ const top=Object.entries(l.st.top).sort((a,b)=>b[1]-a[1]).slice(0,5);
      return `<div class="card"><div style="font-size:12px;letter-spacing:.16em;text-transform:uppercase;color:var(--txt3);margin-bottom:8px">Più venduti · ${h(l.nome)}</div>
        ${top.length?top.map(([k,q])=>`<div style="display:flex;justify-content:space-between;gap:8px;font-size:13px;padding:3px 0"><span>${h(k)}</span><span style="color:var(--txt2)">${q} bt</span></div>`).join("")
          :`<div style="font-size:13px;color:var(--txt4)">Nessuna vendita nel periodo</div>`}</div>`; }).join("")}
  </div>`;

  // Account remoti collegati
  const conn=locali.filter(l=>!l.local && l.r.email);
  if(conn.length) html+=`<div style="font-size:12px;color:var(--txt4)">${conn.map(l=>`${h(l.nome)}: ${h(l.r.email)} · <a href="#" onclick="grpLogout('${l.id}');return false">esci</a>`).join(" — ")}</div>`;
  html+=`<div style="font-size:12px;color:var(--txt4);margin-top:6px">Sola lettura: i dati degli altri locali non si modificano da qui. Aggiornamento automatico ogni minuto all'apertura della sezione.</div>`;
  return html;
}

function _grpInstallNav(){
  if(!Array.isArray(CONFIG.gruppo)||!CONFIG.gruppo.length) return true;
  const nav=document.getElementById("sidebar-nav")
    || document.querySelector('.sidebar-nav, #sidebar nav, nav.sidebar, #sidebar')
    || (document.querySelector('.nav-btn')||{}).parentNode;
  if(!nav) return false;
  if(nav.querySelector('[data-section="gruppo"]')) return true;
  const btn=document.createElement("button");
  btn.className="nav-btn";
  btn.setAttribute("data-section","gruppo");
  btn.setAttribute("data-label","Gruppo");
  btn.setAttribute("onclick","go('gruppo')");
  btn.innerHTML=`<span class="nav-icon">${ic("layers")}</span><span class="nav-btn-label"> Gruppo</span>`;
  const ref=nav.querySelector('[data-section="dashboard"]');
  if(ref&&ref.nextSibling) ref.parentNode.insertBefore(btn,ref.nextSibling); else nav.appendChild(btn);
  return true;
}
(function _grpInstallNavRetry(){
  if(typeof document==="undefined") return;
  let n=0;
  const run=()=>{ if(_grpInstallNav()||++n>20) return; setTimeout(run,300); };
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",run,{once:true});
  else run();
  window.addEventListener("load",()=>_grpInstallNav(),{once:true});
})();

// ─── UI REFRESH (solo estetica) ───────────────────────────────────────────────
// Leggibilità, cifre tabulari, rosso riservato agli allarmi, focus da tastiera,
// gerarchia Plancia, tabella Inventario compatta, ottimizzazione iPad/touch.
// Iniettato per ultimo: vale per tutti i locali senza toccare gli HTML host.
(function _uiRefresh(){
  const vp=document.querySelector('meta[name="viewport"]');
  if(vp) vp.setAttribute("content","width=device-width, initial-scale=1");
  if(document.getElementById("cm-ui-refresh")) return;
  const s=document.createElement("style"); s.id="cm-ui-refresh";
  s.textContent=`
:root{--fs-2xs:11px;--fs-xs:12px;--fs-sm:12px;--fs-base:13px;--fs-md:14px;--fs-lg:15px;--bordeaux:#B4505F}
body{font-variant-numeric:lining-nums tabular-nums;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
td.r,th.r,.kpi-val,.ss-val,.giacenza-big,.mob-giacenza,.calc-val,.meta-val{font-variant-numeric:lining-nums tabular-nums}
.kpi-val{font-family:var(--font-sans)!important;font-weight:400;font-size:1.65rem;letter-spacing:-.02em;line-height:1.05}
.inv-table .giacenza-big{font-family:var(--font-sans);font-weight:500;font-size:1.15rem;letter-spacing:-.01em}
.mob-giacenza{font-family:var(--font-sans);font-weight:500;font-size:1.35rem}
.kpi-label,.section-label,.form-label,.modal-section-label,.meta-label,.calc-label{letter-spacing:.06em}
.kpi-sub{line-height:1.45}
/* Plancia: gerarchia */
/* plancia: una fila principale, il resto compatto */
.pl-hero{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-bottom:12px}
.pl-hero .kpi-card{padding:20px 22px}.pl-hero .kpi-val{font-size:2.3rem}
.pl-gauge{position:relative;height:6px;border-radius:3px;background:var(--bg3);margin-top:12px;overflow:visible}
.pl-gauge>i{position:absolute;left:0;top:0;bottom:0;border-radius:3px}
.pl-gauge>b{position:absolute;top:-4px;bottom:-4px;width:2px;background:var(--txt);border-radius:1px}
.pl-mini-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;margin-bottom:18px}
@media(max-width:760px){.pl-hero{grid-template-columns:1fr}}
.kpi-card.kpi-compact{padding:11px 14px}.kpi-compact .kpi-label{margin-bottom:5px}.kpi-compact .kpi-val{font-size:1.25rem}.kpi-compact .kpi-sub{margin-top:3px;font-size:11px}
.pl-h{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--txt3);font-weight:600;margin:28px 0 10px}
.pl-rip{display:flex;flex-direction:column;gap:9px}
.pl-rip-r{display:flex;align-items:center;gap:12px;font-size:12px}
.pl-rip-b{width:150px;flex-shrink:0}
.pl-rip-n{width:64px;text-align:right;color:var(--txt3)}.pl-rip-v{width:96px;text-align:right;color:var(--txt);font-weight:600}.pl-rip-p{width:46px;text-align:right;color:var(--txt3)}
.ex-wrap{max-width:860px}
.ex-head{font-size:13px;color:var(--txt3);margin-bottom:6px}
.ex-list{background:var(--bg2);border:1px solid var(--border);border-radius:var(--radius);margin-bottom:8px}
.ex-row{display:flex;align-items:center;gap:16px;padding:14px 18px}
.ex-row+.ex-row{border-top:1px solid var(--border)}
.ex-main{flex:1;min-width:0}.ex-t{font-size:14px;font-weight:600;color:var(--txt)}.ex-d{font-size:12px;color:var(--txt3);margin-top:2px;line-height:1.45}
.ex-btn{flex-shrink:0;display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
@media(max-width:600px){.pl-rip-b{width:auto}.pl-rip-n{display:none}}
.kpi-hero .kpi-card{padding:20px 22px;border-color:var(--border2)}
.kpi-hero .kpi-val{font-size:2.15rem}
.kpi-hero .kpi-label{color:var(--txt2)}
.kpi-compact .kpi-card,.kpi-compact>div{padding:12px 16px!important}
.kpi-compact .kpi-val{font-size:1.3rem!important}
.kpi-compact .kpi-label,.kpi-compact>div>div:first-child{margin-bottom:6px!important}
.pl-big4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
@media(max-width:1100px){.pl-big4{grid-template-columns:repeat(2,minmax(0,1fr))}}
.kpi-meter{position:relative;height:4px;border-radius:2px;background:var(--bg3);margin:8px 0 6px;overflow:visible}
.kpi-meter i{position:absolute;left:0;top:0;bottom:0;border-radius:2px;background:#30D158}
.kpi-meter i.ko{background:#FF453A}
.kpi-meter b{position:absolute;top:-3px;width:1px;height:10px;background:var(--txt3)}
/* Rosso solo per ciò che richiede un'azione */
.badge-Rosso{background:rgba(180,80,95,.14);color:#D98B97;border:1px solid rgba(180,80,95,.32)}
tr.alert-empty,tr.alert-empty td{background:none!important;border-color:var(--border)}
tr.alert-empty{color:inherit}
tr.alert-empty td{opacity:.5;transition:opacity .15s}
tr.alert-empty td:last-child,tr.alert-empty:hover td{opacity:1}
/* Inventario: righe ad altezza costante */
.inv-table td{vertical-align:middle}
.inv-table td.col-prod{max-width:170px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.inv-table .col-nome{min-width:170px;max-width:300px;line-height:1.3;font-size:13px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.inv-table td.col-vitigni{max-width:150px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
@media(max-width:1279px){.col-vitigni,#sidebar.collapsed ~ #main .col-vitigni{display:none}}
@media(max-width:1366px){.col-fornitore,#sidebar.collapsed ~ #main .col-fornitore{display:none}.inv-table .col-nome{max-width:230px}.inv-table td.col-prod{max-width:150px}}
/* Indicatore connessione: discreto quando tutto va bene */
#topbar-sync:has(.db-dot.ok){border-color:transparent;background:none;padding:5px}
#topbar-sync:has(.db-dot.ok) #topbar-sync-label{display:none}
/* Focus da tastiera */
:focus-visible{outline:2px solid var(--amber);outline-offset:2px}
input:focus-visible,select:focus-visible,textarea:focus-visible{outline:none;border-color:var(--amber)!important;box-shadow:var(--amber-glow)}
.nav-btn:focus-visible{outline-offset:-2px}
/* iPad / touch: target ≥ 36px, niente zoom automatico sugli input */
@media (pointer:coarse){
  input:not([type=checkbox]):not([type=radio]),select,textarea{font-size:16px!important}
  .nav-btn{padding-top:12px;padding-bottom:12px}
  .btn-sm,.cm-chip{min-height:36px}
  .cm-ico-btn{width:36px;height:36px}
  .inv-table td{padding-top:9px;padding-bottom:9px}
  .cb-sel{width:20px;height:20px}
}
@media (min-width:1024px) and (max-width:1366px){
  #topbar{padding:0 18px}
  #content{padding-left:18px!important;padding-right:18px!important}
}
`;
  (document.head||document.documentElement).appendChild(s);
})();
