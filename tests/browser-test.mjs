import {readFileSync} from "node:fs"
import assert from "node:assert/strict"
import vm from "node:vm"
import {webcrypto} from "node:crypto"
const version=readFileSync(new URL("../VERSION",import.meta.url),"utf8").trim()
const html=readFileSync(new URL("../dist/"+version+"/index-"+version+".html",import.meta.url),"utf8")
assert.ok(html.includes('<span id="appVersion">'+version+'</span>'))
const source=html.split("<script>")[1].split("</script>")[0]
const e=()=>({append(){},querySelectorAll:()=>[],querySelector:()=>e(),classList:{toggle(){}},dataset:{}})
const elements=new Map()
const context=vm.createContext({structuredClone,document:{documentElement:{hasAttribute:()=>false},querySelector:()=>e(),querySelectorAll:()=>[],getElementById:id=>{if(!elements.has(id))elements.set(id,e());return elements.get(id)},addEventListener(){}},location:{protocol:"file:"},URL,TextDecoder,crypto:webcrypto,atob,btoa,assert,requestAnimationFrame:()=>{}})
vm.runInContext(source,context)
vm.runInContext(`
assert.equal(cfg.providers.length,0)
assert.equal(cfg.listeners.length,0)
assert.equal(cfg.profiles.length,0)
assert.equal(cfg.router.containerBridge,'br-routeros2ray')
assert.equal(JSON.stringify(cfg),JSON.stringify(baseline))
assert.equal(nextSlot(),'wan2')
assert.ok(!valid())
$('add').onclick()
assert.equal(cfg.listeners[0].policy,'')
const id="8a2eb231-6434-4a63-9c2c-dd477a8bc640"
const links=[
 "vmess://"+btoa(JSON.stringify({add:"example.org",id,port:443,net:"ws",tls:"tls"})),
 "vless://"+id+"@example.org:443?security=tls&type=ws",
 "trojan://demo@example.org:443?sni=example.org",
 "ss://"+btoa("chacha20-ietf-poly1305:password")+"@example.org:8388",
 "socks5://name:password@example.org:1080",
 "http://example.org:3128",
 "hy2://pass@example.org:443?sni=example.org"
]
importData(links.join("\\n"))
assert.equal(cfg.profiles.length,7)
assert.equal(cfg.profiles.map(p=>p.proto).join(","),"vmess,vless,trojan,shadowsocks,socks,http,hysteria")
const p={name:"Fiber",id:"wan4",wan:"192.168.8.2",gateway:"192.168.8.1",interface:"ether3"}
assert.ok(checkPath(p,[]))
assert.ok(!checkPath({...p,interface:'ether3;bad'},[]))
const plan=routerPlan(p,[p])
assert.ok(plan.includes('172.31.208.4/32'))
assert.ok(plan.includes('gateway=192.168.8.1@main'))
assert.ok(!plan.includes('routing-table=main'))
assert.ok(!plan.includes('password'))
const highlighted=highlightPlan(plan)
assert.ok(highlighted.includes('hl-comment'))
assert.ok(highlighted.includes('hl-cmd'))
assert.ok(highlighted.includes('/ip/address/print'))
assert.equal(highlighted.replace(/<[^>]+>/g,'').replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&quot;','"').replaceAll('&#39;',"'").replaceAll('&amp;','&'),plan)
assert.ok(routerPlan(p,[p],true).includes('RouterOS2Ray wan4 NAT'))
const a={name:'First',id:'wan2',wan:'192.168.7.2',gateway:'192.168.7.1',interface:'ether2'}
const b={name:'Second',id:'wan3',wan:'192.168.9.2',gateway:'192.168.9.1',interface:'ether4'}
cfg.providers=[a,b,p]
assert.equal(saveProvider({...p,name:'Pishgaman',interface:'ether5'}),true)
assert.equal(paths()[2].id,'wan4')
assert.equal(sourceIP(paths()[2]),'172.31.208.4')
assert.equal(availableSources('wan4').join(','),'172.31.208.4,172.31.208.5,172.31.208.6')
assert.equal(saveProvider({...p,source:'172.31.208.2'}),false)
assert.equal(saveProvider({...p,source:'172.31.208.7'}),false)
assert.equal(saveProvider({...paths()[2],source:'172.31.208.6'}),true)
const moved=routerPlan(paths()[2],paths())
assert.ok(moved.includes('src-address=172.31.208.6/32'))
assert.ok(moved.includes('address=172.31.208.2/29,172.31.208.3/29,172.31.208.6/29'))
assert.ok(!moved.includes('172.31.208.4'))
assert.ok(moved.includes('routing-table=routeros2ray-wan4'))
assert.equal(validPaths(JSON.parse(JSON.stringify(paths()))),true)
assert.equal(sourceIP({id:'9'}),'172.31.208.2')
assert.equal(sourceIP({id:'7'}),'172.31.208.3')
assert.ok(installCommands().includes('usb1-part1/routeros2ray-config'))
assert.ok(runCommands().includes('name="br-routeros2ray"'))
assert.ok(runCommands().includes(':delay 2s'))
assert.ok(runCommands().includes('/container/repull [find where name="routeros2ray"]'))
assert.ok(!runCommands().includes('layer-dir'))
assert.ok(!('layerDir' in fillRouter({layerDir:'usb1-part1/routeros2ray-layers'})))
assert.ok(rulesCommands().includes('before-routeros2ray-rules'))
cfg.router=fillRouter({lanBridge:'lan',lanCIDR:'10.10.10.0/24',lanAddress:'10.10.10.1',adminIP:'10.10.10.20',containerBridge:'br-proxy',veth:'veth-proxy',containerCIDR:'10.20.30.0/29',containerGateway:'10.20.30.1',editorIP:'10.20.30.2',disk:'disk1'})
assert.ok(runCommands().includes('name="br-proxy"'))
assert.ok(rulesCommands().includes('dst-address=10.10.10.1'))
assert.ok(routerPlan({...p,source:'10.20.30.4'},[{...p,source:'10.20.30.4'}]).includes('interface=br-proxy'))
cfg.router=fillRouter()
cfg.providers=[a,b,{...p,source:'172.31.208.6',interface:'ether5',name:'Pishgaman'}]
assert.ok(routerPlan(paths()[2],paths()).includes('out-interface="ether5"'))
assert.ok(routerPlan(paths()[2],paths()).includes('RouterOS2Ray wan4 source'))
render()
assert.ok($('paths').innerHTML.includes('Pishgaman'))
assert.ok($('paths').innerHTML.includes('ether5 · 172.31.208.6'))
pathDialog(paths()[2])
assert.equal($('provider-source').value,'172.31.208.6')
$('providerEditor').hidden=true;pathEdit=null
assert.ok($('listenerList').innerHTML.includes('Choose a policy'))
assert.ok($('listenerList').innerHTML.includes('Explain route'))
assert.ok($('listenerList').innerHTML.includes('data-destination="0"'))
assert.ok(!$('listenerList').innerHTML.includes('Test route'))
const legacy={protocol:'vless',settings:{vnext:[{address:'example.org',port:443,users:[{id}]}]},streamSettings:{security:'tls',network:'tcp'}}
const current={protocol:'vless',settings:{address:'example.org',port:443,id},streamSettings:{security:'tls',network:'tcp'}}
assert.equal(fromXray(legacy).secret,id)
assert.equal(fromXray(current).secret,id)
const profile=cfg.profiles[0].id
cfg.profiles[0].providers=['wan2','wan4']
cfg.profiles[1].providers=['wan3']
cfg.policies=[{name:'Shared',id:'shared',profile,routes:[{kind:'domain',match:'*.ir',target:'profile:'+cfg.profiles[1].id}]}]
cfg.listeners=[{name:'Home',port:2080,protocol:'socks',policy:'shared'},{name:'Work',port:2081,protocol:'http',policy:'shared'}]
render()
assert.ok($('listenerList').innerHTML.includes('Shared'))
assert.ok($('listenerList').innerHTML.includes('Home'))
assert.ok($('paths').innerHTML.includes('Router commands'))
assert.ok($('paths').innerHTML.includes('data-speed-provider="wan2"'))
assert.ok($('paths').innerHTML.includes('Speed test'))
assert.ok($('mapNodes').innerHTML.includes('172.31.208.6'))
assert.ok($('mapNodes').innerHTML.includes('Routing policies'))
assert.ok($('mapNodes').innerHTML.includes('Shared'))
assert.ok($('profiles').innerHTML.includes('data-speed-profile="'+profile+'"'))
assert.ok($('mapNodes').innerHTML.includes('Test route'))
assert.ok($('mapNodes').innerHTML.includes('Speed test'))
assert.ok($('mapNodes').innerHTML.includes('data-speed-provider="wan2"'))
assert.ok($('mapNodes').innerHTML.includes('Direct speed'))
assert.ok($('mapNodes').innerHTML.includes('Profile speed'))
assert.ok($('mapNodes').innerHTML.includes('class="mapName"'))
assert.ok($('mapNodes').innerHTML.includes('data-open="l0"'))
assert.ok($('mapNodes').innerHTML.includes('data-open="yshared"'))
assert.ok($('mapNodes').innerHTML.includes('data-open="f'+profile+'"'))
assert.ok($('mapNodes').innerHTML.includes('data-open="pwan2"'))
assert.ok(!$('mapNodes').innerHTML.includes('data-trace'))
assert.equal(topologyModel(cfg,paths()).rows[0].branches[0].links.map(p=>p.id).join(','),'wan2,wan4')
cfg.profiles[0].strategy='activeBackup'
cfg.profiles[0].primary='wan2'
cfg.profiles[0].maxRTT=800
assert.equal(validStrategy(cfg.profiles[0]),true)
assert.match(providerLabel(cfg.profiles[0]),/Default and backup/)
cfg.profiles[0].strategy='bonding'
assert.equal(validStrategy(cfg.profiles[0]),false)
delete cfg.profiles[0].strategy
delete cfg.profiles[0].primary
delete cfg.profiles[0].maxRTT
cfg.directProvider='wan3'
assert.equal(directProvider().id,'wan3')
cfg.policies[0].routes.push({kind:'ip',match:'203.0.113.4',target:'direct'})
assert.equal(topologyModel(cfg,paths()).rows[0].branches.find(b=>b.direct).links.map(p=>p.id).join(','),'wan3')
render()
assert.ok($('directProvider').innerHTML.includes('wan3'))
assert.ok($('mapNodes').innerHTML.includes('No Xray profile'))
cfg.directProvider=''
assert.equal(directProvider().id,'wan2')
assert.equal(topologyModel(cfg,paths()).rows[1].branches[1].links[0].id,'wan3')
assert.equal(topologyModel(cfg,paths(),'yshared').visible.length,2)
explainHosts[0]='example.ir'
explainRoute(0)
assert.match($('explanation').textContent,/Rule 1.*Second/)
assert.equal(explained.profile,cfg.profiles[1].id)
assert.ok($('mapNodes').innerHTML.includes('onPath'))
assert.equal(removeProvider('wan3','wan2'),true)
assert.equal(cfg.profiles[1].providers[0],'wan2')
assert.equal(valid(),true)
const oldSetup={studio:2,settings:{providers:[p],profiles:[cfg.profiles[0]],listeners:[{name:'Old',profile,provider:'both',port:2080,protocol:'socks'}]}}
delete oldSetup.settings.profiles[0].providers
assert.match(importData(JSON.stringify(oldSetup)),/now balance across all providers/)
assert.equal(cfg.profiles[0].providers.join(','),'9,7,wan4')
assert.equal(cfg.listeners[0].policy,cfg.policies[0].id)
const before=cfg.profiles.length
importData('vless://'+id+'@example.org:443?security=tls&type=tcp&fp=chrome')
importData('vless://'+id+'@example.org:443?security=tls&type=tcp&fp=firefox')
assert.throws(()=>importData('vless://'+id+'@example.org:443?security=tls&type=tcp&fp=firefox'))
assert.equal(cfg.profiles.length,before+2)
assert.equal(cfg.profiles[0].providers.length,3)
const choice=cfg.profiles[0]
baseline=structuredClone(cfg)
testedProfile=choice.id
measurements=[{provider:'9',stage:'OK',ms:123,time:Date.now()},{provider:'7',stage:'TLS handshake',ms:200,time:Date.now()}]
assert.equal(useWorkingProvider('7'),false)
assert.equal(useWorkingProvider('9'),true)
assert.equal(choice.providers.join(','),'9')
assert.equal(baseline.profiles[0].providers.length,3)
assert.ok(describeChanges().some(s=>s.includes('Changed profile')))
assert.equal(measurements.length,0)
assert.equal(valid(),true)
console.log("Protocol import, provider CRUD, listener routing, migration, command generation and topology passed")

` ,context)
