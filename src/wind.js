/* Flag, dial and graduated rule: the tilt of the wind flag, shared by the field app and the statistics */
(function(root){
  'use strict';
  const STEP=5,MAX=90;
  const snap=n=>Math.max(0,Math.min(MAX,Math.round(n/STEP)*STEP));
  function svg(tag,attrs){
    const n=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [k,v]of Object.entries(attrs))n.setAttribute(k,String(v));
    return n;
  }
  function flag(deg){
    const s=svg('svg',{viewBox:'14 4 54 64',class:'wind-flag','aria-hidden':'true',focusable:'false'});
    s.append(svg('line',{x1:22,y1:8,x2:22,y2:64,class:'wind-flag-pole'}),svg('path',{d:'M23 10C33 5 42 15 62 10V25C42 30 33 20 23 25Z',class:'wind-flag-cloth'}));
    turn(s,deg);
    return s;
  }
  function turn(s,deg){
    s.querySelector('path').setAttribute('transform',`rotate(${MAX-deg} 23 17)`);
  }
  const rad=d=>d*Math.PI/180;
  // Shared by both controls: keyboard, snapping, one finger at a time, cancelled drags
  function control(surface,{names,oninput,onchange,read,paint}){
    let values=names.map(()=>0),active=-1,before=null,off=false;
    const handles=names.map((name,i)=>{
      const h=document.createElement('b');
      h.tabIndex=0;
      for(const [k,v]of Object.entries({role:'slider','aria-label':name,'aria-valuemin':0,'aria-valuemax':MAX}))h.setAttribute(k,v);
      h.addEventListener('keydown',e=>{
        const to={ArrowRight:values[i]+STEP,ArrowUp:values[i]+STEP,ArrowLeft:values[i]-STEP,ArrowDown:values[i]-STEP,Home:0,End:MAX}[e.key];
        if(to===undefined||off)return;
        e.preventDefault();
        const old=values;
        move(i,to);
        if(values!==old)onchange?.(values);
      });
      return h;
    });
    const show=()=>{
      handles.forEach((h,i)=>{h.setAttribute('aria-valuenow',values[i]);h.setAttribute('aria-valuetext',`${values[i]} gradi`);});
      paint(values,handles);
    };
    const move=(i,to)=>{
      let v=snap(to);
      if(values.length>1)v=i?Math.max(values[0],v):Math.min(values[1],v);
      if(v===values[i])return;
      values=values.map((old,n)=>n===i?v:old);
      show();
      oninput?.(values);
    };
    const nearest=v=>{
      if(values.length<2)return 0;
      const [a,b]=values;
      // Handles on the same spot: the side of the finger decides which one moves
      if(a===b)return a===0||(a<MAX&&v>a)?1:0;
      return Math.abs(v-a)<Math.abs(v-b)?0:1;
    };
    surface.addEventListener('pointerdown',e=>{
      if(off||active>=0||e.isPrimary===false||e.button>0)return;
      surface.setPointerCapture(e.pointerId);
      before=values;
      active=nearest(read(e));
      move(active,read(e));
    });
    surface.addEventListener('pointermove',e=>{if(active>=0&&surface.hasPointerCapture(e.pointerId))move(active,read(e));});
    surface.addEventListener('pointerup',()=>{
      if(active<0)return;
      active=-1;
      if(values.some((v,i)=>v!==before[i]))onchange?.(values);
    });
    surface.addEventListener('pointercancel',()=>{
      if(active<0)return;
      active=-1;
      values=before;
      show();
      oninput?.(values);
    });
    return {
      handles,show,set(next,disabled=false){
        off=disabled;
        surface.classList.toggle('disabled',disabled);
        for(const h of handles)h.setAttribute('aria-disabled',String(disabled));
        // A redraw must not pull the marker away from the finger
        if(active>=0)return;
        values=[...next];
        show();
      }
    };
  }
  /* Quarter dial: the flag itself is the needle, dragged along the scale */
  function dial(surface,{name,output,oninput,onchange}){
    const R=132,root=svg('svg',{viewBox:'-16 -22 218 176',class:'dial-face','aria-hidden':'true'});
    const at=(r,deg)=>`${(r*Math.sin(rad(deg))).toFixed(2)} ${(r*Math.cos(rad(deg))).toFixed(2)}`;
    const sweep=svg('path',{class:'sweep'});
    root.append(sweep);
    for(let d=0;d<=MAX;d+=STEP){
      root.append(svg('path',{class:d%45?d%15?'tick':'tick mid':'tick main',d:`M${at(R+4,d)}L${at(R+(d%45?d%15?10:13:16),d)}`}));
    }
    const cloth=svg('path',{class:'wind-flag-cloth',d:'M2 -15C32 -24 58 -4 88 -12C102 -16 112 -15 124 -11V11C112 7 102 6 88 10C58 18 32 -2 2 13Z'}),needle=svg('path',{class:'needle',d:`M${R-2} 0L${R+16} -7V7Z`}),turning=svg('g',{});
    turning.append(cloth,needle);
    root.append(turning,svg('path',{class:'pole',d:'M0 -20V150'}));
    surface.prepend(root);
    const c=control(surface,{names:[name],oninput,onchange,read:e=>{
      const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(root.getScreenCTM().inverse());
      return Math.max(0,Math.min(MAX,Math.atan2(p.x,p.y)/Math.PI*180));
    },paint:([deg])=>{
      output.textContent=`${deg}°`;
      turning.setAttribute('transform',`rotate(${MAX-deg})`);
      sweep.setAttribute('d',deg?`M0 0L${at(R,0)}A${R} ${R} 0 0 0 ${at(R,deg)}Z`:'');
    }});
    surface.append(...c.handles);
    c.show();
    return c;
  }
  /* Straight graduated rule with two thin markers */
  function range(surface,{names,oninput}){
    const rule=document.createElement('div'),fill=document.createElement('i');
    rule.className='rule';
    for(let d=0;d<=MAX;d+=STEP){
      const t=document.createElement('s');
      t.className=d%45?d%15?'':'mid':'main';
      t.style.left=`${d/MAX*100}%`;
      rule.append(t);
    }
    rule.append(fill);
    const c=control(surface,{names,oninput,read:e=>{
      const r=rule.getBoundingClientRect();
      return (e.clientX-r.left)/r.width*MAX;
    },paint:([a,b],handles)=>{
      fill.style.left=`${a/MAX*100}%`;
      fill.style.right=`${100-b/MAX*100}%`;
      handles.forEach((h,i)=>{h.style.left=`${[a,b][i]/MAX*100}%`;});
    }});
    rule.append(...c.handles);
    surface.append(rule);
    c.show();
    return c;
  }
  root.BiathlonWind={MAX,flag,turn,dial,range};
})(globalThis);
