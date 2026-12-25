import {readFileSync} from "node:fs"
import assert from "node:assert/strict"
import vm from "node:vm"
import {webcrypto} from "node:crypto"
const source=readFileSync(new URL("../dist/index.html",import.meta.url),"utf8").split("<script>")[1].split("</script>")[0]
const e=()=>({append(){},querySelectorAll:()=>[],querySelector:()=>e(),classList:{toggle(){}},dataset:{}})
const elements=new Map()
const context=vm.createContext({structuredClone,document:{documentElement:{hasAttribute:()=>false},querySelector:()=>e(),querySelectorAll:()=>[],getElementById:id=>{if(!elements.has(id))elements.set(id,e());return elements.get(id)},addEventListener(){}},location:{protocol:"file:"},URL,TextDecoder,crypto:webcrypto,atob,btoa,assert,requestAnimationFrame:()=>{}})
vm.runInContext(source,context)
vm.runInContext(`
assert.equal(cfg.providers.length,0)
assert.equal(cfg.listeners.length,0)
assert.equal(cfg.profiles.length,0)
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
assert.ok(routerPlan(p,[p],true).includes('R2R wan4 NAT'))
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
assert.ok(moved.includes('routing-table=dlx-wan4'))
assert.equal(validPaths(JSON.parse(JSON.stringify(paths()))),true)
assert.equal(sourceIP({id:'9'}),'172.31.208.2')
assert.equal(sourceIP({id:'7'}),'172.31.208.3')
assert.ok(routerPlan(paths()[2],paths()).includes('out-interface="ether5"'))
assert.ok(routerPlan(paths()[2],paths()).includes('R2R wan4 source'))
render()
assert.ok($('paths').innerHTML.includes('Pishgaman'))
assert.ok($('paths').innerHTML.includes('ether5 · 172.31.208.6'))
assert.ok($('listeners').innerHTML.includes('Choose a policy'))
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
assert.ok($('listeners').innerHTML.includes('Shared'))
assert.ok($('mapNodes').innerHTML.includes('172.31.208.6'))
assert.equal(topologyModel(cfg,paths()).rows[0].branches[0].links.map(p=>p.id).join(','),'wan2,wan4')
assert.equal(topologyModel(cfg,paths()).rows[1].branches[1].links[0].id,'wan3')
$('destination').value='example.ir'
explainRoute()
assert.match($('explanation').textContent,/Rule 1.*Second/)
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
