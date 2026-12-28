import {app} from './firebase-config.js';
import {getAuth,onAuthStateChanged,createUserWithEmailAndPassword,signInWithEmailAndPassword,signOut} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {getFirestore,doc,collection,setDoc,getDocFromServer,runTransaction,onSnapshot,addDoc,updateDoc,deleteDoc,serverTimestamp,writeBatch} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
const auth=getAuth(app),db=getFirestore(app),$=id=>document.getElementById(id);
let family='',stop=[],items=[];

let generation=0, itemStop=null;let extraPage='shop',memoFilter='',memoEditing=null;
const status=t=>{$('status').textContent=t;$('status').hidden=t==='家族リストに接続しました。'||t==='保存中…';$('loading').hidden=!/中…$|確認しています…$/.test(t)||document.body.classList.contains('connected');if(/しました。$/.test(t)&&!$('status').hidden)toast(t)}
function message(e){
 return ({
 'permission-denied':'読み書きが許可されていません。ログイン中のアカウントと家族IDを確認してください。',
 'unavailable':'サーバーに接続できません。通信復帰後に再確認してください。',
 'auth/invalid-credential':'メールアドレスか個人パスワードが違います。',
 'auth/email-already-in-use':'登録済みです。ログインを選んでください。',
 'auth/invalid-email':'メールアドレスを確認してください。',
 'auth/weak-password':'個人パスワードは6文字以上にしてください。',
 'auth/network-request-failed':'通信できません。接続を確認してください。'
 })[e.code]||(e.code?'処理に失敗しました（'+e.code+'）':e.message)
}
const err=e=>{status(message(e));toast(message(e))}
const run=fn=>async function(){
 const v=generation
 this.disabled=true
 try{await fn()}catch(e){if(v===generation)err(e)}finally{this.disabled=false}
}
const hash=async(s)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(x=>x.toString(16).padStart(2,'0')).join('');
const base=()=>doc(db,'families',family);
const sub=(name)=>collection(base(),name);

function hideItems(){extraPage='shop';for(const id of ['memopage','moneypage','parentrole'])$(id).hidden=true;for(const id of ['memoform','moneyform','moneyhistorydialog'])$(id).close();
 document.body.classList.remove('connected','settings');$('options').hidden=true;resetYT();purge();delete $('tabs').dataset.names;$('options').innerHTML=svg('gear');$('options').setAttribute('aria-label','オプション');$('navshop').setAttribute('aria-pressed','true');$('navyt').setAttribute('aria-pressed','false');
 itemStop?.();itemStop=null;items=[]
 $('shopping').hidden=true
 $('items').replaceChildren()
}
function clear(){
 ++generation
 stop.splice(0).forEach(fn=>fn())
 hideItems()
 $('admin').hidden=true
 $('manual').hidden=false;$('manualOut').replaceChildren()
 $('join').hidden=false
 $('requests').replaceChildren()
 $('members').replaceChildren()
 $('receipt').textContent=''
 $('direct').replaceChildren()
 $('target').value='';$('code').value='';$('approval').replaceChildren()
}
const valid=id=>/^[A-Za-z0-9_-]{20,128}$/.test(id)
const key=id=>'family:'+id
const account=fn=>run(()=>fn(auth,$('email').value.trim(),$('accountpass').value))
$('register').onclick=account(createUserWithEmailAndPassword)
$('login').onclick=account(signInWithEmailAndPassword)
$('logout').onclick=run(()=>signOut(auth))
$('host').onclick=run(async()=>{
 const id=auth.currentUser.uid,p=$('shared').value
 if(p.length<12)throw Error('共有パスワードを12文字以上で入力してください。')
 const v=generation,ref=doc(db,'families',id)
 const old=await getDocFromServer(ref)
 if(v!==generation)return
 if(old.exists()&&!await agree('現在の家族の共有パスワードを変更しますか？'))return
 await setDoc(ref,{proof:await hash(id+':'+p)},{merge:true})
 if(v===generation)enter(id)
})
$('join').onclick=run(async()=>{
 const id=$('family').value.trim(), uid=auth.currentUser.uid
 const name=$('name').value.trim(),p=$('shared').value,v=generation
 if(!valid(id)||id===uid)throw Error('ホストから届いた招待リンクで家族IDを確認してください。')
 if(!name||p.length<12)throw Error('名前と12文字以上の共有パスワードを入力してください。')
 const ref=doc(db,'families',id,'requests',uid)
 status('参加申請を送信中…')
 const proof=await hash(id+':'+p)
 if(v!==generation)return
 await setDoc(ref,{name,proof})
 if(v===generation){history.replaceState(null,'',location.pathname+location.search);enter(id)}
})
function watch(ref,show,fail=err){
 const v=generation
 stop.push(onSnapshot(ref,{includeMetadataChanges:true},s=>{
  if(v===generation)show(s)
 },e=>{if(v===generation)fail(e)}))
}
const fresh=s=>!s.metadata.fromCache&&!s.metadata.hasPendingWrites
function button(label,fn){
 const b=document.createElement('button')
 b.textContent=label;if(label==='削除'){b.innerHTML="<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7\"/></svg>";b.setAttribute('aria-label','削除')}b.onclick=run(fn);return b
}
async function copy(value){
 try{await navigator.clipboard.writeText(value);status('コピーしました。家族だけに送ってください。')}
 catch{await ask('長押ししてコピーしてください',value)}
}
$('invite').onclick=run(()=>copy(new URL('./index.html?v=2.21#family='+family,location.href).href))
$('refresh').onclick=run(()=>enter(family))

// One-time response for the host. The shared password and stored verifier stay out of the code.
const enc=new TextEncoder()
const pack=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
const unpack=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
const signingKey=proof=>crypto.subtle.importKey('raw',enc.encode(proof),{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])
async function makeCode(id,uid,name,proof){
 const body=pack(enc.encode(JSON.stringify([id,uid,name,Date.now(),pack(crypto.getRandomValues(new Uint8Array(16)))])))
 const sig=await crypto.subtle.sign('HMAC',await signingKey(proof),enc.encode('FS23.'+body))
 return 'FS23.'+body+'.'+pack(new Uint8Array(sig))
}
$('manual').onclick=run(async()=>{
 const id=$('family').value.trim(),uid=auth.currentUser.uid,v=generation
 const name=$('name').value.trim(),p=$('shared').value
 if(!valid(id)||id===uid)throw Error('ホストの招待リンクから開いてください。')
 if(!name||p.length<12)throw Error('名前と12文字以上の共有パスワードを入力してください。')
 const code=await makeCode(id,uid,name,await hash(id+':'+p))
 if(v!==generation)return
 localStorage.setItem(key(uid),id)
 enter(id)
 $('manualOut').replaceChildren(button('作成した承認コードをコピー',()=>copy(code)),' 15分以内にホストに送ってください。承認後、自動で買い物リストが開きます。')
})
function parseCode(input){
 try{
  const code=input.replace(/\s/g,'')
  if(!/^FS23\.[\w-]{1,1000}\.[\w-]{43}$/.test(code))throw Error()
  const [,body,sig]=code.split('.')
  const [id,uid,name,time,nonce]=JSON.parse(new TextDecoder().decode(unpack(body)))
  if(!valid(id)||!valid(uid)||id===uid||typeof name!=='string'||!name.trim()||name.length>40||!Number.isSafeInteger(time)||!/^[-\w]{22}$/.test(nonce))throw Error()
  return {id,uid,name,time,nonce,body,sig}
 }catch{throw Error('家族側の「承認コードをコピー」で取得した全文を貼り付けてください。')}
}
async function checkCode(c,host){
 if(!host.exists()||c.id!==auth.currentUser.uid)throw Error('申請先の家族IDが違います。この画面の招待リンクを家族に送ってください。')
 if(Date.now()-c.time>900000||c.time>Date.now()+120000)throw Error('有効期限切れです。家族側で新しいコードを作成してください。')
 const data=host.data()
 if(data.usedCodes?.[c.nonce])throw Error('このコードはすでに使用済みです。')
 const ok=await crypto.subtle.verify('HMAC',await signingKey(data.proof),unpack(c.sig),enc.encode('FS23.'+c.body))
 if(!ok)throw Error('共有パスワードが違うか、コードが破損しています。')
}
$('verify').onclick=run(async()=>{
 const out=$('approval'),root=base(),v=generation
 out.textContent='確認中…'
 try{
  const c=parseCode($('code').value)
  await checkCode(c,await getDocFromServer(root))
  if(v!==generation)return
  const member=doc(root,'members',c.uid),req=doc(root,'requests',c.uid)
  out.replaceChildren(c.name+' さん（番号末尾 '+c.uid.slice(-5)+'）本人から届いたコードだけ承認してください。',button('この家族を承認',async()=>{
   if(v!==generation||!await agree(c.name+' さんと買い物リストを共有しますか？'))return
   try{
    await runTransaction(db,async tx=>{
     const host=await tx.get(root)
     await checkCode(c,host)
     const existing=await tx.get(member),pending=await tx.get(req)
     if(existing.exists())throw Error('すでに登録されています。')
     const used=Object.fromEntries(Object.entries(host.data().usedCodes||{}).filter(([,t])=>t>Date.now()-1800000))
     used[c.nonce]=Date.now()
     tx.update(root,{usedCodes:used})
     tx.set(member,{name:c.name})
     if(pending.exists())tx.delete(req)
    })
    if(v===generation){out.textContent='承認しました。家族側で買い物リストが開きます。';$('code').value=''}
   }catch(e){out.textContent=message(e)}
  }))
 }catch(e){if(v===generation)out.textContent=message(e)}
})
$('code').oninput=()=>$('approval').replaceChildren()

function requestRow(d,proof){
 const data=d.data(),row=document.createElement('p'),root=base()
 const ok=!!proof&&data.proof===proof
 row.textContent=data.name+'（申請番号末尾 '+d.id.slice(-5)+'）'+(ok?'':'共有パスワード不一致')
 const decide=async approve=>{
  if(!await agree(data.name+' さんの申請を'+(approve?'承認':'拒否')+'しますか？'))return
  await runTransaction(db,async tx=>{
   const latest=await tx.get(d.ref)
   if(!latest.exists()||latest.data().proof!==data.proof||latest.data().name!==data.name)
    throw Error('申請が変更されました。再確認してください。')
   if(approve){
    const host=await tx.get(root)
    if(!host.exists()||host.data().proof!==data.proof)throw Error('共有パスワードが一致しません。')
    tx.set(doc(root,'members',d.id),{name:data.name})
   }
   tx.delete(d.ref)
  })
  $('direct').replaceChildren()
  status(approve?'承認しました。':'拒否しました。')
 }
 if(ok)row.append(button('承認',()=>decide(true)))
 row.append(button('拒否',()=>decide(false)))
 return row
}
function hostView(id){
 $('admin').hidden=false;$('familyid').textContent=id;$('manual').hidden=true;$('manualOut').replaceChildren();$('join').hidden=true
 const box=$('requests'),members=$('members')
 box.textContent=members.textContent='サーバーに確認中…'
 let proof,requests,started=false
 function draw(){
  if(!requests||!proof)return
  box.replaceChildren()
  if(requests.empty)box.textContent='参加申請は0件です。家族から届いた承認コードでも登録できます。'
  requests.forEach(d=>box.append(requestRow(d,proof)))
 }
 watch(base(),s=>{
  if(!fresh(s))return
  if(!s.exists()){clear();status('ホスト登録を行ってください。');return}
  proof=s.data().proof
  if(!started){started=true;showItems()}
  draw()
 })
 watch(sub('requests'),s=>{
  if(!fresh(s)){requests=null;box.textContent='申請をサーバーに確認中…';return}
  requests=s;draw()
 },e=>{requests=null;box.textContent=message(e)})
 watch(sub('members'),s=>{
  if(!fresh(s))return
  members.replaceChildren()
  if(s.empty)members.textContent='まだ登録されていません。'
  s.forEach(d=>members.append(button(d.data().name+' の登録解除',async()=>{
   if(await agree('登録を解除しますか？'))await deleteDoc(d.ref)
  })))
 },e=>members.textContent=message(e))
 $('lookup').onclick=run(async()=>{
  const uid=$('target').value.trim(),v=generation
  if(!valid(uid))throw Error('家族の申請番号を貼り付けてください。')
  const d=await getDocFromServer(doc(sub('requests'),uid))
  if(v===generation)$('direct').replaceChildren(d.exists()?requestRow(d,proof):'この家族IDには該当する申請がありません。招待リンクを送り直してください。')
 })
}
function enter(id){
 clear()
 const uid=auth.currentUser.uid
 family=id
 $('family').value=id;$('shared').value=''
 status('家族の登録状況を確認中…')
 if(id===uid){localStorage.setItem(key(uid),id);hostView(id);return}
 let member,request,active=false
 function update(){
  if(member){
   if(!active){active=true;$('receipt').replaceChildren();$('manual').hidden=true;$('manualOut').replaceChildren();$('join').hidden=true;showItems()}
   return
  }
  if(active){active=false;hideItems();$('manual').hidden=false;$('join').hidden=false}
  const box=$('receipt');box.replaceChildren()
  if(member===undefined||request===undefined){status('登録状況をサーバーに確認中…');return}
  if(request){
   status('申請の保存を確認しました。ホストの承認待ちです。')
   box.append('申請先 '+id+' ',button('承認コードをコピー',async()=>{
    const code=await makeCode(id,uid,request.name,request.proof)
    await copy(code)
   }),' コードは15分間有効です。ホストだけに送ってください。',button('申請番号をコピー',()=>copy(uid)))
   if(!$('name').value)$('name').value=request.name
  }else status($('manualOut').childElementCount?'コードによる承認待ちです。':'現在、参加申請はありません。招待リンクから申請できます。')
 }
 function fail(e){clear();err(e)}
 watch(doc(sub('members'),uid),s=>{
  if(!fresh(s))return
  member=s.exists()
  if(member)localStorage.setItem(key(uid),id)
  update()
 },fail)
 watch(doc(sub('requests'),uid),s=>{
  if(!fresh(s))return
  request=s.data()||null
  if(request)localStorage.setItem(key(uid),id)
  update()
 },fail)
}
function showItems(){
 hideItems()
 const v=generation
 status('買い物リストを確認中…')
 itemStop=onSnapshot(sub('items'),{includeMetadataChanges:true},s=>{
  if(v!==generation||!itemStop)return
  if(s.metadata.fromCache&&!document.body.classList.contains('connected'))return
  $('shopping').hidden=document.body.classList.contains('yt');document.body.classList.add('connected');$('options').hidden=false;$('bottomnav').hidden=false
  status(s.metadata.hasPendingWrites?'保存中…':s.metadata.fromCache?'通信の復帰待ちです。':'家族リストに接続しました。');if(pending&&fresh(s))toast('保存しました');pending=s.metadata.hasPendingWrites
  items=s.docs.map(d=>({...d.data(),id:d.id}));syncTabs();render();drawFavorites();drawYT();drawFamilyExtras();showExtraScreen()
 },e=>{if(v===generation){hideItems();err(e)}})
}
const paths={
bag:'M3 7h18l-1 14H4L3 7m5 2V6a4 4 0 0 1 8 0v3',
play:'M8 4l13 8-13 8Z',
gear:'M9 3l.5-1h5l.6 2.5 2 1.2 2.6-.6 2.2 4-1.9 2v2l1.9 2-2.2 4-2.6-.7-2 1.2-.6 2.4h-5L9 19.6l-2.2-1.2-2.5.7-2.2-4 1.9-2v-2l-1.9-2 2.2-4 2.5.6L9 4.5ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
close:'M5 5l14 14M19 5 5 19',plus:'M4 12h16M12 4v16',star:'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z',
leaf:'M4 18Q0 6 21 3q0 21-17 15Zm-2 4L15 10',food:'M4 3v6q3 5 6 0V3M7 3v18M20 3q-6 2-5 11h5m0-11v18',
home:'M2 11l10-9 10 9M5 9v12h14V9M10 21v-7h4v7',
box:'M3 7l9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5m-9 5v10',
folder:'M2 5h8l2 3h10v12H2Z',lock:'M5 10h14v11H5Zm3 0V7a4 4 0 0 1 8 0v3m-4 5v2',
back:'M20 12H4l7-7M4 12l7 7',edit:'M3 21l1-5L17 3l4 4L8 20Zm11-15 4 4',
shuffle:'M3 6h3c5 0 7 12 12 12h3l-3-3m0 6 3-3M3 18h3l3-3m6-7 3-2h3l-3-3m0 6 3-3',
queue:'M3 5h18M3 11h8M3 17h8m4-6 7 5-7 5Z',
user:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0',
users:'M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 21a7 6 0 0 1 14 0M17 5q6 3 0 7m1 4q4 1 4 5',
key:'M13 14a6 6 0 1 1 2-8l7 0v4h-3v3h-4Z',
sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
moon:'M20 15A9 9 0 0 1 9 3a9.5 9.5 0 1 0 11 12Z',phone:'M6 2h12v20H6Zm5 17h2',
refresh:'M21 4v6h-6m6 0a9 9 0 1 0-1 7',tabs:'M2 5h20v14H2ZM9 5v14m6-14v14'}
function svg(k){return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[k]+'"/></svg>'}
function el(tag,cls='',s=''){const e=document.createElement(tag);e.className=cls;e.textContent=s;return e}
function decorate(b,k,only=false){if(only){b.setAttribute('aria-label',b.textContent);b.textContent=''}b.insertAdjacentHTML('afterbegin',svg(k))}
for(const [id,k] of Object.entries({options:'gear',navyt:'play',navshop:'bag',openfav:'star',add:'plus',ytback:'back',ytfolder:'folder',ytadd:'plus',ytshuffle:'shuffle',ytfrom:'queue',opentabs:'tabs',ytapikey:'key',ytrefreshmeta:'refresh',invite:'users',refresh:'refresh',login:'user'})){
 const b=$(id);b.querySelector('svg')?.remove();decorate(b,k)
}
document.querySelectorAll('[data-icon]').forEach(b=>decorate(b,b.dataset.icon))
let toastTimer
function toast(s){
 const t=$('toast');(document.querySelector('dialog[open]')||document.body).append(t)
 t.textContent=s;t.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.hidden=true,2400)
}
function ask(title,value='',yes=false){
 return new Promise(resolve=>{
 const session=generation,d=el('dialog','ask'),f=el('form'),input=el('input'),cancel=el('button','','キャンセル'),ok=el('button','primary',yes?'実行':'決定')
 f.append(el('h3','',title));input.type=/パスワード|APIキー/.test(title)?'password':'text';input.value=value;input.autocomplete='off'
 input.setAttribute('aria-label',title);if(!yes)f.append(input);d.setAttribute('aria-label',title)
 cancel.type='button';cancel.onclick=()=>dismiss(d);f.append(cancel,ok);d.append(f);document.body.append(d)
 f.onsubmit=e=>{e.preventDefault();dismiss(d,'yes')}
 d.onclose=()=>{d.remove();resolve(session===generation&&d.returnValue==='yes'?(yes||input.value):null)}
 d.showModal();if(!yes){input.focus();input.select()}
 })
}
const agree=t=>ask(t,'',true)
function dismiss(d,value=''){
 if(reduced()||!d.animate){d.close(value);return}
 if(d.dataset.closing)return
 d.dataset.closing='1'
 d.animate([{opacity:1},{opacity:0,transform:'translateY(5px)'}],{duration:105}).finished.finally(()=>{
 delete d.dataset.closing
 if(d.open)d.close(value)
 })
}
function purge(){
 document.querySelectorAll('dialog[open]').forEach(d=>d.close())
 $('ytfromrows').replaceChildren();$('ytrows').replaceChildren();$('collection').replaceChildren();$('ytcrumb').textContent='';$('favrows').replaceChildren();$('tabs').replaceChildren()
 $('toast').hidden=true;previous=null;lastYT=null;lastPath=null;pending=false
}
let previous=null,pending=false
function render(){
 const list=$('list').value.trim(),a=items.filter(x=>!x.tabMeta&&!x.favMeta&&!x.ytMeta&&x.list===list).sort(compareShopping)
 const left=a.filter(x=>!x.done).length,n=a.length-left,old=previous?.list===list?previous:null
 const box=$('items'),m=$('meter')
 m.max=a.length||1;m.value=n
 $('remaining').textContent=left?'あと '+left+' 品':n?'買い物完了！':'買い物リスト'
 $('bought').textContent='購入済み '+n+' / '+a.length
 $('progress').classList.toggle('complete',!!(old?.left&&!left&&n&&n>old.n))
 if(old&&JSON.stringify(old.a)===JSON.stringify(a))return
 previous={list,a,n,left};box.replaceChildren()
 if(!a.length)box.append(el('p','empty','商品を入力するか、お気に入りから追加できます。'))
 const before=new Map(old?.a.map(x=>[x.id,x.done]))
 for(const x of a){
 const r=el('article','product'+(x.done?' done':'')),c=el('input'),icon=el('span','category'),t=el('div','info')
 const k=({'食品':'food','日用品':'home','野菜・果物':'leaf'})[x.category]||'box'
 icon.classList.add(k);if(x.icon)icon.textContent=x.icon;else icon.innerHTML=svg(k)
 if(old&&!before.has(x.id))r.classList.add('added')
 if(x.done&&before.get(x.id)===false)r.classList.add('checked')
 c.type='checkbox';c.checked=x.done;c.setAttribute('aria-label',x.title+' 購入済み')
 c.onchange=run(()=>updateDoc(doc(sub('items'),x.id),{done:c.checked,actor:auth.currentUser.uid,updated:serverTimestamp()}))
 t.append(el('strong','',x.title),el('small','',[x.qty,x.category,x.note].filter(Boolean).join(' · ')))
 for(const target of [icon,t]){target.onclick=()=>openShopEdit(x);target.classList.add('shopeditable')}t.tabIndex=0;t.setAttribute('role','button');t.setAttribute('aria-label',x.title+' を編集');t.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openShopEdit(x)}};
 r.append(c,icon,t,button('削除',async()=>{if(await agree(x.title+' を削除しますか？'))await deleteDoc(doc(sub('items'),x.id))}))
 box.append(r)
 }
}
function drawTabs(){
 syncManageTab()
 const tabs=$('tabs')
 if(JSON.stringify(tabNames)!==tabs.dataset.names){
 tabs.dataset.names=JSON.stringify(tabNames)
 tabs.replaceChildren(...tabNames.map(n=>button(n,async()=>{$('list').value=n;drawTabs();render()})),el('i'))
 }
 localStorage.setItem('tab:'+family,$('list').value)
 for(const b of tabs.querySelectorAll('button'))b.setAttribute('aria-pressed',b.classList.toggle('active',b.textContent===$('list').value))
 align()
}
function align(){
 const t=$('tabs'),b=t.querySelector('.active')
 if(!b?.offsetWidth)return
 t.lastChild.style.cssText='width:'+b.offsetWidth+'px;transform:translateX('+b.offsetLeft+'px)'
 if(b.offsetLeft<t.scrollLeft||b.offsetLeft+b.offsetWidth>t.scrollLeft+t.clientWidth)t.scrollLeft=b.offsetLeft-12
}
new ResizeObserver(align).observe($('tabs'))
$('item').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('add').click()}

$('list').oninput=render;
$('add').onclick=run(async()=>{const title=$('item').value.trim();if(!title){$('item').focus();return}await addDoc(sub('items'),{title,qty:$('qty').value,category:$('category').value,note:$('note').value,list:$('list').value.trim(),done:false,actor:auth.currentUser.uid,updated:serverTimestamp()});$('item').value='';$('note').value=''});

async function restore(u){
 clear()
 const v=generation
 $('account').hidden=!!u;$('setup').hidden=!u;$('who').textContent=u?.email||''
 for(const id of ['shared','accountpass','family','name','item','note','qty'])$(id).value=''
 family=''
 if(!u){status('ログインしてください');return}
 const invite=new URLSearchParams(location.hash.slice(1)).get('family')
 if(valid(invite)&&invite!==u.uid){
  history.replaceState(null,'',location.pathname+location.search)
  $('family').value=invite
  if(localStorage.getItem(key(u.uid))===invite){enter(invite);return}
  status('招待先の家族IDを入力しました。名前と共有パスワードを入力してください。')
  return
 }
 const saved=localStorage.getItem(key(u.uid))
 if(valid(saved)){enter(saved);return}
 status('登録を確認しています…')
 try{
  const own=await getDocFromServer(doc(db,'families',u.uid))
  if(v!==generation)return
  const legacy=localStorage.getItem('family')
  if(own.exists())enter(u.uid)
  else if(valid(legacy)&&legacy!==u.uid)enter(legacy)
  else status('家族に参加するか、ホスト登録してください。')
 }catch(e){if(v===generation)err(e)}
}
onAuthStateChanged(auth,restore)
window.addEventListener('hashchange',()=>restore(auth.currentUser))
$('retry').onclick=run(()=>restore(auth.currentUser))

const metaId='__family_share_tabs_v24';
let tabNames=[],tabFamily='';
function syncTabs(){
 const meta=items.find(x=>x.id===metaId&&x.tabMeta===true);
 const names=meta&&Array.isArray(meta.tabs)?meta.tabs:['スーパー','Amazonセール'];
 tabNames=[...new Set([...names,...items.filter(x=>!x.tabMeta&&!x.favMeta&&!x.ytMeta).map(x=>x.list)].filter(x=>typeof x==='string'&&x.trim()))];
 if(!tabNames.length)tabNames=['スーパー'];
 if(tabFamily!==family){tabFamily=family;$('list').value=localStorage.getItem('tab:'+family)||tabNames[0]}
 if(!tabNames.includes($('list').value))$('list').value=tabNames[0];
 drawTabs();
}




async function changeTabs(names,oldName=null,newName=null){
 const root=base(),uid=auth.currentUser.uid;
 const affected=oldName?items.filter(x=>!x.tabMeta&&!x.favMeta&&!x.ytMeta&&x.list===oldName):[];
 if(affected.length>498)throw Error('商品が多すぎるため変更できません。');
 const batch=writeBatch(db);
 batch.set(doc(root,'items',metaId),{tabMeta:true,tabs:names,actor:uid,updated:serverTimestamp()});
 for(const x of affected)batch.update(doc(root,'items',x.id),{list:newName,actor:uid,updated:serverTimestamp()});
 await batch.commit();
}

$('newtab').onclick=run(async()=>{const n=(await ask('新しいタブ名'))?.trim();if(!n)return;if(tabNames.includes(n))throw Error('同じ名前があります');if(n.length>40)throw Error('40文字以内にしてください');await changeTabs([...tabNames,n]);$('list').value=n;drawTabs();render()});
$('renametab').onclick=run(async()=>{const old=$('list').value,n=(await ask('新しい名前',old))?.trim();if(!n||n===old)return;if(tabNames.includes(n)||n.length>40)throw Error('別の40文字以内の名前にしてください');await changeTabs(tabNames.map(x=>x===old?n:x),old,n);$('list').value=n;drawTabs();render()});
$('deltab').onclick=run(async()=>{const n=$('list').value;if(tabNames.length<=1)throw Error('最後のタブは削除できません');if(items.some(x=>!x.tabMeta&&!x.favMeta&&!x.ytMeta&&x.list===n))throw Error('商品があるタブは削除できません。商品を削除してから操作してください。');if(await agree(n+' を削除しますか？'))await changeTabs(tabNames.filter(x=>x!==n))});
for(const [id,delta] of [['lefttab',-1],['righttab',1]])$(id).onclick=run(async()=>{const a=[...tabNames],i=a.indexOf($('list').value),k=i+delta;if(k<0||k>=a.length)return;[a[i],a[k]]=[a[k],a[i]];await changeTabs(a)});
for(const [id,delta] of [['minus',-1],['plus',1]])$(id).onclick=()=>{const q=$('qty'),m=q.value.match(/^(\d+)(.*)$/);q.value=Math.max(1,(m?Number(m[1]):0)+delta)+(m?m[2]:'個')};

const favId='__family_share_favorites_v25';
function favorites(){const d=items.find(x=>x.id===favId&&x.favMeta===true);return Array.isArray(d?.favorites)?d.favorites:[]}
async function editFavorites(fn){
 const ref=doc(base(),'items',favId),uid=auth.currentUser.uid;
 await runTransaction(db,async tx=>{const snap=await tx.get(ref),a=snap.data()?.favorites||[];const next=fn(a);if(next.length>200)throw Error('お気に入りは200件までです');tx.set(ref,{favMeta:true,favorites:next,groups:snap.data()?.groups||[],actor:uid,updated:serverTimestamp()})});
}
let favGroup='',favDraft=new Map(),favScope='';
function favGroups(){return items.find(x=>x.id===favId)?.groups||[]}
async function editGroups(fn){
 const ref=doc(base(),'items',favId),uid=auth.currentUser.uid;
 await runTransaction(db,async tx=>{const snap=await tx.get(ref),d=snap.data()||{},next=fn(d.groups||[],d.favorites||[]);tx.set(ref,{favMeta:true,favorites:next.favorites,groups:next.groups,actor:uid,updated:serverTimestamp()})})
}
function drawFavorites(){
 const box=$('favrows'),scroll=box.scrollTop,ds=$('favorites').scrollTop;
 if(favScope!==family){favScope=family;favGroup='';favDraft.clear()}
 const groups=favGroups();if(favGroup&&!groups.some(g=>g.id===favGroup))favGroup='';
 const bar=$('favgroups');bar.replaceChildren();
 for(const g of [{id:'',title:'すべて',icon:''},...groups]){const b=button((g.icon?g.icon+' ':'')+g.title,()=>{favGroup=g.id;drawFavorites()});b.setAttribute('aria-pressed',String(g.id===favGroup));bar.append(b)}
 $('favgroupedit').disabled=!favGroup;
 box.replaceChildren();const a=favorites().filter(x=>!favGroup||x.group===favGroup);
 if(!a.length)box.textContent='お気に入りはまだありません。';
 for(const x of a){const row=document.createElement('article'),t=document.createElement('span');t.textContent=(x.icon?x.icon+' ':'')+x.title;t.title=t.textContent;
 const q=el('input');q.value=favDraft.get(x.id)??x.qty??'';q.maxLength=60;q.setAttribute('aria-label',x.title+' 数量・単位');q.oninput=()=>favDraft.set(x.id,q.value);
 const step=d=>{const m=q.value.match(/^(\d+(?:\.\d+)?)(.*)$/);q.value=String(Math.max(1,(m?Number(m[1]):1)+d))+(m?m[2]:'個');favDraft.set(x.id,q.value)};
 const controls=el('div','favqty');controls.append(q,button('▲',()=>step(1)),button('▼',()=>step(-1)));
 row.append(t,controls,button('追加',async()=>{await addDoc(sub('items'),{title:x.title,qty:q.value.trim(),category:x.category,note:x.note,icon:x.icon||'',list:$('list').value,done:false,actor:auth.currentUser.uid,updated:serverTimestamp()});status('買い物リストに追加しました。')}),button('編集',async()=>{const icon=await ask('アイコン（絵文字など、空欄で解除）',x.icon||'');if(icon===null)return;const title=(await ask('商品名',x.title))?.trim();if(!title)return;const qty=await ask('数量・単位',x.qty);if(qty===null)return;const category=await ask('分類',x.category);if(category===null)return;const note=await ask('メモ',x.note);if(note===null)return;const group=await chooseFavGroup(x.group||'');if(group===null)return;favDraft.delete(x.id);await editFavorites(a=>a.map(y=>y.id===x.id?{...y,group,icon:icon.slice(0,16),title:title.slice(0,100),qty:qty.slice(0,60),category:category.slice(0,40),note:note.slice(0,200)}:y))}),...[-1,1].map(delta=>button(delta<0?'↑':'↓',()=>editFavorites(a=>{const b=[...a],i=b.findIndex(y=>y.id===x.id),k=i+delta;if(i>=0&&k>=0&&k<b.length)[b[i],b[k]]=[b[k],b[i]];return b}))),button('削除',async()=>{if(await agree(x.title+' をお気に入りから削除しますか？'))await editFavorites(a=>a.filter(y=>y.id!==x.id))}));const actions=[...row.children].slice(2);for(const [i,b] of actions.entries()){const label=['追加','編集','上へ移動','下へ移動','削除'][i];b.setAttribute('aria-label',label);b.title=label;if(i===0)b.textContent='追加'}const menu=el('div','favmoremenu');menu.hidden=true;const more=button('…',()=>{const open=menu.hidden;for(const m of box.querySelectorAll('.favmoremenu'))m.hidden=true;for(const b of box.querySelectorAll('.favmore'))b.setAttribute('aria-expanded','false');menu.hidden=!open;more.setAttribute('aria-expanded',String(open))});more.className='favmore';more.setAttribute('aria-label','その他の操作');more.setAttribute('aria-expanded','false');for(const [i,b] of actions.slice(1).entries()){if(i<3)b.textContent=['編集','↑ 上へ','↓ 下へ'][i];else b.textContent='削除';b.addEventListener('click',()=>{menu.hidden=true;more.setAttribute('aria-expanded','false')});menu.append(b)}row.append(more);const wrap=el('div','faventry');wrap.append(row,menu);box.append(wrap)}
 box.scrollTop=scroll;$('favorites').scrollTop=ds;
}
$('savefav').onclick=run(async()=>{const title=$('item').value.trim();if(!title)throw Error('商品名を入力してください。');const icon=await ask('アイコン（任意）','');if(icon===null)return;const x={id:crypto.randomUUID(),group:favGroup,icon:icon.slice(0,16),title,qty:$('qty').value.slice(0,60),category:$('category').value,note:$('note').value};await editFavorites(a=>[...a,x]);status('お気に入りに登録しました。')});

function compareShopping(a,b){const done=Number(!!a.done)-Number(!!b.done);if(done)return done;const mode=$('sortitems').value;const time=x=>x.updated?.toMillis?.()||0;const name=()=>String(a.title||'').localeCompare(String(b.title||''),'ja');if(mode==='name')return name();if(mode==='category')return String(a.category||'').localeCompare(String(b.category||''),'ja')||name();return mode==='old'?time(a)-time(b):time(b)-time(a)}
$('sortitems').value=localStorage.getItem('shoppingSort')||'recent';
$('sortitems').onchange=()=>{localStorage.setItem('shoppingSort',$('sortitems').value);render()};
$('opentabs').onclick=()=>{syncManageTab();$('tabdialog').showModal()};function syncManageTab(){const el=$('managetab');el.replaceChildren(...tabNames.map(n=>{const o=document.createElement('option');o.value=n;o.textContent=n;return o}));el.value=$('list').value} $('managetab').onchange=()=>{$('list').value=$('managetab').value;drawTabs();render()};
$('openfav').onclick=()=>{$('favtarget').textContent=$('list').value;drawFavorites();$('favorites').showModal()};
for(const b of document.querySelectorAll('[data-close]'))b.onclick=()=>dismiss($(b.dataset.close));
$('newfav').onclick=run(async()=>{const title=(await ask('商品名'))?.trim();if(!title)return;const icon=await ask('アイコン（任意）','');if(icon===null)return;const qty=await ask('数量・単位','1個');if(qty===null)return;const category=await ask('分類','食品');if(category===null)return;const note=await ask('メモ','');if(note===null)return;await editFavorites(a=>[...a,{id:crypto.randomUUID(),group:favGroup,title:title.slice(0,100),icon:icon.slice(0,16),qty:qty.slice(0,60),category:category.slice(0,40),note:note.slice(0,200)}])});

function chooseFavGroup(current){
 return new Promise(resolve=>{const d=el('dialog','ask'),sel=el('select');d.append(el('h3','','お気に入りカテゴリ'));
 for(const g of [{id:'',title:'未分類'},...favGroups()]){const o=el('option','',(g.icon?g.icon+' ':'')+g.title);o.value=g.id;sel.append(o)}sel.value=current;
 d.append(sel,button('決定',()=>d.close('yes')),button('キャンセル',()=>d.close()));d.onclose=()=>{const v=d.returnValue==='yes'?sel.value:null;d.remove();resolve(v)};document.body.append(d);d.showModal()})
}
$('favgroupadd').onclick=run(async()=>{const title=(await ask('カテゴリ名'))?.trim();if(!title)return;const icon=await ask('カテゴリのアイコン（絵文字など）');if(icon===null)return;const id=crypto.randomUUID();await editGroups((groups,favorites)=>{if(groups.length>=50)throw Error('カテゴリは50件までです');if(groups.some(g=>g.title===title))throw Error('同じ名前があります');return {groups:[...groups,{id,title:title.slice(0,40),icon:icon.slice(0,16)}],favorites}});favGroup=id;drawFavorites()});
$('favgroupedit').onclick=run(async()=>{const g=favGroups().find(g=>g.id===favGroup);if(!g)return;const title=await ask('カテゴリ名（空欄でカテゴリ削除）',g.title);if(title===null)return;if(!title.trim()){if(!await agree('カテゴリを削除しますか？ 商品は未分類に残ります。'))return;await editGroups((groups,favorites)=>({groups:groups.filter(x=>x.id!==g.id),favorites:favorites.map(x=>x.group===g.id?{...x,group:''}:x)}));return}const icon=await ask('カテゴリのアイコン',g.icon);if(icon===null)return;await editGroups((groups,favorites)=>({groups:groups.map(x=>x.id===g.id?{...x,title:title.trim().slice(0,40),icon:icon.slice(0,16)}:x),favorites}))});
const ytId='__family_share_youtube_v28';
let ytPath='',ytUnlocked=new Map(),ytFamily='';
function resetYT(){$('ytsettings').hidden=true;ytPath='';ytUnlocked.clear();document.body.classList.remove('yt');$('ytpage').hidden=true;$('bottomnav').hidden=true;$('ytplayer').replaceChildren()}
function ytNodes(){const d=items.find(x=>x.id===ytId&&x.ytMeta);return Array.isArray(d?.nodes)?d.nodes:[]}
async function ytEdit(fn){const ref=doc(base(),'items',ytId),uid=auth.currentUser.uid;await runTransaction(db,async tx=>{const snap=await tx.get(ref);const a=fn(snap.data()?.nodes||[]);if(a.length>300)throw Error('登録は300件までです');tx.set(ref,{ytMeta:true,nodes:a,actor:uid,updated:serverTimestamp()})})}
async function ytHash(pass,salt){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(pass),'PBKDF2',false,['deriveBits']);const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt:new TextEncoder().encode(salt),iterations:150000,hash:'SHA-256'},key,256);return Array.from(new Uint8Array(bits),b=>b.toString(16).padStart(2,'0')).join('')}
async function ytOpen(x){if(x.lock&&ytUnlocked.get(x.id)!==x.lock){const p=await ask('親専用フォルダのパスワード');if(p===null)return;if(await ytHash(p,x.id)!==x.lock)throw Error('パスワードが違います');if(document.hidden||!ytNodes().some(y=>y.id===x.id&&y.lock===x.lock))return;ytUnlocked.set(x.id,x.lock)}ytPath=x.id;$('ytplayer').replaceChildren();drawYT()}
let lastYT=null,lastPath=null
const locked=x=>x.lock&&ytUnlocked.get(x.id)!==x.lock
function art(x){
 const img=el('img',x.type==='channel'?'channel':'')
 img.alt='';img.loading='lazy';img.src=x.video?'https://i.ytimg.com/vi/'+x.video+'/mqdefault.jpg':x.thumb
 img.onerror=()=>img.remove();return img
}
function cover(nodes,isLocked=false){
 const c=el('span','cover'),pics=isLocked?[]:nodes.filter(x=>x.type!=='folder'&&(x.video||x.thumb)).slice(0,3)
 c.innerHTML=svg(isLocked?'lock':'folder')
 if(pics.length){const tiles=el('span','tiles count'+pics.length);tiles.append(...pics.map(art));c.append(tiles)}
 return c
}
function count(nodes){const v=nodes.filter(x=>x.type==='video');return '動画 '+v.length+'本  ·  再生対象 '+v.filter(x=>!x.skipQueue&&/^[\w-]{11}$/.test(x.video)).length+'本'}
function drawYT(){
 if(ytFamily!==family){ytFamily=family;ytPath='';ytUnlocked.clear()}
 const a=ytNodes(),trail=[]
 let cur=a.find(x=>x.id===ytPath),p=cur
 while(p){
 if((p.parent&&!a.some(y=>y.id===p.parent))||locked(p)||trail.includes(p)){cur=null;trail.length=0;break}
 trail.unshift(p);p=a.find(x=>x.id===p.parent)
 }
 if(!cur)ytPath=''
 const token=JSON.stringify([a,ytPath,[...ytUnlocked]])
 if(token===lastYT)return
 lastYT=token
 const group=a.filter(x=>x.parent===ytPath),box=$('ytrows'),top=$('collection')
 const prevPositions=new Map()
 if(lastPath===ytPath&&!reduced()&&document.body.classList.contains('yt')&&box.offsetWidth){for(const r of box.children)if(r.dataset.ytid)prevPositions.set(r.dataset.ytid,r.offsetTop)}
 if(lastPath!==ytPath){
 $('ytfromdialog').close();$('ytfromrows').replaceChildren()
 if(lastPath!==null&&document.body.classList.contains('yt')&&!document.body.classList.contains('settings'))window.scrollTo(0,0)
 lastPath=ytPath
 if(!reduced())top.animate([{opacity:.5,transform:'translateX(10px)'},{opacity:1,transform:'none'}],{duration:220})
 }
 $('ytcrumb').textContent=['YouTube',...trail.map(x=>x.title)].join('  /  ');$('ytback').hidden=!cur
 const info=el('div','info')
 info.append(el('strong','',cur?.title||'マイライブラリ'),el('small','',count(group)))
 top.replaceChildren(info,cover(group));updateYTQueue()
 box.replaceChildren()
 if(!group.length)box.append(el('p','empty','好きな動画やチャンネルを追加しましょう。'))
 for(const x of group){
 const row=el('article','media '+x.type),t=el('span','info')
 t.append(el('strong','',x.title))
 if(x.type==='folder'){
 const b=button('',()=>ytOpen(x)),children=a.filter(y=>y.parent===x.id)
 b.className='ytlink';t.append(el('small','',count(children)))
 if(x.lock)t.firstChild.insertAdjacentHTML('afterbegin',svg('lock'))
 b.append(cover(children,locked(x)),t);row.append(b)
 }else{
 const link=el('a','ytlink'),thumb=el('span','thumb');thumb.innerHTML=svg(x.video?'play':'user')
 link.href=x.type==='video'?'https://www.youtube.com/watch?v='+x.video:x.url
 link.target='_blank';link.rel='noopener noreferrer'
 if(x.video||x.thumb)thumb.append(art(x))
 if(x.type==='channel')t.append(el('small','','チャンネル'))
 link.append(thumb,t);row.append(link)
 }
if(x.type==='video'){const toggle=button(x.skipQueue?'⊘':'◉',async()=>{await ytEdit(a=>a.map(y=>y.id===x.id?{...y,skipQueue:!y.skipQueue}:y))});toggle.innerHTML=x.skipQueue?"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"m3 3 18 18M10 5h2c6 0 10 7 10 7a20 20 0 0 1-3 4M6 6a20 20 0 0 0-4 6s4 7 10 7a10 10 0 0 0 4-1\"/></svg>":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/></svg>";toggle.className='ytqueueToggle'+(x.skipQueue?' excluded':'');toggle.setAttribute('aria-label',x.skipQueue?'連続再生に含める':'連続再生から除外');toggle.setAttribute('aria-pressed',String(!!x.skipQueue));toggle.title=x.skipQueue?'連続再生対象外':'連続再生対象';row.classList.toggle('ytExcluded',!!x.skipQueue);row.append(toggle)}else{row.append(button('編集',async()=>{if(x.lock&&ytUnlocked.get(x.id)!==x.lock){const p=await ask('現在のパスワード');if(p===null||await ytHash(p,x.id)!==x.lock)throw Error('パスワードが違います')}const title=(await ask('名前',x.title))?.trim();if(!title)return;let lock=x.lock||'';if(x.type==='folder'){const p=await ask('新しいパスワード（空欄でロック解除、キャンセルで変更なし）');if(p!==null){if(p&&p.length<4)throw Error('4文字以上にしてください');lock=p?await ytHash(p,x.id):''}}await ytEdit(a=>a.map(y=>y.id===x.id?{...y,title:title.slice(0,100),lock}:y));ytUnlocked.delete(x.id)}))}if(x.type!=='video')decorate(row.lastChild,'edit',true);row.append(button('削除',async()=>{if(x.lock&&ytUnlocked.get(x.id)!==x.lock){const p=await ask('パスワード');if(p===null||await ytHash(p,x.id)!==x.lock)throw Error('パスワードが違います')}if(!await agree('削除しますか？'))return;await ytEdit(a=>{if(a.some(y=>y.parent===x.id))throw Error('中身があるフォルダは削除できません');return a.filter(y=>y.id!==x.id)})}));row.dataset.ytid=x.id;const grip=document.createElement('button');grip.type='button';grip.className='draghandle';grip.innerHTML="<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01\" stroke-width=\"4\"/></svg>";grip.setAttribute('aria-label','上下にドラッグして並べ替え');row.prepend(grip);bindYTDrag(grip,row,x.id);box.append(row)}
 if(prevPositions.size)for(const r of box.children){
 const dy=prevPositions.get(r.dataset.ytid)-r.offsetTop
 if(dy)r.animate([{transform:'translateY('+dy+'px)'},{transform:'none'}],{duration:190,easing:'ease-out'})
 }
}


$('ytback').onclick=()=>{const cur=ytNodes().find(x=>x.id===ytPath);ytPath=cur?.parent||'';$('ytplayer').replaceChildren();drawYT()};
$('ytfolder').onclick=run(async()=>{const origin=ytPath,v=generation;const title=(await ask('フォルダ名'))?.trim();if(!title)return;const id=crypto.randomUUID(),p=await ask('親専用パスワード（通常フォルダは空欄）','');if(p===null)return;if(p&&p.length<4)throw Error('4文字以上にしてください');const lock=p?await ytHash(p,id):'';if(v!==generation||origin!==ytPath)return;await ytEdit(a=>[...a,{id,parent:ytPath,type:'folder',title:title.slice(0,100),lock}])});
$('ytadd').onclick=run(async()=>{const origin=ytPath,v=generation;const raw=await ask('YouTube動画またはチャンネルのURL');if(!raw)return;const u=new URL(raw);if(u.protocol!=='https:'||!['youtube.com','www.youtube.com','m.youtube.com','youtu.be'].includes(u.hostname))throw Error('YouTubeのURLを入力してください');const video=u.hostname==='youtu.be'?u.pathname.split('/')[1]:u.searchParams.get('v')||(/^\/(shorts|live|embed)\//.test(u.pathname)?u.pathname.split('/')[2]:'');const isVideo=/^[A-Za-z0-9_-]{11}$/.test(video||'');if(!isVideo&&!/^\/(channel\/|@|c\/|user\/)/.test(u.pathname))throw Error('動画またはチャンネルURLを入力してください');const meta=await ytMetadata(u.href,isVideo?video:'');if(v!==generation||origin!==ytPath)return;const title=meta.title||await ask('正式名称を自動取得できませんでした。登録名を入力してください。',isVideo?'':decodeURIComponent(u.pathname.split('/').filter(Boolean).pop()||''))?.trim();if(!title)return;if(v!==generation||origin!==ytPath)return;await ytEdit(a=>[...a,{id:crypto.randomUUID(),parent:ytPath,type:isVideo?'video':'channel',title:title.slice(0,100),video:isVideo?video:'',url:u.href,thumb:meta.thumb||''}])});
document.addEventListener('visibilitychange',()=>{if(document.hidden){$('ytfromdialog').close();$('ytfromrows').replaceChildren();if(ytPath)document.querySelectorAll('.ask[open]').forEach(d=>d.close());ytUnlocked.clear();ytPath='';$('ytplayer').replaceChildren();drawYT()}});


async function ytMetadata(url,video){
 const key=localStorage.getItem('ytDataKey')||'';
 if(key){try{const u=new URL(url),parts=u.pathname.split('/').filter(Boolean);const q=new URLSearchParams({part:'snippet',key});let endpoint='channels';if(video){endpoint='videos';q.set('id',video)}else if(parts[0]==='channel'){q.set('id',parts[1])}else if(parts[0]?.startsWith('@')){q.set('forHandle',parts[0])}else if(parts[0]==='user'){q.set('forUsername',parts[1])}else{return {}}const res=await fetch('https://www.googleapis.com/youtube/v3/'+endpoint+'?'+q,{signal:AbortSignal.timeout(10000)});const data=await res.json();if(!res.ok)throw Error(data.error?.message||'API取得失敗');const m=data.items?.[0]?.snippet;if(m)return {title:m.title,thumb:m.thumbnails?.medium?.url||m.thumbnails?.default?.url||''};}catch(e){status('YouTube API: '+e.message)}}
 if(!video)return {};try{const res=await fetch('https://www.youtube.com/oembed?format=json&url='+encodeURIComponent('https://www.youtube.com/watch?v='+video),{signal:AbortSignal.timeout(6000)});if(!res.ok)return {};const m=await res.json();return {title:typeof m.title==='string'?m.title:'',thumb:''}}catch{return {}}
}
$('ytapikey').onclick=async()=>{const k=await ask('YouTube Data API v3 のブラウザ用APIキー（この端末に保存。空欄で解除）',localStorage.getItem('ytDataKey')||'');if(k===null)return;if(k.trim())localStorage.setItem('ytDataKey',k.trim());else localStorage.removeItem('ytDataKey');toast('設定を保存しました')};
$('ytrefreshmeta').onclick=run(async()=>{if(!localStorage.getItem('ytDataKey'))throw Error('先に名称・アイコン取得設定でAPIキーを登録してください');const a=ytNodes().filter(x=>x.parent===ytPath&&x.type!=='folder');const changes=new Map();for(const x of a){const m=await ytMetadata(x.url,x.video);if(m.title)changes.set(x.id,m)}if(changes.size)await ytEdit(a=>a.map(x=>changes.has(x.id)?{...x,...changes.get(x.id)}:x));status(changes.size+'件の名称・画像を更新しました。')});

function bindYTDrag(grip,row,id){
 let drag=null;
 const clear=()=>{row.classList.remove('dragging');row.style.transform='';for(const el of $('ytrows').children)el.classList.remove('dropmark');drag=null};
 grip.addEventListener('pointerdown',e=>{if(drag||e.button!==0)return;e.preventDefault();grip.setPointerCapture(e.pointerId);drag={pointer:e.pointerId,y:e.clientY,target:id,parent:ytPath};row.classList.add('dragging')});
 grip.addEventListener('pointermove',e=>{if(!drag||e.pointerId!==drag.pointer)return;row.style.transform='translateY('+(e.clientY-drag.y)+'px)';const rows=[...$('ytrows').children];let best=null,dist=Infinity;for(const el of rows){el.classList.remove('dropmark');if(el===row)continue;const rect=el.getBoundingClientRect(),d=Math.abs(e.clientY-(rect.top+rect.height/2));if(d<dist){best=el;dist=d}}const original=row.getBoundingClientRect();const moved=Math.abs(e.clientY-drag.y);drag.target=moved>20&&best?best.dataset.ytid:id;if(drag.target!==id)best.classList.add('dropmark')});
 grip.addEventListener('pointercancel',clear);
 grip.addEventListener('lostpointercapture',()=>{if(drag)clear()});
 grip.addEventListener('pointerup',async e=>{if(!drag||e.pointerId!==drag.pointer)return;const {target,parent}=drag;clear();if(target===id||parent!==ytPath)return;try{await ytEdit(nodes=>{const siblings=nodes.filter(x=>x.parent===parent),from=siblings.findIndex(x=>x.id===id),to=siblings.findIndex(x=>x.id===target);if(from<0||to<0)return nodes;const [entry]=siblings.splice(from,1);siblings.splice(to,0,entry);let i=0;return nodes.map(x=>x.parent===parent?siblings[i++]:x)});}catch(e){status(e.message||'並べ替えに失敗しました')}})
}

function ytQueue(){return ytNodes().filter(x=>x.parent===ytPath&&x.type==='video'&&!x.skipQueue&&/^[A-Za-z0-9_-]{11}$/.test(x.video||''))}
function updateYTQueue(){const n=ytQueue().length;for(const id of ['ytplayall','ytshuffle','ytfrom'])$(id).disabled=!n;$('ytplayall').innerHTML=svg('play')+'連続再生'}
function playYTQueue(entries){const ids=entries.map(x=>x.video);if(!ids.length)return;if(ids.length>50){status('一度に再生できる動画は50件までです。先頭50件を開きます。');ids.length=50}const url='https://www.youtube.com/watch_videos?video_ids='+ids.join(',');window.open(url,'_blank','noopener,noreferrer')}
$('ytplayall').onclick=()=>playYTQueue(ytQueue());
$('ytshuffle').onclick=()=>{const a=ytQueue();for(let i=a.length-1;i>0;i--){const k=Math.floor(Math.random()*(i+1));[a[i],a[k]]=[a[k],a[i]]}playYTQueue(a)};
$('ytfrom').onclick=()=>{const a=ytQueue(),box=$('ytfromrows');box.replaceChildren();a.forEach((x,i)=>{const b=document.createElement('button');b.textContent=(i+1)+'. '+x.title;b.onclick=()=>{$('ytfromdialog').close();const current=ytQueue(),start=current.findIndex(y=>y.id===x.id);if(start>=0)playYTQueue(current.slice(start))};box.append(b)});$('ytfromdialog').showModal()};
$('ytfromclose').onclick=()=>$('ytfromdialog').close();

const themeMedia=matchMedia('(prefers-color-scheme: dark)')
function reduced(){return $('reduce').checked||matchMedia('(prefers-reduced-motion: reduce)').matches}
const palettes=[
 ['mid','ミッドナイト','#414cc5','#81ddff','#121933','#b3bcff'],
 ['aur','オーロラ','#7235be','#55ebdf','#201536','#d8afff'],
 ['gold','シャンパン','#805615','#ffe1a3','#251e17','#ffda91'],
 ['sun','サンセット','#b03642','#ffb562','#30191e','#ffa998'],
 ['mono','モノクローム','#252528','#bbbcc2','#19191a','#eeeef0']]
function applyTheme(){
 const root=document.documentElement,mode=localStorage.fsTheme||'auto',dark=mode==='auto'?themeMedia.matches:mode==='dark'
 const [id,,a,b,c,d]=palettes.find(x=>x[0]===localStorage.fsPalette)||palettes[0]
 root.dataset.theme=dark?'dark':'light';root.dataset.palette=id
 for(const [k,v] of Object.entries({accent:dark?d:a,ink:a,glow:b,deep:c}))root.style.setProperty('--'+k,v)
 document.querySelector('meta[name=theme-color]').content=getComputedStyle(document.body).backgroundColor
 document.querySelectorAll('[data-choice]').forEach(b=>b.setAttribute('aria-pressed',[id,mode].includes(b.dataset.choice)))
}
for(const [id,name,k] of [['auto','端末','phone'],['light','ライト','sun'],['dark','ダーク','moon']]){
 const b=button(name,()=>{localStorage.fsTheme=id;applyTheme()});decorate(b,k);b.dataset.choice=id;$('modes').append(b)
}
for(const [id,name,a,b] of palettes){
 const btn=button(name,()=>{localStorage.fsPalette=id;applyTheme()});btn.dataset.choice=id;btn.style.setProperty('--swatch','linear-gradient(130deg,'+a+' 45%,'+b+')');$('colors').append(btn)
}
$('reduce').checked=localStorage.fsReduce==='true'
$('reduce').onchange=()=>document.documentElement.classList.toggle('reduce',(localStorage.fsReduce=String($('reduce').checked))==='true')
$('reduce').onchange();themeMedia.addEventListener('change',applyTheme);applyTheme()
const positions={}
function screen(){return document.body.classList.contains('settings')?'settings':extraPage}
function move(to){
 const from=screen();if(from===to)return
 positions[from]=window.scrollY
 const settings=to==='settings';if(!settings)extraPage=to;const yt=extraPage==='yt'
 document.body.classList.toggle('settings',settings);document.body.classList.toggle('yt',yt)
 $('shopping').hidden=yt;$('ytpage').hidden=!yt;$('ytsettings').hidden=!settings
 $('options').innerHTML=svg(settings?'close':'gear');$('options').setAttribute('aria-label',settings?'閉じる':'オプション')
 $('navshop').setAttribute('aria-pressed',to==='shop');$('navyt').setAttribute('aria-pressed',to==='yt')
 showExtraScreen();align();window.scrollTo(0,positions[to]||0)
}
$('options').onclick=()=>move(screen()==='settings'?extraPage:'settings')
$('navshop').onclick=()=>move('shop');$('navyt').onclick=()=>move('yt')



const roleNames={papa:'パパ',mama:'ママ',child:'子供'},cats={child:'子供',event:'イベント',parent:'親'};
const roleKey=()=> 'parentRole:'+family+':'+auth.currentUser?.uid;
const role=()=>localStorage.getItem(roleKey())||'';
function requireRole(){if(!['papa','mama'].includes(role()))throw Error('画面上部でパパ・ママを選択してください。');return role()}
$('parentrole').onchange=()=>{localStorage.setItem(roleKey(),$('parentrole').value);drawFamilyExtras()};
function showExtraScreen(){const connected=document.body.classList.contains('connected'),settings=screen()==='settings';$('parentrole').hidden=!connected;$('parentrole').value=role();for(const [page,id] of Object.entries({shop:'shopping',yt:'ytpage',memo:'memopage',money:'moneypage'})){$(id).hidden=!connected||settings||extraPage!==page;$('nav'+page).setAttribute('aria-pressed',String(!settings&&extraPage===page))}}
$('navmemo').onclick=()=>move('memo');$('navmoney').onclick=()=>move('money');
const ms=t=>t?.toMillis?.()||0;
const date=t=>t?.toDate?.().toLocaleString('ja-JP',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})||'保存中';
const yen=n=>'¥'+Number(n).toLocaleString('ja-JP');
function drawFamilyExtras(){if(!auth.currentUser||!family)return;drawMemos();drawMoney();drawRecurring();syncRecurring()}
function drawMemos(){const all=items.filter(x=>x.memoRecord===true).sort((a,b)=>ms(b.updated_at)-ms(a.updated_at)),newIds=new Set(all.slice(0,3).map(x=>x.id)),tabs=$('memotabs'),box=$('memorows');tabs.replaceChildren();for(const [k,n] of Object.entries({'':'すべて',...cats})){const b=button(n,()=>{memoFilter=k;drawMemos()});b.setAttribute('aria-pressed',String(k===memoFilter));tabs.append(b)}box.replaceChildren();for(const x of all.filter(x=>!memoFilter||x.category===memoFilter).sort((a,b)=>Number(b.is_important)-Number(a.is_important)||ms(b.updated_at)-ms(a.updated_at))){const card=el('div','panel memocard'),line=el('div','line'),body=el('div','memotext');line.append(el('small','',cats[x.category]||''));if(newIds.has(x.id))line.append(el('small','newmemo','New'));line.append(button(x.is_important?'★':'☆',()=>updateDoc(doc(sub('items'),x.id),{is_important:!x.is_important,actor:auth.currentUser.uid,updated_by:role()||auth.currentUser.uid,updated_at:serverTimestamp()})));for(const p of x.body.split(/(https?:\/\/[^\s]+)/g)){if(/^https?:\/\//.test(p)){const a=el('a','',p);a.href=p;a.target='_blank';a.rel='noopener noreferrer';body.append(a)}else body.append(document.createTextNode(p))}body.onclick=e=>{if(!e.target.closest('a'))openMemo(x)};card.append(line,body,el('small','',date(x.updated_at)),button('編集',()=>openMemo(x)),button('削除',async()=>{if(await agree('メモを削除しますか？'))await deleteDoc(doc(sub('items'),x.id))}));box.append(card)}}
function openMemo(x){memoEditing=x?.id||null;$('memobody').value=x?.body||'';$('memocat').value=x?.category||memoFilter||'child';$('memoform').showModal()}
$('memoadd').onclick=()=>openMemo();
$('memoeditform').onsubmit=async e=>{e.preventDefault();try{const body=$('memobody').value.trim();if(!body)return;const d={memoRecord:true,body,category:$('memocat').value,updated_by:role()||auth.currentUser.uid,updated_at:serverTimestamp(),actor:auth.currentUser.uid};if(memoEditing)await updateDoc(doc(sub('items'),memoEditing),d);else await addDoc(sub('items'),{...d,is_important:false});$('memoform').close()}catch(e){err(e)}};
function moneyRecords(){return items.filter(x=>x.moneyRecord===true)}
function drawMoney(){const all=moneyRecords(),active=all.filter(x=>x.status!=='approved').sort((a,b)=>ms(a.created_at)-ms(b.created_at)),sum=$('moneysummary'),box=$('moneyrows');let net=0,papa=0,mama=0;for(const x of active){if(x.to_user==='child'){if(x.from_user==='papa')papa+=x.amount;else mama+=x.amount}else net+=(x.from_user==='papa'?1:-1)*x.amount}sum.replaceChildren(el('small','','親同士の差し引き（承認前）'),el('h2','',net===0?'精算済み':(net>0?'パパ → ママ':'ママ → パパ')+' '+yen(Math.abs(net))),el('small','','子供口座への未精算合計'),el('h2','',yen(papa+mama)),el('small','','パパ '+yen(papa)+' / ママ '+yen(mama)));box.replaceChildren();for(const x of active){const row=el('div','moneygrid moneyrow'),from=x.from_user==='papa'?1:2,to=x.to_user==='papa'?1:x.to_user==='mama'?2:3,card=el('div','moneycard '+x.from_user);if(x.status==='unpaid'){card.tabIndex=0;card.setAttribute('aria-label','支払い内容を編集');card.classList.add('moneyeditable');card.onclick=e=>{if(!e.target.closest('button'))openMoney(x)};card.onkeydown=e=>{if(e.target===card&&(e.key==='Enter'||e.key===' ')){e.preventDefault();openMoney(x)}}}card.style.gridColumn=String(from);card.style.gridRow='1';card.append(el('strong','',yen(x.amount)),el('small','',x.memo||''),el('small','',date(x.created_at)),el('small','',x.status==='paid'?'承認待ち '+date(x.paid_at):'未払い'));const arrow=el('div','moneyarrow',from<to?'→':'←');arrow.style.gridColumn=Math.min(from,to)+' / '+(Math.max(from,to)+1);arrow.style.gridRow='1';row.append(arrow,card);const dest=el('div','moneydest',roleNames[x.to_user]);dest.style.gridColumn=String(to);dest.style.gridRow='1';row.append(dest);const approver=x.to_user==='child'?(x.from_user==='papa'?'mama':'papa'):x.to_user;if(x.status==='unpaid'&&role()===x.from_user)card.append(button('支払い済み',()=>transitionMoney(x,'paid')));if(x.status==='paid'&&role()===approver)card.append(button('承認',()=>transitionMoney(x,'approved')));box.append(row)}if(!active.length)box.append(el('p','empty','未精算の支払いはありません。'));const hist=$('moneyhistoryrows');hist.replaceChildren();for(const x of all.filter(x=>x.status==='approved').sort((a,b)=>ms(b.approved_at)-ms(a.approved_at))){const card=el('div','panel');card.append(el('strong','',roleNames[x.from_user]+' → '+roleNames[x.to_user]+' '+yen(x.amount)),el('p','',x.memo||''),el('p','','登録 '+date(x.created_at)+' / 支払 '+date(x.paid_at)+' / 承認 '+date(x.approved_at)));hist.append(card)}}
async function transitionMoney(x,next){const who=requireRole(),v=generation;if(!await agree(next==='paid'?'支払い済みにして問題ありませんか？':'承認して問題ありませんか？（完了すると履歴へ移動します）')||v!==generation)return;await runTransaction(db,async tx=>{const ref=doc(sub('items'),x.id),snap=await tx.get(ref),d=snap.data();if(!d?.moneyRecord)throw Error('記録がありません');const approver=d.to_user==='child'?(d.from_user==='papa'?'mama':'papa'):d.to_user;if(next==='paid'?(d.status!=='unpaid'||who!==d.from_user):(d.status!=='paid'||who!==approver))throw Error('操作できない状態です');tx.update(ref,{status:next,[next==='paid'?'paid_at':'approved_at']:serverTimestamp(),actor:auth.currentUser.uid})})}
function moneyTargets(){const from=$('moneyfrom').value;$('moneyto').replaceChildren(...Object.entries(roleNames).filter(([k])=>k!==from).map(([k,n])=>{const o=el('option','',n);o.value=k;return o}))}

let moneyEditing=null,recurringBusy=false;
function monthNow(){const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const v=k=>p.find(x=>x.type===k).value;return {month:v('year')+'-'+v('month'),day:Number(v('day'))}}
function nextMonth(m){const [y,n]=m.split('-').map(Number);return n===12?(y+1)+'-01':y+'-'+String(n+1).padStart(2,'0')}
function dueDay(m,d){const [y,n]=m.split('-').map(Number);return Math.min(d,new Date(Date.UTC(y,n,0)).getUTCDate())}
function repeatUI(){$('moneydaylabel').hidden=$('moneyrepeat').value!=='monthly'}
function openMoney(x=null,monthly=false){moneyEditing=x;$('moneydelete').hidden=!x?.moneyRecord||x.status!=='unpaid';$('moneyformtitle').textContent=x?'登録内容の編集':'お金の登録';$('moneyfrom').value=x?.from_user||requireRole();moneyTargets();if(x)$('moneyto').value=x.to_user;$('moneyamount').value=x?.amount||'';$('moneynote').value=x?.memo||'';$('moneyrepeat').value=monthly||x?.moneySchedule?'monthly':'once';$('moneyrepeat').disabled=!!x||monthly;$('moneyday').value=x?.day||monthNow().day;repeatUI();$('moneysave').textContent=x?'保存':'登録';$('moneyform').showModal()}
$('moneyfrom').onchange=moneyTargets;$('moneyrepeat').onchange=repeatUI;$('moneyadd').onclick=run(async()=>openMoney());$('moneyrecurringadd').onclick=run(async()=>openMoney(null,true));$('moneyrecurring').onclick=()=>{$('moneyrecurringdialog').showModal();drawRecurring()};
$('moneyeditform').onsubmit=async e=>{e.preventDefault();const submit=$('moneysave');if(submit.disabled)return;submit.disabled=true;try{requireRole();const from=$('moneyfrom').value,to=$('moneyto').value,amount=Number($('moneyamount').value),day=Number($('moneyday').value),monthly=$('moneyrepeat').value==='monthly',uid=auth.currentUser.uid;if(!['papa','mama'].includes(from)||!Object.keys(roleNames).includes(to)||from===to||!Number.isSafeInteger(amount)||amount<1||amount>999999999||monthly&&(!Number.isInteger(day)||day<1||day>31))throw Error('入力内容を確認してください');const d={from_user:from,to_user:to,amount,memo:$('moneynote').value.trim(),actor:uid};if(moneyEditing){const ref=doc(sub('items'),moneyEditing.id);await runTransaction(db,async tx=>{const old=(await tx.get(ref)).data();if(monthly?!old?.moneySchedule:!old?.moneyRecord||old.status!=='unpaid')throw Error('編集できない状態です');tx.update(ref,monthly?{...d,day}:d)})}else if(monthly){const now=monthNow();await addDoc(sub('items'),{...d,moneySchedule:true,day,enabled:true,next_month:now.day>dueDay(now.month,day)?nextMonth(now.month):now.month,created_at:serverTimestamp()})}else await addDoc(sub('items'),{...d,moneyRecord:true,status:'unpaid',created_at:serverTimestamp(),paid_at:null,approved_at:null});$('moneyform').close()}catch(e){err(e)}finally{submit.disabled=false}};
function drawRecurring(){const box=$('moneyrecurringrows');box.replaceChildren();for(const x of items.filter(x=>x.moneySchedule===true)){const card=el('div','panel');card.append(el('strong','','毎月 '+x.day+'日　'+roleNames[x.from_user]+' → '+roleNames[x.to_user]),el('p','',yen(x.amount)+' '+(x.memo||'')),el('small','',x.enabled?'次回 '+x.next_month:'停止中'),button('編集',()=>openMoney(x,true)),button(x.enabled?'停止':'再開',async()=>{const now=monthNow();await updateDoc(doc(sub('items'),x.id),{enabled:!x.enabled,...(!x.enabled?{next_month:now.day>dueDay(now.month,x.day)?nextMonth(now.month):now.month}:{}),actor:auth.currentUser.uid})}),button('削除',async()=>{if(await agree('定期設定を削除しますか？ 作成済みの支払いは残ります。'))await deleteDoc(doc(sub('items'),x.id))}));box.append(card)}}
async function syncRecurring(){if(recurringBusy||!auth.currentUser||!family)return;recurringBusy=true;const gen=generation,uid=auth.currentUser.uid,col=sub('items'),now=monthNow();try{for(const x of items.filter(x=>x.moneySchedule===true&&x.enabled)){for(let i=0;i<120&&gen===generation;i++){const advanced=await runTransaction(db,async tx=>{const ref=doc(col,x.id),d=(await tx.get(ref)).data();if(!d?.moneySchedule||!d.enabled||!/^\d{4}-\d{2}$/.test(d.next_month)||d.next_month>now.month||d.next_month===now.month&&now.day<dueDay(now.month,d.day))return false;const m=d.next_month,target=doc(col,'rec_'+x.id+'_'+m),exists=await tx.get(target);if(!exists.exists())tx.set(target,{moneyRecord:true,from_user:d.from_user,to_user:d.to_user,amount:d.amount,memo:d.memo,status:'unpaid',created_at:serverTimestamp(),paid_at:null,approved_at:null,scheduled_for:m+'-'+String(dueDay(m,d.day)).padStart(2,'0'),actor:uid});tx.update(ref,{next_month:nextMonth(m),actor:uid});return true});if(!advanced)break}}}catch(e){console.warn('定期登録',e)}finally{recurringBusy=false}}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncRecurring()});setInterval(()=>{if(!document.hidden)syncRecurring()},60000);
$('moneyhistory').onclick=()=>{$('moneyhistorydialog').showModal()};
$('cleardone').onclick=run(async()=>{const a=items.filter(x=>x.list===$('list').value&&x.done&&!x.tabMeta&&!x.favMeta&&!x.ytMeta);if(!a.length||!await agree('購入済み '+a.length+' 件を削除しますか？'))return;for(let i=0;i<a.length;i+=450){const batch=writeBatch(db);for(const x of a.slice(i,i+450))batch.delete(doc(sub('items'),x.id));await batch.commit()}});

$('moneydelete').onclick=run(async()=>{const x=moneyEditing,gen=generation;if(!x?.moneyRecord||x.status!=='unpaid')return;requireRole();if(!await agree('この支払い記録を削除しますか？')||gen!==generation)return;const ref=doc(sub('items'),x.id);await runTransaction(db,async tx=>{const d=(await tx.get(ref)).data();if(!d?.moneyRecord||d.status!=='unpaid')throw Error('未払いの記録のみ削除できます');tx.delete(ref)});$('moneyform').close();moneyEditing=null});

let shopEditing=null;
function openShopEdit(x){shopEditing={id:x.id,generation,uid:auth.currentUser.uid};$('shopeditname').value=x.title||'';$('shopeditqty').value=x.qty||'';$('shopeditcat').replaceChildren(...Array.from($('category').options,o=>o.cloneNode(true)));if(x.category&&!Array.from($('shopeditcat').options).some(o=>o.value===x.category)){const o=el('option','',x.category);o.value=x.category;$('shopeditcat').append(o)}$('shopeditcat').value=x.category||'食品';$('shopeditnote').value=x.note||'';$('shopedit').showModal()}
for(const [id,d] of [['shopeditminus',-1],['shopeditplus',1]])$(id).onclick=()=>{const q=$('shopeditqty'),m=q.value.match(/^(\d+)(.*)$/);q.value=Math.max(1,(m?Number(m[1]):1)+d)+(m?m[2]:'個')};
$('shopeditcancel').onclick=()=>$('shopedit').close();
$('shopeditform').onsubmit=async e=>{e.preventDefault();const x=shopEditing,b=$('shopeditsave');if(b.disabled||!x)return;b.disabled=true;try{if(x.generation!==generation||x.uid!==auth.currentUser?.uid)throw Error('家族情報が変更されました');const title=$('shopeditname').value.trim();if(!title)throw Error('商品名を入力してください');const ref=doc(sub('items'),x.id),data={title,qty:$('shopeditqty').value.trim(),category:$('shopeditcat').value,note:$('shopeditnote').value,actor:x.uid,updated:serverTimestamp()};await runTransaction(db,async tx=>{const old=(await tx.get(ref)).data();if(!old||typeof old.list!=='string'||old.tabMeta||old.favMeta||old.ytMeta)throw Error('商品が見つかりません');tx.update(ref,data)});$('shopedit').close()}catch(e){err(e)}finally{b.disabled=false}};
