let baseline=empty(),busyTest=false,measurements=[],testedAt=0,testedProfile='',explained=null,directSpeeds={},profileSpeeds={};
baseline.router=fillRouter(baseline.router);
let statusRequest=0;
function validBindings(p,providers=paths()){
 return Array.isArray(p.providers)&&p.providers.length>0&&new Set(p.providers).size===p.providers.length&&p.providers.every(id=>providers.some(x=>x.id===id));
}
function validStrategy(p){
 const strategy=p.strategy||'roundRobin';
 if(!['roundRobin','random','leastPing','leastLoad','activeBackup'].includes(strategy))return false;
 if(p.primary&&!p.providers.includes(p.primary))return false;
 if(p.probeInterval&&(!Number.isInteger(p.probeInterval)||p.probeInterval<10||p.probeInterval>120))return false;
 if(p.probeTimeout&&(!Number.isInteger(p.probeTimeout)||p.probeTimeout<1||p.probeTimeout>15))return false;
 if(p.maxRTT&&(!Number.isInteger(p.maxRTT)||p.maxRTT<100||p.maxRTT>10000))return false;
 if(p.tolerance&&(typeof p.tolerance!=='number'||p.tolerance<0.05||p.tolerance>0.95))return false;
 return true;
}
function valid(){
 if(!validRouter())return note('Check the deployed router parameters in Settings.',true);
 if(!paths().length||!validPaths(paths()))return note('Check provider addresses and interfaces.',true);
 if(cfg.directProvider&&!paths().some(p=>p.id===cfg.directProvider))return note('Choose a provider for Direct traffic.',true);
 if(!cfg.profiles.length||cfg.profiles.some(p=>!validBindings(p)||!validStrategy(p)||!p.name||!p.address||!p.port||!hosted&&!p.secret&&!['socks','http'].includes(p.proto)))return note('Complete each profile and choose its providers.',true);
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
 cfg={...data.settings,providers:data.settings.providers||[],profiles:data.settings.profiles||[],policies:data.settings.policies||[],listeners:data.settings.listeners||[],router:fillRouter(data.settings.router)};
 baseline=structuredClone(cfg);
 savedPaths=JSON.stringify(paths());
 if(!revisionLoaded)recoverPaths();revisionLoaded=true;rememberPaths();
 displayStatus(data);
 $('restore').disabled=!data.backup;
 $('restart').disabled=!cfg.listeners.length;
 $('rollback').hidden=!data.backup;
 clearTests();explained=null;explainHosts={};$('explanation').textContent='';closeProfileEditor();closeListenerEditor();$('providerEditor').hidden=true;pathEdit=null;render();
}
async function change(action){
 if(busy||action==='apply'&&!valid())return;
 busy=true;$('apply').disabled=true;note('Checking the configuration and starting Xray…');
 try{
  const result=await fetch('/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-RouterOS2Ray':'1'},body:JSON.stringify({revision,settings:action==='apply'?cfg:{}})});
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
 const beforeDirect=baseline.providers.find(p=>p.id===baseline.directProvider)||baseline.providers[0];
 const afterDirect=directProvider();
 if((beforeDirect?.id||'')!==(afterDirect?.id||''))lines.push('Direct provider '+(beforeDirect?.name||'none')+' → '+(afterDirect?.name||'none'));
 if(JSON.stringify(fillRouter(cfg.router))!==JSON.stringify(fillRouter(baseline.router)))lines.push('Changed deployed router parameters. Review the RouterOS commands before applying.');
 return lines;
}
function exportSetup(){
 if(!valid())return;
 const a=document.createElement('a');a.download='routeros2ray.json';a.href=URL.createObjectURL(new Blob([JSON.stringify({routeros2ray:settingsVersion,settings:cfg},null,2)],{type:'application/json'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
 note('Setup exported. Keep this private file. Restore it later from Settings, or import it in the router UI and choose Apply & restart.');
}
$('apply').onclick=()=>{
 if(!valid())return;
 if(!hosted)return exportSetup();
 $('diff').innerHTML=describeChanges().map(line=>'<p>'+esc(line)+'</p>').join('')||'<p>Restart with the current settings.</p>';
 $('review').showModal();
};
$('exportSetup').onclick=()=>exportSetup();
$('restoreSetup').onclick=()=>$('setupFile').click();
$('setupFile').onchange=async()=>{
 const file=$('setupFile').files[0];
 $('setupFile').value='';
 if(!file)return;
 if(file.size>1048576)return note('Choose a file under 1 MiB.',true);
 if(!await confirmAction('Restore this setup file?','This replaces the current draft with the file contents. Unsaved changes in this tab will be lost.','Restore setup'))return;
 try{
  const result=importData(await file.text());
  explained=null;explainHosts={};$('explanation').textContent='';closeListenerEditor();render();note(result);
 }catch{note('Cannot restore that file. Choose a RouterOS2Ray setup export.',true)}
};
$('cancelReview').onclick=()=>$('review').close();
$('commit').onclick=()=>{$('review').close();change('apply')};
$('discard').onclick=()=>{clearTests();explained=null;explainHosts={};$('explanation').textContent='';cfg=structuredClone(baseline);rememberPaths();closeProfileEditor();closeListenerEditor();$('providerEditor').hidden=true;pathEdit=null;render();note('Draft discarded.')};
$('restore').onclick=async()=>{
 if(!await confirmAction('Restore the previous backup?','This replaces the running setup with the last saved backup.','Restore backup'))return;
 change('restore');
};
$('restart').onclick=()=>change('restart');
$('rollback').onclick=async()=>{
 if(!await confirmAction('Restore the previous setup?','This replaces the running setup with the last saved backup.','Restore previous setup'))return;
 $('results').close();change('restore');
};
$('closeTest').onclick=()=>$('results').close();
function clearTests(){
 measurements=[];testedProfile='';directSpeeds={};profileSpeeds={};displayHealth();
}
function routeLabel(id){
 const profile=profileBy(testedProfile);
 const row=measurements.find(x=>x.provider===id);
 if(!profile||!row)return 'Not tested';
 return profile.name+' · '+latency(id);
}
function speedShort(row){
 if(row.stage!=='OK')return row.stage;
 return row.mbps.toFixed(1)+' Mbit/s';
}
function directSpeedLabel(id){
 const row=directSpeeds[id];
 return row?speedShort(row):'Not tested';
}
function profileSpeedLabels(id){
 const lines=[];
 for(const profile of cfg.profiles){
  const row=(profileSpeeds[profile.id]||[]).find(x=>x.provider===id);
  if(row)lines.push(profile.name+' · '+speedShort(row));
 }
 return lines.length?lines:['Not tested'];
}
function useWorkingProvider(id){
 const p=profileBy(testedProfile);
 if(!p?.providers.includes(id)||!measurements.some(r=>r.provider===id&&r.stage==='OK'))return false;
 p.providers=[id];
 delete p.strategy;delete p.primary;delete p.skipFailed;delete p.probeInterval;delete p.probeTimeout;delete p.maxRTT;delete p.tolerance;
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
 $('resultsTitle').textContent='Path tests';
 $('testRows').textContent='Testing '+p.name+' through '+providerLabel(p)+'…';
 $('results').showModal();
 try{
  const result=await fetch('/test',{method:'POST',headers:{'Content-Type':'application/json','X-RouterOS2Ray':'1'},body:JSON.stringify({revision,settings:cfg,profile:id})});
  if(!result.ok)throw Error(await result.text());
  const results=await result.json();
  if(p!==profileBy(id))return;
  measurements=results;testedAt=Date.now();testedProfile=id;
  $('testRows').innerHTML='<p>Profile '+esc(p.name)+' · HTTPS test</p>'+measurements.map(r=>'<p>'+esc(p.name)+' · '+esc(providerName(r.provider))+' · '+esc(latency(r.provider))+' · '+new Date(r.time).toLocaleTimeString()+(p.providers.length>1&&r.stage==='OK'?' <button data-use="'+esc(r.provider)+'">Use only this provider</button>':'')+'</p>').join('');
  displayHealth();renderTopology();
 }catch(e){$('testRows').textContent=e.message}
 finally{busyTest=false}
}
function speedText(r){
 if(r.stage!=='OK')return r.stage;
 const threads=r.threads?r.threads+' connections · ':'';
 return r.mbps.toFixed(1)+' Mbit/s · '+threads+(r.bytes/1048576).toFixed(1)+' MiB in '+(r.ms/1000).toFixed(1)+' s';
}
async function runSpeed(title,body,label){
 if(!hosted||busyTest)return;
 busyTest=true;
 $('resultsTitle').textContent='Speed test';
 $('testRows').textContent=label;
 $('results').showModal();
 try{
  const result=await fetch('/speed',{method:'POST',headers:{'Content-Type':'application/json','X-RouterOS2Ray':'1'},body:JSON.stringify({revision,settings:cfg,...body})});
  if(!result.ok)throw Error(await result.text());
  const data=await result.json();
  const rows=Array.isArray(data)?data:[data];
  if(body.profile)profileSpeeds[body.profile]=rows;
  else if(body.provider)directSpeeds[body.provider]=rows[0];
  renderTopology();
  $('testRows').innerHTML='<p>'+esc(title)+' · download from speed.cloudflare.com with several connections. The first 2 seconds are ignored, then speed is total bytes divided by time. This test does not change routing.</p>'+rows.map(r=>'<p>'+esc(r.provider?providerName(r.provider):title)+' · '+esc(speedText(r))+'</p>').join('');
 }catch(e){$('testRows').textContent=e.message}
 finally{busyTest=false}
}
function speedProfile(id){
 const p=profileBy(id);
 if(!p||!validBindings(p))return note('Select providers for this profile.',true);
 runSpeed(p.name,{profile:id},'Measuring download speed through '+p.name+'…');
}
function speedProvider(id){
 const p=paths().find(x=>x.id===id);
 if(!p)return note('Choose a provider.',true);
 runSpeed(p.name+' · raw speed',{provider:id},'Measuring raw download speed on '+p.name+'…');
}
document.addEventListener('click',e=>{
 if(e.target.dataset.test)testPaths(e.target.dataset.test);
 if(e.target.dataset.speedProfile)speedProfile(e.target.dataset.speedProfile);
 if(e.target.dataset.speedProvider)speedProvider(e.target.dataset.speedProvider);
});
function destinationField(index){
 return document.querySelector('#listenerList [data-destination="'+index+'"]');
}
function destinationValue(index){
 const field=destinationField(index);
 if(field&&typeof field.value==='string')return field.value;
 return explainHosts[index]||'';
}
function showExplained(index,result,text){
 explained={index,profile:result.profile||'',direct:!!result.direct,blocked:!!result.blocked};
 selected=index;
 $('explanation').textContent=text;
 render();
 $('topology').scrollIntoView?.({behavior:'smooth',block:'nearest'});
}
async function explainRoute(index=selected){
 const p=policyBy(cfg.listeners[index]?.policy),host=destinationValue(index).trim().toLowerCase();
 explainHosts[index]=destinationValue(index);
 const display=text=>{explained=null;$('explanation').textContent=text;renderTopology()};
 if(!cfg.listeners[index])return display('Choose a listener first.');
 if(!p)return display('Choose a policy first.');
 const ip=/^[0-9.]+$/.test(host);
 if(!validRoute({match:host,kind:ip?'ip':'domain',target:'direct'},cfg.profiles)||/[,\s/*]/.test(host))return display('Enter one domain or IPv4 address.');
 if(hosted){
  const port=cfg.listeners[index].port;
  display('Checking Xray rules…');
  try{
   const res=await fetch('/explain',{method:'POST',headers:{'Content-Type':'application/json','X-RouterOS2Ray':'1'},body:JSON.stringify({revision,settings:cfg,port,destination:host})});
   if(!res.ok)throw Error(await res.text());
   const result=await res.json();
   if(destinationValue(index).trim().toLowerCase()!==host)return;
   const target=profileBy(result.profile);
   const path=result.blocked?'Blocked':result.direct?'Direct → '+directProvider()?.name:target?.name+' → '+providerLabel(target);
   showExplained(index,result,result.rule+' → '+path);
  }catch(e){if(destinationValue(index).trim().toLowerCase()===host)display(e.message)}
  return;
 }
 const number=s=>s.split('.').reduce((n,x)=>n*256+Number(x),0);
 const routeIndex=(p.routes||[]).findIndex(r=>r.kind===(ip?'ip':'domain')&&r.match.toLowerCase().split(/[,\s]+/).some(term=>{
  if(!ip)return term.startsWith('*.')?host.endsWith(term.slice(1)):host===term;
  const [addr,bits=32]=term.split('/'),size=2**(32-bits);
  return Math.floor(number(host)/size)===Math.floor(number(addr)/size);
 }));
 const rule=p.routes?.[routeIndex];
 const target=rule?routeProfile(rule.target):profileBy(p.profile);
 const direct=rule?.target==='direct'||!rule&&(host==='8.8.8.8'||/^(10\.|192\.168\.|127\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)||cfg.iran&&host.endsWith('.ir'));
 if(direct)return showExplained(index,{direct:true},(rule?'Rule '+(routeIndex+1):'Shared Direct rule')+' → Direct → '+directProvider()?.name);
 showExplained(index,{profile:target?.id||p.profile},(rule?'Rule '+(routeIndex+1):'Default profile')+' → '+(target?.name||'Choose profile')+' → '+providerLabel(target)+(rule?'':' · DNS and geo rules may change this route.'));
}
function copyText(text){
 if(navigator.clipboard?.writeText)return navigator.clipboard.writeText(text).then(()=>note('Copied.')).catch(()=>note('Select and copy the address manually.'));
 const field=document.createElement('textarea');field.value=text;document.body.append(field);field.select();const copied=document.execCommand('copy');field.remove();note(copied?'Copied.':'Select and copy the address manually.');
}
function renderGuide(){
 const r=router();
 const checks=['/ip/address/print detail where interface="'+r.containerBridge+'"','/ip/firewall/filter/print detail where jump-target=routeros2ray-forward','/ip/firewall/filter/print detail where comment="RouterOS2Ray drop other container forwarding"','/interface/veth/print detail where name="'+r.veth+'"','/routing/rule/print detail where interface="'+r.containerBridge+'"','/ip/firewall/filter/print detail where chain=routeros2ray-forward','/ip/firewall/nat/print detail where comment~"RouterOS2Ray"'];
 const block=(title,text)=>'<details open><summary>'+esc(title)+'</summary><pre class="cmdBlock" data-raw="'+esc(text)+'">'+highlightPlan(text)+'</pre></details>';
 $('routerGuide').innerHTML='<p>These commands use the deployed parameters from Settings. Back up the router. Use WinBox Safe Mode. Check the bridge, container addresses and firewall first.</p><pre>'+esc(checks.join('\n'))+'</pre>'+block('Install commands',installCommands())+block('Run commands',runCommands())+block('Configure rules commands',rulesCommands())+'<p>Keep '+esc(r.editorIP)+'/'+esc(prefixLen())+' for the editor and listeners. Check that the RouterOS2Ray firewall jumps precede FastTrack and that the LAN routing rule appears once. Configure rules is the most critical phase. If the drop rule is missing or the LAN rule is duplicated, restore the shared chain before provider commands.</p>'+paths().map(p=>'<details><summary>'+esc(p.name)+' · '+sourceIP(p)+' → '+esc(p.gateway)+'</summary><pre class="cmdBlock">'+highlightPlan(routerPlan(p,paths()))+'</pre></details>').join('')+'<h2>LAN clients</h2>'+cfg.listeners.map(l=>{
  const policy=policyBy(l.policy),profile=profileBy(policy?.profile);
  const check='/ip/firewall/nat/print detail where chain=dstnat and dst-address='+r.lanAddress+' and to-addresses='+r.editorIP;
  return '<p>'+esc(l.name)+' · '+esc(l.protocol)+' · '+esc(r.lanAddress)+':'+esc(l.port)+' → '+esc(policy?.name||'Choose policy')+' → '+esc(profile?.name||'Choose profile')+' → '+esc(providerLabel(profile))+'</p><pre>'+esc(check)+'</pre>';
 }).join('')+'<p>Verify the matching TCP and UDP port forwarding to '+esc(r.editorIP)+'. Test each path before committing Safe Mode.</p>';
}
bindRouterForm();
render();
if(hosted){
 $('apply').hidden=false;$('control').hidden=false;
 $('apply').disabled=true;refresh().then(()=>$('apply').disabled=false).catch(e=>note(e.message,true));
 setInterval(poll,10000);
 document.addEventListener('visibilitychange',poll);
}else $('apply').hidden=true;
