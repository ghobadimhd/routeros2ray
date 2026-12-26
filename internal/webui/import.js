function base64(s){const raw=atob(s.replaceAll('-','+').replaceAll('_','/').replace(/\s/g,''));return new TextDecoder().decode(Uint8Array.from(raw,x=>x.charCodeAt(0)))}
function fromLink(raw){
 const type=raw.split(':')[0].toLowerCase();
 if(type==='vmess'){
  const v=JSON.parse(base64(raw.slice(8)));
  if(Number(v.aid||0)!==0||v.type&&v.type!=='none')throw Error();
  return {name:v.ps,proto:type,address:v.add,port:+v.port,secret:v.id,method:v.scy||'auto',transport:v.net,security:v.tls,sni:v.sni,host:v.host,path:v.path,fingerprint:v.fp};
 }
 if(!['vless','trojan','ss','socks','socks5','http','https','hy2','hysteria2'].includes(type))throw Error();
 if(['socks','socks5','http','https','hy2','hysteria2'].includes(type)){
  const hy=type==='hy2'||type==='hysteria2',http=['http','https'].includes(type);
  let link=raw;
  if(type==='socks'&&!raw.includes('@')){
   const [body,tag]=raw.slice(8).split('#');
   if(!body.includes(':'))link='socks://'+base64(body)+(tag?'#'+tag:'');
  }
  const u=new URL(link),q=u.searchParams;
  if(q.get('obfs')||q.get('insecure')==='1'||q.get('allowInsecure')==='1')throw Error();
  let user=decodeURIComponent(u.username),pass=decodeURIComponent(u.password);
  if(!hy&&user&&!pass){const auth=base64(user);const split=auth.indexOf(':');if(split<1)throw Error();user=auth.slice(0,split);pass=auth.slice(split+1)}
  return {proto:hy?'hysteria':http?'http':'socks',address:u.hostname,port:+u.port||(type==='https'||hy?443:type==='http'?80:1080),name:decodeURIComponent(u.hash.slice(1)),username:hy?'':user,secret:hy?user+(pass?':'+pass:''):pass,transport:hy?'hysteria':'tcp',security:hy||type==='https'||q.get('security')==='tls'?'tls':'none',sni:q.get('sni')};
 }
 let source=raw;
 if(type==='ss'){
  const parts=raw.slice(5).split('#'),body=parts[0];
  const decoded=body.includes('@')?body:base64(body);
  const pos=decoded.lastIndexOf('@');if(pos<0)throw Error();
  let auth=decodeURIComponent(decoded.slice(0,pos));if(!auth.includes(':'))auth=base64(auth);
  const colon=auth.indexOf(':');if(colon<1)throw Error();
  const server=new URL('ss://'+decoded.slice(pos+1));
  if(server.searchParams.has('plugin'))throw Error();
  return {proto:'shadowsocks',name:decodeURIComponent(parts[1]||''),address:server.hostname,port:+server.port,method:auth.slice(0,colon),secret:auth.slice(colon+1),transport:'tcp',security:'none'};
 }
 const u=new URL(source),q=u.searchParams;
 if(q.get('headerType')&&q.get('headerType')!=='none'||q.get('encryption')&&q.get('encryption')!=='none')throw Error();
 return {proto:type,name:decodeURIComponent(u.hash.slice(1)),address:u.hostname,port:+u.port,secret:decodeURIComponent(u.username),transport:q.get('type')||'tcp',security:q.get('security')||(type==='trojan'?'tls':'none'),sni:q.get('sni'),host:q.get('host')||q.get('authority'),path:q.get('path')||q.get('serviceName'),flow:q.get('flow'),fingerprint:q.get('fp'),publicKey:q.get('pbk'),shortId:q.get('sid')};
}
function fromXray(o){
 const s=o.settings.vnext?.[0]||o.settings.servers?.[0]||o.settings,u=s.users?.[0]||s,stream=o.streamSettings||{};
 if(o.proxySettings||Number(u?.alterId||0)!==0||stream.tcpSettings?.header?.type==='http')throw Error();
 return {proto:o.protocol,name:o.tag,address:s.address,port:s.port,username:u?.user,secret:u?.id||u?.pass||s.password||stream.hysteriaSettings?.auth,method:u?.security||s.method,transport:stream.network||'tcp',security:stream.security||'none',host:stream.wsSettings?.host||stream.wsSettings?.headers?.Host||stream.grpcSettings?.authority||stream.xhttpSettings?.host||stream.httpupgradeSettings?.host,path:stream.wsSettings?.path||stream.grpcSettings?.serviceName||stream.xhttpSettings?.path||stream.httpupgradeSettings?.path,sni:stream.tlsSettings?.serverName||stream.realitySettings?.serverName,fingerprint:stream.tlsSettings?.fingerprint||stream.realitySettings?.fingerprint,publicKey:stream.realitySettings?.password||stream.realitySettings?.publicKey,shortId:stream.realitySettings?.shortId,flow:u?.flow};
}
function normalize(p){
 p.id=uid();p.name=String(p.name||p.address||'Profile').slice(0,80);p.transport=p.transport==='raw'?'tcp':p.transport||'tcp';
 p.security=p.security||'none';p.port=Number(p.port);p.path=p.path||(['ws','xhttp','httpupgrade'].includes(p.transport)?'/':'');
 if(!protocols.some(([v])=>v===p.proto)||!['ws','tcp','grpc','hysteria','xhttp','httpupgrade'].includes(p.transport)||!['tls','none','reality'].includes(p.security)||!p.address||(!p.secret&&!['socks','http'].includes(p.proto))||!Number.isInteger(p.port)||p.port<1||p.port>65535||p.proto==='vless'&&p.security==='none')throw Error();
 for(const k of Object.keys(p))if(p[k]==null)delete p[k];
 return p;
}
function upgradeSetup(setup){
 const {profiles,providers}=setup, originals=profiles.slice(),bindings=new Map();
 function bind(id,provider){
  const key=id+':'+provider;
  if(bindings.has(key))return bindings.get(key);
  let p=originals.find(x=>x.id===id);
  if(!p)throw Error();
  if(p.providers){p={...p,id:uid(),name:p.name+' · '+provider};profiles.push(p)}
  p.providers=provider==='all'||provider==='both'?providers.map(x=>x.id):[provider];
  bindings.set(key,p.id);return p.id;
 }
 setup.policies=[];
 setup.listeners=setup.listeners.map(l=>{
  const policy={id:uid(),name:l.name,profile:bind(l.profile,l.provider),routes:(l.routes||[]).map(r=>r.target==='direct'?r:{...r,target:'profile:'+bind(r.target.slice(8),l.provider)})};
  setup.policies.push(policy);
  return {name:l.name,port:l.port,protocol:l.protocol,policy:policy.id};
 });
 for(const p of profiles)p.providers??=providers.map(x=>x.id);
}
function importData(raw){
 let data=null;
 if(raw.startsWith('{')||raw.startsWith('['))data=JSON.parse(raw);
 else if(!raw.includes('://'))raw=base64(raw);
 const setupVersion=data?.routeros2ray??data?.studio;
 if([2,3,4,settingsVersion].includes(setupVersion)){
  const settings=data.settings;
  if(!Array.isArray(settings?.profiles)||!Array.isArray(settings.listeners)||!settings.listeners.length||settings.profiles.length>320||settings.listeners.length>16)throw Error();
  const migrated=setupVersion===2;
  if(!migrated&&(settings.version!==setupVersion||!Array.isArray(settings.providers)))throw Error();
  let providers=settings.providers||[];
  if(!Array.isArray(providers))throw Error();
  if(migrated){
   const disabled=settings.disabledDefaults||[];
   if(!Array.isArray(disabled)||!disabled.every(id=>['7','9'].includes(id)))throw Error();
   // Only old exports can supply these formerly implicit records.
   providers=[...[{id:'9',name:'LTE 9',gateway:'192.168.9.1',interface:'ether4',wan:'192.168.9.2'},
    {id:'7',name:'LTE 7',gateway:'192.168.7.1',interface:'ether2',wan:'192.168.7.2'}].filter(p=>!disabled.includes(p.id)),...providers];
  }
  const setup={...settings,providers};
  if(setupVersion!==settingsVersion)upgradeSetup(setup);
  const {profiles,policies,listeners}=setup;
  if(!providers.length||!validPaths(providers)||!profiles.every(p=>(p.secret||['socks','http'].includes(p.proto))&&/^[a-zA-Z0-9_-]{1,48}$/.test(p.id)&&validBindings(p,providers)&&validStrategy(p))||!Array.isArray(policies)||policies.length>64||new Set(policies.map(p=>p.id)).size!==policies.length||new Set(profiles.map(p=>p.id)).size!==profiles.length||!policies.every(p=>typeof p.name==='string'&&/^[a-zA-Z0-9_-]{1,48}$/.test(p.id)&&profiles.some(x=>x.id===p.profile)&&validListenerRoutes(p,profiles))||!listeners.every(l=>typeof l.name==='string'&&Number.isInteger(l.port)&&l.port>=2080&&l.port<=2095&&policies.some(p=>p.id===l.policy)&&['socks','mixed','http'].includes(l.protocol)))throw Error();
  if(settings.directProvider&&!providers.some(p=>p.id===settings.directProvider))throw Error();
  clearTests();selected=0;cfg={version:settingsVersion,providers,listeners,profiles,policies,directProvider:settings.directProvider||'',router:fillRouter(settings.router),...Object.fromEntries(flags.map(f=>[f,!!settings[f]]))};
  $('trace').value='';return 'Setup imported. Review each listener before applying.'+(migrated?' Old LTE pair selections now balance across all providers.':'');
 }
 const singleIn=data?.protocol&&['socks','http','mixed'].includes(data.protocol);
 const inbounds=singleIn?[data]:data?.inbounds||(Array.isArray(data)&&data.every(x=>['socks','http','mixed'].includes(x.protocol))?data:[]);
 const list=data?.outbounds||(data?.protocol&&!singleIn?[data]:null)||(Array.isArray(data)&&!inbounds.length?data:null)||(data?[]:raw.split(/\s+/).filter(Boolean));
 const convert=data?fromXray:fromLink;
 let skipped=0,added=0;const aliases=new Map();
 for(const v of list){
  if(data&&v.protocol&&['freedom','blackhole','dns'].includes(v.protocol))continue;
  try{
   const p=normalize(convert(v));
   const previous=cfg.profiles.find(x=>fields.every(k=>k==='name'||(x[k]??'')===(p[k]??'')));
   if(!previous){addProfile(p);added++}
   if(v.tag)aliases.set(v.tag,previous?.id||p.id);
  }catch{skipped++}
 }
 let imported=0;
 for(const i of inbounds){
  if(!['socks','mixed','http'].includes(i.protocol)||!Number.isInteger(Number(i.port))||i.port<2080||i.port>2095||i.settings?.auth==='password'||i.settings?.accounts?.length){skipped++;continue}
  const route=data.routing?.rules?.find(r=>r.inboundTag?.includes(i.tag)&&r.outboundTag);
  const profile=aliases.get(route?.outboundTag)||(cfg.profiles.length===1?cfg.profiles[0].id:'');
  const l={name:i.tag||'LAN '+i.port,port:Number(i.port),protocol:i.protocol,policy:''};
  if(!cfg.listeners.some(x=>x.port===l.port)&&cfg.listeners.length<16){if(profile){l.policy=uid();cfg.policies.push({id:l.policy,name:l.name,profile,routes:[]})}cfg.listeners.push(l)}
  else {skipped++;continue}
  imported++;
 }
 if(!added&&!imported)throw Error();
 return 'Imported '+added+' profiles and '+imported+' listeners.'+(skipped?' Skipped '+skipped+' unsupported or conflicting entries.':'')+' Check provider assignments.';
}
$('load').onclick=()=>{try{const result=importData($('paste').value.trim());$('modal').close();render();note(result)}catch{note('No new supported profiles found. Check the link, JSON, or transport.',true,'errImport')}};
