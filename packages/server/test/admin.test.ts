import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { loadAuthPolicy } from '../src/auth-config';

const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const apps: FastifyInstance[]=[];
afterEach(async()=>{await Promise.all(apps.splice(0).map(app=>app.close()));});
async function fixture() {
  let time=Date.UTC(2026,10,3);let ready=true;
  const store=memoryStore(), auth=memoryAuthStore();
  const policy=loadAuthPolicy({AUTH_SESSION_PER_IP:'100',AUTH_SESSION_PER_SESSION:'100'});
  const app=await buildApp({store,hashSecret:hash,newSecret:()=> 'unused',cloudReady:()=>ready,auth:{store:auth,policy,now:()=>time}});
  apps.push(app);
  async function login(email:string,admin=false) {
    const token=email+':link';const secret=email+':session';
    await auth.issue({hash:token,email,accountId:null,expiresAt:time+10000,requestHash:'r'},time);
    const account=(await auth.redeem(token,{hash:hash(secret),csrfHash:'csrf',now:time,idleMs:1000,absoluteMs:2000,requestHash:'r'}))!;
    if(admin) {
      await auth.setRole(account.accountId,true);
      await auth.issue({hash:token,email,accountId:account.accountId,expiresAt:time+10000,requestHash:'r'},time);
      await auth.redeem(token,{hash:hash(secret),csrfHash:'csrf',now:time,idleMs:1000,absoluteMs:2000,requestHash:'r'});
    }
    return {cookie:`wobble_session=${secret}`,accountId:account.accountId};
  }
  return {app,store,auth,login,now:()=>time,advance:(n:number)=>{time+=n;},ready:(value:boolean)=>{ready=value;}};
}
describe('224 authorized aggregates',()=>{
  it('serves aggregate counts only to a live admin, without caching private responses',async()=>{
    const f=await fixture();const admin=await f.login('admin@example.com',true);
    await f.login('player@example.com');await f.store.createDevice('guest');
    await f.auth.issue({hash:'pending',email:'pending@example.com',accountId:null,expiresAt:f.now()+10000,requestHash:'r'},f.now());
    const r=await f.app.inject({url:'/admin/stats',headers:{cookie:admin.cookie}});
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.json()).toMatchObject({asOf:new Date(f.now()).toISOString(),accounts:{total:2,new7Days:2,new30Days:2},devices:{guests:1},storage:{databaseBytes:null,documents:0,tombstones:0,snapshots:0}});
    expect(r.body).not.toMatch(/example.com|accountId|deviceId|csrf|secret|127.0.0.1/);
    expect((await f.app.inject({url:'/admin/stats'})).statusCode).toBe(401);
  });
  it('denies forged roles, device-only access, expired and revoked sessions',async()=>{
    const f=await fixture();const user=await f.login('player@example.com');
    for(const headers of [{},{'x-admin':'true'},{authorization:'Bearer guest'},{cookie:user.cookie,'x-admin':'true'}]) {
      const r=await f.app.inject({url:'/admin/stats?isAdmin=true',headers});
      expect(r.statusCode).toBe(headers.cookie?403:401);expect(r.body).not.toContain('accounts');
    }
    const admin=await f.login('admin@example.com',true);
    expect((await f.app.inject({url:'/admin/stats',headers:{cookie:admin.cookie}})).statusCode).toBe(200);
    await f.auth.setRole(admin.accountId,false);
    expect((await f.app.inject({url:'/admin/stats',headers:{cookie:admin.cookie}})).statusCode).toBe(401);
    const expired=await f.login('expired@example.com',true);f.advance(2000);
    expect((await f.app.inject({url:'/admin/stats',headers:{cookie:expired.cookie}})).statusCode).toBe(401);
  });
  it('fails closed when deletion journal readiness is unavailable',async()=>{
    const f=await fixture();const admin=await f.login('admin@example.com',true);f.ready(false);
    expect((await f.app.inject({url:'/admin/stats',headers:{cookie:admin.cookie}})).statusCode).toBe(503);
  });
});
