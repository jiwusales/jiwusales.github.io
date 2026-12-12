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
function lock(message=''){authenticated=false;token='';sessionStorage.removeItem(KEY);document.body.classList.remove('tools-authenticated');document.documentElement.classList.remove('tools-restoring');error.textContent=message;}
async function admin(action,params={}){
 const res=await fetch(AUTH,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...params}),signal:AbortSignal.timeout(25000)});
 const data=await res.json();if(!res.ok||!data.ok)throw Error(data.error||'登入服務暫時無法使用');return data;
}
// Only authenticated reads can use the public repository. Never forward request headers or search terms.
const rawImages='https://raw.githubusercontent.com/jiwusales/imgh/main/';
const publicTree='https://api.github.com/repos/jiwusales/imgh/git/trees/main?recursive=1';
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
let publicList,publicReadAt=0,pendingList;
async function readImageList(refresh){
 if(pendingList)return pendingList;
 if(publicList&&!refresh&&Date.now()-publicReadAt<120000)return publicList;
 pendingList=(async()=>{
  const tree=await (await publicGet(publicTree)).json();
  if(tree.truncated||!Array.isArray(tree.tree))throw Error('無法取得完整的圖片清單');
  const index=tree.tree.find(entry=>entry.type==='blob'&&entry.path==='.jiwu-image-index.json');
  const query=blobID.test(index?.sha)?'?v='+index.sha:'';
  const {dates}=await (await publicGet(rawImages+'.jiwu-image-index.json'+query)).json();
  if(!dates||typeof dates!=='object')throw Error('暫時無法讀取圖片日期');
  const items=[];
  for(const {type,path,sha} of tree.tree){
   if(type!=='blob'||!imagePath(path)||!blobID.test(sha))continue;
   const name=path.split('/').pop(),folder=path.split('/')[0];
   const date=/^20\d{2}-\d{2}-\d{2}$/.test(dates[path])?dates[path]:fileDate(name);
   items.push({name,folder,path,sha,date,url:window.jiwuImageURL(rawURL(path))});
  }
  items.sort((a,b)=>b.date.localeCompare(a.date)||b.name.localeCompare(a.name));
  publicReadAt=Date.now();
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
async function publicSource({path,sha}){
 if(!imagePath(path)||path.split('/').length!==2||typeof sha!=='string'||!blobID.test(sha))throw Error('圖片資料不正確，請重新查詢');
 const res=await publicGet(rawURL(path)+'?v='+sha);
 const bytes=await res.arrayBuffer();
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

// A direct upload can be started by the LAN editor or by the HTTPS image tools.
// The opener only gets image paths and receipts. No GitHub token crosses this channel.
const launchGitHubImages=(()=>{
 const origin='https://jiwusales.github.io',raw='https://raw.githubusercontent.com/jiwusales/imgh/main/';
 const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
 let popup,port,active=false;
 function forget(){port?.close();port=null;popup=null;}
 function shutdown(){try{port?.postMessage({kind:'disconnect'});}catch{}forget();}
 window.addEventListener('pagehide',shutdown);
 document.getElementById('logout')?.addEventListener('click',shutdown);
 async function openWindow(url){
  const show=()=>window.open(url,'_blank','popup,width=490,height=660,resizable,scrollbars');
  const opened=show();
  if(opened)return opened;
  return new Promise((resolve,reject)=>{
   const box=document.createElement('dialog');
   box.style.cssText='border:none;border-radius:16px;max-width:min(360px,88vw);padding:24px;color:#453c34';
   const title=document.createElement('p');
   title.textContent='請開啟 GitHub 上傳視窗，將圖片存入 jiwusales/imgh。';
   const ok=document.createElement('button'),cancel=document.createElement('button');
   ok.type=cancel.type='button';ok.textContent='開啟 GitHub 上傳';cancel.textContent='取消';
   for(const b of [ok,cancel])b.style.cssText='cursor:pointer;padding:10px 16px;border:0;border-radius:10px;margin:6px;font:inherit';
   ok.style.background='#53697f';ok.style.color='#fff';
   const stop=()=>{box.close();box.remove();reject(Error('已取消上傳，請保留圖片。'));};
   ok.onclick=()=>{const w=show();if(!w){title.textContent='請允許這個網站開啟彈出式視窗，再按一次。';return;}box.close();box.remove();resolve(w);};
   cancel.onclick=stop;box.oncancel=stop;box.append(title,ok,cancel);document.body.append(box);box.showModal();
  });
 }
 async function connect(){
  if(port&&popup&&!popup.closed)return;
  forget();
  const id=random();
  const url=new URL('/amnbk/cutout/github-upload.html',origin);
  url.searchParams.set('v','20261212-github-direct-1');
  url.hash=new URLSearchParams({id,source:location.origin}).toString();
  popup=await openWindow(url.href);
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>fail('GitHub 上傳視窗未回應，請重試。'),30000);
   const closed=setInterval(()=>{if(!popup||popup.closed)fail('已關閉上傳視窗。');},500);
   function clean(){clearTimeout(timer);clearInterval(closed);window.removeEventListener('message',listen);}
   function fail(msg){clean();forget();reject(Error(msg));}
   function listen(event){
    if(event.origin!==origin||event.source!==popup||event.data?.kind!=='jiwu-gh-ready'||event.data.id!==id)return;
    clean();
    const channel=new MessageChannel();
    port=channel.port1;
    try{popup.postMessage({kind:'jiwu-gh-connect',id},origin,[channel.port2]);resolve();}
    catch{fail('無法連接 GitHub 上傳視窗。');}
   }
   window.addEventListener('message',listen);
  });
 }
 function valid(result,options){
  if(!result||typeof result.path!=='string'||!/^[0-9a-f]{40}$/.test(result.sha))return false;
  if(options.path!=null){
   if(result.path!==options.path||!/^(images|images_1350)\/[^/\\\x00-\x1f]+\.(?:png|jpe?g|gif|webp)$/i.test(result.path))return false;
  }else if(!/^images\/jwimg_\d{8}_\d{6}_[0-9a-f]{40}\.(png|jpg|webp)$/.test(result.path)||!result.path.includes('_'+result.sha+'.'))return false;
  const expected=raw+result.path.split('/').map(encodeURIComponent).join('/');
  return result.url===expected||!!options.path&&result.url===expected+'?v='+result.sha;
 }
 async function send(dataUrls,options={}){
  if(active)throw Error('正在上傳，請稍候。');
  if(!Array.isArray(dataUrls)||!dataUrls.length||dataUrls.length>40)throw Error('請選 1 至 40 張圖片。');
  if((options.path!=null||options.sha!=null)&&dataUrls.length!==1)throw Error('一次只能覆蓋一張圖片。');
  active=true;
  try{
   await connect();
   const bridge=port,w=popup,job=random(),urls=Array(dataUrls.length).fill('');
   urls.details=Array(dataUrls.length).fill(null);
   return await new Promise((resolve,reject)=>{
    let ended=false;
    const done=(error='',drop=false)=>{
     if(ended)return;
     ended=true;clearInterval(watch);clearTimeout(expiry);bridge.onmessage=null;
     if(drop)forget();
     urls.error=error;
     if(error&&!urls.some(Boolean))reject(Error(error));else resolve(urls);
    };
    const expiry=setTimeout(()=>done('上傳等候逾時，未完成的圖片可重試。',true),20*60*1000);
    const watch=setInterval(()=>{if(w.closed||bridge!==port)done('上傳視窗已關閉，請保留未完成的圖片。',true);},500);
    bridge.onmessage=e=>{
     const m=e.data;
     if(!m||m.job!==job)return;
     if(m.kind==='saved'){
      if(!Number.isInteger(m.i)||m.i<0||m.i>=urls.length||urls[m.i]||!valid(m.result,options)){
       done('GitHub 回傳的圖片網址無效。',true);return;
      }
      urls[m.i]=m.result.url;urls.details[m.i]=m.result;
      try{options.onSaved?.(m.i,m.result);}catch{}
     }else if(m.kind==='done'){
      done(typeof m.error==='string'&&m.error?m.error.slice(0,180):urls.includes('')?'部分圖片尚未上傳。':'');
     }else if(m.kind==='focus'){try{w.focus();}catch{}}
    };
    try{bridge.postMessage({kind:'upload',job,dataUrls,options:{path:options.path,sha:options.sha,stamps:options.stamps}});}
    catch{done('無法傳送圖片，請重試。',true);}
   });
  }finally{active=false;}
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
document.querySelectorAll('.tool-header a').forEach(a=>{if(new URL(a.href).pathname===location.pathname||(location.pathname.endsWith('/')&&a.pathname.endsWith('/index.html')))a.setAttribute('aria-current','page');});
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
if(token)admin('authCheck',{token}).then(unlock).catch(e=>lock(e.message));
})();
