function jiwuOwnedEditPath(value){
 try{
  const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port)return '';
  let path='';
  if(u.hostname==='raw.githubusercontent.com')path=u.pathname.match(/^\/jiwusales\/imgh\/(?:refs\/heads\/)?main\/(.+)$/)?.[1]||'';
  else if(u.hostname==='github.com')path=u.pathname.match(/^\/jiwusales\/imgh\/(?:raw|blob)\/(?:refs\/heads\/)?main\/(.+)$/)?.[1]||'';
  else if(['cdn.jsdelivr.net','fastly.jsdelivr.net','testingcf.jsdelivr.net','gcore.jsdelivr.net'].includes(u.hostname))path=u.pathname.match(/^\/gh\/jiwusales\/imgh(?:@main)?\/(.+)$/)?.[1]||'';
  else if(u.hostname==='jiwusales.github.io')path=u.pathname.match(/^\/imgh\/(.+)$/)?.[1]||'';
  else if(u.hostname==='img88.jiwusales.workers.dev'&&(!u.searchParams.get('ref')||u.searchParams.get('ref')==='main'))path=u.pathname.match(/^\/media\/(.+)$/)?.[1]||'';
  path=decodeURIComponent(path);
  if(!/^(?:images|images_1350)\/(?:munyu\/)?(?![. ])[^/\\%?#\x00-\x1f\x7f]+\.(?:png|jpe?g|webp|gif)$/i.test(path)||path.split('/').length>3||path.startsWith('images_1350/munyu/')||new TextEncoder().encode(path.split('/').at(-1)).length>255)return '';
  return path;
 }catch{return '';}
}
function jiwuOwnedEditURL(path){return 'https://raw.githubusercontent.com/jiwusales/imgh/main/'+path.split('/').map(encodeURIComponent).join('/');}
function jiwuReusedImageReceipt(data){return !!(data?.reused===true&&/^[a-f0-9]{40}$/.test(data.sha||'')&&jiwuOwnedEditPath(data.url)&&data.url===jiwuOwnedEditURL(jiwuOwnedEditPath(data.url)));}
/* Same-origin, top-level tab handoff. Cross-origin or unsupported browsers keep the opener bridge. */
export function jiwuCutoutTabBus(role){
 if(window.top!==window||typeof BroadcastChannel!=='function')return null;
 let bus;try{bus=new BroadcastChannel('jiwu-image-editor-tab-v1');}catch{return null;}
 const makeId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
 const valid=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);
 const inherited=role==='tool'?new URLSearchParams(location.search).get('tabPeer'):'';
 const self=valid(inherited)?inherited:makeId();
 const peers=new Map(), ports=new Map(),pending=new Map();
 const send=(to,op,x)=>bus.postMessage({from:self,to,role,op,...x});
 const listeners=new Set();let redirecting=false;
 function proxy(id){
  if(peers.has(id))return peers.get(id);
  let checked=Date.now(),dead=false,probe=0;
  const peer={
   id,get closed(){const now=Date.now();if(!dead&&now-probe>2500){probe=now;send(id,'ping',{});}return dead||now-checked>180000;},
   touch(){checked=Date.now();},bye(){dead=true;},
   focus(){send(id,'focus',{});},
   postMessage(data,origin,transfer=[]){
    if(origin!==location.origin&&origin!=='*')return;
    const port=transfer[0];
    let key='';
    if(port){key=makeId();const ttl=setTimeout(()=>{ports.delete(key);port.close();},22*60000);ports.set(key,{port,id,ttl});port.start();}
    send(id,'message',{data,key});
   }
  };peers.set(id,peer);return peer;
 }
 bus.onmessage=({data:m})=>{
  if(!m||!valid(m.from)||m.from===self||m.role===(role)||!['admin','tool'].includes(m.role)||(m.to!==self&&!(m.to==='*'&&m.op==='find')))return;
  if(m.op==='find'&&role==='tool'){send(m.from,'offer',{probe:m.probe,kind:m.kind,catalog:true,unified:true,at:document.hidden?0:Date.now()});return;}
  if(m.op==='offer'&&role==='admin'){const task=pending.get(m.probe);if(task&&(task.kind!=='history'||m.kind==='history'))task.offers.push(m);return;}
  const existing=peers.get(m.from);
  if(m.op==='ping'&&existing){send(m.from,'pong',{});return;}
  if(m.op==='pong'&&existing){existing.touch();return;}
  if(m.op==='bye'&&existing){existing.bye();return;}
  if(m.op==='focus'&&role==='tool'&&existing){try{window.focus();}catch{};return;}
  if(m.op==='claim'&&role==='tool'&&typeof m.request==='string'&&/^[A-Za-z0-9_-]{16,128}$/.test(m.request)){for(const fn of listeners)fn(proxy(m.from),m.request,m.kind==='catalog'?'catalog':m.kind==='history'?'history':'product');return;}
  if(m.op==='reply'){
   const entry=ports.get(m.key);if(!entry||entry.id!==m.from)return;
   entry.port.postMessage(m.data);
   if(m.data?.started!==true&&m.data?.setup!==true){ports.delete(m.key);clearTimeout(entry.ttl);entry.port.close();}
   return;
  }
  if(m.op!=='message'||!existing||existing.closed||!m.data||typeof m.data.type!=='string'||!m.data.type.startsWith('jiwu-'))return;
  existing.touch();
  const reply=valid(m.key)?{postMessage:d=>send(m.from,'reply',{key:m.key,data:d}),close(){}}:null;
  const ev=new MessageEvent('message',{origin:location.origin,data:m.data});
  Object.defineProperties(ev,{source:{value:existing},ports:{value:reply?[reply]:[]}});
  window.dispatchEvent(ev);
 };
 window.addEventListener('pagehide',event=>{
  if(event.persisted)return;
  if(!redirecting)for(const id of peers.keys())send(id,'bye',{});
  for(const entry of ports.values()){clearTimeout(entry.ttl);entry.port.close();}
  bus.close();
 });
 return {id:self,restore:proxy, redirect(){redirecting=true;},onClaim:handler=>listeners.add(handler), find:(kind='product')=>new Promise(resolve=>{
  const probe=makeId(),offers=[];pending.set(probe,{offers,kind});send('*','find',{probe,kind});
  setTimeout(()=>{pending.delete(probe);const m=offers.sort((a,b)=>Number(b.at)-Number(a.at))[0];resolve(m?proxy(m.from):null);},230);
 }),claim:(editor,request,kind='product')=>send(editor.id,'claim',{request,kind})};
}

/* Existing history permissions and expected SHA checks still run in the destination. */
let jiwuHistoryClaimPending=false;
export function jiwuAcceptHistoryClaim(bus,peer,requestId,guard,show){
 const send=(type,extra={})=>peer.postMessage({type,requestId,...extra},location.origin);
 const reject=message=>{send('jiwu-image-history-edit-rejected',{message});show(message);};
 if(jiwuHistoryClaimPending)return reject('另一張圖正在載入，請稍候。');
 const allowed=()=>{try{return guard()||'';}catch{return '目前無法切換圖片，原圖已保留。';}};
 const initial=allowed();if(initial)return reject(initial);
 jiwuHistoryClaimPending=true;
 const controller=new AbortController();
 function stop(){clearTimeout(timeout);controller.abort();jiwuHistoryClaimPending=false;}
 const timeout=setTimeout(stop,6500);
 window.addEventListener('message',event=>{
  const {data}=event;
  if(event.source!==peer||event.origin!==location.origin||data?.requestId!==requestId||data.type!=='jiwu-image-history-edit-source')return;
  stop();
  const changed=allowed();if(changed)return reject(changed);
  const t=data.ticket,r=data.returnState;
  const validSha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/i.test(x);
  const path=t?.path;
  if(typeof path!=='string'||path.length>1024||!/^(images|images_1350)\/.+\.(png|jpe?g|webp|gif)$/i.test(path)||
    !path.split('/').every(part=>part&&part!=='.'&&part!=='..'&&!/[\\\x00-\x1f\x7f]/.test(part))||
    !validSha(t.sha)||(t.revision&&!validSha(t.revision)))return reject('圖片路徑或版本無法確認，原圖已保留。');
  try{
   sessionStorage.setItem('jiwu_image_edit',JSON.stringify({path,sha:t.sha,revision:t.revision||'',overwrite:t.overwrite===true,name:String(t.name||'').slice(0,255)}));
   sessionStorage.setItem('jiwu_image_history_return',JSON.stringify({
    date:typeof r?.date==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(r.date)?r.date:'',
    input:typeof r?.input==='string'&&/^(?:\d{4}|\d{6}|)$/.test(r.input)?r.input:undefined,
    folder:['images','images_1350'].includes(r?.folder)?r.folder:'all',
    page:Number.isSafeInteger(r?.page)&&r.page>0?r.page:1,
    scrollY:Number.isFinite(r?.scrollY)&&r.scrollY>=0?r.scrollY:0
   }));
  }catch{return reject('無法暫存圖片資料，原圖已保留。');}
  send('jiwu-image-history-edit-accepted');
  bus.redirect();
  location.replace('/image-tools/remove.html?edit=history&v=20261229-unified');
 },{signal:controller.signal});
 send('jiwu-image-history-edit-ready');
}

/* Return an explicitly uploaded image to the product editor that opened this page. */
export function isProductEditorOrigin(value){
 try{
  const url=new URL(value);
  if(url.origin!==value||!['http:','https:'].includes(url.protocol)||url.username||url.password)return false;
  if(['https://jiwusales.github.io','https://jiwu-mac-relay.jiwusales.workers.dev'].includes(url.origin))return true;
  const hostname=url.hostname.toLowerCase();
  if(hostname==='localhost'||hostname==='127.0.0.1'||hostname==='[::1]'||hostname.endsWith('.local'))return true;
  if(url.protocol==='https:'&&(/\.(?:proxy\.netbird\.io|netbird\.services)$/.test(hostname)))return true;
  const parts=hostname.split('.').map(Number);
  if(parts.length!==4||parts.some(part=>!Number.isInteger(part)||part<0||part>255))return false;
  return parts[0]===10||(parts[0]===172&&parts[1]>=16&&parts[1]<=31)||(parts[0]===192&&parts[1]===168)||(parts[0]===100&&parts[1]>=64&&parts[1]<=127);
 }catch{return false;}
}

export function createProductImageEditBridge({onSource,onError,onApplied,onBeforeClaim},root=window){
 const params=new URLSearchParams(root.location.search);
 let requestId=params.get('request')||'',parentOrigin=params.get('parentOrigin')||'';
 let opener=root.opener;
 let parentMode=params.get('auth')==='parent';
 let active=params.get('edit')==='launch'&&/^[A-Za-z0-9_-]{16,128}$/.test(requestId)&&isProductEditorOrigin(parentOrigin)&&!!opener;
 let sourceLoading=false,sourceLoaded=false,resultUrl='',pendingUpload=null;
 const awaiting=new Map();
 const bus=typeof window!=='undefined'&&root===window?jiwuCutoutTabBus('tool'):null;
 let claimedAt=0;
 function claim(peer,id,boot=false){
  let reason='';
  if(!boot){
   if(sourceLoading||pendingUpload||awaiting.size||(!sourceLoaded&&Date.now()-claimedAt<8000))reason='圖片還在處理，請完成後再切換。';
   else try{reason=onBeforeClaim?.({sameParent:opener===peer})||'';}catch{reason='目前無法切換圖片，原圖已保留。';}
  }
  if(reason){
   peer.postMessage({type:'jiwu-image-edit-error',requestId:id,message:reason},root.location.origin);
   onError(reason);return;
  }
  claimedAt=Date.now();opener=peer;requestId=id;parentOrigin=root.location.origin;parentMode=true;active=true;sourceLoaded=false;resultUrl='';
  ready();
 }
 bus?.onClaim((peer,id,kind)=>{
  if(kind==='catalog'){
   let reason='';
   try{reason=sourceLoading||pendingUpload||awaiting.size?'原圖仍在處理，請稍候。':onBeforeClaim?.({sameParent:false})||'';}catch{reason='目前無法切換圖片。';}
   if(reason){peer.postMessage({type:'jiwu-catalog-adopt-rejected',requestId:id,message:reason},root.location.origin);return;}
   const dest=new URL('/image-tools/remove.html',root.location.origin);
   dest.search=new URLSearchParams({tabFrom:peer.id,tabRequest:id,tabPeer:bus.id,tabKind:'catalog',v:'20261229-unified'});
   bus.redirect();root.location.replace(dest.href);return;
  }
  if(kind==='product'){
   if(jiwuHistoryClaimPending){peer.postMessage({type:'jiwu-image-edit-error',requestId:id,message:'記錄圖片正在切換，請稍候。'},root.location.origin);return;}
   return claim(peer,id);
  }
  jiwuAcceptHistoryClaim(bus,peer,id,()=>sourceLoading||pendingUpload||awaiting.size||(!sourceLoaded&&Date.now()-claimedAt<8000)?'圖片還在處理，請完成後再切換。':onBeforeClaim?.({sameParent:false}),onError);
 });
 const from=params.get('tabFrom'),id=params.get('tabRequest');
 if(bus&&/^[a-f0-9]{32}$/.test(from||'')&&/^[A-Za-z0-9_-]{16,128}$/.test(id||'')){
  const clean=new URL(root.location.href);clean.searchParams.delete('tabFrom');clean.searchParams.delete('tabRequest');clean.searchParams.delete('tabPeer');
  root.history.replaceState(root.history.state,'',clean);
  claim(bus.restore(from),id,true);
 }
 function post(type,extra={},id=requestId){
  if(!active)return false;
  try{if(opener.closed)return false;opener.postMessage({type,requestId:id,...extra},parentOrigin);return true;}catch{return false;}
 }
 function sourceError(message){onError(message);post('jiwu-image-edit-error',{message});}
 function allowParentEditor(){
  if(!root.jiwuTools)return false;
  if(root.jiwuTools.parentEditor===opener)return true;
  let busy=false;
  const original=root.jiwuTools;
  const owner=opener;
  async function upload(dataUrl,newFile=false){
   if(busy)throw Error('圖片正在上傳，請稍候。');
   if(typeof dataUrl!=='string'||!dataUrl.startsWith('data:image/png;base64,'))throw Error('請上傳去背成品。');
   busy=true;
   try{return await new Promise((resolve,reject)=>{
    const {port1,port2}=new MessageChannel();
    const stamp=new Date(Date.now()+8*3600000).toISOString().slice(0,19).replace(/[-:]/g,'').replace('T','_');
    const done=(error,url)=>{clearTimeout(timer);port1.close();error?reject(Error(error)):resolve({url});};
    const timer=setTimeout(()=>done('原後台未回應，請重試。'),100000);
    port1.onmessage=({data})=>{
     if(typeof data?.url==='string'&&(/^https:\/\/raw\.githubusercontent\.com\/jiwusales\/imgh\/main\/images\/jwimg_\d{8}_\d{6}(?:_(?:[a-f0-9]{8}|[a-f0-9]{16}|[a-f0-9]{40}))?\.png$/.test(data.url)||jiwuReusedImageReceipt(data)))done('',data.url);
     else done(String(data?.error||'圖庫未確認上傳。').slice(0,180));
    };
    try{opener.postMessage({type:'jiwu-image-edit-parent-upload',requestId,dataUrl,stamp,newFile},parentOrigin,[port2]);}
    catch{port2.close();done('原商品卡已關閉。');}
   });}finally{busy=false;}
  }
  async function nativeCutout(blob){
   if(parentOrigin!==root.location.origin||!(blob instanceof Blob)||blob.type!=='image/png'||blob.size<=0||blob.size>32*1024*1024)throw Error('需由本機後台開啟高品質去背。');
   const ownerId=requestId;
   return new Promise((resolve,reject)=>{
    const {port1,port2}=new MessageChannel();let timer;
    const finish=(err,value)=>{clearTimeout(timer);port1.close();err?reject(err):resolve(value);};
    timer=setTimeout(()=>finish(Error('本機去背逾時')),110000);
    port1.onmessage=({data})=>{
     if(data instanceof Blob&&data.type==='image/png'&&data.size>0)finish(null,data);
     else finish(Object.assign(Error(String(data?.error||'本機去背未完成')),{status:data?.status}));
    };
    try{owner.postMessage({type:'jiwu-image-edit-native-cutout',requestId:ownerId,blob},parentOrigin,[port2]);}
    catch(error){port2.close();finish(error);}
   });
  }
  root.jiwuTools={parentEditor:opener,get authenticated(){return !owner.closed;},get busy(){return busy;},
   request(path,body){if(path==='/cutout')return nativeCutout(body);if(path!=='/upload'||body?.path!==undefined||body?.sha!==undefined)throw Error('這個視窗只能上傳目前的去背成品。');return upload(body?.dataUrl,body?.newFile===true);},
   saveProductImages(){throw Error('請從已登入的後台重新開啟修圖。');}
  };
  root.document.documentElement.classList.remove('tools-restoring');
  root.document.body.classList.add('tools-authenticated');
  const logout=root.document.getElementById('logout');
  if(logout)logout.onclick=()=>{root.jiwuTools=original;root.close();};
  return true;
 }
 function ready(){
  if(!active||sourceLoaded||sourceLoading||!root.jiwuTools||(!parentMode&&!root.jiwuTools.authenticated))return;
  post('jiwu-image-edit-ready');
 }
 async function receive(event){
  if(!active||event.origin!==parentOrigin||event.source!==opener)return;
  const data=event.data;
  if(!data||typeof data!=='object')return;
  // Earlier staged images keep their own ticket across print and source switches.
  if(data.type==='jiwu-image-edit-ack'&&awaiting.has(data.requestId)){
   const ack=awaiting.get(data.requestId);
   if(data.url===ack.url&&typeof data.applied==='boolean')ack.finish(data.applied,data.message);
   return;
  }
  if(data.requestId!==requestId)return;
  if(data.type==='jiwu-image-edit-product-canceled'){
   sourceLoaded=false;claimedAt=0;onError('已保留修圖內容，從左側再按修圖即可重新連接。');return;
  }
  if(data.type==='jiwu-image-edit-switch'){
   if(sourceLoading||pendingUpload||typeof data.nextRequestId!=='string'||!/^[A-Za-z0-9_-]{16,128}$/.test(data.nextRequestId))return;
   let reason='';
   try{reason=onBeforeClaim?.({sameParent:true})||'';}catch{reason='無法切換圖片。';}
   if(reason){post('jiwu-image-edit-error',{message:reason},data.nextRequestId);onError(reason);return;}
   requestId=data.nextRequestId;sourceLoaded=false;resultUrl='';
   ready();return;
  }
  if(data.type==='jiwu-image-edit-upload-start-ack'){
   if(pendingUpload){const resolve=pendingUpload;pendingUpload=null;resolve(data.accepted===true?{
    confirmed:data.confirmApply===true,lan:data.lanUpload===true&&(parentMode||parentOrigin==='http://kidm4.local:7791')
   }:false);}
   return;
  }
  if(data.type==='jiwu-image-edit-ack'){
   if(resultUrl&&data.url===resultUrl)onApplied(resultUrl);
   return;
  }
  if(data.type==='jiwu-image-edit-error'){
   if(!sourceLoaded&&!sourceLoading&&typeof data.message==='string')onError(data.message.slice(0,300));
   return;
  }
  if(data.type!=='jiwu-image-edit-source'||sourceLoaded||sourceLoading||(!parentMode&&!root.jiwuTools?.authenticated))return;
  if(parentMode&&(data.delegated!==true||!allowParentEditor()))return;
  if(typeof data.dataUrl!=='string'||data.dataUrl.length>15*1024*1024||!/^data:image\/(?:png|jpe?g|webp|gif|avif);base64,[A-Za-z0-9+/]+={0,2}$/i.test(data.dataUrl)){
   sourceError('商品圖片資料不正確，請回後台重新點選去背');return;
  }
  // Only the authenticated opener can supply a temporary aligned repair layer.
  let repairDataUrl;
  if('repairDataUrl' in data){
   const layer=data.repairDataUrl;
   repairDataUrl=typeof layer==='string'&&layer.length<=3*1024*1024&&
    /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(layer)?layer:'';
  }
  sourceLoading=true;
  try{await onSource({dataUrl:data.dataUrl,...(repairDataUrl===undefined?{}:{repairDataUrl}),sourceUrl:typeof data.sourceUrl==='string'?data.sourceUrl:'',productKey:typeof data.productKey==='string'?data.productKey.slice(0,512):'',batchKey:typeof data.batchKey==='string'&&/^[A-Za-z0-9_-]{16,128}$/.test(data.batchKey)?data.batchKey:''});sourceLoaded=true;}
  catch(error){sourceError(error?.message||'商品圖片載入失敗');}
  finally{sourceLoading=false;}
 }
 root.addEventListener('message',receive);
 root.addEventListener('tools-ready',ready);
 root.addEventListener('tools-initialized',ready);
 ready();
 return Object.freeze({
  get active(){return active;},
  trusted(event){return active&&event.source===opener&&event.origin===parentOrigin;},
  async backgroundTicket({staged=false}={}){
   if(!active||!sourceLoaded||pendingUpload)return null;
   const id=requestId;
   const accepted=await new Promise(resolve=>{
    const timeout=setTimeout(()=>{pendingUpload=null;resolve(false);},7000);
    pendingUpload=ok=>{clearTimeout(timeout);resolve(ok);};
    if(!post('jiwu-image-edit-upload-start',{staged,confirmApply:true,lanUpload:parentMode||parentOrigin==='http://kidm4.local:7791'}))pendingUpload(false);
   });
   return accepted?Object.freeze({
    id,
    uploading(position,total,applyOnly,batchIds){return post('jiwu-image-edit-uploading',{position,total,applyOnly,batchIds},id);},
    // Only the opener that accepted this exact ticket may upload it on the LAN.
    // Each attempt has a separate reply port. Neither window passes login details.
    saveLocal:accepted.lan?({dataUrl,stamp,newFile=false})=>new Promise((resolve,reject)=>{
     const {port1,port2}=new MessageChannel();
     let timer;
     const finish=(url,message)=>{
      clearTimeout(timer);port1.close();
      if(url)resolve(url);else reject(Error(message||'區網未確認上傳，請重試。'));
     };
     const wait=ms=>{clearTimeout(timer);timer=setTimeout(()=>finish('','區網未回應，已保留暫存，請重試。'),ms);};
     port1.onmessage=({data})=>{
      if(data?.started===true){wait(200000);return;}
      if(data?.setup===true){wait(21*60*1000);return;}
      if(data?.queued===true){clearTimeout(timer);port1.close();resolve({queued:true});return;}
      const url=data?.url;
      if(typeof url==='string'&&(/^https:\/\/raw\.githubusercontent\.com\/jiwusales\/imgh\/main\/images\/jwimg_(\d{8}_\d{6})(?:_(?:[a-f0-9]{8}|[a-f0-9]{16}|[a-f0-9]{40}))?\.(png|jpg|webp)$/.exec(url)?.[1]===stamp||jiwuReusedImageReceipt(data)))finish(url);
      else finish('',typeof data?.error==='string'?data.error.slice(0,180):'');
     };
     wait(8000);
     try{
      if(opener.closed)throw Error();
      opener.postMessage({type:'jiwu-image-edit-lan-upload',requestId:id,dataUrl,stamp,newFile,background:true},parentOrigin,[port2]);
     }catch{finish('','原商品卡已關閉，請下載備份。');}
    }):null,
    pending(message){return post('jiwu-image-edit-pending',{message:String(message||'尚未回填').slice(0,180)},id);},
    complete(url,repairFrame){
     if(!accepted.confirmed){
      post('jiwu-image-edit-result',{url,...(repairFrame?{repairFrame}:{})},id);
      return Promise.reject(Error('舊版後台未提供回填確認，請先核對商品圖片。'));
     }
     return new Promise((resolve,reject)=>{
      if(awaiting.has(id))return reject(Error('仍在等候回填確認'));
      const finish=(applied,reason)=>{
       clearTimeout(timer);
       awaiting.delete(id);
       if(applied)resolve();
       else reject(Error(String(reason||'後台尚未確認回填').slice(0,180)));
      };
      const timer=setTimeout(()=>finish(false,'未收到回填確認，重試不會重複上傳。'),6000);
      awaiting.set(id,{url,finish});
      if(!post('jiwu-image-edit-result',{url,...(repairFrame?{repairFrame}:{})},id))finish(false,'原商品卡已關閉，請下載備份。');
     });
    },
    fail(message){return post('jiwu-image-edit-error',{message:String(message||'上傳失敗').slice(0,220)},id);}
   }):null;
  },
  publish(url){
   if(!active||!sourceLoaded)return false;
   try{const parsed=new URL(url);if(parsed.protocol!=='https:'||parsed.username||parsed.password)return false;}catch{return false;}
   resultUrl=url;
   return post('jiwu-image-edit-result',{url});
  }
 });
}

const catalogOrigin='https://jiwu-catalog-admin.jiwusales.workers.dev';
async function catalogImageDataURL(value){
 const url=new URL(value);
 if(url.protocol!=='https:'||url.username||url.password)throw Error('圖片需使用 HTTPS 網址。');
 const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(20000)});
 if(!response.ok||!response.body)throw Error('無法讀取來源圖。');
 const max=10*1024*1024;
 if(Number(response.headers.get('Content-Length'))>max)throw Error('來源圖超過 10 MB。');
 const mime=(response.headers.get('Content-Type')||'').split(';')[0].trim().toLowerCase();
 if(!/^image\/(png|jpeg|jpg|webp|gif|avif)$/.test(mime))throw Error('來源不是支援的圖片。');
 const reader=response.body.getReader(),parts=[];
 let total=0;
 try{
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   total+=value.byteLength;if(total>max){void reader.cancel();throw Error('來源圖超過 10 MB。');}
   parts.push(value);
  }
 }finally{reader.releaseLock();}
 return new Promise((resolve,reject)=>{
  const fileReader=new FileReader();
  fileReader.onload=()=>resolve(fileReader.result);fileReader.onerror=reject;
  fileReader.readAsDataURL(new Blob(parts,{type:mime}));
 });
}
export function createImageEditBridge({onSource,onError,onApplied,onBeforeSwitch,onCatalogStored},root=window){
 const params=new URLSearchParams(root.location.search);
 let requestId=params.get('request')||'',parentOrigin=params.get('parentOrigin')||'';
 let opener=root.opener;
 let parentMode=params.get('auth')==='parent';
 let catalog=params.get('edit')==='catalog'&&(parentOrigin===catalogOrigin||(parentOrigin===root.location.origin&&isProductEditorOrigin(parentOrigin)));
 let reusableCatalog=catalog&&params.get('reuse')==='1';
 let active=(catalog||params.get('edit')==='launch'&&isProductEditorOrigin(parentOrigin))&&/^[A-Za-z0-9_-]{16,128}$/.test(requestId)&&!!opener;
 let sourceLoading=false,sourceLoaded=false,resultUrl='',pendingUpload=null;
 let originalTools=null;
 // MessagePort acceptance and window switches can arrive in either order.
 // Only the short catalog handoff participates here, never the storage request.
 let handoff=null;
 function afterHandoff(run){
  const pending=handoff;
  if(!pending)return false;
  pending.next=run;
  return true;
 }
 function post(type,extra={},id=requestId){
  if(!active)return false;
  try{if(opener.closed)return false;opener.postMessage({type,requestId:id,...extra},parentOrigin);return true;}catch{return false;}
 }
 function sourceError(message){onError(message);post('jiwu-image-edit-error',{message});}
 function allowParentEditor(){
  if(!root.jiwuTools)return false;
  if(root.jiwuTools.parentEditor===opener)return true;
  let busy=false;
  const original=originalTools??root.jiwuTools;originalTools=original;
  async function upload(dataUrl,newFile=false){
   if(busy)throw Error('圖片正在上傳，請稍候。');
   if(typeof dataUrl!=='string'||!dataUrl.startsWith('data:image/png;base64,'))throw Error('請上傳去背成品。');
   busy=true;
   const background=catalog&&!newFile&&!!onCatalogStored;
   const transfer=background?{next:null}:null;
   if(transfer)handoff=transfer;
   try{return await new Promise((resolve,reject)=>{
    const {port1,port2}=new MessageChannel();
    const stamp=new Date(Date.now()+8*3600000).toISOString().slice(0,19).replace(/[-:]/g,'').replace('T','_');
    const done=(error,url)=>{clearTimeout(timer);port1.close();error?reject(Error(error)):resolve({url});};
    const timer=setTimeout(()=>done('原後台未回應，請重試。'),100000);
    port1.onmessage=({data})=>{
     if(catalog&&!newFile&&data?.queued===true){
      clearTimeout(timer);port1.close();resolve({queued:true});return;
     }
     if(typeof data?.url==='string'&&(/^https:\/\/raw\.githubusercontent\.com\/jiwusales\/imgh\/main\/images\/jwimg_\d{8}_\d{6}(?:_(?:[a-f0-9]{8}|[a-f0-9]{16}|[a-f0-9]{40}))?\.png$/.test(data.url)||jiwuReusedImageReceipt(data)))done('',data.url);
     else done(String(data?.error||'圖庫未確認上傳。').slice(0,180));
    };
    try{opener.postMessage({type:'jiwu-image-edit-parent-upload',requestId,dataUrl,stamp,newFile,background},parentOrigin,[port2]);}
    catch{port2.close();done('原商品卡已關閉。');}
   });}finally{
    busy=false;
    if(transfer&&handoff===transfer){
     handoff=null;
     // Let the caller finish resetting the canvas before loading the next source.
     if(transfer.next)setTimeout(transfer.next,0);
    }
   }
  }
  root.jiwuTools={parentEditor:opener,get authenticated(){return !opener.closed;},get busy(){return busy;},
   request(path,body){if(path==='/cutout'&&parentOrigin===root.location.origin&&original.authenticated)return original.request(path,body);if(path!=='/upload'||body?.path!==undefined||body?.sha!==undefined)throw Error('這個視窗只能上傳目前的去背成品。');return upload(body?.dataUrl,body?.newFile===true);},
   saveProductImages(){throw Error('請從已登入的後台重新開啟修圖。');}
  };
  root.document.documentElement.classList.remove('tools-restoring');
  root.document.body.classList.add('tools-authenticated');
  const logout=root.document.getElementById('logout');
  if(logout)logout.onclick=()=>{root.jiwuTools=original;root.close();};
  return true;
 }
 function ready(){
  if(!active||sourceLoaded||sourceLoading||!root.jiwuTools||(!parentMode&&!root.jiwuTools.authenticated))return;
  post('jiwu-image-edit-ready');
 }
 async function receive(event){
  if(!active||event.origin!==parentOrigin||event.source!==opener)return;
  const data=event.data;
  if(!data||typeof data!=='object'||data.requestId!==requestId)return;
  if(catalog&&data.type==='jiwu-catalog-upload-done'){
   if(data.url===''||jiwuOwnedEditPath(data.url))onCatalogStored?.(data.url);
   return;
  }
  if(data.type==='jiwu-image-edit-switch'){
   if(typeof data.nextRequestId!=='string'||!/^[A-Za-z0-9_-]{16,128}$/.test(data.nextRequestId))return;
   if(catalog&&!reusableCatalog)return;
   if(reusableCatalog&&afterHandoff(()=>receive(event))){
    post('jiwu-image-edit-switch-review',{nextRequestId:data.nextRequestId});
    return;
   }
   if(reusableCatalog){
    let reason='';
    if(sourceLoading||pendingUpload||root.jiwuTools?.busy)reason='原圖仍在載入或上傳，請稍候再切換。';
    else{
     post('jiwu-image-edit-switch-review',{nextRequestId:data.nextRequestId});
     try{reason=onBeforeSwitch?.()||'';}
     catch{reason='目前無法切換圖片，請先完成修圖。';}
    }
    if(reason){post('jiwu-image-edit-switch-rejected',{nextRequestId:data.nextRequestId,message:reason});return;}
   }else if(sourceLoading||pendingUpload)return;
   requestId=data.nextRequestId;sourceLoaded=false;resultUrl='';
   if(reusableCatalog){
    try{
     const url=new URL(root.location.href);url.searchParams.set('request',requestId);
     root.history.replaceState(null,'',url);
    }catch{}
   }
   ready();return;
  }
  if(data.type==='jiwu-image-edit-upload-start-ack'){
   if(pendingUpload){const resolve=pendingUpload;pendingUpload=null;resolve(data.accepted===true);}
   return;
  }
  if(data.type==='jiwu-image-edit-ack'){
   if(resultUrl&&data.url===resultUrl)onApplied(resultUrl);
   return;
  }
  if(data.type==='jiwu-image-edit-error'){
   if((catalog||!sourceLoaded&&!sourceLoading)&&typeof data.message==='string')onError(data.message.slice(0,300));
   return;
  }
  if(data.type!=='jiwu-image-edit-source'||sourceLoaded||sourceLoading||(!parentMode&&!root.jiwuTools?.authenticated))return;
  if(parentMode&&(data.delegated!==true||!allowParentEditor()))return;
  if(catalog){
   sourceLoading=true;
   try{
    const dataUrl=typeof data.dataUrl==='string'&&data.dataUrl.length<=15*1024*1024&&/^data:image\/(?:png|jpe?g|webp|gif|avif);base64,[A-Za-z0-9+/]+={0,2}$/i.test(data.dataUrl)?data.dataUrl:await catalogImageDataURL(data.sourceUrl);
    await onSource({dataUrl,sourceUrl:data.sourceUrl});
    sourceLoaded=true;
   }catch{sourceError('來源圖無法直接載入，可下載原圖後拖進去背工具，完成後仍會回填原卡。');}
   finally{sourceLoading=false;}
   return;
  }
  if(typeof data.dataUrl!=='string'||data.dataUrl.length>15*1024*1024||!/^data:image\/(?:png|jpe?g|webp|gif|avif);base64,[A-Za-z0-9+/]+={0,2}$/i.test(data.dataUrl)){
   sourceError('商品圖片資料不正確，請回後台重新點選去背');return;
  }
  sourceLoading=true;
  try{await onSource({dataUrl:data.dataUrl,sourceUrl:typeof data.sourceUrl==='string'?data.sourceUrl:''});sourceLoaded=true;}
  catch(error){sourceError(error?.message||'商品圖片載入失敗');}
  finally{sourceLoading=false;}
 }
 // A standalone tool tab can be adopted by a verified catalog editor without reloading or losing an in-flight image.
 function adoptCatalog(peer,origin,id){
  const allowed=origin===catalogOrigin||(origin===root.location.origin&&isProductEditorOrigin(origin));
  if(!peer||!allowed||typeof id!=='string'||!/^[A-Za-z0-9_-]{16,128}$/.test(id))return false;
  if(active&&catalog&&peer===opener&&id===requestId){ready();return true;}
  if(afterHandoff(()=>adoptCatalog(peer,origin,id)))return true;
  const reject=message=>{try{peer.postMessage({type:'jiwu-catalog-adopt-rejected',requestId:id,message},origin);}catch{}return false;};
  if(sourceLoading||pendingUpload||root.jiwuTools?.busy)return reject('原圖仍在載入或上傳，請先完成目前操作。');
  let reason='';
  try{reason=onBeforeSwitch?.()||'';}catch{reason='目前無法切換圖片，請先完成修圖。';}
  if(reason)return reject(reason);
  opener=peer;parentOrigin=origin;requestId=id;parentMode=true;catalog=true;reusableCatalog=true;active=true;
  sourceLoading=sourceLoaded=false;resultUrl='';
  allowParentEditor();
  ready();return true;
 }
 root.addEventListener('message',event=>{
  if(event.data?.type==='jiwu-catalog-edit-adopt')adoptCatalog(event.source,event.origin,event.data.requestId);
 });
 root.addEventListener('message',receive);
 root.addEventListener('tools-ready',ready);
 root.addEventListener('tools-initialized',ready);
 ready();
 return Object.freeze({
  get active(){return active;},
  get catalog(){return catalog;},
  get reusableCatalog(){return reusableCatalog;},
  adoptCatalog,
  async backgroundTicket(){
   if(catalog||!active||!sourceLoaded||pendingUpload)return null;
   const id=requestId;
   const accepted=await new Promise(resolve=>{
    const timeout=setTimeout(()=>{pendingUpload=null;resolve(false);},7000);
    pendingUpload=ok=>{clearTimeout(timeout);resolve(ok);};
    if(!post('jiwu-image-edit-upload-start'))pendingUpload(false);
   });
   return accepted?Object.freeze({
    complete(url){return post('jiwu-image-edit-result',{url},id);},
    fail(message){return post('jiwu-image-edit-error',{message:String(message||'上傳失敗').slice(0,220)},id);}
   }):null;
  },
  publish(url){
   if(!active||(!catalog&&!sourceLoaded))return false;
   try{const parsed=new URL(url);if(parsed.protocol!=='https:'||parsed.username||parsed.password)return false;}catch{return false;}
   resultUrl=url;
   return post('jiwu-image-edit-result',{url});
  }
 });
}
