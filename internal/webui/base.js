const $=id=>document.getElementById(id);
const hosted=document.documentElement.hasAttribute('data-hosted');
const flags=['iran','ads','quic','torrent'], fields=['name','proto','transport','address','port','security','sni','host','path','method','secret','username','flow','publicKey','shortId','fingerprint'];
const settingsVersion=5;
const empty=()=>({version:settingsVersion,providers:[],profiles:[],policies:[],listeners:[],iran:true,ads:true,quic:true,torrent:true,directProvider:'',router:{}});
let cfg=empty(),revision=0,edit=-1,busy=false,revisionLoaded=false;
const uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(10)),x=>x.toString(16).padStart(2,'0')).join('');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function note(text,error=false,where='msg'){$(where).textContent=text;$(where).classList.toggle('error',error)}
function options(choices,value){return choices.map(([v,l])=>'<option value="'+esc(v)+'" '+(v===value?'selected':'')+'>'+esc(l)+'</option>').join('')}
function confirmAction(title,details,accept='Continue'){
 return new Promise(resolve=>{
  const dialog=$('confirmDialog');
  if(!dialog?.showModal){resolve(true);return}
  $('confirmTitle').textContent=title;
  $('confirmDetails').textContent=details;
  $('acceptConfirm').textContent=accept;
  const finish=ok=>{dialog.close();resolve(ok)};
  $('cancelConfirm').onclick=()=>finish(false);
  $('acceptConfirm').onclick=()=>finish(true);
  dialog.oncancel=e=>{e.preventDefault();finish(false)};
  dialog.showModal();
 });
}
