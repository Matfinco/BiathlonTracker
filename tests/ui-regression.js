(async function(){
  const element=id=>document.getElementById(id),assert=(v,m='Assertion failed')=>{
    if(!v)throw Error(m);
  };
  const flush=async()=>{
    for(let i=0;i<15;i++)await Promise.resolve();
  };
  async function reset(){
    for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();
    const s=BiathlonDomain.clone(__uiInitial);
    s.meta.revision=__uiRepo.snapshot.meta.revision+1;
    BiathlonDomain.draft(s);
    __uiRepo.snapshot=s;
    await __uiRepo.onchange();
    await flush();
    if(element('edit-button').getAttribute('aria-pressed')==='true')await element('edit-button').click();
  }
  async function test(name,fn,resetBefore=true){
    try{
      if(resetBefore)await reset();
      await fn();
      testResults.push({
        name,ok:true
      });
    }catch(error){
      testResults.push({
        name,ok:false,error:String(error.message||error)+' '+String(error.stack||'')
      });
    }
  }
  async function tap(x=195,y=214.5,extra={
  }){
    const target=element('target-box');
    await target.emit('pointerdown',{
      pointerId:1,isPrimary:true,button:0,clientX:x,clientY:y,...extra
    });
    await target.emit('pointerup',{
      pointerId:1,isPrimary:true,button:0,clientX:x,clientY:y,...extra
    });
    await flush();
  }
  async function settings(){
    await element('menu-open').click();
    await document.querySelectorAll('[data-open]').find(b=>b.dataset.open==='account-dialog').click();
  }
  await flush();
  assert(element('startup').hidden,'Application did not start');
  assert(!element('app').inert,'Application still inert');
  await test('A personal invite survives an update reload and still requires explicit activation',()=>{
    assert(element('access-dialog').open);
    assert(element('access-description').textContent.includes('Coach Invito'));
    assert(!__uiRepo.snapshot.meta.apiToken);
    assert(!__uiSession.has('biathlon-update-pending-access'),'Pending credential was not removed after recovery');
    assert(!location.href.includes('pending-personal-test-token'));
  },false);
  await test('UI starts with 5-shot limit and explicit athlete/context',async()=>{
    assert(element('shot-count').textContent==='0 / 5 colpi');
    assert(element('athlete-select').value==='1');
    assert(element('position-button').textContent==='T');
  });
  await test('Updated training menu keeps an old series editable and saves new selections with their names',async()=>{
    const s=__uiRepo.snapshot,D=BiathlonDomain;
    D.setContext(s,'1','L3','T');
    let draft=D.draft(s);D.addShot(s,200,220,draft.key,draft.version);
    draft=D.draft(s);D.saveSeries(s,draft.key,draft.version);
    await __uiRepo.onchange();await flush();
    await element('history-open').click();
    await element('history-list').children[0].children[1].children[1].click();await flush();
    assert(element('mode-select').value==='L3');
    assert(element('mode-select').children.find(o=>o.value==='L3').hidden);
    await tap(240,240);await element('save-button').click();await flush();
    assert(__uiRepo.snapshot.series[0].type==='L3');
    const modes=['Azzeramento','Tiro da fermo','i1-i2','i3','i4','i5','Gara','Altro'];
    assert(JSON.stringify(element('mode-select').children.filter(o=>!o.hidden).map(o=>o.value))===JSON.stringify(modes));
    for(const mode of modes){
      element('mode-select').value=mode;await element('mode-select').emit('change');await flush();
      await tap();await element('save-button').click();await flush();
      assert(__uiRepo.snapshot.series.at(-1).type===mode);
      assert(__uiRepo.snapshot.outbox.at(-1).payload.type===mode);
    }
  });
  await test('Public access can keep local athletes offline but cannot download or upload to Google',async()=>{
    let calls=0;
    const oldFetch=globalThis.fetch;
    globalThis.fetch=async()=>{calls++;throw Error('Anonymous cloud request');};
    navigator.onLine=true;
    try{
      await tap();await element('save-button').click();await flush();
      await settings();
      assert(element('access-status').textContent==='Nessun allenatore');
      assert(element('roster-list').children.length===2);
      await element('roster-download').click();await flush();
      await element('sync-now').click();await flush();
      assert(calls===0);
      assert(__uiRepo.snapshot.outbox.length===1);
      assert(__uiRepo.snapshot.meta.roster.length===2);
      const fresh=BiathlonDomain.create();
      assert(fresh.meta.roster.length===0&&!fresh.meta.apiToken&&!fresh.meta.adminToken);
    }finally{globalThis.fetch=oldFetch;navigator.onLine=false;}
  });
  await test('Connection check identifies the destination with a personal credential and no data upload',async()=>{
    const oldFetch=globalThis.fetch;
    let request;
    globalThis.fetch=async(url,options)=>{
      request=JSON.parse(options.body);
      return {ok:true,json:async()=>({status:'success',protocolVersion:2,coach:'Coach',databaseSheet:'Database_Colpi'})};
    };
    navigator.onLine=true;
    try{
      await settings();
      element('coach-name').value='Coach';
      element('cloud-url').value='https://script.google.com/macros/s/test/exec';
      element('api-token').value='personal-test-token';
      await element('connection-check').click();await flush();
      assert(request.action==='connection'&&request.token==='personal-test-token');
      assert(!request.inserts&&!request.deletes);
      assert(element('connection-result').textContent.includes('Database_Colpi'));
      assert(!__uiRepo.snapshot.meta.apiToken,'Checking must not save credentials before confirmation');
    }finally{globalThis.fetch=oldFetch;navigator.onLine=false;}
  });
  await test('Preferences and manual access are saved separately and the menu shows the account',async()=>{
    const m=__uiRepo.snapshot.meta;
    Object.assign(m,{coachName:'',cloudUrl:'',apiToken:'',adminUrl:'',adminToken:'',coachAdmin:false});
    await __uiRepo.onchange();await flush();
    await element('menu-open').click();
    assert(element('menu-account').textContent.startsWith('Nessun accesso'));
    assert(element('admin-open').hidden);
    // Preferences do not read or store access fields
    await document.querySelectorAll('[data-open]').find(b=>b.dataset.open==='settings-dialog').click();
    element('shot-limit').value='7';
    await element('settings-form').emit('submit');await flush();
    assert(__uiRepo.snapshot.meta.shotLimit===7&&!__uiRepo.snapshot.meta.apiToken);
    element('settings-dialog').close();
    // Manual access does not touch preferences
    await settings();
    element('coach-name').value='Coach Manuale';
    element('cloud-url').value='https://script.google.com/macros/s/test/exec';
    element('api-token').value='manual-personal-test-token';
    element('shot-limit').value='3';
    await element('manual-access-form').emit('submit');await flush();
    assert(__uiRepo.snapshot.meta.apiToken==='manual-personal-test-token');
    assert(__uiRepo.snapshot.meta.shotLimit===7);
    element('account-dialog').close();
    await element('menu-open').click();
    assert(element('menu-account').textContent==='Coach Manuale');
    element('menu-dialog').close();
    Object.assign(__uiRepo.snapshot.meta,{coachName:'',cloudUrl:'',apiToken:'',shotLimit:5});
    await __uiRepo.onchange();await flush();
  });
  await test('Administrator can activate a separate coach access on the same device',async()=>{
    const oldFetch=globalThis.fetch;
    const endpoint='https://script.google.com/macros/s/test/exec',adminToken='private-admin-test-token',coachToken='personal-coach-test-token';
    const s=__uiRepo.snapshot;
    s.meta.adminUrl=endpoint;s.meta.adminToken=adminToken;
    await __uiRepo.onchange();await flush();
    const requests=[];
    globalThis.fetch=async(url,options)=>{
      const request=JSON.parse(options.body);requests.push(request);
      if(request.action==='admin.list'){
        assert(request.token===adminToken);
        return {ok:true,json:async()=>({status:'success',protocolVersion:2,coaches:[{id:'coach-id',name:'Coach',active:true,token:coachToken,keyHint:'st-token'}]})};
      }
      assert(request.action==='roster'&&request.token===coachToken);
      return {ok:true,json:async()=>({status:'success',protocolVersion:2,coach:'Coach',roster:[{id:'remote-id',name:'Atleta remoto'}]})};
    };
    navigator.onLine=true;
    try{
      await settings();
      assert(element('access-status').textContent==='Amministratore');
      await element('admin-open').click();await flush();
      const use=element('admin-coaches').querySelectorAll('button').find(b=>b.dataset.action==='use-access');
      assert(use);
      await use.click();await flush();
      assert(!__uiRepo.snapshot.meta.apiToken);
      assert(requests.length===1,'Coach activation must require confirmation');
      await element('access-activate').click();await flush();
      assert(__uiRepo.snapshot.meta.apiToken===coachToken);
      assert(__uiRepo.snapshot.meta.adminToken===adminToken);
      assert(__uiRepo.snapshot.meta.cloudUrl===endpoint);
      assert(__uiRepo.snapshot.meta.roster.some(a=>a.id==='remote-id'));
      assert(element('access-status').textContent==='Coach');
    }finally{globalThis.fetch=oldFetch;navigator.onLine=false;}
  });
  await test('An administrator picks a name once and gets everything a coach has',async()=>{
    const oldFetch=globalThis.fetch,endpoint='https://script.google.com/macros/s/test/exec',adminToken='private-admin-test-token',requests=[];
    Object.assign(__uiRepo.snapshot.meta,{adminUrl:endpoint,adminToken,coachName:'',cloudUrl:'',apiToken:'',coachAdmin:false});
    await __uiRepo.onchange();await flush();
    let key='personal-coach-test-token',admin=false;
    globalThis.fetch=async(url,options)=>{
      const request=JSON.parse(options.body);requests.push(request.action);
      if(request.action==='admin.promote')admin=true;
      if(request.action.startsWith('admin.')){
        assert(request.token===adminToken);
        return {ok:true,json:async()=>({status:'success',protocolVersion:2,serverVersion:5,coaches:[{id:'coach-id',name:'Coach',active:true,admin,token:key,keyHint:'st-token'}]})};
      }
      return {ok:true,json:async()=>request.token===key
        ?{status:'success',protocolVersion:2,serverVersion:5,coach:'Coach',admin,roster:[{id:'remote-id',name:'Atleta remoto'}]}
        :{status:'error',serverVersion:5,error:'Accesso allenatore non valido o revocato.'}};
    };
    navigator.onLine=true;
    try{
      // Downloading the athletes asks for the name instead of refusing
      await element('roster-download').click();await flush();
      assert(element('identity-dialog').open);
      await element('identity-list').querySelectorAll('button')[0].click();await flush();
      assert(requests.join()==='admin.list,admin.promote,roster',requests.join());
      const m=__uiRepo.snapshot.meta;
      assert(!element('identity-dialog').open&&m.coachName==='Coach'&&m.apiToken===key&&m.coachAdmin&&m.adminToken===adminToken);
      assert(m.roster.some(a=>a.id==='remote-id'));
      // A key regenerated elsewhere is replaced without a new activation
      key='regenerated-coach-test-token';
      const download=element('roster-download').click();await flush();await flush();
      assert(__uiRepo.snapshot.meta.apiToken===key);
      assert(element('confirm-dialog').open);
      element('confirm-dialog').close('cancel');await download;await flush();
    }finally{globalThis.fetch=oldFetch;navigator.onLine=false;}
  });
  await test('An outdated script is named as the cause instead of the access',async()=>{
    const oldFetch=globalThis.fetch;
    Object.assign(__uiRepo.snapshot.meta,{adminUrl:'https://script.google.com/macros/s/test/exec',adminToken:'private-admin-test-token'});
    await __uiRepo.onchange();await flush();
    globalThis.fetch=async()=>({ok:true,json:async()=>({status:'error',serverVersion:4,error:'Accesso allenatore non valido o revocato.'})});
    navigator.onLine=true;
    try{
      await element('athlete-access-open').click();await flush();
      assert(/codice vecchio/.test(element('athlete-access-status').textContent),element('athlete-access-status').textContent);
      element('athlete-access-dialog').close();
    }finally{globalThis.fetch=oldFetch;navigator.onLine=false;}
  });
  await test('A coach administrator opens management without the recovery link',async()=>{
    const oldFetch=globalThis.fetch,endpoint='https://script.google.com/macros/s/test/exec',coachToken='personal-coach-test-token';
    const s=__uiRepo.snapshot;
    Object.assign(s.meta,{adminUrl:'',adminToken:'',coachName:'Coach',cloudUrl:endpoint,apiToken:coachToken,coachAdmin:false});
    await __uiRepo.onchange();await flush();
    let allowed=true;
    globalThis.fetch=async(url,options)=>{
      const request=JSON.parse(options.body);
      assert(request.action==='admin.list'&&request.token===coachToken);
      return {ok:true,json:async()=>allowed
        ?{status:'success',protocolVersion:2,coaches:[{id:'coach-id',name:'Coach',active:true,admin:true,you:true,token:coachToken,keyHint:'st-token'}]}
        :{status:'error',serverVersion:3,error:'Accesso amministratore non valido. Serve un allenatore amministratore.'}};
    };
    navigator.onLine=true;
    try{
      await element('admin-open').click();await flush();
      assert(__uiRepo.snapshot.meta.coachAdmin===true);
      assert(element('admin-panel').hidden===false);
      assert(element('admin-logout').hidden===true);
      allowed=false;
      await element('admin-refresh').click();await flush();
      assert(__uiRepo.snapshot.meta.coachAdmin===false);
      assert(element('admin-panel').hidden===true);
      assert(/non ha la gestione/.test(element('admin-status').textContent));
    }finally{globalThis.fetch=oldFetch;navigator.onLine=false;}
  });
  await test('A coach creates an athlete link and shares it from the menu',async()=>{
    const oldFetch=globalThis.fetch,endpoint='https://script.google.com/macros/s/test/exec',requests=[];
    Object.assign(__uiRepo.snapshot.meta,{coachName:'Coach',cloudUrl:endpoint,apiToken:'personal-coach-test-token'});
    await __uiRepo.onchange();await flush();
    let active=false;
    globalThis.fetch=async(url,options)=>{
      const request=JSON.parse(options.body);requests.push(request.action);
      if(request.action==='athletes.create')active=true;
      return {ok:true,json:async()=>({status:'success',protocolVersion:2,athletes:[{id:'1',name:'Atleta A',active,token:active?'personal-athlete-token':'',lastSeen:''}]})};
    };
    navigator.onLine=true;
    try{
      await element('menu-open').click();
      assert(!element('athlete-access-open').hidden);
      await element('athlete-access-open').click();await flush();
      await element('athlete-access-list').querySelectorAll('button')[0].click();await flush();
      assert(requests.join()==='athletes.list,athletes.create');
      assert(element('share-dialog').open&&element('share-link').value.includes('#atleta='));
      await element('share-back').click();
      assert(element('athlete-access-dialog').open&&!element('admin-dialog').open);
    }finally{globalThis.fetch=oldFetch;navigator.onLine=false;}
  });
  await test('An athlete device shows one name, statistics and no management',async()=>{
    const m=__uiRepo.snapshot.meta;
    m.drafts={};
    BiathlonDomain.activateAthlete(__uiRepo.snapshot,{id:'1',name:'Atleta A'},{coachName:'Atleta A (atleta)',cloudUrl:'https://script.google.com/macros/s/test/exec',apiToken:'personal-athlete-token'});
    await __uiRepo.onchange();await flush();
    assert(element('athlete-select').hidden&&element('history-open').hidden&&!element('stats-open').hidden);
    assert(element('own-name').textContent==='Atleta A');
    await element('menu-open').click();
    for(const id of ['menu-athletes','athlete-access-open','admin-open'])assert(element(id).hidden,id);
    assert(!element('menu-history').hidden&&element('menu-account').textContent==='Atleta A · accesso atleta');
    element('menu-dialog').close();
    await tap();await element('save-button').click();await flush();
    assert(__uiRepo.snapshot.series[0].coach==='Atleta A (atleta)');
    assert(element('own-today').textContent==='Oggi: 1 serie, 1 colpo, 0 errori',element('own-today').textContent);
    const session=__uiRepo.snapshot.meta.sessionId;
    const pending=document.querySelectorAll('[data-open]').find(b=>b.dataset.open==='session-dialog').click();
    await flush();
    element('confirm-dialog').close('accept');await pending;await flush();
    assert(__uiRepo.snapshot.meta.sessionId!==session&&__uiRepo.snapshot.meta.activeIds.join()==='1');
  });
  await test('Returning after four hours asks to continue or start a new session',async()=>{
    const visible=async()=>{for(const fn of document.listeners.visibilitychange||[])await fn();await flush();};
    for(const d of document.querySelectorAll('dialog'))if(d.open)d.close('cancel');
    const old=Date.now()-BiathlonDomain.IDLE_LIMIT-60000;
    __uiRepo.snapshot.meta.lastActivity=old;
    await __uiRepo.onchange();await flush();
    await visible();
    assert(element('confirm-dialog').open,'idle prompt must open');
    assert(element('confirm-accept').textContent==='Nuova sessione');
    assert(element('confirm-cancel').textContent==='Continua sessione');
    // Continue: same session, no new prompt on the next return
    const session=__uiRepo.snapshot.meta.sessionId;
    element('confirm-dialog').close('cancel');await flush();
    assert(__uiRepo.snapshot.meta.sessionId===session);
    assert(__uiRepo.snapshot.meta.lastActivity>old);
    await visible();
    assert(!element('confirm-dialog').open);
    // New session: opens the attendance dialog with the previous athletes checked
    __uiRepo.snapshot.meta.lastActivity=old;
    await __uiRepo.onchange();await flush();
    await visible();
    element('confirm-dialog').close('accept');await flush();
    assert(element('session-dialog').open);
    assert(element('session-checklist').querySelectorAll('input:checked').length===__uiRepo.snapshot.meta.activeIds.length);
    element('session-dialog').close();await flush();
  });
  await test('UI records repeated taps at the same point',async()=>{
    await tap();
    await tap();
    assert(BiathlonDomain.draft(__uiRepo.snapshot).shots.length===2);
    assert(element('shots-layer').children.length===2);
  });
  await test('UI pointer cancellation and scroll do not create phantom shots',async()=>{
    const t=element('target-box');
    await t.emit('pointerdown',{
      pointerId:1,isPrimary:true,button:0,clientX:195,clientY:214
    });
    await t.emit('pointercancel',{
      pointerId:1
    });
    await t.emit('pointerup',{
      pointerId:1,clientX:195,clientY:214
    });
    await t.emit('pointerdown',{
      pointerId:1,isPrimary:true,button:0,clientX:195,clientY:214
    });
    await t.emit('pointermove',{
      pointerId:1,clientX:195,clientY:300
    });
    await t.emit('pointerup',{
      pointerId:1,clientX:195,clientY:300
    });
    await flush();
    assert(!BiathlonDomain.draft(__uiRepo.snapshot).shots.length);
  });
  await test('UI switches athletes without moving the previous draft',async()=>{
    await tap();
    element('athlete-select').value='2';
    await element('athlete-select').emit('change');
    await flush();
    assert(element('shot-count').textContent==='0 / 5 colpi');
    await tap();
    await element('save-button').click();
    await flush();
    assert(__uiRepo.snapshot.series[0].athlete==='Atleta B');
    element('athlete-select').value='1';
    await element('athlete-select').emit('change');
    await flush();
    assert(element('shot-count').textContent==='1 / 5 colpi');
  });
  await test('Changing training or position in the UI moves current shots and selects the destination sequence',async()=>{
    await tap();await element('save-button').click();await flush();
    await tap(292.5,214.5);await tap();
    const originalKey=BiathlonDomain.draft(__uiRepo.snapshot).key;
    element('mode-select').value='i1-i2';await element('mode-select').emit('change');await flush();
    assert(element('shot-count').textContent==='2 / 5 colpi');
    assert(element('series-button').textContent==='Serie 1');
    assert(!__uiRepo.snapshot.meta.drafts[originalKey]);
    assert(element('hit-count').textContent==='1 errore');
    await element('position-button').click();await flush();
    assert(element('position-button').textContent==='P');
    assert(element('hit-count').textContent==='0 errori');
    element('mode-select').value='Azzeramento';await element('mode-select').emit('change');await flush();
    await element('position-button').click();await flush();
    assert(element('series-button').textContent==='Serie 2');
    assert(element('hit-count').textContent==='1 errore');
    assert(Object.values(__uiRepo.snapshot.meta.drafts).filter(d=>d.shots.length).length===1);
    await element('save-button').click();await flush();
    const saved=__uiRepo.snapshot.series.at(-1);
    assert(saved.type==='Azzeramento'&&saved.position==='T'&&saved.series==='2T'&&saved.shots.length===2);
  });
  await test('An occupied category can be cancelled or saved before moving, and a failed write preserves both series',async()=>{
    const D=BiathlonDomain,s=__uiRepo.snapshot;
    D.setContext(s,'1','i3','T');let d=D.draft(s);D.addShot(s,230,220,d.key,d.version);
    D.setContext(s,'1','Azzeramento','T');await __uiRepo.onchange();await flush();await tap(292.5,214.5);
    const before=JSON.stringify(__uiRepo.snapshot);
    async function chooseDestination(){
      element('mode-select').value='i3';
      const pending=element('mode-select').emit('change');await flush();
      assert(element('confirm-dialog').open);
      assert(element('mode-select').value==='Azzeramento');
      return {pending};
    }
    let action=await chooseDestination();element('confirm-dialog').close('cancel');await action.pending;await flush();
    assert(JSON.stringify(__uiRepo.snapshot)===before);
    action=await chooseDestination();__uiRepo.failNext=true;
    element('confirm-dialog').close('accept');await action.pending;await flush();
    assert(JSON.stringify(__uiRepo.snapshot)===before,'Failed move lost a draft');
    assert(element('storage-status').classList.contains('error'));
    action=await chooseDestination();element('confirm-dialog').close('accept');await action.pending;await flush();
    assert(element('mode-select').value==='i3');
    assert(__uiRepo.snapshot.series[0].type==='i3'&&__uiRepo.snapshot.series[0].shots[0].x===230);
    assert(D.draft(__uiRepo.snapshot).number===2&&D.draft(__uiRepo.snapshot).shots[0].x===300);
    assert(Object.values(__uiRepo.snapshot.meta.drafts).filter(d=>d.shots.length).length===1);
  });
  await test('UI failed disk write preserves draft and displays a saving error',async()=>{
    await tap();
    __uiRepo.failNext=true;
    await element('save-button').click();
    await flush();
    assert(__uiRepo.snapshot.series.length===0);
    assert(BiathlonDomain.draft(__uiRepo.snapshot).shots.length===1);
    assert(element('storage-status').classList.contains('error'));
  });
  await test('UI saves locally without network and queues the series',async()=>{
    await tap();
    await element('save-button').click();
    await flush();
    assert(__uiRepo.snapshot.series.length===1);
    assert(__uiRepo.snapshot.outbox.length===1);
    assert(element('storage-status').textContent==='Salvato sul dispositivo');
    assert(element('shot-count').textContent==='0 / 5 colpi');
  });
  await test('UI monochrome selection immediately recomputes marker contrast',async()=>{
    await tap();
    await element('menu-open').click();
    const settings=document.querySelectorAll('[data-open]').find(b=>b.dataset.open==='settings-dialog');
    await settings.click();
    element('shot-color-select').value='white';
    await element('settings-form').emit('submit');
    await flush();
    assert(element('target-box').classList.contains('mono'));
    assert(element('shots-layer').children[0].classList.contains('on-dark'));
  });
  await test('UI accepts limit 1..50 while retaining shots already recorded',async()=>{
    await tap();
    await element('menu-open').click();
    await document.querySelectorAll('[data-open]').find(b=>b.dataset.open==='settings-dialog').click();
    element('shot-limit').value='50';
    await element('settings-form').emit('submit');
    await flush();
    assert(__uiRepo.snapshot.meta.shotLimit===50);
    assert(BiathlonDomain.draft(__uiRepo.snapshot).shots.length===1);
  });
  await test('UI edit mode moves only the selected shot',async()=>{
    await tap();
    await tap(220,220);
    await element('edit-button').click();
    await tap(240,240);
    const shots=BiathlonDomain.draft(__uiRepo.snapshot).shots;
    assert(shots.length===2);
    assert(Math.abs(shots[0].x-240/390*400)<1e-9);
    assert(Math.abs(shots[1].x-220/390*400)<1e-9);
  });
  async function editTouch(type,extra={}){
    const rect=element('edit-button').getBoundingClientRect();
    return element('edit-button').emit(type,{
      pointerId:2,pointerType:'touch',isPrimary:true,button:0,
      clientX:(rect.left+rect.right)/2,clientY:(rect.top+rect.bottom)/2,...extra
    });
  }
  await test('One touch finishes editing after a drag and the following click cannot reopen it',async()=>{
    await tap();await element('edit-button').click();
    const target=element('target-box');
    await target.emit('pointerdown',{pointerId:1,pointerType:'touch',isPrimary:true,button:0,clientX:195,clientY:214});
    await target.emit('pointermove',{pointerId:1,clientX:240,clientY:240});
    await target.emit('pointerup',{pointerId:1,clientX:240,clientY:240});
    await editTouch('pointerdown');await editTouch('pointerup');
    assert(element('edit-button').getAttribute('aria-pressed')==='false','A second touch would be needed');
    assert(element('edit-button').textContent==='Modifica');
    assert(element('shot-picker').hidden&&element('aim-preview').hidden);
    assert(!target.hasPointerCapture(1));
    await element('edit-button').emit('click',{detail:1,pointerType:'touch',pointerId:2});
    assert(element('edit-button').getAttribute('aria-pressed')==='false','Compatibility click reopened editing');
    const moved=BiathlonDomain.draft(__uiRepo.snapshot).shots[0];
    assert(Math.abs(moved.x-240/390*400)<1e-9);
    await tap(300,300);
    assert(BiathlonDomain.draft(__uiRepo.snapshot).shots.length===2,'Target remained in editing mode');
  });
  await test('Finishing editing during a pending shot save retains the moved point',async()=>{
    await tap();await element('edit-button').click();
    let release;
    const target=element('target-box');
    await target.emit('pointerdown',{pointerId:1,pointerType:'touch',isPrimary:true,button:0,clientX:195,clientY:214});
    __uiRepo.queue=new Promise(resolve=>{release=resolve;});
    const saving=target.emit('pointerup',{pointerId:1,clientX:240,clientY:240});
    try{
      await editTouch('pointerdown');await editTouch('pointerup');
      assert(element('edit-button').getAttribute('aria-pressed')==='false');
    }finally{release();await saving;}
    await element('edit-button').emit('click',{detail:1,pointerType:'touch',pointerId:2});
    assert(element('edit-button').getAttribute('aria-pressed')==='false');
    assert(Math.abs(BiathlonDomain.draft(__uiRepo.snapshot).shots[0].x-240/390*400)<1e-9);
  });
  await test('Scrolling, cancelling or releasing outside Fine modifica does not activate it',async()=>{
    await tap();await element('edit-button').click();
    for(const action of ['cancel','scroll','outside']){
      const start=action==='outside'?{clientX:385}:{};
      await editTouch('pointerdown',start);
      if(action==='cancel')await editTouch('pointercancel');
      if(action==='scroll')await editTouch('pointermove',{clientY:260});
      await editTouch('pointerup',action==='outside'?{clientX:395}:{});
      await element('edit-button').emit('click',{detail:1,pointerType:'touch',pointerId:2});
      assert(element('edit-button').getAttribute('aria-pressed')==='true',`${action} activated the button`);
    }
  });
  await test('Edit controls accept successive pen taps and keyboard or mouse activation',async()=>{
    await tap();
    for(const expected of ['true','false']){
      await editTouch('pointerdown',{pointerType:'pen'});await editTouch('pointerup',{pointerType:'pen'});
      await element('edit-button').emit('click',{detail:1,pointerType:'pen',pointerId:2});
      assert(element('edit-button').getAttribute('aria-pressed')===expected);
    }
    await editTouch('pointerdown');await editTouch('pointerup');
    // A browser may omit the touch click: keyboard activation must still work.
    await element('edit-button').emit('click',{detail:0});
    assert(element('edit-button').getAttribute('aria-pressed')==='false');
    await editTouch('pointerdown',{pointerType:'mouse'});await editTouch('pointerup',{pointerType:'mouse'});
    await element('edit-button').emit('click',{detail:1,pointerType:'mouse'});
    assert(element('edit-button').getAttribute('aria-pressed')==='true');
    await element('edit-button').emit('click',{detail:0});
    assert(element('edit-button').getAttribute('aria-pressed')==='false');
  });
  async function openCorrection(){
    await tap();await tap(220,220);
    await element('save-button').click();await flush();
    const original=BiathlonDomain.clone(__uiRepo.snapshot.series[0]);
    await element('history-open').click();
    await element('history-list').children[0].children[1].children[1].click();await flush();
    assert(BiathlonDomain.draft(__uiRepo.snapshot).replacesId===original.id,'Original series was not opened for correction');
    assert(element('edit-button').getAttribute('aria-pressed')==='true','Correction did not start shot editing');
    await element('undo-button').click();await flush();
    await element('undo-button').click();await flush();
    assert(BiathlonDomain.draft(__uiRepo.snapshot).shots.length===0,'Undo did not remove all shots');
    return original;
  }
  await test('Removing the final shot of a correction allows new shots and saving a replacement',async()=>{
    const original=await openCorrection();
    assert(element('edit-button').getAttribute('aria-pressed')==='false','Empty correction stayed in shot editing mode');
    assert(!element('clear-button').disabled,'Empty correction cannot be cancelled');
    assert(element('save-button').disabled,'An empty correction must not replace the original');
    assert(__uiRepo.snapshot.series[0].id===original.id);
    await tap(240,240);
    assert(BiathlonDomain.draft(__uiRepo.snapshot).shots.length===1);
    await element('save-button').click();await flush();
    const replacement=__uiRepo.snapshot.series[0];
    assert(__uiRepo.snapshot.series.length===1);
    assert(replacement.id!==original.id&&replacement.series===original.series);
    assert(replacement.timestamp===original.timestamp);
    assert(replacement.shots.length===1);
    assert(__uiRepo.snapshot.outbox.some(op=>op.kind==='delete'&&op.seriesId===original.id));
    assert(__uiRepo.snapshot.outbox.some(op=>op.kind==='insert'&&op.seriesId===replacement.id));
  });
  await test('Cancelling an empty correction preserves the original series and pending operations',async()=>{
    const original=await openCorrection();
    const queue=JSON.stringify(__uiRepo.snapshot.outbox);
    assert(!element('clear-button').disabled,'Cancel is disabled after undoing every shot');
    const pending=element('clear-button').click();await flush();
    element('confirm-dialog').close('accept');await pending;await flush();
    assert(JSON.stringify(__uiRepo.snapshot.series[0])===JSON.stringify(original));
    assert(JSON.stringify(__uiRepo.snapshot.outbox)===queue);
    assert(!BiathlonDomain.draft(__uiRepo.snapshot).replacesId);
    await tap();await element('save-button').click();await flush();
    assert(__uiRepo.snapshot.series.length===2,'Registration did not resume after cancellation');
  });
  await test('UI athlete names are text, never interpreted markup',async()=>{
    const s=__uiRepo.snapshot;
    s.meta.roster[0].name='<img src=x onerror=evil()>';
    await __uiRepo.onchange();
    await flush();
    assert(element('athlete-select').children[0].textContent==='<img src=x onerror=evil()>');
    assert(element('athlete-select').children[0].children.length===0);
  });
  await test('UI removing the active athlete selects a valid remaining athlete',async()=>{
    await tap();await element('menu-open').click();await document.querySelectorAll('[data-open]').find(b=>b.dataset.open==='athletes-dialog').click();const pending=element('roster-list').children[0].children[1].click();await flush();element('confirm-dialog').close('accept');await pending;await flush();assert(__uiRepo.snapshot.meta.currentAthleteId==='2');element('athletes-dialog').close();await tap();await element('save-button').click();await flush();assert(__uiRepo.snapshot.series[0].athlete==='Atleta B');
  });
  await test('UI deleting the last saved series clears its history row',async()=>{
    await tap();await element('save-button').click();await flush();await element('history-open').click();const row=element('history-list').children[0],buttons=row.children[1];const pending=buttons.children[2].click();await flush();element('confirm-dialog').close('accept');await pending;await flush();assert(__uiRepo.snapshot.series.length===0);assert(element('history-list').children.length===1);assert(element('history-list').children[0].textContent==='Nessuna serie per questa selezione.');
  });
  const dialKey=(id,key)=>element(id).children.find(e=>e.getAttribute('role')==='slider').emit('keydown',{key});
  const draftWind=()=>BiathlonDomain.draft(__uiRepo.snapshot).wind;
  await test('UI wind choice stays a draft until confirmed and is restored after cancellation',async()=>{
    await element('wind-open').click();
    assert(element('dialog-tilt-deg').textContent==='0°');
    await dialKey('dialog-tilt','End');
    assert(element('dialog-tilt-deg').textContent==='90°'&&draftWind().int===0);
    element('wind-dialog').close();
    await element('wind-open').click();
    assert(element('dialog-tilt-deg').textContent==='0°');
    for(let i=0;i<9;i++)await dialKey('dialog-tilt','ArrowRight');
    await element('wind-save').click();await flush();
    assert(!element('wind-dialog').open);
    assert(draftWind().deg===45&&draftWind().int===3&&draftWind().dir!=='C');
    assert(element('wind-open').querySelector('path').getAttribute('transform')==='rotate(45 23 17)');
    assert(element('wind-open').textContent.includes('45°'));
  });
  await test('UI confirming the wind of an older series without a change adds no degrees',async()=>{
    BiathlonDomain.draft(__uiRepo.snapshot).wind={dir:'E',int:4};
    await __uiRepo.onchange();await flush();
    await element('wind-open').click();
    assert(element('dialog-tilt-deg').textContent==='65°');
    await element('wind-save').click();await flush();
    assert(!element('wind-dialog').open);
    assert(draftWind().int===4&&draftWind().deg===undefined);
  });
  await test('UI keeps the page still behind dialogs and swaps the dock while editing',async()=>{
    await element('menu-open').click();
    assert(document.body.classList.contains('modal-open'),'Page can scroll behind the menu');
    element('menu-dialog').close();
    await element('menu-dialog').emit('close');
    assert(!document.body.classList.contains('modal-open'),'Scroll lock stayed after closing');
    await tap();
    await element('edit-button').click();
    assert(element('dock').classList.contains('editing'));
    assert(element('edit-button').textContent==='Fine modifica');
    await element('edit-button').click();
    assert(!element('dock').classList.contains('editing'));
  });
  // Press and hold: the 400 ms timer is fired by hand
  async function hold(x,y,moves=[],end='pointerup'){
    const target=element('target-box'),at=(clientX,clientY)=>({pointerId:1,isPrimary:true,button:0,clientX,clientY});
    await target.emit('pointerdown',at(x,y));
    const timer=[...__timers].find(([,t])=>t.ms===400);
    assert(timer,'Holding a shot did not start the timer');
    __timers.delete(timer[0]);
    timer[1].fn();
    let last=[x,y];
    for(last of moves)await target.emit('pointermove',at(...last));
    await target.emit(end,at(...last));
    await flush();
  }
  await test('Holding a shot drags it from the grip point, a quick tap on it adds another one',async()=>{
    await tap(195,214.5);
    await hold(200,220,[[240,260],[260,280]]);
    let shots=BiathlonDomain.draft(__uiRepo.snapshot).shots;
    assert(shots.length===1,'Moving a shot added another one');
    assert(Math.abs(shots[0].x-255/390*400)<1e-9&&Math.abs(shots[0].y-274.5/429*440)<1e-9,'The shot jumped under the finger');
    await hold(255,274.5);
    assert(BiathlonDomain.draft(__uiRepo.snapshot).shots.length===1,'Holding without moving added a shot');
    await hold(255,274.5,[[300,300]],'pointercancel');
    assert(Math.abs(BiathlonDomain.draft(__uiRepo.snapshot).shots[0].x-255/390*400)<1e-9,'A cancelled drag moved the shot');
    await tap(255,274.5);
    assert(BiathlonDomain.draft(__uiRepo.snapshot).shots.length===2);
    assert(![...__timers].some(([,t])=>t.ms===400),'The hold timer survived the tap');
  });
  async function tabletTest(name,fn){
    await test(name,async()=>{
      __uiWide=true;
      element('athletes-panel').clientHeight=330;
      try{
        await __uiRepo.onchange();await flush();
        await fn();
      }finally{
        __uiWide=false;
      }
    });
  }
  const keys=()=>element('athletes').children.filter(e=>e.classList.contains('athlete-key'));
  const names=()=>keys().map(e=>e.children[0].textContent);
  async function crowd(count){
    const s=__uiRepo.snapshot;
    // Stored in reverse, so the alphabetical order is really tested
    s.meta.roster=Array.from({length:count},(_,i)=>({id:`p${i}`,name:`Atleta ${String(count-i).padStart(2,'0')}`}));
    s.meta.activeIds=s.meta.roster.map(a=>a.id);
    BiathlonDomain.setContext(s,`p${count-1}`,'Azzeramento','T');
    await __uiRepo.onchange();await flush();
  }
  await test('Portrait lists every athlete in order and saves a full series when another one is tapped',async()=>{
    await crowd(22);
    assert(names().length===22&&names().join()===names().slice().sort().join());
    assert(element('app').dataset.rows===3);
    await crowd(3);
    assert(element('athletes').children.length===3&&element('app').dataset.rows===1);
    for(let i=0;i<4;i++)await tap();
    await keys()[1].click();await flush();
    assert(__uiRepo.snapshot.series.length===0,'A partial series was saved');
    await keys()[0].click();await flush();
    await tap();
    await keys()[2].click();await flush();
    assert(__uiRepo.snapshot.series.length===1&&__uiRepo.snapshot.meta.currentAthleteId==='p0');
    __uiRepo.snapshot.meta.activeIds=[];
    await __uiRepo.onchange();await flush();
    await element('athletes').children[0].click();
    assert(element('athletes-dialog').open);
  });
  await tabletTest('Tablet athletes keep one alphabetical order and one fixed place on every page',async()=>{
    await crowd(43);
    const turn=()=>element('athletes').children.at(-1).click(),pages=[];
    for(let i=0;i<4;i++){pages.push(names());await turn();}
    assert(pages.map(p=>p.length).join()==='12,12,12,7');
    const all=pages.flat();
    assert(new Set(all).size===43&&all.join()===all.slice().sort().join());
    assert(names().join()===pages[0].join(),'The last page does not lead back to the first');
    await keys()[4].click();await flush();
    await tap();await element('save-button').click();await flush();
    assert(names().join()===pages[0].join(),'Recording moved the athletes');
    await element('athletes').children.at(-2).click();
    assert(!element('everyone').hidden);
    const list=element('everyone-list').children;
    assert(list.filter(e=>e.tagName==='h3').length===4);
    assert(list.filter(e=>e.tagName==='button').map(e=>e.children[0].textContent).join()===all.join(),'The full list has another order');
    await list.filter(e=>e.tagName==='button')[42].click();await flush();
    assert(element('everyone').hidden&&names().join()===pages[3].join());
    await crowd(5);
    assert(element('athletes').children.length===5,'Paging row shown for five athletes');
    await crowd(6);
    assert(element('athletes').children.length===15);
  });
  await tabletTest('Tablet saves a full series when another athlete is tapped and can reopen it',async()=>{
    for(let i=0;i<4;i++)await tap();
    await keys()[1].click();await flush();
    assert(__uiRepo.snapshot.series.length===0,'A partial series was saved');
    await keys()[0].click();await flush();
    await tap();await tap();
    assert(BiathlonDomain.draft(__uiRepo.snapshot).shots.length===5,'A sixth shot was accepted');
    __uiRepo.failNext=true;
    await keys()[1].click();await flush();
    assert(__uiRepo.snapshot.meta.currentAthleteId==='1'&&BiathlonDomain.draft(__uiRepo.snapshot).shots.length===5,'A failed write lost the series');
    await keys()[1].click();await flush();
    assert(__uiRepo.snapshot.series.length===1&&__uiRepo.snapshot.series[0].athlete==='Atleta A');
    assert(__uiRepo.snapshot.meta.currentAthleteId==='2'&&__uiRepo.snapshot.outbox.length===1);
    assert(element('undo-button').textContent==='Riapri ultima');
    await element('undo-button').click();await flush();
    assert(BiathlonDomain.draft(__uiRepo.snapshot).replacesId===__uiRepo.snapshot.series[0].id);
    await keys()[1].click();await flush();
    assert(__uiRepo.snapshot.series.length===1&&__uiRepo.snapshot.outbox.length===1,'A correction was saved without asking');
  });
  await tabletTest('Tablet numbers pick one shot, one tap places it and Lascia dov’è leaves it alone',async()=>{
    await tap();await tap(300,300);
    await element('plate').children[1].click();
    assert(element('undo-button').textContent==='Lascia dov’è');
    assert(element('shots-layer').children.filter(e=>e.classList.contains('aim-line')).length===2);
    await element('undo-button').click();
    assert(element('undo-button').textContent==='Annulla colpo'&&BiathlonDomain.draft(__uiRepo.snapshot).shots.length===2);
    await element('plate').children[1].click();
    await tap(100,100);
    assert(Math.abs(BiathlonDomain.draft(__uiRepo.snapshot).shots[1].x-100/390*400)<1e-9);
    await tap(200,100);
    assert(BiathlonDomain.draft(__uiRepo.snapshot).shots.length===3,'The target stayed in moving mode');
  });
  await tabletTest('Tablet flag saves its tilt at once and zero clears the direction',async()=>{
    for(let i=0;i<10;i++){await dialKey('tilt','ArrowRight');await flush();}
    assert(draftWind().deg===50&&draftWind().int===3&&draftWind().dir!=='C');
    assert(element('tilt-deg').textContent==='50°');
    await dialKey('tilt','Home');await flush();
    assert(draftWind().deg===0&&draftWind().int===0&&draftWind().dir==='C');
    __uiRepo.failNext=true;
    await dialKey('tilt','End');await flush();
    assert(element('tilt-deg').textContent==='0°'&&draftWind().deg===0,'A failed write left the flag up');
    await element('lock-button').click();
    await dialKey('tilt','End');await flush();
    assert(draftWind().deg===0,'The locked console changed the wind');
    const pending=element('unlock-button').click();
    await flush();
    element('confirm-dialog').close('accept');
    await pending;
  });
  await test('Athletes can join or leave the running session, but one always stays',async()=>{
    const open=()=>document.querySelectorAll('[data-open]').find(b=>b.dataset.open==='athletes-dialog').click();
    const session=__uiRepo.snapshot.meta.sessionId,toggle=async i=>{await element('roster-list').children[i].children[0].click();await flush();};
    await tap();
    await open();
    await toggle(0);
    assert(__uiRepo.snapshot.meta.activeIds.join()==='2'&&__uiRepo.snapshot.meta.currentAthleteId==='2');
    await toggle(1);
    assert(__uiRepo.snapshot.meta.activeIds.join()==='2','The last athlete left the session');
    await toggle(0);
    assert(__uiRepo.snapshot.meta.activeIds.length===2&&__uiRepo.snapshot.meta.sessionId===session);
    assert(Object.values(__uiRepo.snapshot.meta.drafts).some(d=>d.athleteId==='1'&&d.shots.length===1),'The draft was lost');
  });
  globalThis.testDone=true;
})().catch(error=>{
  testResults.push({
    name:'UI test harness',ok:false,error:String(error.stack||error)
  });
  testDone=true;
});
