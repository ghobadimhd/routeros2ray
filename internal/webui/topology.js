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
 const visible=rows.filter(r=>!selection||selection==='l'+r.index||r.links.some(p=>'p'+p.id===selection));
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
function mapTarget(branch,hasRules){
 const matches=branch.rules.length?(branch.rules.length===1?'Rule ':'Rules ')+branch.rules.join(', '):'';
 if(branch.direct)return mapNode('direct','Direct',[matches,'No Xray profile · first provider'].filter(Boolean).join(' · '));
 const p=branch.profile;
 if(!p)return mapNode('missing','Choose a profile','No default Xray profile selected');
 return mapNode('profile',branch.isDefault&&hasRules?'Default: '+p.name:p.name,[matches,p.proto.toUpperCase()+' · '+p.address+':'+p.port].filter(Boolean).join(' · '));
}
function renderTopology(){
 const providers=paths(),sel=$('trace').value;
 const {rows,visible}=topologyModel(cfg,providers,sel);
 const activePolicy=policyBy(cfg.listeners[selected]?.policy);
 $('trace').innerHTML=options([['','All listeners'],...rows.map(r=>['l'+r.index,r.listener.name+' · :'+r.listener.port]),...providers.map(p=>['p'+p.id,p.name])],sel);
 const targets=[...new Set(visible.flatMap(r=>r.branches.map(b=>b.direct?'direct':b.profile)))];
 const items=[[],[],[]],mobile=[];
 const wan=providers.map(p=>mapNode('wan',p.name,p.interface+'\nSource: '+sourceIP(p)+'\nGateway: '+p.gateway+'\n'+(testedProfile===activePolicy?.profile?latency(p.id):'Not tested'),'p'+p.id,sel==='p'+p.id));
 const links=new Map();
 function edge(a,b,active){const key=a+':'+b;links.set(key,[a,b,active||links.get(key)?.[2]])}
 for(const [i,r] of visible.entries()){
  const l=r.listener,active=r.index===selected;
  const entry=mapNode('entry',l.name,':'+l.port+' · '+(r.policy?.name||'Choose policy'),'l'+r.index,active);
  items[0].push(entry);
  const branches=r.branches.map(b=>{
   const j=visible.length+targets.indexOf(b.direct?'direct':b.profile);
   edge(i,j,active);
   for(const p of b.links)edge(j,visible.length+targets.length+providers.indexOf(p),active);
   return '<div class="mobileBranch">'+mapTarget(b,false)+b.links.map(p=>wan[providers.indexOf(p)]).join('')+'</div>';
  });
  mobile.push('<div class="mobilePath">'+entry+branches.join('')+'</div>');
 }
 items[1]=targets.map(p=>mapTarget({profile:p,direct:p==='direct',rules:[]},false));
 items[2]=wan;
 edges=[...links.values()].sort((a,b)=>Number(a[2])-Number(b[2]));
 $('mapNodes').innerHTML=items.map((list,i)=>'<section class="mapColumn"><h3>'+['Listeners','Profiles','Providers'][i]+'</h3><div class="mapGroup">'+list.join('')+'</div></section>').join('');
 $('mapMobile').innerHTML=mobile.join('');
 requestAnimationFrame(drawWires);
}
$('trace').onchange=()=>{if($('trace').value.startsWith('l'))selected=+$('trace').value.slice(1);render()};
$('topology').onclick=e=>{
 const node=e.target.closest('[data-trace]');if(!node)return;
 if(node.dataset.trace.startsWith('l')){selected=+node.dataset.trace.slice(1);$('trace').value='';render()}
 else { $('trace').value=node.dataset.trace;renderTopology() }
};
if(typeof ResizeObserver!=='undefined')new ResizeObserver(drawWires).observe($('mapBoard'));
