(function(){
  'use strict';
  const D=BiathlonDomain, W=BiathlonWind, repo=new BiathlonRepository(), $=id=>document.getElementById(id);
  let state=null,busy=false,review=null,editing=false,selectedShot=0,locked=false,gesture=null,windChoice=null,windTouched=false,windTarget=null,wakeLock=null,wakeWanted=false,lastSyncError='',confirming=false;
  // Same condition as the tablet landscape block in app.css
  const wideQuery=window.matchMedia?.('(orientation:landscape) and (min-width:900px) and (min-height:620px)');
  const wide=()=>Boolean(wideQuery?.matches);
  const HOLD=400,GRAB=26,DIRECTIONS=['N','NE','E','SE','S','SW','W','NW'];
  const directionNames={C:'calmo',N:'verso i bersagli',NE:'verso i bersagli, a destra',E:'verso destra',SE:'verso la piazzola, a destra',S:'verso la piazzola',SW:'verso la piazzola, a sinistra',W:'verso sinistra',NW:'verso i bersagli, a sinistra'};
  let holdTimer=0,lastSaved='',lastDirection='N',athletesPage=0,athletesPerPage=12,followedAthlete='';
  let accessCandidate=null,activatingAccess=false,adminBusy=false,adminCoaches=[],athleteLinks=[];
  const pendingAccessKey='biathlon-update-pending-access';
  function takeInvitation(){
    const hash=location.hash||'';
    if(!/^#(?:accesso|gestione|atleta)=/.test(hash))return null;
    // The credential fragment never needs to remain in the address bar or history.
    window.history.replaceState(null,'',location.href.split('#')[0]);
    try{return {value:D.invitation(hash),fragment:hash};}catch(error){return {error};}
  }
  function restoreInvitation(){
    try{
      const raw=sessionStorage.getItem(pendingAccessKey);
      sessionStorage.removeItem(pendingAccessKey);
      if(!raw)return null;
      const saved=JSON.parse(raw);
      if(typeof saved.fragment!=='string'||!Number.isFinite(saved.at)||Date.now()-saved.at<0||Date.now()-saved.at>300000)return null;
      return {value:D.invitation(saved.fragment),fragment:saved.fragment};
    }catch(error){return null;}
  }
  const linkInvitation=takeInvitation();
  let receivedInvitation=restoreInvitation();
  if(linkInvitation)receivedInvitation=linkInvitation;
  // The statistics page of an athlete links straight to the menu
  const menuWanted=location.hash==='#menu';
  if(menuWanted)window.history.replaceState(null,'',location.href.split('#')[0]);
  const arrows={
    C:'0',N:'↑',NE:'↗',E:'→',SE:'↘',S:'↓',SW:'↙',W:'←',NW:'↖'
  };
  const sync=new BiathlonSync(repo,{
    onstate:info=>{
      if(info.status==='error')lastSyncError=info.message;
      if(info.status==='success')lastSyncError='';
      $('sync-status').dataset.state=info.status;
      refresh().catch(showError);
    }
  });
  const updates=new BiathlonUpdates({
    beforeActivate:async()=>{
      if(receivedInvitation?.fragment){
        try{sessionStorage.setItem(pendingAccessKey,JSON.stringify({fragment:receivedInvitation.fragment,at:Date.now()}));}
        catch(error){throw Error('Conferma prima il collegamento personale, poi aggiorna l’app dal menu.');}
      }
      sync.stop();
      $('app').inert=true;
      for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();
      $('startup-message').textContent='Aggiornamento dell’app… I dati sul dispositivo saranno conservati.';
      $('startup').hidden=false;
      await repo.queue;
    },
    onAvailable:available=>{$('update-button').hidden=!available;},
    onFailure:message=>{
      try{sessionStorage.removeItem(pendingAccessKey);}catch(error){}
      $('app').inert=false;
      $('startup').hidden=true;
      notify(message,true);
    }
  });
  function node(tag,content,attrs={
  }){
    const e=document.createElement(tag);
    if(content!==undefined)e.textContent=content;
    for(const [k,v]of Object.entries(attrs))k==='class'?e.className=v:e.setAttribute(k,String(v));
    return e;
  }
  function button(label,action,cls='secondary'){
    const b=node('button',label,{
      type:'button',class:cls
    });
    b.addEventListener('click',action);
    return b;
  }
  function svgNode(tag,attrs={}){
    const e=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [k,v]of Object.entries(attrs))e.setAttribute(k,String(v));
    return e;
  }
  // One order everywhere, so the coach can learn where each athlete is
  function byName(a,b){
    return a.name.localeCompare(b.name,'it')||(a.id<b.id?-1:1);
  }
  function sortedRoster(s=state){
    return s.meta.roster.slice().sort(byName);
  }
  function presentAthletes(s=state){
    return sortedRoster(s).filter(a=>s.meta.activeIds.includes(a.id));
  }
  // Set when this device belongs to one athlete
  function ownAthlete(){
    const m=state?.meta;
    return m?.athleteId?m.roster.find(a=>a.id===m.athleteId)||{id:m.athleteId,name:''}:null;
  }
  let noticeTimer=0;
  function notify(message,error=false){
    $('notice').textContent=message;
    $('notice').classList.toggle('error',error);
    $('notice').hidden=false;
    // Floating notice: confirmations fade out, errors stay until tapped
    clearTimeout(noticeTimer);
    if(!error)noticeTimer=setTimeout(()=>{$('notice').hidden=true;},5000);
    const open=Array.from(document.querySelectorAll('dialog[open]')).at(-1);
    if(open&&open.id!=='confirm-dialog'){
      let area=open.querySelector('.dialog-notice');
      if(!area){
        area=node('p',undefined,{
          class:'notice dialog-notice',role:'status','aria-live':'polite'
        });
        open.querySelector('.dialog-content').prepend(area);
      }
      area.textContent=message;
      area.classList.toggle('error',error);
      area.scrollIntoView({
        block:'nearest'
      });
    }
  }
  // Confirmations leave at the next touch, errors only when tapped
  function hideMessage(){
    if(!$('notice').classList.contains('error'))$('notice').hidden=true;
  }
  function showError(error){
    notify(error.message||String(error),true);
  }
  function currentDraft(){
    return state?D.draft(state,false):null;
  }
  function record(){
    return review?state.series.find(s=>s.id===review):null;
  }
  function activity(){
    return record()||currentDraft();
  }
  function context(){
    const d=currentDraft();
    return {
      key:d?.key,version:d?.version
    };
  }
  async function refresh(){
    const latest=await repo.read();
    if(!state||latest.meta.revision>=state.meta.revision){
      state=latest;
      render();
    }
  }
  async function change(updater,message){
    if(busy||!state)return null;
    busy=true;
    $('app').setAttribute('aria-busy','true');
    $('storage-status').textContent='Salvataggio sul dispositivo…';
    $('storage-status').classList.remove('error');
    try{
      const saved=await repo.mutate(updater);
      state=saved.state;
      render();
      const text=typeof message==='function'?message(saved.value):message;
      if(text)notify(text);
      return saved;
    } catch(error){
      $('storage-status').textContent='Operazione non salvata: riprova prima di chiudere.';
      $('storage-status').classList.add('error');
      showError(error);
      return null;
    } finally{
      busy=false;
      $('app').setAttribute('aria-busy','false');
    }
  }
  function setSelect(select,items,value){
    select.replaceChildren(...items.map(item=>{
      const o=node('option',item.name);
      o.value=item.id;
      return o;
    }));
    select.value=value;
  }
  function tiltOf(w){
    return D.tilt(w?.int,w?.deg);
  }
  function windText(w){
    return tiltOf(w)?`Vento: ${arrows[w.dir]} ${tiltOf(w)}°`:'Vento: calmo';
  }
  function windShort(w){
    return tiltOf(w)?`${arrows[w.dir]} ${tiltOf(w)}°`:'calmo';
  }
  function render(){
    const m=state.meta,d=currentDraft(),r=record(),active=r||d,values=active?.shots||[],isReview=!!r;
    if(review&&!r)review=null;
    if(editing&&!values.length){
      editing=false;
      selectedShot=0;
      resetGesture();
    }
    $('app').classList.toggle('mono',m.shotColor==='white');
    $('target-box').classList.toggle('mono',m.shotColor==='white');
    $('app').classList.toggle('reviewing',isReview);
    $('app').classList.toggle('editing',editing&&!isReview);
    const athletes=presentAthletes();
    setSelect($('athlete-select'),isReview?[{
      id:r.athleteId,name:r.athlete
    }]:(athletes.length?athletes:[{
      id:'',name:'Aggiungi o seleziona atleti'
    }]),isReview?r.athleteId:m.currentAthleteId);
    $('athlete-select').disabled=isReview||!athletes.length||locked;
    const mode=isReview?r.type:m.currentMode;
    setSelect($('mode-select'),D.MODES.map(name=>({id:name,name})),mode);
    if(!D.MODES.includes(mode)){
      // Show an old record's category without offering it for new selections.
      const previous=node('option',mode);
      previous.value=mode;
      previous.hidden=true;
      previous.disabled=true;
      $('mode-select').prepend(previous);
      $('mode-select').value=mode;
    }
    $('mode-select').disabled=isReview||locked;
    const position=isReview?r.position:m.currentPos;
    // Short label leaves room for the training type
    $('position-button').textContent=position==='T'?'T':'P';
    $('position-button').setAttribute('aria-label',`Posizione: ${position==='T'?'Terra':'Piedi'}`);
    $('position-button').disabled=isReview||locked;
    $('target-box').classList.toggle('prone',position==='T');
    for(const [id,value]of [['prone-button','T'],['standing-button','P']]){
      $(id).setAttribute('aria-pressed',String(position===value));
      $(id).disabled=isReview||locked;
    }
    const seriesNumber=String(isReview?r.series:(d?.number||1));
    $('series-button').replaceChildren(node('span','Serie ',{class:'cell-label'}),node('b',seriesNumber));
    $('series-button').setAttribute('aria-label',`Serie ${seriesNumber}`);
    $('series-button').disabled=isReview||locked||!d;
    const displayedWind=isReview?{
      dir:r.windDir,int:r.windInt,deg:r.windDeg
    }:(d?.wind||m.currentWind);
    $('wind-open').replaceChildren(W.flag(tiltOf(displayedWind)),node('span',windShort(displayedWind)));
    $('wind-open').setAttribute('aria-label',windText(displayedWind));
    $('wind-open').disabled=isReview||locked;
    if(displayedWind.dir!=='C')lastDirection=displayedWind.dir;
    renderOwn(ownAthlete());
    renderWind(displayedWind,isReview||locked||!d);
    renderAthletes();
    $('shot-count').textContent=isReview?`${values.length} colpi`:`${values.length} / ${m.shotLimit} colpi`;
    // Biathlon counts misses, not hits
    $('hit-count').textContent=missText(values.filter(s=>s.esito!=='Bersaglio').length);
    $('edit-button').hidden=isReview;
    const editLabel=editing?'Fine modifica':'Modifica';
    if($('edit-button').textContent!==editLabel)$('edit-button').textContent=editLabel;
    $('edit-button').setAttribute('aria-pressed',String(editing));
    $('edit-button').disabled=locked||!values.length;
    $('edit-help').hidden=!editing||isReview;
    $('shot-picker').hidden=!editing||isReview;
    $('target-box').classList.toggle('editing',editing&&!isReview);
    $('dock').classList.toggle('editing',editing&&!isReview);
    $('tool-row').hidden=isReview;
    $('entry-actions').hidden=isReview;
    $('review-actions').hidden=!isReview;
    $('clear-button').hidden=isReview;
    // On the tablet the same key also leaves a picked shot alone or reopens the last series
    const placing=wide()&&editing,reopening=canReopen(d);
    $('undo-button').textContent=placing?'Lascia dov’è':reopening?'Riapri ultima':'Annulla colpo';
    $('undo-button').disabled=locked||(!d?.shots.length&&!reopening);
    $('save-button').disabled=locked||!d?.shots.length;
    const partial=wide()&&values.length&&values.length<m.shotLimit;
    $('save-button').textContent=d?.replacesId?'Salva correzione':partial?`Salva ${values.length} ${values.length===1?'colpo':'colpi'}`:'Salva serie';
    $('save-button').classList.toggle('primary',!wide()||(values.length>=m.shotLimit&&!placing));
    $('clear-button').disabled=locked||!d||(!d.shots.length&&!d.replacesId);
    $('clear-button').textContent=d?.replacesId?'Annulla correzione':'Svuota';
    $('lock-button').textContent=locked?'Sblocca':'Blocca';
    $('lock-button').setAttribute('aria-pressed',String(locked));
    $('touch-cover').hidden=!locked;
    $('lock-panel').hidden=!locked;
    $('review-info').hidden=!isReview;
    $('review-slider').hidden=!isReview;
    $('review-slider-label').hidden=!isReview;
    if(isReview){
      $('review-info').textContent=`${r.athlete} · ${r.position==='T'?'Terra':'Piedi'} · ${r.type} · ${r.series} · ${new Date(r.timestamp).toLocaleString('it-IT')}`;
      $('review-slider').max=values.length;
      if($('review-slider').dataset.record!==r.id){
        $('review-slider').value=values.length;
        $('review-slider').dataset.record=r.id;
      }
    }
    selectedShot=Math.max(0,Math.min(selectedShot,values.length-1));
    $('shot-picker').replaceChildren(...values.map((s,i)=>{
      const b=button(`${s.seq} ${s.esito==='Bersaglio'?'✓':'×'}`,()=>{
        selectedShot=i;
        renderShots();
        render();
      });
      b.setAttribute('aria-label',`Modifica colpo ${s.seq}, ${s.esito==='Bersaglio'?'centro':'errore'}`);
      b.setAttribute('aria-pressed',String(i===selectedShot));
      return b;
    }));
    renderShots();
    renderSync();
    $('storage-status').textContent='Salvato sul dispositivo';
    $('storage-status').classList.remove('error');
    if($('history-dialog').open)renderHistory();
    if($('summary-dialog').open)renderSummary();
  }
  // An athlete's own device: the name replaces the choice, statistics replace the history key
  function renderOwn(own){
    for(const id of ['own-athlete','own-card','stats-open','menu-history'])$(id).hidden=!own;
    for(const id of ['athlete-select','athletes','history-open','menu-athletes','access-settings','access-note','history-athlete','history-athlete-label'])$(id).hidden=Boolean(own);
    $('menu-stats').textContent=own?'Le mie statistiche':'Statistiche e bersagli';
    if(!own)return;
    const day=new Date().toDateString(),today=state.series.filter(s=>new Date(s.timestamp).toDateString()===day),shots=today.flatMap(s=>s.shots);
    $('own-name').textContent=$('own-title').textContent=own.name;
    $('app').dataset.rows=1;
    $('own-today').textContent=today.length?`Oggi: ${today.length} serie, ${shots.length} ${shots.length===1?'colpo':'colpi'}, ${missText(shots.filter(s=>s.esito!=='Bersaglio').length)}`:'Oggi non hai ancora salvato serie.';
  }
  function renderShots(preview){
    const r=record(),active=r||currentDraft(),values=preview||active?.shots||[],shown=r?Number($('review-slider').value):values.length;
    const picked=(editing||gesture?.held)&&!r?gesture?.held?gesture.index:selectedShot:-1,cross=[];
    if(values[picked]){
      // Same crosshair however the shot was picked, wider than a gloved finger
      const x=node('i',undefined,{class:'aim-line aim-x'}),y=node('i',undefined,{class:'aim-line aim-y'});
      x.style.top=`${values[picked].y/4.4}%`;
      y.style.left=`${values[picked].x/4}%`;
      cross.push(x,y);
    }
    $('shots-layer').replaceChildren(...cross,...values.slice(0,shown).map((s,i)=>{
      const marker=node('span',String(s.seq),{
        class:`shot ${s.esito==='Bersaglio'?'hit':'miss'}${picked===i?' selected':''}`, 'aria-hidden':'true'
      });
      marker.style.left=`${s.x/4}%`;
      marker.style.top=`${s.y/4.4}%`;
      if(Math.hypot(s.x-200,s.y-220)<=180)marker.classList.add('on-dark');
      return marker;
    }));
    if(wide()&&!r)renderPlate(values,picked);
  }
  // Tablet: every shot of the series with its number, tap one to move it
  function renderPlate(values,picked){
    const limit=state.meta.shotLimit,count=values.length,held=gesture?.held;
    $('plate').replaceChildren(...Array.from({length:Math.max(limit,count)},(_,i)=>{
      const s=values[i],hit=s?.esito==='Bersaglio';
      const b=button('',()=>{
        hideMessage();
        editing=!(editing&&selectedShot===i);
        selectedShot=i;
        render();
      },`plate-key${s?hit?' hit':' miss':''}${picked===i?' picked':''}`);
      b.append(node('span',String(i+1),{class:'plate-mark'}));
      b.disabled=!s||locked;
      b.setAttribute('aria-label',s?`Sposta il colpo ${i+1}, ${hit?'centro':'errore'}`:`Colpo ${i+1} da sparare`);
      b.setAttribute('aria-pressed',String(picked===i));
      return b;
    }));
    // Longer series scroll: keep the picked or latest shot in view
    const plate=$('plate'),key=plate.children[Math.max(0,picked>=0?picked:count-1)];
    plate.scrollLeft=key.offsetLeft-plate.offsetLeft-(plate.clientWidth-key.offsetWidth)/2;
    const d=currentDraft(),misses=values.filter(s=>s.esito!=='Bersaglio').length;
    const full=count>=limit,plain=count&&picked<0&&!full&&!d?.replacesId;
    $('series-status').replaceChildren(node('span',picked>=0?held?`Colpo ${picked+1}: trascinalo e rilascia`:`Colpo ${picked+1}: tocca il punto giusto sul bersaglio`
      :!d?'Aggiungi gli atleti dal Menu':d.replacesId?'Correzione: salva per sostituire l’originale'
      :full?ownAthlete()?'Serie completa: salvala':'Serie completa: tocca un atleta per salvarla':count?`${count} ${count===1?'colpo':'colpi'} su ${limit}, ${missText(misses)}`:'Tocca il bersaglio per segnare i colpi'));
    if(plain)$('series-status').append(node('small','sposta: tieni premuto'));
  }
  function canReopen(d){
    return Boolean(wide()&&!review&&d&&!d.shots.length&&!d.replacesId&&lastSaved&&state.series.some(s=>s.id===lastSaved));
  }
  // Three columns in every layout: pages with a fixed last row on the tablet, one short scrolling list elsewhere
  function athleteKey(a){
    const m=state.meta,b=button('',()=>chooseAthlete(a.id),'athlete-key');
    const saved=state.series.filter(s=>s.athleteId===a.id&&s.sessionId===m.sessionId);
    const current=a.id===m.currentAthleteId,currentKey=currentDraft()?.key;
    const open=Object.values(m.drafts).find(d=>d.athleteId===a.id&&d.sessionId===m.sessionId&&d.shots.length&&(!current||d.key===currentKey));
    const misses=saved.reduce((total,s)=>total+s.shots.filter(x=>x.esito!=='Bersaglio').length,0);
    b.append(node('b',a.name),node('span',open?wide()?`${open.shots.length} ${open.shots.length===1?'colpo':'colpi'} su ${m.shotLimit}`:`${open.shots.length} / ${m.shotLimit} colpi`:saved.length?`${saved.length} serie, ${misses} err.`:'0 serie'));
    b.setAttribute('aria-pressed',String(current));
    b.disabled=locked;
    return b;
  }
  function renderAthletes(){
    if(review||ownAthlete())return;
    const people=presentAthletes(),panel=$('athletes-panel'),gap=8,min=48;
    if(!wide())return listAthletes(people,panel);
    const rows=Math.max(3,Math.min(5,Math.floor((panel.clientHeight+gap)/(min+gap))));
    const size=athletesPerPage=(rows-1)*3,pages=Math.max(1,Math.ceil(people.length/size)),current=state.meta.currentAthleteId;
    // Follow the athlete only when it changes, so browsing pages is not interrupted
    if(followedAthlete!==`${current}/${size}`){
      followedAthlete=`${current}/${size}`;
      athletesPage=Math.floor(Math.max(0,people.findIndex(a=>a.id===current))/size);
    }
    athletesPage=Math.min(athletesPage,pages-1);
    const cells=people.slice(athletesPage*size,(athletesPage+1)*size).map(athleteKey);
    if(people.length>=6){
      while(cells.length<size)cells.push(node('i'));
      const turn=(step,label,path)=>{
        const b=button('',()=>{
          athletesPage=(athletesPage+step+pages)%pages;
          renderAthletes();
        },'turn-key'),icon=svgNode('svg',{viewBox:'0 0 24 24','aria-hidden':'true'});
        icon.append(svgNode('path',{d:path}));
        b.append(icon);
        b.setAttribute('aria-label',label);
        b.disabled=locked||pages===1;
        return b;
      };
      const all=button('',()=>showEveryone($('everyone').hidden),'turn-key turn-all');
      all.append(node('b','Tutti'),node('span',`pagina ${athletesPage+1} di ${pages}`));
      all.disabled=locked;
      cells.push(turn(-1,'Pagina precedente','M15 4L7 12L15 20'),all,turn(1,'Pagina successiva','M9 4L17 12L9 20'));
    }
    $('athletes').style.gridTemplateRows=`repeat(${rows},minmax(0,1fr))`;
    $('athletes').replaceChildren(...cells);
    if(!$('everyone').hidden)renderEveryone();
  }
  function listAthletes(people,panel){
    const current=state.meta.currentAthleteId,top=panel.scrollTop;
    // The panel is as tall as its rows, up to two and a glimpse of the third
    $('app').dataset.rows=Math.min(3,Math.ceil(people.length/3)||1);
    $('athletes').style.gridTemplateRows='';
    $('athletes').replaceChildren(...(people.length?people.map(athleteKey):[button('Aggiungi atleti',()=>openDialog('athletes-dialog'),'athlete-add')]));
    panel.scrollTop=top;
    if(followedAthlete===current)return;
    followedAthlete=current;
    const key=$('athletes').querySelector('[aria-pressed=true]');
    if(!key)return;
    const area=panel.getBoundingClientRect(),box=key.getBoundingClientRect(),row=box.height+8;
    if(box.top<area.top-1)panel.scrollTop+=box.top-area.top;
    else if(box.bottom>area.bottom)panel.scrollTop+=box.top-area.top-(area.height>=box.height+row?row:0);
  }
  function renderEveryone(){
    const people=presentAthletes(),cells=[];
    // Same grid and page breaks as the column
    people.forEach((a,i)=>{
      if(people.length>athletesPerPage&&i%athletesPerPage===0)cells.push(node('h3',`Pagina ${i/athletesPerPage+1}`));
      cells.push(athleteKey(a));
    });
    $('everyone-list').replaceChildren(...cells);
  }
  function showEveryone(open){
    $('everyone').hidden=!open;
    if(open)renderEveryone();
  }
  // Wind: one tap or slide on the rose, and the flag dragged along its scale
  let windRose=null,windDial=null,dialogRose=null,dialogDial=null;
  function buildRose(host,{ready,pick,cancel}){
    const parts=new Map();
    const root=svgNode('svg',{viewBox:'-103 -130 206 233',role:'group','aria-label':'Direzione del vento'});
    const at=(radius,angle)=>`${(radius*Math.sin(angle)).toFixed(2)} ${(-radius*Math.cos(angle)).toFixed(2)}`;
    DIRECTIONS.forEach((dir,i)=>{
      const from=(i-.5)*Math.PI/4,to=(i+.5)*Math.PI/4,part=svgNode('g',{role:'button',tabindex:0,'aria-label':`Vento ${directionNames[dir]}`});
      part.append(svgNode('path',{class:'sector',d:`M${at(38,from)}L${at(102,from)}A102 102 0 0 1 ${at(102,to)}L${at(38,to)}A38 38 0 0 0 ${at(38,from)}Z`}),
        svgNode('path',{class:'arrow',d:'M0 -52V-86M-12 -74L0 -87L12 -74',transform:`rotate(${i*45})`}));
      parts.set(dir,part);
    });
    const range=svgNode('text',{y:-110,class:'range'}),calm=svgNode('g',{role:'button',tabindex:0,'aria-label':'Vento calmo'}),label=svgNode('text',{y:7,class:'calm-word'}),zero=svgNode('text',{y:10,class:'calm-zero'});
    range.textContent='Bersagli';
    // The word does not fit in the small rose of the portrait layout
    label.textContent='Calmo';
    zero.textContent='0°';
    calm.append(svgNode('circle',{r:35}),label,zero);
    parts.set('C',calm);
    root.append(...parts.values(),range);
    host.replaceChildren(root);
    let sliding=null;
    const direction=e=>{
      const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(root.getScreenCTM().inverse());
      return Math.hypot(p.x,p.y)<36?'C':DIRECTIONS[(Math.round(Math.atan2(p.x,-p.y)/(Math.PI/4))+8)%8];
    };
    const stop=()=>{
      if(!sliding)return;
      sliding=null;
      cancel();
    };
    const paint=selected=>{
      for(const [dir,part]of parts){
        part.setAttribute('class',dir===selected?'on':'');
        part.setAttribute('aria-pressed',String(dir===selected));
      }
    };
    root.addEventListener('mousedown',e=>e.preventDefault());
    root.addEventListener('pointerdown',e=>{
      if(sliding||e.isPrimary===false||e.button>0||!ready())return;
      root.setPointerCapture(e.pointerId);
      sliding={id:e.pointerId,dir:direction(e)};
      paint(sliding.dir);
    });
    root.addEventListener('pointermove',e=>{
      if(sliding?.id!==e.pointerId)return;
      sliding.dir=direction(e);
      paint(sliding.dir);
    });
    root.addEventListener('pointerup',e=>{
      if(sliding?.id!==e.pointerId)return;
      const dir=sliding.dir;
      sliding=null;
      pick(dir);
    });
    root.addEventListener('pointercancel',stop);
    root.addEventListener('lostpointercapture',stop);
    for(const [dir,part]of parts)part.addEventListener('keydown',e=>{
      if(e.key!=='Enter'&&e.key!==' ')return;
      e.preventDefault();
      pick(dir);
    });
    return paint;
  }
  function buildWind(){
    windRose=buildRose($('rose'),{ready:()=>!locked&&!review&&Boolean(currentDraft()),pick:pickDirection,cancel:render});
    windDial=W.dial($('tilt'),{name:'Inclinazione della bandierina',output:$('tilt-deg'),
      oninput:([deg])=>windRose(deg?currentWindDirection():'C'),onchange:([deg])=>saveWind(D.windFrom(currentWindDirection(),deg))});
    // Dialog for phones on their side: same controls, saved only on confirmation
    const direction=()=>windChoice.dir==='C'?lastDirection:windChoice.dir;
    dialogRose=buildRose($('dialog-rose'),{ready:()=>Boolean(windChoice),pick:dir=>chooseWind(dir,windChoice.deg||15),cancel:drawWind});
    dialogDial=W.dial($('dialog-tilt'),{name:'Inclinazione della bandierina',output:$('dialog-tilt-deg'),
      oninput:([deg])=>dialogRose(deg?direction():'C'),onchange:([deg])=>chooseWind(direction(),deg)});
  }
  function currentWindDirection(){
    const dir=currentDraft()?.wind.dir;
    return dir&&dir!=='C'?dir:lastDirection;
  }
  function pickDirection(dir){
    const w=currentDraft()?.wind;
    // Turning the direction of an older series keeps its level as it was recorded
    if(dir!=='C'&&w?.int&&w.deg===undefined)return saveWind({...w,dir});
    return saveWind(D.windFrom(dir,tiltOf(w)||15));
  }
  async function saveWind(wind,c=context()){
    if(!c.key||locked||review)return null;
    const saved=await change(s=>{
      const d=D.checkedDraft(s,c.key,c.version);
      d.wind=wind;
      d.version++;
      s.meta.currentWind=wind;
    });
    if(!saved)render();
    return saved;
  }
  function renderWind(wind,disabled){
    windRose(wind.dir);
    windDial.set([tiltOf(wind)],disabled);
    $('rose').classList.toggle('disabled',disabled);
  }
  function renderSync(){
    const m=state.meta,count=state.outbox.length,doing=m.syncLease?.until>Date.now(),last=m.lastSync?new Date(m.lastSync).toLocaleTimeString('it-IT',{
      hour:'2-digit',minute:'2-digit'
    }):'';
    const connection=navigator.onLine?'Rete disponibile':'Senza connessione';
    let message=doing?'Sincronizzazione in corso…':count?`${connection} · ${count} operazioni da inviare`:(last?`Tutto sincronizzato · ${last}`:'Nessuna operazione da inviare');
    if(count&&(!m.cloudUrl||!m.coachName||!m.apiToken))message=`${count} operazioni da inviare · ${needsIdentity()?'scegli il tuo nome in Il mio accesso':'attiva il tuo accesso personale'}`;
    if(lastSyncError&&navigator.onLine&&count)message=`Invio da riprovare · ${count} operazioni conservate`;
    $('sync-status').textContent=message;
    // Colored dot on the menu button
    $('sync-status').dataset.tone=lastSyncError&&count?'error':count?'pending':last?'ok':'idle';
    $('menu-sync-info').textContent=lastSyncError||message;
  }
  function openDialog(id){
    if(busy||confirming)return;
    if(id==='session-dialog'&&ownAthlete())return newOwnSession();
    showEveryone(false);
    for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();
    if(['settings-dialog','account-dialog','athletes-dialog'].includes(id))fillSettings();
    if(id==='menu-dialog')renderMenu();
    if(id==='session-dialog')fillSession();
    if(id==='history-dialog')fillHistory();
    if(id==='summary-dialog')renderSummary();
    if(id==='series-dialog'){
      clearSeriesNotice();
      $('series-number').value=currentDraft()?.number||1;
    }
    $(id).showModal();
    lockScroll();
  }
  let scrollLock=null;
  function lockScroll(){
    // Keep the page behind an open dialog still, including on iOS
    const open=document.querySelector('dialog[open]');
    const body=document.body;
    if(open&&!scrollLock){
      scrollLock={y:window.scrollY||0};
      document.documentElement?.classList.add('modal-open');
      if(body?.style){
        body.style.top=`-${scrollLock.y}px`;
        body.classList.add('modal-open');
      }
    }else if(!open&&scrollLock){
      const y=scrollLock.y;
      scrollLock=null;
      document.documentElement?.classList.remove('modal-open');
      if(body?.style){
        body.classList.remove('modal-open');
        body.style.top='';
      }
      window.scrollTo?.(0,y);
    }
  }
  async function confirmAction(title,message,label='Conferma',{cancel='Annulla',tone='danger'}={}){
    if(confirming)return false;
    confirming=true;
    const dialog=$('confirm-dialog');
    $('confirm-title').textContent=title;
    $('confirm-message').textContent=message;
    $('confirm-accept').textContent=label;
    $('confirm-accept').className=tone;
    $('confirm-cancel').textContent=cancel;
    dialog.returnValue='cancel';
    dialog.showModal();
    lockScroll();
    return new Promise(resolve=>dialog.addEventListener('close',()=>{
      confirming=false;
      resolve(dialog.returnValue==='accept');
    },{
      once:true
    }));
  }
  // Back after a long pause: continue the same session or start a new training
  let idleAsking=false;
  async function checkIdleSession(){
    if(idleAsking||!state||!D.sessionIdle(state)||document.querySelector('dialog[open]'))return;
    idleAsking=true;
    try{
      const session=state.sessions.find(s=>s.id===state.meta.sessionId);
      const when=new Date(Number(state.meta.lastActivity)).toLocaleString('it-IT',{weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});
      const fresh=await confirmAction('Nuovo allenamento?',`L’ultima attività risale a ${when}${session?.title?` (sessione del ${session.title})`:''}. Vuoi continuare quella sessione o iniziarne una nuova?`,'Nuova sessione',{cancel:'Continua sessione',tone:'primary'});
      if(fresh&&ownAthlete())await startOwnSession();
      else if(fresh)openDialog('session-dialog');
      else await change(s=>D.touchSession(s));
    }finally{idleAsking=false;}
  }
  async function newOwnSession(){
    if(await confirmAction('Nuova sessione','Il numero delle serie riparte da 1. Le serie già salvate restano nello storico.','Avvia sessione',{tone:'primary'}))await startOwnSession();
  }
  async function startOwnSession(){
    const done=await change(s=>D.startSession(s,[s.meta.athleteId]),'Nuova sessione avviata.');
    if(!done)return;
    review=null;
    editing=false;
    $('menu-dialog').close();
    render();
  }
  function missText(n){
    return `${n} ${n===1?'errore':'errori'}`;
  }
  // Who is signed in and whether management is available, shown in the menu
  function renderMenu(){
    const m=state.meta,coach=Boolean(m.coachName&&m.cloudUrl&&m.apiToken);
    $('athlete-access-open').hidden=Boolean(m.athleteId)||!adminConfig();
    $('menu-account').textContent=m.athleteId?`${ownAthlete().name} · accesso atleta`:coach?(m.coachAdmin?`${m.coachName} · amministratore`:m.coachName):m.adminToken?'Amministratore · scegli il tuo nome in Il mio accesso':'Nessun accesso: apri Il mio accesso';
    $('admin-open').hidden=!adminEnabled();
  }
  function fillSettings(){
    const m=state.meta;
    for(const [input,key]of [['coach-name','coachName'],['cloud-url','cloudUrl'],['api-token','apiToken'],['shot-limit','shotLimit'],['shot-color-select','shotColor']])$(input).value=m[key]??'';
    const coach=Boolean(m.coachName&&m.cloudUrl&&m.apiToken);
    $('access-status').textContent=coach?(m.coachAdmin?`${m.coachName} · amministratore`:m.coachName):m.adminToken?'Amministratore':'Nessun allenatore';
    $('access-help').textContent=coach?(m.coachAdmin?'Accesso allenatore con gestione degli allenatori.':'Accesso allenatore configurato su questo dispositivo.'):m.adminToken?'Scegli il tuo nome: firma le tue serie e completa l’accesso.':'Attiva il tuo collegamento personale in Accesso e sincronizzazione.';
    $('identity-open').hidden=!needsIdentity();
    if(m.athleteId){
      $('access-status').textContent=ownAthlete().name;
      $('access-help').textContent='Accesso atleta: su questo dispositivo vedi e registri solo le tue serie.';
    }
    $('connection-result').textContent='';
    renderRoster();
  }
  function offerAccess(candidate){
    if(activatingAccess)return notify('Attendi il completamento dell’attivazione.');
    accessCandidate=candidate;
    const admin=candidate.role==='admin',athlete=candidate.role==='athlete';
    $('access-facts').hidden=!athlete;
    $('access-title').textContent=admin?'Abilita amministrazione':'Attiva accesso allenatore';
    $('access-description').textContent=admin?'Potrai gestire e distribuire gli accessi degli allenatori da questo dispositivo. La firma delle tue serie resta quella già configurata.':`Configura questo dispositivo per ${candidate.coachName}. Gli atleti saranno scaricati automaticamente.`;
    $('access-pending').textContent=admin?'Il collegamento amministratore va conservato soltanto da te.':state.outbox.length?`Sono presenti ${state.outbox.length} operazioni da inviare. Le serie già firmate conservano il proprio allenatore; quelle senza firma useranno ${candidate.coachName}.`:'Sessioni, serie e bozze presenti sul dispositivo saranno conservate.';
    if(athlete){
      $('access-title').textContent=`Ciao ${candidate.coachName}`;
      $('access-description').textContent='Questo link è il tuo accesso personale: niente password da ricordare.';
      $('access-pending').textContent='';
    }
    $('access-error').hidden=true;
    openDialog('access-dialog');
  }
  // An administrator still without a name to sign the series with
  function needsIdentity(){
    const m=state.meta;
    return Boolean(!m.athleteId&&m.adminToken&&m.adminUrl&&!(m.coachName&&m.cloudUrl&&m.apiToken));
  }
  // Recovery key from the Google project first, otherwise the key of this coach
  function adminConfig(){
    const m=state.meta;
    if(m.adminToken&&m.adminUrl)return {cloudUrl:m.adminUrl,apiToken:m.adminToken,master:true};
    if(m.cloudUrl&&m.apiToken)return {cloudUrl:m.cloudUrl,apiToken:m.apiToken,master:false};
    return null;
  }
  function adminEnabled(){
    const config=adminConfig();
    return Boolean(config&&(config.master||state.meta.coachAdmin));
  }
  function renderAdmin(){
    const enabled=adminEnabled();
    $('admin-login').hidden=enabled;
    $('admin-panel').hidden=!enabled;
    $('admin-logout').hidden=!state.meta.adminToken;
    $('admin-create').disabled=adminBusy;
    $('admin-refresh').disabled=adminBusy;
    if(!enabled){$('admin-coaches').replaceChildren();return;}
    $('admin-coaches').replaceChildren(...(adminCoaches.length?adminCoaches.map(coach=>{
      const li=node('li'),name=node('h3',`${coach.name}${coach.you?' (tu)':''}`),status=node('p',`${coach.active?'Accesso attivo':'Accesso revocato'}${coach.admin?' · amministratore':''}`,{class:`coach-status${coach.active?'':' revoked'}`});
      const key=node('p',`Chiave associata: …${coach.keyHint}`,{class:'coach-key'});
      const actions=node('div',undefined,{class:'coach-actions'});
      if(coach.active){
        const use=button('Usa su questo dispositivo',()=>{
          const link=D.invitationLink({coachName:coach.name,apiToken:coach.token,cloudUrl:adminConfig().cloudUrl},location.href);
          offerAccess(D.invitation(link));
        });
        use.dataset.action='use-access';
        actions.append(use);
        actions.append(button('Condividi accesso',()=>shareAccess(coach),'primary'));
        actions.append(button('Mostra chiave',e=>{
          const shown=key.dataset.shown==='true';
          key.textContent=shown?`Chiave associata: …${coach.keyHint}`:`Chiave di ${coach.name}: ${coach.token}`;
          key.dataset.shown=String(!shown);
          e.currentTarget.textContent=shown?'Mostra chiave':'Nascondi chiave';
        }));
      }
      actions.append(button(coach.active?'Rigenera accesso':'Crea nuovo accesso',async()=>{
        if(!await confirmAction('Nuovo collegamento',`Generare un nuovo accesso per ${coach.name}? I collegamenti precedenti smetteranno di funzionare. Le serie già raccolte restano sui dispositivi.`,'Genera nuovo accesso'))return;
        const config=adminConfig(),result=await adminRequest('admin.rotate',{id:coach.id});
        if(!result)return;
        const updated=adminCoaches.find(c=>c.id===coach.id);
        // Own key rotated with the coach access: keep this device working with the new key
        if(updated?.you&&!config.master&&updated.token)await change(s=>{s.meta.apiToken=updated.token;});
        else if(config.master)await keepOwnKey(config,adminCoaches);
        if(updated)shareAccess(updated);
      }));
      if(coach.active&&!coach.you)actions.append(button(coach.admin?'Togli gestione':'Rendi amministratore',async()=>{
        const promote=!coach.admin;
        if(await confirmAction(promote?'Rendi amministratore':'Togli gestione',promote?`${coach.name} potrà aggiungere, rigenerare e revocare gli accessi degli allenatori.`:`${coach.name} resterà allenatore ma non potrà più gestire gli accessi.`,promote?'Rendi amministratore':'Togli gestione'))await adminRequest(promote?'admin.promote':'admin.demote',{id:coach.id});
      }));
      if(coach.active&&!coach.you)actions.append(button('Revoca accesso',async()=>{
        if(await confirmAction('Revoca accesso',`Bloccare l’accesso di ${coach.name}? I prossimi invii saranno rifiutati. Le serie già salvate restano conservate.`,'Revoca'))await adminRequest('admin.revoke',{id:coach.id});
      },'text-button danger-text'));
      for(const b of actions.children)b.disabled=adminBusy;
      li.append(name,status,key,actions);
      return li;
    }):[node('li','Non ci sono ancora allenatori. Aggiungi il primo qui sopra.')]));
  }
  // The recovery key reads the current coach keys: replace the one of this device when it was regenerated
  async function keepOwnKey(config,coaches){
    const m=state.meta,own=coaches.find(c=>c.active&&c.token&&c.name===m.coachName);
    if(!own||m.athleteId||m.cloudUrl!==config.cloudUrl||m.apiToken===own.token)return false;
    return Boolean(await change(s=>{s.meta.apiToken=own.token;}));
  }
  // Runs a Google request and retries once if the coach key of an administrator was regenerated
  async function withOwnKey(task){
    try{return await task();}
    catch(error){
      const config=adminConfig();
      if(!config?.master||!/^Accesso allenatore/.test(error.message))throw error;
      const data=await sync.request(config,{action:'admin.list'}).catch(()=>null);
      if(!Array.isArray(data?.coaches)||!await keepOwnKey(config,data.coaches))throw error;
      return task();
    }
  }
  async function adminRequest(action,extra={}){
    if(adminBusy)return null;
    if(!navigator.onLine){$('admin-status').textContent='Serve una connessione per gestire gli accessi. La registrazione dei colpi resta disponibile offline.';return null;}
    adminBusy=true;
    $('admin-status').textContent='Aggiornamento accessi…';
    renderAdmin();
    const config=adminConfig();
    try{
      if(!config)throw Error('Attiva prima il tuo accesso allenatore.');
      const data=await sync.request(config,{action,...extra});
      const now=adminConfig();
      if(!now||now.apiToken!==config.apiToken||now.cloudUrl!==config.cloudUrl)throw Error('L’accesso è cambiato. Riapri la gestione.');
      if(!Array.isArray(data.coaches))throw Error('Aggiorna il servizio Google per usare la gestione allenatori.');
      adminCoaches=data.coaches;
      if(!config.master&&!state.meta.coachAdmin)await change(s=>{s.meta.coachAdmin=true;});
      $('admin-status').textContent=`${adminCoaches.length} allenatori · ${adminCoaches.filter(c=>c.active).length} accessi attivi`;
      return data;
    }catch(error){
      // A coach without management rights: remember it and offer the recovery link
      if(config&&!config.master&&error.serverVersion>=3&&/amministratore non valido/i.test(error.message)){
        if(state.meta.coachAdmin)await change(s=>{s.meta.coachAdmin=false;});
        $('admin-status').textContent='Il tuo accesso non ha la gestione degli allenatori. Chiedi a un amministratore di abilitarla, oppure usa il collegamento di recupero del progetto Google.';
      }else if(error.server&&error.serverVersion<3)$('admin-status').textContent=D.outdatedService(config.cloudUrl);
      else $('admin-status').textContent=error.message;
      return null;
    }
    finally{adminBusy=false;renderAdmin();}
  }
  // First server version with the athletes' links
  const ATHLETES_VERSION=5;
  let shareBack='admin-dialog';
  function shareAccess(person,role='coach'){
    const athlete=role==='athlete';
    shareBack=athlete?'athlete-access-dialog':'admin-dialog';
    $('share-title').textContent=`Accesso di ${person.name}`;
    $('share-description').textContent=athlete?'Manda questo link all’atleta. Lo apre, conferma e trova le sue statistiche. Su iPhone e iPad: prima aggiunge l’app alla schermata Home, poi incolla lì il link in Menu → Il mio accesso.':'Invia questo collegamento all’allenatore. Lo apre, conferma l’attivazione e trova l’app già configurata.';
    $('share-note').textContent=athlete?'Chi ha questo link vede e registra le serie di questo atleta.':'Chi riceve questo collegamento può usare l’accesso dell’allenatore indicato.';
    $('share-back').textContent=athlete?'Torna agli atleti':'Torna agli allenatori';
    $('share-link').value=D.invitationLink({role,coachName:person.name,apiToken:person.token,cloudUrl:adminConfig().cloudUrl},location.href);
    $('share-native').hidden=typeof navigator.share!=='function';
    openDialog('share-dialog');
  }
  // Any coach can create and revoke the athletes' links
  function renderAthleteLinks(){
    $('athlete-access-list').replaceChildren(...athleteLinks.map(a=>{
      const li=node('li'),info=node('p');
      const seen=a.lastSeen?new Date(`${a.lastSeen}T12:00:00`).toLocaleDateString('it-IT',{day:'numeric',month:'long'}):'';
      info.append(node('strong',a.name),node('small',a.missing?'Non è più in Anagrafica: revoca il link':!a.active?'Nessun accesso':seen?`Ultimo accesso: ${seen}`:'Link creato, non ancora aperto'));
      li.append(info);
      if(!a.active)li.append(button('Crea link',async()=>{
        if(!await athleteRequest('athletes.create',{id:a.id}))return;
        const created=athleteLinks.find(x=>x.id===a.id);
        if(created?.active)shareAccess(created,'athlete');
      },'primary'));
      else{
        if(!a.missing)li.append(button('Mostra link',()=>shareAccess(a,'athlete')));
        li.append(button('Revoca',async()=>{
          if(await confirmAction('Revoca accesso',`Il link di ${a.name} smette di funzionare. Le serie già salvate restano e potrai creare un nuovo link.`,'Revoca'))await athleteRequest('athletes.revoke',{id:a.id});
        },'text-button danger-text'));
      }
      for(const b of li.querySelectorAll('button'))b.disabled=adminBusy;
      return li;
    }));
  }
  async function athleteRequest(action,extra={}){
    if(adminBusy)return false;
    const status=$('athlete-access-status'),config=adminConfig();
    if(!navigator.onLine){status.textContent='Serve una connessione per gestire i link.';return false;}
    adminBusy=true;
    status.textContent='Aggiornamento…';
    renderAthleteLinks();
    try{
      const data=await sync.request(config,{action,...extra});
      if(!Array.isArray(data.athletes))throw Error(D.outdatedService(config.cloudUrl));
      athleteLinks=data.athletes;
      status.textContent=athleteLinks.length?`${athleteLinks.length} atleti, ${athleteLinks.filter(a=>a.active).length} con un link attivo`:'Nessun atleta in Anagrafica.';
      return true;
    }catch(error){
      // An old script does not know these actions and blames the access instead
      status.textContent=error.name==='AbortError'?'Il servizio Google non ha risposto in tempo. Riprova.':error.server&&error.serverVersion<ATHLETES_VERSION?D.outdatedService(config.cloudUrl):error.message;
      return false;
    }finally{adminBusy=false;renderAthleteLinks();}
  }
  $('athlete-access-open').addEventListener('click',()=>{
    athleteLinks=[];
    openDialog('athlete-access-dialog');
    renderAthleteLinks();
    return athleteRequest('athletes.list');
  });
  $('access-form').addEventListener('submit',e=>{
    e.preventDefault();
    const value=$('access-link').value;
    $('access-link').value='';
    try{offerAccess(D.invitation(value));}catch(error){showError(error);}
  });
  $('admin-login-form').addEventListener('submit',e=>{
    e.preventDefault();
    const value=$('admin-link').value;
    $('admin-link').value='';
    try{const invite=D.invitation(value);if(invite.role!=='admin')throw Error('Questo è un collegamento personale. Per gestire gli accessi serve quello amministratore.');offerAccess(invite);}catch(error){showError(error);}
  });
  $('access-dialog').addEventListener('close',()=>{accessCandidate=null;});
  $('access-activate').addEventListener('click',async()=>{
    if(!accessCandidate||activatingAccess)return;
    const candidate=accessCandidate,admin=candidate.role==='admin',athlete=candidate.role==='athlete';
    activatingAccess=true;
    $('access-activate').disabled=true;
    $('access-error').hidden=true;
    try{
      if(!navigator.onLine)throw Error('Collegati a Internet per la prima attivazione. Poi potrai registrare i colpi offline.');
      if(!admin&&state.outbox.length&&state.meta.cloudUrl&&state.meta.cloudUrl!==candidate.cloudUrl)throw Error('Ci sono serie da inviare al servizio precedente. Sincronizzale prima di cambiare destinazione.');
      const data=await sync.request(candidate,{action:admin?'admin.list':'roster',inserts:[],deletes:[]});
      if(accessCandidate!==candidate||!$('access-dialog').open)return;
      if(admin&&!Array.isArray(data.coaches))throw Error('Aggiorna il codice Google Apps Script per abilitare la gestione.');
      if(athlete){
        if(!data.athlete)throw Error('Lo script Google non riconosce ancora gli atleti. Avvisa il tuo allenatore.');
        const own=await change(s=>{
          if(s.meta.syncLease?.until>Date.now())throw Error('Attendi la fine della sincronizzazione e riprova.');
          D.activateAthlete(s,data.athlete,{coachName:data.coach,cloudUrl:candidate.cloudUrl,apiToken:candidate.apiToken});
        });
        // The reason is in the notice inside the dialog
        if(!own)return;
        $('access-dialog').close();
        location.href='stats.html';
        return;
      }
      if(!admin){
        await saveCoachAccess(candidate,data);
        return;
      }
      if(ownAthlete())throw Error('Questo dispositivo è di un atleta: la gestione va attivata su quello di un allenatore.');
      const done=await change(s=>{s.meta.adminUrl=candidate.cloudUrl;s.meta.adminToken=candidate.apiToken;});
      if(!done)return;
      $('access-dialog').close();
      adminCoaches=data.coaches;
      if(needsIdentity()){openDialog('identity-dialog');$('identity-status').textContent='';renderIdentity();return;}
      openDialog('admin-dialog');$('admin-status').textContent='Gestione abilitata su questo dispositivo.';renderAdmin();
    }catch(error){
      $('access-error').textContent=!athlete||!error.server?error.message:error.serverVersion<ATHLETES_VERSION?'Il servizio Google non riconosce ancora gli atleti. Avvisa il tuo allenatore.':/^Accesso allenatore/.test(error.message)?'Questo link non è più valido. Chiedi un nuovo link al tuo allenatore.':error.message;
      $('access-error').hidden=false;
    }
    finally{activatingAccess=false;$('access-activate').disabled=false;}
  });
  // Signs this device with a coach key and downloads the athletes
  async function saveCoachAccess(candidate,data){
    if(ownAthlete()&&state.outbox.length)throw Error('Ci sono serie dell’atleta da inviare. Sincronizzale prima di cambiare accesso.');
    if(data.coach!==candidate.coachName)throw Error('La firma del collegamento non corrisponde al servizio. Chiedi un nuovo collegamento all’amministratore.');
    const roster=D.roster(data.roster);
    const done=await change(s=>{
      if(s.meta.syncLease?.until>Date.now())throw Error('Attendi la fine della sincronizzazione e riprova.');
      if(s.outbox.length&&s.meta.cloudUrl&&s.meta.cloudUrl!==candidate.cloudUrl)throw Error('Sincronizza le serie pendenti prima di cambiare destinazione.');
      Object.assign(s.meta,{coachName:data.coach,cloudUrl:candidate.cloudUrl,apiToken:candidate.apiToken,coachAdmin:data.admin===true,athleteId:''});
      D.mergeRoster(s,roster);
    });
    if(!done)return false;
    for(const id of ['access-dialog','identity-dialog'])if($(id).open)$(id).close();
    fillSettings();
    notify(`Accesso attivato per ${data.coach}. Scegli i presenti in Nuova sessione.`);
    sync.schedule();
    return true;
  }
  // The administrator picks a name once: from then on this device also has everything a coach has
  let identityBusy=false;
  function renderIdentity(){
    const coaches=adminCoaches.filter(c=>c.active&&c.token).sort((a,b)=>Number(b.admin===true)-Number(a.admin===true));
    $('identity-list').hidden=!coaches.length;
    $('identity-list').replaceChildren(...coaches.map(coach=>{
      const li=node('li'),pick=button(coach.name,()=>chooseIdentity({id:coach.id}),'presence');
      pick.disabled=identityBusy;
      li.append(pick);
      return li;
    }));
    $('identity-create').disabled=identityBusy;
  }
  async function identityRequest(task){
    if(identityBusy)return;
    identityBusy=true;
    $('identity-status').textContent='Collegamento a Google…';
    renderIdentity();
    const config=adminConfig();
    try{
      if(!navigator.onLine)throw Error('Serve una connessione solo per questa scelta. Poi potrai registrare anche offline.');
      await task(async(action,extra={})=>{
        const data=await sync.request(config,{action,...extra});
        if(!Array.isArray(data.coaches))throw Error(D.outdatedService(config.cloudUrl));
        adminCoaches=data.coaches;
      },config);
    }catch(error){
      $('identity-status').textContent=error.name==='AbortError'?'Il servizio Google non ha risposto in tempo. Riprova.':error.server&&error.serverVersion<3?D.outdatedService(config.cloudUrl):error.message;
    }finally{
      identityBusy=false;
      renderIdentity();
    }
  }
  function openIdentity(){
    adminCoaches=[];
    openDialog('identity-dialog');
    return identityRequest(async list=>{
      await list('admin.list');
      $('identity-status').textContent='';
    });
  }
  function chooseIdentity({id,name}){
    return identityRequest(async(manage,config)=>{
      const same=c=>id?c.id===id:c.name.toLocaleLowerCase('it')===name.toLocaleLowerCase('it');
      if(!id)await manage('admin.create',{name});
      let coach=adminCoaches.find(same);
      // The personal link of an administrator also manages the coaches, on any device
      if(coach&&!coach.admin){
        await manage('admin.promote',{id:coach.id});
        coach=adminCoaches.find(same);
      }
      if(!coach?.active||!coach.token)throw Error('Allenatore non trovato. Aggiorna l’elenco.');
      const candidate={coachName:coach.name,cloudUrl:config.cloudUrl,apiToken:coach.token};
      const saved=await saveCoachAccess(candidate,await sync.request(candidate,{action:'roster',inserts:[],deletes:[]}));
      if(!saved)$('identity-status').textContent='';
    });
  }
  $('identity-open').addEventListener('click',openIdentity);
  $('identity-form').addEventListener('submit',e=>{
    e.preventDefault();
    const name=$('identity-name').value.trim();
    if(!name)return;
    return chooseIdentity({name});
  });
  $('admin-open').addEventListener('click',()=>{
    openDialog('admin-dialog');renderAdmin();
    $('admin-status').textContent='';
    // A coach discovers here whether an administrator granted management
    if(adminConfig())adminRequest('admin.list');
  });
  $('admin-refresh').addEventListener('click',()=>adminRequest('admin.list'));
  $('admin-create-form').addEventListener('submit',async e=>{
    e.preventDefault();
    const name=$('admin-coach-name').value.trim();
    if(!name)return;
    if(await adminRequest('admin.create',{name})){
      $('admin-coach-name').value='';
      const coach=adminCoaches.find(c=>c.name.toLocaleLowerCase('it')===name.toLocaleLowerCase('it'));
      if(coach)shareAccess(coach);
    }
  });
  $('admin-logout').addEventListener('click',async()=>{
    if(!await confirmAction('Disattiva gestione','Rimuovere l’accesso amministratore da questo dispositivo? Gli allenatori mantengono i loro accessi. Per riabilitarlo servirà il tuo collegamento amministratore.','Disattiva'))return;
    if(await change(s=>{s.meta.adminToken='';s.meta.adminUrl='';})){
      adminCoaches=[];renderAdmin();$('admin-status').textContent='Accesso amministratore rimosso da questo dispositivo.';
    }
  });
  $('share-copy').addEventListener('click',async()=>{
    try{
      if(!navigator.clipboard?.writeText)throw Error('Tieni premuto sul collegamento e scegli Copia.');
      await navigator.clipboard.writeText($('share-link').value);notify('Collegamento copiato. Puoi incollarlo in un messaggio.');
    }catch(error){$('share-link').select();showError(error);}
  });
  $('share-native').addEventListener('click',async()=>{
    try{await navigator.share({title:$('share-title').textContent,text:'Apri il collegamento e conferma per configurare Biathlon Tracker.',url:$('share-link').value});}
    catch(error){if(error.name!=='AbortError')showError(error);}
  });
  $('share-back').addEventListener('click',()=>{openDialog(shareBack);if(shareBack==='admin-dialog')renderAdmin();else renderAthleteLinks();});
  function accessConfig(){
    return {coachName:$('coach-name').value.trim(),cloudUrl:D.syncUrl($('cloud-url').value),apiToken:$('api-token').value.trim()};
  }
  $('connection-check').addEventListener('click',async()=>{
    $('connection-check').disabled=true;
    $('connection-result').textContent='Verifica in corso…';
    try{
      if(!navigator.onLine)throw Error('Serve una connessione per verificare l’accesso a Google. I dati locali restano disponibili.');
      const config=accessConfig();
      if(!config.coachName)throw Error('Attiva il tuo accesso allenatore per verificare la destinazione delle serie.');
      const result=await sync.request(config,{action:'connection'});
      if(!result.databaseSheet)throw Error('Aggiorna il codice Google Apps Script alla versione attuale per verificare il foglio di destinazione.');
      $('connection-result').textContent=`Accesso verificato per ${result.coach}. Destinazione delle serie: ${result.databaseSheet}. Salva le impostazioni se hai modificato i campi.`;
    }catch(error){$('connection-result').textContent=error.message;}
    finally{$('connection-check').disabled=false;}
  });
  function renderRoster(){
    $('roster-list').replaceChildren(...sortedRoster().map(a=>{
      const present=state.meta.activeIds.includes(a.id);
      const li=node('li'),name=button(a.name,()=>togglePresence(a),'presence'),remove=button('Rimuovi',async()=>{
        if(!await confirmAction('Rimuovi atleta',`Rimuovere ${a.name} dall’anagrafica locale? Le sue serie e bozze resteranno nello storico.`,'Rimuovi'))return;
        const result=await change(s=>{
          s.meta.roster=s.meta.roster.filter(x=>x.id!==a.id);
          s.meta.activeIds=s.meta.activeIds.filter(x=>x!==a.id);
          if(s.meta.currentAthleteId===a.id)s.meta.currentAthleteId=presentAthletes(s)[0]?.id||'';
          D.draft(s);
        },'Atleta rimosso. Storico e bozze conservati.');
        if(result)renderRoster();
      },'text-button danger-text');
      remove.setAttribute('aria-label',`Rimuovi ${a.name}`);
      name.setAttribute('aria-pressed',String(present));
      li.append(name,remove);
      return li;
    }));
  }
  // Late arrivals and early leavers, without starting a new session
  async function togglePresence(a){
    const done=await change(s=>{
      const m=s.meta,present=m.activeIds.includes(a.id);
      if(present&&m.activeIds.length===1)throw Error('La sessione deve avere almeno un atleta.');
      m.activeIds=present?m.activeIds.filter(id=>id!==a.id):[...m.activeIds,a.id];
      if(!m.activeIds.includes(m.currentAthleteId))m.currentAthleteId=presentAthletes(s)[0].id;
      D.draft(s);
    });
    if(done)renderRoster();
  }
  function fillSession(){
    $('session-checklist').replaceChildren(...sortedRoster().map(a=>{
      const label=node('label'),input=node('input');
      input.type='checkbox';
      input.value=a.id;
      input.checked=state.meta.activeIds.includes(a.id);
      label.append(input,node('span',a.name));
      return label;
    }));
    if(!state.meta.roster.length)$('session-checklist').append(node('p','Aggiungi prima gli atleti da Menu → Atleti.'));
  }
  function fillHistory(){
    const sessions=[{
      id:'all',name:'Tutte le sessioni'
    },...state.sessions.slice().sort((a,b)=>b.startedAt.localeCompare(a.startedAt)).map(s=>({
      id:s.id,name:s.title
    }))];
    const old=$('history-session').value;
    setSelect($('history-session'),sessions,sessions.some(s=>s.id===old)?old:'all');
    const map=new Map(state.series.map(s=>[s.athleteId,s.athlete]));
    for(const a of state.meta.roster)map.set(a.id,a.name);
    const athletes=[{
      id:'all',name:'Tutti gli atleti'
    },...Array.from(map,([id,name])=>({
      id,name
    }))];
    const oldAthlete=$('history-athlete').value;
    setSelect($('history-athlete'),athletes,athletes.some(a=>a.id===oldAthlete)?oldAthlete:'all');
    renderHistory();
  }
  function renderHistory(){
    const session=$('history-session').value,athlete=$('history-athlete').value;
    const rows=state.series.filter(r=>(session==='all'||r.sessionId===session)&&(athlete==='all'||r.athleteId===athlete)).sort((a,b)=>b.timestamp.localeCompare(a.timestamp));
    $('history-list').replaceChildren(...rows.map(r=>{
      const li=node('li'),info=node('div',undefined,{
        class:'record-info'
      }),buttons=node('div',undefined,{
        class:'record-buttons'
      });
      info.append(node('strong',`${r.athlete} · ${r.series} · ${r.type}`),node('small',`${new Date(r.timestamp).toLocaleString('it-IT')} · ${missText(r.shots.filter(s=>s.esito!=='Bersaglio').length)} su ${r.shots.length}`));
      buttons.append(button('Apri',()=>{
        review=r.id;
        editing=false;
        $('history-dialog').close();
        render();
        $('target-box').scrollIntoView({
          block:'start'
        });
      }),button('Modifica',async()=>{
        const result=await change(s=>D.editSeries(s,r.id),'Correzione aperta. L’originale sarà sostituito soltanto al salvataggio.');
        if(result){
          review=null;
          // The tablet picks shots from the numbers row, without an editing mode
          editing=!wide();
          selectedShot=0;
          $('history-dialog').close();
          render();
        }
      }),button('Elimina',async()=>{
        if(!await confirmAction('Elimina serie',`Eliminare ${r.series} di ${r.athlete}? La cancellazione sarà inviata quando la rete è disponibile.`,'Elimina'))return;
        const done=await change(s=>D.removeSeries(s,r.id),'Serie eliminata sul dispositivo.');
        if(done)sync.schedule();
      },'text-button danger-text'));
      li.append(info,buttons);
      return li;
    }));
    if(!rows.length)$('history-list').append(node('li','Nessuna serie per questa selezione.'));
    const drafts=Object.values(state.meta.drafts).filter(d=>d.shots.length&&(session==='all'||d.sessionId===session)&&(athlete==='all'||d.athleteId===athlete));
    $('draft-list').replaceChildren(...drafts.map(d=>{
      const li=node('li'),name=state.meta.roster.find(a=>a.id===d.athleteId)?.name||d.athleteName||state.series.find(s=>s.athleteId===d.athleteId)?.athlete||'Atleta archiviato';
      li.append(node('span',`${name} · ${d.number}${d.position} · ${d.shots.length} colpi`),button('Riprendi',async()=>{
        const done=await change(s=>{
          const saved=s.meta.drafts[d.key];
          if(!saved)throw Error('Bozza non trovata.');
          if(!s.meta.roster.some(a=>a.id===d.athleteId))s.meta.roster.push({
            id:d.athleteId,name
          });
          if(!s.meta.activeIds.includes(d.athleteId))s.meta.activeIds.push(d.athleteId);
          s.meta.sessionId=d.sessionId;
          D.setContext(s,d.athleteId,d.mode,d.position);
        });
        if(done){
          review=null;
          editing=false;
          $('history-dialog').close();
          render();
        }
      }));
      return li;
    }));
    if(!drafts.length)$('draft-list').append(node('li','Nessuna bozza da riprendere.'));
  }
  function renderSummary(){
    const groups=new Map();
    for(const r of state.series){
      const k=JSON.stringify([r.athleteId,r.position,r.type]);
      if(!groups.has(k))groups.set(k,{
        name:r.athlete,position:r.position,type:r.type,series:0,shots:0,hits:0
      });
      const g=groups.get(k);
      g.series++;
      g.shots+=r.shots.length;
      g.hits+=r.shots.filter(s=>s.esito==='Bersaglio').length;
    }
    $('summary-list').replaceChildren(...Array.from(groups.values(),g=>{
      const card=node('article',undefined,{
        class:'summary-card'
      });
      card.append(node('strong',g.name),node('p',`${g.position==='T'?'Terra':'Piedi'} · ${g.type}`),node('p',`${g.series} serie · ${missText(g.shots-g.hits)} su ${g.shots} · ${g.shots?Math.round(g.hits/g.shots*100):0}%`));
      return card;
    }));
    if(!groups.size)$('summary-list').append(node('p','Il riepilogo comparirà dopo la prima serie salvata.'));
  }
  function openWind(){
    const d=currentDraft();
    if(!d||review||locked)return;
    windChoice=D.windFrom(d.wind.dir,tiltOf(d.wind));
    windTouched=false;
    windTarget=context();
    drawWind();
    openDialog('wind-dialog');
  }
  function chooseWind(dir,deg){
    windChoice=D.windFrom(dir,deg);
    windTouched=true;
    drawWind();
  }
  function drawWind(){
    dialogRose(windChoice.dir);
    dialogDial.set([windChoice.deg]);
  }
  function coords(e){
    const rect=$('target-box').getBoundingClientRect();
    return {
      x:Math.max(0,Math.min(400,(e.clientX-rect.left)/rect.width*400)),y:Math.max(0,Math.min(440,(e.clientY-rect.top)/rect.height*440))
    };
  }
  function resetGesture(){
    clearTimeout(holdTimer);
    gesture=null;
    $('aim-preview').hidden=true;
  }
  $('target-box').addEventListener('pointerdown',e=>{
    if(gesture){
      resetGesture();
      renderShots();
      return;
    }
    hideMessage();
    if(busy||locked||review||e.isPrimary===false||e.button>0)return;
    const d=currentDraft();
    if(!d){
      notify('Aggiungi gli atleti nel menu e avvia una sessione.');
      return;
    }
    gesture={
      pointerId:e.pointerId,startX:e.clientX,startY:e.clientY,...coords(e),...context(),index:selectedShot,editing,drift:false
    };
    if(editing){
      $('target-box').setPointerCapture(e.pointerId);
      previewAim(e);
      return;
    }
    const i=shotUnder(e);
    if(i<0)return;
    // A quick tap adds a shot here, holding picks up the existing one
    const g=gesture;
    $('target-box').setPointerCapture(e.pointerId);
    holdTimer=setTimeout(()=>pickUp(g,i),HOLD);
  });
  function shotUnder(e){
    const rect=$('target-box').getBoundingClientRect();
    let best=-1,min=GRAB;
    currentDraft().shots.forEach((s,i)=>{
      const far=Math.hypot(rect.left+s.x/400*rect.width-e.clientX,rect.top+s.y/440*rect.height-e.clientY);
      if(far<=min){min=far;best=i;}
    });
    return best;
  }
  function pickUp(g,i){
    const s=currentDraft()?.shots[i],rect=$('target-box').getBoundingClientRect();
    if(gesture!==g||g.drift||busy||!s)return;
    // Keep the grip point, so the shot does not jump under the finger
    Object.assign(g,{held:true,index:i,gripX:rect.left+s.x/400*rect.width-g.startX,gripY:rect.top+s.y/440*rect.height-g.startY});
    renderShots();
  }
  function aimed(e,g){
    return g?.held?{clientX:e.clientX+g.gripX,clientY:e.clientY+g.gripY}:e;
  }
  function previewAim(event){
    const e=aimed(event,gesture),p=coords(e),rect=$('target-box').getBoundingClientRect(),aim=$('aim-preview');
    // The lens helps on phones, where the finger covers more of the target
    aim.hidden=wide();
    aim.style.left=`${Math.max(48,Math.min(rect.width-48,e.clientX-rect.left))}px`;
    aim.style.top=`${Math.max(112,e.clientY-rect.top)}px`;
    const svg=svgNode('svg',{viewBox:`${p.x-20} ${p.y-20} 40 40`}),shape=(tag,attrs)=>svg.append(svgNode(tag,attrs)),prone=state.meta.currentPos==='T';
    shape('rect',{
      x:0,y:0,width:400,height:440,fill:'#f6f8fa'
    });
    shape('circle',{
      cx:200,cy:220,r:180,fill:prone?'#343d47':'#000'
    });
    shape('line',{
      x1:20,y1:220,x2:380,y2:220,stroke:'#bec4c5','stroke-width':1
    });
    shape('line',{
      x1:200,y1:40,x2:200,y2:400,stroke:'#bec4c5','stroke-width':1
    });
    shape('circle',{
      cx:200,cy:220,r:70.4,fill:prone?'#000':'none',stroke:'white','stroke-width':.8
    });
    for(const s of currentDraft()?.shots||[])shape('circle',{
      cx:s.x,cy:s.y,r:2,fill:s.esito==='Bersaglio'?'#2fc98b':'#ff5c5c',stroke:'white','stroke-width':.5
    });
    shape('path',{
      d:`M ${p.x-6} ${p.y} h 12 M ${p.x} ${p.y-6} v 12`,stroke:'#1a85ff','stroke-width':1.4
    });
    aim.replaceChildren(svg);
    const list=D.clone(currentDraft()?.shots||[]);
    if(list[gesture.index])list[gesture.index]=D.shot(p.x,p.y,state.meta.currentPos,gesture.index+1);
    renderShots(list);
  }
  $('target-box').addEventListener('pointermove',e=>{
    if(!gesture||gesture.pointerId!==e.pointerId)return;
    const far=Math.hypot(e.clientX-gesture.startX,e.clientY-gesture.startY);
    if(gesture.held){
      if(far>4)gesture.dragged=true;
      if(gesture.dragged)previewAim(e);
      return;
    }
    if(far>12)clearTimeout(holdTimer);
    if(far>20)gesture.drift=true;
    if(gesture.editing)previewAim(e);
  });
  $('target-box').addEventListener('pointerup',async e=>{
    if(!gesture||gesture.pointerId!==e.pointerId)return;
    const g=gesture,p=coords(aimed(e,g)),moving=g.editing||g.held;
    resetGesture();
    if($('target-box').hasPointerCapture(e.pointerId))$('target-box').releasePointerCapture(e.pointerId);
    if(busy||locked||review||(!moving&&g.drift)||(g.held&&!g.dragged)){
      renderShots();
      return;
    }
    if(!moving&&wide()&&currentDraft()?.shots.length>=state.meta.shotLimit){
      renderShots();
      notify(ownAthlete()?'Serie già completa: salvala per continuare.':'Serie già completa: salva o tocca un atleta.');
      return;
    }
    // On the tablet one placement ends the move
    if(wide())editing=false;
    await change(s=>{
      if(moving){
        const d=D.checkedDraft(s,g.key,g.version);
        if(!d.shots[g.index])throw Error('Colpo non trovato.');
        d.shots[g.index]=D.shot(p.x,p.y,d.position,g.index+1);
        d.version++;
      }else D.addShot(s,p.x,p.y,g.key,g.version);
    });
  });
  $('target-box').addEventListener('pointercancel',()=>{
    resetGesture();
    renderShots();
  });
  $('target-box').addEventListener('lostpointercapture',()=>{
    resetGesture();
    renderShots();
  });
  $('target-box').addEventListener('contextmenu',e=>e.preventDefault());
  // Phones scroll over the target: keep the page still while a shot is being moved
  $('target-box').addEventListener('touchmove',e=>{
    if(gesture?.held||gesture?.editing)e.preventDefault();
  },{passive:false});
  // Tablet: a full series saves itself when the coach moves on; partial ones and corrections stay open
  async function chooseAthlete(id){
    const d=currentDraft(),c=context();
    if(busy||locked||review)return;
    const full=Boolean(d&&!d.replacesId&&d.shots.length>=state.meta.shotLimit);
    showEveryone(false);
    editing=false;
    resetGesture();
    if(id===state.meta.currentAthleteId&&!full)return render();
    const done=await change(s=>{
      const saved=full?D.saveSeries(s,c.key,c.version):null;
      D.returnToLiveSession(s);
      D.setContext(s,id,s.meta.currentMode,s.meta.currentPos);
      return saved;
    },savedText);
    if(done?.value)seriesSaved(done.value);
  }
  function savedText(r){
    return r?`${r.athlete} · Serie ${r.series} salvata sul dispositivo.`:'';
  }
  function seriesSaved(r){
    lastSaved=r.id;
    render();
    sync.schedule();
  }
  $('athlete-select').addEventListener('change',e=>{
    const value=e.target.value;
    editing=false;
    change(s=>{
      // A resumed archived draft stays in the history; the new athlete uses the current session
      D.returnToLiveSession(s);
      D.setContext(s,value,s.meta.currentMode,s.meta.currentPos);
    },'Atleta selezionato. Le altre bozze sono conservate.');
  });
  async function changeCurrentSeriesContext(mode,position){
    const c=context(),source=currentDraft();
    editing=false;
    resetGesture();
    render();
    if(busy||locked||review||confirming)return;
    const destination=state.meta.drafts[D.key({...state.meta,currentMode:mode,currentPos:position})];
    let resolveDestinationVersion;
    if(source&&source.key!==destination?.key&&(source.shots.length||source.replacesId)&&destination&&(destination.shots.length||destination.replacesId)){
      const targetLabel=`${mode} · ${position==='T'?'Terra':'Piedi'} · Serie ${destination.number}`;
      const message=destination.shots.length
        ? `In ${targetLabel} ci sono già ${destination.shots.length} colpi. Salvare quella serie e spostare qui la serie corrente con i suoi ${source.shots.length} colpi?`
        : `In ${targetLabel} è aperta una correzione senza colpi. Annullare quella correzione, conservando l’originale nello storico, e spostare qui la serie corrente?`;
      if(!await confirmAction('Serie già iniziata',message,destination.shots.length?'Salva e sposta':'Sposta i colpi'))return;
      resolveDestinationVersion=destination.version;
    }
    const done=await change(s=>D.changeSeriesContext(s,mode,position,c.key,c.version,resolveDestinationVersion));
    if(done&&resolveDestinationVersion!==undefined)sync.schedule();
  }
  $('mode-select').addEventListener('change',e=>{
    return changeCurrentSeriesContext(e.target.value,state.meta.currentPos);
  });
  $('position-button').addEventListener('click',()=>{
    return changeCurrentSeriesContext(state.meta.currentMode,state.meta.currentPos==='T'?'P':'T');
  });
  $('prone-button').addEventListener('click',()=>changeCurrentSeriesContext(state.meta.currentMode,'T'));
  $('standing-button').addEventListener('click',()=>changeCurrentSeriesContext(state.meta.currentMode,'P'));
  function clearSeriesNotice(){
    const area=$('series-dialog').querySelector('.dialog-notice');
    if(!area)return;
    if($('notice').textContent===area.textContent){
      $('notice').textContent='';
      $('notice').hidden=true;
      $('notice').classList.remove('error');
    }
    area.remove();
  }
  $('series-number').addEventListener('input',clearSeriesNotice);
  $('series-dialog').addEventListener('close',clearSeriesNotice);
  for(const [id,step]of [['series-minus',-1],['series-plus',1]])$(id).addEventListener('click',()=>{
    clearSeriesNotice();
    $('series-number').value=Math.max(1,Math.min(9999,(Number($('series-number').value)||1)+step));
  });
  $('series-button').addEventListener('click',()=>openDialog('series-dialog'));
  $('series-form').addEventListener('submit',async e=>{
    e.preventDefault();
    const number=Number($('series-number').value),c=context();
    if(!Number.isInteger(number)||number<1||number>9999)return showError(Error('Numero serie non valido.'));
    const done=await change(s=>{
      const d=D.checkedDraft(s,c.key,c.version);
      if(s.series.some(r=>r.sessionId===d.sessionId&&r.athleteId===d.athleteId&&r.type===d.mode&&r.series===`${number}${d.position}`&&r.id!==d.replacesId))throw Error('La serie esiste già: aprila dallo storico per modificarla.');
      d.number=number;
      d.version++;
    });
    if(done)$('series-dialog').close();
  });
  function setEditing(value){
    if(locked||review||!currentDraft()?.shots.length)return;
    editing=value;
    selectedShot=0;
    resetGesture();
    render();
  }
  let editPress=null,ignoreEditClick=false;
  const editButton=$('edit-button');
  editButton.addEventListener('pointerdown',e=>{
    editPress=null;
    ignoreEditClick=e.pointerType==='touch'||e.pointerType==='pen';
    if(!ignoreEditClick||e.isPrimary===false||e.button>0||editButton.disabled)return;
    editPress={pointerId:e.pointerId,x:e.clientX,y:e.clientY,next:!editing};
  });
  editButton.addEventListener('pointermove',e=>{
    if(editPress?.pointerId===e.pointerId&&Math.hypot(e.clientX-editPress.x,e.clientY-editPress.y)>12)editPress=null;
  });
  editButton.addEventListener('pointercancel',()=>{editPress=null;});
  editButton.addEventListener('pointerup',e=>{
    const press=editPress;
    editPress=null;
    if(!press||press.pointerId!==e.pointerId||editButton.disabled)return;
    const rect=editButton.getBoundingClientRect();
    if(Math.hypot(e.clientX-press.x,e.clientY-press.y)>12||e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)return;
    // Finish on release, even if the browser delays or omits the touch-generated click.
    e.preventDefault();
    setEditing(press.next);
  });
  editButton.addEventListener('click',e=>{
    // A touch can still generate click after pointerup; it must not toggle back.
    const handled=ignoreEditClick&&e.detail!==0;
    ignoreEditClick=false;
    editPress=null;
    if(!handled)setEditing(!editing);
  });
  $('undo-button').addEventListener('click',()=>{
    const c=context(),id=lastSaved;
    if(wide()&&editing){
      editing=false;
      resetGesture();
      return render();
    }
    if(canReopen(currentDraft()))return change(s=>D.editSeries(s,id),'Serie riaperta: correggi e salva di nuovo.');
    change(s=>{
      const d=D.checkedDraft(s,c.key,c.version);
      d.shots.pop();
      d.version++;
    });
  });
  $('clear-button').addEventListener('click',async()=>{
    const c=context(),d=currentDraft();
    if(!d||locked)return;
    const correcting=Boolean(d.replacesId);
    if(!await confirmAction(correcting?'Annulla correzione':'Svuota bersaglio',correcting?'Annullare le modifiche? La serie originale resterà nello storico.':`Cancellare i ${d.shots.length} colpi della bozza? Le serie già salvate resteranno nello storico.`,correcting?'Annulla correzione':'Svuota'))return;
    await change(s=>{
      const draft=D.checkedDraft(s,c.key,c.version);
      if(draft.replacesId)delete s.meta.drafts[c.key];
      else{
        draft.shots=[];
        draft.version++;
      }
      D.returnToLiveSession(s);
      D.draft(s);
    });
    editing=false;
    render();
  });
  $('save-button').addEventListener('click',async()=>{
    const c=context();
    const done=await change(s=>D.saveSeries(s,c.key,c.version),savedText);
    if(done){
      editing=false;
      seriesSaved(done.value);
    }
  });
  async function toggleLock(){
    if(locked&&!await confirmAction('Sblocca comandi','Riprendere la registrazione dei colpi?','Sblocca'))return;
    locked=!locked;
    if(wide())editing=false;
    showEveryone(false);
    resetGesture();
    render();
  }
  $('lock-button').addEventListener('click',toggleLock);
  $('unlock-button').addEventListener('click',toggleLock);
  $('everyone-close').addEventListener('click',()=>showEveryone(false));
  $('wind-open').addEventListener('click',openWind);
  $('wind-save').addEventListener('click',async()=>{
    // Confirming without a change keeps the wind of an older series as recorded
    if(!windTouched||await saveWind(D.clone(windChoice),windTarget))$('wind-dialog').close();
  });
  $('menu-open').addEventListener('click',()=>openDialog('menu-dialog'));
  $('sync-status').addEventListener('click',()=>openDialog('menu-dialog'));
  $('history-open').addEventListener('click',()=>openDialog('history-dialog'));
  $('stats-open').addEventListener('click',()=>{location.href='stats.html';});
  for(const dialog of document.querySelectorAll('dialog'))dialog.addEventListener('close',lockScroll);
  $('notice').addEventListener('click',()=>{$('notice').hidden=true;});
  // iOS ignores user-scalable=no, so block pinch zoom here
  document.addEventListener('gesturestart',e=>e.preventDefault());
  if(window.ResizeObserver){
    const measure=()=>{
      const root=document.documentElement.style;
      root.setProperty('--head-h',`${document.querySelector('.field-header').offsetHeight}px`);
      root.setProperty('--dock-h',`${$('dock').offsetHeight}px`);
    };
    const observer=new ResizeObserver(measure);
    observer.observe(document.querySelector('.field-header'));
    observer.observe($('dock'));
    new ResizeObserver(()=>{if(state)renderAthletes();}).observe($('athletes-panel'));
  }
  wideQuery?.addEventListener?.('change',()=>{
    editing=false;
    resetGesture();
    showEveryone(false);
    if(state)render();
  });
  buildWind();
  document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
  document.querySelectorAll('[data-open]').forEach(b=>b.addEventListener('click',()=>openDialog(b.dataset.open)));
  for(const dialog of document.querySelectorAll('dialog'))dialog.addEventListener('click',e=>{
    if(e.target===dialog&&dialog.id!=='confirm-dialog'){
      const rect=dialog.getBoundingClientRect();
      if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)dialog.close();
    }
  });
  $('settings-form').addEventListener('submit',async e=>{
    e.preventDefault();
    try{
      const prefs={shotLimit:D.limit($('shot-limit').value),theme:'day',shotColor:$('shot-color-select').value};
      await change(s=>{Object.assign(s.meta,prefs);},'Impostazioni salvate sul dispositivo.');
    }catch(error){
      showError(error);
    }
  });
  $('manual-access-form').addEventListener('submit',async e=>{
    e.preventDefault();
    try{
      const config=accessConfig();
      if(state.outbox.length&&state.meta.cloudUrl&&config.cloudUrl!==state.meta.cloudUrl&&!await confirmAction('Cambia destinazione',`Ci sono ${state.outbox.length} operazioni pendenti. Inviarle al nuovo indirizzo configurato?`,'Cambia destinazione'))return;
      const done=await change(s=>{
        if(s.meta.syncLease?.until>Date.now()&&(config.cloudUrl!==s.meta.cloudUrl||config.apiToken!==s.meta.apiToken))throw Error('Attendi la fine della sincronizzazione prima di cambiare indirizzo o chiave.');
        Object.assign(s.meta,config);
      },'Accesso salvato sul dispositivo.');
      if(done){fillSettings();sync.schedule();}
    }catch(error){
      showError(error);
    }
  });
  $('athlete-form').addEventListener('submit',async e=>{
    e.preventDefault();
    const name=$('new-athlete').value.trim();
    if(!name)return;
    const done=await change(s=>{
      if(s.meta.roster.some(a=>a.name.toLocaleLowerCase('it')===name.toLocaleLowerCase('it')))throw Error('Un atleta con questo nome è già presente.');
      const a={
        id:D.uid(),name
      };
      s.meta.roster.push(a);
      if(!s.meta.activeIds.length){
        s.meta.activeIds=[a.id];
        s.meta.currentAthleteId=a.id;
        D.draft(s);
      }
    },'Atleta aggiunto all’archivio.');
    if(done){
      $('new-athlete').value='';
      renderRoster();
    }
  });
  $('session-start').addEventListener('click',async()=>{
    const ids=Array.from($('session-checklist').querySelectorAll('input:checked'),e=>e.value);
    const done=await change(s=>D.startSession(s,ids),'Nuova sessione avviata. Le sessioni precedenti sono nello storico.');
    if(done){
      review=null;
      editing=false;
      $('session-dialog').close();
      render();
    }
  });
  $('history-session').addEventListener('change',renderHistory);
  $('history-athlete').addEventListener('change',renderHistory);
  $('review-slider').addEventListener('input',()=>renderShots());
  $('review-exit').addEventListener('click',()=>{
    review=null;
    render();
  });
  $('sync-now').addEventListener('click',async()=>{
    try{
      await repo.queue;
      if(needsIdentity()&&navigator.onLine)return openIdentity();
      const result=await withOwnKey(()=>sync.run());
      if(result.offline)notify('Senza connessione. I dati restano sul dispositivo.');
      else if(result.idle)notify('Nessuna operazione da inviare, oppure invio già attivo in un’altra scheda.');
      else notify(result.remaining?'Invio in corso: altre operazioni seguiranno automaticamente.':'Sincronizzazione completata.');
    }catch(error){
      showError(error);
    }
    await refresh();
  });
  $('roster-download').addEventListener('click',async()=>{
    if(!navigator.onLine)return showError(Error('Serve una connessione per scaricare gli atleti. L’archivio locale resta disponibile.'));
    try{
      // The choice of the name downloads the athletes too
      if(needsIdentity())return openIdentity();
      const roster=await withOwnKey(()=>sync.roster(D.clone(state.meta)));
      if(!roster.length)throw Error('Il foglio non contiene atleti.');
      if(!await confirmAction('Aggiorna anagrafica',`Scaricati ${roster.length} atleti. Unirli all’archivio locale conservando gli atleti già presenti?`,'Unisci'))return;
      const done=await change(s=>D.mergeRoster(s,roster),'Anagrafica aggiornata. Seleziona i presenti in Nuova sessione.');
      if(done)renderRoster();
    }catch(error){
      showError(error);
    }
  });
  function download(data,name){
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{
      type:'application/json'
    })),link=node('a');
    link.href=url;
    link.download=name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  $('backup-export').addEventListener('click',async()=>{
    try{
      download(await repo.backup(),`biathlon-backup-${new Date().toISOString().slice(0,10)}.json`);
      notify('Backup preparato. Conserva il file scaricato.');
    }catch(error){
      showError(error);
    }
  });
  $('backup-file').addEventListener('change',async e=>{
    const file=e.target.files[0];
    if(!file)return;
    try{
      if(file.size>20000000)throw Error('Il backup supera 20 MB.');
      const valid=D.validate(JSON.parse(await file.text()));
      if(!await confirmAction('Ripristina backup',`Il backup contiene ${valid.series.length} serie e ${valid.outbox.length} operazioni da inviare. Sostituire i dati su questo dispositivo? Esporta prima un backup dell’archivio attuale.`,'Ripristina'))return;
      if(state.meta.syncLease?.until>Date.now())throw Error('Attendi la fine della sincronizzazione prima del ripristino.');
      sync.stop();
      const result=await change(s=>{
        Object.assign(s,D.clone(valid));
        s.meta.syncLease=null;
      },'Backup ripristinato. Verifica firma, indirizzo Google e chiave prima di sincronizzare.');
      if(result){
        review=null;
        editing=false;
        fillSettings();
        render();
      }
    }catch(error){
      showError(error);
    }finally{
      e.target.value='';
    }
  });
  $('factory-reset').addEventListener('click',async()=>{
    if(state.meta.syncLease?.until>Date.now())return showError(Error('Attendi la fine della sincronizzazione prima del reset.'));
    if(!await confirmAction('Reset totale',`Eliminare tutti i dati di questo dispositivo? Sono presenti ${state.series.length} serie e ${state.outbox.length} operazioni da inviare. Esporta prima un backup. Il foglio Google non sarà cancellato.`,'Elimina dati locali'))return;
    try{
      sync.stop();
      await repo.reset();
      location.reload();
    }catch(error){
      showError(error);
    }
  });
  async function requestWake(){
    try{
      if(!('wakeLock'in navigator))throw Error('Questo browser non supporta il mantenimento dello schermo acceso.');
      wakeLock=await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release',()=>{
        $('wake-button').textContent='Mantieni schermo acceso';
        $('wake-button').setAttribute('aria-pressed','false');
      });
      $('wake-button').textContent='Schermo acceso · Disattiva';
      $('wake-button').setAttribute('aria-pressed','true');
    }catch(error){
      wakeWanted=false;
      showError(error);
    }
  }
  $('wake-button').addEventListener('click',async()=>{
    wakeWanted=!wakeWanted;
    if(wakeWanted)await requestWake();
    else await wakeLock?.release();
  });
  async function setupOffline(){
    if(!('serviceWorker'in navigator)){
      $('offline-ready').textContent='Questo browser non supporta il caricamento offline. Usa un browser aggiornato.';
      return false;
    }
    try{
      if(await updates.start())return true;
      const checkReady=async()=>{
        const cache=await caches.open('biathlon-field-v6-24');
        $('offline-ready').textContent=await cache.match(new URL('index.html',location.href).href)?'App pronta per la riapertura senza connessione.':'Preparazione offline in corso. Attendi il completamento prima di disconnetterti.';
      };
      await checkReady();
      navigator.serviceWorker.ready.then(ready=>{
        if(!navigator.serviceWorker.controller)ready.active?.postMessage({type:'CLAIM'});
        return checkReady();
      }).catch(()=>{});
    }catch(error){
      $('offline-ready').textContent='Preparazione offline non riuscita. Riapri l’app con una connessione prima di usarla senza rete.';
    }
    return false;
  }
  $('update-button').addEventListener('click',async()=>{
    if(!updates.registration?.waiting)return;
    if(!await confirmAction('Aggiorna app','Installare l’aggiornamento e riaprire l’app? Serie e bozze già salvate rimarranno sul dispositivo.','Aggiorna'))return;
    await updates.activate();
  });
  window.addEventListener('online',()=>{
    if(state)renderSync();
    sync.schedule(3000);
  });
  window.addEventListener('hashchange',()=>{
    const received=takeInvitation();
    if(!received)return;
    if(!state){receivedInvitation=received;return;}
    if(received.error)showError(received.error);else offerAccess(received.value);
  });
  window.addEventListener('offline',()=>{
    sync.stop();
    if(state)renderSync();
  });
  document.addEventListener('visibilitychange',async()=>{
    resetGesture();
    if(document.visibilityState==='visible'&&state){
      await refresh().catch(showError);
      sync.schedule();
      if(wakeWanted)requestWake();
      checkIdleSession().catch(showError);
    }
  });
  window.addEventListener('pagehide',()=>{
    resetGesture();
    repo.close();
  });
  repo.onchange=()=>refresh().catch(showError);
  repo.onblocked=message=>{
    $('startup-message').textContent=message;
    $('startup').hidden=false;
  };
  $('reload-button').addEventListener('click',()=>location.reload());
  $('recovery-export').addEventListener('click',async()=>{
    try{
      download(await repo.rawBackup(),'biathlon-recupero.json');
    }catch(error){
      $('startup-message').textContent=error.message;
    }
  });
  // An athlete finds the statistics at launch, unless a series is still open
  function startsOnStatistics(){
    let launched=true;
    try{
      launched=Boolean(sessionStorage.getItem('biathlon-launched'));
      sessionStorage.setItem('biathlon-launched','1');
    }catch(error){}
    // In a Safari tab the warning about its storage comes first
    return !launched&&Boolean(ownAthlete())&&!receivedInvitation&&!menuWanted&&!currentDraft()?.shots.length&&navigator.standalone!==false;
  }
  async function init(){
    try{
      state=await repo.initialize();
      const initialized=await repo.mutate(s=>D.draft(s));
      state=initialized.state;
      render();
      $('startup-message').textContent=navigator.onLine?'Verifica aggiornamenti…':'Apertura dell’app senza connessione…';
      if(await setupOffline())return;
      if(startsOnStatistics()){
        location.replace('stats.html');
        return;
      }
      $('app').inert=false;
      $('app').setAttribute('aria-busy','false');
      $('startup').hidden=true;
      if(!state.meta.roster.length&&!receivedInvitation&&!needsIdentity())notify('Apri Menu → Atleti per aggiungerli o scaricarli da Google. Se hai ricevuto un link personale, incollalo in Menu → Il mio accesso.');
      // iOS Safari tab (not the Home Screen app): its data is erased after 7 days without visits
      if(navigator.standalone===false)notify('Stai usando l’app in Safari: accessi e dati possono essere cancellati dopo 7 giorni senza utilizzo. Usa l’icona sulla schermata Home (Condividi → Aggiungi alla schermata Home) e attiva lì il tuo accesso.',true);
      if(receivedInvitation){
        if(receivedInvitation.error)showError(receivedInvitation.error);else offerAccess(receivedInvitation.value);
        receivedInvitation=null;
      }
      else if(needsIdentity()&&navigator.onLine&&!menuWanted&&!currentDraft()?.shots.length)openIdentity();
      if(menuWanted)openDialog('menu-dialog');
      sync.schedule();
      checkIdleSession().catch(showError);
      if(navigator.storage?.persist)navigator.storage.persist().catch(()=>{
      });
    }catch(error){
      $('startup-message').textContent=`Archivio non aperto: ${error.message} I dati esistenti non sono stati sostituiti.`;
      $('recovery-export').hidden=false;
      $('reload-button').hidden=false;
    }
  }
  init();
})();
