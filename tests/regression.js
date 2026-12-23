(async function(){
  const D=BiathlonDomain;
  function assert(condition,message='Assertion failed'){
    if(!condition)throw Error(message);
  }
  function equal(a,b){
    assert(JSON.stringify(a)===JSON.stringify(b),JSON.stringify(a)+' != '+JSON.stringify(b));
  }
  function throws(fn){
    let caught=false;
    try{
      fn();
    }catch(e){
      caught=true;
    }
    assert(caught,'Expected failure');
  }
  async function test(name,fn){
    try{
      await fn();
      testResults.push({
        name,ok:true
      });
    }catch(error){
      testResults.push({
        name,ok:false,error:String(error.stack||error)
      });
    }
  }
  function setup(){
    const s=D.create();
    s.meta.roster=[{
      id:'1',name:'Atleta A'
    },{
      id:'2',name:'Atleta B'
    }];
    s.meta.activeIds=['1','2'];
    s.meta.currentAthleteId='1';
    D.draft(s);
    return s;
  }
  function add(s,x=200,y=220){
    const d=D.draft(s);
    D.addShot(s,x,y,d.key,d.version);
  }
  function save(s){
    const d=D.draft(s);
    return D.saveSeries(s,d.key,d.version);
  }
  function moveSeries(s,mode,position=s.meta.currentPos,destinationVersion){
    const d=D.draft(s);
    return D.changeSeriesContext(s,mode,position,d.key,d.version,destinationVersion);
  }
  function repoFor(s){
    return {
      snapshot:s,async mutate(fn){
        const next=D.clone(this.snapshot);
        const value=fn(next);
        this.snapshot=next;
        return {
          state:D.clone(next),value
        };
      }
    };
  }
  function okResponse(options){
    const payload=JSON.parse(options.body);
    return {ok:true,json:async()=>({status:'success',protocolVersion:2,ack:{inserts:payload.inserts.map(p=>p.id),deletes:payload.deletes}})};
  }
  function engineFor(s,fetcher){
    s.meta.cloudUrl='https://script.google.com/macros/s/test/exec';
    s.meta.coachName='Coach';
    s.meta.apiToken='coach-token';
    const repo=repoFor(s),engine=new BiathlonSync(repo,{
      online:()=>true,fetch:fetcher||(async(url,opts)=>okResponse(opts))
    });
    return {
      repo,engine
    };
  }
  function deferred(){
    let resolve,reject;
    const promise=new Promise((a,b)=>{
      resolve=a;
      reject=b;
    });
    return {
      promise,resolve,reject
    };
  }
  await test('Default is 5 shots; configurable integer range is 1..50',()=>{
    equal(D.create().meta.shotLimit,5);
    equal(D.limit(1),1);
    equal(D.limit('50'),50);
    for(const n of [0,51,2.5,'bad',null])throws(()=>D.limit(n));
  });
  await test('Lowering the limit never truncates a saved draft',()=>{
    const s=setup();
    for(let i=0;i<5;i++)add(s);
    s.meta.shotLimit=1;
    throws(()=>add(s));
    equal(D.draft(s).shots.length,5);
    equal(save(s).shots.length,5);
  });
  await test('Switching athletes keeps their unfinished series separate',()=>{
    const s=setup();
    add(s,230,220);
    D.setContext(s,'2','Gara','P');
    equal(D.draft(s).shots.length,0);
    add(s);
    const b=save(s);
    equal(b.athlete,'Atleta B');
    D.setContext(s,'1','Azzeramento','T');
    equal(D.draft(s).shots[0].x,230);
  });
  await test('String IDs stay strings and unknown athletes cannot be selected',()=>{
    const s=setup();
    D.setContext(s,'2','Gara','T');
    equal(s.meta.currentAthleteId,'2');
    throws(()=>D.setContext(s,'missing','Gara','T'));
  });
  await test('Stale tab cannot append or save under another context/version',()=>{
    const s=setup(),d=D.clone(D.draft(s));
    add(s);
    throws(()=>D.addShot(s,200,220,d.key,d.version));
    D.setContext(s,'2','Gara','T');
    throws(()=>D.saveSeries(s,d.key,d.version));
  });
  await test('Prone and standing boundaries stay identical in display and cloud',()=>{
    for(const p of ['T','P'])for(const delta of [-.51,-.01,0,.01,.49,.51]){
      const s=setup();
      s.meta.currentPos=p;
      const threshold=p==='T'?70.4:180;
      add(s,200+threshold+delta,220);
      const screen=D.draft(s).shots[0].esito,r=save(s);
      equal(D.packet(r).shots[0].esito,screen);
      equal(screen,delta<=0?'Bersaglio':'Errore');
    }
  });
  await test('Clustered shots at the same coordinates remain separate',()=>{
    const s=setup();
    add(s);
    add(s);
    equal(D.draft(s).shots.length,2);
    equal(save(s).shots.map(s=>s.seq),[1,2]);
  });
  await test('Opening a saved series for editing preserves original and queue',()=>{
    const s=setup();
    add(s);
    const r=save(s),out=D.clone(s.outbox);
    D.editSeries(s,r.id);
    equal(s.series.length,1);
    equal(s.outbox,out);
    equal(D.draft(s).replacesId,r.id);
  });
  await test('Replacement deletes old only on save and has a new identity',()=>{
    const s=setup();
    add(s);
    const old=save(s);
    D.editSeries(s,old.id);
    const replacement=save(s);
    assert(replacement.id!==old.id);
    equal(s.series.length,1);
    assert(s.outbox.some(o=>o.kind==='delete'&&o.seriesId===old.id));
    assert(s.outbox.some(o=>o.kind==='insert'&&o.seriesId===replacement.id));
  });
  await test('New session keeps history, pending sends and old drafts',()=>{
    const s=setup();
    add(s);
    save(s);
    add(s);
    const oldKey=D.draft(s).key;
    D.startSession(s,['2']);
    equal(s.series.length,1);
    equal(s.outbox.length,1);
    equal(s.meta.drafts[oldKey].shots.length,1);
    equal(D.draft(s).number,1);
  });
  await test('A session is idle after four hours without shots or saves',()=>{
    const s=setup(),now=Date.now();
    add(s);
    equal(D.sessionIdle(s,now),false);
    equal(D.sessionIdle(s,now+D.IDLE_LIMIT+1000),true);
    D.touchSession(s);
    equal(D.sessionIdle(s,Date.now()+D.IDLE_LIMIT-1000),false);
    // Nothing to ask without athletes in the session
    s.meta.activeIds=[];
    equal(D.sessionIdle(s,now+D.IDLE_LIMIT+1000),false);
  });
  await test('Series counters are independent for athlete, mode and session',()=>{
    const s=setup();
    add(s);
    save(s);
    equal(D.draft(s).number,2);
    D.setContext(s,'1','Gara','T');
    equal(D.draft(s).number,1);
    D.startSession(s,['1']);
    equal(D.draft(s).number,1);
  });
  await test('Changing training and position carries every shot and wind without advancing category counters',()=>{
    const s=setup();
    for(let i=0;i<2;i++){add(s);save(s);}
    D.setContext(s,'1','i1-i2','T');
    for(let i=0;i<3;i++){add(s);save(s);}
    D.setContext(s,'1','Azzeramento','T');
    add(s,300,220);add(s,230,220);
    const source=D.clone(D.draft(s));
    D.draft(s).wind={dir:'NE',int:3};
    const counters=D.clone(s.meta.counters),queue=D.clone(s.outbox);
    moveSeries(s,'i1-i2');
    equal(D.draft(s).number,4);
    equal(D.draft(s).shots,source.shots);
    assert(!s.meta.drafts[source.key]);
    moveSeries(s,'i1-i2','P');
    equal(D.draft(s).number,1);
    equal(D.draft(s).shots.map(p=>[p.x,p.y]),source.shots.map(p=>[p.x,p.y]));
    equal(D.draft(s).shots.map(p=>p.esito),['Bersaglio','Bersaglio']);
    moveSeries(s,'Azzeramento','T');
    equal(D.draft(s).number,3);
    equal(D.draft(s).shots,source.shots);
    equal(D.draft(s).wind,{dir:'NE',int:3});
    equal(Object.values(s.meta.drafts).filter(d=>d.shots.length).length,1);
    equal(s.meta.counters,counters);equal(s.outbox,queue);
    equal(save(s).series,'3T');
    moveSeries(s,'i1-i2','T');
    equal(D.draft(s).number,4);
  });
  await test('Moving an archived correction keeps the original until save and restores its number on return',()=>{
    const s=setup();add(s,300,220);
    const original=save(s);
    D.setContext(s,'1','i3','P');
    for(let i=0;i<3;i++){add(s);save(s);}
    D.editSeries(s,original.id);
    const records=D.clone(s.series),queue=D.clone(s.outbox);
    moveSeries(s,'i3','P');
    equal(D.draft(s).number,4);equal(D.draft(s).replacesId,original.id);
    equal(D.draft(s).shots[0].esito,'Bersaglio');
    equal(s.series,records);equal(s.outbox,queue);
    moveSeries(s,'Azzeramento','T');equal(D.draft(s).number,1);
    moveSeries(s,'i3','P');
    const replacement=save(s);
    equal(replacement.type,'i3');equal(replacement.series,'4P');
    equal(replacement.timestamp,original.timestamp);
    assert(!s.series.some(r=>r.id===original.id));
    assert(s.outbox.some(op=>op.kind==='delete'&&op.seriesId===original.id));
    equal(s.meta.counters[D.counterKey('1','Azzeramento','T',s.meta.sessionId)],2);
    equal(D.draft(s).number,5);
  });
  await test('Occupied destinations require confirmation of the exact draft and preserve both sets of shots',()=>{
    const s=setup();
    D.setContext(s,'1','i3','T');add(s,210,220);add(s,220,220);
    const destination=D.clone(D.draft(s));
    D.setContext(s,'1','Azzeramento','T');add(s,300,220);
    const source=D.clone(D.draft(s)),before=D.clone(s);
    throws(()=>moveSeries(s,'i3'));equal(s,before);
    throws(()=>moveSeries(s,'i3','T',destination.version+1));equal(s,before);
    moveSeries(s,'i3','T',destination.version);
    equal(s.series.length,1);equal(s.series[0].shots,destination.shots);
    equal(s.series[0].series,'1T');equal(s.series[0].type,'i3');
    equal(D.draft(s).number,2);equal(D.draft(s).shots,source.shots);
    assert(!s.meta.drafts[source.key]);
  });
  await test('A confirmed empty destination correction keeps its archived original when current shots move in',()=>{
    const s=setup();D.setContext(s,'1','i3','T');add(s);
    const original=save(s);D.editSeries(s,original.id);
    const destination=D.draft(s);destination.shots=[];destination.version++;
    D.setContext(s,'1','Azzeramento','T');add(s,300,220);
    const records=D.clone(s.series),queue=D.clone(s.outbox);
    throws(()=>moveSeries(s,'i3'));
    moveSeries(s,'i3','T',destination.version);
    equal(s.series,records);equal(s.outbox,queue);
    equal(D.draft(s).number,2);equal(D.draft(s).replacesId,null);
    equal(D.draft(s).shots[0].x,300);
  });
  await test('Moving away and back rejects stale gestures and retains shots above a newly lowered limit',()=>{
    const s=setup();add(s);add(s,240,220);
    const old=D.clone(D.draft(s));s.meta.shotLimit=1;
    moveSeries(s,'i4','P');moveSeries(s,'Azzeramento','T');
    equal(D.draft(s).shots,old.shots);
    assert(D.draft(s).version>old.version);
    const before=D.clone(s);
    throws(()=>D.changeSeriesContext(s,'i5','P',old.key,old.version));
    equal(s,before);
  });
  await test('Legacy migration preserves pixel coordinates, queues and ID types',()=>{
    const old={
      roster:[{
        id:123,name:'A'
      }],activeAthletes:[{
        id:123,name:'A',seriesT:4
      }],currentAthleteId:123,currentPos:'T',currentMode:'Azzeramento',currentShots:[{
        seq:1,x:100,y:110,bx:200,by:220
      }],history:[],syncQueue:[{
        id:'legacy_1',coach:'Non specificato',position:'T',shots:[{
          seq:1,x:270.49,y:220
        }]
      }],deleteQueue:['old'],coachName:'Coach'
    };
    const s=D.migrate(old);
    equal(s.meta.currentAthleteId,'123');
    equal(D.draft(s).number,4);
    equal(D.draft(s).shots[0].x,200);
    equal(s.outbox.length,2);
    equal(s.outbox[0].payload.shots[0].esito,'Errore');
    equal(s.outbox[0].payload.coach,'Coach');
  });
  await test('Backups round trip and reject unsupported/damaged formats',()=>{
    const s=setup();
    add(s);
    save(s);
    equal(D.validate(s),s);
    throws(()=>D.validate({
      meta:{
        schemaVersion:999
      }
    }));
    const bad=D.clone(s);
    bad.series[0].shots[0].x=NaN;
    throws(()=>D.validate(bad));
  });
  await test('Existing training categories retain drafts, pending uploads and editable history',()=>{
    for(const mode of ['L2','L3','L4','Solo Sparo']){
      const s=setup();
      D.setContext(s,'1',mode,'T');add(s);
      const original=save(s),pending=D.clone(s.outbox[0]);
      add(s,240,220);
      const oldDraft=D.clone(D.draft(s)),restored=D.validate(s);
      D.setContext(restored,'1','i5','T');add(restored);save(restored);
      D.setContext(restored,'1',mode,'T');
      equal(D.draft(restored),oldDraft);
      equal(restored.series[0],original);
      equal(restored.outbox[0],pending);
      // Correct the archived record on a copy without its separate unfinished draft.
      const correction=D.validate(restored);
      delete correction.meta.drafts[oldDraft.key];
      D.editSeries(correction,original.id);
      equal(save(correction).type,mode);
    }
  });
  await test('Version 5 migration retains old category names and per-category counters',()=>{
    for(const mode of ['L2','L3','L4','Solo Sparo']){
      const source=setup();source.meta.coachName='Coach';
      D.setContext(source,'1',mode,'T');add(source);
      const original=save(source);
      const migrated=D.migrate({
        roster:source.meta.roster,activeAthletes:[{id:'1',seriesByMode:{[mode]:{T:7}}}],
        currentAthleteId:'1',currentPos:'T',currentMode:mode,coachName:'Coach',
        currentShots:[D.shot(240,220,'T',1)],history:[original],syncQueue:[D.packet(original)]
      });
      equal(D.draft(migrated).mode,mode);
      equal(D.draft(migrated).number,7);
      equal(D.draft(migrated).shots[0].x,240);
      equal(migrated.series[0].type,mode);
      equal(migrated.outbox[0].payload.type,mode);
      D.validate(migrated);
    }
  });
  await test('Manual and automatic requests share one in-flight promise',async()=>{
    const gate=deferred();
    let calls=0;
    const s=setup();
    add(s);
    save(s);
    const {
      engine
    }
    =engineFor(s,async(url,opts)=>{
      calls++;
      await gate.promise;
      return okResponse(opts);
    });
    const a=engine.run(),b=engine.run();
    assert(a===b);
    await Promise.resolve();
    gate.resolve();
    await Promise.all([a,b]);
    equal(calls,1);
  });
  await test('Acknowledgement keeps series added while a request is pending',async()=>{
    const gate=deferred(),entered=deferred();
    let sent;
    const s=setup();
    add(s);
    const first=save(s);
    const {
      repo,engine
    }
    =engineFor(s,async(url,opts)=>{
      sent=JSON.parse(opts.body);
      entered.resolve();
      await gate.promise;
      return okResponse(opts);
    });
    const pending=engine.run();
    await entered.promise;
    await repo.mutate(state=>{
      add(state);
      save(state);
    });
    gate.resolve();
    await pending;
    equal(sent.inserts.map(p=>p.id),[first.id]);
    equal(repo.snapshot.outbox.length,1);
    assert(repo.snapshot.outbox[0].seriesId!==first.id);
  });
  await test('Deletion added during insert is kept for a later request',async()=>{
    const gate=deferred(),entered=deferred(),s=setup();
    add(s);
    const r=save(s);
    const {
      repo,engine
    }
    =engineFor(s,async(url,opts)=>{
      entered.resolve();
      await gate.promise;
      return okResponse(opts);
    });
    const pending=engine.run();
    await entered.promise;
    await repo.mutate(state=>D.removeSeries(state,r.id));
    gate.resolve();
    await pending;
    equal(repo.snapshot.outbox.map(o=>o.kind),['delete']);
  });
  await test('Two tabs respect the shared synchronization lease',async()=>{
    const gate=deferred(),entered=deferred(),s=setup();
    add(s);
    save(s);
    const {
      repo,engine
    }
    =engineFor(s,async(url,opts)=>{
      entered.resolve();
      await gate.promise;
      return okResponse(opts);
    });
    const second=new BiathlonSync(repo,{
      online:()=>true,fetch:async()=>{
        throw Error('Overlapping request');
      }
    });
    const pending=engine.run();
    await entered.promise;
    equal(await second.run(),{
      idle:true
    });
    gate.resolve();
    await pending;
  });
  await test('HTTP errors and partial acknowledgements preserve unconfirmed operations',async()=>{
    const s=setup();
    add(s);
    const first=save(s);
    add(s);
    const second=save(s);
    const {
      repo,engine
    }
    =engineFor(s,async()=>({
      ok:true,json:async()=>({
        status:'success',protocolVersion:2,ack:{
          inserts:[first.id],deletes:[]
        }
      })
    }));
    await engine.run();
    equal(repo.snapshot.outbox.map(o=>o.seriesId),[second.id]);
    engine.fetch=async()=>({
      ok:false,status:503
    });
    let failed=false;
    try{
      await engine.run();
    }catch(e){
      failed=true;
    }
    assert(failed);
    equal(repo.snapshot.outbox.length,1);
    assert(!repo.snapshot.meta.syncLease);
  });
  await test('Coach configured after local save is filled at send time',async()=>{
    let sent;
    const s=setup();
    add(s);
    save(s);
    const {
      engine
    }
    =engineFor(s,async(url,opts)=>{
      sent=JSON.parse(opts.body);
      return okResponse(opts);
    });
    await engine.run();
    equal(sent.inserts[0].coach,'Coach');
  });
  await test('Offline run does not claim or send any queue items',async()=>{
    const s=setup();
    add(s);
    save(s);
    const {
      repo,engine
    }
    =engineFor(s);
    engine.online=()=>false;
    equal(await engine.run(),{
      offline:true
    });
    equal(repo.snapshot.outbox.length,1);
    assert(!repo.snapshot.meta.syncLease);
  });
  await test('Missing credentials and public app or spreadsheet URLs never start a cloud request',async()=>{
    let requests=0;
    const engine=new BiathlonSync(repoFor(D.create()),{fetch:async()=>{requests++;throw Error('Unexpected network request');}});
    const endpoint='https://script.google.com/macros/s/test/exec';
    for(const config of [{cloudUrl:endpoint,apiToken:''},{cloudUrl:'',apiToken:'personal-token'},{cloudUrl:'https://matfinco.github.io/BiathlonTracker/',apiToken:'personal-token'},{cloudUrl:'https://docs.google.com/spreadsheets/d/id/edit',apiToken:'personal-token'}]){
      let rejected=false;
      try{await engine.request(config,{action:'roster'});}catch(error){rejected=true;}
      assert(rejected);
    }
    equal(requests,0);
    equal(D.syncUrl('https://script.google.com/a/macros/team.example/s/deployment/exec'),'https://script.google.com/macros/s/deployment/exec');
  });
  // Spreadsheet fixtures exercise the actual Apps Script handlers without touching a Google account.
  class Range{
    constructor(sheet,row,col,nr=1,nc=1){
      Object.assign(this,{
        sheet,row,col,nr,nc
      });
    }
    getValues(){
      return Array.from({
        length:this.nr
      },(_,i)=>Array.from({
        length:this.nc
      },(_,j)=>this.sheet.grid[this.row+i-1]?.[this.col+j-1]??''));
    }
    getValue(){
      return this.getValues()[0][0];
    }
    setValues(rows){
      rows.forEach((row,i)=>row.forEach((v,j)=>{
        this.sheet.grid[this.row+i-1]??=[];
        this.sheet.grid[this.row+i-1][this.col+j-1]=v;
      }));
      return this;
    }
    setValue(value){
      return this.setValues(Array.from({
        length:this.nr
      },()=>Array(this.nc).fill(value)));
    }
  }
  class Sheet{
    constructor(name,grid=[]){
      this.name=name;
      this.grid=grid;
      this.maxColumns=26;
    }
    getRange(...args){
      return new Range(this,...args);
    }
    getLastRow(){
      let i=this.grid.length;
      while(i&&!this.grid[i-1].some(v=>v!==''&&v!=null))i--;
      return i;
    }
    getMaxColumns(){
      return this.maxColumns;
    }
    getLastColumn(){
      return Math.max(0,...this.grid.map(r=>r.length));
    }
    getMaxRows(){return this.maxRows||1000;}
    insertRowsAfter(row,count){this.maxRows=this.getMaxRows()+count;}
    insertColumnsAfter(col,n){
      this.maxColumns+=n;
    }
    hideSheet(){
    }
    clearContents(){
      this.grid=[];
      return this;
    }
    getRangeList(ranges){
      return {
        setValue:value=>ranges.forEach(r=>{
          const row=Number(r.slice(1));
          this.getRange(row,15).setValue(value);
        })
      };
    }
  }
  let sheets,properties,locked;
  function server(){
    sheets={
      Database:new Sheet('Database',[BIATHLON_HEADERS.slice(0,15)]),Anagrafica:new Sheet('Anagrafica',[['Nome','Email','Note'],['Atleta A','a@example.test','']])
    };
    properties={
      BIATHLON_SPREADSHEET_ID:'test-sheet-id',
      BIATHLON_ADMIN_TOKEN:'admin-test-token-that-is-private',
      BIATHLON_COACH_KEYS:JSON.stringify({
        'coach-token':'Coach','other-token':'Other Coach'
      })
    };
    locked=false;
    globalThis.SpreadsheetApp={
      getActiveSpreadsheet:()=>{throw Error('No active spreadsheet in a deployed web app');},
      openById:id=>{
        equal(id,'test-sheet-id');
        return {getSheetByName:n=>sheets[n]||null,insertSheet:n=>(sheets[n]=new Sheet(n))};
      },flush:()=>{
      }
    };
    globalThis.LockService={
      getScriptLock:()=>({
        tryLock:()=>!locked,hasLock:()=>true,releaseLock:()=>{
        }
      })
    };
    globalThis.PropertiesService={
      getScriptProperties:()=>({
        getProperty:k=>properties[k]||null,
        getProperties:()=>({...properties}),
        setProperty(k,v){properties[k]=String(v);return this;},
        deleteProperty(k){delete properties[k];return this;}
      })
    };
    globalThis.Utilities={
      getUuid:()=>`00000000-0000-4000-8000-${String(++globalThis.__uuid).padStart(12,'0')}`
    };
    globalThis.ContentService={
      MimeType:{
        JSON:'json'
      },createTextOutput:value=>({
        setMimeType:()=>JSON.parse(value)
      })
    };
  }
  function serverPacket(){
    const s=setup();
    s.meta.coachName='Coach';
    add(s,270.49,220);
    return D.packet(save(s));
  }
  function post(data){
    return doPost({
      postData:{
        contents:JSON.stringify({
          token:'coach-token',...data
        })
      }
    });
  }
  function setupEditor({detected=null,pasted='https://script.google.com/macros/s/chosen-deployment/exec',cancel=false}={}){
    const context={prompts:0,detections:0,html:''};
    SpreadsheetApp.getActiveSpreadsheet=()=>({getId:()=>properties.BIATHLON_SPREADSHEET_ID||'test-sheet-id'});
    SpreadsheetApp.getUi=()=>({
      Button:{OK:'ok',CANCEL:'cancel'},ButtonSet:{OK_CANCEL:'ok_cancel'},
      prompt:()=>{context.prompts++;return {getSelectedButton:()=>cancel?'cancel':'ok',getResponseText:()=>pasted};},
      showModalDialog:output=>{context.html=output.html;}
    });
    globalThis.ScriptApp={getService:()=>({getUrl:()=>{context.detections++;return detected;}})};
    globalThis.HtmlService={createHtmlOutput:html=>({html,setWidth(){return this;},setHeight(){return this;}})};
    return context;
  }
  await test('Setup accepts production URLs with account and Workspace prefixes',()=>{
    const expected='https://script.google.com/macros/s/deployment-ID/exec';
    for(const url of [expected,expected+'/',expected+'?authuser=0','https://script.google.com/macros/u/0/s/deployment-ID/exec','https://script.google.com/a/macros/team.example/s/deployment-ID/exec','https://script.google.com/a/team.example/macros/s/deployment-ID/exec'])equal(normalizeServiceUrl_(url),expected);
    for(const url of ['https://evil.example/macros/s/id/exec','https://script.google.com.evil.example/macros/s/id/exec','http://script.google.com/macros/s/id/exec','https://script.google.com/macros/s/id/dev'])equal(normalizeServiceUrl_(url),'');
  });
  await test('Setup asks for an existing deployment when automatic detection returns no URL',()=>{
    server();
    delete properties.BIATHLON_SPREADSHEET_ID;
    const originalToken=properties.BIATHLON_ADMIN_TOKEN,editor=setupEditor();
    configuraBiathlon();
    equal(editor.prompts,1);
    equal(properties.BIATHLON_SPREADSHEET_ID,'test-sheet-id');
    equal(properties.BIATHLON_SERVICE_URL,'https://script.google.com/macros/s/chosen-deployment/exec');
    equal(properties.BIATHLON_ADMIN_TOKEN,originalToken);
    const link=editor.html.match(/href="([^"]+)"/)[1];
    const config=D.invitation(link);
    equal(config.role,'admin');
    equal(config.cloudUrl,properties.BIATHLON_SERVICE_URL);
    equal(config.apiToken,originalToken);
    equal(post({token:config.apiToken,action:'admin.list'}).status,'success');
    configuraBiathlon();
    equal(editor.prompts,1);
    equal(editor.detections,1);
    equal(properties.BIATHLON_ADMIN_TOKEN,originalToken);
  });
  await test('Detected Workspace deployment is normalized and reused without manual properties',()=>{
    server();
    const editor=setupEditor({detected:'https://script.google.com/a/macros/team.example/s/active-deployment/exec'});
    configuraBiathlon();
    equal(editor.prompts,0);
    equal(properties.BIATHLON_SERVICE_URL,'https://script.google.com/macros/s/active-deployment/exec');
  });
  await test('Cancelling setup or entering an invalid deployment leaves credentials unchanged',()=>{
    for(const options of [{cancel:true},{pasted:'https://evil.example/exec'},{pasted:'https://script.google.com/macros/s/testing/dev'}]){
      server();
      const before=D.clone(properties),editor=setupEditor(options);
      if(options.cancel)configuraBiathlon();else throws(()=>configuraBiathlon());
      equal(properties,before);
      equal(editor.html,'');
    }
  });
  await test('Owner can explicitly choose another deployment while preserving personal accesses',()=>{
    server();
    properties.BIATHLON_SERVICE_URL='https://script.google.com/macros/s/previous-deployment/exec';
    const token=properties.BIATHLON_ADMIN_TOKEN,editor=setupEditor();
    scegliServizioBiathlon();
    equal(editor.prompts,1);
    equal(editor.detections,0);
    equal(properties.BIATHLON_SERVICE_URL,'https://script.google.com/macros/s/chosen-deployment/exec');
    equal(properties.BIATHLON_ADMIN_TOKEN,token);
    equal(post({action:'roster'}).status,'success');
  });
  await test('Deployed handlers open the configured file without an active spreadsheet',()=>{
    server();
    equal(post({action:'roster'}).status,'success');
    equal(doGet({parameter:{token:'coach-token'}}).status,'success');
    equal(post({inserts:[serverPacket()]}).status,'success');
  });
  await test('Missing spreadsheet configuration returns an actionable error without writes',()=>{
    server();
    delete properties.BIATHLON_SPREADSHEET_ID;
    const before=D.clone(sheets.Anagrafica.grid);
    const response=post({inserts:[serverPacket()]});
    equal(response.status,'error');
    assert(response.error.includes('BIATHLON_SPREADSHEET_ID'));
    equal(doGet({parameter:{token:'coach-token'}}).status,'error');
    equal(sheets.Database.getLastRow(),1);
    equal(sheets.Anagrafica.grid,before);
    assert(!sheets._BiathlonDeleted);
  });
  await test('Server insertion is idempotent across retries',()=>{
    server();
    const p=serverPacket();
    equal(post({
      inserts:[p]
    }).status,'success');
    equal(post({
      inserts:[p,p]
    }).status,'success');
    equal(sheets.Database.getLastRow(),2);
    equal(sheets.Database.grid[1][11],'Errore');
    equal(sheets.Database.grid[0].slice(0,15),BIATHLON_HEADERS.slice(0,15));
  });
  await test('Every new training category saves independently and reaches Google with its chosen name',()=>{
    server();
    const s=setup();s.meta.coachName='Coach';
    const modes=['Azzeramento','Tiro da fermo','i1-i2','i3','i4','i5','Gara','Altro'];
    for(const mode of modes){
      D.setContext(s,'1',mode,'T');add(s);
      equal(save(s).series,'1T');
    }
    const restored=D.validate(s),inserts=restored.outbox.map(op=>op.payload);
    equal(post({inserts}).status,'success');
    equal(sheets.Database.grid.slice(1).map(row=>row[2]),modes);
  });
  await test('Database_Colpi receives authenticated series and the connection check does not change data',()=>{
    server();
    sheets.Database_Colpi=sheets.Database;
    delete sheets.Database;
    const before=D.clone(sheets.Anagrafica.grid);
    const connection=post({action:'connection'});
    equal(connection.status,'success');
    equal(connection.databaseSheet,'Database_Colpi');
    equal(connection.coach,'Coach');
    equal(sheets.Anagrafica.grid,before);
    equal(sheets.Database_Colpi.getLastRow(),1);
    assert(!sheets._BiathlonDeleted);
    equal(post({inserts:[serverPacket()]}).status,'success');
    equal(sheets.Database_Colpi.getLastRow(),2);
  });
  await test('An explicitly configured database takes precedence over automatic names',()=>{
    server();
    sheets.Database_Colpi=new Sheet('Database_Colpi',[BIATHLON_HEADERS.slice()]);
    equal(post({action:'connection'}).databaseSheet,'Database_Colpi');
    properties.BIATHLON_DATABASE_SHEET='Database';
    equal(post({inserts:[serverPacket()]}).status,'success');
    equal(sheets.Database.getLastRow(),2);
    equal(sheets.Database_Colpi.getLastRow(),1);
    properties.BIATHLON_DATABASE_SHEET='Missing';
    equal(post({action:'connection'}).status,'error');
  });
  await test('Anonymous and invalid credentials cannot read or change any spreadsheet',()=>{
    server();
    let reads=0;
    const before=D.clone(Object.fromEntries(Object.entries(sheets).map(([k,v])=>[k,v.grid])));
    SpreadsheetApp.openById=()=>{reads++;throw Error('Unauthorized sheet access');};
    for(const token of ['', 'invalid-token']){
      for(const action of ['roster','connection','admin.list']){
        const response=post({token,action});
        equal(response.status,'error');
        assert(!response.roster&&!response.coaches&&!response.coach);
      }
      equal(post({token,inserts:[serverPacket()]}).status,'error');
      equal(post({token,deletes:['old-series-id']}).status,'error');
      equal(doGet({parameter:{token}}).status,'error');
    }
    equal(reads,0);
    equal(Object.fromEntries(Object.entries(sheets).map(([k,v])=>[k,v.grid])),before);
  });
  const admin=(action,extra={})=>post({token:'admin-test-token-that-is-private',action,...extra});
  await test('A coach marked as administrator manages accesses with his own key',()=>{
    server();
    const boss=admin('admin.create',{name:'Boss'}).coaches.find(c=>c.name==='Boss');
    admin('admin.create',{name:'Helper'});
    // Before promotion the coach key cannot manage
    equal(post({token:boss.token,action:'admin.list'}).status,'error');
    equal(admin('admin.promote',{id:boss.id}).coaches.find(c=>c.id===boss.id).admin,true);
    const list=post({token:boss.token,action:'admin.list'});
    equal(list.status,'success');
    equal(list.coaches.find(c=>c.you).id,boss.id);
    // Every coach response tells whether management is available
    equal(post({token:boss.token,action:'roster'}).admin,true);
    const helper=list.coaches.find(c=>c.name==='Helper');
    equal(post({token:helper.token,action:'roster'}).admin,false);
    equal(post({token:helper.token,action:'admin.list'}).status,'error');
    // Promote and demote others, never lock yourself out
    equal(post({token:boss.token,action:'admin.promote',id:helper.id}).coaches.find(c=>c.id===helper.id).admin,true);
    equal(post({token:boss.token,action:'admin.demote',id:helper.id}).coaches.find(c=>c.id===helper.id).admin,false);
    equal(post({token:boss.token,action:'admin.demote',id:boss.id}).status,'error');
    equal(post({token:boss.token,action:'admin.revoke',id:boss.id}).status,'error');
    // Recovery key still works; a revoked administrator loses everything
    admin('admin.revoke',{id:boss.id});
    equal(post({token:boss.token,action:'admin.list'}).status,'error');
    equal(post({token:boss.token,action:'roster'}).status,'error');
  });
  await test('Coach and unauthenticated requests cannot list or manage personal accesses',()=>{
    server();
    for(const action of ['admin.list','admin.create','admin.rotate','admin.revoke']){
      equal(post({action,name:'Intruder'}).status,'error');
      equal(post({action,token:'',name:'Intruder'}).status,'error');
    }
    assert(properties.BIATHLON_COACH_KEYS);
    equal(coachRecords_().length,0);
    equal(post({action:'roster',token:properties.BIATHLON_ADMIN_TOKEN}).status,'error');
  });
  await test('Admin migration preserves every legacy key and its coach without duplicate imports',()=>{
    server();
    const result=admin('admin.list');
    equal(result.status,'success');
    equal(result.coaches.length,2);
    equal(result.coaches.find(c=>c.name==='Coach').token,'coach-token');
    assert(!properties.BIATHLON_COACH_KEYS);
    equal(admin('admin.list').coaches.length,2);
    equal(post({action:'roster'}).status,'success');
  });
  await test('Admin creates a named access; its personal link configures the matching coach',()=>{
    server();
    const result=admin('admin.create',{name:'Allenatore Neve'});
    equal(result.status,'success');
    const coach=result.coaches.find(c=>c.name==='Allenatore Neve');
    assert(coach.active);
    const url='https://script.google.com/macros/s/test-deployment/exec';
    const link=D.invitationLink({coachName:coach.name,apiToken:coach.token,cloudUrl:url},'https://example.test/BiathlonTracker/');
    const config=D.invitation(link);
    equal(config.coachName,coach.name);
    equal(config.apiToken,coach.token);
    equal(post({action:'roster',token:config.apiToken}).coach,coach.name);
    equal(admin('admin.create',{name:'allenatore neve'}).status,'error');
  });
  await test('Revocation blocks old links; rotation reactivates only the new credential',()=>{
    server();
    let coach=admin('admin.create',{name:'Coach New'}).coaches.find(c=>c.name==='Coach New');
    const oldToken=coach.token;
    equal(post({action:'roster',token:oldToken}).status,'success');
    coach=admin('admin.revoke',{id:coach.id}).coaches.find(c=>c.id===coach.id);
    assert(!coach.active);
    equal(coach.token,'');
    equal(post({action:'roster',token:oldToken}).status,'error');
    coach=admin('admin.rotate',{id:coach.id}).coaches.find(c=>c.id===coach.id);
    assert(coach.active&&coach.token!==oldToken);
    equal(post({action:'roster',token:coach.token}).status,'success');
    equal(post({action:'roster',token:oldToken}).status,'error');
    equal(post({action:'roster'}).status,'success');
  });
  await test('Migration retries preserve revocation and never restore a revoked legacy key',()=>{
    server();
    const coach=admin('admin.list').coaches.find(c=>c.name==='Coach');
    admin('admin.revoke',{id:coach.id});
    properties.BIATHLON_COACH_KEYS=JSON.stringify({'coach-token':'Coach'});
    admin('admin.list');
    equal(post({action:'roster'}).status,'error');
    equal(coachRecords_().filter(c=>c.token==='coach-token').length,1);
  });
  await test('Malformed invitation links cannot redirect credentials to another host',()=>{
    const make=(url,extra={})=>'#accesso='+encodeURIComponent(JSON.stringify({v:1,name:'Coach',token:'personal-test-token',url,...extra}));
    const good='https://script.google.com/macros/s/deployment/exec';
    equal(D.invitation(make(good)).role,'coach');
    for(const url of ['https://evil.example/exec','http://script.google.com/macros/s/deployment/exec',good+'?other=1','https://script.google.com.evil.example/macros/s/deployment/exec'])throws(()=>D.invitation(make(url)));
    throws(()=>D.invitation(make(good,{v:999})));
    throws(()=>D.invitation('#accesso=broken%'));
    equal(D.invitation('#gestione='+encodeURIComponent(JSON.stringify({v:1,url:good,token:'private-admin-token'}))).role,'admin');
  });
  await test('Server tombstone prevents delayed inserts from resurrecting deleted series',()=>{
    server();
    const p=serverPacket();
    equal(post({
      deletes:[p.id]
    }).status,'success');
    equal(post({
      inserts:[p]
    }).status,'success');
    equal(sheets.Database.getLastRow(),1);
    equal(sheets._BiathlonDeleted.getLastRow(),2);
  });
  await test('Server soft deletion is idempotent and keeps A:O columns in place',()=>{
    server();
    const p=serverPacket();
    post({
      inserts:[p]
    });
    post({
      deletes:[p.id]
    });
    post({
      deletes:[p.id]
    });
    equal(sheets.Database.grid[1][14],'TRUE');
    equal(sheets.Database.getLastRow(),2);
    equal(sheets._BiathlonDeleted.getLastRow(),2);
  });
  await test('Malformed batch is rejected before any writes',()=>{
    server();
    const p=serverPacket(),bad=D.clone(p);
    bad.id='bad';
    bad.shots[0].x=Infinity;
    const before=D.clone(sheets.Anagrafica.grid);
    equal(post({
      inserts:[p,bad]
    }).status,'error');
    equal(sheets.Database.getLastRow(),1);
    equal(sheets.Anagrafica.grid,before);
  });
  await test('Server computes full-precision results instead of trusting client labels',()=>{
    server();
    const p=serverPacket();
    p.shots[0].esito='Bersaglio';
    p.shots[0].distanza=0;
    post({
      inserts:[p]
    });
    equal(sheets.Database.grid[1][11],'Errore');
    assert(Math.abs(sheets.Database.grid[1][10]-70.49)<1e-9);
  });
  await test('Server roster IDs survive row reordering',()=>{
    server();
    sheets.Anagrafica.grid.push(['Atleta B','b@example.test','']);
    const first=post({
      action:'roster'
    }).roster;
    const tmp=sheets.Anagrafica.grid[1];
    sheets.Anagrafica.grid[1]=sheets.Anagrafica.grid[2];
    sheets.Anagrafica.grid[2]=tmp;
    const second=post({
      action:'roster'
    }).roster;
    equal(first.find(a=>a.name==='Atleta A').id,second.find(a=>a.name==='Atleta A').id);
  });
  await test('Personal keys are required for reads/writes and can be revoked',()=>{
    server();
    equal(doGet({
      parameter:{
      }
    }).status,'error');
    equal(post({
      token:'',inserts:[serverPacket()]
    }).status,'error');
    equal(post({
      action:'roster'
    }).status,'success');
    properties.BIATHLON_COACH_KEYS='{}';
    equal(post({
      action:'roster'
    }).status,'error');
  });
  await test('Server refuses a batch when another invocation owns the lock',()=>{
    server();
    locked=true;
    equal(post({
      inserts:[serverPacket()]
    }).status,'error');
    equal(sheets.Database.getLastRow(),1);
  });
  await test('Spreadsheet formulas in user-provided text are escaped',()=>{
    server();
    const p=serverPacket();
    p.athlete='=IMPORTXML("bad")';
    p.coach='=1+1';
    properties.BIATHLON_COACH_KEYS=JSON.stringify({
      'coach-token':'=1+1'
    });
    equal(post({
      inserts:[p]
    }).status,'success');
    assert(sheets.Database.grid[1][3].startsWith("'="));
    assert(sheets.Database.grid[1][4].startsWith("'="));
  });
  await test('Personal key cannot impersonate another coach or delete their records',()=>{
    server();
    const p=serverPacket();
    equal(post({
      inserts:[p]
    }).status,'success');
    equal(post({
      inserts:[p],token:'other-token'
    }).status,'error');
    equal(post({
      deletes:[p.id],token:'other-token'
    }).status,'error');
    equal(sheets.Database.grid[1][14],'FALSE');
  });
  await test('Server rejects formula identifiers before touching the sheet',()=>{
    server();
    const p=serverPacket();
    p.id='=1+1';
    equal(post({
      inserts:[p]
    }).status,'error');
    equal(sheets.Database.getLastRow(),1);
  });
  await test('Roster merge updates IDs in drafts, history, counters and pending packets',()=>{
    const s=setup();add(s);save(s);add(s);D.mergeRoster(s,[{id:'stable-athlete-id',name:'Atleta A'}]);
    equal(s.meta.currentAthleteId,'stable-athlete-id');equal(D.draft(s).athleteId,'stable-athlete-id');equal(s.series[0].athleteId,'stable-athlete-id');equal(s.outbox[0].payload.athleteId,'stable-athlete-id');equal(D.draft(s).number,2);
  });
  await test('Backup import rejects coordinates outside the target',()=>{const s=setup();add(s);save(s);s.series[0].shots[0].x=401;throws(()=>D.validate(s));});
  await test('Editing an archived series preserves its original date',()=>{const s=setup();add(s);const r=save(s);r.timestamp='2025-01-01T10:00:00.000Z';r.localDate='2025-01-01';D.editSeries(s,r.id);const edited=save(s);equal(edited.timestamp,r.timestamp);equal(edited.localDate,'2025-01-01');});
  await test('Missing acknowledgements and old server versions never empty the queue',async()=>{
    for(const reply of [{status:'success',protocolVersion:1},{status:'success',protocolVersion:2,ack:null}]){const s=setup();add(s);save(s);const {repo,engine}=engineFor(s,async()=>({ok:true,json:async()=>reply}));let failed=false;try{await engine.run();}catch(error){failed=true;}assert(failed);equal(repo.snapshot.outbox.length,1);}
  });
  await test('Requests that time out keep operations and release the synchronization lease',async()=>{
    const s=setup();add(s);save(s);const entered=deferred();const {repo,engine}=engineFor(s,async(url,opts)=>{entered.resolve();return new Promise((resolve,reject)=>opts.signal.addEventListener('abort',()=>{const error=Error('Aborted');error.name='AbortError';reject(error);}));});engine.timeout=90123;
    const pending=engine.run().catch(()=>{});await entered.promise;const timer=Array.from(__timers.values()).find(t=>t.ms===90123);assert(timer);timer.fn();await pending;equal(repo.snapshot.outbox.length,1);assert(!repo.snapshot.meta.syncLease);
  });
  await test('Server appends by actual IDs rather than distant formulas',()=>{server();sheets.Database.grid[20]=['','','formula'];const p=serverPacket();equal(post({inserts:[p]}).status,'success');equal(sheets.Database.grid[1][0],p.id);equal(sheets.Database.grid[20][2],'formula');});
  await test('Server expands the sheet before writing beyond its row limit',()=>{server();sheets.Database.maxRows=1;const p=serverPacket();equal(post({inserts:[p]}).status,'success');assert(sheets.Database.getMaxRows()>=2);});
  function databaseReads(fn){
    const original=Range.prototype.getValues;let cells=0;
    Range.prototype.getValues=function(){if(this.sheet===sheets.Database)cells+=this.nr*this.nc;return original.call(this);};
    try{fn();}finally{Range.prototype.getValues=original;}
    return cells;
  }
  await test('Server index keeps writes from reading every stored shot',()=>{
    server();
    const many=Array.from({length:40},()=>serverPacket());
    equal(post({inserts:many}).status,'success');
    equal(sheets._BiathlonIndex.getLastRow(),41);
    const cells=databaseReads(()=>equal(post({inserts:[serverPacket()]}).status,'success'));
    assert(cells<20,'read '+cells+' cells');
    equal(sheets.Database.getLastRow(),42);
  });
  await test('Server index rejects duplicates across requests and index loss',()=>{
    server();
    const p=serverPacket();
    post({inserts:[p]});post({inserts:[p,p]});
    equal(sheets.Database.getLastRow(),2);
    delete sheets._BiathlonIndex;
    post({inserts:[p]});
    equal(sheets.Database.getLastRow(),2);
    equal(sheets._BiathlonIndex.getLastRow(),2);
  });
  await test('Server index rebuilds after rows added by hand or an interrupted request',()=>{
    server();
    const p=serverPacket(),q=serverPacket();
    post({inserts:[p]});
    // Simulate rows written but index state not saved
    sheets.Database.grid.push([q.id,'2026-01-01','Gara','Coach','Atleta A','T','1T',1,200,220,0,'Bersaglio','C',0,'FALSE','1','s','t']);
    post({inserts:[q]});
    equal(sheets.Database.getLastRow(),3);
    equal(sheets._BiathlonIndex.getLastRow(),3);
  });
  await test('Server deletion finds the right rows after the sheet is sorted by hand',()=>{
    server();
    const a=serverPacket(),b=serverPacket(),c=serverPacket();
    post({inserts:[a,b,c]});
    const header=sheets.Database.grid[0],body=sheets.Database.grid.slice(1).reverse();
    sheets.Database.grid=[header,...body];
    equal(post({deletes:[c.id]}).status,'success');
    const flags=Object.fromEntries(sheets.Database.grid.slice(1).map(r=>[r[0],r[14]]));
    equal(flags[c.id],'TRUE');equal(flags[a.id],'FALSE');equal(flags[b.id],'FALSE');
    equal(post({inserts:[c]}).status,'success');
    equal(sheets.Database.getLastRow(),4);
  });
  await test('Server index keeps series of other coaches protected',()=>{
    server();
    const p=serverPacket();
    post({inserts:[p]});
    const response=post({token:'other-token',deletes:[p.id]});
    equal(response.status,'error');
    equal(sheets.Database.grid[1][14],'FALSE');
  });
  const St=BiathlonStats;
  function archiveAll(token='coach-token'){
    const map=new Map();let state={cursor:1,cursorId:'',tombCursor:1},pages=0,r;
    do{
      r=doPost({postData:{contents:JSON.stringify({token,action:'archive',...state})}});
      equal(r.status,'success');
      St.applyArchivePage(map,r);
      state={cursor:r.cursor,cursorId:r.cursorId,tombCursor:r.tombCursor};
    }while(!r.done&&++pages<50);
    return {map,state,last:r};
  }
  await test('Archive returns the series of every coach, page by page',()=>{
    server();
    BIATHLON_ARCHIVE_PAGE=2;
    try{
      const mine=serverPacket(),theirs=serverPacket();theirs.coach='Other Coach';
      post({inserts:[mine]});post({token:'other-token',inserts:[theirs]});
      const extra=serverPacket();extra.shots=[1,2,3].map(seq=>({seq,x:200+seq,y:220}));
      post({inserts:[extra]});
      const {map}=archiveAll();
      equal(map.size,3);
      equal(map.get(theirs.id).coach,'Other Coach');
      // A series split across pages is reassembled once
      equal(map.get(extra.id).shots.map(s=>s.seq),[1,2,3]);
    }finally{BIATHLON_ARCHIVE_PAGE=5000;}
  });
  await test('Archive download is incremental and receives later deletions',()=>{
    server();
    const a=serverPacket(),b=serverPacket();
    post({inserts:[a]});
    const first=archiveAll();
    post({inserts:[b]});post({deletes:[a.id]});
    const r=doPost({postData:{contents:JSON.stringify({token:'coach-token',action:'archive',...first.state})}});
    equal(r.reset,false);
    equal(r.rows.length,1);
    St.applyArchivePage(first.map,r);
    equal(Array.from(first.map.keys()),[b.id]);
  });
  await test('Archive restarts from the beginning after the sheet is sorted by hand',()=>{
    server();
    const a=serverPacket(),b=serverPacket();
    post({inserts:[a,b]});
    const first=archiveAll();
    const header=sheets.Database.grid[0];sheets.Database.grid=[header,...sheets.Database.grid.slice(1).reverse()];
    const r=doPost({postData:{contents:JSON.stringify({token:'coach-token',action:'archive',...first.state})}});
    equal(r.reset,true);
    equal(r.rows.length,2);
  });
  await test('Archive reads existing rows: date cells, boolean flags and empty P-R columns',()=>{
    server();
    Utilities.formatDate=(d,tz,f)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    globalThis.Session={getScriptTimeZone:()=>'Europe/Rome'};
    // Same shape as the production sheet, headers included
    sheets.Database_Colpi=new Sheet('Database_Colpi',[
      ['ID serie','Data','Tipo','Allenatore','Atleta','Posizione','Serie','N_Colpo','X','Y_Grafico','Distanza','Esito','Dir_Vento','Int_Vento','Eliminato','AtletaID','SessioneID','TimeStamp','EmailAtleta'],
      ['1789195576501_vu46o',new Date(2026,8,12),'Azzeramento','Riccardo Finco','Angela Frigo','P','1P',1,358,55,228,'Errore','C',0,false],
      ['1789195576501_vu46o',new Date(2026,8,12),'Azzeramento','Riccardo Finco','Angela Frigo','P','1P',2,174,187,42,'Bersaglio','C',0,false],
      ['1790089445273_n7pjq',new Date(2026,8,22),'L2','Riccardo Finco','Angela Frigo','T','1T',1,241,117,111,'Errore','C',0,true]
    ]);
    delete sheets.Database;
    const {map}=archiveAll();
    equal(Array.from(map.keys()),['1789195576501_vu46o']);
    const s=map.get('1789195576501_vu46o');
    equal(s.date,'2026-09-12');equal(s.type,'Azzeramento');equal(s.shots.length,2);
    equal(s.shots[0],{seq:1,x:358,y:55,esito:'Errore'});
    equal(sheets.Database_Colpi.grid[0][9],'Y_Grafico');
  });
  await test('Server responses carry the protocol version, also on refusals',()=>{
    server();
    equal(post({action:'roster'}).serverVersion,5);
    equal(post({token:'wrong-token-value',action:'archive'}).serverVersion,5);
  });
  await test('Refusals keep the server version so the app can detect an outdated deployment',async()=>{
    const s=setup();
    for(const [reply,version] of [[{status:'error',error:'Accesso allenatore non valido o revocato.'},0],[{status:'error',serverVersion:3,error:'x'},3]]){
      const {engine}=engineFor(s,async()=>({ok:true,json:async()=>reply}));
      let caught=null;
      try{await engine.request({cloudUrl:'https://script.google.com/macros/s/test/exec',apiToken:'token-value-long-enough',coachName:'Coach'},{action:'archive'});}catch(error){caught=error;}
      assert(caught&&caught.server===true);
      equal(caught.serverVersion,version);
    }
  });
  await test('Archive refuses requests without a valid coach or administrator key',()=>{
    server();
    post({inserts:[serverPacket()]});
    equal(doPost({postData:{contents:JSON.stringify({token:'wrong-token-value',action:'archive'})}}).status,'error');
    equal(doPost({postData:{contents:JSON.stringify({action:'archive'})}}).status,'error');
  });
  await test('Archive is readable with the administrator key, which still cannot write series',()=>{
    server();
    const p=serverPacket();post({inserts:[p]});
    const admin=properties.BIATHLON_ADMIN_TOKEN;
    const r=doPost({postData:{contents:JSON.stringify({token:admin,action:'archive'})}});
    equal(r.status,'success');equal(r.coach,'');equal(r.rows.length,1);
    equal(doPost({postData:{contents:JSON.stringify({token:admin,inserts:[serverPacket()]})}}).status,'error');
    equal(sheets.Database.getLastRow(),2);
  });
  function statSeries(over){
    return {id:over.id||'s'+Math.random(),date:'2026-11-20',type:'i3',coach:'Coach',athlete:'Anna',athleteId:'a1',position:'T',series:'1T',number:1,windDir:'C',windInt:0,shots:[],...over};
  }
  // Two athletes with an ID each, one link for the first
  function athleteServer(){
    server();
    sheets.Anagrafica.grid=[['Nome','Email','Note','AtletaID'],['Atleta A','a@example.test','','1'],['Atleta B','b@example.test','','2']];
    return post({action:'athletes.create',id:'1'}).athletes.find(a=>a.id==='1');
  }
  function athletePacket(over={}){
    return {...serverPacket(),coach:'Atleta A (atleta)',...over};
  }
  await test('Any coach hands out one link per athlete; it opens only that athlete',()=>{
    const a=athleteServer();
    assert(a.active&&a.token.length>=16);
    const invite=D.invitation(D.invitationLink({role:'athlete',coachName:a.name,apiToken:a.token,cloudUrl:'https://script.google.com/macros/s/test/exec'},'https://example.test/app/'));
    equal([invite.role,invite.coachName,invite.apiToken],['athlete','Atleta A',a.token]);
    const me=post({token:a.token,action:'roster'});
    equal([me.coach,me.admin,me.athlete,me.roster],['Atleta A (atleta)',false,{id:'1',name:'Atleta A'},[{id:'1',name:'Atleta A'}]]);
    const listed=post({token:'other-token',action:'athletes.list'}).athletes;
    equal(listed.map(x=>[x.name,x.active,Boolean(x.token)]),[['Atleta A',true,true],['Atleta B',false,false]]);
    assert(/^\d{4}-\d{2}-\d{2}$/.test(listed[0].lastSeen));
    equal(post({action:'athletes.create',id:'missing'}).status,'error');
  });
  await test('An athlete key never reaches coach, management or anonymous-only paths',()=>{
    const a=athleteServer();
    for(const action of ['athletes.list','athletes.create','athletes.revoke','admin.list','admin.create','admin.promote','connection','unknown'])equal(post({token:a.token,action,id:'2',name:'X'}).status,'error');
    equal(doGet({parameter:{token:a.token}}).status,'error');
    equal(post({token:'',action:'athletes.list'}).status,'error');
    equal(admin('admin.create',{name:'Atleta A (Atleta)'}).status,'error');
  });
  await test('An athlete downloads only their own series, old rows without ID included',()=>{
    const a=athleteServer(),mine=serverPacket(),theirs={...serverPacket(),athleteId:'2',athlete:'Atleta B'};
    post({inserts:[theirs]});post({inserts:[mine]});
    const old=(id,name)=>[id,'2025-01-01','Gara','Coach',name,'T','1T',1,200,220,0,'Bersaglio','C',0,'FALSE'];
    sheets.Database.grid.push(old('old-a','atleta a'),old('old-b','Atleta B'));
    const {map}=archiveAll(a.token);
    equal(Array.from(map.keys()).sort(),[mine.id,'old-a'].sort());
    equal(archiveAll().map.size,4);
    // A shared name proves nothing: the old row stays with the coaches
    sheets.Anagrafica.grid.push(['Atleta A','','','3']);
    equal(Array.from(archiveAll(a.token).map.keys()),[mine.id]);
  });
  await test('An athlete records and deletes only their own series',()=>{
    const a=athleteServer(),coachSeries=serverPacket(),mine=athletePacket({athlete:'Altro nome'});
    post({inserts:[coachSeries]});
    equal(post({token:a.token,inserts:[mine]}).ack.inserts,[mine.id]);
    const row=sheets.Database.grid.find(r=>r[0]===mine.id);
    equal([row[3],row[4],row[15]],['Atleta A (atleta)','Atleta A','1']);
    equal(post({token:a.token,inserts:[athletePacket({athleteId:'2'})]}).status,'error');
    equal(post({token:a.token,inserts:[athletePacket({coach:'Coach'})]}).status,'error');
    equal(post({token:a.token,deletes:[coachSeries.id]}).status,'error');
    equal(post({deletes:[mine.id]}).status,'error');
    // Another athlete with the same name has the same signature, not the same series
    sheets.Anagrafica.grid.push(['Atleta A','','','3']);
    const twin=post({action:'athletes.create',id:'3'}).athletes.find(x=>x.id==='3');
    equal(post({token:twin.token,deletes:[mine.id]}).status,'error');
    equal(post({token:a.token,deletes:[mine.id]}).ack.deletes,[mine.id]);
    equal(archiveAll(a.token).map.size,1);
  });
  await test('Revoked, replaced or orphaned athlete links stop working and series stay',()=>{
    const a=athleteServer(),mine=athletePacket();
    post({token:a.token,inserts:[mine]});
    equal(post({action:'athletes.revoke',id:'1'}).athletes[0].token,'');
    assert(/revocato/.test(post({token:a.token,action:'archive'}).error));
    const again=post({action:'athletes.create',id:'1'}).athletes[0];
    assert(again.token!==a.token);
    equal(post({token:a.token,action:'roster'}).status,'error');
    equal(archiveAll(again.token).map.size,1);
    // Out of the roster: no access, and the coach still sees the live link to revoke
    sheets.Anagrafica.grid.splice(1,1);
    equal(post({token:again.token,action:'archive'}).status,'error');
    equal(post({token:again.token,inserts:[athletePacket()]}).status,'error');
    assert(post({action:'athletes.list'}).athletes.some(x=>x.id==='1'&&x.missing&&x.active));
    equal(post({action:'athletes.revoke',id:'1'}).athletes.some(x=>x.id==='1'),false);
  });
  await test('A device becomes an athlete\'s only when it holds nobody else\'s data',()=>{
    const access={coachName:'Atleta A (atleta)',cloudUrl:'https://script.google.com/macros/s/test/exec',apiToken:'personal-athlete-token'},anna={id:'1',name:'Atleta A'};
    const fresh=D.create();
    D.activateAthlete(fresh,anna,access);
    equal([fresh.meta.athleteId,fresh.meta.currentAthleteId,fresh.meta.activeIds,D.draft(fresh,false).athleteId],['1','1',['1'],'1']);
    add(fresh);save(fresh);
    equal(fresh.outbox[0].payload.coach,'Atleta A (atleta)');
    // The same athlete can use a new link, another one cannot
    D.activateAthlete(fresh,anna,{...access,apiToken:'second-athlete-token'});
    equal([fresh.meta.apiToken,fresh.series.length],['second-athlete-token',1]);
    const refused=(state,athlete)=>{const before=JSON.stringify(state);let error=null;try{D.activateAthlete(state,athlete,access);}catch(e){error=e;}assert(error);equal(JSON.stringify(state),before);};
    refused(fresh,{id:'2',name:'Atleta B'});
    const coach=D.create();coach.meta.apiToken='coach-token';refused(coach,anna);
    const used=setup();add(used);refused(used,anna);
    equal(D.validate(fresh).meta.athleteId,'1');
  });
  await test('Statistics filter by period, athlete, coach, shot number and result',()=>{
    const hit={seq:1,x:200,y:220,esito:'Bersaglio'},miss={seq:2,x:300,y:220,esito:'Errore'};
    const list=[
      statSeries({id:'1',shots:[hit,miss]}),
      statSeries({id:'2',date:'2026-11-25',coach:'Other',shots:[hit]}),
      statSeries({id:'3',athleteId:'b2',athlete:'Bea',shots:[miss]})
    ];
    const base={from:'',to:'',athletes:null,coaches:null,types:null,seqs:null,number:0,esito:'all',windMin:0,windMax:90};
    equal(St.shots(list,base).length,4);
    equal(St.shots(list,{...base,from:'2026-11-21'}).length,1);
    equal(St.shots(list,{...base,athletes:new Set(['a1'])}).length,3);
    equal(St.shots(list,{...base,coaches:new Set(['Coach'])}).length,3);
    equal(St.shots(list,{...base,seqs:new Set([2])}).length,2);
    equal(St.shots(list,{...base,esito:'miss'}).length,2);
    equal(St.shots(list,{...base,windMin:1}).length,0);
    // Degrees and old levels share one scale: level 2 was drawn at 30 degrees
    const windy=[statSeries({windDir:'N',windInt:2,shots:[hit]}),statSeries({windDir:'N',windInt:2,windDeg:35,shots:[hit]})];
    equal(St.shots(windy,{...base,windMin:30,windMax:30}).length,1);
    equal(St.shots(windy,{...base,windMin:30,windMax:35}).length,2);
  });
  await test('Statistics compute percentage per shot number and mean point in millimetres',()=>{
    const list=[statSeries({shots:[{seq:1,x:200,y:220,esito:'Bersaglio'},{seq:2,x:236,y:184,esito:'Bersaglio'}]}),statSeries({position:'P',series:'1P',shots:[{seq:1,x:20,y:220,esito:'Errore'}]})];
    const sum=St.summary(St.shots(list,{esito:'all'}));
    equal(sum.T.pct,100);
    equal(sum.P.pct,0);
    equal(sum.T.perSeq.map(g=>g.seq),[1,2]);
    assert(Math.abs(sum.T.mpi.right-18*57.5/180)<1e-9);
    assert(Math.abs(sum.T.mpi.up-18*57.5/180)<1e-9);
    equal(St.offsetText(sum.T.mpi),'5,8 mm a destra · 5,8 mm in alto');
    equal(sum.P.mpi.right<0,true);
  });
  await test('Statistics merge Google archive with unsent local series and pending deletes',()=>{
    const s=setup();add(s);const local=save(s);add(s);const gone=save(s);
    D.removeSeries(s,gone.id);
    const archived=statSeries({id:'remote'}),deletedRemote=statSeries({id:gone.id});
    const merged=St.mergeSources([archived,deletedRemote],s);
    equal(merged.map(x=>x.id).sort(),['remote',local.id].sort());
    equal(merged.find(x=>x.id===local.id).source,'local');
  });
  await test('Statistics join old sheet rows without athlete ID to the same athlete',()=>{
    const map=new Map();
    // Old row: columns P-R empty, as in the existing sheet
    St.applyArchivePage(map,{rows:[['old-1','2026-09-12','L2','Riccardo Finco','Angela Frigo','T','1T',1,200,220,'Bersaglio','C',0,false,'','','']]});
    St.applyArchivePage(map,{rows:[['new-1','2026-11-20','i3','Coach','Angela Frigo','T','1T',1,210,220,'Bersaglio','C',0,false,'uuid-a','s','2026-11-20T10:00:00Z']]});
    const merged=St.mergeSources(Array.from(map.values()),null);
    equal(merged.map(s=>s.athleteId),['uuid-a','uuid-a']);
    equal(St.athletes(merged),[{id:'uuid-a',name:'Angela Frigo'}]);
    const onlyOld=St.mergeSources([map.get('old-1')],{meta:{roster:[{id:'roster-a',name:'Angela Frigo'}]},series:[],outbox:[]});
    equal(onlyOld[0].athleteId,'roster-a');
  });
  await test('Wind in degrees keeps a level readable by older apps and scripts',()=>{
    equal(D.windFrom('NE',45),{dir:'NE',int:3,deg:45});
    equal(D.windFrom('NE',5),{dir:'NE',int:1,deg:5});
    equal(D.windFrom('NE',90).int,5);
    equal(D.windFrom('NE',0),{dir:'C',int:0,deg:0});
    equal(D.windFrom('C',40),{dir:'C',int:0,deg:0});
    for(const bad of [-5,95,12.5,NaN,'45']){
      let refused=false;
      try{D.windFrom('N',bad);}catch(error){refused=true;}
      assert(refused,'accepted '+bad);
    }
    equal([0,1,2,3,4,5].map(level=>D.tilt(level)),[0,15,30,45,65,90]);
    equal(D.tilt(3,50),50);
  });
  await test('Degrees follow a series through saving, correction and backup; old series gain none',()=>{
    const s=setup();
    D.draft(s).wind=D.windFrom('E',35);add(s);
    const r=save(s);
    equal([r.windDir,r.windInt,r.windDeg],['E',2,35]);
    equal(D.packet(r).windDeg,35);
    D.editSeries(s,r.id);
    equal(D.draft(s).wind,{dir:'E',int:2,deg:35});
    equal(save(s).windDeg,35);
    const old=setup();
    D.draft(old).wind={dir:'E',int:2};add(old);
    const before=save(old);
    equal('windDeg' in before||'windDeg' in D.packet(before),false);
    D.editSeries(old,before.id);
    equal('windDeg' in save(old),false);
    equal(D.validate(D.clone(s)).series[0].windDeg,35);
  });
  await test('Server stores degrees under their own header and leaves the owner columns alone',()=>{
    server();
    const headers=[...BIATHLON_HEADERS,'EmailAtleta'];
    sheets.Database=new Sheet('Database',[headers,['old','2026-01-01','Gara','Coach','Atleta A','T','1T',1,200,220,0,'Bersaglio','N',3,'FALSE','1','s','2026-01-01T10:00:00Z','a@example.test']]);
    const plain=serverPacket(),p=serverPacket();
    equal(post({inserts:[plain]}).status,'success');
    equal(sheets.Database.grid[0].length,19);
    p.windDir='N';p.windInt=3;p.windDeg=50;p.shots=[1,2].map(seq=>({seq,x:200,y:220}));
    equal(post({inserts:[p]}).status,'success');
    equal(sheets.Database.grid[0].slice(17),['Timestamp','EmailAtleta','VentoGradi']);
    equal(sheets.Database.grid[1][18],'a@example.test');
    for(const row of sheets.Database.grid.slice(3)){equal(row[18]??'','');equal(row[19],50);}
    // The owner may move the column
    for(const row of sheets.Database.grid){const [mail,deg]=[row[18]??'',row[19]??''];row[18]=deg;row[19]=mail;}
    const {map}=archiveAll();
    equal([map.get('old').windDeg,map.get(plain.id).windDeg,map.get(p.id).windDeg],[undefined,undefined,50]);
    const q=serverPacket();q.windDeg=0;
    post({inserts:[q]});
    equal(sheets.Database.grid.at(-1)[18],0);
    equal(archiveAll().map.get(q.id).windDeg,0);
  });
  await test('Server refuses degrees out of range and still accepts packets without them',()=>{
    server();
    for(const windDeg of [-1,91,45.5,'45']){
      const p=serverPacket();p.windDeg=windDeg;
      equal(post({inserts:[p]}).status,'error');
    }
    equal(sheets.Database.getLastRow(),1);
    equal(post({inserts:[serverPacket()]}).status,'success');
  });
  await test('Statistics keep the degrees of this device when the sheet only has the level',()=>{
    const s=setup();
    D.draft(s).wind=D.windFrom('N',50);add(s);const local=save(s);
    const row=over=>statSeries({id:local.id,windDir:'N',windInt:3,...over});
    equal(St.mergeSources([row()],s)[0].windDeg,50);
    equal(St.mergeSources([row({windDeg:45})],s)[0].windDeg,45);
  });
  await test('Heatmap density peaks where the shots are',()=>{
    equal(St.density([]),null);
    const list=Array.from({length:20},(_,i)=>({x:120+i%3,y:300+i%2})).concat({x:320,y:100}),d=St.density(list);
    let best=0;
    d.values.forEach((v,i)=>{if(v>d.values[best])best=i;});
    assert(Math.abs(best%d.w*2-121)<=4&&Math.abs(Math.floor(best/d.w)*2-300)<=4);
    equal(d.values[best],1);
    assert(d.values[50*d.w+160]>0&&d.values[50*d.w+160]<.2);
    // One shot on the very edge must not leave the grid
    equal(St.density([{x:400,y:440}]).values.length,d.values.length);
  });
  await test('Statistics colour groups and quick periods',()=>{
    const shot={hit:true,seq:1,series:statSeries({number:3,windInt:4})};
    equal(St.colorKey(shot,'esito'),'hit');
    equal(St.colorKey(shot,'series'),'3');
    equal(St.colorKey(shot,'wind'),'65');
    equal(St.colorKey({...shot,series:statSeries({windInt:4,windDeg:70})},'wind'),'70');
    equal(St.colorKey(shot,'athlete'),'a1');
    const now=new Date(2026,10,25,12);
    equal(St.period('today',now),{from:'2026-11-25',to:'2026-11-25'});
    equal(St.period('7',now),{from:'2026-11-19',to:'2026-11-25'});
    equal(St.period('all',now),{from:'',to:''});
  });
  await test('Saving a correction of an archived series returns new series to the current session',()=>{
    const s=setup();add(s);const old=save(s),oldSession=s.meta.sessionId;
    D.startSession(s,['1']);const today=s.meta.sessionId;
    D.editSeries(s,old.id);equal(s.meta.sessionId,oldSession);
    const corrected=save(s);equal(corrected.sessionId,oldSession);equal(s.meta.sessionId,today);
    add(s);const next=save(s);equal(next.sessionId,today);equal(next.series,'1T');
  });
  await test('Cancelling a correction of an archived series returns to the current session',()=>{
    const s=setup();add(s);const old=save(s);
    D.startSession(s,['1']);const today=s.meta.sessionId;
    D.editSeries(s,old.id);const k=D.draft(s).key;
    delete s.meta.drafts[k];D.returnToLiveSession(s);D.draft(s);
    equal(s.meta.sessionId,today);equal(D.draft(s).sessionId,today);
    assert(s.series.some(r=>r.id===old.id));
  });
  await test('Saving a resumed draft of an old session returns to the current session',()=>{
    const s=setup();add(s);const oldSession=s.meta.sessionId,oldKey=D.draft(s).key;
    D.startSession(s,['2']);const today=s.meta.sessionId;
    s.meta.activeIds.push('1');s.meta.sessionId=oldSession;D.setContext(s,'1',s.meta.drafts[oldKey].mode,s.meta.drafts[oldKey].position);
    const resumed=save(s);equal(resumed.sessionId,oldSession);equal(s.meta.sessionId,today);
    assert(!Object.values(s.meta.drafts).some(d=>d.sessionId===oldSession&&!d.shots.length));
  });
  await test('Moving a correction onto an occupied draft keeps both in the archived session',()=>{
    const s=setup();add(s);const old=save(s),oldSession=s.meta.sessionId;
    D.startSession(s,['1']);
    D.editSeries(s,old.id);
    s.meta.drafts[D.key({...s.meta,currentMode:'Gara'})]={key:D.key({...s.meta,currentMode:'Gara'}),sessionId:oldSession,athleteId:'1',athleteName:'Atleta A',mode:'Gara',position:'T',number:1,wind:{dir:'C',int:0},shots:[D.shot(200,220,'T',1)],version:3,replacesId:null};
    const moved=moveSeries(s,'Gara','T',3);
    equal(moved.sessionId,oldSession);equal(s.meta.sessionId,oldSession);
    assert(s.series.some(r=>r.sessionId===oldSession&&r.type==='Gara'));
  });
  globalThis.testDone=true;
})().catch(error=>{
  testResults.push({
    name:'test harness',ok:false,error:String(error.stack||error)
  });
  testDone=true;
});
