import {spawn} from "node:child_process"
import {mkdirSync, writeFileSync, rmSync} from "node:fs"
import {setTimeout as delay} from "node:timers/promises"

const chrome = spawn("google-chrome", [
  "--headless=new",
  "--disable-gpu",
  "--hide-scrollbars",
  "--remote-debugging-port=9223",
  "--user-data-dir=/tmp/r2r-docs-chrome",
  "--window-size=1280,900",
  "about:blank",
], {stdio: "ignore"})

async function waitPort() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch("http://127.0.0.1:9223/json/version")
      if (res.ok) return await res.json()
    } catch {}
    await delay(250)
  }
  throw new Error("Chrome did not start")
}

const version = await waitPort()
const ws = new WebSocket(version.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve)
  ws.addEventListener("error", reject)
})

let nextId = 0
const pending = new Map()
ws.addEventListener("message", event => {
  const msg = JSON.parse(event.data)
  if (msg.id && pending.has(msg.id)) {
    const {resolve, reject} = pending.get(msg.id)
    pending.delete(msg.id)
    if (msg.error) reject(new Error(msg.error.message))
    else resolve(msg.result)
  }
})

function send(method, params = {}, sessionId) {
  const id = ++nextId
  ws.send(JSON.stringify({id, method, params, sessionId}))
  return new Promise((resolve, reject) => pending.set(id, {resolve, reject}))
}

const {targetId} = await send("Target.createTarget", {url: "about:blank"})
const {sessionId} = await send("Target.attachToTarget", {targetId, flatten: true})
await send("Page.enable", {}, sessionId)
await send("Runtime.enable", {}, sessionId)
await send("Emulation.setDeviceMetricsOverride", {width: 1280, height: 900, deviceScaleFactor: 1, mobile: false}, sessionId)
await send("Page.navigate", {url: "http://127.0.0.1:8765/routeros2ray-offline.html"}, sessionId)
await delay(800)

async function evaluate(expression) {
  const result = await send("Runtime.evaluate", {expression, awaitPromise: true, returnByValue: true}, sessionId)
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text + " " + (result.exceptionDetails.exception?.description || ""))
  return result.result.value
}

await evaluate(`(() => {
  cfg = {
    version: 5,
    providers: [
      {id:'wan2', name:'Fiber', interface:'ether3', wan:'192.168.8.2', gateway:'192.168.8.1', source:'172.31.208.2'},
      {id:'wan3', name:'LTE', interface:'ether4', wan:'192.168.9.2', gateway:'192.168.9.1', source:'172.31.208.3'}
    ],
    profiles: [
      {id:'homevpn', name:'Home VPN', proto:'vless', address:'vpn.example.org', port:443, secret:'00000000-0000-4000-8000-000000000001', transport:'ws', security:'tls', sni:'vpn.example.org', host:'vpn.example.org', path:'/ws', providers:['wan2','wan3']},
      {id:'workvpn', name:'Work VPN', proto:'trojan', address:'work.example.org', port:443, secret:'example-password', transport:'tcp', security:'tls', sni:'work.example.org', providers:['wan2']}
    ],
    policies: [
      {id:'home', name:'Home', profile:'homevpn', routes:[
        {kind:'ip', match:'203.0.113.4, 198.51.100.0/24', target:'direct'},
        {kind:'domain', match:'*.ir', target:'profile:workvpn'}
      ]},
      {id:'work', name:'Work', profile:'workvpn', routes:[]}
    ],
    listeners: [
      {name:'Phone', port:2080, protocol:'socks', policy:'home'},
      {name:'Laptop', port:2081, protocol:'mixed', policy:'work'}
    ],
    iran:true, ads:true, quic:true, torrent:true, router:{}
  };
  cfg.router = fillRouter(cfg.router);
  baseline = structuredClone(cfg);
  selected = 0;
  render();
  return document.querySelector('.brandMark')?.src.startsWith('data:image/png');
})()`)

async function shot(name) {
  await delay(250)
  const {data} = await send("Page.captureScreenshot", {format: "png", fromSurface: true, captureBeyondViewport: true}, sessionId)
  writeFileSync(name, Buffer.from(data, "base64"))
}

const out = "/home/mamad/mamad/projects/personal/routeros2ray/docs/assets"
mkdirSync(out, {recursive: true})
await evaluate(`showTab('listeners'); render(); true`)
await shot(out + "/editor-listeners.png")
await evaluate(`showTab('policies'); render(); true`)
await shot(out + "/editor-policies.png")
await evaluate(`showTab('profiles'); render(); true`)
await shot(out + "/editor-profiles.png")
await evaluate(`showTab('providers'); render(); true`)
await shot(out + "/editor-providers.png")
await evaluate(`showTab('router'); render(); true`)
await shot(out + "/editor-routeros.png")
await evaluate(`showTab('settings'); render(); true`)
await shot(out + "/editor-settings.png")
await evaluate(`showTab('listeners'); render(); document.querySelector('[data-edit-listener="0"]').click(); true`)
await delay(200)
await send("Emulation.setDeviceMetricsOverride", {width: 1280, height: 900, deviceScaleFactor: 1, mobile: false}, sessionId)
{
  const {data} = await send("Page.captureScreenshot", {format: "png", fromSurface: true}, sessionId)
  writeFileSync(out + "/editor-listener-dialog.png", Buffer.from(data, "base64"))
}
await evaluate(`document.getElementById('closeListener').click(); showTab('listeners'); render(); true`)

const frames = "/tmp/r2r-frames"
rmSync(frames, {recursive: true, force: true})
mkdirSync(frames)
const steps = [
  `showTab('listeners'); render(); true`,
  `document.querySelector('[data-tab="policies"]').click(); true`,
  `document.querySelector('[data-tab="profiles"]').click(); true`,
  `document.querySelector('[data-tab="providers"]').click(); true`,
  `document.querySelector('[data-tab="router"]').click(); true`,
  `document.querySelector('[data-tab="settings"]').click(); true`,
  `document.querySelector('[data-tab="listeners"]').click(); document.querySelector('[data-destination="0"]').value='example.ir'; document.querySelector('[data-explain-listener="0"]').click(); true`,
]
let n = 0
async function frame() {
  const {data} = await send("Page.captureScreenshot", {format: "png", fromSurface: true}, sessionId)
  writeFileSync(frames + "/" + String(n).padStart(3, "0") + ".png", Buffer.from(data, "base64"))
  n++
}
await evaluate(steps[0])
for (let i = 0; i < 4; i++) { await frame(); await delay(200) }
for (const step of steps.slice(1)) {
  await evaluate(step)
  for (let i = 0; i < 5; i++) { await frame(); await delay(200) }
}
writeFileSync("/tmp/r2r-frame-count.txt", String(n))

ws.close()
chrome.kill()
console.log("screenshots written", n, "frames")
