function topologyModel(settings,providers,selection=''){
 const rows=settings.listeners.map((listener,index)=>{
  const policy=settings.policies.find(p=>p.id===listener.policy);
  const profile=settings.profiles.find(p=>p.id===policy?.profile);
  const branches=[{profile,isDefault:true,rules:[]}];
  for(const [i,r] of (policy?.routes||[]).entries()){
   const p=routeProfile(r.target,settings.profiles),direct=r.target==='direct';
   if(!p&&!direct)continue;
   let branch=branches.find(b=>direct?b.direct:b.profile===p);
   if(!branch){branch={profile:p,direct,rules:[]};branches.push(branch)}
   branch.rules.push(i+1);
  }
  for(const b of branches)b.links=b.direct?providers.slice(0,1):providers.filter(p=>b.profile?.providers.includes(p.id));
  const links=providers.filter(p=>branches.some(b=>b.links.includes(p)));
  return {listener,index,policy,profile,links,branches};
 });
 const visible=rows.filter(r=>{
  if(!selection)return true;
  if(selection==='l'+r.index)return true;
  if(selection.startsWith('y')&&r.policy?.id===selection.slice(1))return true;
  if(selection.startsWith('f')&&r.branches.some(b=>b.profile?.id===selection.slice(1)))return true;
  return r.links.some(p=>'p'+p.id===selection);
 });
 return {rows,visible};
}
let edges=[];
function mapNode(kind,label,detail,select='',active=false,color=''){
 const tag=select?'button':'div';
 const props=select?' data-trace="'+esc(select)+'" aria-pressed="'+active+'"':'';
 return '<'+tag+' class="mapNode '+kind+'"'+props+(color?' style="--color:'+color+'"':'')+'><b>'+esc(label)+'</b><small>'+esc(detail)+'</small></'+tag+'>';
}
function drawWires(){
 const board=$('mapBoard'),canvas=$('wires');
 if(!board.offsetWidth)return;
 const rect=board.getBoundingClientRect(),scale=Math.min(2,window.devicePixelRatio||1);
 canvas.width=Math.round(rect.width*scale);canvas.height=Math.round(rect.height*scale);
 canvas.style.width=rect.width+'px';canvas.style.height=rect.height+'px';
 const ctx=canvas.getContext('2d');ctx.scale(scale,scale);
 const nodes=$('mapNodes').querySelectorAll('.mapNode');
 function connect(a,b,color,dashed=false){
  const from=a.getBoundingClientRect(),to=b.getBoundingClientRect();
  const x=from.right-rect.left,y=from.top+from.height/2-rect.top,xx=to.left-rect.left,yy=to.top+to.height/2-rect.top;
  const mid=(x+xx)/2;
  ctx.lineWidth=2;ctx.strokeStyle=color;ctx.fillStyle=color;ctx.setLineDash(dashed?[4,4]:[]);
  ctx.beginPath();ctx.moveTo(x,y);ctx.bezierCurveTo(mid,y,mid,yy,xx-5,yy);ctx.stroke();
  ctx.beginPath();ctx.moveTo(xx-7,yy-4);ctx.lineTo(xx,yy);ctx.lineTo(xx-7,yy+4);ctx.fill();
 }
 for(const [from,to,active] of edges)connect(nodes[from],nodes[to],active?'#e37411':'#9ba7b6');
}
function mapTarget(branch,hasRules,onPath=false){
 const matches=branch.rules.length?(branch.rules.length===1?'Rule ':'Rules ')+branch.rules.join(', '):'';
 if(branch.direct)return mapNode('direct'+(onPath?' onPath':''),'Direct',[matches,'No Xray profile · first provider'].filter(Boolean).join(' · '));
 const p=branch.profile;
 if(!p)return mapNode('missing','Choose a profile','No default Xray profile selected');
 const label=branch.isDefault&&hasRules?'Default: '+p.name:p.name;
 const detail=[matches,p.proto.toUpperCase()+' · '+p.address+':'+p.port].filter(Boolean).join(' · ');
 return '<div class="mapNode profile'+(onPath?' onPath':'')+'"><button type="button" class="traceHit" data-trace="f'+esc(p.id)+'" aria-pressed="'+onPath+'"><b>'+esc(label)+'</b><small>'+esc(detail)+'</small></button><button type="button" data-test="'+esc(p.id)+'" '+(!hosted?'disabled':'')+'>Test route</button></div>';
}
function explainedPath(){
 if(!explained)return null;
 const listener=cfg.listeners[explained.index];
 if(!listener)return null;
 const policy=policyBy(listener.policy);
 const profile=explained.blocked?null:explained.direct?null:profileBy(explained.profile);
 const providers=explained.blocked?[]:explained.direct?paths().slice(0,1):paths().filter(p=>profile?.providers.includes(p.id));
 return {listener,index:explained.index,policy,profile,direct:!!explained.direct,blocked:!!explained.blocked,providers};
}
function policyDetail(policy){
 if(!policy)return 'Choose a routing policy';
 const profile=profileBy(policy.profile);
 const rules=policy.routes?.length||0;
 return [profile?.name||'Choose profile',rules?rules+(rules===1?' rule':' rules'):'Default profile only'].join('\n');
}
function renderTopology(){
 const providers=paths(),sel=$('trace').value;
 const {rows,visible}=topologyModel(cfg,providers,sel);
 const path=explainedPath();
 const activePolicy=policyBy(cfg.listeners[path?.index??selected]?.policy);
 $('trace').innerHTML=options([['','All listeners'],...rows.map(r=>['l'+r.index,r.listener.name+' · :'+r.listener.port]),...cfg.policies.map(p=>['y'+p.id,p.name]),...cfg.profiles.map(p=>['f'+p.id,p.name]),...providers.map(p=>['p'+p.id,p.name])],sel);
 const policyNodes=[],policyIndex=new Map();
 for(const r of visible){
  const key=r.policy?.id||'missing-'+r.index;
  if(policyIndex.has(key))continue;
  policyIndex.set(key,policyNodes.length);
  policyNodes.push(r.policy||null);
 }
 const targets=[...new Set(visible.flatMap(r=>r.branches.map(b=>b.direct?'direct':b.profile)))];
 const items=[[],[],[],[]],mobile=[];
 const wan=providers.map(p=>mapNode('wan'+(path?.providers.some(x=>x.id===p.id)?' onPath':''),p.name,p.interface+'\nSource: '+sourceIP(p)+'\nGateway: '+p.gateway+'\n'+(testedProfile===activePolicy?.profile?latency(p.id):'Not tested'),'p'+p.id,sel==='p'+p.id||!!path?.providers.some(x=>x.id===p.id)));
 const links=new Map();
 function edge(a,b,active){const key=a+':'+b;links.set(key,[a,b,active||links.get(key)?.[2]])}
 const listenerCount=visible.length,policyCount=policyNodes.length,targetCount=targets.length;
 items[1]=policyNodes.map((policy,i)=>{
  const active=!!policy&&(path?path.policy?.id===policy.id:cfg.listeners[selected]?.policy===policy.id);
  if(!policy)return mapNode('missing','Choose a policy','No routing policy selected');
  return mapNode('policy'+(active?' onPath':''),policy.name,policyDetail(policy),'y'+policy.id,active||sel==='y'+policy.id);
 });
 for(const [i,r] of visible.entries()){
  const l=r.listener,active=path?r.index===path.index:r.index===selected;
  const entry=mapNode('entry'+(active?' onPath':''),l.name,':'+l.port+' · '+(r.policy?.name||'Choose policy'),'l'+r.index,active);
  items[0].push(entry);
  const policyAt=listenerCount+policyIndex.get(r.policy?.id||'missing-'+r.index);
  edge(i,policyAt,active);
  const branches=r.branches.map(b=>{
   const target=b.direct?'direct':b.profile;
   const onPath=!!path&&active&&(path.direct?b.direct:b.profile?.id===path.profile?.id);
   const j=listenerCount+policyCount+targets.indexOf(target);
   edge(policyAt,j,onPath||(!path&&active));
   for(const p of b.links)edge(j,listenerCount+policyCount+targetCount+providers.indexOf(p),onPath||(!path&&active));
   return '<div class="mobileBranch">'+mapTarget(b,r.branches.length>1,onPath)+b.links.map(p=>wan[providers.indexOf(p)]).join('')+'</div>';
  });
  mobile.push('<div class="mobilePath">'+entry+items[1][policyIndex.get(r.policy?.id||'missing-'+r.index)]+branches.join('')+'</div>');
 }
 items[2]=targets.map(p=>mapTarget({profile:p,direct:p==='direct',rules:[],isDefault:false},false,!!path&&(p==='direct'?path.direct:p?.id===path.profile?.id)));
 items[3]=wan;
 edges=[...links.values()].sort((a,b)=>Number(a[2])-Number(b[2]));
 $('mapNodes').innerHTML=items.map((list,i)=>'<section class="mapColumn"><h3>'+['Listeners','Routing policies','Profiles','Providers'][i]+'</h3><div class="mapGroup">'+list.join('')+'</div></section>').join('');
 $('mapMobile').innerHTML=mobile.join('');
 requestAnimationFrame(drawWires);
}
$('trace').onchange=()=>{explained=null;if($('trace').value.startsWith('l'))selected=+$('trace').value.slice(1);render()};
$('topology').onclick=e=>{
 if(e.target.closest('[data-test]'))return;
 const node=e.target.closest('[data-trace]');if(!node)return;
 explained=null;
 if(node.dataset.trace.startsWith('l')){selected=+node.dataset.trace.slice(1);$('trace').value='';render()}
 else { $('trace').value=node.dataset.trace;renderTopology() }
};
if(typeof ResizeObserver!=='undefined')new ResizeObserver(drawWires).observe($('mapBoard'));
