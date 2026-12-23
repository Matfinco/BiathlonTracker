/* Rules shared by the field interface, migration and regression tests. */
(function (root) {
  'use strict';
  const MODES = ['Azzeramento', 'Tiro da fermo', 'i1-i2', 'i3', 'i4', 'i5', 'Gara', 'Altro'];
  // Keep old categories readable for saved series, pending uploads and drafts.
  const STORED_MODES = [...MODES, 'L2', 'L3', 'L4', 'Solo Sparo'];
  const VERSION = 6;
  const clone = value => JSON.parse(JSON.stringify(value));
  const uid = () => root.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  const text = value => String(value ?? '').trim();
  const id = value => {
    const result = text(value);
    if (!result || result.length > 180) throw Error('Identificativo atleta non valido.');
    return result;
  };
  const finite = value => typeof value === 'number' && Number.isFinite(value);
  const validUrl = value => {
    if (!text(value)) return '';
    const u = new URL(text(value));
    if (u.protocol !== 'https:') throw Error('Usa un indirizzo HTTPS valido.');
    return u.href;
  };
  function syncUrl(value) {
    const raw=text(value);
    if(!raw)return '';
    const match=/^https:\/\/script\.google\.com\/(?:macros\/(?:u\/\d+\/)?s|a\/(?:macros\/[^/?#]+|[^/?#]+\/macros)\/s)\/([A-Za-z0-9_-]+)\/exec\/?(?:\?[^#\s]*)?$/.exec(raw);
    if(!match)throw Error('Per sincronizzare serve l’indirizzo Google Apps Script che termina con /exec. Lo trovi nel collegamento personale allenatore oppure in Gestisci deployment del progetto Google.');
    return 'https://script.google.com/macros/s/'+match[1]+'/exec';
  }
  function invitation(value) {
    try {
      const raw=text(value);
      if(raw.length>8192)throw Error();
      const hash=raw.slice(raw.indexOf('#'));
      const admin=hash.startsWith('#gestione='),athlete=hash.startsWith('#atleta=');
      if(!admin&&!athlete&&!hash.startsWith('#accesso='))throw Error();
      const data=JSON.parse(decodeURIComponent(hash.slice(hash.indexOf('=')+1)));
      if(data.v!==1||(!admin&&typeof data.name!=='string')||typeof data.token!=='string'||typeof data.url!=='string')throw Error();
      const coachName=admin?'':text(data.name),apiToken=text(data.token),cloudUrl=validUrl(data.url);
      if((!admin&&(!coachName||coachName.length>120))||apiToken.length<16||apiToken.length>250||!/^[A-Za-z0-9_-]+$/.test(apiToken))throw Error();
      if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(cloudUrl))throw Error();
      return {role:admin?'admin':athlete?'athlete':'coach',coachName,apiToken,cloudUrl};
    } catch(error) {
      throw Error('Collegamento personale non valido. Chiedi a chi te l’ha mandato di copiarlo nuovamente.');
    }
  }
  function invitationLink(config,appUrl) {
    const base=validUrl(appUrl).split(/[?#]/)[0];
    return base+(config.role==='athlete'?'#atleta=':'#accesso=')+encodeURIComponent(JSON.stringify({v:1,name:config.coachName,token:config.apiToken,url:config.cloudUrl}));
  }
  function limit(value) {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > 50) throw Error('Il limite deve essere un numero intero da 1 a 50.');
    return n;
  }
  function wind(value = {
  }) {
    return {
      dir: ['C','N','NE','E','SE','S','SW','W','NW'].includes(value.dir) ? value.dir : 'C', int: Number.isInteger(value.int) && value.int >= 0 && value.int <= 5 ? value.int : 0
    };
  }
  // Wind strength is the tilt of the flag in degrees: 0 hangs, 90 is stretched.
  // Older series only have a level from 0 to 5, drawn with these tilts
  const TILTS = [0, 15, 30, 45, 65, 90];
  const validTilt = value => Number.isInteger(value) && value >= 0 && value <= 90;
  function tilt(level, degrees) {
    return validTilt(degrees) ? degrees : TILTS[level] ?? 0;
  }
  function windFrom(dir, degrees) {
    if (!validTilt(degrees)) throw Error('Inclinazione del vento non valida.');
    if (!degrees || dir === 'C') return {dir:'C', int:0, deg:0};
    // The closest level keeps older apps and sheets readable; any wind is at least 1
    const near = TILTS.reduce((best, t, i) => Math.abs(t - degrees) < Math.abs(TILTS[best] - degrees) ? i : best, 0);
    return {dir, int:Math.max(1, near), deg:degrees};
  }
  function windOf(record) {
    return {dir:record.windDir, int:record.windInt, ...(validTilt(record.windDeg) ? {deg:record.windDeg} : {})};
  }
  function shot(x, y, position, seq) {
    if (!finite(x) || !finite(y) || x < 0 || x > 400 || y < 0 || y > 440) throw Error('Coordinate del colpo non valide.');
    const distanza = Math.hypot(x - 200, y - 220);
    return {
      seq, x, y, distanza, esito: distanza <= (position === 'T' ? 70.4 : 180) ? 'Bersaglio' : 'Errore'
    };
  }
  function shots(values, position, legacy = false) {
    if (!Array.isArray(values) || values.length > 50) throw Error('Una serie può contenere al massimo 50 colpi.');
    return values.map((s, i) => {
      if (!s || !finite(s.x) || !finite(s.y)) throw Error('Colpo danneggiato nel salvataggio.');
      const x = legacy && s.bx ? s.x / s.bx * 400 : s.x;
      const y = legacy && s.by ? s.y / s.by * 440 : s.y;
      return shot(legacy?Math.max(0,Math.min(400,x)):x,legacy?Math.max(0,Math.min(440,y)):y,position,i+1);
    });
  }
  const key = meta => JSON.stringify([meta.sessionId, meta.currentAthleteId, meta.currentMode, meta.currentPos]);
  const counterKey = (athleteId, mode, position, sessionId) => JSON.stringify([sessionId,athleteId,mode,position]);
  function create() {
    const sessionId = uid(), startedAt = new Date().toISOString();
    return {
      meta: {
        schemaVersion: VERSION, revision: 0, coachName: '', cloudUrl: '', lookerUrl: '', apiToken: '', athleteId: '', adminUrl: '', adminToken: '', coachAdmin: false, theme: 'day', shotColor: 'color', shotLimit: 5, roster: [], activeIds: [], currentAthleteId: '', currentPos: 'T', currentMode: 'Azzeramento', currentWind: {
          dir:'C',int:0
        }, sessionId, lastActivity: Date.now(), counters: {
        }, drafts: {
        }, lastSync: null
      }, series: [], outbox: [], sessions: [{
        id:sessionId, startedAt, title:new Date().toLocaleDateString('it-IT')
      }]
    };
  }
  function roster(values) {
    if (!Array.isArray(values)) throw Error('Anagrafica non valida.');
    const seen = new Set();
    return values.map(a => {
      const athlete = {
        id: id(a?.id), name: text(a?.name)
      };
      if (!athlete.name || athlete.name.length > 120 || seen.has(athlete.id)) throw Error('Nomi o identificativi duplicati/non validi nell’anagrafica.');
      seen.add(athlete.id);
      return athlete;
    });
  }
  function draft(state, createIfMissing = true) {
    const m = state.meta, k = key(m);
    if (!m.currentAthleteId || !m.activeIds.includes(m.currentAthleteId)) return null;
    if (!m.drafts[k] && createIfMissing) {
      const previous=state.series.filter(s=>s.sessionId===m.sessionId&&s.athleteId===m.currentAthleteId&&s.type===m.currentMode&&s.position===m.currentPos).map(s=>s.number||parseInt(s.series,10)||1);
      m.drafts[k] = {
        key:k, sessionId:m.sessionId, athleteId:m.currentAthleteId, athleteName:m.roster.find(a=>a.id===m.currentAthleteId)?.name||'', mode:m.currentMode, position:m.currentPos, number:Math.max(m.counters[counterKey(m.currentAthleteId,m.currentMode,m.currentPos,m.sessionId)]||1,...previous.map(n=>n+1)), wind:clone(m.currentWind), shots:[], version:0, replacesId:null
      };
    }
    return m.drafts[k] || null;
  }
  function checkedDraft(state, expectedKey, expectedVersion) {
    const d = draft(state);
    if (!d || d.key !== expectedKey || (expectedVersion !== undefined && d.version !== expectedVersion)) throw Error('La serie è cambiata in un’altra scheda. Controlla il bersaglio e riprova.');
    return d;
  }
  function addShot(state, x, y, expectedKey, expectedVersion) {
    const d = checkedDraft(state, expectedKey, expectedVersion);
    if (d.shots.length >= state.meta.shotLimit) throw Error(`Raggiunto il limite di ${state.meta.shotLimit} colpi. Puoi aumentarlo in Menu → Impostazioni.`);
    d.shots.push(shot(x,y,d.position,d.shots.length+1));
    d.version++;
    state.meta.lastActivity = Date.now();
  }
  function setContext(state, athleteId, mode, position) {
    if (athleteId && !state.meta.activeIds.includes(id(athleteId))) throw Error('Atleta non presente nella sessione.');
    if (!STORED_MODES.includes(mode) || !['T','P'].includes(position)) throw Error('Posizione o modalità non valida.');
    Object.assign(state.meta, {
      currentAthleteId:athleteId ? id(athleteId) : '', currentMode:mode, currentPos:position
    });
    draft(state);
  }
  function changeSeriesContext(state, mode, position, expectedKey, expectedVersion, resolveDestinationVersion) {
    if (!STORED_MODES.includes(mode) || !['T','P'].includes(position)) throw Error('Posizione o modalità non valida.');
    const m=state.meta,source=draft(state,false);
    if(!source){
      if(expectedKey!==undefined)throw Error('La serie è cambiata in un’altra scheda. Controlla il bersaglio e riprova.');
      setContext(state,m.currentAthleteId,mode,position);
      return draft(state,false);
    }
    const current=checkedDraft(state,expectedKey,expectedVersion);
    if(current.mode===mode&&current.position===position)return current;
    const destinationKey=key({...m,currentMode:mode,currentPos:position});
    let destination=m.drafts[destinationKey];
    const moving=current.shots.length>0||Boolean(current.replacesId);
    const occupied=destination&&(destination.shots.length>0||destination.replacesId);
    if(resolveDestinationVersion!==undefined&&(!destination||destination.version!==resolveDestinationVersion))throw Error('La serie di destinazione è cambiata. Riprova il cambio di allenamento o posizione.');
    if(moving&&occupied){
      if(resolveDestinationVersion===undefined)throw Error('Nella destinazione c’è già una serie incompleta. Conferma come conservarla prima di spostare i colpi.');
    }
    if(!moving){
      setContext(state,m.currentAthleteId,mode,position);
      delete m.drafts[current.key];
      return draft(state);
    }
    if(occupied){
      // Resolve only the exact draft confirmed in the UI. An empty correction
      // can be cancelled while preserving its archived original.
      if(destination.shots.length){
        setContext(state,m.currentAthleteId,mode,position);
        // Stay in the source session: the moved draft still belongs to it
        saveSeries(state,destination.key,destination.version,true);
      }else delete m.drafts[destinationKey];
    }
    const original=current.replacesId?state.series.find(r=>r.id===current.replacesId):null;
    setContext(state,m.currentAthleteId,mode,position);
    destination=draft(state);
    const previous=state.series.filter(r=>r.sessionId===current.sessionId&&r.athleteId===current.athleteId&&r.type===mode&&r.position===position).map(r=>r.number||parseInt(r.series,10)||1);
    const number=original?.type===mode&&original.position===position
      ? original.number||parseInt(original.series,10)||1
      : Math.max(destination.number,m.counters[counterKey(current.athleteId,mode,position,current.sessionId)]||1,...previous.map(n=>n+1));
    const moved={...current,key:destinationKey,mode,position,number,shots:shots(current.shots,position),version:Math.max(current.version,destination.version)+1};
    delete m.drafts[current.key];
    m.drafts[destinationKey]=moved;
    m.lastActivity=Date.now();
    return moved;
  }
  function packet(record) {
    return {
      id:record.id, sessionId:record.sessionId, athleteId:record.athleteId, type:record.type, timestamp:record.timestamp, localDate:record.localDate, coach:record.coach, athlete:record.athlete, position:record.position, series:record.series, windDir:record.windDir, windInt:record.windInt, ...(validTilt(record.windDeg)?{windDeg:record.windDeg}:{}), shots:record.shots.map(s=>shot(s.x,s.y,record.position,s.seq))
    };
  }
  function enqueue(state, kind, seriesId, payload) {
    state.outbox.push({
      id:uid(),kind,seriesId,payload,coach:payload?.coach||state.meta.coachName,createdAt:new Date().toISOString()
    });
  }
  function localDate(date) {
    return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  }
  // The most recently started session receives new series
  function liveSessionId(state) {
    let live=null;
    for(const s of state.sessions)if(!live||String(s.startedAt)>=String(live.startedAt))live=s;
    return live?.id||state.meta.sessionId;
  }
  // Leave an archived session opened for a correction or a resumed draft
  function returnToLiveSession(state) {
    const m=state.meta,live=liveSessionId(state);
    if(m.sessionId===live)return false;
    const d=m.drafts[key(m)];
    if(d&&!d.shots.length&&!d.replacesId)delete m.drafts[d.key];
    m.sessionId=live;
    return true;
  }
  function saveSeries(state, expectedKey, expectedVersion, keepSession = false) {
    const d = checkedDraft(state, expectedKey, expectedVersion);
    if (!d.shots.length) throw Error('Inserisci almeno un colpo.');
    const a = state.meta.roster.find(a=>a.id===d.athleteId);
    if (!a) throw Error('L’atleta non è più nell’anagrafica. La bozza è conservata.');
    const label = `${d.number}${d.position}`;
    const existing = state.series.find(s=>s.sessionId===d.sessionId && s.athleteId===a.id && s.type===d.mode && s.series===label);
    if (existing && existing.id !== d.replacesId) throw Error('Questa serie esiste già. Aprila dallo storico per modificarla.');
    const now = new Date(),original=d.replacesId?state.series.find(r=>r.id===d.replacesId):null;
    const record = {
      id:uid(), sessionId:d.sessionId, athleteId:a.id, athlete:a.name, coach:state.meta.coachName, type:d.mode, position:d.position, series:label, number:d.number, timestamp:original?.timestamp||now.toISOString(),localDate:original?.localDate||localDate(original?new Date(original.timestamp):now),updatedAt:now.toISOString(),windDir:d.wind.dir,windInt:d.wind.int,...(validTilt(d.wind.deg)?{windDeg:d.wind.deg}:{}),shots:shots(d.shots,d.position)
    };
    if (d.replacesId) removeSeries(state,d.replacesId);
    state.series.push(record);
    enqueue(state,'insert',record.id,packet(record));
    const ck = counterKey(a.id,d.mode,d.position,d.sessionId);
    state.meta.counters[ck] = Math.max(state.meta.counters[ck]||1,d.number+1);
    delete state.meta.drafts[d.key];
    state.meta.lastActivity=Date.now();
    if(!keepSession)returnToLiveSession(state);
    draft(state);
    return record;
  }
  function removeSeries(state, recordId) {
    const sid=id(recordId);
    const record=state.series.find(s=>s.id===sid);
    if(record?.coach&&state.meta.coachName&&record.coach!==state.meta.coachName)throw Error('Puoi cancellare soltanto le serie della tua firma allenatore.');
    state.series=state.series.filter(s=>s.id!==sid);
    // Keep a tombstone even for unsent inserts: a request might already be in flight.
    state.outbox=state.outbox.filter(op=>op.seriesId!==sid);
    enqueue(state,'delete',sid,null);
  }
  function editSeries(state, recordId) {
    const record=state.series.find(s=>s.id===recordId);
    if (!record) throw Error('Serie non trovata.');
    if(record.coach&&state.meta.coachName&&record.coach!==state.meta.coachName)throw Error('Puoi modificare soltanto le serie della tua firma allenatore.');
    const m=state.meta;
    if (!m.roster.some(a=>a.id===record.athleteId)) m.roster.push({
      id:record.athleteId,name:record.athlete
    });
    if (!m.activeIds.includes(record.athleteId)) m.activeIds.push(record.athleteId);
    // An archived series keeps its session; current session counters are not changed.
    const k=JSON.stringify([record.sessionId,record.athleteId,record.type,record.position]);
    if (m.drafts[k]?.shots.length) throw Error('Salva o svuota prima la bozza già presente per questo atleta.');
    m.sessionId=record.sessionId;
    setContext(state,record.athleteId,record.type,record.position);
    m.drafts[k]={
      key:k,sessionId:record.sessionId,athleteId:record.athleteId,athleteName:record.athlete,mode:record.type,position:record.position,number:record.number||parseInt(record.series,10)||1,wind:windOf(record),shots:clone(record.shots),version:0,replacesId:record.id
    };
  }
  // After this pause the app asks whether a new training has started
  const IDLE_LIMIT=4*60*60*1000;
  function sessionIdle(state, now = Date.now()) {
    const m=state.meta,last=Number(m.lastActivity);
    return m.roster.length>0&&m.activeIds.length>0&&last>0&&now-last>IDLE_LIMIT;
  }
  function touchSession(state) {
    state.meta.lastActivity=Date.now();
  }
  function startSession(state, ids) {
    const valid=ids.map(id);
    if (!valid.length) throw Error('Seleziona almeno un atleta.');
    if (valid.some(value=>!state.meta.roster.some(a=>a.id===value))) throw Error('Atleta non trovato.');
    const sessionId=uid(), now=new Date();
    for(const [k,d]of Object.entries(state.meta.drafts))if(!d.shots.length&&!d.replacesId)delete state.meta.drafts[k];
    state.sessions.push({
      id:sessionId,startedAt:now.toISOString(),title:now.toLocaleString('it-IT')
    });
    Object.assign(state.meta,{
      sessionId,activeIds:[...new Set(valid)],currentAthleteId:valid[0],currentMode:'Azzeramento',currentWind:{
        dir:'C',int:0
      },lastActivity:Date.now()
    });
    draft(state);
  }
  function mergeRoster(state, incoming) {
    const remote=roster(incoming),m=state.meta;
    if(!remote.length)throw Error('Il foglio non contiene atleti.');
    for(const a of remote){
      let local=m.roster.find(x=>x.id===a.id);
      if(!local){
        const matches=m.roster.filter(x=>x.name.toLocaleLowerCase('it')===a.name.toLocaleLowerCase('it'));
        if(matches.length===1)local=matches[0];
      }
      if(!local){
        m.roster.push(a);
        continue;
      }
      const old=local.id;
      if(old!==a.id){
        for(const record of state.series)if(record.athleteId===old)record.athleteId=a.id;
        for(const op of state.outbox)if(op.payload?.athleteId===old){
          op.payload.athleteId=a.id;
          op.id=uid();
        }
        const drafts={
        };
        for(const d of Object.values(m.drafts)){
          if(d.athleteId===old)d.athleteId=a.id;
          d.key=JSON.stringify([d.sessionId,d.athleteId,d.mode,d.position]);
          if(drafts[d.key]?.shots.length&&d.shots.length)throw Error('Due bozze corrispondono allo stesso atleta. Salvale prima di unire l’anagrafica.');
          if(!drafts[d.key]?.shots.length)drafts[d.key]=d;
        }
        m.drafts=drafts;
        const counters={
        };
        for(const [k,n]of Object.entries(m.counters)){
          const parts=JSON.parse(k);
          if(parts[1]===old)parts[1]=a.id;
          const next=JSON.stringify(parts);
          counters[next]=Math.max(counters[next]||1,n);
        }
        m.counters=counters;
        m.activeIds=m.activeIds.map(i=>i===old?a.id:i);
        if(m.currentAthleteId===old)m.currentAthleteId=a.id;
      }
      Object.assign(local,a);
    }
  }
  // Names the deployment the app talks to, so it can be compared with the one edited in Apps Script
  function outdatedService(url) {
    const id=/\/s\/([^/]+)\/exec/.exec(url||'')?.[1]||'';
    return `Il servizio Google usato dall’app risponde con codice vecchio${id?` (deployment …${id.slice(-8)})`:''}. In Apps Script incolla il nuovo Code.gs e salva, poi apri Esegui deployment → Gestisci deployment: l’ID deve finire con le stesse lettere. Modifica quello con la matita, scegli Nuova versione e premi Esegui il deployment.`;
  }
  // Lock this device to one athlete, never on top of data that belongs to someone else
  function activateAthlete(state, athlete, access) {
    const m=state.meta,own=roster([athlete])[0];
    if(m.athleteId&&m.athleteId!==own.id)throw Error(`Questo dispositivo è già di ${m.roster[0]?.name||'un altro atleta'}. Usa il tuo, oppure fai prima un reset da Menu → Impostazioni.`);
    if(!m.athleteId){
      if(m.apiToken||m.adminToken)throw Error('Questo dispositivo è di un allenatore. Apri il link sul dispositivo dell’atleta, o in una finestra privata per provarlo.');
      if(state.series.length||state.outbox.length||Object.values(m.drafts).some(d=>d.shots.length))throw Error('Su questo dispositivo ci sono già serie registrate. Apri il link sul dispositivo dell’atleta.');
      m.drafts={};
      m.counters={};
    }
    Object.assign(m,access,{athleteId:own.id,coachAdmin:false,roster:[own],activeIds:[own.id],currentAthleteId:own.id});
    draft(state);
  }
  function migrate(old) {
    if (!old || typeof old!=='object') return create();
    if (old.meta) return validate(old);
    const s=create(), m=s.meta;
    m.roster=roster(old.roster||[]);
    m.activeIds=(old.activeAthletes||[]).map(a=>id(a.id)).filter(i=>m.roster.some(a=>a.id===i));
    m.currentAthleteId=m.activeIds.includes(String(old.currentAthleteId))?String(old.currentAthleteId):(m.activeIds[0]||'');
    Object.assign(m,{
      coachName:text(old.coachName),cloudUrl:text(old.cloudUrl),lookerUrl:text(old.lookerUrl),currentPos:old.currentPos==='P'?'P':'T',currentMode:STORED_MODES.includes(old.currentMode)?old.currentMode:'Azzeramento',shotColor:old.shotColor==='white'?'white':'color',currentWind:wind(old.currentWind),lastActivity:old.sessionTimestamp||Date.now()
    });
    for (const a of old.activeAthletes||[]) for (const mode of STORED_MODES) for (const p of ['T','P']) m.counters[counterKey(id(a.id),mode,p,m.sessionId)] = a.seriesByMode?.[mode]?.[p] || (mode==='Azzeramento' ? a[p==='T'?'seriesT':'seriesP'] : 1) || 1;
    for (const h of old.history||[]) {
      const pos=h.position==='P'?'P':'T';
      s.series.push({
        ...clone(h),id:id(h.id),sessionId:m.sessionId,athleteId:id(h.athleteId),coach:text(h.coach||old.coachName),position:pos,type:STORED_MODES.includes(h.type)?h.type:'Altro',number:parseInt(h.series,10)||1,shots:shots(h.shots,pos,true)
      });
    }
    for (const q of old.syncQueue||[]) {
      const p=clone(q);
      p.id=id(p.id);
      const local=s.series.find(r=>r.id===p.id);
      p.shots=local?clone(local.shots):shots(p.shots,p.position);
      if(local){
        p.athleteId=local.athleteId;
        p.sessionId=local.sessionId;
      }
      if(!p.coach||p.coach==='Non specificato')p.coach=m.coachName;
      enqueue(s,'insert',p.id,p);
    }
    for (const value of old.deleteQueue||[]) {
      s.outbox=s.outbox.filter(op=>op.seriesId!==String(value));
      enqueue(s,'delete',id(value),null);
    }
    const d=draft(s);
    if (d) d.shots=shots(old.currentShots||[],m.currentPos,true);
    return s;
  }
  function validate(value) {
    if (!value || value.meta?.schemaVersion!==VERSION || !Array.isArray(value.series)||!Array.isArray(value.outbox)||!Array.isArray(value.sessions)) throw Error('Formato del backup non supportato. Nessun dato è stato sostituito.');
    const s=clone(value),m=s.meta;
    m.roster=roster(m.roster);
    m.shotLimit=limit(m.shotLimit);
    m.activeIds=m.activeIds.map(id).filter(i=>m.roster.some(a=>a.id===i));
    if(!['day','night'].includes(m.theme)||!['color','white'].includes(m.shotColor)||!finite(m.revision)||m.revision<0)throw Error('Aspetto o versione del salvataggio non validi.');
    if (!STORED_MODES.includes(m.currentMode)||!['T','P'].includes(m.currentPos)||!m.sessionId||!m.drafts||typeof m.drafts!=='object'||!m.counters||typeof m.counters!=='object') throw Error('Configurazione del backup non valida.');
    m.currentAthleteId=m.activeIds.includes(String(m.currentAthleteId))?String(m.currentAthleteId):(m.activeIds[0]||'');
    const seen=new Set();
    for(const r of s.series){
      r.id=id(r.id);
      r.athleteId=id(r.athleteId);
      if(seen.has(r.id)||!['T','P'].includes(r.position))throw Error('Serie duplicata o non valida.');
      seen.add(r.id);
      r.shots=shots(r.shots,r.position);
    }
    const ops=new Set();
    for(const op of s.outbox){
      op.id=id(op.id);
      op.seriesId=id(op.seriesId);
      if(ops.has(op.id)||!['insert','delete'].includes(op.kind))throw Error('Coda non valida.');
      ops.add(op.id);
      if(op.kind==='insert'){
        if(!op.payload||op.payload.id!==op.seriesId||!['T','P'].includes(op.payload.position))throw Error('Serie in coda non valida.');
        op.payload.shots=shots(op.payload.shots,op.payload.position);
      }
    }
    for(const d of Object.values(m.drafts)){
      if(!d||!['T','P'].includes(d.position)||!finite(d.version))throw Error('Bozza non valida.');
      d.shots=shots(d.shots,d.position);
    }
    return s;
  }
  root.BiathlonDomain={
    MODES,VERSION,clone,uid,id,validUrl,syncUrl,invitation,invitationLink,limit,wind,tilt,windFrom,windOf,shot,shots,key,counterKey,create,roster,draft,checkedDraft,addShot,setContext,changeSeriesContext,packet,enqueue,liveSessionId,returnToLiveSession,IDLE_LIMIT,sessionIdle,touchSession,saveSeries,removeSeries,editSeries,startSession,mergeRoster,outdatedService,activateAthlete,migrate,validate
  };
})(globalThis);
