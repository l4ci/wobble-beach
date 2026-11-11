import {createHash,randomBytes} from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root=process.env.REPLAY_MEASURE_ROOT??fileURLToPath(new URL('../../..',import.meta.url));
const {buildApp}=await import(root+'/packages/server/src/app.ts');
const {memoryStore}=await import(root+'/packages/server/src/memory-store.ts');
const {memoryAuthStore}=await import(root+'/packages/server/src/auth-store.ts');
const {loadAuthPolicy}=await import(root+'/packages/server/src/auth-config.ts');
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');let now=1000,token='';
const store=memoryStore(()=>now);const app=await buildApp({store,hashSecret:hash,newSecret:()=>randomBytes(32).toString('hex'),auth:{store:memoryAuthStore(),now:()=>now,policy:loadAuthPolicy({AUTH_SESSION_PER_SESSION:'1000',AUTH_SESSION_PER_IP:'1000'}),mailer:{async sendLogin(_email:string,link:string){token=link.split('=')[1]!.split('&')[0]!;}}}});
const origin='https://wobble-beach.gg';await app.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email:'measure@example.com'}});
const login=await app.inject({method:'POST',url:'/account/confirm',headers:{origin,'x-wobble-confirm':'1'},payload:{token}});
await store.createDevice(hash('device'));const headers={origin,cookie:String(login.headers['set-cookie']).split(';')[0],'x-csrf-token':login.json().csrfToken,authorization:'Bearer device'};
let successfulPuts=0;for(let i=0;i<21;i++){now++;const r=await app.inject({method:'PUT',url:`/account/replays/r${i}`,headers,payload:{names:['A','B']}});if(r.statusCode===204)successfulPuts++;}
const list=await app.inject({url:'/account/replays',headers});const entries=list.json().replays;
const sizes=[];for(const [method,url] of [['PUT','/account/replays/size'],['POST','/replays/share']] as const){const small=JSON.stringify({text:'ü'.repeat(262138)+'x'});const statuses=[];for(const payload of [small,small.replace('x','xx')])statuses.push((await app.inject({method,url,headers:{...headers,'content-type':'application/json'},payload})).statusCode);sizes.push({method,bytes:[524288,524289],statuses});}
// A fresh device gives the quota measurement its own untouched bucket.
await store.createDevice(hash('quota'));const statuses=[];let shareId='';for(let i=0;i<11;i++){const r=await app.inject({method:'POST',url:'/replays/share',headers:{authorization:'Bearer quota'},payload:{names:['A','B']}});statuses.push(r.statusCode);shareId=r.json().shareId??shareId;}
const expiry=[];for(const dt of [30*86400000-1,30*86400000]){now=1021+dt;expiry.push((await app.inject({url:`/replays/${shareId||'missing'}`})).statusCode);}
console.log(JSON.stringify({successfulPuts,listStatus:list.statusCode,count:entries?.length??null,oldestPresent:entries?.some((r:{id:string})=>r.id==='r0')??null,sizes,shareStatuses:statuses,shareReadAfterMs:[30*86400000-1,30*86400000],expiry}));await app.close();
