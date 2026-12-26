let selected=0,tab='listeners',listenerEdit=-1,explainHosts={};
const profileBy=id=>cfg.profiles.find(p=>p.id===id);
const policyBy=id=>cfg.policies.find(p=>p.id===id);
const profileOptions=()=>[['','Choose a profile'],...cfg.profiles.map(p=>[p.id,p.name])];
const strategyNames={roundRobin:'Take turns',random:'Random',leastPing:'Lowest delay',leastLoad:'Most stable',activeBackup:'Default and backup'};
const strategyLabel=p=>strategyNames[p?.strategy||'roundRobin']||'Take turns';
const providerLabel=p=>{
 const names=p?.providers.map(providerName).join(' + ')||'Choose providers';
 if(!p||p.providers.length<2)return names;
 const extra=p.strategy==='activeBackup'?' · default '+(providerName(p.primary)||providerName(p.providers[0])):p.skipFailed?' · skip failed':'';
 return names+' · '+strategyLabel(p)+extra;
};
const protocolLabel=value=>({socks:'SOCKS5',mixed:'SOCKS5 + HTTP',http:'HTTP'}[value]||value);
function policyNote(listener){
 const name=policyBy(listener.policy)?.name;
 return !name?', Choose a policy':name===listener.name?'':', policy '+name;
}
function showTab(name){
 tab=name;
 if(tab==='router')renderGuide();
 document.querySelectorAll('[data-page]').forEach(el=>el.hidden=el.dataset.page!==tab);
 document.querySelectorAll('[data-tab]').forEach(el=>el.setAttribute('aria-current',el.dataset.tab===tab?'page':'false'));
 document.querySelector('[data-page="'+tab+'"] .bar')?.append($('saveBar'));
 renderTopology();
}
document.querySelector('nav').onclick=e=>{const b=e.target.closest('[data-tab]');if(b){tab=b.dataset.tab;render()}};
function rememberExplainHosts(){
 document.querySelectorAll('#listenerList [data-destination]').forEach(el=>{
  if(el.dataset&&el.dataset.destination!==undefined)explainHosts[el.dataset.destination]=el.value;
 });
}
function render(){
 rememberExplainHosts();
 if(testedProfile&&(!profileBy(testedProfile)||!validBindings(profileBy(testedProfile))))clearTests();
 $('saveBar').append($('dirty'),$('discard'),$('apply'));
 showPaths();
 $('add').disabled=cfg.listeners.length>=16;
 selected=Math.max(0,Math.min(selected,Math.max(cfg.listeners.length-1,0)));
 if(listenerEdit>=cfg.listeners.length)closeListenerEditor();
 $('listenerList').innerHTML=cfg.listeners.map((item,i)=>'<div class="item'+(listenerEdit===i&&$('listenerDialog').open||explained&&explained.index===i?' selected':'')+'"><div><b>'+esc(item.name)+'</b><small>Port '+esc(item.port)+', '+esc(protocolLabel(item.protocol))+esc(policyNote(item))+'</small></div><input data-destination="'+i+'" type="text" aria-label="Destination for '+esc(item.name)+'" placeholder="Domain or IPv4" value="'+esc(explainHosts[i]||'')+'"><button data-explain-listener="'+i+'" type="button">Explain route</button><button data-edit-listener="'+i+'">Edit</button><button data-remove-listener="'+i+'">Remove</button></div>').join('')||'<p class="empty">Add a provider, a profile and a policy, then add a listener.</p>';
 if(listenerEdit>=0)fillListenerEditor();
 $('profiles').innerHTML=cfg.profiles.map((p,i)=>'<div class="item'+(edit===i&&!$('profileEditor').hidden?' selected':'')+'"><div><b>'+esc(p.name)+'</b><small>'+esc(p.proto.toUpperCase()+' · '+p.address+':'+p.port+' · '+p.transport)+'</small><small>'+esc(providerLabel(p))+'</small></div><button data-test="'+esc(p.id)+'" '+(!hosted?'disabled':'')+'>Test route</button><button data-speed-profile="'+esc(p.id)+'" '+(!hosted?'disabled':'')+'>Speed test</button><button data-edit="'+i+'">Edit</button><button data-delete="'+i+'">Remove</button></div>').join('')||'<p class="empty">Import a share link or add a server profile.</p>';
 if(edit>=cfg.profiles.length)closeProfileEditor();
 $('policies').innerHTML=cfg.policies.map((p,i)=>'<details class="policyCard" data-policy-id="'+esc(p.id)+'" open><summary>'+esc(p.name)+' · '+cfg.listeners.filter(l=>l.policy===p.id).length+(cfg.listeners.filter(l=>l.policy===p.id).length===1?' listener':' listeners')+'</summary><div class="fields"><label class="field">Policy name<input type="text" data-key="name" value="'+esc(p.name)+'" maxlength="80"></label><label class="field">Default profile<select data-key="profile">'+options(profileOptions(),p.profile)+'</select></label></div>'+routeEditor(p)+'<button data-remove-policy="'+i+'">Remove policy</button></details>').join('')||'<p class="empty">Create a policy to share a default profile and rules across listeners.</p>';
 for(const f of flags)$(f).checked=!!cfg[f];
 if($('directProvider')){
  const selected=directProvider()?.id||'';
  $('directProvider').innerHTML=options(paths().map(p=>[p.id,p.name+' · '+p.interface]),selected)||'<option value="">Add a provider first</option>';
  $('directProvider').disabled=!paths().length;
 }
 cfg.router=fillRouter(cfg.router);
 fillRouterForm();
 renderGuide();
 showTab(tab);
 updateDirty();
}
function fillListenerEditor(){
 const l=cfg.listeners[listenerEdit];
 if(!l)return closeListenerEditor();
 const policy=policyBy(l.policy);
 $('listenerTitle').textContent='Edit listener: '+l.name;
 $('listenerName').value=l.name;
 $('listenerPort').value=l.port;
 $('listenerProtocol').value=l.protocol;
 $('listenerPolicy').innerHTML=options([['','Choose a policy'],...cfg.policies.map(p=>[p.id,p.name])],l.policy);
 $('listenerEndpoint').textContent='LAN address '+router().lanAddress+':'+l.port;
 $('listenerPolicyJump').textContent=(profileBy(policy?.profile)?.name||'Set up policy')+' ↗';
}
function openListenerEditor(i){
 if(!cfg.listeners[i])return;
 listenerEdit=i;selected=i;$('trace').value='';
 fillListenerEditor();
 render();
 if(!$('listenerDialog').open)$('listenerDialog').showModal?.();
}
function closeListenerEditor(){
 listenerEdit=-1;
 if($('listenerDialog').open)$('listenerDialog').close();
}
$('listenerDialog').oninput=$('listenerDialog').onchange=e=>{
 if(listenerEdit<0)return;
 const l=cfg.listeners[listenerEdit];
 if(e.target.id==='listenerName')l.name=e.target.value;
 else if(e.target.id==='listenerPort')l.port=Number(e.target.value);
 else if(e.target.id==='listenerProtocol')l.protocol=e.target.value;
 else if(e.target.id==='listenerPolicy'){l.policy=e.target.value;fillListenerEditor();render();return}
 else return;
 fillListenerEditor();
 const row=$('listenerList').children[listenerEdit];
 if(row?.querySelector){row.querySelector('b').textContent=l.name;row.querySelector('small').textContent=':'+l.port+' · '+protocolLabel(l.protocol)+' · '+(policyBy(l.policy)?.name||'Choose a policy')}
 renderTopology();
 updateDirty();
};
$('listenerList').oninput=e=>{
 if(e.target.dataset.destination===undefined)return;
 explainHosts[e.target.dataset.destination]=e.target.value;
};
$('listenerList').onkeydown=e=>{
 if(e.key!=='Enter'||e.target.dataset.destination===undefined)return;
 e.preventDefault();
 explainRoute(+e.target.dataset.destination);
};
$('listenerList').onclick=e=>{
 const explain=e.target.closest('[data-explain-listener]'),edit=e.target.closest('[data-edit-listener]'),remove=e.target.closest('[data-remove-listener]');
 if(explain)explainRoute(+explain.dataset.explainListener);
 if(edit)openListenerEditor(+edit.dataset.editListener);
 if(remove){dropExplainHost(+remove.dataset.removeListener);cfg.listeners.splice(+remove.dataset.removeListener,1);$('trace').value='';closeListenerEditor();render()}
};
function dropExplainHost(index){
 const next={};
 for(const [key,value] of Object.entries(explainHosts)){
  const i=+key;
  if(i===index)continue;
  next[i>index?i-1:i]=value;
 }
 explainHosts=next;
 if(explained){
  if(explained.index===index){explained=null;$('explanation').textContent=''}
  else if(explained.index>index)explained.index--;
 }
}
$('closeListener').onclick=()=>{closeListenerEditor();render()};
$('listenerDialog').onclose=()=>{listenerEdit=-1};
$('copyEndpoint').onclick=()=>{if(listenerEdit>=0)copyText(router().lanAddress+':'+cfg.listeners[listenerEdit].port)};
$('removeListener').onclick=()=>{if(listenerEdit<0)return;dropExplainHost(listenerEdit);cfg.listeners.splice(listenerEdit,1);$('trace').value='';closeListenerEditor();render()};
function reveal(el){
 el?.scrollIntoView?.({behavior:'smooth',block:'nearest'});
}
function openDiagramItem(key){
 explained=null;
 if(!key.startsWith('l'))closeListenerEditor();
 if(!key.startsWith('f'))closeProfileEditor();
 if(!key.startsWith('p')){$('providerEditor').hidden=true;pathEdit=null}
 if(key.startsWith('l')){
  const trace=$('trace').value;
  tab='listeners';
  openListenerEditor(+key.slice(1));
  $('trace').value=trace;
  renderTopology();
  reveal($('listenerList').children?.[+key.slice(1)]);
  return;
 }
 if(key.startsWith('y')){
  tab='policies';
  render();
  reveal(document.querySelector('[data-policy-id="'+key.slice(1)+'"]'));
  return;
 }
 if(key.startsWith('f')){
  const index=cfg.profiles.findIndex(p=>p.id===key.slice(1));
  if(index<0)return;
  tab='profiles';
  manual(index);
  reveal($('profileEditor'));
  return;
 }
 if(key.startsWith('p')){
  const provider=paths().find(p=>p.id===key.slice(1));
  if(!provider)return;
  tab='providers';
  pathDialog(provider);
  render();
  reveal($('providerEditor'));
  return;
 }
 if(key==='direct'||key==='policies'||key==='profiles'){
  tab=key==='direct'?'settings':key;
  render();
  reveal(document.querySelector('[data-page="'+tab+'"]'));
 }
}
$('listenerPolicyJump').onclick=()=>{
 const p=policyBy(cfg.listeners[listenerEdit]?.policy);
 closeListenerEditor();tab='policies';render();
 if(p)document.querySelector('[data-policy-id="'+p.id+'"]')?.scrollIntoView();
};
$('add').onclick=()=>{
 const port=Array.from({length:16},(_,i)=>2080+i).find(n=>!cfg.listeners.some(l=>l.port===n));
 if(!port)return;
 selected=cfg.listeners.length;
 cfg.listeners.push({name:'Listener '+port,port,protocol:'socks',policy:cfg.policies.length===1?cfg.policies[0].id:''});
 $('trace').value='';
 openListenerEditor(selected);
};
$('newPolicy').onclick=()=>{
 if(cfg.policies.length>=64)return note('Policy limit reached.',true);
 cfg.policies.push({id:uid(),name:'Policy '+(cfg.policies.length+1),profile:cfg.profiles.length===1?cfg.profiles[0].id:'',routes:[]});
 render();
};
$('policies').oninput=e=>{
 const x=e.target,p=policyBy(x.closest('[data-policy-id]').dataset.policyId);
 if(x.dataset.key)p[x.dataset.key]=x.value;
 if(x.dataset.routeKey){
  const row=x.closest('[data-route]');
  p.routes[+row.dataset.route][x.dataset.routeKey]=x.value;
  if(x.dataset.routeKey==='kind')row.querySelector('[data-route-key="match"]').placeholder=x.value==='domain'?'*.ir, example.org':'203.0.113.4, 198.51.100.0/24';
 }
 updateDirty();
 renderTopology();
};
$('policies').onclick=e=>{
 const d=e.target.dataset,card=e.target.closest('[data-policy-id]');
 if(!card)return;
 const p=policyBy(card.dataset.policyId),rules=p.routes??=[];
 if(d.removePolicy!==undefined){
  if(cfg.listeners.some(l=>l.policy===p.id))return note('Choose another policy for its listeners first.',true);
  cfg.policies.splice(+d.removePolicy,1);
 }else if(d.addRoute!==undefined)rules.push({kind:'domain',match:'',target:''});
 else if(d.removeRoute!==undefined)rules.splice(+e.target.closest('[data-route]').dataset.route,1);
 else if(d.moveRoute!==undefined)moveListenerRoute(rules,+e.target.closest('[data-route]').dataset.route,+d.moveRoute);
 else return;
 render();
};
for(const f of flags)$(f).onchange=()=>{cfg[f]=$(f).checked;updateDirty()};
$('directProvider').onchange=()=>{cfg.directProvider=$('directProvider').value;explained=null;$('explanation').textContent='';updateDirty();render()};
function dialog(){
 $('title').textContent='Import profiles';
 $('note').textContent='Paste v2rayN share links, a base64 list, or Xray JSON. Supported LAN listeners use ports 2080–2095.';
 note('',false,'errImport');$('modal').showModal();
}
function closeProfileEditor(){
 $('profileEditor').hidden=true;$('secret').value='';edit=-1;
}
$('close').onclick=()=>$('modal').close();
$('closeProfile').onclick=()=>{closeProfileEditor();render()};
$('modal').onclose=()=>{$('paste').value='';$('file').value=''};
$('import').onclick=()=>dialog();
$('browse').onclick=()=>$('file').click();
$('file').onchange=async()=>{const f=$('file').files[0];if(!f)return;if(f.size>1048576){note('Choose a file under 1 MiB.',true,'errImport');return}$('paste').value=await f.text();$('load').click()};
const protocols=[['vmess','VMess'],['vless','VLESS'],['trojan','Trojan'],['shadowsocks','Shadowsocks'],['socks','SOCKS5'],['http','HTTP'],['hysteria','Hysteria2']];
$('proto').innerHTML=options(protocols,'vmess');
$('protocolMenu').innerHTML=protocols.map(([v,n])=>'<button data-proto="'+v+'">'+n+'</button>').join('');
$('protocolMenu').onclick=e=>{if(e.target.dataset.proto){$('addMenu').open=false;manual(-1,e.target.dataset.proto)}};
document.addEventListener('click',e=>{if(!e.target.closest('#addMenu'))$('addMenu').open=false});
function updateFields(){
 const p=$('proto').value,proxy=['socks','http'].includes(p),hy=p==='hysteria',reality=$('security').value==='reality';
 if(hy){$('transport').value='hysteria';$('security').value='tls'}
 else if(proxy){$('transport').value='tcp'}
 else if($('transport').value==='hysteria')$('transport').value='tcp';
 $('transport').disabled=hy||proxy;
 $('security').disabled=hy||p==='trojan';
 if(p==='trojan')$('security').value='tls';
 $('security').querySelector('[value="reality"]').disabled=p!=='vless';
 $('security').querySelector('[value="none"]').disabled=p==='vless';
 if(p!=='vless'&&reality||p==='vless'&&$('security').value==='none')$('security').value='tls';
 $('secretLabel').textContent=['vmess','vless'].includes(p)?'UUID':'Password';
 $('usernameField').hidden=!proxy;
 $('methodField').hidden=!['vmess','shadowsocks'].includes(p);
 $('flowField').hidden=p!=='vless';
 $('keyField').hidden=$('shortField').hidden=$('security').value!=='reality';
 $('fpField').hidden=$('security').value==='none';
 $('sni').closest('label').hidden=$('security').value==='none';
 $('path').closest('label').hidden=$('host').closest('label').hidden=['tcp','hysteria'].includes($('transport').value);
 $('secret').required=!proxy&&edit<0;
}
$('proto').onchange=$('transport').onchange=$('security').onchange=updateFields;
function selectedBindings(){
 return Array.from($('bindings').querySelectorAll('input:checked'),el=>el.value);
}
function updateStrategyFields(){
 const ids=selectedBindings();
 const multi=ids.length>1;
 $('strategyFields').hidden=!multi;
 if(!multi)return;
 const strategy=$('strategy').value||'roundRobin';
 const backup=strategy==='activeBackup';
 const load=strategy==='leastLoad'||backup;
 const ping=strategy==='leastPing';
 const skip=(strategy==='roundRobin'||strategy==='random')&&$('skipFailed').checked;
 $('primaryField').hidden=!backup;
 $('skipFailedField').hidden=strategy!=='roundRobin'&&strategy!=='random';
 $('probeFields').hidden=!(ping||load||skip);
 $('probeTimeoutField').hidden=!load;
 $('maxRTTField').hidden=!load;
 $('toleranceField').hidden=!load;
 $('primary').innerHTML=options(ids.map(id=>[id,providerName(id)]),ids.includes($('primary').value)?$('primary').value:ids[0]);
 const help={
  roundRobin:skip?'New connections take turns among providers that pass the probe. Existing connections stay on their current provider.':'New connections take turns. This does not add the speeds together. If a link fails, connections assigned to it can fail too.',
  random:skip?'Each new connection picks a working provider at random.':'Each new connection picks a provider at random.',
  leastPing:'Xray probes each selected provider and sends new connections through the lowest delay path.',
  leastLoad:'Xray probes each selected provider and prefers the most stable paths that stay under the delay and failure limits.',
  activeBackup:'New connections use the default provider while it is healthy. If it fails the probe, exceeds the delay limit, or has too many failed probes, new connections move to a backup. They return when the default is healthy again. Xray measures probe delay, not download Mbit/s.'
 };
 $('strategyHelp').textContent=help[strategy]||help.roundRobin;
}
$('strategy').onchange=$('skipFailed').onchange=updateStrategyFields;
$('bindings').onchange=updateStrategyFields;
function manual(i,proto='vmess'){
 edit=i;const p=cfg.profiles[i]||{name:protocols.find(x=>x[0]===proto)[1],proto,port:443,transport:['vmess','vless'].includes(proto)?'ws':'tcp',security:['http','socks','shadowsocks'].includes(proto)?'none':'tls',path:'/',method:proto==='shadowsocks'?'chacha20-ietf-poly1305':'auto'};
 for(const k of fields)$(k).value=p[k]??'';
 $('secret').placeholder=i>=0&&!p.secret?'Leave blank to keep stored credential':'Required';
 $('bindings').innerHTML=paths().map(path=>'<label><input type="checkbox" value="'+esc(path.id)+'" '+(!p.providers||p.providers.includes(path.id)?'checked':'')+'> '+esc(path.name)+'</label>').join('')||'Add a provider first.';
 $('strategy').value=p.strategy||'roundRobin';
 $('skipFailed').checked=!!p.skipFailed;
 $('primary').value=p.primary||p.providers?.[0]||'';
 $('probeInterval').value=p.probeInterval||'';
 $('probeTimeout').value=p.probeTimeout||'';
 $('maxRTT').value=p.maxRTT||'';
 $('tolerance').value=p.tolerance||'';
 updateFields();
 updateStrategyFields();
 $('profileTitle').textContent=i<0?'New server profile':'Edit profile: '+p.name;
 $('profileHelp').textContent='Choose the server protocol and transport. TLS certificates are verified.';
 note('',false,'err');
 $('profileEditor').hidden=false;
 render();
}

$('profiles').onclick=e=>{
 const d=e.target.dataset;
 if(d.edit!==undefined)manual(+d.edit);
 if(d.delete!==undefined){
  const p=cfg.profiles[+d.delete];
  if(cfg.policies.some(l=>l.profile===p.id||l.routes?.some(r=>r.target==='profile:'+p.id))){note('Change the policies that use this profile before removing it.',true);return}
  cfg.profiles.splice(+d.delete,1);
  if(edit===+d.delete)closeProfileEditor();
  else if(edit>+d.delete)edit--;
  render();
 }
};
function addProfile(p){
 if(cfg.profiles.length>=320)throw Error('Profile limit reached.');
 cfg.profiles.push(p);
 p.providers??=paths().map(path=>path.id);
}
$('profileFields').onsubmit=e=>{
 e.preventDefault();
 const p={...(cfg.profiles[edit]||{id:uid()})};
 for(const k of fields)p[k]=k==='port'?Number($(k).value):$(k).value.trim();
 for(const key of ['flow','username','method','publicKey','shortId','host','path','sni','fingerprint'])if($(key).closest('label').hidden)delete p[key];
 p.providers=selectedBindings();
 if(!p.providers.length)return note('Choose at least one provider.',true,'err');
 delete p.strategy;delete p.primary;delete p.skipFailed;delete p.probeInterval;delete p.probeTimeout;delete p.maxRTT;delete p.tolerance;
 if(p.providers.length>1){
  const strategy=$('strategy').value||'roundRobin';
  if(strategy!=='roundRobin')p.strategy=strategy;
  if(strategy==='activeBackup')p.primary=$('primary').value||p.providers[0];
  if((strategy==='roundRobin'||strategy==='random')&&$('skipFailed').checked)p.skipFailed=true;
  const ping=strategy==='leastPing',load=strategy==='leastLoad'||strategy==='activeBackup',skip=!!p.skipFailed;
  if(ping||load||skip){
   if($('probeInterval').value)p.probeInterval=Number($('probeInterval').value);
   if(load&&$('probeTimeout').value)p.probeTimeout=Number($('probeTimeout').value);
   if(load&&$('maxRTT').value)p.maxRTT=Number($('maxRTT').value);
   if(load&&$('tolerance').value)p.tolerance=Number($('tolerance').value);
  }
 }
 if(edit<0&&cfg.profiles.length>=320){note('Profile limit reached.',true,'err');return}
 if(edit>=0&&!p.secret&&cfg.profiles[edit].secret)p.secret=cfg.profiles[edit].secret;
 if(edit<0)addProfile(p);else cfg.profiles[edit]=p;
 if(p.id===testedProfile)clearTests();
 closeProfileEditor();render();
};
