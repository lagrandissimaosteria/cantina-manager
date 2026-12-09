// ─── CARTA BREVE COMPONIBILE ──────────────────────────────────────────────────
// Riquadro in Impostazioni per comporre la "Carta breve" della carta online.
// Un vino entra in carta breve se:
//   · e' scelto a mano (campo cartaBreve, lo stesso dell'interruttore nella
//     scheda vino), oppure
//   · rispetta TUTTE le regole attive: prezzo carta da/a, giacenza minima e
//     gli elenchi zone, produttori, nazioni, tipologie (in ogni elenco basta un valore).
// Le regole stanno in cm_carta.regole (riga pubblica della carta): la carta
// online le applica da sola con prezzi e giacenze sempre aggiornati.
// In carta compaiono comunque solo i vini con bottiglie in cantina.
// Senza scelte ne' regole, la carta breve torna al tetto di prezzo.
(function(){
"use strict";

var sug={}, attivo={}; // suggerimenti delle caselle a tendina, per tipo
var regole=null, regoleSalvate="{}", caricamento=false, erroreRegole="";

function esc(s){ return String(s==null?"":s).replace(/[&<>"']/g,function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]; }); }
function elenco(){ return (typeof wines!=="undefined"&&Array.isArray(wines))?wines:[]; }
function txt(a,b){ return String(a||"").localeCompare(String(b||""),"it",{sensitivity:"base"}); }
function num(v){ var n=parseFloat(String(v==null?"":v).replace(",",".")); return isFinite(n)?n:0; }
function norm(s){ return String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim(); }
var ORDINE_TIPI=["Champagne","Metodo Classico","Metodo Classico Rosato","Rifermentato","Col Fondo","Ancestrale","Bianco","Macerato","Orange","Rosato","Rosso","Passito","Dolce","Liquoroso"];
function rangoTipo(t){ var i=ORDINE_TIPI.indexOf(t||""); return i<0?ORDINE_TIPI.length:i; }
function dbUser(){ try{ if(typeof _effectiveDbUser==="function") return _effectiveDbUser(); }catch(e){} return (window.CM_CONFIG&&window.CM_CONFIG.dbUser)||"default"; }

// ── Regole: stessa logica della carta online (carta.js) ─────────────────────
// Elenchi delle regole: dentro un elenco basta un valore, tra elenchi valgono tutti.
var LISTE=[
{k:"zone",tipo:"zona",label:"Zone",nota:"regioni o zone",segnaposto:"Scrivi una regione o una zona…",valori:function(w){ return [w.regione,w.zona]; }},
{k:"produttori",tipo:"produttore",label:"Produttori",nota:"",segnaposto:"Scrivi un produttore…",valori:function(w){ return [w.produttore]; }},
{k:"nazioni",tipo:"nazione",label:"Nazioni",nota:"",segnaposto:"Scrivi una nazione…",valori:function(w){ return [w.nazione]; }},
{k:"tipologie",tipo:"tipologia",label:"Tipologie",nota:"",segnaposto:"Scrivi una tipologia (Rosso, Champagne…)…",valori:function(w){ return [w.tipologia]; }}
];
function lista(tipo){ for(var i=0;i<LISTE.length;i++) if(LISTE[i].tipo===tipo) return LISTE[i]; return null; }
function pulisci(r){
r=r||{};
var o={prezzoMin:num(r.prezzoMin)||null, prezzoMax:num(r.prezzoMax)||null, giacenzaMin:Math.round(num(r.giacenzaMin))||null};
LISTE.forEach(function(L){ o[L.k]=Array.isArray(r[L.k])?r[L.k].filter(function(x){ return String(x||"").trim(); }):[]; });
return o;
}
function attive(r){
if(!r) return false;
if(r.prezzoMin>0||r.prezzoMax>0||r.giacenzaMin>0) return true;
return LISTE.some(function(L){ return r[L.k]&&r[L.k].length>0; });
}
// d = {prezzo, giac, valori:{zone:[...], produttori:[...], nazioni:[...], tipologie:[...]}}
function rispetta(r,d){
if(!attive(r)) return false;
if(r.prezzoMin>0&&!(d.prezzo>=r.prezzoMin)) return false;
if(r.prezzoMax>0&&!(d.prezzo>0&&d.prezzo<=r.prezzoMax)) return false;
if(r.giacenzaMin>0&&!(d.giac>=r.giacenzaMin)) return false;
for(var i=0;i<LISTE.length;i++){
var k=LISTE[i].k, scelti=r[k];
if(!scelti||!scelti.length) continue;
var ok=scelti.map(norm), vals=(d.valori&&d.valori[k])||[];
if(!vals.some(function(v){ return v&&ok.indexOf(norm(v))>-1; })) return false;
}
return true;
}
function valoriVino(w){ var o={}; LISTE.forEach(function(L){ o[L.k]=L.valori(w); }); return o; }
function daRegola(w){ return !!regole&&rispetta(regole,{prezzo:num(w.prezzoCarta),giac:num(w.giacenza),valori:valoriVino(w)}); }

function caricaRegole(){
if(caricamento||regole) return;
if(typeof _sb==="undefined"||!_sb){ regole=pulisci({}); return; }
caricamento=true;
_sb.from("cm_carta").select("regole").eq("user_id",dbUser()).then(function(r){
caricamento=false;
if(r.error){ erroreRegole="Regole non leggibili: "+r.error.message; regole=pulisci({}); }
else { regole=pulisci(r.data&&r.data[0]&&r.data[0].regole); regoleSalvate=JSON.stringify(regole); }
ridisegnaRegole(); disegna();
},function(e){ caricamento=false; erroreRegole="Regole non leggibili"; regole=pulisci({}); ridisegnaRegole(); });
}

function conteggio(){
var n=0, auto=0, inCarta=0;
elenco().forEach(function(w){
var a=daRegola(w), s=!!w.cartaBreve;
if(s) n++; else if(a) auto++;
if((s||a)&&num(w.giacenza)>0) inCarta++;
});
return {scelte:n, auto:auto, visibili:inCarta};
}
function aggiornaConteggio(){
var el=document.getElementById("cb-conta"); if(!el) return;
var c=conteggio();
if(!c.scelte&&!c.auto&&!attive(regole)){ el.textContent="Nessuna scelta: la carta breve usa il tetto di prezzo"; return; }
el.textContent=c.scelte+" scelt"+(c.scelte===1?"a":"e")+" a mano · "+c.auto+" dalle regole · "+c.visibili+" con bottiglie, quindi in carta";
}

// ── Caselle con tendina (scrivi e scegli) ────────────────────────────────────
function haParole(testo,q){
var p=norm(q).split(/\s+/).filter(Boolean); if(!p.length) return false;
var h=norm(testo); return p.every(function(x){ return h.indexOf(x)>-1; });
}
function etichettaVino(w){
var p=num(w.prezzoCarta), g=num(w.giacenza);
return "<span style='font-size:10px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--txt3)'>"+esc(w.produttore||"")+"</span> "
+esc(w.nome||"")+(w.annata?" <span style='color:var(--txt4)'>"+esc(w.annata)+"</span>":"")
+"<span style='float:right;padding-left:12px;font-size:11px;color:var(--txt4)'>"+(p>0?"€ "+esc(String(p).replace(".",",")):"senza prezzo")+" · "+g+" bt</span>";
}
function tendinaHtml(tipo){
var L=sug[tipo]||[];
if(!L.length) return "";
return L.map(function(x,i){
var on=i===attivo[tipo];
var testo=tipo==="vino"?etichettaVino(x):esc(x);
return "<div role='option' data-i='"+i+"' onmousedown='event.preventDefault();cbPrendi(\""+tipo+"\","+i+")' "
+"style='padding:8px 12px;font-size:13px;cursor:pointer;color:var(--txt2);border-top:1px solid var(--border);background:"+(on?"var(--bg3)":"transparent")+"'>"+testo+"</div>";
}).join("");
}
function mostraTendina(tipo){
var box=document.getElementById("cb-sug-"+tipo); if(!box) return;
var h=tendinaHtml(tipo);
box.innerHTML=h; box.style.display=h?"block":"none";
}
function suggerisci(tipo,q){
q=String(q||"");
var L=lista(tipo);
if(L){
var gia={}; (regole&&regole[L.k]||[]).forEach(function(z){ gia[norm(z)]=1; });
sug[tipo]=norm(q)?disponibili(L).filter(function(z){ return !gia[norm(z)]&&haParole(z,q); }).slice(0,8):[];
}else{
sug.vino=norm(q)?elenco().filter(function(w){
return !w.cartaBreve&&haParole([w.nome,w.produttore,w.annata,w.regione,w.zona,w.tipologia,w.sku].join(" "),q);
}).sort(function(a,b){ return txt(a.produttore,b.produttore)||txt(a.nome,b.nome)||txt(a.annata,b.annata); }).slice(0,8):[];
}
attivo[tipo]=(sug[tipo]||[]).length?0:-1;
mostraTendina(tipo);
}
window.cbDigita=function(tipo,q){ suggerisci(tipo,q); };
window.cbTasto=function(tipo,e){
var n=(sug[tipo]||[]).length;
if(e.key==="ArrowDown"&&n){ e.preventDefault(); attivo[tipo]=(attivo[tipo]+1)%n; mostraTendina(tipo); }
else if(e.key==="ArrowUp"&&n){ e.preventDefault(); attivo[tipo]=(attivo[tipo]-1+n)%n; mostraTendina(tipo); }
else if(e.key==="Enter"){ e.preventDefault(); if(n) cbPrendi(tipo,attivo[tipo]<0?0:attivo[tipo]); }
else if(e.key==="Escape"){ sug[tipo]=[]; mostraTendina(tipo); }
};
window.cbChiudiTendina=function(tipo){ setTimeout(function(){ sug[tipo]=[]; mostraTendina(tipo); },150); };
window.cbPrendi=function(tipo,i){
var x=(sug[tipo]||[])[i]; if(x==null) return;
var inp=document.getElementById("cb-in-"+tipo);
var L=lista(tipo);
if(L){ if(regole){ regole[L.k].push(x); ridisegnaRegole(); disegna(); } }
else window.cbScegli(x.id,true);
sug[tipo]=[]; attivo[tipo]=-1;
inp=document.getElementById("cb-in-"+tipo);
if(inp){ inp.value=""; inp.focus(); }
mostraTendina(tipo);
};
function casella(tipo,segnaposto){
return "<div style='position:relative;max-width:460px'>"
+"<input id='cb-in-"+tipo+"' class='form-input' autocomplete='off' spellcheck='false' role='combobox' aria-autocomplete='list' placeholder='"+esc(segnaposto)+"'"
+" oninput='cbDigita(\""+tipo+"\",this.value)' onfocus='cbDigita(\""+tipo+"\",this.value)' onkeydown='cbTasto(\""+tipo+"\",event)' onblur='cbChiudiTendina(\""+tipo+"\")'>"
+"<div id='cb-sug-"+tipo+"' role='listbox' style='display:none;position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:50;max-height:300px;overflow-y:auto;"
+"background:var(--bg2);border:1px solid var(--border2);border-radius:10px;box-shadow:0 10px 28px rgba(0,0,0,.25)'></div>"
+"</div>";
}
function etichetta(testo,azione,titolo){
return "<span style='display:inline-flex;align-items:center;gap:4px;padding:3px 4px 3px 10px;border-radius:999px;border:1px solid var(--border2);font-size:12px;color:var(--txt2)'>"+testo
+"<button type='button' onclick='"+azione+"' title='"+esc(titolo)+"' aria-label='"+esc(titolo)+"' style='width:20px;height:20px;border:0;border-radius:50%;background:transparent;color:var(--txt4);cursor:pointer;font-size:14px;line-height:1'>×</button></span>";
}

// ── Vini in carta breve: scelti a mano + presi dalle regole ──────────────────
function ordina(L){ return L.slice().sort(function(a,b){ return (rangoTipo(a.tipologia)-rangoTipo(b.tipologia))||txt(a.produttore,b.produttore)||txt(a.nome,b.nome)||txt(a.annata,b.annata); }); }
function sceltiHtml(){
var man=ordina(elenco().filter(function(w){ return w.cartaBreve; }));
var auto=ordina(elenco().filter(function(w){ return !w.cartaBreve&&daRegola(w); }));
var h="";
if(man.length){
h+="<div style='margin-top:10px'>"+man.map(function(w){
return "<div style='display:flex;align-items:center;gap:8px;padding:6px 0;border-top:1px solid var(--border);font-size:13px;color:var(--txt2)'>"
+"<span style='flex:1;min-width:0'>"+etichettaVino(w)+"</span>"
+"<button type='button' data-id='"+esc(w.id)+"' onclick='cbScegli(this.getAttribute(\"data-id\"),false)' title='Togli dalla carta breve' aria-label='Togli dalla carta breve' style='flex-shrink:0;width:26px;height:26px;border:0;border-radius:50%;background:transparent;color:var(--txt4);cursor:pointer;font-size:16px;line-height:1'>×</button></div>";
}).join("")+"</div>";
}else h+="<div style='margin-top:8px;font-size:12px;color:var(--txt4)'>Nessun vino scelto a mano.</div>";
if(auto.length){
h+="<details style='margin-top:12px'><summary style='cursor:pointer;font-size:12px;color:var(--txt3)'>Presi dalle regole: "+auto.length+"</summary>"
+"<div style='margin-top:6px'>"+auto.map(function(w){ return "<div style='padding:5px 0;border-top:1px solid var(--border);font-size:12px;color:var(--txt3)'>"+etichettaVino(w)+"</div>"; }).join("")+"</div></details>";
}
return h;
}
function disegna(){
var box=document.getElementById("cb-scelti"); if(box) box.innerHTML=sceltiHtml();
aggiornaConteggio();
}

// ── Pannello regole ──────────────────────────────────────────────────────────
function disponibili(L){
var m={};
elenco().forEach(function(w){
L.valori(w).forEach(function(z){ z=String(z||"").trim(); if(z&&!m[norm(z)]) m[norm(z)]=z; });
});
return Object.keys(m).map(function(k){ return m[k]; }).sort(txt);
}
function statoRegoleHtml(){
var cambiate=JSON.stringify(regole)!==regoleSalvate;
return "<div style='display:flex;gap:10px;align-items:center;margin-top:14px;flex-wrap:wrap'>"
+"<button class='btn-primary btn-sm' type='button' onclick='cbSalvaRegole()'"+(cambiate?"":" disabled style='opacity:.5'")+">Salva regole</button>"
+(attive(regole)?"<button class='btn-outline btn-sm' type='button' onclick='cbAzzeraRegole()'>Togli tutte le regole</button>":"")
+"<span style='font-size:12px;color:var(--txt4)'>"+(cambiate?"Modifiche non ancora salvate: l'elenco sotto mostra già l'anteprima":(attive(regole)?"Regole attive sulla carta online":"Nessuna regola attiva"))+"</span>"
+"</div>";
}
function regoleHtml(){
if(!regole) return "<div style='font-size:12px;color:var(--txt4);padding:8px 0'>Carico le regole…</div>";
var campo="class='form-input' type='number' inputmode='decimal' min='0' style='width:110px'";
return (erroreRegole?"<div style='font-size:12px;color:var(--red);margin-bottom:8px'>"+esc(erroreRegole)+"</div>":"")
+"<div style='display:flex;gap:16px;flex-wrap:wrap;align-items:flex-end'>"
+"<div><label class='form-label'>Prezzo carta da €</label><input "+campo+" value='"+(regole.prezzoMin||"")+"' placeholder='—' oninput='cbRegola(\"prezzoMin\",this.value)'></div>"
+"<div><label class='form-label'>Prezzo carta fino a €</label><input "+campo+" value='"+(regole.prezzoMax||"")+"' placeholder='—' oninput='cbRegola(\"prezzoMax\",this.value)'></div>"
+"<div><label class='form-label'>Giacenza almeno (bt)</label><input "+campo+" inputmode='numeric' value='"+(regole.giacenzaMin||"")+"' placeholder='—' oninput='cbRegola(\"giacenzaMin\",this.value)'></div>"
+"</div>"
+"<div style='display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:4px 20px'>"
+LISTE.map(function(L){
return "<div><label class='form-label' style='margin-top:12px'>"+esc(L.label)+(L.nota?" <span style='color:var(--txt4);font-size:11px;text-transform:none;letter-spacing:0'>— "+esc(L.nota)+"</span>":"")+"</label>"
+casella(L.tipo,L.segnaposto)
+(regole[L.k].length?"<div style='display:flex;flex-wrap:wrap;gap:6px;margin-top:8px'>"+regole[L.k].map(function(z,i){ return etichetta(esc(z),"cbTogli(\""+L.k+"\","+i+")","Togli "+z); }).join("")+"</div>":"")
+"</div>";
}).join("")
+"</div>"
+"<div style='font-size:11px;color:var(--txt4);margin-top:10px'>In ogni voce basta che il vino corrisponda a uno dei valori; tra voci diverse devono valere tutte.</div>"
+"<div id='cb-stato'>"+statoRegoleHtml()+"</div>";
}
function ridisegnaRegole(){
var el=document.getElementById("cb-regole"); if(el) el.innerHTML=regoleHtml();
aggiornaConteggio();
}
function ridisegnaStato(){
var el=document.getElementById("cb-stato"); if(el) el.innerHTML=statoRegoleHtml();
}

window.cbScegli=function(id,on){
var trovato=false;
wines=wines.map(function(x){ if(x.id===id){ trovato=true; return Object.assign({},x,{cartaBreve:!!on}); } return x; });
if(!trovato) return;
if(typeof scheduleSave==="function") scheduleSave();
disegna();
};
window.cbRegola=function(campo,v){
if(!regole) return;
var n=num(v); regole[campo]=n>0?(campo==="giacenzaMin"?Math.round(n):n):null;
disegna(); ridisegnaStato(); // i campi restano com'erano: non si perde il cursore
};
window.cbTogli=function(k,i){
if(!regole||!regole[k]) return;
regole[k].splice(i,1);
ridisegnaRegole(); disegna();
};
window.cbAzzeraRegole=function(){
regole=pulisci({}); ridisegnaRegole(); disegna();
};
window.cbSalvaRegole=function(){
if(!regole) return;
if(typeof _sb==="undefined"||!_sb){ if(typeof notify==="function") notify("Database non collegato: regole non salvate","err"); return; }
if(regole.prezzoMin>0&&regole.prezzoMax>0&&regole.prezzoMin>regole.prezzoMax){ if(typeof notify==="function") notify("Il prezzo minimo è più alto del massimo","err"); return; }
var da=pulisci(regole);
_sb.from("cm_carta").update({regole:da}).eq("user_id",dbUser()).select("regole").then(function(r){
if(r.error||!r.data||!r.data.length){
if(typeof notify==="function") notify("Regole non salvate"+(r.error?": "+r.error.message:" (riga carta assente)"),"err");
return;
}
regole=pulisci(r.data[0].regole); regoleSalvate=JSON.stringify(regole); erroreRegole="";
ridisegnaRegole(); disegna();
if(typeof notify==="function") notify(attive(regole)?"Regole della carta breve salvate":"Regole della carta breve tolte");
},function(e){ if(typeof notify==="function") notify("Regole non salvate","err"); });
};

function riquadro(){
caricaRegole();
return "<div class='card' id='cb-card' style='margin-bottom:20px'>"
+"<div class='section-label'><span>Carta breve</span></div>"
+"<p style='font-size:12px;color:var(--txt3);margin-bottom:12px;line-height:1.5'>Un vino entra nella <b>Carta breve</b> della carta online se lo aggiungi qui sotto (o dalla sua scheda) <b>oppure</b> se rispetta tutte le regole. "
+"In carta compaiono solo i vini con bottiglie in cantina. Senza scelte né regole, la carta breve mostra come prima le bottiglie fino al tetto di prezzo.</p>"
+"<div style='font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--txt4);margin-bottom:8px'>Regole</div>"
+"<div id='cb-regole' style='padding-bottom:16px;margin-bottom:14px;border-bottom:1px solid var(--border)'>"+regoleHtml()+"</div>"
+"<div style='display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:8px'>"
+"<span style='font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--txt4)'>Vini in carta breve</span>"
+"<span id='cb-conta' style='margin-left:auto;font-size:12px;color:var(--txt3)'></span></div>"
+casella("vino","Aggiungi un vino: scrivi nome, produttore o annata…")
+"<div id='cb-scelti'>"+sceltiHtml()+"</div>"
+"</div>";
}

var orig=window.renderImpostazioni;
if(typeof orig==="function"){
window.renderImpostazioni=function(){
var html=orig.apply(this,arguments);
setTimeout(aggiornaConteggio,0);
return riquadro()+html;
};
}
window._cbRispetta=rispetta; // test da console
})();
