/* importa-excel.js — Ordini › "Importa Excel": legge un file Excel di fornitori/vini come un manifesto.
   Ogni FOGLIO è un blocco a sé:
     · con colonna Quantità valorizzata → ORDINE "in attesa" al fornitore (nome del foglio o colonna Fornitore);
       le schede vino nascono alla ricezione, col normale flusso (nessuna giacenza, nessun costo prima).
     · senza quantità → SOLO SCHEDE vino in anagrafica (giacenza 0), come il manifesto "Solo scheda".
   Righe di un ordine senza quantità (es. "Assegnazione", "Arriva ottobre") → solo scheda + nota sull'ordine.
   Birre / spirits → ordine separato con la categoria bar corrispondente (mai schede vino).
   Intestazioni riconosciute per sinonimo e in qualsiasi riga iniziale; righe totali/IVA ignorate;
   "Sconto …" a piè di foglio: <=100 → %, altrimenti prezzo pacchetto → sconto % calcolato.
   Standard del sistema: maiuscole/minuscole normalizzate, grafie già presenti in anagrafica riusate,
   "Zona - Regione" separate, formato estratto dal nome ("50cl"), annate non numeriche → s.a.,
   aggancio alle schede esistenti con la stessa chiave dei manifesti (produttore|nome|annata|formato).
   Idempotente: lo stesso foglio non crea due volte lo stesso ordine (_importId).
   Dipende da manager.js (wines, orders, TIPOLOGIE, ORD_CAT, _tfSchedaCreate, _tfArricchisci, _normVitigni,
   inferPaese, uid, today, h, fmt, ic, notify, go, render, scheduleSave, _flushSave, _syncGate, XLSX). */
"use strict";
var _xi = null;

// ── Normalizzazione testi ────────────────────────────────────────────────────
const _xiParticles = new Set(["di","del","della","delle","dei","degli","dello","dell","da","dal","dalla","dalle","de","des","du","d","e","ed","et","en","von","van","der","den","y","of","the","al","alla","alle","sur","sous","la","le","les","il","lo","l","in","sul","sulla","au","aux","a"]);
const _xiUpper = new Set(["doc","docg","igt","igp","dop","aoc","aop","vdt","vdf","srl","sas","snc","ss","fvg","gg","ii","iii","iv"]);
const _xiSpecial = { qba:"QbA" };
const _xiClean = v => String(v ?? "").replace(/[   ]/g," ").replace(/[‘’´`]/g,"'").replace(/\s+/g," ").trim();
const _xiKey = v => _xiClean(v).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/[^a-z0-9]+/g,"");
const _xiCapW = w => w.split("-").map(p => p ? p.charAt(0).toUpperCase()+p.slice(1) : p).join("-");
function _xiCase(s){
  s = _xiClean(s); if(!s) return "";
  const letters = s.replace(/[^A-Za-zÀ-ÿ]/g,"");
  const allUp = letters.length > 1 && letters === letters.toUpperCase();
  let first = true;
  return s.split(" ").map(tok => {
    const m = tok.match(/^([^A-Za-zÀ-ÿ0-9]*)(.*)$/), pre = m[1], w0 = m[2];
    if(!w0) return tok;
    const isFirst = first; first = false;
    const w = allUp ? w0.toLowerCase() : w0;
    const lw = w.toLowerCase().replace(/[^a-zà-ÿ0-9]/g,"");
    if(_xiUpper.has(lw)) return pre + w.toUpperCase();
    if(_xiSpecial[lw]) return pre + _xiSpecial[lw];
    const ap = w.match(/^([A-Za-zÀ-ÿ]{1,4})'(.+)$/);
    if(ap && _xiParticles.has(ap[1].toLowerCase())){
      const p = ap[1].toLowerCase();
      return pre + (isFirst ? _xiCapW(p) : p) + "'" + _xiCapW(ap[2]);
    }
    if(w !== w.toLowerCase()) return pre + w;            // grafia mista: è voluta, non si tocca
    if(!isFirst && _xiParticles.has(lw)) return pre + w;
    return pre + _xiCapW(w);
  }).join(" ");
}
// Grafie già usate in anagrafica/ordini (e nei fogli già letti): la prima vince.
function _xiSpell(){
  const prod = new Map(), nome = new Map(), reg = new Map(), forn = new Map();
  const put = (m,k,v) => { if(v && k && !m.has(k)) m.set(k, _xiClean(v)); };
  (wines||[]).forEach(w => { put(prod,_xiKey(w.produttore),w.produttore); put(nome,_xiKey(w.produttore)+"|"+_xiKey(w.nome),w.nome);
    put(reg,_xiKey(w.regione),w.regione); put(forn,_xiKey(w.distributore),w.distributore); });
  (orders||[]).forEach(o => { put(forn,_xiKey(o.fornitore),o.fornitore);
    (o.referenze||[]).forEach(r => { put(prod,_xiKey(r.produttore),r.produttore); put(nome,_xiKey(r.produttore)+"|"+_xiKey(r.nomeVino),r.nomeVino); }); });
  return { prod, nome, reg, forn };
}
const _xiRegAlias = { friulivg:"Friuli Venezia Giulia", fvg:"Friuli Venezia Giulia", friuliveneziagiulia:"Friuli Venezia Giulia",
  trentinoaa:"Trentino Alto Adige", taa:"Trentino Alto Adige", emiliaromagna:"Emilia Romagna", valledaosta:"Valle d'Aosta" };

// ── Intestazioni ─────────────────────────────────────────────────────────────
const _XI_COLS = [
  ["prezzoCarta", k => /^(prezzocarta|prezzovendita|pv|carta)/.test(k)],
  ["tot",         k => /^(tot|totale|importo|subtot)/.test(k)],
  ["nazione",     k => /^(paese|nazione|country|stato)$/.test(k)],
  ["tipologia",   k => /^(tipologia|tipo|colore|categoria|stile)$/.test(k)],
  ["zona",        k => /^(zona|sottozona|denominazione|appellation|appellazione)$/.test(k)],
  ["regione",     k => /^(regione|region|area)$/.test(k)],
  ["produttore",  k => /^(produttore|cantina|azienda|domaine|producer|birrificio|distilleria|marca)$/.test(k)],
  ["nome",        k => /^(nomevino|vino|nome|referenza|prodotto|etichetta|descrizione|wine|articolo)$/.test(k)],
  ["annata",      k => /^(annata|anno|vintage|millesimo)$/.test(k)],
  ["fornitore",   k => /^(fornitore|distributore|importatore|supplier)$/.test(k)],
  ["vitigni",     k => /^(vitigni|vitigno|uve|uvaggio|grape|grapes)$/.test(k)],
  ["formato",     k => /^(formato|size|litri|cl)$/.test(k)],
  ["iva",         k => /^(iva|aliquota|aliquotaiva)$/.test(k)],
  ["prezzoAcq",   k => /^(prezzo|costo|listino|prezzoacq|prezzoacquisto|prezzounitario)/.test(k)],
  ["qty",         k => /^(quantita|qta|qty|q|bottiglie|bt|pezzi|nbt|pz)$/.test(k)]
];
function _xiHeader(aoa){
  for(let i=0;i<Math.min(aoa.length,15);i++){
    const map = {};
    (aoa[i]||[]).forEach((c,j) => { const k=_xiKey(c); if(!k) return;
      const hit=_XI_COLS.find(([,t])=>t(k)); if(hit && map[hit[0]]===undefined) map[hit[0]]=j; });
    if(map.nome!==undefined && (map.produttore!==undefined || map.annata!==undefined)) return { row:i, map };
  }
  return null;
}

// ── Valori ───────────────────────────────────────────────────────────────────
const _xiNum = v => { if(typeof v==="number") return v; const s=_xiClean(v).replace(/[€\s]/g,"");
  if(!/^-?[\d.,]+$/.test(s)) return NaN; return parseFloat(s.includes(",") ? s.replace(/\./g,"").replace(",",".") : s); };
function _xiAnnata(v){
  if(typeof v==="number") return { a: String(Math.round(v)) };
  const s=_xiClean(v); if(!s) return { a:"" };
  const m=s.match(/\b(19|20)\d{2}\b/); if(m) return { a:m[0] };
  return { a:"", warn: /^(\\|\/|-|–|sa|s\.a\.?|nv|n\.v\.?|na|sm)$/i.test(s) ? "" : `annata «${s}» non numerica: lasciata vuota` };
}
function _xiFormato(v){
  if(typeof v==="number") return v>10 ? v/100 : v;      // 75 → 0.75 cl
  const s=_xiClean(v).toLowerCase(); if(!s) return 0;
  if(/magnum/.test(s)) return 1.5; if(/jeroboam/.test(s)) return 3;
  const m=s.match(/(\d+(?:[.,]\d+)?)\s*(ml|cl|lt|l)?/); if(!m) return 0;
  const n=parseFloat(m[1].replace(",",".")), u=m[2]||(n>10?"cl":"l");
  return u==="ml"?n/1000 : u==="cl"?n/100 : n;
}
function _xiTipo(raw){
  const s=_xiClean(raw), k=_xiKey(s);
  if(!k) return { tipo:"", cat:"" };
  if(/birra|beer|lambic|gueuze|kriek|ipa|lager|stout|sidro|cider/.test(k)){
    const t = /acid|sour|lambic|gueuze|kriek/.test(k)?"Sour / Acida" : /ipa|luppol/.test(k)?"IPA / Luppolata" : /scur|stout|porter/.test(k)?"Birra scura"
      : /ambr/.test(k)?"Birra ambrata" : /sidro|cider/.test(k)?"Sidro" : /analcol/.test(k)?"Birra analcolica" : "Birra chiara";
    return { tipo:t, cat:"birre" };
  }
  if(/distillat|grappa|whisk|gin$|rum$|cognac|armagnac|calvados|brandy|vodka|mezcal|tequila|amaro|liquore|vermouth/.test(k)){
    const t = /amaro/.test(k)?"Amaro" : /liquore/.test(k)?"Liquore" : /vermouth|porto|marsala|sherry/.test(k)?"Fortificato" : "Distillato";
    return { tipo:t, cat:"spirits" };
  }
  const syn = { rose:"Rosato", rosè:"Rosato", macerazione:"Macerato", arancione:"Orange", bollicine:"Metodo Classico", spumante:"Metodo Classico",
    champagne:"Champagne", passito:"Passito", dolce:"Dolce", frizzante:"Rifermentato", petnat:"Ancestrale" };
  const hit=(TIPOLOGIE||[]).find(t=>_xiKey(t)===k) || (syn[k] && (TIPOLOGIE||[]).find(t=>t===syn[k]));
  return hit ? { tipo:hit, cat:"" } : { tipo:_xiCase(s), cat:"", warn:`tipologia «${s}» non in elenco` };
}

// ── Lettura di un foglio ─────────────────────────────────────────────────────
function _xiSheet(name, aoa, sp){
  const hd=_xiHeader(aoa), sheetName=_xiClean(name);
  if(!hd) return { name:sheetName, rows:[], skip:"intestazione non riconosciuta (servono almeno Nome vino e Produttore o Annata)" };
  const M=hd.map, get=(r,k)=>M[k]===undefined?null:r[M[k]];
  const rows=[]; let scontoRaw=null;
  for(let i=hd.row+1;i<aoa.length;i++){
    const r=aoa[i]||[];
    const nome0=_xiClean(get(r,"nome")), prod0=_xiClean(get(r,"produttore"));
    if(!nome0 && !prod0){
      // piè di foglio: "Sconto …" accanto a un numero
      r.forEach((c,j)=>{ if(/sconto/i.test(String(c||""))){ for(let k=j+1;k<r.length;k++){ const n=_xiNum(r[k]); if(n>0){ scontoRaw={ n, pct:/%/.test(String(c)) || n<=100 }; break; } } } });
      continue;
    }
    const warn=[];
    let nome=nome0, formato=_xiFormato(get(r,"formato"));
    const fm=nome.match(/\s*\b(\d+(?:[.,]\d+)?)\s*(cl|ml|lt)\b\.?/i);
    if(fm){ if(!formato) formato=_xiFormato(fm[1]+fm[2]); nome=_xiClean(nome.replace(fm[0]," ")); }
    if(!formato && /\bmagnum\b/i.test(nome)) formato=1.5;
    const an=_xiAnnata(get(r,"annata")); if(an.warn) warn.push(an.warn);
    const tp=_xiTipo(get(r,"tipologia")); if(tp.warn) warn.push(tp.warn);
    // Regione "Zona - Regione"
    let reg=_xiClean(get(r,"regione")), zona=_xiClean(get(r,"zona"));
    const parts=reg.split(/\s+[-–]\s+/); if(parts.length>1){ reg=parts.pop(); zona=zona||parts.join(" - "); }
    reg=_xiRegAlias[_xiKey(reg)] || sp.reg.get(_xiKey(reg)) || _xiCase(reg);
    if(/&| e /.test(reg) && !sp.reg.has(_xiKey(reg))) warn.push(`regione «${reg}» composta: verifica`);
    zona=_xiCase(zona);
    const prodC=sp.prod.get(_xiKey(prod0)) || _xiCase(prod0); sp.prod.set(_xiKey(prod0), prodC);
    const nk=_xiKey(prodC)+"|"+_xiKey(nome), nomeC=sp.nome.get(nk) || _xiCase(nome); sp.nome.set(nk, nomeC);
    const naz=_xiCase(get(r,"nazione")) || inferPaese("",reg,zona) || "";
    const pRaw=get(r,"prezzoAcq"), p=_xiNum(pRaw), qRaw=_xiNum(get(r,"qty"));
    const nota = (pRaw!=null && isNaN(p) && _xiClean(pRaw)) ? _xiClean(pRaw) : "";
    const iv=_xiNum(get(r,"iva"));
    const fornRow=_xiClean(get(r,"fornitore"));
    if(!prodC) warn.push("produttore mancante");
    rows.push({ produttore:prodC, nome:nomeC, annata:an.a, tipologia:tp.tipo, cat:tp.cat, regione:reg, zona, nazione:naz,
      formato: formato || (tp.cat==="birre"?0.33 : tp.cat==="spirits"?0.7 : 0.75),
      vitigni:_normVitigni(_xiClean(get(r,"vitigni"))), prezzoAcq: p>0?Math.round(p*100)/100:0,
      prezzoCarta: Math.max(0,_xiNum(get(r,"prezzoCarta"))||0), iva: iv>0&&iv<=30?Math.round(iv):22,
      qty: qRaw>0?Math.round(qRaw):0, fornitore: fornRow ? (sp.forn.get(_xiKey(fornRow))||fornRow) : "", nota, warn });
  }
  const hasQty = M.qty!==undefined && rows.some(r=>r.qty>0);
  const generico = /^(sheet|foglio|tabella)\s*\d*$/i.test(sheetName);
  const fornSheet = generico ? "" : (sp.forn.get(_xiKey(sheetName)) || sheetName);
  return { name:sheetName, rows, mode: hasQty?"ordine":"schede", fornitore:fornSheet, data:today(), scontoRaw,
    sconto:0, tipoDef:"", privato:/privat/i.test(sheetName) };
}

// ── Aggancio alle schede esistenti ───────────────────────────────────────────
const _xiWKey = (prod,nome,annata,formato) => [_xiKey(prod),_xiKey(nome),String(annata||"").trim().toLowerCase(),String(parseFloat(formato)||0.75)].join("|");
function _xiFind(r){ const k=_xiWKey(r.produttore,r.nome,r.annata,r.formato); return (wines||[]).find(w=>_xiWKey(w.produttore,w.nome,w.annata,w.formato)===k) || null; }
function _xiHash(s){ let x=5381; for(let i=0;i<s.length;i++) x=((x<<5)+x+s.charCodeAt(i))|0; return (x>>>0).toString(36); }

// Piano d'import di un foglio: ordini (per fornitore × categoria) + schede
function _xiPlan(sh){
  const plan={ ordini:[], schede:[], scartate:[] };
  if(sh.mode==="salta" || !sh.rows.length) return plan;
  const tipoOf = r => r.tipologia || sh.tipoDef;
  if(sh.mode==="schede"){
    sh.rows.forEach(r=>{ if(r.cat) plan.scartate.push(r); else plan.schede.push({...r, tipologia:tipoOf(r), distributore:r.fornitore||sh.fornitore}); });
    return plan;
  }
  const groups=new Map();
  sh.rows.forEach(r=>{
    const forn=r.fornitore||sh.fornitore;
    if(r.qty<=0){ if(!r.cat) plan.schede.push({...r, tipologia:tipoOf(r), distributore:forn, _daOrdine:true}); else plan.scartate.push(r); return; }
    const k=forn+"\u0001"+r.cat;
    if(!groups.has(k)) groups.set(k,{ fornitore:forn, categoria:r.cat, rows:[] });
    groups.get(k).rows.push({...r, tipologia:r.cat?r.tipologia:tipoOf(r)});
  });
  // sconto: percentuale o prezzo pacchetto (riferito al totale del foglio)
  const totFoglio=sh.rows.reduce((s,r)=>s+r.prezzoAcq*r.qty,0);
  let sc=parseFloat(sh.sconto)||0;
  if(!sc && sh.scontoRaw) sc = sh.scontoRaw.pct ? sh.scontoRaw.n : (totFoglio>sh.scontoRaw.n ? Math.round((1-sh.scontoRaw.n/totFoglio)*10000)/100 : 0);
  const sospese=sh.rows.filter(r=>r.qty<=0).map(r=>`${r.nome}${r.annata?" "+r.annata:""}${r.nota?" ("+r.nota+")":""}`);
  groups.forEach(g=>{
    const firma=[g.fornitore,g.categoria,...g.rows.map(r=>_xiWKey(r.produttore,r.nome,r.annata,r.formato)+"×"+r.qty+"@"+r.prezzoAcq)].join("\n");
    const note=["Importato da Excel («"+sh.name+"»)", sospese.length&&!g.categoria?"Senza quantità: "+sospese.join("; "):"",
      sh.privato?"Venditore privato: verificare IVA":""].filter(Boolean).join(" · ");
    plan.ordini.push({ ...g, sconto:sc, note, importId:"xls-"+_xiHash(firma), dup:(orders||[]).some(o=>o._importId==="xls-"+_xiHash(firma)) });
  });
  return plan;
}

// Regione composta ("Abruzzo & Marche") o tipologia assente: si ricavano dallo stesso
// vino (produttore+nome) o dallo stesso produttore, negli altri fogli o in anagrafica.
function _xiCompleta(sheets){
  const regP=new Map(), tipoV=new Map();
  const add=(prod,nome,reg,tipo)=>{ const kp=_xiKey(prod);
    if(reg && !/&| e /.test(reg) && kp && !regP.has(kp)) regP.set(kp,reg);
    if(tipo && kp && !tipoV.has(kp+"|"+_xiKey(nome))) tipoV.set(kp+"|"+_xiKey(nome),tipo); };
  (wines||[]).forEach(w=>add(w.produttore,w.nome,w.regione,w.tipologia));
  sheets.forEach(sh=>sh.rows.forEach(r=>add(r.produttore,r.nome,r.regione,r.cat?"":r.tipologia)));
  sheets.forEach(sh=>sh.rows.forEach(r=>{
    const kp=_xiKey(r.produttore);
    if(/&| e /.test(r.regione) && regP.has(kp)){ r.regione=regP.get(kp); r.warn=r.warn.filter(x=>!/composta/.test(x)); }
    if(!r.tipologia && !r.cat && tipoV.has(kp+"|"+_xiKey(r.nome))) r.tipologia=tipoV.get(kp+"|"+_xiKey(r.nome));
  }));
}

// ── File → anteprima ─────────────────────────────────────────────────────────
function xiCarica(ev){
  const f=ev.target.files&&ev.target.files[0]; ev.target.value="";
  if(!f) return;
  if(typeof XLSX==="undefined"){ notify("Libreria Excel non caricata: ricarica la pagina","err"); return; }
  const rd=new FileReader();
  rd.onload=e=>{
    try{
      const wb=XLSX.read(e.target.result,{ type:"array" }), sp=_xiSpell();
      const sheets=wb.SheetNames.filter(n=>!(wb.Workbook&&wb.Workbook.Sheets||[]).some(s=>s.name===n&&s.Hidden))
        .map(n=>_xiSheet(n, XLSX.utils.sheet_to_json(wb.Sheets[n],{ header:1, defval:null, raw:true }), sp));
      _xiCompleta(sheets);
      if(!sheets.some(s=>s.rows.length)){ notify("Nessun foglio con vini riconoscibili","err"); return; }
      _xi={ file:f.name, sheets };
      sheets.forEach(sh=>{ if(!sh.rows.length) sh.mode="salta"; else if(sh.mode==="ordine" && _xiPlan(sh).ordini.every(o=>o.dup)) sh.mode="salta"; });
      _xiOpen();
    }catch(err){ console.error(err); notify("File non leggibile: "+(err.message||err),"err"); }
  };
  rd.readAsArrayBuffer(f);
}
function xiSet(i,k,v){ if(!_xi) return; _xi.sheets[i][k]=v; _xiRender(); }

function _xiRowHtml(r, kind){
  const w=kind==="scheda"||kind==="ordine" ? _xiFind(r) : null;
  const badge=(t,c)=>`<span style="font-size:11px;color:${c};white-space:nowrap">· ${t}</span>`;
  const b=[];
  if(r.cat) b.push(badge(ORD_CAT[r.cat]?.label||r.cat, ORD_CAT[r.cat]?.color||"#5AC8FA"));
  else if(kind==="scarta") b.push(badge("prodotto bar senza quantità: non importato","var(--txt4)"));
  else b.push(w?badge("scheda già presente","var(--txt4)"):badge(kind==="ordine"?"nuova scheda alla ricezione":"nuova scheda","#30D158"));
  if(r._daOrdine) b.push(badge("senza quantità → solo scheda"+(r.nota?" ("+h(r.nota)+")":""),"#fb923c"));
  if(!r.tipologia && !r.cat) b.push(badge("tipologia mancante","#fb923c"));
  r.warn.forEach(x=>b.push(badge(h(x),"#fb923c")));
  const det=[r.tipologia, [r.zona,r.regione].filter(Boolean).join(", "), r.nazione, (parseFloat(r.formato)||0.75)!==0.75?r.formato+" L":"", r.prezzoAcq?fmt(r.prezzoAcq):""].filter(Boolean).map(h).join(" · ");
  return `<div style="padding:5px 0;border-bottom:1px solid var(--border);font-size:12px">
    ${kind==="ordine"?`<b style="color:var(--amber)">${r.qty}bt</b> · `:""}<b>${h(r.nome)}</b>${r.annata?` <span style="color:var(--amber)">${h(r.annata)}</span>`:` <span style="color:var(--txt4)">s.a.</span>`} — ${h(r.produttore||"?")}
    <div style="color:var(--txt3)">${det} ${b.join(" ")}</div></div>`;
}
function _xiSheetHtml(sh,i){
  const plan=_xiPlan(sh);
  const nOrd=plan.ordini.reduce((s,o)=>s+o.rows.length,0), bt=plan.ordini.reduce((s,o)=>s+o.rows.reduce((a,r)=>a+r.qty,0),0);
  const imp=plan.ordini.reduce((s,o)=>s+o.rows.reduce((a,r)=>a+r.prezzoAcq*r.qty,0)*(1-(o.sconto||0)/100),0);
  const nNew=plan.schede.filter(r=>!_xiFind(r)).length;
  const missTipo=sh.rows.some(r=>!r.tipologia&&!r.cat);
  const sel=(v,l)=>`<option value="${v}"${sh.mode===v?" selected":""}>${l}</option>`;
  const lbl=t=>`<div style="font-size:11px;color:var(--txt4);margin-bottom:3px">${t}</div>`;
  const fld=(t,inner)=>`<div style="flex:1;min-width:140px">${lbl(t)}${inner}</div>`;
  if(!sh.rows.length) return `<div style="border:1px solid var(--border);padding:10px 12px;margin-bottom:10px;opacity:.6"><b>${h(sh.name)}</b> <span style="font-size:12px;color:var(--txt4)">— ${h(sh.skip||"vuoto")}</span></div>`;
  const dupTxt=plan.ordini.filter(o=>o.dup).map(o=>o.fornitore||"—");
  let riep;
  if(sh.mode==="salta") riep="Non verrà importato";
  else riep=[plan.ordini.length?`${plan.ordini.length} ordin${plan.ordini.length===1?"e":"i"} · ${nOrd} referenze · ${bt}bt · ${fmt(imp)} + IVA${plan.ordini[0]?.sconto?` (sconto ${plan.ordini[0].sconto}%)`:""}`:"",
    plan.schede.length?`${plan.schede.length} schede (${nNew} nuove)`:"", plan.scartate.length?`${plan.scartate.length} ignorate`:""].filter(Boolean).join(" · ");
  const lista=[...plan.ordini.flatMap(o=>o.rows.map(r=>_xiRowHtml(r,"ordine"))), ...plan.schede.map(r=>_xiRowHtml(r,"scheda")), ...plan.scartate.map(r=>_xiRowHtml(r,"scarta"))].join("")
    || sh.rows.map(r=>_xiRowHtml(r,"scheda")).join("");
  return `<div style="border:1px solid var(--border);border-left:2px solid ${sh.mode==="salta"?"var(--border)":sh.mode==="ordine"?"var(--amber)":"#30D158"};padding:10px 12px;margin-bottom:10px">
    <div style="font-size:13px;margin-bottom:8px"><b>${h(sh.name)}</b> <span style="font-size:12px;color:var(--txt3)">· ${sh.rows.length} righe</span></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:8px">
      ${fld("Cosa creare",`<select class="form-input" style="width:100%" onchange="xiSet(${i},'mode',this.value)">${sel("ordine","Ordine fornitore (in attesa)")}${sel("schede","Solo schede vino")}${sel("salta","Non importare")}</select>`)}
      ${sh.mode!=="salta"?fld(sh.mode==="ordine"?"Fornitore":"Distributore (facoltativo)",`<input class="form-input" style="width:100%" list="xi-dl-forn" value="${h(sh.fornitore)}" onchange="xiSet(${i},'fornitore',this.value.trim())">`):""}
      ${sh.mode==="ordine"?fld("Data ordine",`<input type="date" class="form-input" style="width:100%" value="${h(sh.data)}" onchange="xiSet(${i},'data',this.value||today())">`)
        +fld("Sconto %",`<input type="number" step="0.01" min="0" max="100" class="form-input" style="width:100%" value="${h(sh.sconto||"")}" placeholder="${plan.ordini[0]?.sconto||0}" onchange="xiSet(${i},'sconto',this.value)">`):""}
      ${sh.mode!=="salta"&&missTipo?fld("Tipologia per le righe senza",`<select class="form-input" style="width:100%" onchange="xiSet(${i},'tipoDef',this.value)"><option value="">— lascia vuota —</option>${(TIPOLOGIE||[]).map(t=>`<option${sh.tipoDef===t?" selected":""}>${h(t)}</option>`).join("")}</select>`):""}
    </div>
    <div style="font-size:12px;color:var(--txt2)">${riep}</div>
    ${sh.mode==="ordine"&&!sh.fornitore&&sh.rows.some(r=>!r.fornitore)?`<div style="font-size:12px;color:#FF453A;margin-top:4px">${ic("alert")} Indica il fornitore</div>`:""}
    ${sh.privato&&sh.mode==="ordine"?`<div style="font-size:12px;color:#fb923c;margin-top:4px">${ic("alert")} Venditore privato: l'ordine usa l'IVA standard, verificala alla ricezione</div>`:""}
    ${dupTxt.length?`<div style="font-size:12px;color:#fb923c;margin-top:4px">${ic("alert")} Già importato in precedenza (${h(dupTxt.join(", "))}): non verrà duplicato</div>`:""}
    ${sh.mode!=="salta"?`<details style="margin-top:6px"><summary style="cursor:pointer;font-size:12px;color:var(--txt3)">Vedi le referenze come verranno salvate</summary><div style="max-height:300px;overflow:auto;margin-top:4px">${lista}</div></details>`:""}
  </div>`;
}
function _xiBodyHtml(){
  const forn=[...new Set([...(wines||[]).map(w=>w.distributore),...(orders||[]).map(o=>o.fornitore)].filter(Boolean))].sort();
  return `<datalist id="xi-dl-forn">${forn.map(v=>`<option value="${h(v)}">`).join("")}</datalist>
    <div style="font-size:12px;color:var(--txt3);margin-bottom:12px">Ogni foglio è letto come un manifesto. Gli ordini entrano <b>in attesa</b>: giacenze, costi e schede nuove nascono alla ricezione, come per un ordine normale. Le schede già presenti non vengono duplicate (si completano solo i campi vuoti).</div>
    ${_xi.sheets.map(_xiSheetHtml).join("")}`;
}
function _xiOpen(){
  document.getElementById("xi-backdrop")?.remove();
  const bd=document.createElement("div");
  bd.className="modal-backdrop"; bd.id="xi-backdrop";
  bd.style.cssText="position:fixed;inset:0;background:rgba(0,0,0,.6);backdrop-filter:blur(4px);z-index:41;display:flex;align-items:center;justify-content:center;padding:16px";
  bd.innerHTML=`<div class="modal" style="max-width:760px;width:100%;max-height:92vh;display:flex;flex-direction:column" onclick="event.stopPropagation()">
    <div class="modal-header"><h2>${ic("list")} Importa Excel · ${h(_xi.file)}</h2>
      <button style="font-size:18px;color:var(--txt3)" onclick="document.getElementById('xi-backdrop').remove()">✕</button></div>
    <div class="modal-body" id="xi-body" style="overflow:auto">${_xiBodyHtml()}</div>
    <div class="modal-footer">
      <button class="btn-outline" onclick="document.getElementById('xi-backdrop').remove()">Annulla</button>
      <button class="btn-primary" onclick="xiConferma()">${ic("check")} Importa</button>
    </div></div>`;
  bd.addEventListener("click",e=>{ if(e.target===bd) bd.remove(); });
  document.body.appendChild(bd);
}
function _xiRender(){ const el=document.getElementById("xi-body"); if(!el) return; const st=el.scrollTop; el.innerHTML=_xiBodyHtml(); el.scrollTop=st; }

// ── Import ───────────────────────────────────────────────────────────────────
function xiConferma(){
  if(!_xi) return;
  if(typeof _syncGate==="function" && !_syncGate("Importazione Excel")) return;
  const plans=_xi.sheets.map(sh=>({ sh, p:_xiPlan(sh) }));
  const senzaForn=plans.find(({sh,p})=>sh.mode==="ordine" && p.ordini.some(o=>!o.fornitore));
  if(senzaForn){ notify(`Indica il fornitore per «${senzaForn.sh.name}»`,"err"); return; }
  let nOrd=0, nBt=0, nNew=0, nCompl=0, nPres=0, nDup=0;
  const visti=new Set();
  plans.forEach(({sh,p})=>{
    p.ordini.forEach(o=>{
      if(o.dup || (orders||[]).some(x=>x._importId===o.importId)){ nDup++; return; }
      const refs=o.rows.map(r=>{ const w=o.categoria?null:_xiFind(r);
        return { id:uid(), wineId:w?w.id:"", produttore:r.produttore, nomeVino:r.nome, vitigni:r.vitigni, annata:r.annata,
          tipologia:r.tipologia||(o.categoria?"":"Rosso"), formato:parseFloat(r.formato)||0.75, regione:r.regione, zona:r.zona,
          nazione:r.nazione||(o.categoria?"":"Italia"), prezzoAcq:r.prezzoAcq, iva:r.iva||22, prezzoCarta:r.prezzoCarta||0,
          qty:r.qty, scontoRef:0, ...(o.categoria?{eta:"",gradazione:""}:{}) }; });
      orders.push({ id:uid(), categoria:o.categoria, fornitore:o.fornitore, dataOrdine:sh.data||today(), note:o.note,
        sconto:o.sconto||0, referenze:refs, stato:"attesa", _importId:o.importId, _importFrom:"excel:"+_xi.file });
      nOrd++; nBt+=refs.reduce((s,r)=>s+r.qty,0);
    });
    p.schede.forEach(r=>{
      const k=_xiWKey(r.produttore,r.nome,r.annata,r.formato); if(visti.has(k)) return; visti.add(k);
      const line={ nome:r.nome, produttore:r.produttore, distributore:r.distributore||"", annata:r.annata, vitigni:r.vitigni,
        tipologia:r.tipologia, formato:r.formato, regione:r.regione, nazione:r.nazione, zona:r.zona,
        prezzoAcq:r.prezzoAcq, iva:r.iva, prezzoCarta:r.prezzoCarta, prezzoCalice:0 };
      const w=_xiFind(r);
      if(w){ const prima=JSON.stringify(w), dopo=_tfArricchisci(w,line);
        if(JSON.stringify(dopo)!==prima){ wines=wines.map(x=>x.id===w.id?dopo:x); nCompl++; } else nPres++; return; }
      const nw=_tfSchedaCreate(line); nw.tipologia=r.tipologia||"";   // vuota se non indicata: niente "Rosso" d'ufficio
      wines=[...wines,nw]; nNew++;
    });
  });
  if(!nOrd && !nNew && !nCompl){ notify(nDup?"Niente di nuovo: ordini già importati":`Nessuna novità${nPres?`: ${nPres} schede già presenti`:""}`,"err"); return; }
  scheduleSave(); try{ clearTimeout(saveTimer); _flushSave(); }catch{}
  document.getElementById("xi-backdrop")?.remove(); _xi=null;
  notify([nOrd?`${nOrd} ordin${nOrd===1?"e":"i"} in attesa (${nBt}bt)`:"", nNew?`${nNew} schede create`:"", nCompl?`${nCompl} completate`:"",
    nPres?`${nPres} già presenti`:"", nDup?`${nDup} ordini già importati saltati`:""].filter(Boolean).join(" · "));
  if(nOrd && typeof go==="function") go("ordini"); else render();
}
