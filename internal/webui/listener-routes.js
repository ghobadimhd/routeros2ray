const maxListenerRoutes=12;
function routeProfile(target,profiles=cfg.profiles){
 return typeof target==='string'&&target.startsWith('profile:')?profiles.find(p=>p.id===target.slice(8)):undefined;
}
function validRoute(rule,profiles){
 if(!rule||typeof rule.match!=='string'||rule.match.length>512||!(rule.target==='direct'||routeProfile(rule.target,profiles)))return false;
 const items=rule.match.split(/[, \t\r\n]+/).filter(Boolean);
 if(!items.length||items.length>16)return false;
 if(rule.kind==='domain')return items.every(value=>{
  const host=value.replace(/^\*\./,'');
  return host.length<=253&&host.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
 });
 if(rule.kind==='ip')return items.every(value=>{
  const [ip,prefix,...extra]=value.split('/'),octets=ip.split('.');
  return !extra.length&&(prefix===undefined||/^(0|[1-9]|[12][0-9]|3[0-2])$/.test(prefix))&&octets.length===4&&octets.every(n=>/^(0|[1-9]\d{0,2})$/.test(n)&&Number(n)<=255);
 });
 return false;
}
function validListenerRoutes(listener,profiles){
 return listener.routes===undefined||Array.isArray(listener.routes)&&listener.routes.length<=maxListenerRoutes&&listener.routes.every(r=>validRoute(r,profiles));
}
function routeEditor(l){
 const rules=l.routes||[];
 const kinds=[['domain','Domain'],['ip','IPv4 address or range']];
 const targets=[['','Choose a target'],['direct','Direct ('+(directProvider()?.name||'choose a provider')+')'],...cfg.profiles.map(p=>['profile:'+p.id,p.name+' · '+p.proto.toUpperCase()])];
 return '<div class="listenerRules"><div class="bar"><b>Routing rules</b><button class="flat" data-add-route '+(rules.length>=maxListenerRoutes?'disabled':'')+'>+ Add rule</button></div>'+
 (rules.length?'<p class="hint">First match wins. These rules override the shared Direct rules. Ad and UDP 443 blocks still come first.</p>':'<p class="hint">Add exceptions for domains or IP addresses in this policy.</p>')+
 rules.map((r,i)=>'<div class="listenerRule" data-route="'+i+'"><div class="listenForm"><label class="field">'+(i+1)+'. Match type<select data-route-key="kind">'+options(kinds,r.kind)+'</select></label><label class="field">Send to<select data-route-key="target">'+options(targets,r.target)+'</select></label></div><label class="field">Domains or IPv4 ranges (comma-separated)<input type="text" maxlength="512" data-route-key="match" placeholder="'+(r.kind==='domain'?'*.ir, example.org':'203.0.113.4, 198.51.100.0/24')+'" value="'+esc(r.match)+'"></label><div class="actions"><button class="flat" data-move-route="-1" '+(i===0?'disabled':'')+'>Move up</button><button class="flat" data-move-route="1" '+(i===rules.length-1?'disabled':'')+'>Move down</button><button class="flat remove" data-remove-route>Remove rule</button></div></div>').join('')+'</div>';
}
function moveListenerRoute(routes,index,delta){
 const to=index+delta;
 if(index<0||index>=routes.length||to<0||to>=routes.length)return false;
 [routes[index],routes[to]]=[routes[to],routes[index]];
 return true;
}
