const defaultRouter=()=>({lanBridge:'bridge',lanCIDR:'192.168.88.0/24',lanAddress:'192.168.88.1',adminIP:'192.168.88.102',containerBridge:'br-routeros2ray',veth:'veth-routeros2ray',containerCIDR:'172.31.208.0/29',containerGateway:'172.31.208.1',editorIP:'172.31.208.2',disk:'usb1-part1',rootDir:'usb1-part1/routeros2ray-root',configDir:'usb1-part1/routeros2ray-config',image:'usb1-part1/routeros2ray.tar',container:'routeros2ray',mountList:'ROUTEROS2RAY',memory:268435456,uiPort:8090,listenFrom:2080,listenTo:2095});
const routerFields=['lanBridge','lanCIDR','lanAddress','adminIP','containerBridge','veth','containerCIDR','containerGateway','editorIP','disk','rootDir','configDir','image','container','mountList','memory','uiPort','listenFrom','listenTo'];
function ipv4Number(value){
 const parts=String(value||'').split('.');
 if(parts.length!==4||parts.some(x=>!/^(0|[1-9]\d{0,2})$/.test(x)||+x>255))return null;
 return parts.reduce((n,x)=>n*256+Number(x),0);
}
function parseCIDR(value){
 const [ip,bits]=String(value||'').split('/');
 const n=ipv4Number(ip),size=+bits;
 if(n==null||!Number.isInteger(size)||size<24||size>30)return null;
 const mask=size===0?0:(0xffffffff<<(32-size))>>>0;
 return {base:n&mask,size,mask};
}
function hostList(cidr){
 const net=parseCIDR(cidr);
 if(!net)return [];
 const count=2**(32-net.size),out=[];
 for(let i=1;i<count-1;i++){
  const n=net.base+i;
  out.push([n>>>24,(n>>>16)&255,(n>>>8)&255,n&255].join('.'));
 }
 return out;
}
function fillRouter(value){
 const r={...defaultRouter(),...(value||{})};
 if(!value?.containerGateway)r.containerGateway=hostList(r.containerCIDR)[0]||r.containerGateway;
 if(!value?.editorIP)r.editorIP=hostList(r.containerCIDR)[1]||r.editorIP;
 if(!value?.rootDir)r.rootDir=r.disk+'/routeros2ray-root';
 delete r.layerDir;
 if(!value?.configDir)r.configDir=r.disk+'/routeros2ray-config';
 if(!value?.image)r.image=r.disk+'/routeros2ray.tar';
 r.memory=+r.memory||defaultRouter().memory;
 r.uiPort=+r.uiPort||defaultRouter().uiPort;
 r.listenFrom=+r.listenFrom||defaultRouter().listenFrom;
 r.listenTo=+r.listenTo||defaultRouter().listenTo;
 return r;
}
function router(){return fillRouter(cfg.router)}
function prefixLen(){return parseCIDR(router().containerCIDR)?.size||29}
function sourcePool(){
 const r=router();
 return hostList(r.containerCIDR).filter(ip=>ip!==r.containerGateway);
}
function inCIDR(ip,cidr){
 const n=ipv4Number(ip),net=parseCIDR(cidr);
 return n!=null&&net&&(n&net.mask)===net.base;
}
function validRouter(r=router()){
 const hosts=hostList(r.containerCIDR),lan=hostList(r.lanCIDR);
 return !!(parseCIDR(r.lanCIDR)&&parseCIDR(r.containerCIDR)&&!inCIDR(r.lanAddress,r.containerCIDR)&&lan.includes(r.lanAddress)&&lan.includes(r.adminIP)&&hosts.includes(r.containerGateway)&&hosts.includes(r.editorIP)&&r.containerGateway!==r.editorIP&&sourcePool().includes(r.editorIP)&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,30}$/.test(r.lanBridge)&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,30}$/.test(r.containerBridge)&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,30}$/.test(r.veth)&&r.lanBridge!==r.containerBridge&&r.containerBridge!==r.veth&&r.listenFrom<=r.listenTo);
}
function fillRouterForm(){
 const r=router();
 for(const key of routerFields){const el=$('router-'+key);if(el)el.value=r[key]}
 const hint=$('provider-source-hint');
 if(hint)hint.textContent='Type a free address from '+sourcePool()[0]+' to '+sourcePool().at(-1)+'. Keep '+r.editorIP+' on '+r.veth+'. If you change it, follow the RouterOS commands before applying.';
 const source=$('provider-source');
 if(source)source.placeholder=sourcePool()[2]||sourcePool()[0]||'';
}
function readRouterForm(){
 const next={};
 for(const key of routerFields){
  const el=$('router-'+key);
  if(!el)continue;
  next[key]=['memory','uiPort','listenFrom','listenTo'].includes(key)?Number(el.value):el.value.trim();
 }
 cfg.router=fillRouter(next);
}
function addIfMissing(menu,where,add){
 return ':if ([:len ['+menu+'/find where '+where+']] = 0) do={ '+add+' }';
}
function keepOne(menu,where){
 return ':while ([:len ['+menu+'/find where '+where+']] > 1) do={ '+menu+'/remove [:pick ['+menu+'/find where '+where+'] 1] }';
}
function ensure(menu,where,add,setFields){
 return keepOne(menu,where)+'; :if ([:len ['+menu+'/find where '+where+']] = 0) do={ '+add+' } else={ '+menu+'/set ['+menu+'/find where '+where+'] '+setFields+' }';
}
function installCommands(){
 const r=router();
 return [
  '# Install phase: create directories. Copy the image with the deploy script or WinBox.',
  '/file/print where name="'+r.disk+'"',
  addIfMissing('/file','name="'+r.configDir+'"','/file/add name="'+r.configDir+'" type=directory'),
  '# Upload the local image to '+r.image+' if it is missing.',
  '/file/print detail where name="'+r.image+'"'
 ].join('\n');
}
function runCommands(){
 const r=router(),bits=prefixLen(),editor=r.editorIP+'/'+bits;
 return [
  '# Run phase: create or reuse the private bridge, VETH and container, then start it if needed.',
  addIfMissing('/interface/bridge','name="'+r.containerBridge+'"','/interface/bridge/add name="'+r.containerBridge+'" protocol-mode=none comment="RouterOS2Ray private container bridge"'),
  addIfMissing('/interface/veth','name="'+r.veth+'"','/interface/veth/add name="'+r.veth+'" address='+editor+' gateway='+r.containerGateway+' dhcp=no'),
  ':do { :local have [/interface/veth/get [find where name="'+r.veth+'"] address]; :if ([:typeof $have] = "nothing") do={ :set have "" }; :if ([:find $have "'+editor+'"] = nil) do={ :if ($have = "") do={ /interface/veth/set [find where name="'+r.veth+'"] address='+editor+' gateway='+r.containerGateway+' } else={ /interface/veth/set [find where name="'+r.veth+'"] address=($have . ",'+editor+'") gateway='+r.containerGateway+' } } }',
  addIfMissing('/interface/bridge/port','bridge="'+r.containerBridge+'" and interface="'+r.veth+'"','/interface/bridge/port/add bridge="'+r.containerBridge+'" interface="'+r.veth+'" comment="RouterOS2Ray container port"'),
  ensure('/ip/address','interface="'+r.containerBridge+'" and comment="RouterOS2Ray container gateway"','/ip/address/add address='+r.containerGateway+'/'+bits+' interface="'+r.containerBridge+'" comment="RouterOS2Ray container gateway"','address='+r.containerGateway+'/'+bits+' interface="'+r.containerBridge+'"'),
  ensure('/container/mounts','list="'+r.mountList+'"','/container/mounts/add list="'+r.mountList+'" src="'+r.configDir+'" dst=/config mode=rw','src="'+r.configDir+'" dst=/config'),
  ensure('/container/envs','list="'+r.mountList+'ENV" and key="ROUTEROS2RAY_BIND"','/container/envs/add list="'+r.mountList+'ENV" key=ROUTEROS2RAY_BIND value='+r.editorIP,'value='+r.editorIP),
  ensure('/container/envs','list="'+r.mountList+'ENV" and key="ROUTEROS2RAY_LISTEN"','/container/envs/add list="'+r.mountList+'ENV" key=ROUTEROS2RAY_LISTEN value='+r.editorIP+':'+r.uiPort,'value='+r.editorIP+':'+r.uiPort),
  ':if (([:len [/container/find where name="'+r.container+'"]] = 0) and ([:len [/file/find where name="'+r.rootDir+'"]] > 0)) do={ /file/remove [find where name="'+r.rootDir+'"] }',
  addIfMissing('/container','name="'+r.container+'"','/container/add name="'+r.container+'" file="'+r.image+'" interface="'+r.veth+'" root-dir="'+r.rootDir+'" mountlists="'+r.mountList+'" envlists="'+r.mountList+'ENV" memory-max='+r.memory+' start-on-boot=no logging=yes'),
  '/container/set [find where name="'+r.container+'"] interface="'+r.veth+'" mountlists="'+r.mountList+'" envlists="'+r.mountList+'ENV" memory-max='+r.memory+' logging=yes',
  '/container/print detail where name="'+r.container+'"',
  ':if ([:len [/container/find where name="'+r.container+'"]] = 0) do={ :error "Container was not created" }',
  '# Wait until image extraction finishes before starting.',
  ':delay 2s',
  ':local waited 0',
  ':while ($waited < 90) do={ :local status [/container/get [find where name="'+r.container+'"] status]; :if (([:typeof $status] != "nothing") and (([:find $status "extract"] != nil) or ([:find $status "download"] != nil))) do={ :delay 2s; :set waited ($waited + 1) } else={ :set waited 90 } }',
  ':if ([:len [/container/find where name="'+r.container+'" and running]] = 0) do={ /container/start [find where name="'+r.container+'"] }',
  '# If the log says the layer is missing, extract the image again, wait until stopped, then start.',
  '# /container/repull [find where name="'+r.container+'"] file="'+r.image+'"',
  '/container/print detail where name="'+r.container+'"'
 ].join('\n');
}
function rulesCommands(){
 const r=router(),ports=r.listenFrom+'-'+r.listenTo;
 const lanRule='interface="'+r.containerBridge+'" dst-address='+r.lanCIDR+' action=lookup-only-in-table table=main';
 return [
  '# Configure rules phase: this is the most critical step. Save a backup first.',
  ':if ([:len [/file/find where name="before-routeros2ray-rules.backup"]] > 0) do={ /file/remove [find where name="before-routeros2ray-rules.backup"] }',
  '/system/backup/save name=before-routeros2ray-rules dont-encrypt=yes',
  ':if ([:len [/ip/firewall/filter find where chain=forward and action=jump and jump-target=home-input]] != 1) do={ :error "Expected one home-input forward jump" }',
  ':if ([:len [/ip/firewall/nat find where chain=srcnat and action=masquerade and comment="defconf: masquerade"]] != 1) do={ :error "Expected one existing masquerade rule" }',
  ensure('/routing/rule','comment="RouterOS2Ray replies and direct traffic to LAN"','/routing/rule/add '+lanRule+' comment="RouterOS2Ray replies and direct traffic to LAN"',lanRule+' disabled=no'),
  ensure('/ip/firewall/filter','comment="RouterOS2Ray drop invalid"','/ip/firewall/filter/add chain=routeros2ray-forward action=drop connection-state=invalid comment="RouterOS2Ray drop invalid"','chain=routeros2ray-forward action=drop connection-state=invalid disabled=no'),
  ensure('/ip/firewall/filter','comment="RouterOS2Ray established before FastTrack"','/ip/firewall/filter/add chain=routeros2ray-forward action=accept connection-state=established,related comment="RouterOS2Ray established before FastTrack"','chain=routeros2ray-forward action=accept connection-state=established,related disabled=no'),
  ensure('/ip/firewall/filter','comment="RouterOS2Ray direct LAN destinations"','/ip/firewall/filter/add chain=routeros2ray-forward action=accept in-interface="'+r.containerBridge+'" out-interface="'+r.lanBridge+'" src-address='+r.editorIP+' dst-address='+r.lanCIDR+' comment="RouterOS2Ray direct LAN destinations"','chain=routeros2ray-forward action=accept in-interface="'+r.containerBridge+'" out-interface="'+r.lanBridge+'" src-address='+r.editorIP+' dst-address='+r.lanCIDR+' disabled=no'),
  ensure('/ip/firewall/filter','comment="RouterOS2Ray drop other container forwarding"','/ip/firewall/filter/add chain=routeros2ray-forward action=drop comment="RouterOS2Ray drop other container forwarding"','chain=routeros2ray-forward action=drop disabled=no'),
  ensure('/ip/firewall/filter','comment="RouterOS2Ray jump from container"','/ip/firewall/filter/add chain=forward in-interface="'+r.containerBridge+'" action=jump jump-target=routeros2ray-forward place-before=[find where chain=forward and action=jump and jump-target=home-input] comment="RouterOS2Ray jump from container"','chain=forward in-interface="'+r.containerBridge+'" action=jump jump-target=routeros2ray-forward disabled=no'),
  ensure('/ip/firewall/filter','comment="RouterOS2Ray jump to container"','/ip/firewall/filter/add chain=forward out-interface="'+r.containerBridge+'" action=jump jump-target=routeros2ray-forward place-before=[find where chain=forward and action=jump and jump-target=home-input] comment="RouterOS2Ray jump to container"','chain=forward out-interface="'+r.containerBridge+'" action=jump jump-target=routeros2ray-forward disabled=no'),
  ensure('/ip/firewall/filter','comment="RouterOS2Ray block router access"','/ip/firewall/filter/add chain=input action=drop in-interface="'+r.containerBridge+'" place-before=[find where chain=input and action=jump and jump-target=home-input] comment="RouterOS2Ray block router access"','chain=input action=drop in-interface="'+r.containerBridge+'" disabled=no'),
  ensure('/ip/firewall/filter','comment="RouterOS2Ray UI admin"','/ip/firewall/filter/add chain=routeros2ray-forward action=accept in-interface="'+r.lanBridge+'" out-interface="'+r.containerBridge+'" src-address='+r.adminIP+' dst-address='+r.editorIP+' protocol=tcp dst-port='+r.uiPort+' connection-state=new,established place-before=[find where comment="RouterOS2Ray established before FastTrack"] comment="RouterOS2Ray UI admin"','chain=routeros2ray-forward action=accept in-interface="'+r.lanBridge+'" out-interface="'+r.containerBridge+'" src-address='+r.adminIP+' dst-address='+r.editorIP+' protocol=tcp dst-port='+r.uiPort+' connection-state=new,established disabled=no'),
  ensure('/ip/firewall/filter','comment="RouterOS2Ray UI deny"','/ip/firewall/filter/add chain=routeros2ray-forward action=drop in-interface="'+r.lanBridge+'" out-interface="'+r.containerBridge+'" dst-address='+r.editorIP+' protocol=tcp dst-port='+r.uiPort+' place-before=[find where comment="RouterOS2Ray established before FastTrack"] comment="RouterOS2Ray UI deny"','chain=routeros2ray-forward action=drop in-interface="'+r.lanBridge+'" out-interface="'+r.containerBridge+'" dst-address='+r.editorIP+' protocol=tcp dst-port='+r.uiPort+' disabled=no'),
  ensure('/ip/firewall/filter','comment="RouterOS2Ray TCP listeners"','/ip/firewall/filter/add chain=routeros2ray-forward action=accept in-interface="'+r.lanBridge+'" out-interface="'+r.containerBridge+'" src-address='+r.lanCIDR+' dst-address='+r.editorIP+' protocol=tcp dst-port='+ports+' connection-nat-state=dstnat place-before=[find where comment="RouterOS2Ray drop other container forwarding"] comment="RouterOS2Ray TCP listeners"','chain=routeros2ray-forward action=accept in-interface="'+r.lanBridge+'" out-interface="'+r.containerBridge+'" src-address='+r.lanCIDR+' dst-address='+r.editorIP+' protocol=tcp dst-port='+ports+' connection-nat-state=dstnat disabled=no'),
  ensure('/ip/firewall/filter','comment="RouterOS2Ray UDP listeners"','/ip/firewall/filter/add chain=routeros2ray-forward action=accept in-interface="'+r.lanBridge+'" out-interface="'+r.containerBridge+'" src-address='+r.lanCIDR+' dst-address='+r.editorIP+' protocol=udp dst-port='+ports+' connection-nat-state=dstnat place-before=[find where comment="RouterOS2Ray drop other container forwarding"] comment="RouterOS2Ray UDP listeners"','chain=routeros2ray-forward action=accept in-interface="'+r.lanBridge+'" out-interface="'+r.containerBridge+'" src-address='+r.lanCIDR+' dst-address='+r.editorIP+' protocol=udp dst-port='+ports+' connection-nat-state=dstnat disabled=no'),
  ensure('/ip/firewall/nat','comment="RouterOS2Ray TCP listeners"','/ip/firewall/nat/add chain=dstnat action=dst-nat in-interface="'+r.lanBridge+'" src-address='+r.lanCIDR+' dst-address='+r.lanAddress+' protocol=tcp dst-port='+ports+' to-addresses='+r.editorIP+' comment="RouterOS2Ray TCP listeners"','chain=dstnat action=dst-nat in-interface="'+r.lanBridge+'" src-address='+r.lanCIDR+' dst-address='+r.lanAddress+' protocol=tcp dst-port='+ports+' to-addresses='+r.editorIP+' disabled=no'),
  ensure('/ip/firewall/nat','comment="RouterOS2Ray UDP listeners"','/ip/firewall/nat/add chain=dstnat action=dst-nat in-interface="'+r.lanBridge+'" src-address='+r.lanCIDR+' dst-address='+r.lanAddress+' protocol=udp dst-port='+ports+' to-addresses='+r.editorIP+' comment="RouterOS2Ray UDP listeners"','chain=dstnat action=dst-nat in-interface="'+r.lanBridge+'" src-address='+r.lanCIDR+' dst-address='+r.lanAddress+' protocol=udp dst-port='+ports+' to-addresses='+r.editorIP+' disabled=no'),
  '# Check the shared chain, jumps and listener forwarding before leaving Safe Mode.',
  '/ip/firewall/filter/print detail where chain=routeros2ray-forward',
  '/ip/firewall/filter/print detail where jump-target=routeros2ray-forward',
  '/ip/firewall/nat/print detail where comment~"RouterOS2Ray"',
  '/routing/rule/print detail where interface="'+r.containerBridge+'"'
 ].join('\n');
}
function deployCommands(){
 return ['# Deployed parameters','# LAN '+router().lanBridge+' '+router().lanCIDR+' · container '+router().containerCIDR+' · editor '+router().editorIP,'','# 1. Install',installCommands(),'','# 2. Run',runCommands(),'','# 3. Configure rules',rulesCommands()].join('\n');
}
cfg.router=fillRouter(cfg.router);
function bindRouterForm(){
 const box=$('routerFields');
 if(!box)return;
 box.oninput=box.onchange=()=>{
  readRouterForm();
  if($('router-disk')&&document.activeElement===$('router-disk')){
   const disk=$('router-disk').value.trim();
   if(disk){
    for(const [key,suffix] of [['rootDir','routeros2ray-root'],['configDir','routeros2ray-config'],['image','routeros2ray.tar']]){
     if($('router-'+key)&&(!$('router-'+key).value||$('router-'+key).value.endsWith('/'+suffix)))$('router-'+key).value=disk+'/'+suffix;
    }
    readRouterForm();
   }
  }
  fillRouterForm();renderGuide();updateDirty();
 };
}
