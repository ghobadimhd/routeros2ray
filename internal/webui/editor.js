let selected=0,tab='listeners';
const profileBy=id=>cfg.profiles.find(p=>p.id===id);
const policyBy=id=>cfg.policies.find(p=>p.id===id);
const profileOptions=()=>[['','Choose a profile'],...cfg.profiles.map(p=>[p.id,p.name])];
const providerLabel=p=>p?.providers.map(providerName).join(' + ')||'Choose providers';
function showTab(name){
 tab=name;
 if(tab==='router')renderGuide();
 document.querySelectorAll('[data-page]').forEach(el=>el.hidden=el.dataset.page!==tab);
 document.querySelectorAll('[data-tab]').forEach(el=>el.setAttribute('aria-current',el.dataset.tab===tab?'page':'false'));
 $('add').hidden=tab!=='listeners';
 (tab==='listeners'&&cfg.listeners.length?$('listenerActions'):$('saveBar')).append($('dirty'),$('discard'),$('apply'));
 $('saveBar').hidden=tab==='listeners'&&cfg.listeners.length>0;
 if(tab==='listeners')renderTopology();
}
document.querySelector('nav').onclick=e=>{const b=e.target.closest('[data-tab]');if(b){tab=b.dataset.tab;render()}};
function render(){
 if(testedProfile&&(!profileBy(testedProfile)||!validBindings(profileBy(testedProfile))))clearTests();
 $('saveBar').append($('dirty'),$('discard'),$('apply'));
 showPaths();
 $('add').disabled=cfg.listeners.length>=16;
 selected=Math.max(0,Math.min(selected,cfg.listeners.length-1));
 const l=cfg.listeners[selected],policy=policyBy(l?.policy);
 $('listeners').innerHTML=l?'<div class="editor"><div class="blue"><b>Edit listener: '+esc(l.name)+'</b><button id="copyEndpoint" title="Copy listener address">192.168.88.1:'+esc(l.port)+' ⧉</button></div><div class="editBody"><div class="listenForm"><label class="field">Name<input type="text" data-key="name" maxlength="80" value="'+esc(l.name)+'"></label><label class="field">Port<input type="number" data-key="port" min="2080" max="2095" value="'+esc(l.port)+'"></label><label class="field">Protocol<select data-key="protocol">'+options([['socks','SOCKS5'],['mixed','SOCKS5 + HTTP'],['http','HTTP']],l.protocol)+'</select></label><label class="field">Routing policy<select data-key="policy">'+options([['','Choose a policy'],...cfg.policies.map(p=>[p.id,p.name])],l.policy)+'</select></label><div class="field"><b>Default profile</b><button data-policy>'+esc(profileBy(policy?.profile)?.name||'Set up policy')+' ↗</button></div></div><div class="actions"><button data-test="'+esc(policy?.profile||'')+'" '+(!hosted||!policy?.profile?'disabled':'')+'>▷ Test route</button><input id="destination" type="text" aria-label="Destination" placeholder="Domain or IPv4"><button id="explain">Explain route</button><button id="removeListener">Remove</button><div class="spacer"></div><div id="listenerActions" class="actions"></div></div><div id="explanation" role="status"></div></div></div>':'<div class="panel">Add a provider, a profile and a policy, then add a listener.</div>';
 $('profiles').innerHTML=cfg.profiles.map((p,i)=>'<div class="item"><div><b>'+esc(p.name)+'</b><small>'+esc(p.proto.toUpperCase()+' · '+p.address+':'+p.port+' · '+p.transport)+'</small><small>'+esc(providerLabel(p))+'</small></div><button data-test="'+esc(p.id)+'" '+(!hosted?'disabled':'')+'>Test paths</button><button data-edit="'+i+'">Edit</button><button data-delete="'+i+'">Remove</button></div>').join('')||'<p class="empty">Import a share link or add a server profile.</p>';
 $('policies').innerHTML=cfg.policies.map((p,i)=>'<details class="policyCard" data-policy-id="'+esc(p.id)+'" open><summary>'+esc(p.name)+' · '+cfg.listeners.filter(l=>l.policy===p.id).length+(cfg.listeners.filter(l=>l.policy===p.id).length===1?' listener':' listeners')+'</summary><div class="fields"><label class="field">Policy name<input type="text" data-key="name" value="'+esc(p.name)+'" maxlength="80"></label><label class="field">Default profile<select data-key="profile">'+options(profileOptions(),p.profile)+'</select></label></div>'+routeEditor(p)+'<button data-remove-policy="'+i+'">Remove policy</button></details>').join('')||'<p class="empty">Create a policy to share a default profile and rules across listeners.</p>';
 for(const f of flags)$(f).checked=!!cfg[f];
 renderGuide();
 showTab(tab);
 updateDirty();
}
$('listeners').oninput=e=>{
 const x=e.target,k=x.dataset.key;
 if(!k)return;
 cfg.listeners[selected][k]=k==='port'?Number(x.value):x.value;
 if(k==='policy')render();
 else {
  $('copyEndpoint').textContent='192.168.88.1:'+cfg.listeners[selected].port+' ⧉';
  $('listeners').querySelector('.blue b').textContent='Edit listener: '+cfg.listeners[selected].name;
  renderTopology();
 }
 updateDirty();
};
$('listeners').onclick=e=>{
 const x=e.target;
 if(x.id==='copyEndpoint')copyText('192.168.88.1:'+cfg.listeners[selected].port);
 if(x.id==='explain')explainRoute();
 if(x.id==='removeListener'){cfg.listeners.splice(selected,1);$('trace').value='';render()}
 if(x.hasAttribute('data-policy')){tab='policies';render();const p=policyBy(cfg.listeners[selected].policy);if(p)document.querySelector('[data-policy-id="'+p.id+'"]').scrollIntoView()}
};
$('add').onclick=()=>{
 const port=Array.from({length:16},(_,i)=>2080+i).find(n=>!cfg.listeners.some(l=>l.port===n));
 if(!port)return;
 selected=cfg.listeners.length;
 cfg.listeners.push({name:'Listener '+port,port,protocol:'socks',policy:cfg.policies.length===1?cfg.policies[0].id:''});
 $('trace').value='';render();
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
function dialog(isImport){
 $('importFields').hidden=!isImport;$('profileFields').hidden=isImport;
 $('title').textContent=isImport?'Import profiles':edit<0?'New server profile':'Edit profile';
 $('note').textContent=isImport?'Paste v2rayN share links, a base64 list, or Xray JSON. Supported LAN listeners use ports 2080–2095.':'Choose the server protocol and transport. TLS certificates are verified.';
 note('',false,'err');$('modal').showModal();
}
$('close').onclick=()=>$('modal').close();
$('modal').onclose=()=>{$('paste').value='';$('secret').value='';$('file').value=''};
$('import').onclick=()=>dialog(true);
$('browse').onclick=()=>$('file').click();
$('file').onchange=async()=>{const f=$('file').files[0];if(!f)return;if(f.size>1048576){note('Choose a file under 1 MiB.',true,'err');return}$('paste').value=await f.text();$('load').click()};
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
function manual(i,proto='vmess'){
 edit=i;const p=cfg.profiles[i]||{name:protocols.find(x=>x[0]===proto)[1],proto,port:443,transport:['vmess','vless'].includes(proto)?'ws':'tcp',security:['http','socks','shadowsocks'].includes(proto)?'none':'tls',path:'/',method:proto==='shadowsocks'?'chacha20-ietf-poly1305':'auto'};
 for(const k of fields)$(k).value=p[k]??'';
 $('secret').placeholder=i>=0&&!p.secret?'Leave blank to keep stored credential':'Required';
 $('bindings').innerHTML=paths().map(path=>'<label><input type="checkbox" value="'+esc(path.id)+'" '+(!p.providers||p.providers.includes(path.id)?'checked':'')+'> '+esc(path.name)+'</label>').join('')||'Add a provider first.';
 updateFields();
 dialog(false);
}

$('profiles').onclick=e=>{
 const d=e.target.dataset;
 if(d.edit!==undefined)manual(+d.edit);
 if(d.delete!==undefined){
  const p=cfg.profiles[+d.delete];
  if(cfg.policies.some(l=>l.profile===p.id||l.routes?.some(r=>r.target==='profile:'+p.id))){note('Change the policies that use this profile before removing it.',true);return}
  cfg.profiles.splice(+d.delete,1);render();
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
 p.providers=Array.from($('bindings').querySelectorAll('input:checked'),el=>el.value);
 if(!p.providers.length)return note('Choose at least one provider.',true,'err');
 if(edit<0&&cfg.profiles.length>=320){note('Profile limit reached.',true,'err');return}
 if(edit>=0&&!p.secret&&cfg.profiles[edit].secret)p.secret=cfg.profiles[edit].secret;
 if(edit<0)addProfile(p);else cfg.profiles[edit]=p;
 if(p.id===testedProfile)clearTests();
 $('modal').close();render();
};
