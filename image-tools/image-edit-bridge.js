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
export function createImageEditBridge({onSource,onError,onApplied},root=window){
 const params=new URLSearchParams(root.location.search);
 let requestId=params.get('request')||'',parentOrigin=params.get('parentOrigin')||'';
 const opener=root.opener;
 const catalog=params.get('edit')==='catalog'&&parentOrigin===catalogOrigin;
 const active=(catalog||params.get('edit')==='launch'&&isProductEditorOrigin(parentOrigin))&&/^[A-Za-z0-9_-]{16,128}$/.test(requestId)&&!!opener;
 let sourceLoading=false,sourceLoaded=false,resultUrl='',pendingUpload=null;
 function post(type,extra={},id=requestId){
  if(!active)return false;
  try{if(opener.closed)return false;opener.postMessage({type,requestId:id,...extra},parentOrigin);return true;}catch{return false;}
 }
 function sourceError(message){onError(message);post('jiwu-image-edit-error',{message});}
 function ready(){
  if(!active||sourceLoaded||sourceLoading||!root.jiwuTools?.authenticated)return;
  post('jiwu-image-edit-ready');
 }
 async function receive(event){
  if(!active||event.origin!==parentOrigin||event.source!==opener)return;
  const data=event.data;
  if(!data||typeof data!=='object'||data.requestId!==requestId)return;
  if(data.type==='jiwu-image-edit-switch'){
   if(catalog||sourceLoading||pendingUpload||typeof data.nextRequestId!=='string'||!/^[A-Za-z0-9_-]{16,128}$/.test(data.nextRequestId))return;
   requestId=data.nextRequestId;sourceLoaded=false;resultUrl='';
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
  if(data.type!=='jiwu-image-edit-source'||sourceLoaded||sourceLoading||!root.jiwuTools?.authenticated)return;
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
 root.addEventListener('message',receive);
 root.addEventListener('tools-ready',ready);
 ready();
 return Object.freeze({
  active,
  catalog,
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
