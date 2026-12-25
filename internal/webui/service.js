let baseline=empty(),busyTest=false,measurements=[],testedAt=0,testedProfile='';
let statusRequest=0;
function validBindings(p,providers=paths()){
 return Array.isArray(p.providers)&&p.providers.length>0&&new Set(p.providers).size===p.providers.length&&p.providers.every(id=>providers.some(x=>x.id===id));
}
function valid(){
 if(!paths().length||!validPaths(paths()))return note('Check provider addresses and interfaces.',true);
 if(!cfg.profiles.length||cfg.profiles.some(p=>!validBindings(p)||!p.name||!p.address||!p.port||!hosted&&!p.secret&&!['socks','http'].includes(p.proto)))return note('Complete each profile and choose its providers.',true);
 if(!cfg.policies.length||cfg.policies.some(p=>!p.name.trim()||!profileBy(p.profile)||!validListenerRoutes(p,cfg.profiles)))return note('Check each policy, its default profile and rules.',true);
 const ports=new Set();
 if(!cfg.listeners.length)return note('Add a listener.',true);
 for(const l of cfg.listeners){
  if(!policyBy(l.policy)||!l.name.trim()||!Number.isInteger(l.port)||l.port<2080||l.port>2095||ports.has(l.port))return note('Give each listener a name, policy and unique port from 2080 to 2095.',true);
  ports.add(l.port);
 }
 return true;
}
function updateDirty(){
 const dirty=JSON.stringify(cfg)!==JSON.stringify(baseline);
 $('dirty').textContent=dirty?'Unsaved changes':'';
 $('discard').disabled=!dirty;
}
function latency(id){
 const r=measurements.find(x=>x.provider===id);
 return r?r.stage==='OK'?r.ms+' ms':r.stage+' failed':'Not tested';
}
function displayHealth(){
 $('health').textContent=measurements.length?profileBy(testedProfile)?.name+' · '+measurements.map(r=>providerName(r.provider)+' '+latency(r.provider)).join(' · ')+' · '+new Date(testedAt).toLocaleTimeString():'';
}
function displayStatus(data){
 $('state').textContent=data.running?'Xray running':'Xray stopped';
 $('state').classList.toggle('stopped',!data.running);
 if(data.revision!==revision)note('Settings changed in another tab. Reload before applying.',true);
}
async function poll(){
 if(document.hidden||busy)return;
 const request=++statusRequest;
 try{
  const res=await fetch('/status',{cache:'no-store',signal:AbortSignal.timeout(4500)});
  if(!res.ok)throw Error();
  const data=await res.json();
  if(request===statusRequest&&!busy)displayStatus(data);
 }catch{if(request!==statusRequest||busy)return;$('state').textContent='Status unavailable';$('state').classList.add('stopped')}
}
async function refresh(){
 statusRequest++;
 const res=await fetch('/state',{cache:'no-store'});if(!res.ok)throw Error('Cannot read the service state.');
 const data=await res.json();revision=data.revision;
 cfg={...data.settings,providers:data.settings.providers||[],profiles:data.settings.profiles||[],policies:data.settings.policies||[],listeners:data.settings.listeners||[]};
 baseline=structuredClone(cfg);
 savedPaths=JSON.stringify(paths());
 if(!revisionLoaded)recoverPaths();revisionLoaded=true;rememberPaths();
 displayStatus(data);
 $('restore').disabled=!data.backup;
 $('restart').disabled=!cfg.listeners.length;
 $('rollback').hidden=!data.backup;
 clearTests();render();
}
async function change(action){
 if(busy||action==='apply'&&!valid())return;
 busy=true;$('apply').disabled=true;note('Checking the configuration and starting Xray…');
 try{
  const result=await fetch('/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-DLX':'1'},body:JSON.stringify({revision,settings:action==='apply'?cfg:{}})});
  if(!result.ok)throw Error(await result.text());
  await refresh();note('Xray is running. Test a route to check connectivity.');
 }catch(e){note(e.message,true)}
 finally{busy=false;$('apply').disabled=false}
}
function describeChanges(){
 const lines=[];
 for(const key of ['providers','profiles','policies','listeners']){
  const before=baseline[key],after=cfg[key],id=x=>x.id??x.port;
  for(const item of after){
   const old=before.find(x=>id(x)===id(item));
   if(JSON.stringify(old)===JSON.stringify(item))continue;
   const details=key==='providers'?(old&&sourceIP(old)!==sourceIP(item)?sourceIP(old)+' → ':'')+sourceIP(item)+' · '+item.interface+' · '+item.gateway+' · RouterOS commands required':key==='profiles'?item.proto.toUpperCase()+' · '+item.address+':'+item.port+' · '+item.transport+' · '+providerLabel(item):key==='policies'?(item.routes?.length||0)+' rules · '+profileBy(item.profile)?.name:key==='listeners'?':'+item.port+' · '+policyBy(item.policy)?.name:'';
   if(key==='policies'&&JSON.stringify(item.routes)!==JSON.stringify(old?.routes)){
    const rules=item.routes||[],previous=old?.routes||[];
    for(let i=0;i<Math.max(rules.length,previous.length);i++){
     const r=rules[i];
     if(JSON.stringify(r)===JSON.stringify(previous[i]))continue;
     lines.push(item.name+' · Rule '+(i+1)+' · '+(r?r.match+' → '+(routeProfile(r.target)?.name||'Direct'):'removed'));
    }
   }
   lines.push((old?'Changed ':'Added ')+(key==='policies'?'policy':key.slice(0,-1))+' '+item.name+' · '+details);
  }
  for(const old of before)if(!after.some(x=>id(x)===id(old)))lines.push('Removed '+(key==='policies'?'policy':key.slice(0,-1))+' '+old.name+(key==='providers'?' · Review RouterOS cleanup':''));
 }
 for(const key of flags)if(cfg[key]!==baseline[key])lines.push(({iran:'Iranian destinations direct',ads:'Block ads',quic:'Block QUIC',torrent:'BitTorrent direct'})[key]+' '+(cfg[key]?'enabled':'disabled'));
 return lines;
}
$('apply').onclick=()=>{
 if(!valid())return;
 if(hosted){
  $('diff').innerHTML=describeChanges().map(line=>'<p>'+esc(line)+'</p>').join('')||'<p>Restart with the current settings.</p>';
  $('review').showModal();return;
 }
 const a=document.createElement('a');a.download='lte-studio.json';a.href=URL.createObjectURL(new Blob([JSON.stringify({studio:settingsVersion,settings:cfg},null,2)],{type:'application/json'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
 note('Setup exported. Import this private file in the router UI, then choose Apply & restart.');
};
$('cancelReview').onclick=()=>$('review').close();
$('commit').onclick=()=>{$('review').close();change('apply')};
$('discard').onclick=()=>{clearTests();cfg=structuredClone(baseline);rememberPaths();render();note('Draft discarded.')};
$('restore').onclick=()=>change('restore');
$('restart').onclick=()=>change('restart');
$('rollback').onclick=()=>{$('results').close();change('restore')};
$('closeTest').onclick=()=>$('results').close();
function clearTests(){
 measurements=[];testedProfile='';displayHealth();
}
function useWorkingProvider(id){
 const p=profileBy(testedProfile);
 if(!p?.providers.includes(id)||!measurements.some(r=>r.provider===id&&r.stage==='OK'))return false;
 p.providers=[id];
 clearTests();
 render();
 note(p.name+' will use '+providerName(id)+' after you apply the draft.');
 return true;
}
$('testRows').onclick=e=>{
 if(e.target.dataset.use&&useWorkingProvider(e.target.dataset.use))$('results').close();
};
async function testPaths(id){
 if(!hosted||busyTest)return;
 const p=profileBy(id);
 if(!p||!validBindings(p))return note('Select providers for this profile.',true);
 busyTest=true;
 $('testRows').textContent='Testing '+p.name+' through '+providerLabel(p)+'…';
 $('results').showModal();
 try{
  const result=await fetch('/test',{method:'POST',headers:{'Content-Type':'application/json','X-DLX':'1'},body:JSON.stringify({revision,settings:cfg,profile:id})});
  if(!result.ok)throw Error(await result.text());
  const results=await result.json();
  if(p!==profileBy(id))return;
  measurements=results;testedAt=Date.now();testedProfile=id;
  $('testRows').innerHTML='<p>'+esc(p.name)+' · HTTPS test</p>'+measurements.map(r=>'<p>'+esc(providerName(r.provider))+' · '+esc(latency(r.provider))+' · '+new Date(r.time).toLocaleTimeString()+(p.providers.length>1&&r.stage==='OK'?' <button data-use="'+esc(r.provider)+'">Use only this provider</button>':'')+'</p>').join('');
  displayHealth();renderTopology();
 }catch(e){$('testRows').textContent=e.message}
 finally{busyTest=false}
}
document.addEventListener('click',e=>{if(e.target.dataset.test)testPaths(e.target.dataset.test)});
async function explainRoute(){
 const p=policyBy(cfg.listeners[selected].policy),host=$('destination').value.trim().toLowerCase();
 const display=text=>$('explanation').textContent=text;
 if(!p)return display('Choose a policy first.');
 const ip=/^[0-9.]+$/.test(host);
 if(!validRoute({match:host,kind:ip?'ip':'domain',target:'direct'},cfg.profiles)||/[,\s/*]/.test(host))return display('Enter one domain or IPv4 address.');
 if(hosted){
  const destination=$('destination'),port=cfg.listeners[selected].port;
  display('Checking Xray rules…');
  try{
   const res=await fetch('/explain',{method:'POST',headers:{'Content-Type':'application/json','X-DLX':'1'},body:JSON.stringify({revision,settings:cfg,port,destination:host})});
   if(!res.ok)throw Error(await res.text());
   const result=await res.json();
   if(destination!==$('destination')||destination.value.trim().toLowerCase()!==host)return;
   const target=profileBy(result.profile);
   const path=result.blocked?'Blocked':result.direct?'Direct → '+paths()[0]?.name:target?.name+' → '+providerLabel(target);
   display(result.rule+' → '+path);
  }catch(e){if(destination===$('destination'))display(e.message)}
  return;
 }
 const number=s=>s.split('.').reduce((n,x)=>n*256+Number(x),0);
 const index=(p.routes||[]).findIndex(r=>r.kind===(ip?'ip':'domain')&&r.match.toLowerCase().split(/[,\s]+/).some(term=>{
  if(!ip)return term.startsWith('*.')?host.endsWith(term.slice(1)):host===term;
  const [addr,bits=32]=term.split('/'),size=2**(32-bits);
  return Math.floor(number(host)/size)===Math.floor(number(addr)/size);
 }));
 const rule=p.routes?.[index];
 const target=rule?routeProfile(rule.target):profileBy(p.profile);
 const direct=rule?.target==='direct'||!rule&&(host==='8.8.8.8'||/^(10\.|192\.168\.|127\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)||cfg.iran&&host.endsWith('.ir'));
 if(direct)return display((rule?'Rule '+(index+1):'Shared Direct rule')+' → Direct → '+paths()[0]?.name);
 display((rule?'Rule '+(index+1):'Default profile')+' → '+(target?.name||'Choose profile')+' → '+providerLabel(target)+(rule?'':' · DNS and geo rules may change this route.'));
}
function copyText(text){
 if(navigator.clipboard?.writeText)return navigator.clipboard.writeText(text).then(()=>note('Copied.')).catch(()=>note('Select and copy the address manually.'));
 const field=document.createElement('textarea');field.value=text;document.body.append(field);field.select();const copied=document.execCommand('copy');field.remove();note(copied?'Copied.':'Select and copy the address manually.');
}
function renderGuide(){
 const checks=['/ip/address/print detail where interface=br-dlx','/ip/firewall/filter/print detail where jump-target=dlx-forward','/ip/firewall/filter/print detail where comment="DLX drop other container forwarding"','/interface/veth/print detail where name="veth-dlx"','/routing/rule/print detail where interface=br-dlx','/ip/firewall/filter/print detail where chain=dlx-forward','/ip/firewall/nat/print detail where comment~"Studio2"'];
 $('routerGuide').innerHTML='<p>Back up the router. Use WinBox Safe Mode. Check the bridge, container addresses and firewall first.</p><pre>'+esc(checks.join('\n'))+'</pre><p>Keep 172.31.208.2/29 for the editor and listeners. Check that the DLX firewall jumps precede FastTrack and that the LAN routing rule appears once. If the drop rule is missing or the LAN rule is duplicated, stop before running provider commands. Compare the shared rules with network.rsc and install.rsc. Use the existing table names and rule comments when upgrading an older setup.</p>'+paths().map(p=>'<details><summary>'+esc(p.name)+' · '+sourceIP(p)+' → '+esc(p.gateway)+'</summary><pre>'+esc(routerPlan(p,paths()))+'</pre></details>').join('')+'<h2>LAN clients</h2>'+cfg.listeners.map(l=>{
  const policy=policyBy(l.policy),profile=profileBy(policy?.profile);
  const check='/ip/firewall/nat/print detail where chain=dstnat and dst-address=192.168.88.1 and to-addresses=172.31.208.2';
  return '<p>'+esc(l.name)+' · '+esc(l.protocol)+' · 192.168.88.1:'+esc(l.port)+' → '+esc(policy?.name||'Choose policy')+' → '+esc(profile?.name||'Choose profile')+' → '+esc(providerLabel(profile))+'</p><pre>'+esc(check)+'</pre>';
 }).join('')+'<p>Verify the matching TCP and UDP port forwarding to 172.31.208.2. Test each path before committing Safe Mode.</p>';
}
render();
if(hosted){
 $('apply').textContent='Apply & restart';$('control').hidden=false;
 $('apply').disabled=true;refresh().then(()=>$('apply').disabled=false).catch(e=>note(e.message,true));
 setInterval(poll,10000);
 document.addEventListener('visibilitychange',poll);
}
