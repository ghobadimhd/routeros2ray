const slots=['wan2','wan3','wan4','wan5','wan6'];
const defaultSource=id=>{
 const pool=sourcePool();
 const index=({'9':0,'wan2':0,'7':1,'wan3':1,'wan4':2,'wan5':3,'wan6':4})[id];
 return pool[index]||pool[0]||'';
};
const sourceIP=p=>p.source??defaultSource(p.id);
const paths=()=>cfg.providers;
const nextSlot=()=>paths().length<Math.min(slots.length,sourcePool().length)?slots.find(id=>!paths().some(p=>p.id===id)):undefined;
function availableSources(id){
 return sourcePool().filter(ip=>!paths().some(p=>p.id!==id&&sourceIP(p)===ip));
}
let savedPaths='[]';
// Preserve provider additions and edits during a VETH restart. Never store secrets.
function rememberPaths(){
 if(!hosted)return;
 try{
  if(savedPaths===JSON.stringify(paths()))sessionStorage.removeItem('routeros2ray.providers.v3');
  else sessionStorage.setItem('routeros2ray.providers.v3',JSON.stringify({base:savedPaths,providers:paths()}));
 }catch{}
}
function recoverPaths(){
 try{
  const draft=JSON.parse(sessionStorage.getItem('routeros2ray.providers.v3'));
  if(draft?.base===savedPaths&&validPaths(draft.providers)&&paths().every(p=>draft.providers.some(next=>next.id===p.id)))cfg.providers=draft.providers;
 }catch{}
}
function dnsSummary(list,includeSpecial){
 return list.flatMap((p,i)=>{
  if(p.dns)return [p.name+' · '+p.dns];
  if(i===0)return [p.name+' · 1.1.1.1'+(includeSpecial?' / 8.8.8.8':'')+(list.length===1?' / 9.9.9.10':'')];
  return i===1?[p.name+' · 9.9.9.10']:[];
 }).join(' · ');
}
function choices(){
 const list=paths();
 return [['','Choose a provider'],...(list.length?[['all','Balance all providers']]:[]),...list.map(p=>[p.id,p.name+' · '+p.interface])];
}
function providerName(id){
 return id==='all'?'All providers':paths().find(p=>p.id===id)?.name||'Choose a provider';
}
function directProvider(){
 return paths().find(p=>p.id===cfg.directProvider)||paths()[0];
}
function isIP(s){
 if(typeof s!=='string')return false;
 const a=s.split('.');
 return a.length===4&&a.every(x=>/^(0|[1-9]\d{0,2})$/.test(x)&&+x<=255)&&+a[0]>0&&+a[0]<224&&a[0]!=='127'&&!inCIDR(s,router().lanCIDR)&&!inCIDR(s,router().containerCIDR)&&!s.startsWith('169.254.');
}
function checkPath(p,others){
 const r=router();
 return p&&[...slots,'7','9'].includes(p.id)&&sourcePool().includes(sourceIP(p))&&(p.source===undefined||typeof p.source==='string')&&typeof p.name==='string'&&p.name.trim()&&p.name.length<=60&&typeof p.interface==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,30}$/.test(p.interface)&&![r.lanBridge,r.containerBridge,r.veth,'lo'].includes(p.interface)&&isIP(p.wan)&&isIP(p.gateway)&&p.gateway!==p.wan&&(p.dns===undefined||p.dns===''||isIP(p.dns))&&!others.some(x=>x.id===p.id||sourceIP(x)===sourceIP(p)||x.wan===p.wan||x.gateway===p.gateway);
}
function validPaths(list){return Array.isArray(list)&&list.every((p,i)=>checkPath(p,list.slice(0,i)))}
function routerNames(id){
 const tag='RouterOS2Ray '+id;
 // Match existing rules on upgrades. Newly added providers use only RouterOS2Ray names.
 const legacy=['7','9'].includes(id)?'LTE'+id:null;
 const oldTable='dlx-'+(legacy?legacy.toLowerCase():id);
 return {table:'routeros2ray-'+(legacy?legacy.toLowerCase():id),oldTable,route:legacy?'RouterOS2Ray route '+legacy:tag+' route',rule:legacy?'RouterOS2Ray source '+legacy:tag+' source',nat:legacy?'RouterOS2Ray NAT '+legacy:tag+' NAT',forward:tag+' forward',lan:tag+' LAN',oldRoute:legacy?'DLX route '+legacy:'',oldRule:legacy?'DLX source '+legacy:'',oldNat:legacy?'DLX NAT '+legacy:'',oldForward:id==='7'?['DLX LTE7 VMess TLS','DLX LTE7 DNS','Studio2 other TCP proxy ports','Studio2 UDP proxy ports']:id==='9'?['DLX LTE9 VMess and direct']:[]};
}
function routerPlan(p,list,remove=false){
 if(!checkPath(p,list.filter(x=>x.id!==p.id)))throw Error('Invalid provider');
 const src=sourceIP(p), n=routerNames(p.id);
 const match=c=>'[find where comment="'+c+'"]';
 const filter='/ip/firewall/filter', nat='/ip/firewall/nat', route='/ip/route', rule='/routing/rule', table='/routing/table';
 const lookup=(menu,where)=>'['+menu+'/find where '+where+']';
 const unique=(menu,where,count)=>':if ([:len '+lookup(menu,where)+'] '+(count===1?'!= 1':'> 1')+') do={ :error "Check '+menu+' '+where.replaceAll('"','')+'" }';
 const tableWhere='name="'+n.table+'"';
 const comment=c=>'comment="'+c+'"';
 const modify=(menu,c,fields,place='')=>':if ([:len '+lookup(menu,comment(c))+'] = 0) do={ '+menu+'/add '+fields+' '+comment(c)+place+' } else={ '+menu+'/set '+lookup(menu,comment(c))+' '+fields+' }';
 const lines=['# Use a local WinBox terminal in Safe Mode. Save a router backup first.'];
 const managed=[[route,n.route],[rule,n.rule],[filter,n.forward],[filter,n.lan],[nat,n.nat]];
 if(remove){
  lines.push('# Apply and verify the replacement setup first. If Xray still uses this provider, leave these rules in place.',
   '# Do not run saved cleanup commands after reusing this source slot for another provider.',
   ...managed.slice().reverse().map(([menu,c])=>menu+'/remove '+match(c)),
   ...(n.oldRoute?[route+'/remove '+match(n.oldRoute),rule+'/remove '+match(n.oldRule),nat+'/remove '+match(n.oldNat)]:[]),
   ...n.oldForward.map(c=>filter+'/remove '+match(c)),table+'/remove [find where '+tableWhere+']',table+'/remove [find where name="'+n.oldTable+'"]',
   '# Keep all VETH addresses and WAN IPs. A future provider can reuse this slot.');
 }else{
  const wan='interface="'+p.interface+'"';
  const natAnchor='chain=srcnat and action=masquerade and comment="defconf: masquerade"';
  const filterAnchor=comment('RouterOS2Ray drop other container forwarding');
  const lanAnchor=comment('RouterOS2Ray replies and direct traffic to LAN');
  lines.push('# 1. Confirm the router already has this WAN IP and can reach its modem.',
   '/ip/address/print detail where '+wan,
   '# For a static WAN with no address yet, replace <prefix> with the modem subnet length:',
   '# /ip/address/add address='+p.wan+'/<prefix> '+wan,
   '# If DHCP already assigned the IP, do not add it again. Do not remove the existing WAN address.',
   '/ping '+p.gateway+' src-address='+p.wan+' interface="'+p.interface+'" count=3',
   '# Stop if the IP or gateway is wrong.',
   '', '# 2. Create or update this provider only. Paste the entire block after checking step 1.', '{',
   '  '+unique('/interface','name="'+p.interface+'"',1),
   '  :if ([:len [/ip/address/find where '+wan+' and disabled=no and address~"^'+p.wan.replaceAll('.','[.]')+'/"]] = 0) do={ :error "WAN IP is not assigned on the selected interface" }',
   ...[[filter,filterAnchor],[rule,lanAnchor],[nat,natAnchor]].map(([menu,where])=>'  '+unique(menu,where,1)),
   '  '+unique(table,tableWhere,0),
   '  :if ([:len '+lookup(rule,'src-address='+src+'/32 and comment!=\"'+n.rule+'\"')+'] != 0) do={ :error \"Another routing rule uses this source. Check or clean up the previous provider first.\" }',
   ...managed.map(([menu,c])=>'  '+unique(menu,comment(c),0)),
   '  :if ([:len '+lookup(table,tableWhere)+'] = 0) do={ '+table+'/add name='+n.table+' fib }',
   '  '+modify(route,n.route,'dst-address=0.0.0.0/0 gateway='+p.gateway+'@main routing-table='+n.table+' disabled=no'),
   '  '+modify(rule,n.rule,'interface='+router().containerBridge+' src-address='+src+'/32 action=lookup-only-in-table table='+n.table+' disabled=no'),
   '  '+modify(filter,n.forward,'chain=routeros2ray-forward action=accept in-interface='+router().containerBridge+' out-interface="'+p.interface+'" src-address='+src+' disabled=no',' place-before='+lookup(filter,filterAnchor)),
   '  '+modify(filter,n.lan,'chain=routeros2ray-forward action=accept in-interface='+router().containerBridge+' out-interface='+router().lanBridge+' src-address='+src+' dst-address='+router().lanCIDR+' disabled=no',' place-before='+lookup(filter,filterAnchor)),
   '  '+modify(nat,n.nat,'chain=srcnat action=src-nat src-address='+src+' out-interface="'+p.interface+'" to-addresses='+p.wan+' disabled=no',' place-before='+lookup(nat,natAnchor)),
   ...n.oldForward.map(c=>'  '+filter+'/remove '+lookup(filter,'chain=routeros2ray-forward and '+comment(c))),
   '}',
   '', '# 3. Check that the route is active and immediate-gw uses '+p.interface+'.',
   route+'/print detail where routing-table='+n.table,
   rule+'/print detail where '+comment(n.rule),
   '', '# 4. Check that VETH already has '+src+'/'+prefixLen()+'. If present, skip the stop/set/start steps.',
   '/interface/veth/print detail where name="'+router().veth+'"');
  if(src!==router().editorIP){
   const required=[router().editorIP,...list.map(sourceIP),src];
   const addresses=[...new Set(required)].sort().map(ip=>ip+'/'+prefixLen()).join(',');
   lines.push('# If missing, stop only this container. Wait until it is stopped.',
    '/container/stop [find where name="'+router().container+'"]',
    '# The next command replaces the full address list. Keep every existing address; append any not shown.',
    '/interface/veth/set [find where name="'+router().veth+'"] address='+addresses,
    '/container/start [find where name="'+router().container+'"]');
  }
  lines.push('# Return to the UI. Apply and test this provider and LAN internet before committing Safe Mode.');
 }
 return lines.join('\n');
}
function showPaths(){
 $('paths').innerHTML=paths().map(p=>'<div class="item'+(pathEdit?.id===p.id&&!$('providerEditor').hidden?' selected':'')+'"><div><b>'+esc(p.name)+'</b><small>'+esc(p.interface)+' · '+sourceIP(p)+'</small><small>WAN '+esc(p.wan)+' · gateway '+esc(p.gateway)+(p.dns?' · DNS '+esc(p.dns):'')+'</small></div><button data-plan="'+esc(p.id)+'">Router commands</button><button data-speed-provider="'+esc(p.id)+'" '+(!hosted?'disabled':'')+'>Speed test</button><button data-edit-path="'+esc(p.id)+'">Edit</button><button data-drop="'+esc(p.id)+'">Remove</button></div>').join('')||'<p class="empty">Add a provider to choose how your proxy traffic reaches the internet.</p>';
 $('newPath').disabled=!nextSlot();
 if(pathEdit&&!$('providerEditor').hidden&&!paths().some(p=>p.id===pathEdit.id))$('providerEditor').hidden=true;
}
let pathEdit=null, autoID='';
function pathDialog(existing,showCommands=false){
 pathEdit=existing;autoID=existing?.id||nextSlot();
 if(!autoID)return;
 $('pathTitle').textContent=showCommands?existing.name:existing?'Edit '+existing.name:'Add provider';
 $('pathForm').hidden=showCommands;
 $('commands').hidden=!showCommands;
 $('pathError').textContent='';
 $('pathHelp').textContent=showCommands?'Run these commands in RouterOS yourself.':'Use your modem gateway and the router IPv4 address on the WAN interface. Saving changes the draft only.';
 $('savePath').textContent=existing?'Save provider':'Add and show commands';
 for(const key of ['name','interface','gateway','wan','dns'])$('provider-'+key).value=existing?.[key]||'';
 const addresses=availableSources(autoID);
 const selected=existing?sourceIP(existing):addresses[0]||'';
 $('provider-source').value=selected;
 $('pathSlot').textContent=(showCommands?'Container source '+selected+' · ':'')+'Table '+routerNames(autoID).table;
 if(showCommands)showPlan(false);
 $('providerEditor').hidden=false;
 showPaths();
}
function highlightPlan(text){
 return text.split('\n').map(line=>{
  if(!line)return '';
  if(line.trimStart().startsWith('#'))return '<span class="hl-comment">'+esc(line)+'</span>';
  let out='',i=0;
  while(i<line.length){
   const ch=line[i];
   if(ch==='"'){
    let j=i+1;
    while(j<line.length&&line[j]!=='"'){if(line[j]==='\\')j++;j++}
    if(j<line.length)j++;
    out+='<span class="hl-string">'+esc(line.slice(i,j))+'</span>';
    i=j;continue;
   }
   if(ch==='/'&&(i===0||/[\s\[(:]/.test(line[i-1]))){
    let j=i+1;
    while(j<line.length&&/[A-Za-z0-9_./-]/.test(line[j]))j++;
    out+='<span class="hl-cmd">'+esc(line.slice(i,j))+'</span>';
    i=j;continue;
   }
   if(ch===':'&&/[A-Za-z]/.test(line[i+1]||'')){
    let j=i+1;
    while(j<line.length&&/[A-Za-z]/.test(line[j]))j++;
    out+='<span class="hl-kw">'+esc(line.slice(i,j))+'</span>';
    i=j;continue;
   }
   out+=esc(ch);i++;
  }
  return out;
 }).join('\n');
}
function planPlainText(){
 return $('planText').dataset.raw||$('planText').textContent;
}
function showPlan(remove){
 const text=routerPlan(pathEdit,paths(),remove);
 $('planText').dataset.raw=text;
 $('planText').innerHTML=highlightPlan(text);
 $('planMode').textContent=remove?'Removal commands':'Setup or update commands';
}
$('newPath').onclick=()=>pathDialog(null);
$('closePath').onclick=()=>{$('providerEditor').hidden=true;pathEdit=null;showPaths()};
$('paths').onclick=e=>{
 const {drop,plan,editPath}=e.target.dataset;
 const p=paths().find(p=>p.id===(drop||plan||editPath));
 if(!p)return;
 if(drop)openRemoval(p);else pathDialog(p,!!plan);
};
function saveProvider(p){
 if(!checkPath(p,paths().filter(x=>x.id!==p.id)))return false;
 const index=paths().findIndex(x=>x.id===p.id);
 if(index<0)paths().push(p);else paths()[index]=p;
 clearTests();rememberPaths();return true;
}
$('pathForm').onsubmit=e=>{
 e.preventDefault();
 const p={id:autoID,source:$('provider-source').value.trim()};
 for(const k of ['name','interface','wan','gateway','dns'])p[k]=$('provider-'+k).value.trim();
 if(!p.dns)delete p.dns;
 const needsCommands=!pathEdit||sourceIP(pathEdit)!==p.source||['interface','wan','gateway'].some(k=>p[k]!==pathEdit[k]);
 if(!saveProvider(p)){note('Check the interface, WAN and gateway addresses, unique container source and optional DNS address.',true,'pathError');return}
 if(!needsCommands){$('providerEditor').hidden=true;pathEdit=null;render();note('Provider draft saved.'+(hosted?' Choose Apply & restart to activate it.':' Export the setup to keep it.'));return}
 pathEdit=p;
 $('pathForm').hidden=true;$('commands').hidden=false;
 $('pathTitle').textContent=p.name;$('pathHelp').textContent='Draft saved. Run these commands before applying if the router path is new or has changed.';
 note('',false,'pathError');showPlan(false);render();
};
$('setupPlan').onclick=()=>showPlan(false);
$('removePlan').onclick=async()=>{
 if(!pathEdit)return;
 if(!await confirmAction('Show removal commands?','These commands delete RouterOS routes and firewall rules for '+pathEdit.name+'. Copy them only if you will run them yourself after applying a setup that no longer uses this provider.','Show commands'))return;
 showPlan(true);
};
$('copyPlan').onclick=async()=>{
 const txt=planPlainText();
 if($('planMode').textContent==='Removal commands'&&!await confirmAction('Copy removal commands?','These commands remove RouterOS rules for this provider. Run them only after the running setup no longer uses it.','Copy commands'))return;
 try{await navigator.clipboard.writeText(txt);note('Commands copied.',false,'pathError')}
 catch{const selection=window.getSelection();selection.selectAllChildren($('planText'));note('Commands selected. Press Ctrl+C to copy.',false,'pathError')}
};
function removalImpact(id){
 const remaining=paths().filter(p=>p.id!==id);
 const affected=cfg.profiles.filter(p=>p.providers.includes(id)&&p.providers.length===1);
 return {remaining,affected};
}
function openRemoval(p){
 const {remaining,affected}=removalImpact(p.id);
 pathEdit=p;
 $('removeTitle').textContent='Remove '+p.name+'?';
 $('removeDetails').textContent=affected.length?(remaining.length?'Reassign ':'Provider selection will be cleared for ')+affected.map(p=>p.name).join(', ')+'.':'Profiles using this link will keep their other providers.';
 $('replacementField').hidden=!affected.length||!remaining.length;
 $('replacement').innerHTML=options(remaining.map(x=>[x.id,x.name+' · '+x.interface]),remaining[0]?.id);
 const directLeft=remaining.find(x=>x.id===cfg.directProvider)||remaining[0];
 $('removeImpact').textContent=remaining.length?'Available providers: '+remaining.map(x=>x.name).join(' + ')+'. Direct traffic will use '+directLeft.name+'.':'Add another provider before applying a setup.';
 $('removeText').textContent='';
 $('removeCmd').open=false;
 $('removeDialog').showModal();
}
$('removeCmd').ontoggle=async()=>{
 if(!$('removeCmd').open||!pathEdit||$('removeText').textContent)return;
 $('removeCmd').open=false;
 if(!await confirmAction('Show removal commands?','These commands delete RouterOS routes and firewall rules for '+pathEdit.name+'. Copy them before removing the provider, and run them only after applying the new configuration.','Show commands'))return;
 $('removeText').textContent=routerPlan(pathEdit,paths(),true);
 $('removeCmd').open=true;
};
function removeProvider(id,replacement){
 const {remaining,affected}=removalImpact(id);
 if(remaining.length&&affected.length&&!remaining.some(p=>p.id===replacement))return false;
 for(const p of cfg.profiles){p.providers=p.providers.filter(x=>x!==id);if(!p.providers.length&&remaining.length)p.providers=[replacement];if(p.primary===id)p.primary=p.providers[0]||'';if(p.providers.length<2){delete p.strategy;delete p.primary;delete p.skipFailed;delete p.probeInterval;delete p.probeTimeout;delete p.maxRTT;delete p.tolerance}}
 cfg.providers=remaining;
 if(cfg.directProvider===id)cfg.directProvider=remaining[0]?.id||'';
 clearTests();
 rememberPaths();$('trace').value='';render();return true;
}
$('cancelRemoval').onclick=()=>$('removeDialog').close();
$('confirmRemoval').onclick=()=>{
 if(!removeProvider(pathEdit.id,$('replacement').value))return;
 $('removeDialog').close();
 note(pathEdit.name+' removed from the draft. '+(hosted?'Apply a complete setup to activate the change.':'Export a complete setup to keep this change.'));
};
