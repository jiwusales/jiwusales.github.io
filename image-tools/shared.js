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
   items.push({name,folder,path,sha,date,url:rawURL(path)});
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
 const current=()=>{if(!authenticated||token!==session)throw Error('請先登入');};
 let response;
 try{
  response=await fetch(API+path,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+session},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
 }catch(e){
  if(!['TypeError','NetworkError','TimeoutError','AbortError'].includes(e.name))throw e;
 }
 current();
 if(response?.status===401){lock('登入已失效，請重新登入');throw Error('登入已失效，請重新登入');}
 if(!response||response.status===429||response.status===408||response.status>=500){
  const result=await (path==='/history'?publicHistory(body):publicSource(body));
  current();
  return result;
 }
 const data=await response.json();
 current();
 if(!response.ok)throw Error(data.error||'操作失敗');
 if(path==='/history'&&Array.isArray(data.items))for(const item of data.items){
  if(imagePath(item.path))item.url=rawURL(item.path);
 }
 return data;
}

async function request(path,body){
 if(!authenticated)throw Error('請先登入');
 if(path==='/history'||path==='/source')return readImageData(path,body||{});
 if(path==='/upload'&&busy)throw Error('圖片正在上傳，請稍候');
 if(path==='/upload')busy=true;
 try{
 const res=await fetch(API+path,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify(body||{}),signal:AbortSignal.timeout(90000)});
 const data=await res.json();if(res.status===401)lock('登入已失效，請重新登入');if(!res.ok)throw Error(data.error||'操作失敗');return data;
 }finally{if(path==='/upload')busy=false;}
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
