'use strict';
const $=id=>document.getElementById(id);
const state={start:{name:'',lat:null,lon:null},stops:[],suggestions:[],startSuggestions:[]};
const setStatus=s=>$('status').textContent=s;
const escapeHtml=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function displayParts(full){
  const text=String(full||'').trim();
  const parts=text.split(',').map(s=>s.trim()).filter(Boolean);
  if(parts.length<2)return {title:text||'Unbenannter Stopp',address:''};
  // Der gespeicherte Originaltext bleibt vollständig erhalten.
  // Photon liefert häufig zuerst den Geschäfts- oder Ortsnamen.
  return {title:parts[0],address:parts.slice(1).join(', ')};
}
let routeInfo=null;
const fmtKm=m=>{const k=m/1000;return k.toLocaleString('de-DE',{maximumFractionDigits:k<10?1:0})+' km'};
const fmtDur=s=>{const m=Math.max(1,Math.round(s/60));const h=Math.floor(m/60);return h?h+' h '+String(m%60).padStart(2,'0')+' min':m+' min'};
function renderResult(){const r=$('result');if(!routeInfo||!state.stops.length){r.hidden=true;r.replaceChildren();return}const back=routeInfo.legs.length>state.stops.length?routeInfo.legs.at(-1):null;r.hidden=false;r.replaceChildren();const a=document.createElement('div');a.className='result-main';a.textContent='✅ '+fmtKm(routeInfo.distance)+' · ca. '+fmtDur(routeInfo.duration);const b=document.createElement('div');b.className='result-sub';b.textContent='Route optimiert'+(back?' · Rückfahrt zum Start '+fmtKm(back.distance)+' / '+fmtDur(back.duration):'')+' · Autoprofil, ohne Verkehr';r.append(a,b)}
function render(keep){
  if(!keep)routeInfo=null;
  invalidateMapRoute();renderResult();
  const root=$('stops');root.replaceChildren();$('count').textContent=state.stops.length;
  state.stops.forEach((s,i)=>{
    const item=document.createElement('div');item.className='stop'+(s.done?' done':'');item.draggable=true;item.dataset.index=i;
    const drag=document.createElement('span');drag.className='drag';drag.textContent='⠿';drag.title='Zum Verschieben ziehen';drag.setAttribute('aria-hidden','true');
    const done=document.createElement('input');done.type='checkbox';done.checked=!!s.done;done.title='Erledigt';done.setAttribute('aria-label','Stopp '+(i+1)+' erledigt');done.addEventListener('change',()=>{s.done=done.checked;render(true)});
    const name=document.createElement('div');name.className='stop-info';
    const parts=displayParts(s.name);
    const title=document.createElement('strong');title.className='stop-title';title.textContent=(i+1)+'. '+parts.title;
    const address=document.createElement('span');address.className='stop-address';address.textContent=parts.address;
    name.append(title,address);const lg=routeInfo?.legs?.[i];if(lg){const l=document.createElement('span');l.className='stop-leg';l.textContent='🚗 '+fmtKm(lg.distance)+' · '+fmtDur(lg.duration)+(i?' ab Stopp '+i:' ab Start');name.append(l)}name.title=s.name;
    const up=document.createElement('button');up.textContent='↑';up.title='Nach oben';up.setAttribute('aria-label','Stopp nach oben');up.disabled=i===0;up.onclick=()=>move(i,i-1);
    const down=document.createElement('button');down.textContent='↓';down.title='Nach unten';down.setAttribute('aria-label','Stopp nach unten');down.disabled=i===state.stops.length-1;down.onclick=()=>move(i,i+1);
    const del=document.createElement('button');del.className='delete';del.textContent='✕';del.title='Entfernen';del.setAttribute('aria-label','Stopp entfernen');del.onclick=()=>{state.stops.splice(i,1);render()};
    const controls=document.createElement('div');controls.className='stop-controls';controls.append(up,down,del);
    item.append(drag,done,name,controls);
    item.addEventListener('dragstart',e=>{e.dataTransfer.setData('text/plain',String(i));item.classList.add('dragging')});
    item.addEventListener('dragend',()=>item.classList.remove('dragging'));
    item.addEventListener('dragover',e=>e.preventDefault());
    item.addEventListener('drop',e=>{e.preventDefault();const from=Number(e.dataTransfer.getData('text/plain'));if(Number.isInteger(from))move(from,i)});
    root.append(item);
  });
}
function move(a,b){if(a===b||a<0||b<0||a>=state.stops.length||b>=state.stops.length)return;state.stops.splice(b,0,state.stops.splice(a,1)[0]);render()}
function addStop(name,lat=null,lon=null){name=name.trim();if(!name)return;state.stops.push({name,lat,lon,done:false});$('search').value='';$('suggestions').replaceChildren();render()}
function label(f){const p=f.properties||{};return [p.name,p.street,p.housenumber,p.postcode,p.city,p.state,p.country].filter(Boolean).filter((x,i,a)=>a.indexOf(x)===i).join(', ')}
// Version 5: Suche am Startpunkt, sonst am bereits erlaubten GPS-Standort.
function validCoords(p){return p&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)}
function distanceKm(a,b){const rad=x=>x*Math.PI/180;const dl=rad(b.lat-a.lat),dn=rad(b.lon-a.lon);const h=Math.sin(dl/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dn/2)**2;return 12742*Math.asin(Math.min(1,Math.sqrt(h)))}
// Namen und Ortsangaben zuerst, Luftlinie nur bei gleicher Relevanz.
function searchWords(s){return String(s||'').toLowerCase().replace(/ß/g,'ss').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\b(?:hbf|bhf|hauptbahnhof)\b/g,'bahnhof').replace(/\b(?:parkhaus|tiefgarage)\b/g,'parking').replace(/[^a-z0-9]+/g,' ').trim().split(/ +/).filter(Boolean)}
// V10: begrenzte Damerau-Levenshtein-Distanz (auch Buchstabendreher).
function editDistance(a,b){const d=Array.from({length:a.length+1},(_,i)=>[i]);for(let j=0;j<=b.length;j++)d[0][j]=j;for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++){d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]===b[j-1]?0:1));if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])d[i][j]=Math.min(d[i][j],d[i-2][j-2]+1)}return d[a.length][b.length]}
function wordQuality(w,t){if(w===t)return 4;if(w.length>=3&&t.startsWith(w))return 3;if(w.length<5||t.length<4||/\d/.test(w+t)||['parking','bahnhof'].includes(w))return 0;const max=w.length>=7?2:1;return Math.abs(w.length-t.length)<=max&&editDistance(w,t)<=max?1:0}
function relevance(q,p){const words=searchWords(q),primary=searchWords([p.name,p.street,p.housenumber].filter(Boolean).join(' ')),all=searchWords([p.name,p.street,p.housenumber,p.city,p.town,p.village,p.district,p.locality,p.county,p.state,p.country,p.postcode,p.aliases].filter(Boolean).join(' '));if(p.osm_key==='railway'&&p.osm_value==='station')all.push('bahnhof');if(p.osm_value==='parking')all.push('parking');let score=0;for(const w of words){const quality=Math.max(0,...all.map(t=>wordQuality(w,t)));if(!quality)return -1;score+=quality*100+Math.max(0,...primary.map(t=>wordQuality(w,t)))}return score}
// Photon kann bei Tippfehlern leer bleiben: gezielt kürzere Suchpräfixe probieren.
function fuzzyVariants(q){const tokens=q.trim().split(/\s+/);const eligible=tokens.map((w,i)=>({w,i})).filter(({w})=>/^[\p{L}]{5,}$/u.test(w)&&!['parking','parkhaus','tiefgarage','bahnhof','hauptbahnhof'].includes(w.toLowerCase())).sort((a,b)=>b.w.length-a.w.length);const out=[];for(const {w,i} of eligible.slice(0,2)){for(const n of [Math.max(3,Math.floor(w.length*.65)),3]){const parts=[...tokens];parts[i]=w.slice(0,n);out.push(parts.join(' '));if(tokens.length>1)out.push(parts[i])}}return [...new Set(out)].filter(t=>t!==q).slice(0,6)}
function searchVariants(q){const expanded=q.replace(/\b(?:hbf|bhf)\b/gi,'Bahnhof');const alternate=expanded.replace(/\b(?:Parkhaus|Tiefgarage)\b/gi,m=>m.toLowerCase()==='parkhaus'?'Tiefgarage':'Parkhaus');const shorter=expanded.replace(/\b(?:Parkhaus|Tiefgarage)\b/gi,'').trim();return [...new Set([expanded,alternate,q,shorter].filter(Boolean))]}
function rankMatches(found,limit=6){const seen=new Set();return found.sort((a,b)=>(Math.floor(b.score/100)-Math.floor(a.score/100))||((a.distanceKm??0)-(b.distanceKm??0))||(b.score-a.score)).filter(x=>{const k=x.name.toLowerCase();if(seen.has(k))return false;seen.add(k);return true}).slice(0,Math.min(limit,6))}
function candidate(q,p,xy,origin){const score=relevance(q,p);if(score<0||!Array.isArray(xy))return null;const x={name:label({properties:p}),lon:Number(xy[0]),lat:Number(xy[1]),score,approximate:searchWords(q).some(w=>!searchWords(Object.values(p).filter(v=>typeof v==='string').join(' ')).some(t=>wordQuality(w,t)>=3)&&!['parking','bahnhof'].includes(w))};if(!validCoords(x)||!x.name)return null;if(validCoords(origin))x.distanceKm=distanceKm(origin,x);return x}
let photonBadUntil=0;// Zeitpunkt, bis zu dem Photon als gestört gilt (dann direkt Nominatim nutzen)
async function lookup(q,origin=null,limit=6,fast=false){
  if(!fast&&Date.now()<photonBadUntil&&q.trim().length>=4){try{const more=await extraLookup(q,origin,true);if(more.length)return rankMatches(more,limit)}catch{}}
  const found=[];let success=false;
  async function fetchMatches(term,bias,box){const u=new URL('https://photon.komoot.io/api/');if(box)u.searchParams.set('bbox',box.map(n=>n.toFixed(5)).join(','));u.searchParams.set('q',term);u.searchParams.set('lang','de');u.searchParams.set('limit','30');if(bias&&validCoords(origin)){u.searchParams.set('lat',String(origin.lat));u.searchParams.set('lon',String(origin.lon))}const r=await fetch(u,{signal:AbortSignal.timeout(6000)});if(!r.ok)throw Error(r.status===429?'Adressdienst überlastet (zu viele Anfragen) – bitte kurz warten':'Adressdienst nicht erreichbar (HTTP '+r.status+')');const j=await r.json();success=true;for(const f of j.features||[]){const x=candidate(q,f.properties||{},f.geometry?.coordinates,origin);if(x)found.push(x)}}
  const variants=fast?[searchVariants(q)[0]]:searchVariants(q),specific=searchWords(q).length>1;
  // Umkreissuche: erst nahe Treffer (ca. 17 km), dann schrittweise weiter – so stehen die nächsten Geschäfte zuerst.
  // Antwortet der Adressdienst nicht (Zeitüberschreitung/Fehler), werden weitere Versuche übersprungen,
  // damit die Vorschlagsliste (mit „Weitere Treffer suchen“) sofort erscheint statt erst nach Minuten.
  let down=false,lastErr=null;const tf=async(...a)=>{if(down)return;try{await fetchMatches(...a)}catch(e){down=true;lastErr=e}};
  let nearby=false;const need=specific?1:4;
  if(!fast&&validCoords(origin)){for(const d of [0.15,0.5,1.5]){await tf(variants[0],true,[origin.lon-d*1.6,origin.lat-d,origin.lon+d*1.6,origin.lat+d]);if(down)break;if(found.length>=need){nearby=true;break}}}
  if(!nearby)for(const term of variants){await tf(term,!specific);if(found.some(x=>x.score>=searchWords(q).length*400)&&!/\b(?:Parkhaus|Tiefgarage)\b/i.test(q))break}
  if(!fast&&!nearby&&validCoords(origin)&&specific){await tf(variants[0],true)}
  if(!fast&&!nearby&&!found.some(x=>x.score>=searchWords(q).length*300)){for(const term of fuzzyVariants(q)){await tf(term,true);if(found.length)break}}
  if(!success){
    // Photon antwortet nicht: als Ersatz die Nominatim-Suche (nahe am Standort) nutzen, höchstens im Sekundentakt.
    photonBadUntil=Date.now()+60000;
    if(!fast&&q.trim().length>=4){try{const more=await extraLookup(q,origin,true);if(more.length)return rankMatches(more,limit)}catch{}}
    const why=lastErr?(lastErr.name==='TimeoutError'?'Zeitüberschreitung':lastErr.name==='TypeError'?'Netzwerkfehler oder blockiert':lastErr.message):'unbekannt';
    throw Error('Adressdienst (Photon) antwortet nicht ('+why+'). Bitte „Weitere Treffer suchen“ nutzen oder in einer Minute erneut versuchen.')}
  return rankMatches(found,limit);
}
// Nominatim ausschließlich nach ausdrücklichem Klick, niemals als Autocomplete.
let extraPending=false,lastExtra=0;const extraCache=new Map();
async function extraLookup(q,origin,wait=false){
  const key=q.trim().toLowerCase()+(validCoords(origin)?'|'+origin.lat.toFixed(1)+','+origin.lon.toFixed(1):'');let rows=extraCache.get(key);
  if(!rows){if(extraPending)throw Error('Bitte kurz warten und erneut suchen.');if(wait){const d=1100-(Date.now()-lastExtra);if(d>0)await sleep(d)}else if(Date.now()-lastExtra<1100)throw Error('Bitte kurz warten und erneut suchen.');extraPending=true;lastExtra=Date.now();try{const u=new URL('https://nominatim.openstreetmap.org/search');u.searchParams.set('q',q);u.searchParams.set('format','jsonv2');u.searchParams.set('addressdetails','1');u.searchParams.set('namedetails','1');u.searchParams.set('accept-language','de');u.searchParams.set('limit','20');const get=async url=>{const r=await fetch(url,{signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Zusatzsuche derzeit nicht erreichbar (HTTP '+r.status+')');const j=await r.json();if(!Array.isArray(j))throw Error('Ungültige Antwort der Zusatzsuche');return j};
    // Zuerst nur im Umkreis des Standorts (ca. 45 km) suchen, erst danach weiträumig – so stehen nahe Treffer vorn.
    rows=[];if(validCoords(origin)){
      // Nominatim sortiert nach Wichtigkeit, nicht nach Entfernung: deshalb kleine Ringe (ca. 9 km, 28 km, 78 km), damit die nächsten Treffer nicht von weit entfernten verdrängt werden.
      let first=true;for(const d of[0.08,0.25,0.7]){if(!first)await sleep(1100);first=false;const nu=new URL(u);nu.searchParams.set('limit','40');nu.searchParams.set('viewbox',[origin.lon-d*1.6,origin.lat+d,origin.lon+d*1.6,origin.lat-d].map(n=>n.toFixed(5)).join(','));nu.searchParams.set('bounded','1');try{rows=await get(nu)}catch{break}if(rows.length>=(searchWords(q).length>1?1:4))break}}
    if(rows.length<3){if(validCoords(origin))await sleep(1100);const wide=await get(u);rows=rows.concat(wide.filter(w=>!rows.some(x=>x.place_id===w.place_id)))}if(extraCache.size>=100)extraCache.delete(extraCache.keys().next().value);extraCache.set(key,rows)}finally{extraPending=false}}
  return rows.map(r=>{const a=r.address||{};const p={name:r.name||r.namedetails?.name||'',street:a.road,housenumber:a.house_number,postcode:a.postcode,city:a.city||a.town||a.village||a.municipality,state:a.state,country:a.country,osm_key:r.category||r.class,osm_value:r.type,aliases:Object.values(r.namedetails||{}).filter(v=>typeof v==='string').join(' '),locality:[a.city,a.town,a.village,a.municipality,a.suburb].filter(Boolean).join(' ')};return candidate(q,p,[r.lon,r.lat],origin)}).filter(Boolean);
}
let originLookup=null;
// GPS ist nur ein Suchbezug, KEIN Ersatz für den Startpunkt der Route.
// Keine neue Standort-Berechtigungsabfrage während des Tippens auslösen.
let gpsSearchCache=null;
let gpsSearchPending=null;
async function getGpsSearchOrigin(){
  if(!navigator.geolocation || !navigator.permissions?.query)return null;
  if(gpsSearchCache && Date.now()-gpsSearchCache.time<120000)return gpsSearchCache.point;
  if(gpsSearchPending)return gpsSearchPending;
  gpsSearchPending=(async()=>{
    try{
      const permission=await navigator.permissions.query({name:'geolocation'});
      if(permission.state!=='granted')return null;
      const point=await new Promise(resolve=>{
        navigator.geolocation.getCurrentPosition(
          p=>resolve({lat:p.coords.latitude,lon:p.coords.longitude}),
          ()=>resolve(null),
          {enableHighAccuracy:false,maximumAge:120000,timeout:3500}
        );
      });
      if(validCoords(point))gpsSearchCache={point,time:Date.now()};
      return validCoords(point)?point:null;
    }catch{return null}
  })();
  try{return await gpsSearchPending}finally{gpsSearchPending=null}
}
async function getSearchOrigin(){const name=$('start').value.trim();if(!name)return null;if(name==='Mein GPS-Standort'&&!validCoords(state.start))return getGpsSearchOrigin();if(state.start.name===name&&validCoords(state.start))return state.start;if(originLookup?.name===name)return originLookup.promise;const promise=(async()=>{try{const results=await lookup(name);if(!results.length)return null;const f=results[0];if($('start').value.trim()!==name)return null;state.start={name,lat:f.lat,lon:f.lon};return state.start}catch{return null}})();originLookup={name,promise};return promise}
function setupAutocomplete(inputId,listId,onSelect,isStop=false){
  let timer,token=0;
  $(inputId).addEventListener('input',()=>{clearTimeout(timer);const q=$(inputId).value.trim(),t=++token;$(listId).replaceChildren();if(q.length<3)return;
    timer=setTimeout(async()=>{const origin=isStop?await Promise.race([$('start').value.trim()?getSearchOrigin():getGpsSearchOrigin(),new Promise(r=>setTimeout(()=>r(null),validCoords(state.start)?1500:7000))]):null;if(t!==token)return;let results=[];
      function show(items){$(listId).replaceChildren();items.forEach(x=>{const b=document.createElement('button');b.className='suggestion';b.textContent=(x.approximate?'Ähnlicher Treffer: ':'')+x.name+(Number.isFinite(x.distanceKm)?' · '+x.distanceKm.toLocaleString('de-DE',{maximumFractionDigits:1})+' km Luftlinie':'');b.onclick=()=>{++token;onSelect(x);$(listId).replaceChildren()};$(listId).append(b)});const extra=document.createElement('button');extra.className='suggestion';extra.textContent='Weitere Treffer suchen (OpenStreetMap / Nominatim)';extra.onclick=async()=>{extra.disabled=true;extra.textContent='Zusatzsuche läuft …';try{const more=await extraLookup(q,origin);if(t!==token||$(inputId).value.trim()!==q)return;results=rankMatches([...results,...more]);show(results);if(!more.length)setStatus('Keine weiteren passenden Treffer. Bitte Suchbegriff ändern.')}catch(e){if(t===token)setStatus(e.message)}finally{extra.disabled=false;extra.textContent='Weitere Treffer suchen (OpenStreetMap / Nominatim)'}};$(listId).append(extra)}
      try{results=await lookup(q,origin)}catch(e){if(t===token)setStatus(e.message)}if(t!==token||$(inputId).value.trim()!==q)return;show(results);
    },Date.now()<photonBadUntil?700:250);
  });
}
$('search').addEventListener('focus',()=>{if($('start').value.trim())getSearchOrigin();else getGpsSearchOrigin()});
setupAutocomplete('search','suggestions',x=>addStop(x.name,x.lat,x.lon),true);
setupAutocomplete('start','startSuggestions',x=>{state.start=x;originLookup=null;$('start').value=x.name;invalidateMapRoute()});
$('start').addEventListener('input',()=>{state.start={name:$('start').value,lat:null,lon:null};originLookup=null});
// Optionale Browser-Spracherkennung. Die Adressvorschläge bleiben die Bestätigung.
(function setupSpeechInput(){
  const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  const buttons=[{id:'micStart',input:'start'},{id:'micSearch',input:'search'}];
  let active=null;
  const notice=message=>{$('speechStatus').textContent=message};
  const reset=()=>{if(active){active.button.classList.remove('listening');active.button.setAttribute('aria-pressed','false');active=null}};
  if(!SpeechRecognition){
    buttons.forEach(({id})=>{$(id).title='Spracherkennung in diesem Browser nicht verfügbar';$(id).addEventListener('click',()=>notice('Spracherkennung wird hier nicht unterstützt. Bitte die Tastatur bzw. die Mikrofontaste der Smartphone-Tastatur verwenden.'))});
    return;
  }
  buttons.forEach(({id,input})=>{
    const button=$(id);
    button.setAttribute('aria-pressed','false');
    button.addEventListener('click',()=>{
      if(active){const wasSame=active.button===button;const old=active.recognition;reset();old.abort();if(wasSame){notice('Spracheingabe abgebrochen.');return}}
      const recognition=new SpeechRecognition();
      recognition.lang='de-DE';recognition.interimResults=false;recognition.maxAlternatives=1;recognition.continuous=false;
      active={button,recognition};button.classList.add('listening');button.setAttribute('aria-pressed','true');
      notice('🎤 Bitte jetzt die Adresse sprechen …');
      recognition.onresult=event=>{
        if(!active||active.recognition!==recognition)return;
        const spoken=event.results?.[0]?.[0]?.transcript?.trim();
        if(!spoken)return;
        const field=$(input);field.value=spoken;
        field.dispatchEvent(new Event('input',{bubbles:true}));
        notice('Erkannt: „'+spoken+'“. Bitte passenden Adressvorschlag auswählen.');
      };
      recognition.onerror=event=>{
        if(!active||active.recognition!==recognition)return;
        const messages={'not-allowed':'Mikrofonzugriff verweigert. Bitte Berechtigung prüfen.','audio-capture':'Kein Mikrofon verfügbar.','no-speech':'Keine Sprache erkannt. Bitte erneut versuchen.','network':'Spracherkennung benötigt möglicherweise Internet.','language-not-supported':'Deutsche Spracherkennung nicht verfügbar.','service-not-allowed':'Spracherkennung vom Browser nicht erlaubt.'};
        if(event.error!=='aborted')notice(messages[event.error]||'Spracheingabe fehlgeschlagen ('+event.error+'). Bitte manuell eingeben.');
      };
      recognition.onend=()=>{if(active?.recognition===recognition)reset()};
      try{recognition.start()}catch(error){reset();notice('Spracheingabe konnte nicht gestartet werden: '+error.message)}
    });
  });
})();
$('insert').onclick=()=>addStop($('search').value);
$('gps').onclick=()=>{if(!navigator.geolocation){setStatus('GPS wird nicht unterstützt.');return}setStatus('GPS-Standort wird ermittelt …');navigator.geolocation.getCurrentPosition(p=>{state.start={name:'Mein GPS-Standort',lat:p.coords.latitude,lon:p.coords.longitude};originLookup=null;$('start').value=state.start.name;invalidateMapRoute();setStatus('GPS-Standort übernommen.')},e=>setStatus('GPS nicht verfügbar: '+e.message),{enableHighAccuracy:true,timeout:15000})};
const resolveCache=new Map();const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function resolve(point,fast=true){if(Number.isFinite(point.lat)&&Number.isFinite(point.lon))return point;const key=point.name.trim().toLowerCase();let m=resolveCache.get(key);
  if(!m){const bias=point===state.start?null:(validCoords(state.start)?state.start:null);
    // Erst schlanke Suche (1 Anfrage), bei Fehler einmal wiederholen, bei leerem Ergebnis die volle Suche.
    try{m=await lookup(point.name,bias,6,fast)}catch(e){await sleep(1500);try{m=await lookup(point.name,bias,6,fast)}catch(e2){throw Error(e2.message+' (bei: '+point.name+')')}}
    if(!m.length&&fast)m=await lookup(point.name,bias).catch(()=>[]);
    if(m.length&&!m[0].approximate)resolveCache.set(key,m)}
  if(!m.length||m[0].approximate)throw Error('Bitte passenden Adressvorschlag auswählen: '+point.name);point.lat=m[0].lat;point.lon=m[0].lon;return point}
function startPoint(){const name=$('start').value.trim();if(!name)throw Error('Bitte zuerst einen Startpunkt eingeben oder GPS verwenden.');if(state.start.name!==name)state.start={name,lat:null,lon:null};return state.start}
$('optimize').onclick=async()=>{const btn=$('optimize');btn.disabled=true;try{const start=await resolve(startPoint());if(state.stops.length<2)throw Error('Mindestens zwei Zwischenstopps für die Optimierung eingeben.');let n=0;for(const s of state.stops){setStatus('Adressen werden geprüft … '+(++n)+'/'+state.stops.length);if(!validCoords(s))await sleep(200);await resolve(s)}const points=[start,...state.stops];const coords=points.map(p=>`${p.lon},${p.lat}`).join(';');const round=$('roundtrip').checked;const url=`https://router.project-osrm.org/trip/v1/driving/${coords}?source=first&destination=any&roundtrip=${round?'true':'false'}&overview=full&geometries=geojson&steps=false`;setStatus('Route wird optimiert …');const r=await fetch(url,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('Routing-Dienst nicht erreichbar');const j=await r.json();if(j.code!=='Ok'||!j.waypoints)throw Error('Route konnte nicht optimiert werden.');const order=j.waypoints.map((w,i)=>({i,order:w.waypoint_index})).filter(x=>x.i>0).sort((a,b)=>a.order-b.order).map(x=>state.stops[x.i-1]);if(order.length!==state.stops.length)throw Error('Ungültige Routing-Antwort');const trip=j.trips?.[0];const legs=(trip?.legs||[]).map(l=>({distance:Number(l.distance)||0,duration:Number(l.duration)||0}));state.stops=order;routeInfo=Number.isFinite(trip?.distance)&&legs.length>=order.length?{distance:trip.distance,duration:Number(trip.duration)||legs.reduce((a,l)=>a+l.duration,0),legs}:null;render(true);setStatus('');$('mapPanel').open=true;setMapRoute(trip?.geometry);$('result').scrollIntoView({behavior:'smooth',block:'center'});}catch(e){setStatus('Fehler: '+e.message)}finally{btn.disabled=false}};
$('navigate').onclick=()=>{try{const start=startPoint();if(!state.stops.length)throw Error('Bitte mindestens einen Stopp hinzufügen.');const all=[start.name,...state.stops.map(s=>s.name),...($('roundtrip').checked?[start.name]:[])];if(all.length>10)setStatus('Viele Stopps: Google Maps wird in Teilstrecken geöffnet. Bitte die nächste Teilstrecke nach Ankunft öffnen.');const chunks=[];let i=0;while(i<all.length-1){const end=Math.min(i+8,all.length-1);const segment=all.slice(i,end+1);const origin=segment[0]==='Mein GPS-Standort'&&start.lat!==null?`${start.lat},${start.lon}`:segment[0];const dest=segment.at(-1)==='Mein GPS-Standort'&&start.lat!==null?`${start.lat},${start.lon}`:segment.at(-1);const waypoints=segment.slice(1,-1).join('|');chunks.push('https://www.google.com/maps/dir/?api=1&travelmode=driving&origin='+encodeURIComponent(origin)+'&destination='+encodeURIComponent(dest)+(waypoints?'&waypoints='+encodeURIComponent(waypoints):''));i=end}if(chunks.length===1){window.open(chunks[0],'_blank','noopener')}else{const root=$('status');root.replaceChildren(document.createTextNode('Route besteht aus '+chunks.length+' Teilstrecken: '));chunks.forEach((u,i)=>{const a=document.createElement('a');a.href=u;a.target='_blank';a.rel='noopener';a.textContent=`Teilstrecke ${i+1} öffnen`;a.style.display='block';root.append(a)})}}catch(e){setStatus(e.message)}};
$('save').onclick=()=>{localStorage.setItem('rp-pwa-route',JSON.stringify({start:state.start,stops:state.stops,roundtrip:$('roundtrip').checked}));setStatus('Route auf diesem Gerät gespeichert.')};
$('load').onclick=()=>{try{const d=JSON.parse(localStorage.getItem('rp-pwa-route'));if(!d)throw Error('Noch keine gespeicherte Route vorhanden.');state.start=d.start||{name:'',lat:null,lon:null};state.stops=Array.isArray(d.stops)?d.stops:[];$('start').value=state.start.name||'';$('roundtrip').checked=d.roundtrip!==false;render();setStatus('Route geladen.')}catch(e){setStatus(e.message)}};
$('clear').onclick=()=>{if(confirm('Startpunkt und alle '+state.stops.length+' Stopps wirklich entfernen?')){state.start={name:'',lat:null,lon:null};state.stops=[];$('start').value='';render();setStatus('Route geleert.')}};
$('export').onclick=()=>{const rows=['Stopp;Adresse',...state.stops.map((s,i)=>`${i+1};"${s.name.replaceAll('"','""')}"`)];const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+rows.join('\r\n')],{type:'text/csv;charset=utf-8'}));a.download='RoutePilot-Stopps.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)};
$('file').onchange=async e=>{const file=e.target.files?.[0];if(!file)return;const text=await file.text();const lines=text.replace(/^\ufeff/,'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);let count=0;for(const line of lines){if(/^stopp\s*[;,]/i.test(line)||/^adresse\s*[;,]/i.test(line))continue;let value=line;if(/^[0-9]+;/.test(line))value=line.replace(/^[0-9]+;/,'').replace(/^"|"$/g,'').replaceAll('""','"');else if(/^[0-9]+,/.test(line))value=line.replace(/^[0-9]+,/,'');if(value){addStop(value);count++}}setStatus(`${count} Stopps importiert. Bitte Adressen kontrollieren.`);e.target.value=''};
// PWA 7: Kartenübersicht. Leaflet wird erst beim Öffnen geladen.
// Keine zusätzlichen API-Schlüssel oder Änderungen an der Google-Maps-Navigation.
let routeGeometry=null, leafletMap=null, mapLayer=null, leafletPromise=null;
function invalidateMapRoute(){routeGeometry=null;if($('mapPanel')?.open)updateRouteMap()}
function setMapRoute(geometry){routeGeometry=geometry?.type==='LineString'&&Array.isArray(geometry.coordinates)?geometry:null;if($('mapPanel')?.open)updateRouteMap()}
function loadLeaflet(){
  if(window.L)return Promise.resolve(window.L);
  if(leafletPromise)return leafletPromise;
  leafletPromise=new Promise((resolve,reject)=>{
    if(!document.querySelector('link[data-leaflet]')){const css=document.createElement('link');css.rel='stylesheet';css.href='https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';css.crossOrigin='anonymous';css.dataset.leaflet='1';document.head.append(css)}
    const script=document.createElement('script');script.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';script.integrity='sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';script.crossOrigin='anonymous';script.onload=()=>resolve(window.L);script.onerror=()=>reject(Error('Kartenbibliothek konnte nicht geladen werden. Internetverbindung prüfen.'));document.head.append(script);
  }).catch(e=>{leafletPromise=null;throw e});
  return leafletPromise;
}
let mapUpdateId=0;
async function updateRouteMap(){
  if(!$('mapPanel').open)return;
  const request=++mapUpdateId;
  const message=$('mapStatus');
  const points=[{...state.start,kind:'start'},...state.stops.map((s,i)=>({...s,kind:'stop',number:i+1}))].filter(validCoords);
  if(!points.length){message.textContent='Noch keine aufgelösten Adressen vorhanden. Bitte Adressen auswählen oder Route optimieren.';if(leafletMap&&mapLayer)mapLayer.clearLayers();return}
  message.textContent=routeGeometry?'Optimierte Fahrstrecke und Stopps':'Stopps auf der Karte (ohne Fahrstrecke). Für die Fahrstrecke bitte optimieren.';
  try{
    const L=await loadLeaflet();if(request!==mapUpdateId||!$('mapPanel').open)return;
    if(!leafletMap){leafletMap=L.map('routeMap',{scrollWheelZoom:false});L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap-Mitwirkende',maxZoom:19}).addTo(leafletMap);mapLayer=L.featureGroup().addTo(leafletMap)}
    mapLayer.clearLayers();
    const lastIndex=points.length-1;
    const seenXY={};points.forEach((point,i)=>{const key=point.lat.toFixed(4)+','+point.lon.toFixed(4);const dup=seenXY[key]=(seenXY[key]??-1)+1;const isEnd=!$('roundtrip').checked&&i===lastIndex&&i>0;const cls=point.kind==='start'?'start':isEnd?'end':'';const content=point.kind==='start'?'S':String(point.number);const icon=L.divIcon({className:'',html:'<div class="map-pin '+cls+'">'+content+'</div>',iconSize:[30,30],iconAnchor:[15-dup*20,15]});L.marker([point.lat,point.lon],{icon}).bindPopup((point.kind==='start'?'Startpunkt':`Stopp ${point.number}`)+': '+escapeHtml(point.name)).addTo(mapLayer)});
    if(routeGeometry){const latlngs=routeGeometry.coordinates.filter(c=>Array.isArray(c)&&Number.isFinite(c[0])&&Number.isFinite(c[1])).map(c=>[c[1],c[0]]);if(latlngs.length>1)L.polyline(latlngs,{color:'#1765bd',weight:5,opacity:.85}).addTo(mapLayer)}
    if(mapLayer.getLayers().length){leafletMap.fitBounds(mapLayer.getBounds().pad(.12),{maxZoom:15})}
    setTimeout(()=>leafletMap?.invalidateSize(),80);
  }catch(e){if(request===mapUpdateId)message.textContent='Karte nicht verfügbar: '+e.message}
}
$('mapPanel').addEventListener('toggle',()=>{if($('mapPanel').open)updateRouteMap();else mapUpdateId++});
$('roundtrip').addEventListener('change',invalidateMapRoute);
$('start').addEventListener('input',invalidateMapRoute);
if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
render();

// Benannte Routen: separat vom bisherigen Schnellspeicher (rp-pwa-route).
const NAMED_KEY='rp-pwa-named-routes-v2';
function getNamedRoutes(){try{const d=JSON.parse(localStorage.getItem(NAMED_KEY)||'[]');return Array.isArray(d)?d.filter(x=>x&&typeof x.id==='string'&&typeof x.name==='string'&&x.route&&Array.isArray(x.route.stops)):[]}catch{return []}}
function putNamedRoutes(routes){localStorage.setItem(NAMED_KEY,JSON.stringify(routes))}
function snapshotRoute(){return {start:{...state.start},stops:state.stops.map(x=>({...x})),roundtrip:$('roundtrip').checked}}
function applyRoute(route){state.start={...route.start};state.stops=route.stops.map(x=>({...x}));$('start').value=state.start.name||'';$('roundtrip').checked=route.roundtrip!==false;render()}
function renderNamedRoutes(){const root=$('savedRoutes');root.replaceChildren();const routes=getNamedRoutes();if(!routes.length){const p=document.createElement('p');p.className='hint';p.textContent='Noch keine benannten Routen gespeichert.';root.append(p);return}
for(const r of routes){const item=document.createElement('div');item.className='saved-route';const info=document.createElement('div');info.className='saved-info';const title=document.createElement('strong');title.textContent=r.name;const detail=document.createElement('small');detail.textContent=r.route.stops.length+' Zwischenstopps';info.append(title,detail);const actions=document.createElement('div');actions.className='saved-actions';const load=document.createElement('button');load.textContent='Laden';load.onclick=()=>{if((state.stops.length||$('start').value.trim())&&!confirm('Aktuelle Route durch „'+r.name+'“ ersetzen?'))return;applyRoute(r.route);$('routeName').value=r.name;setStatus('Route „'+r.name+'“ geladen.')};const rename=document.createElement('button');rename.textContent='Umbenennen';rename.onclick=()=>{const n=prompt('Neuer Routenname:',r.name);if(n===null)return;const name=n.trim();if(!name){setStatus('Bitte einen Routennamen eingeben.');return}const all=getNamedRoutes();if(all.some(x=>x.id!==r.id&&x.name.toLocaleLowerCase('de')===name.toLocaleLowerCase('de'))){setStatus('Dieser Routenname existiert bereits.');return}const current=all.find(x=>x.id===r.id);if(current){current.name=name;putNamedRoutes(all);renderNamedRoutes();setStatus('Route umbenannt.')}};const del=document.createElement('button');del.textContent='Löschen';del.className='delete';del.onclick=()=>{if(!confirm('Gespeicherte Route „'+r.name+'“ wirklich löschen?'))return;putNamedRoutes(getNamedRoutes().filter(x=>x.id!==r.id));renderNamedRoutes();setStatus('Gespeicherte Route gelöscht. Die aktuelle Route bleibt erhalten.')};actions.append(load,rename,del);item.append(info,actions);root.append(item)}}
$('saveNamed').onclick=()=>{const name=$('routeName').value.trim();if(!name){setStatus('Bitte zuerst einen Routennamen eingeben.');$('routeName').focus();return}if(!state.stops.length){setStatus('Bitte mindestens einen Zwischenstopp hinzufügen.');return}const routes=getNamedRoutes();const existing=routes.find(x=>x.name.toLocaleLowerCase('de')===name.toLocaleLowerCase('de'));if(existing){if(!confirm('Route „'+name+'“ existiert bereits. Mit aktueller Route überschreiben?'))return;existing.route=snapshotRoute();existing.updatedAt=new Date().toISOString()}else{routes.push({id:(typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():String(Date.now())+'-'+Math.random().toString(36).slice(2)),name,route:snapshotRoute(),updatedAt:new Date().toISOString()})}try{putNamedRoutes(routes);renderNamedRoutes();setStatus('Route „'+name+'“ gespeichert.')}catch(e){setStatus('Speichern fehlgeschlagen: '+e.message)}};
renderNamedRoutes();
