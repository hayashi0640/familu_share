import {app} from './firebase-config.js';
import {getAuth,onAuthStateChanged,createUserWithEmailAndPassword,signInWithEmailAndPassword,signOut} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {getFirestore,doc,collection,setDoc,getDocFromServer,runTransaction,onSnapshot,addDoc,updateDoc,deleteDoc,serverTimestamp,writeBatch} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
const auth=getAuth(app),db=getFirestore(app),$=id=>document.getElementById(id);
let family='',stop=[],items=[];

let generation=0, itemStop=null
const status=t=>$('status').textContent=t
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
const err=e=>status(message(e))
const run=fn=>async function(){
 const v=generation
 this.disabled=true
 try{await fn()}catch(e){if(v===generation)err(e)}finally{this.disabled=false}
}
const hash=async(s)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(x=>x.toString(16).padStart(2,'0')).join('');
const base=()=>doc(db,'families',family);
const sub=(name)=>collection(base(),name);

function hideItems(){
 document.body.classList.remove('connected','settings');$('options').hidden=true;resetYT();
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
 if(old.exists()&&!confirm('現在の家族の共有パスワードを変更しますか？'))return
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
 catch{prompt('長押ししてコピーしてください',value)}
}
$('invite').onclick=run(()=>copy(new URL('./index.html?v=2.16#family='+family,location.href).href))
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
   if(v!==generation||!confirm(c.name+' さんと買い物リストを共有しますか？'))return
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
  if(!confirm(data.name+' さんの申請を'+(approve?'承認':'拒否')+'しますか？'))return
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
   if(confirm('登録を解除しますか？'))await deleteDoc(d.ref)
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
  status(s.metadata.hasPendingWrites?'保存中…':s.metadata.fromCache?'通信の復帰待ちです。':'家族リストに接続しました。')
  items=s.docs.map(d=>({...d.data(),id:d.id}));syncTabs();render();drawFavorites();drawYT()
 },e=>{if(v===generation){hideItems();err(e)}})
}
function render(){const box=$('items');box.replaceChildren();for(const x of items.filter(x=>!x.tabMeta&&!x.favMeta&&!x.ytMeta&&x.list===$('list').value.trim()).sort(compareShopping)){const r=document.createElement('article'),c=document.createElement('input');r.classList.toggle('done',!!x.done);c.type='checkbox';c.checked=x.done;c.onchange=run(()=>updateDoc(doc(sub('items'),x.id),{done:c.checked,actor:auth.currentUser.uid,updated:serverTimestamp()}));const t=document.createElement('span');t.textContent=(x.icon?x.icon+' ':'')+x.title+' '+x.qty+' '+x.category+' '+x.note;if(x.done)t.style.textDecoration='line-through';const b=document.createElement('button');b.innerHTML="<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7\"/></svg>";b.setAttribute('aria-label','削除');b.onclick=run(async()=>{if(confirm('削除しますか？'))await deleteDoc(doc(sub('items'),x.id))});r.append(c,t,b);box.append(r)}}
$('list').oninput=render;
$('add').onclick=run(async()=>{const title=$('item').value.trim();if(!title)return;await addDoc(sub('items'),{title,qty:$('qty').value,category:$('category').value,note:$('note').value,list:$('list').value.trim(),done:false,actor:auth.currentUser.uid,updated:serverTimestamp()});$('item').value='';$('note').value=''});

async function restore(u){
 clear()
 const v=generation
 $('account').hidden=!!u;$('setup').hidden=!u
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
function drawTabs(){syncManageTab();
 $('tabs').replaceChildren();
 for(const n of tabNames){const b=button(n,async()=>{$('list').value=n;localStorage.setItem('tab:'+family,n);drawTabs();render()});b.classList.toggle('active',n===$('list').value);$('tabs').append(b)}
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
$('options').onclick=()=>{const open=document.body.classList.toggle('settings');$('ytsettings').hidden=!open;$('options').innerHTML=open?'✕':"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M12 2v4m0 12v4M2 12h4m12 0h4M5 5l3 3m8 8 3 3M5 19l3-3m8-8 3-3\"/><circle cx=\"12\" cy=\"12\" r=\"8\"/></svg>";window.scrollTo(0,0)};
$('newtab').onclick=run(async()=>{const n=prompt('新しいタブ名')?.trim();if(!n)return;if(tabNames.includes(n))throw Error('同じ名前があります');if(n.length>40)throw Error('40文字以内にしてください');await changeTabs([...tabNames,n]);$('list').value=n;drawTabs();render()});
$('renametab').onclick=run(async()=>{const old=$('list').value,n=prompt('新しい名前',old)?.trim();if(!n||n===old)return;if(tabNames.includes(n)||n.length>40)throw Error('別の40文字以内の名前にしてください');await changeTabs(tabNames.map(x=>x===old?n:x),old,n);$('list').value=n;drawTabs();render()});
$('deltab').onclick=run(async()=>{const n=$('list').value;if(tabNames.length<=1)throw Error('最後のタブは削除できません');if(items.some(x=>!x.tabMeta&&!x.favMeta&&!x.ytMeta&&x.list===n))throw Error('商品があるタブは削除できません。商品を削除してから操作してください。');if(confirm(n+' を削除しますか？'))await changeTabs(tabNames.filter(x=>x!==n))});
for(const [id,delta] of [['lefttab',-1],['righttab',1]])$(id).onclick=run(async()=>{const a=[...tabNames],i=a.indexOf($('list').value),k=i+delta;if(k<0||k>=a.length)return;[a[i],a[k]]=[a[k],a[i]];await changeTabs(a)});
for(const [id,delta] of [['minus',-1],['plus',1]])$(id).onclick=()=>{const q=$('qty'),m=q.value.match(/^(\d+)(.*)$/);q.value=Math.max(1,(m?Number(m[1]):0)+delta)+(m?m[2]:'個')};

const favId='__family_share_favorites_v25';
function favorites(){const d=items.find(x=>x.id===favId&&x.favMeta===true);return Array.isArray(d?.favorites)?d.favorites:[]}
async function editFavorites(fn){
 const ref=doc(base(),'items',favId),uid=auth.currentUser.uid;
 await runTransaction(db,async tx=>{const snap=await tx.get(ref),a=snap.data()?.favorites||[];const next=fn(a);if(next.length>200)throw Error('お気に入りは200件までです');tx.set(ref,{favMeta:true,favorites:next,actor:uid,updated:serverTimestamp()})});
}
function drawFavorites(){
 const box=$('favrows');box.replaceChildren();const a=favorites();
 if(!a.length)box.textContent='お気に入りはまだありません。';
 for(const x of a){const row=document.createElement('article'),t=document.createElement('span');t.textContent=(x.icon?x.icon+' ':'')+x.title+' '+x.qty;t.title=t.textContent;row.append(t,button('追加',async()=>{await addDoc(sub('items'),{title:x.title,qty:x.qty,category:x.category,note:x.note,icon:x.icon||'',list:$('list').value,done:false,actor:auth.currentUser.uid,updated:serverTimestamp()});status('買い物リストに追加しました。')}),button('編集',async()=>{const icon=prompt('アイコン（絵文字など、空欄で解除）',x.icon||'');if(icon===null)return;const title=prompt('商品名',x.title)?.trim();if(!title)return;const qty=prompt('数量・単位',x.qty);if(qty===null)return;const category=prompt('分類',x.category);if(category===null)return;const note=prompt('メモ',x.note);if(note===null)return;await editFavorites(a=>a.map(y=>y.id===x.id?{...y,icon:icon.slice(0,16),title:title.slice(0,100),qty:qty.slice(0,60),category:category.slice(0,40),note:note.slice(0,200)}:y))}),...[-1,1].map(delta=>button(delta<0?'↑':'↓',()=>editFavorites(a=>{const b=[...a],i=b.findIndex(y=>y.id===x.id),k=i+delta;if(i>=0&&k>=0&&k<b.length)[b[i],b[k]]=[b[k],b[i]];return b}))),button('削除',async()=>{if(confirm(x.title+' をお気に入りから削除しますか？'))await editFavorites(a=>a.filter(y=>y.id!==x.id))}));box.append(row)}
}
$('savefav').onclick=run(async()=>{const title=$('item').value.trim();if(!title)throw Error('商品名を入力してください。');const icon=prompt('アイコン（例：🥛、🥚、🧻）','');if(icon===null)return;const x={id:crypto.randomUUID(),icon:icon.slice(0,16),title,qty:$('qty').value.slice(0,60),category:$('category').value,note:$('note').value};await editFavorites(a=>[...a,x]);status('お気に入りに登録しました。')});

function compareShopping(a,b){const done=Number(!!a.done)-Number(!!b.done);if(done)return done;const mode=$('sortitems').value;const time=x=>x.updated?.toMillis?.()||0;const name=()=>String(a.title||'').localeCompare(String(b.title||''),'ja');if(mode==='name')return name();if(mode==='category')return String(a.category||'').localeCompare(String(b.category||''),'ja')||name();return mode==='old'?time(a)-time(b):time(b)-time(a)}
$('sortitems').value=localStorage.getItem('shoppingSort')||'recent';
$('sortitems').onchange=()=>{localStorage.setItem('shoppingSort',$('sortitems').value);render()};
$('opentabs').onclick=()=>{syncManageTab();$('tabdialog').showModal()};function syncManageTab(){const el=$('managetab');el.replaceChildren(...tabNames.map(n=>{const o=document.createElement('option');o.value=n;o.textContent=n;return o}));el.value=$('list').value} $('managetab').onchange=()=>{$('list').value=$('managetab').value;drawTabs();render()};
$('openfav').onclick=()=>{$('favtarget').textContent=$('list').value;drawFavorites();$('favorites').showModal()};
for(const b of document.querySelectorAll('[data-close]'))b.onclick=()=>$(b.dataset.close).close();
$('newfav').onclick=run(async()=>{const title=prompt('商品名')?.trim();if(!title)return;const icon=prompt('アイコン（例：🥛、🥚、🧻）','');if(icon===null)return;const qty=prompt('数量・単位','1個');if(qty===null)return;const category=prompt('分類','食品');if(category===null)return;const note=prompt('メモ','');if(note===null)return;await editFavorites(a=>[...a,{id:crypto.randomUUID(),title:title.slice(0,100),icon:icon.slice(0,16),qty:qty.slice(0,60),category:category.slice(0,40),note:note.slice(0,200)}])});

const ytId='__family_share_youtube_v28';
let ytPath='',ytUnlocked=new Map(),ytFamily='';
function resetYT(){$('ytsettings').hidden=true;ytPath='';ytUnlocked.clear();document.body.classList.remove('yt');$('ytpage').hidden=true;$('bottomnav').hidden=true;$('ytplayer').replaceChildren()}
function ytNodes(){const d=items.find(x=>x.id===ytId&&x.ytMeta);return Array.isArray(d?.nodes)?d.nodes:[]}
async function ytEdit(fn){const ref=doc(base(),'items',ytId),uid=auth.currentUser.uid;await runTransaction(db,async tx=>{const snap=await tx.get(ref);const a=fn(snap.data()?.nodes||[]);if(a.length>300)throw Error('登録は300件までです');tx.set(ref,{ytMeta:true,nodes:a,actor:uid,updated:serverTimestamp()})})}
async function ytHash(pass,salt){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(pass),'PBKDF2',false,['deriveBits']);const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt:new TextEncoder().encode(salt),iterations:150000,hash:'SHA-256'},key,256);return Array.from(new Uint8Array(bits),b=>b.toString(16).padStart(2,'0')).join('')}
async function ytOpen(x){if(x.lock&&ytUnlocked.get(x.id)!==x.lock){const p=prompt('親専用フォルダのパスワード');if(p===null)return;if(await ytHash(p,x.id)!==x.lock)throw Error('パスワードが違います');ytUnlocked.set(x.id,x.lock)}ytPath=x.id;$('ytplayer').replaceChildren();drawYT()}
function drawYT(){if(ytFamily!==family){ytFamily=family;ytPath='';ytUnlocked.clear();$('ytplayer').replaceChildren()}const a=ytNodes();let cur=a.find(x=>x.id===ytPath);let check=cur;while(check){if(check.lock&&ytUnlocked.get(check.id)!==check.lock){ytPath='';cur=null;$('ytplayer').replaceChildren();break}check=a.find(x=>x.id===check.parent)}if(!cur)ytPath='';$('ytcrumb').textContent=cur?cur.title:'すべてのフォルダ';$('ytback').disabled=!cur;updateYTQueue();const box=$('ytrows');box.replaceChildren();for(const x of a.filter(x=>x.parent===ytPath)){const row=document.createElement('article'),t=document.createElement('span');t.textContent=(x.type==='folder'?(x.lock?'🔒 ':'📁 '):x.type==='video'?'▶ ':'📺 ')+x.title;if(x.type==='folder'){row.append(t,button('開く',()=>ytOpen(x)))}else{const link=document.createElement('a');link.className='ytlink';link.href=x.type==='video'?'https://www.youtube.com/watch?v='+x.video:x.url;link.target='_blank';link.rel='noopener noreferrer';if(x.video||x.thumb){const img=document.createElement('img');img.className='ytthumb'+(x.type==='channel'?' channel':'');img.loading='lazy';img.alt='';img.src=x.video?'https://i.ytimg.com/vi/'+x.video+'/mqdefault.jpg':x.thumb;img.onerror=()=>img.remove();link.append(img)}link.append(t);row.append(link)}if(x.type==='video'){const toggle=button(x.skipQueue?'⊘':'◉',async()=>{await ytEdit(a=>a.map(y=>y.id===x.id?{...y,skipQueue:!y.skipQueue}:y))});toggle.innerHTML=x.skipQueue?"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"m3 3 18 18M10 5h2c6 0 10 7 10 7a20 20 0 0 1-3 4M6 6a20 20 0 0 0-4 6s4 7 10 7a10 10 0 0 0 4-1\"/></svg>":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/></svg>";toggle.className='ytqueueToggle'+(x.skipQueue?' excluded':'');toggle.setAttribute('aria-label',x.skipQueue?'連続再生に含める':'連続再生から除外');toggle.setAttribute('aria-pressed',String(!!x.skipQueue));toggle.title=x.skipQueue?'連続再生対象外':'連続再生対象';row.classList.toggle('ytExcluded',!!x.skipQueue);row.append(toggle)}else{row.append(button('編集',async()=>{if(x.lock&&ytUnlocked.get(x.id)!==x.lock){const p=prompt('現在のパスワード');if(p===null||await ytHash(p,x.id)!==x.lock)throw Error('パスワードが違います')}const title=prompt('名前',x.title)?.trim();if(!title)return;let lock=x.lock||'';if(x.type==='folder'){const p=prompt('新しいパスワード（空欄でロック解除、キャンセルで変更なし）');if(p!==null){if(p&&p.length<4)throw Error('4文字以上にしてください');lock=p?await ytHash(p,x.id):''}}await ytEdit(a=>a.map(y=>y.id===x.id?{...y,title:title.slice(0,100),lock}:y));ytUnlocked.delete(x.id)}))}row.append(button('削除',async()=>{if(x.lock&&ytUnlocked.get(x.id)!==x.lock){const p=prompt('パスワード');if(p===null||await ytHash(p,x.id)!==x.lock)throw Error('パスワードが違います')}if(!confirm('削除しますか？'))return;await ytEdit(a=>{if(a.some(y=>y.parent===x.id))throw Error('中身があるフォルダは削除できません');return a.filter(y=>y.id!==x.id)})}));row.dataset.ytid=x.id;const grip=document.createElement('button');grip.type='button';grip.className='draghandle';grip.innerHTML="<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01\" stroke-width=\"4\"/></svg>";grip.setAttribute('aria-label','上下にドラッグして並べ替え');row.prepend(grip);bindYTDrag(grip,row,x.id);box.append(row)}}
$('navshop').onclick=()=>{$('ytsettings').hidden=true;document.body.classList.remove('yt','settings');$('shopping').hidden=false;$('ytpage').hidden=true;$('ytplayer').replaceChildren();ytUnlocked.clear();ytPath='';$('options').innerHTML="<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M12 2v4m0 12v4M2 12h4m12 0h4M5 5l3 3m8 8 3 3M5 19l3-3m8-8 3-3\"/><circle cx=\"12\" cy=\"12\" r=\"8\"/></svg>"};
$('navyt').onclick=()=>{$('ytsettings').hidden=true;document.body.classList.remove('settings');$('shopping').hidden=true;document.body.classList.add('yt');$('ytpage').hidden=false;$('options').innerHTML="<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M12 2v4m0 12v4M2 12h4m12 0h4M5 5l3 3m8 8 3 3M5 19l3-3m8-8 3-3\"/><circle cx=\"12\" cy=\"12\" r=\"8\"/></svg>";drawYT()};
$('ytback').onclick=()=>{const cur=ytNodes().find(x=>x.id===ytPath);ytPath=cur?.parent||'';$('ytplayer').replaceChildren();drawYT()};
$('ytfolder').onclick=run(async()=>{const title=prompt('フォルダ名')?.trim();if(!title)return;const id=crypto.randomUUID(),p=prompt('親専用パスワード（通常フォルダは空欄）','');if(p===null)return;if(p&&p.length<4)throw Error('4文字以上にしてください');const lock=p?await ytHash(p,id):'';await ytEdit(a=>[...a,{id,parent:ytPath,type:'folder',title:title.slice(0,100),lock}])});
$('ytadd').onclick=run(async()=>{const raw=prompt('YouTube動画またはチャンネルのURL');if(!raw)return;const u=new URL(raw);if(u.protocol!=='https:'||!['youtube.com','www.youtube.com','m.youtube.com','youtu.be'].includes(u.hostname))throw Error('YouTubeのURLを入力してください');const video=u.hostname==='youtu.be'?u.pathname.split('/')[1]:u.searchParams.get('v')||(/^\/(shorts|live|embed)\//.test(u.pathname)?u.pathname.split('/')[2]:'');const isVideo=/^[A-Za-z0-9_-]{11}$/.test(video||'');if(!isVideo&&!/^\/(channel\/|@|c\/|user\/)/.test(u.pathname))throw Error('動画またはチャンネルURLを入力してください');const meta=await ytMetadata(u.href,isVideo?video:'');const title=meta.title||prompt('正式名称を自動取得できませんでした。登録名を入力してください。',isVideo?'':decodeURIComponent(u.pathname.split('/').filter(Boolean).pop()||''))?.trim();if(!title)return;await ytEdit(a=>[...a,{id:crypto.randomUUID(),parent:ytPath,type:isVideo?'video':'channel',title:title.slice(0,100),video:isVideo?video:'',url:u.href,thumb:meta.thumb||''}])});
document.addEventListener('visibilitychange',()=>{if(document.hidden){ytUnlocked.clear();ytPath='';$('ytplayer').replaceChildren();drawYT()}});


async function ytMetadata(url,video){
 const key=localStorage.getItem('ytDataKey')||'';
 if(key){try{const u=new URL(url),parts=u.pathname.split('/').filter(Boolean);const q=new URLSearchParams({part:'snippet',key});let endpoint='channels';if(video){endpoint='videos';q.set('id',video)}else if(parts[0]==='channel'){q.set('id',parts[1])}else if(parts[0]?.startsWith('@')){q.set('forHandle',parts[0])}else if(parts[0]==='user'){q.set('forUsername',parts[1])}else{return {}}const res=await fetch('https://www.googleapis.com/youtube/v3/'+endpoint+'?'+q,{signal:AbortSignal.timeout(10000)});const data=await res.json();if(!res.ok)throw Error(data.error?.message||'API取得失敗');const m=data.items?.[0]?.snippet;if(m)return {title:m.title,thumb:m.thumbnails?.medium?.url||m.thumbnails?.default?.url||''};}catch(e){status('YouTube API: '+e.message)}}
 if(!video)return {};try{const res=await fetch('https://www.youtube.com/oembed?format=json&url='+encodeURIComponent('https://www.youtube.com/watch?v='+video),{signal:AbortSignal.timeout(6000)});if(!res.ok)return {};const m=await res.json();return {title:typeof m.title==='string'?m.title:'',thumb:''}}catch{return {}}
}
$('ytapikey').onclick=()=>{const k=prompt('YouTube Data API v3 のブラウザ用APIキー（この端末に保存。空欄で解除）',localStorage.getItem('ytDataKey')||'');if(k===null)return;if(k.trim())localStorage.setItem('ytDataKey',k.trim());else localStorage.removeItem('ytDataKey')};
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
function updateYTQueue(){const n=ytQueue().length;for(const id of ['ytplayall','ytshuffle','ytfrom'])$(id).disabled=!n;$('ytplayall').textContent='▶ 連続再生 ('+n+')'}
function playYTQueue(entries){const ids=entries.map(x=>x.video);if(!ids.length)return;if(ids.length>50){status('一度に再生できる動画は50件までです。先頭50件を開きます。');ids.length=50}const url='https://www.youtube.com/watch_videos?video_ids='+ids.join(',');window.open(url,'_blank','noopener,noreferrer')}
$('ytplayall').onclick=()=>playYTQueue(ytQueue());
$('ytshuffle').onclick=()=>{const a=ytQueue();for(let i=a.length-1;i>0;i--){const k=Math.floor(Math.random()*(i+1));[a[i],a[k]]=[a[k],a[i]]}playYTQueue(a)};
$('ytfrom').onclick=()=>{const a=ytQueue(),box=$('ytfromrows');box.replaceChildren();a.forEach((x,i)=>{const b=document.createElement('button');b.textContent=(i+1)+'. '+x.title;b.onclick=()=>{$('ytfromdialog').close();const current=ytQueue(),start=current.findIndex(y=>y.id===x.id);if(start>=0)playYTQueue(current.slice(start))};box.append(b)});$('ytfromdialog').showModal()};
$('ytfromclose').onclick=()=>$('ytfromdialog').close();

const themeMedia=matchMedia('(prefers-color-scheme: dark)');function applyTheme(){const choice=localStorage.getItem('fsTheme')||'auto';$('themechoice').value=choice;document.documentElement.dataset.theme=choice==='auto'?(themeMedia.matches?'dark':'light'):choice;document.querySelector('meta[name=theme-color]').content=document.documentElement.dataset.theme==='dark'?'#101722':'#f4f6fa'}$('themechoice').onchange=()=>{localStorage.setItem('fsTheme',$('themechoice').value);applyTheme()};themeMedia.addEventListener('change',applyTheme);applyTheme();
