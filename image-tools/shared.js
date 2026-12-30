// Resolve stored JIWU image links locally. Public reads go straight to GitHub Raw.
(() => {
 'use strict';
 const prefix='https://raw.githubusercontent.com/jiwusales/imgh/';
 const versions=new Map();
 function libraryURL(value) {
  if(typeof value!=='string'||!/^https?:\/\//i.test(value))return '';
  let u;
  try{u=new URL(value);}catch{return '';}
  if(u.username||u.password)return '';
  let path,ref='main';
  if(u.origin==='https://img88.jiwusales.workers.dev'&&u.pathname.startsWith('/media/'))path=u.pathname.slice(7);
  else if(u.hostname==='jiwusales.github.io'&&u.pathname.startsWith('/imgh/'))path=u.pathname.slice(6);
  else if(u.origin===location.origin&&u.pathname.startsWith('/jiwu-images/media/'))path=u.pathname.slice('/jiwu-images/media/'.length);
  else{
   if(u.port)return '';
   const match=u.hostname==='raw.githubusercontent.com'
     ? u.pathname.match(/^\/jiwusales\/imgh\/(?:refs\/heads\/)?(main|[\da-f]{40})\/(.+)$/i)
     : ['cdn.jsdelivr.net','fastly.jsdelivr.net','testingcf.jsdelivr.net','gcore.jsdelivr.net'].includes(u.hostname)
       ? u.pathname.match(/^\/gh\/jiwusales\/imgh(?:@(main|[\da-f]{40}))?\/(.+)$/i)
       : u.hostname==='github.com'&&u.pathname.match(/^\/jiwusales\/imgh\/(?:raw|blob)\/(?:refs\/heads\/)?(main|[\da-f]{40})\/(.+)$/i);
   if(!match)return '';
   ref=match[1]||'main';path=match[2];
  }
  if(!/^(?:images|images_1350)\/.+\.(?:png|jpe?g|gif|webp|avif|ico)$/i.test(path))return '';
  let key;try{key=decodeURIComponent(path);}catch{return '';}
  if(key.split('/').some(part=>!part||part==='..'||part==='.'||/[\x00-\x1f\\]/.test(part)))return '';
  const updated=versions.get(key),v=updated||u.searchParams.get('v');
  return prefix+(updated?'main':ref)+'/'+path+(v&&/^[a-z0-9._-]{1,80}$/i.test(v)?'?v='+v:'');
 }
 window.jiwuProtectedImage=libraryURL;
 window.jiwuImageURL=value=>libraryURL(value)||value;
 function refresh(){
  try{
   const change=JSON.parse(localStorage.getItem('jiwu_image_updated')||'null');
   if(!change?.path||!/^[a-f0-9]{40}$/i.test(change.sha)||versions.get(change.path)===change.sha)return;
   versions.set(change.path,change.sha);
   for(const image of document.images){
    const src=image.getAttribute('src'),next=libraryURL(src);
    if(next&&src!==next)image.src=next;
   }
   window.dispatchEvent(new Event('jiwu-images-updated'));
  }catch{}
 }
 window.jiwuRefreshImages=async()=>refresh();
 if(document.currentScript?.hasAttribute('data-refresh')){
  window.addEventListener('pageshow',refresh);
  window.addEventListener('focus',refresh);
  window.addEventListener('storage',e=>{if(e.key==='jiwu_image_updated')refresh();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
  refresh();
 }
})();
(()=>{
'use strict';
const API='https://img88.jiwusales.workers.dev';
const AUTH='https://jiwu-mac-relay.jiwusales.workers.dev/functions/v1/jiwu-admin-test';
const KEY='jiwu_image_tools_session';
let token=sessionStorage.getItem(KEY)||'',authenticated=false,busy=false;
const login=document.getElementById('toolLogin'),error=document.getElementById('toolLoginError');
function lock(message=''){authenticated=false;token='';sessionStorage.removeItem(KEY);document.body.classList.remove('tools-authenticated');document.documentElement.classList.remove('tools-restoring');error.textContent=message;window.dispatchEvent(new Event('tools-locked'));}
async function admin(action,params={}){
 const uploading=action==='githubImageUpload';
 const res=await fetch(AUTH,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...params}),signal:AbortSignal.timeout(uploading?90000:25000)});
 const data=await res.json().catch(()=>null);
 if(!res.ok||!data?.ok){
  const message=data?.error||(uploading?'M4 暫時無法上傳圖片，請稍後重試。':'登入服務暫時無法使用');
  if(params.token===token&&message==='登入已失效，請重新登入')lock(message);
  throw Object.assign(Error(message),{code:data?.code,status:res.status,retryAfter:data?.retryAfter??res.headers.get('Retry-After'),retryAt:data?.retryAt});
 }
 return data;
}
// Only authenticated reads can use the public repository. Never forward request headers or search terms.
const rawImages='https://raw.githubusercontent.com/jiwusales/imgh/main/';
const publicRepo='https://api.github.com/repos/jiwusales/imgh';
const rawRepo='https://raw.githubusercontent.com/jiwusales/imgh/';
const blobID=/^[a-f0-9]{40}$/i;
const imagePath=path=>typeof path==='string'&&/^(images|images_1350)\/.+\.(png|jpe?g|webp|gif)$/i.test(path)&&
 path.split('/').every(part=>part&&part!=='.'&&part!=='..'&&!/[\\\0-\x1f\x7f]/.test(part));
const rawURL=path=>rawImages+path.split('/').map(encodeURIComponent).join('/');
async function publicGet(url){
 const r=await fetch(url,{method:'GET',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-cache',signal:AbortSignal.timeout(18000)});
 if(!r.ok)throw Error('暫時無法讀取公開圖片，請稍後重試');
 return r;
}
function fileDate(name){
 const match=name.match(/(?:^|_)(20\d{2})(\d{2})(\d{2})(?:_?\d{6})(?:_|\.)/);
 if(!match)return '';
 const date=match.slice(1,4).join('-'),time=Date.parse(date+'T00:00:00Z');
 return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===date?date:'';
}
let publicList,publicReadAt=0,pendingList,publicRevision='';
const imageTreeCache=new Map(), imageDateCache=new Map();
async function readPublicImageTree(sha){
 if(!blobID.test(sha||''))throw Error('圖片資料夾版本格式異常');
 if(imageTreeCache.has(sha))return imageTreeCache.get(sha);
 const tree=await (await publicGet(publicRepo+'/git/trees/'+sha)).json();
 if(tree.truncated||!Array.isArray(tree.tree))throw Error('無法取得完整的圖片清單');
 if(imageTreeCache.size>=12)imageTreeCache.delete(imageTreeCache.keys().next().value);
 imageTreeCache.set(sha,tree.tree);return tree.tree;
}
async function readPublicImageFolder(sha,prefix,depth=0){
 if(depth>10)throw Error('圖片資料夾層級異常');
 const tree=await readPublicImageTree(sha);
 const children=await Promise.all(tree.filter(e=>e.type==='tree'&&imagePath(prefix+'/'+e.path+'/placeholder.png')).map(e=>readPublicImageFolder(e.sha,prefix+'/'+e.path,depth+1)));
 return [...tree.filter(e=>e.type==='blob').map(e=>({...e,path:prefix+'/'+e.path})),...children.flat()];
}
async function readImageList(refresh){
 if(pendingList)return pendingList;
 if(publicList&&!refresh&&Date.now()-publicReadAt<120000)return publicList;
 pendingList=(async()=>{
  // Read the list and its thumbnails from the same immutable GitHub commit.
  const ref=await (await publicGet(publicRepo+'/git/ref/heads/main?jiwu_refresh='+Date.now())).json();
  const revision=ref.object?.sha;
  if(!blobID.test(revision||''))throw Error('無法取得圖庫最新版本，請重新查詢');
  if(publicList&&publicRevision===revision){publicReadAt=Date.now();return publicList;}
  // GitHub may return 500 when enumerating the entire repository recursively.
  // Read the immutable root and the two actual image directories separately.
  const root=await readPublicImageTree(revision);
  const folders=root.filter(e=>e.type==='tree'&&['images','images_1350'].includes(e.path));
  if(!folders.length)throw Error('找不到圖庫資料夾');
  const index=root.find(entry=>entry.type==='blob'&&entry.path==='.jiwu-image-index.json');
  const query=blobID.test(index?.sha)?'?v='+index.sha:'';
  const datesRequest=(async()=>{
   if(index?.sha&&imageDateCache.has(index.sha))return imageDateCache.get(index.sha);
   const {dates}=await (await publicGet(rawRepo+revision+'/.jiwu-image-index.json'+query)).json();
   if(!dates||typeof dates!=='object')throw Error('暫時無法讀取圖片日期');
   if(index?.sha){if(imageDateCache.size>=4)imageDateCache.delete(imageDateCache.keys().next().value);imageDateCache.set(index.sha,dates);}
   return dates;
  })();
  const [trees,dates]=await Promise.all([Promise.all(folders.map(e=>readPublicImageFolder(e.sha,e.path))),datesRequest]);
  const items=[];
  for(const {type,path,sha} of trees.flat()){
   if(type!=='blob'||!imagePath(path)||!blobID.test(sha))continue;
   const name=path.split('/').pop(),folder=path.split('/')[0];
   const date=/^20\d{2}-\d{2}-\d{2}$/.test(dates[path])?dates[path]:fileDate(name);
   items.push({name,folder,path,sha,date,revision,url:window.jiwuImageURL(rawURL(path))});
  }
  items.sort((a,b)=>b.date.localeCompare(a.date)||b.name.localeCompare(a.name));
  publicReadAt=Date.now();publicRevision=revision;
  return publicList=items;
 })().finally(()=>{pendingList=null;});
 return pendingList;
}
async function publicHistory(body){
 const date=String(body.date||''),query=String(body.query||'').trim().toLowerCase(),folder=String(body.folder||'all');
 const page=Number(body.page||1),pageSize=body.pageSize===undefined?40:Number(body.pageSize);
 if((date&&!/^20\d{2}-\d{2}-\d{2}$/.test(date))||!['all','images','images_1350'].includes(folder)||
    !Number.isInteger(page)||page<1||query.length>200||![40,80].includes(pageSize))throw Error('查詢條件不正確');
 const catalog=await readImageList(body.refresh===true);
 const list=catalog.filter(x=>(!date||x.date===date)&&(folder==='all'||x.folder===folder)&&(!query||x.name.toLowerCase().includes(query)));
 return {items:list.slice((page-1)*pageSize,page*pageSize),total:list.length,page,pageSize};
}
const recentKey='jiwu_image_overwrite_preview';
function rememberOverwrite(path,sha,dataUrl){
 try{sessionStorage.setItem(recentKey,JSON.stringify({path,sha,dataUrl}));}catch{}
}
async function overwriteBytes(path,sha){
 try{
  const local=JSON.parse(sessionStorage.getItem(recentKey)||'null');
  if(local?.path===path&&local.sha===sha&&/^data:image\/(?:png|jpeg|webp);base64,/.test(local.dataUrl||'')){
   const b=await (await fetch(local.dataUrl)).arrayBuffer();
   if(b.byteLength<=10*1024*1024)return b;
  }
 }catch{}
 // A confirmed Git blob SHA names the bytes directly, independent of a cached branch head.
 const file=await (await publicGet(publicRepo+'/git/blobs/'+sha)).json();
 if(file?.sha!==sha||file.encoding!=='base64'||typeof file.content!=='string'||file.content.length>15*1024*1024)throw Error('暫時無法讀取這次覆蓋的圖片');
 return Uint8Array.from(atob(file.content),c=>c.charCodeAt(0)).buffer;
}
async function publicSource({path,sha,revision,overwrite}){
 if(!imagePath(path)||path.split('/').length!==2||typeof sha!=='string'||!blobID.test(sha))throw Error('圖片資料不正確，請重新查詢');
 let bytes;
 if(overwrite===true)bytes=await overwriteBytes(path,sha);
 else{
  if(!blobID.test(revision||'')){
   const item=(await readImageList(true)).find(entry=>entry.path===path);
   if(!item)throw Error('找不到圖片，請回圖片記錄重新選取');
   sha=item.sha;revision=item.revision;
  }
  const res=await publicGet(rawRepo+revision+'/'+path.split('/').map(encodeURIComponent).join('/'));
  bytes=await res.arrayBuffer();
 }
 const header=String.fromCharCode(...new Uint8Array(bytes,0,Math.min(12,bytes.byteLength)));
 const type=header.startsWith('\x89PNG\r\n\x1a\n')?'png':header.startsWith('\xff\xd8\xff')?'jpeg':
  /^GIF8[79]a/.test(header)?'gif':header.startsWith('RIFF')&&header.slice(8)==='WEBP'?'webp':'';
 if(!type)throw Error('無法讀取圖片內容');
 const blob=await new Blob(['blob '+bytes.byteLength+'\0',bytes]).arrayBuffer();
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1',blob)),b=>b.toString(16).padStart(2,'0')).join('');
 if(hash!==sha)throw Error('圖片已更新，請回圖片記錄重新選取');
 const dataUrl=await new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(reader.result);
  reader.onerror=()=>reject(Error('無法讀取圖片內容'));
  reader.readAsDataURL(new Blob([bytes],{type:'image/'+type}));
 });
 return {dataUrl,sha};
}
async function readImageData(path,body){
 const session=token;
 const result=await (path==='/history'?publicHistory(body):publicSource(body));
 if(!authenticated||token!==session)throw Error('請先登入');
 return result;
}

// KidM4 uploads the images. The HTTPS setup window only returns an encrypted credential.
const launchGitHubImages=(()=>{
 const origin='https://jiwusales.github.io',raw='https://raw.githubusercontent.com/jiwusales/imgh/main/';
 const sessionToken=()=>authenticated?token:'';
 const upload=params=>admin('githubImageUpload',{token,...params});
 const chunkSize=7*1024*1024;
 let active=false,cancelSetup,epoch=0,retryAt=0;
 function shutdown(){epoch++;cancelSetup?.();}
 window.addEventListener('pagehide',shutdown);
 document.getElementById('logout')?.addEventListener('click',shutdown);
 function openWindow(url){
  const show=()=>window.open(url,'_blank','popup,width=490,height=660,resizable,scrollbars');
  const opened=show();
  if(opened)return opened;
  return new Promise((resolve,reject)=>{
   const box=document.createElement('dialog');
   box.style.cssText='border:none;border-radius:16px;max-width:min(360px,88vw);padding:24px;color:#453c34';
   const title=document.createElement('p');
   title.textContent='M4 需要 GitHub 授權才能上傳圖片。設定一次後，其他已登入的裝置也能使用。';
   const ok=document.createElement('button'),cancel=document.createElement('button');
   ok.type=cancel.type='button';ok.textContent='設定 GitHub 授權';cancel.textContent='取消';
   for(const b of [ok,cancel])b.style.cssText='cursor:pointer;padding:10px 16px;border:0;border-radius:10px;margin:6px;font:inherit';
   ok.style.background='#53697f';ok.style.color='#fff';
   const clean=()=>{cancelSetup=null;box.close();box.remove();};
   cancelSetup=()=>{clean();reject(Error('已取消授權，請保留圖片。'));};
   ok.onclick=()=>{const w=show();if(!w){title.textContent='請允許這個網站開啟彈出式視窗，再按一次。';return;}clean();resolve(w);};
   cancel.onclick=box.oncancel=cancelSetup;box.append(title,ok,cancel);document.body.append(box);box.showModal();
  });
 }
 async function setup(){
  const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
  const url=new URL('/amnbk/cutout/github-upload.html',origin);
  url.searchParams.set('v','20261212-github-m4-1');
  url.hash=new URLSearchParams({id,source:location.origin}).toString();
  const popup=await openWindow(url.href);
  let port,watch,timer,listen;
  try{
   return await new Promise((resolve,reject)=>{
    cancelSetup=()=>reject(Error('已取消 GitHub 授權，請保留圖片。'));
    timer=setTimeout(()=>reject(Error('GitHub 授權視窗未回應，請重試。')),30000);
    watch=setInterval(()=>{if(popup.closed)reject(Error('授權視窗已關閉，請重新上傳。'));},500);
    listen=event=>{
     if(port||event.origin!==origin||event.source!==popup||event.data?.kind!=='jiwu-gh-ready'||event.data.id!==id)return;
     clearTimeout(timer);
     timer=setTimeout(()=>reject(Error('等候 GitHub 授權逾時，請重新上傳。')),20*60*1000);
     const channel=new MessageChannel();
     port=channel.port1;
     port.onmessage=({data})=>{
      if(data?.kind==='cancel'){cancelSetup?.();return;}
      if(data?.kind!=='sealed'||typeof data.sealed!=='string'||!/^[A-Za-z0-9+/]{512}$/.test(data.sealed)){
       reject(Error('GitHub 授權資料無效，請重試。'));return;
      }
      resolve(data.sealed);
     };
     try{popup.postMessage({kind:'jiwu-gh-connect',id},origin,[channel.port2]);}
     catch{reject(Error('無法連接 GitHub 授權視窗。'));}
    };
    window.addEventListener('message',listen);
   });
  }finally{
   cancelSetup=null;clearTimeout(timer);clearInterval(watch);
   window.removeEventListener('message',listen);port?.close();
   try{popup.close();}catch{}
  }
 }
 function valid(result,options,stamp){
  if(!result||typeof result.path!=='string'||!/^[0-9a-f]{40}$/.test(result.sha))return false;
  if(options.path!=null){
   if(result.path!==options.path||!/^(images|images_1350)\/[^/\\\x00-\x1f]+\.(?:png|jpe?g|gif|webp)$/i.test(result.path))return false;
  }else{
   const name=/^images\/jwimg_(\d{8}_\d{6})(?:_([0-9a-f]{8}|[0-9a-f]{16}|[0-9a-f]{40}))?\.(png|jpg|webp)$/.exec(result.path);
   if(!name||name[1]!==stamp||(name[2]&&!result.sha.startsWith(name[2])))return false;
  }
  const expected=raw+result.path.split('/').map(encodeURIComponent).join('/');
  return result.url===expected||!!options.path&&result.url===expected+'?v='+result.sha;
 }
 async function send(dataUrls,options={}){
  if(active)throw Error('正在上傳，請稍候。');
  if(!Array.isArray(dataUrls)||!dataUrls.length||dataUrls.length>40)throw Error('請選 1 至 40 張圖片。');
  if(dataUrls.some(value=>typeof value!=='string'||value.length>2*chunkSize||!/^data:image\/(?:png|jpe?g|webp);base64,/i.test(value)))throw Error('請選擇 10 MB 以內的 PNG、JPEG 或 WebP 圖片。');
  const session=sessionToken(),run=epoch;
  function check(){
   if(run!==epoch||!session||session!==sessionToken())throw Error('登入狀態已改變，請重新上傳。');
   if(retryAt>Date.now())throw Error('GitHub 暫停上傳，請在 '+Math.ceil((retryAt-Date.now())/1000)+' 秒後重試。');
  }
  check();
  const replace=options.path!=null||options.sha!=null;
  if(replace){
   if(dataUrls.length!==1)throw Error('一次只能覆蓋一張圖片。');
   if(!options.path||!/^[0-9a-f]{40}$/i.test(options.sha))throw Error('覆蓋圖片資料不正確，請重新查詢。');
  }
  const urls=Array(dataUrls.length).fill('');
  urls.details=Array(dataUrls.length).fill(null);urls.error='';
  active=true;
  let prompted=false,warned=false;
  try{
   for(let i=0;i<dataUrls.length;i++){
    const dataUrl=dataUrls[i];
    const stamp=options.stamps?.[i]||new Date(Date.now()+8*3600000).toISOString().slice(0,19).replace(/[-:]/g,'').replace('T','_');
    async function save(sealed){
     check();
     const params={stamp};
     if(replace){params.path=options.path;params.sha=options.sha;}
     if(sealed)params.sealed=sealed;
     if(dataUrl.length>chunkSize){
      const first=await upload({part:'start',dataUrl:dataUrl.slice(0,chunkSize)});
      check();
      if(!first?.ok||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(first.uploadId))throw Error('M4 未確認第一段圖片，請重試。');
      params.part='end';params.uploadId=first.uploadId;
      params.dataUrl=dataUrl.slice(chunkSize);
     }else params.dataUrl=dataUrl;
     const reply=await upload(params);
     check();
     if(!reply?.ok||!valid(reply.result,options,stamp))throw Error('GitHub 回傳的圖片網址無效。');
     if(reply.warning&&!warned){
      warned=true;
      window.alert('圖片已上傳，但 M4 未能保存授權。');
     }
     return reply.result;
    }
    let saved;
    try{saved=await save();}
    catch(error){
     if(error?.code!=='GITHUB_SETUP'||prompted)throw error;
     check();prompted=true;
     saved=await save(await setup());
    }
    urls[i]=saved.url;urls.details[i]=saved;
    try{options.onSaved?.(i,saved);}catch{}
    if(i<dataUrls.length-1)await new Promise(resolve=>setTimeout(resolve,1100));
   }
  }catch(error){
   const seconds=Number(error?.retryAfter);
   if(Number.isFinite(seconds)&&seconds>0)retryAt=Date.now()+seconds*1000;
   if(Number.isFinite(error?.retryAt))retryAt=Math.max(retryAt,error.retryAt);
   if(!urls.some(Boolean))throw error;
   urls.error=String(error?.message||'部分圖片尚未上傳。').slice(0,180);
  }finally{active=false;}
  return urls;
 }
 send.disconnect=shutdown;
 return send;
})();

async function request(path,body){
 if(!authenticated)throw Error('請先登入');
 if(path==='/history'||path==='/source')return readImageData(path,body||{});
 if(path==='/upload'){
  if(busy)throw Error('圖片正在上傳，請稍候');
  if(typeof body?.dataUrl!=='string'||!body.dataUrl.startsWith('data:image/'))throw Error('請選擇圖片');
  const overwrite=body.path!==undefined||body.sha!==undefined;
  if(overwrite&&(!imagePath(body.path)||body.path.split('/').length!==2||!blobID.test(body.sha)))throw Error('覆蓋圖片資料不正確，請重新查詢');
  busy=true;
  try{
   const results=await launchGitHubImages([body.dataUrl],{path:body.path,sha:body.sha});
   if(!results?.[0])throw Error(results?.error||'GitHub 上傳未完成，請再試一次');
   const saved=results.details?.[0];
   if(!saved||!imagePath(saved.path)||!blobID.test(saved.sha)||saved.url!==results[0]||(overwrite&&saved.path!==body.path)){
    throw Error('未取得完整的圖片資料，請先查詢圖片記錄再重試');
   }
   publicReadAt=0;
   if(overwrite)rememberOverwrite(saved.path,saved.sha,body.dataUrl);
   return saved;
  }finally{busy=false;}
 }
 if(path!=='/delete')throw Error('不支援的圖片操作');
 body={path:body?.path,sha:body?.sha};
 const res=await fetch(API+path,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify(body||{}),signal:AbortSignal.timeout(90000)});
 const data=await res.json();if(res.status===401)lock('登入已失效，請重新登入');if(!res.ok)throw Error(data.error||'操作失敗');return data;
}
function unlock(){document.documentElement.classList.remove('tools-restoring');authenticated=true;document.body.classList.add('tools-authenticated');window.dispatchEvent(new Event('tools-ready'));}
window.jiwuTools={request,get authenticated(){return authenticated},get busy(){return busy}};
window.dispatchEvent(new Event('tools-initialized'));
document.querySelectorAll('.tool-header a').forEach(a=>{if(new URL(a.href).pathname===location.pathname||(location.pathname.endsWith('/')&&a.pathname.endsWith('/index.html')))a.setAttribute('aria-current','page');});
const forgetGitHub=document.getElementById('forgetGitHub');
if(forgetGitHub)forgetGitHub.onclick=async()=>{
 if(!authenticated)return;
 const status=document.getElementById('status');
 if(busy){status.textContent='正在上傳圖片，請稍後再試。';return;}
 if(!confirm('確認清除 M4 上的 GitHub 授權？這會影響所有裝置。下次上傳需重新授權，已上傳的圖片會保留。'))return;
 busy=true;forgetGitHub.disabled=true;
 status.textContent='正在清除 M4 授權…';
 try{
  await admin('githubImageForget',{token});
  status.textContent='已清除 M4 授權，下次上傳時可重新設定。';
 }catch(e){status.textContent=e.message||'未能清除 M4 授權。';}
 finally{busy=false;forgetGitHub.disabled=false;}
};
document.getElementById('logout').onclick=()=>lock();
document.getElementById('reuseAdmin').onclick=async()=>{
 const saved=localStorage.getItem('jiwu_supabase_test_admin_auth_token_trusted')||sessionStorage.getItem('jiwu_supabase_test_admin_auth_token');
 if(!saved){error.textContent='這台裝置沒有已儲存的後台登入，請輸入後台密碼';return;}
 error.textContent='驗證後台登入中…';
 try{await admin('authCheck',{token:saved});token=saved;sessionStorage.setItem(KEY,token);error.textContent='';unlock();}catch(e){error.textContent=e.message;}
};
document.getElementById('toolLoginForm').onsubmit=async e=>{
 e.preventDefault();const input=document.getElementById('toolPassword'),button=e.target.querySelector('button');button.disabled=true;error.textContent='登入中…';
 try{const data=await admin('authLogin',{password:input.value,trusted:false});token=data.token;sessionStorage.setItem(KEY,token);input.value='';error.textContent='';unlock();}catch(e){error.textContent=e.message;}finally{button.disabled=false;}
};
if(new URLSearchParams(location.search).get('auth')==='parent'&&window.opener){
 setTimeout(()=>{if(!document.body.classList.contains('tools-authenticated'))document.documentElement.classList.remove('tools-restoring');},8000);
}else if(token)admin('authCheck',{token}).then(unlock).catch(e=>lock(e.message));
})();
