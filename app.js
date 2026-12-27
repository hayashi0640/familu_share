import {app} from './firebase-config.js';
import {getAuth,onAuthStateChanged,createUserWithEmailAndPassword,signInWithEmailAndPassword,signOut} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {getFirestore,doc,collection,setDoc,getDocFromServer,runTransaction,onSnapshot,addDoc,updateDoc,deleteDoc,serverTimestamp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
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
 itemStop?.();itemStop=null;items=[]
 $('shopping').hidden=true
 $('items').replaceChildren()
}
function clear(){
 ++generation
 stop.splice(0).forEach(fn=>fn())
 hideItems()
 $('admin').hidden=true
 $('join').hidden=false
 $('requests').replaceChildren()
 $('members').replaceChildren()
 $('receipt').textContent=''
 $('direct').replaceChildren()
 $('target').value=''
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
 b.textContent=label;b.onclick=run(fn);return b
}
async function copy(value){
 try{await navigator.clipboard.writeText(value);status('コピーしました。家族だけに送ってください。')}
 catch{prompt('長押ししてコピーしてください',value)}
}
$('invite').onclick=run(()=>copy(new URL('./index.html?v=2.2#family='+family,location.href).href))
$('refresh').onclick=run(()=>enter(family))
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
 $('admin').hidden=false;$('familyid').textContent=id;$('join').hidden=true
 const box=$('requests'),members=$('members')
 box.textContent=members.textContent='サーバーに確認中…'
 let proof,requests,started=false
 function draw(){
  if(!requests||!proof)return
  box.replaceChildren()
  if(requests.empty)box.textContent='参加申請は0件です。招待リンクから申請するか、申請番号で確認できます。'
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
   if(!active){active=true;$('receipt').replaceChildren();$('join').hidden=true;showItems()}
   return
  }
  if(active){active=false;hideItems();$('join').hidden=false}
  const box=$('receipt');box.replaceChildren()
  if(member===undefined||request===undefined){status('登録状況をサーバーに確認中…');return}
  if(request){
   status('申請の保存を確認しました。ホストの承認待ちです。')
   box.append('申請先 '+id+' ',button('申請番号をコピー',()=>copy(uid)))
   if(!$('name').value)$('name').value=request.name
  }else status('現在、参加申請はありません。招待リンクから申請できます。')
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
  if(s.metadata.fromCache&&$('shopping').hidden)return
  $('shopping').hidden=false
  status(s.metadata.hasPendingWrites?'保存中…':s.metadata.fromCache?'通信の復帰待ちです。':'家族リストに接続しました。')
  items=s.docs.map(d=>({...d.data(),id:d.id}));render()
 },e=>{if(v===generation){hideItems();err(e)}})
}
function render(){const box=$('items');box.replaceChildren();for(const x of items.filter(x=>x.list===$('list').value.trim()).sort((a,b)=>Number(a.done)-Number(b.done))){const r=document.createElement('article'),c=document.createElement('input');c.type='checkbox';c.checked=x.done;c.onchange=run(()=>updateDoc(doc(sub('items'),x.id),{done:c.checked,actor:auth.currentUser.uid,updated:serverTimestamp()}));const t=document.createElement('span');t.textContent=x.title+' '+x.qty+' '+x.category+' '+x.note;if(x.done)t.style.textDecoration='line-through';const b=document.createElement('button');b.textContent='削除';b.onclick=run(async()=>{if(confirm('削除しますか？'))await deleteDoc(doc(sub('items'),x.id))});r.append(c,t,b);box.append(r)}}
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
  $('family').value=invite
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
