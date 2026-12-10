'use strict';
let accessToken='',expiresAt=0;
const DRIVE='https://www.googleapis.com/drive/v3', UPLOAD='https://www.googleapis.com/upload/drive/v3/files';
const SCOPE='https://www.googleapis.com/auth/drive.file';
const jsonHeaders={'Content-Type':'application/json'};
// A short-lived OAuth token may be remembered in this tab only, with consent.
const SESSION_KEY='videobox-drive-auth-v2:'+location.pathname.replace(/index\.html$/,'').replace(/\/$/,'');
let authPending=false,startupReady=false,authMessage='',authEpoch=0;
function clearRemembered(){try{sessionStorage.removeItem(SESSION_KEY);}catch{}}
function readRemembered(){try{const v=JSON.parse(sessionStorage.getItem(SESSION_KEY)||'null');if(v&&v.client===window.VIDEOBOX_CLIENT_ID&&v.owner===config.owner&&typeof v.token==='string'&&v.token&&Number.isFinite(v.until)&&v.until>Date.now())return v;}catch{}clearRemembered();return null;}
function rememberToken(){clearRemembered();if(!config.remember||!connected())return;try{sessionStorage.setItem(SESSION_KEY,JSON.stringify({client:window.VIDEOBOX_CLIENT_ID,owner:config.owner,token:accessToken,until:expiresAt}));}catch{authMessage='Trình duyệt không cho lưu phiên; reload sẽ cần đăng nhập lại.';}}
function forgetToken(){accessToken='';expiresAt=0;clearRemembered();}
function authExpired(){forgetToken();authMessage='Phiên Google hết hạn. Bấm Kết nối lại Google.';$('connectStatus').textContent=authMessage;activity('warning','Google','Phiên đăng nhập hết hạn hoặc bị thu hồi');updateAuthUI();renderDashboard();}
function oauthReady(){return !!window.google?.accounts?.oauth2?.initTokenClient;}
function validClient(){return !!window.VIDEOBOX_CLIENT_ID&&!window.VIDEOBOX_CLIENT_ID.startsWith('YOUR_');}
function updateAuthUI(){const b=$('loginGoogle');if(!b)return;const ready=oauthReady()&&validClient()&&startupReady&&!authPending&&!busy&&!syncing&&navigator.onLine;b.disabled=!ready;b.textContent=authPending?'Đang xử lý đăng nhập…':!startupReady?'Đang khôi phục phiên…':!oauthReady()?'Đang tải Google…':connected()?'Đổi tài khoản Google':config.owner?'Kết nối lại Google':'Đăng nhập bằng Google';$('logout').disabled=authPending||busy||syncing||!startupReady;$('rememberLogin').disabled=authPending||busy||syncing||!startupReady;}
async function driveFetch(path,opts={}){
 if(!connected()){if(accessToken)authExpired();throw Error('Cần đăng nhập Google hoặc cấp lại quyền truy cập.');}
 const token=accessToken,h=new Headers(opts.headers);h.set('Authorization','Bearer '+token);
 let r;try{r=await fetch(DRIVE+path,{...opts,headers:h,cache:'no-store'});}catch{throw Error('Không kết nối được Google Drive. Kiểm tra mạng.');}
 if(!r.ok){if(r.status===401&&accessToken===token)authExpired();let msg='Google Drive HTTP '+r.status;try{msg=(await r.json()).error.message||msg;}catch{}throw Error(msg);}return r;
}
async function driveJSON(path,opts){return (await driveFetch(path,opts)).json();}
async function clearLocal(){resetDashboard();resetThumbs();stopPlayer();for(const d of document.querySelectorAll('dialog[open]'))if(d.id!=='settingsDialog')d.close();rows=[];saved.clear();await db('media','clear');await db('meta','clear');}
async function verifyGoogle(token){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);try{const r=await fetch(DRIVE+'/about?fields=user(permissionId,emailAddress,displayName,photoLink),storageQuota',{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:controller.signal});if(!r.ok){const e=Error('Không xác minh được phiên Google: HTTP '+r.status);e.status=r.status;throw e;}const result=await r.json();if(!result.user?.permissionId)throw Error('Không xác định được tài khoản Google');return result;}finally{clearTimeout(timer);}}
async function restoreLogin(){
 if(authPending||busy||syncing||connected()||!navigator.onLine)return false;
 const record=readRemembered();if(!record)return false;
 const epoch=++authEpoch;authPending=true;busy=true;updateAuthUI();try{
 const {user,storageQuota}=await verifyGoogle(record.token);if(epoch!==authEpoch)return false;
 if(user.permissionId!==record.owner||record.until<=Date.now()){clearRemembered();authMessage='Phiên không còn hợp lệ. Hãy kết nối lại Google.';return false;}
 accessToken=record.token;expiresAt=record.until;setGoogleProfile(user);setDriveQuota(storageQuota);authMessage='Đã khôi phục phiên Google.';activity('success','Google','Khôi phục phiên sau reload');return true;
 }catch(e){if(epoch!==authEpoch)return false;if(e.status===401||e.status===403){clearRemembered();authMessage='Phiên Google hết hạn hoặc bị thu hồi. Hãy kết nối lại.';}else authMessage='Chưa xác minh được phiên Google. Kiểm tra mạng hoặc kết nối lại.';activity('warning','Google','Chưa khôi phục được phiên');return false;
 }finally{authPending=false;busy=false;updateAuthUI();}}
function login(){
 if(authPending||busy||syncing||!startupReady)return;
 if(!oauthReady()||!validClient()){authMessage=validClient()?'Google chưa tải xong. Kiểm tra mạng.':'Hãy cấu hình OAuth Client ID trong config.js.';$('connectStatus').textContent=authMessage;return;}
 const epoch=++authEpoch,remember=$('rememberLogin').checked,auto=$('autoOffline').checked;
 authPending=true;busy=true;authMessage='Đang chờ Google…';$('connectStatus').textContent=authMessage;updateAuthUI();renderDashboard();
 let settled=false,validating=false;let timer;
 function finish(message){if(settled)return;settled=true;clearTimeout(timer);authPending=false;busy=false;if(message){authMessage=message;$('connectStatus').textContent=message;}render();}
 try{const client=google.accounts.oauth2.initTokenClient({client_id:window.VIDEOBOX_CLIENT_ID,scope:SCOPE,prompt:config.email&&!connected()?'':'select_account',login_hint:config.email&&!connected()?config.email:undefined,error_callback:e=>{if(settled||validating)return;activity('warning','Google','Popup bị đóng hoặc không mở được');finish(e.type==='popup_failed_to_open'?'Trình duyệt chặn popup Google. Cho phép popup rồi thử lại.':'Đã đóng cửa sổ Google. Bạn có thể thử lại.');},callback:async r=>{
 if(settled||validating||epoch!==authEpoch)return;validating=true;clearTimeout(timer);
 if(r.error||!r.access_token||!google.accounts.oauth2.hasGrantedAllScopes(r,SCOPE)){activity('warning','Google','Đăng nhập bị từ chối hoặc thiếu quyền Drive');finish('Chưa đăng nhập hoặc chưa cấp quyền Drive.');return;}
 const until=Date.now()+Number(r.expires_in)*1000-30000;
 try{if(!Number.isFinite(until)||until<=Date.now())throw Error('Token Google không hợp lệ');const {user,storageQuota}=await verifyGoogle(r.access_token);if(epoch!==authEpoch||settled)return;
 if(config.owner!==user.permissionId){forgetToken();await clearLocal();}if(epoch!==authEpoch||settled)return;
 config={owner:user.permissionId,email:user.emailAddress,auto,remember};try{localStorage.setItem('videobox-drive-config',JSON.stringify(config));}catch{}
 accessToken=r.access_token;expiresAt=until;authMessage='Đã đăng nhập Google.';rememberToken();setGoogleProfile(user);setDriveQuota(storageQuota);activity('success','Google','Đăng nhập thành công');if($('settingsDialog').open)$('settingsDialog').close();notice(authMessage);
 }catch(e){activity('error','Google',safeError(e.message));finish(e.message);return;}
 // Authorization is complete; sync failure must not discard the new token.
 finish();try{await sync();}catch(e){notice('Chưa đồng bộ: '+e.message);}
 }});timer=setTimeout(()=>finish('Đăng nhập chưa hoàn tất. Hãy mở lại cửa sổ Google.'),180000);client.requestAccessToken();}catch(e){finish('Không mở được đăng nhập Google. Hãy kiểm tra popup và kết nối.');}
}
function checkAuthExpiry(){if(accessToken&&!connected())authExpired();}
const FIELDS='id,name,size,mimeType,createdTime,description,appProperties';
async function listKind(kind){let all=[],pageToken='';do{const p=new URLSearchParams({q:`trashed = false and 'me' in owners and appProperties has { key='videobox' and value='${kind}' }`,fields:`nextPageToken,files(${FIELDS})`,pageSize:'1000',spaces:'drive'});if(pageToken)p.set('pageToken',pageToken);const r=await driveJSON('/files?'+p);all.push(...(r.files||[]));pageToken=r.nextPageToken;}while(pageToken);return all;}
function rowOf(f){const m=JSON.parse(f.description||'{}');return {id:f.id,group_id:m.group,title:m.title||f.name,category:cats.includes(m.category)?m.category:'Tuyệt',name:f.name,mime:f.mimeType,size:Number(f.size||0),created:Date.parse(f.createdTime)||0};}
async function uploadDrive(blob,m){
 const started=Date.now();
 if(!blob.size||blob.size>MAX)throw Error('File rỗng hoặc vượt 5 GiB');
 const meta={name:m.name,mimeType:m.type,description:JSON.stringify({group:m.group,title:m.title,category:m.category}),appProperties:{videobox:'video-v1'}};
 const init=await fetch(UPLOAD+'?uploadType=resumable&fields='+encodeURIComponent(FIELDS),{method:'POST',headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json','X-Upload-Content-Type':m.type,'X-Upload-Content-Length':String(blob.size)},body:JSON.stringify(meta)});
 if(!init.ok)throw Error('Không tạo được phiên upload: HTTP '+init.status);const session=init.headers.get('Location');if(!session||new URL(session).origin!=='https://www.googleapis.com')throw Error('Không nhận được phiên upload Google hợp lệ.');
 let offset=0,failures=0;const chunk=20*1024*1024;
 while(offset<blob.size){if(!connected())throw Error('Phiên đăng nhập hết hạn. Đăng nhập và thử lại.');const end=Math.min(offset+chunk,blob.size);let r;
 try{r=await fetch(session,{method:'PUT',headers:{Authorization:'Bearer '+accessToken,'Content-Type':m.type,'Content-Range':`bytes ${offset}-${end-1}/${blob.size}`},body:await blob.slice(offset,end)});}catch{r=null;}
 if(!r||r.status>=500||r.status===429){if(++failures>3)throw Error('Upload bị gián đoạn, thử lại.');await new Promise(ok=>setTimeout(ok,1000*failures));r=await fetch(session,{method:'PUT',headers:{Authorization:'Bearer '+accessToken,'Content-Range':`bytes */${blob.size}`}});}
 if(r.status===308){const range=r.headers.get('Range');const next=range?Number(range.split('-').pop())+1:0;if(!Number.isSafeInteger(next)||next<0||next>=blob.size)throw Error('Phản hồi tiến độ không hợp lệ');if(next<=offset){if(++failures>3)throw Error('Upload không tiến triển');}else failures=0;offset=next;$('formStatus').textContent=`${m.name} · ${Math.floor(offset/blob.size*100)}% · ${(offset/1048576/Math.max(1,(Date.now()-started)/1000)).toFixed(1)} MiB/s`;continue;}
 if(!r.ok)throw Error('Upload Google Drive: HTTP '+r.status);return rowOf(await r.json());
 }throw Error('Upload chưa được xác nhận');
}
const defaults=['www.w3schools.com','interactive-examples.mdn.mozilla.net'];
async function whitelistRecord(){const all=await listKind('whitelist-v1');return all.sort((a,b)=>a.id.localeCompare(b.id))[0];}
async function whitelistGet(){const f=await whitelistRecord();if(!f)return [...defaults];const a=JSON.parse(f.description||'[]');return Array.isArray(a)?a:[];}
async function whitelistPut(domains){if(!Array.isArray(domains)||domains.length>100)throw Error('Tối đa 100 tên miền');const f=await whitelistRecord(),body={description:JSON.stringify(domains)};if(f)await driveJSON('/files/'+encodeURIComponent(f.id),{method:'PATCH',headers:jsonHeaders,body:JSON.stringify(body)});else await driveJSON('/files',{method:'POST',headers:jsonHeaders,body:JSON.stringify({...body,name:'VideoBox whitelist.json',mimeType:'application/json',appProperties:{videobox:'whitelist-v1'}})});return domains;}
async function importDirectURL(m){const u=new URL(m.url);if(u.protocol!=='https:'||u.username||u.password||u.port||!(await whitelistGet()).includes(u.hostname))throw Error('URL HTTPS phải thuộc whitelist.');let r;try{r=await fetch(u.href,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});}catch{throw Error('Nguồn chặn CORS hoặc chuyển hướng. Hãy tải file về rồi upload; whitelist không bỏ qua CORS.');}if(!r.ok)throw Error('Nguồn video HTTP '+r.status);const type=(r.headers.get('Content-Type')||'').split(';')[0];let name=decodeURIComponent(u.pathname.split('/').pop()||'video.mp4');if(!type.startsWith('video/')&&!(type==='application/octet-stream'&&accept(name)))throw Error('URL không trả về file video trực tiếp.');const limit=100*1024*1024;if(Number(r.headers.get('Content-Length'))>limit)throw Error('URL tối đa 100 MiB; dùng upload file.');const reader=r.body.getReader(),chunks=[];let total=0;while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>limit){await reader.cancel();throw Error('URL vượt 100 MiB');}chunks.push(value);}const blob=new Blob(chunks,{type:mime(name,{type})});return uploadDrive(blob,{...m,name,type:blob.type});}
async function apiCore(path,opts={}){if(!connected())throw Error('Hãy đăng nhập Google trước');const method=opts.method||'GET';if(path==='/library')return (await listKind('video-v1')).flatMap(f=>{try{return [rowOf(f)];}catch{return [];}}).sort((a,b)=>a.created-b.created);if(path==='/whitelist')return method==='PUT'?whitelistPut(JSON.parse(opts.body).domains):whitelistGet();if(path==='/import-url')return importURL(JSON.parse(opts.body));if(path.startsWith('/upload?')){const m=Object.fromEntries(new URLSearchParams(path.split('?')[1]));return uploadDrive(opts.body,{...m,type:opts.headers['Content-Type']});}if(path.startsWith('/video/')&&method==='DELETE'){await driveJSON('/files/'+encodeURIComponent(path.slice(7)),{method:'PATCH',headers:jsonHeaders,body:JSON.stringify({trashed:true})});return {}; }if(path.startsWith('/group/')){const list=rows.filter(r=>r.group_id===path.slice(7));for(const r of list){const body=method==='DELETE'?{trashed:true}:{description:JSON.stringify({group:r.group_id,...JSON.parse(opts.body)})};await driveJSON('/files/'+encodeURIComponent(r.id),{method:'PATCH',headers:jsonHeaders,body:JSON.stringify(body)});}return {}; }throw Error('Tác vụ không hỗ trợ');}

async function importURL(m){
 if(!window.VIDEOBOX_PROXY_URL)return importDirectURL(m);
 const u=new URL(m.url);if(u.protocol!=='https:'||u.username||u.password||u.port||!(await whitelistGet()).includes(u.hostname))throw Error('URL HTTPS phải thuộc whitelist Drive.');
 const key=sessionStorage.getItem('videobox-proxy-key')||prompt('Nhập mã PROXY_KEY của Worker (không phải mật khẩu Google)');if(!key)throw Error('Chưa nhập mã proxy');
 async function part(start,end){let r;for(let attempt=0;attempt<3;attempt++){try{r=await proxyFetch(window.VIDEOBOX_PROXY_URL.replace(/\/$/,'')+'/range',{method:'POST',headers:{'Content-Type':'application/json','X-Proxy-Key':key},body:JSON.stringify({url:u.href,start,end})});if(r.status<500)break;}catch(e){if(attempt===2)throw Error('Không kết nối được Worker: kiểm tra SITE_ORIGIN và URL.');}await new Promise(ok=>setTimeout(ok,1000*(attempt+1)));}if(!r)throw Error('Worker không phản hồi');if(r.status!==206){if(r.status===401)sessionStorage.removeItem('videobox-proxy-key');throw Error((await r.json().catch(()=>({}))).error||'Worker HTTP '+r.status);}const range=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(r.headers.get('Content-Range')||'');if(!range||+range[1]!==start||+range[2]!==Math.min(end,+range[3]-1))throw Error('Range không hợp lệ');const b=await r.blob();if(b.size!==+range[2]-start+1)throw Error('Range thiếu dữ liệu');recordProxyBytes(b.size);return {b,size:+range[3]};}
 const first=await part(0,0);sessionStorage.setItem('videobox-proxy-key',key);const size=first.size;if(size>MAX||size<1)throw Error('Video vượt 5 GiB hoặc rỗng');const name=decodeURIComponent(u.pathname.split('/').pop()||'video.mp4');const type=mime(name,first.b);if(!type.startsWith('video/'))throw Error('Không nhận diện được định dạng video');
 return uploadDrive({size,async slice(start,end){const x=await part(start,end-1);if(x.size!==size)throw Error('Nguồn đã thay đổi dung lượng');return x.b;}},{...m,name,type});
}
async function quota(){const q=await driveJSON('/about?fields=storageQuota');setDriveQuota(q.storageQuota);}
