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
export function createImageEditBridge({onSource,onError,onApplied,onBeforeSwitch},root=window){
 const params=new URLSearchParams(root.location.search);
 let requestId=params.get('request')||'',parentOrigin=params.get('parentOrigin')||'';
 let opener=root.opener;
 let parentMode=params.get('auth')==='parent';
 let catalog=params.get('edit')==='catalog'&&parentOrigin===catalogOrigin;
 let reusableCatalog=catalog&&params.get('reuse')==='1';
 let active=(catalog||params.get('edit')==='launch'&&isProductEditorOrigin(parentOrigin))&&/^[A-Za-z0-9_-]{16,128}$/.test(requestId)&&!!opener;
 let sourceLoading=false,sourceLoaded=false,resultUrl='',pendingUpload=null;
 let originalTools=null;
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
  async function upload(dataUrl){
   if(busy)throw Error('圖片正在上傳，請稍候。');
   if(typeof dataUrl!=='string'||!dataUrl.startsWith('data:image/png;base64,'))throw Error('請上傳去背成品。');
   busy=true;
   try{return await new Promise((resolve,reject)=>{
    const {port1,port2}=new MessageChannel();
    const stamp=new Date(Date.now()+8*3600000).toISOString().slice(0,19).replace(/[-:]/g,'').replace('T','_');
    const done=(error,url)=>{clearTimeout(timer);port1.close();error?reject(Error(error)):resolve({url});};
    const timer=setTimeout(()=>done('原後台未回應，請重試。'),100000);
    port1.onmessage=({data})=>{
     if(typeof data?.url==='string'&&/^https:\/\/raw\.githubusercontent\.com\/jiwusales\/imgh\/main\/images\/jwimg_\d{8}_\d{6}(?:_(?:[a-f0-9]{8}|[a-f0-9]{16}|[a-f0-9]{40}))?\.png$/.test(data.url))done('',data.url);
     else done(String(data?.error||'圖庫未確認上傳。').slice(0,180));
    };
    try{opener.postMessage({type:'jiwu-image-edit-parent-upload',requestId,dataUrl,stamp},parentOrigin,[port2]);}
    catch{port2.close();done('原商品卡已關閉。');}
   });}finally{busy=false;}
  }
  root.jiwuTools={parentEditor:opener,get authenticated(){return !opener.closed;},get busy(){return busy;},
   request(path,body){if(path!=='/upload'||body?.path!==undefined||body?.sha!==undefined)throw Error('這個視窗只能上傳目前的去背成品。');return upload(body?.dataUrl);},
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
  if(data.type==='jiwu-image-edit-switch'){
   if(typeof data.nextRequestId!=='string'||!/^[A-Za-z0-9_-]{16,128}$/.test(data.nextRequestId))return;
   if(catalog&&!reusableCatalog)return;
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
    const timeout=setTimeout(()=>{pendingUpload=null;resolve(false);},2500);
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
