/* Keep each tool document alive; navigation changes only the workspace below the header. */
(()=>{
 'use strict';
 const HEADER='.tool-header';
 const names={index:'圖片管理',remove:'圖片去背',create:'圖片製作'};
 const version={index:'20261230-persistent-tabs-1',remove:'20261230-persistent-tabs-1',create:'20261230-persistent-tabs-1'};
 function toolFor(path){const match=path.match(/\/(index|remove|create)\.html$/i);return match?match[1].toLowerCase():path.endsWith('/image-tools/')?'index':'';}
 const here=toolFor(location.pathname);if(!here)return;
 const header=document.querySelector(HEADER);if(!header)return;
 const embedded=new URLSearchParams(location.search).get('jiwuPane')==='1'&&window.parent!==window;
 if(embedded){
  try{
   const host=window.parent.jiwuPaneHost;
   if(!host||window.parent.location.origin!==location.origin)throw Error('invalid parent');
   document.documentElement.classList.add('jiwu-tool-pane');
   window.jiwuOpenHistoryFromManager=(ticket,state)=>host.openHistory(window,ticket,state);
   window.jiwuReturnHistoryToManager=()=>host.returnHistory(window);
   window.jiwuRevealToolPane=()=>host.reveal(window);
   window.addEventListener('tools-locked',()=>host.childLocked(window));
   return;
  }catch{document.documentElement.classList.remove('jiwu-tool-pane');}
 }
 const frames=new Map(),inerted=new Set();let active=here,originalScroll=0,changing=false,historySource=null;
 const base=new URL('./',location.href);
 const links=[...header.querySelectorAll('nav a')].filter(a=>{try{return new URL(a.href).origin===location.origin&&!!toolFor(new URL(a.href).pathname)}catch{return false}});
 const updateHeader=()=>{
  for(const link of links){const kind=toolFor(new URL(link.href).pathname);if(kind===active)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
  document.title=names[active]+'｜JIWU';
  const mode=document.getElementById('topLanSwitch');
  if(mode)try{const u=new URL(mode.href);if(/\/image-tools\/(?:index|remove|create)\.html$/.test(u.pathname)){u.pathname=u.pathname.replace(/(?:index|remove|create)\.html$/,active+'.html');mode.href=u.href;}}catch{}
 };
 function layout(){document.documentElement.style.setProperty('--jiwu-pane-top',Math.max(0,header.getBoundingClientRect().bottom)+'px');}
 new ResizeObserver(layout).observe(header);window.addEventListener('resize',layout);layout();
 function setOriginalHidden(hide){
  document.documentElement.classList.toggle('jiwu-host-away',hide);
  document.body.classList.toggle('jiwu-host-away',hide);
  if(hide){for(const node of document.body.children){
    if(node===header||node.id==='toolLogin'||node.matches('script,style,.jiwu-tool-frame'))continue;
    if(!node.inert){node.inert=true;inerted.add(node);}
  }}else{for(const node of inerted)node.inert=false;inerted.clear();}
 }
 function getFrame(kind){
  if(kind===here)return null;if(frames.has(kind))return frames.get(kind);
  const frame=document.createElement('iframe');frame.className='jiwu-tool-frame';frame.dataset.kind=kind;frame.dataset.active='false';
  frame.title=names[kind];frame.setAttribute('aria-hidden','true');frame.inert=true;
  frame.setAttribute('allow','clipboard-read; clipboard-write');
  const target=new URL(kind+'.html',base);target.searchParams.set('v',version[kind]);target.searchParams.set('jiwuPane','1');frame.src=target.href;
  frames.set(kind,frame);document.body.append(frame);
  return frame;
 }
 const view=kind=>kind===here?window:getFrame(kind).contentWindow;
 function known(source){if(source===window)return here;for(const [kind,frame] of frames)if(frame.contentWindow===source)return kind;return '';}
 function activate(kind,{record=true,focus=true}={}){
  if(!names[kind])return false;
  if(active===kind){updateHeader();return true;}
  if(kind!==here)getFrame(kind);
  if(active===here)originalScroll=window.scrollY;
  active=kind;setOriginalHidden(kind!==here);
  for(const [name,frame] of frames){const on=name===kind;frame.dataset.active=String(on);frame.inert=!on;frame.setAttribute('aria-hidden',String(!on));}
  layout();updateHeader();
  if(kind===here){window.scrollTo(0,originalScroll);if(focus)window.focus();}
  else if(focus){const frame=frames.get(kind);try{frame.focus();frame.contentWindow.focus();}catch{}}
  if(record){try{history.pushState({...history.state,jiwuToolPane:kind},'',location.href);}catch{}}
  return true;
 }
 try{history.replaceState({...history.state,jiwuToolPane:here},'',location.href);}catch{}
 window.addEventListener('popstate',e=>{if(names[e.state?.jiwuToolPane])activate(e.state.jiwuToolPane,{record:false});});
 for(const link of links)link.addEventListener('click',e=>{
  if(e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey)return;
  const kind=toolFor(new URL(link.href).pathname);if(!kind||!window.jiwuTools?.authenticated)return;
  e.preventDefault();activate(kind);
 });
 function reset(){
  if(changing)return;changing=true;
  try{for(const frame of frames.values())frame.remove();frames.clear();historySource=null;active=here;setOriginalHidden(false);updateHeader();}
  finally{changing=false;}
 }
 window.addEventListener('tools-locked',reset);
 // Close in-memory sessions when the shared, authenticated session expires.
 function childLocked(source){
  if(!known(source)||changing)return;
  if(window.jiwuTools?.parentEditor)return; // Delegated opener is not a general-purpose login.
  if(window.jiwuTools?.authenticated&&!sessionStorage.getItem('jiwu_image_tools_session'))document.getElementById('logout')?.click();
 }
 async function waitForHistory(kind){
  const until=Date.now()+15000;
  while(Date.now()<until){try{const w=view(kind);if(typeof w.jiwuOpenHistoryPane==='function'&&w.jiwuTools?.authenticated)return w;}catch{}await new Promise(r=>setTimeout(r,100));}
  return null;
 }
 async function openHistory(source,ticket,state){
  if(known(source)!=='index')return {handled:false};
  if(here==='remove'&&window.jiwuTools?.parentEditor)return {handled:true,message:'目前去背是由商品卡開啟，請先完成或關閉此商品修圖。'};
  activate('remove');
  const w=await waitForHistory('remove');
  if(!w){activate('index',{record:false});return {handled:true,message:'去背工具暫時無法登入或載入，請稍後再試。'};}
  try{const result=await w.jiwuOpenHistoryPane(ticket,state);if(result?.ok){historySource=source;return {handled:true,message:'已載入「'+ticket.name+'」，原圖片管理畫面保留。'};}
   activate('index',{record:false});return {handled:true,message:result?.message||'去背工具尚有未完成圖片，已保留原本畫面。'};
  }catch(e){activate('index',{record:false});return {handled:true,message:String(e.message||'載入圖片失敗')};}
 }
 function returnHistory(source){
  if(known(source)!=='remove'||!historySource||known(historySource)!=='index')return false;
  historySource=null;activate('index',{record:false});return true;
 }
 function reveal(source){const kind=known(source);if(kind)activate(kind,{record:false});}
 window.jiwuPaneHost={openHistory,returnHistory,reveal,childLocked};
 window.jiwuOpenHistoryFromManager=(ticket,state)=>openHistory(window,ticket,state);
 window.jiwuReturnHistoryToManager=()=>returnHistory(window);
 window.jiwuRevealToolPane=()=>reveal(window);
 updateHeader();
})();
