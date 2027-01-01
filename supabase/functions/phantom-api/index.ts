import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { Buffer } from "node:buffer";
import { EdgeTTS } from "npm:node-edge-tts@1.2.12";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const service = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const anon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } });
const BUCKET = "phantom-assets";
const CORS = { "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods":"GET, POST, PATCH, DELETE, OPTIONS" };

function json(data: unknown, status = 200) { return new Response(JSON.stringify(data), { status, headers:{...CORS,"Content-Type":"application/json"} }); }
function error(message: string, status = 400) { return json({ error: message }, status); }
function requireAuth() { return (ctx: any) => ctx.user ? undefined : error("Please sign in to continue.",401); }
function requireAdminEmailAllowlist(emails: string[]) { return (ctx: any) => emails.some(email => email.toLowerCase() === String(ctx.user?.email||"").toLowerCase()) ? undefined : error("Owner access only.",403); }

const db:any = {
  async list(collection:string, options:any={}) {
    const {data,error:err}=await service.from("phantom_app_records").select("id,data").eq("collection",collection).limit(Math.min(Number(options.limit||1000),2000));
    if(err) throw err;
    return {items:(data||[]).map((row:any)=>({id:row.id,...row.data}))};
  },
  async get(collection:string, ids:string[], _options:any={}) {
    if(!Array.isArray(ids)||!ids.length) return [];
    const {data,error:err}=await service.from("phantom_app_records").select("id,data").eq("collection",collection).in("id",ids);
    if(err) throw err;
    const byId=new Map((data||[]).map((row:any)=>[row.id,{id:row.id,...row.data}]));
    return ids.map(id=>byId.get(id)||undefined);
  },
  async add(collection:string, records:any[]) {
    const ids:string[]=[];
    for(const record of records) {
      const id=String(record.id||crypto.randomUUID()); const data={...record}; delete data.id;
      const {error:err}=await service.from("phantom_app_records").insert({collection,id,data});
      if(err) { console.error("record insert",collection,id,err); ids.push(""); } else ids.push(id);
    }
    return ids;
  },
  async delete(collection:string, ids:string[]) {
    if(!ids.length) return [];
    const {data,error:err}=await service.from("phantom_app_records").delete().eq("collection",collection).in("id",ids).select("id");
    if(err) throw err; return (data||[]).map((row:any)=>row.id);
  },
  tx: {
    async add(collection:string, records:any[]) {
      const ids:string[]=[];
      for(const record of records) {
        const id=String(record.id||crypto.randomUUID()); const data={...record}; delete data.id;
        const {error:err}=await service.from("phantom_app_records").insert({collection,id,data});
        if(err) { console.error("record insert",collection,id,err); ids.push(""); } else ids.push(id);
      }
      return ids;
    },
    async update(collection:string, entries:any[], options:any={}) {
      const updated:any[]=[];
      for(const entry of entries) {
        const {data:found,error:readErr}=await service.from("phantom_app_records").select("id,data").eq("collection",collection).eq("id",entry.id).maybeSingle();
        if(readErr) throw readErr;
        if(entry.if && (!found || Object.entries(entry.if).some(([key,value])=>found.data?.[key]!==value))) { updated.push(undefined); continue; }
        const next=options.patch===false ? {...(entry.record||{})} : {...(found?.data||{}),...(entry.record||{})};
        const {error:writeErr}=await service.from("phantom_app_records").upsert({collection,id:entry.id,data:next,updated_at:new Date().toISOString()},{onConflict:"collection,id"});
        if(writeErr) { console.error("record update",collection,entry.id,writeErr); updated.push(undefined); } else updated.push({id:entry.id,...next});
      }
      return updated;
    }
  }
};
const storage:any = {
  async write(files:any[]) {
    const out:any[]=[];
    for(const file of files) {
      try { const binary=Uint8Array.from(atob(String(file.content||"")),c=>c.charCodeAt(0));
        const {error:err}=await service.storage.from(BUCKET).upload(file.path,binary,{contentType:file.contentType,upsert:true});
        out.push(err?undefined:{path:file.path});
      } catch(err) { console.error("storage write",err); out.push(undefined); }
    }
    return out;
  },
  async url(paths:string[]) {
    const out:any[]=[];
    for(const path of paths) { const {data,error:err}=await service.storage.from(BUCKET).createSignedUrl(path,3600); if(!err&&data?.signedUrl) out.push({path,url:data.signedUrl}); }
    return out;
  },
  async read(paths:string[]) {
    const out:any[]=[];
    for(const path of paths) {
      const {data,error:err}=await service.storage.from(BUCKET).download(path);
      if(err||!data) { out.push(undefined); continue; }
      const bytes=new Uint8Array(await data.arrayBuffer()); let binary="";
      for(let i=0;i<bytes.length;i+=0x8000) binary+=String.fromCharCode(...bytes.subarray(i,Math.min(i+0x8000,bytes.length)));
      out.push({path,content:btoa(binary)});
    }
    return out;
  },
  async delete(paths:string[]) { if(paths.length) { const {error:err}=await service.storage.from(BUCKET).remove(paths); if(err) throw err; } return paths; }
};
const notifications:any = { async send(_payload:any) { return {ok:true,delivery:"in-app-only"}; } };
const secrets:any = {
  async readGroqKey() {
    const envKey = Deno.env.get("LLAMA_API_KEY") || Deno.env.get("GROQ_API_KEY");
    if (envKey && envKey.trim()) return envKey.trim();
    const {data,error:err}=await service.rpc("phantom_get_groq_api_key");
    if(err || typeof data!=="string" || !data) throw new Error("Missing Groq API key");
    return data;
  },
  async saveGroqKey(value:string) {
    const {data,error:err}=await service.rpc("phantom_set_groq_api_key",{p_secret:value});
    if(err || data!==true) throw new Error("Could not save Groq API key");
    return true;
  },
  async hasGroqKey() {
    const envKey = Deno.env.get("LLAMA_API_KEY") || Deno.env.get("GROQ_API_KEY");
    if (envKey && envKey.trim()) return true;
    try { await this.readGroqKey(); return true; } catch { return false; }
  },
  async readPaystackTestCredentials() {
    const {data,error:err}=await service.rpc("phantom_get_paystack_test_credentials");
    if(err || !data || typeof data.publicKey!=="string" || typeof data.secretKey!=="string") throw new Error("Missing Paystack test credentials");
    return {publicKey:data.publicKey,secretKey:data.secretKey};
  },
  async savePaystackTestCredentials(publicKey:string,secretKey:string) {
    const {data,error:err}=await service.rpc("phantom_set_paystack_test_credentials",{p_public_key:publicKey,p_secret_key:secretKey});
    if(err || data!==true) throw new Error("Could not save Paystack test credentials");
    return true;
  },
  async hasPaystackTestCredentials() {
    try { await this.readPaystackTestCredentials(); return true; } catch { return false; }
  },
  async readPaystackWebhookSecret() {
    const {data,error:err}=await service.rpc("phantom_get_paystack_test_webhook_secret");
    if(err || typeof data!=="string" || !data) throw new Error("Missing Paystack webhook signing secret");
    return data;
  },
  async savePaystackWebhookSecret(value:string) {
    const {data,error:err}=await service.rpc("phantom_set_paystack_test_webhook_secret",{p_secret:value});
    if(err || data!==true) throw new Error("Could not save Paystack webhook signing secret");
    return true;
  },
  async hasPaystackWebhookSecret() {
    try { await this.readPaystackWebhookSecret(); return true; } catch { return false; }
  }
};
function router(routes:Record<string,any[]>) {
  return async (req:Request) => {
    if(req.method==="OPTIONS") return new Response("ok",{headers:CORS});
    const url=new URL(req.url), path=url.pathname.replace(/^.*\/phantom-api/,"")||"/";
    const isPaystackWebhook=req.method==="POST" && path==="/api/paystack/webhook";
    const rawWebhookBody=isPaystackWebhook ? new Uint8Array(await req.arrayBuffer()) : null;
    let body:any={}; if(req.method!=="GET"&&req.method!=="HEAD"&&!isPaystackWebhook) body=await req.json().catch(()=>({}));
    let user:any=null; const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
    if(token) { const {data}=await anon.auth.getUser(token); const u=data?.user; if(u) user={userId:u.id,email:u.email,name:u.user_metadata?.full_name||u.user_metadata?.name||u.email?.split("@")[0],picture:u.user_metadata?.avatar_url||u.user_metadata?.picture}; }
    for(const [key,handlers] of Object.entries(routes)) {
      const [method,template]=key.split(" "); if(method!==req.method) continue;
      const expected=template.split("/"), actual=path.split("/"); if(expected.length!==actual.length) continue;
      const params:any={}; let matches=true;
      for(let i=0;i<expected.length;i++) { if(expected[i].startsWith(":")) params[expected[i].slice(1)]=decodeURIComponent(actual[i]); else if(expected[i]!==actual[i]) { matches=false; break; } }
      if(!matches) continue;
      const ctx:any={req,body,params,user,rawWebhookBody};
      for(const fn of handlers) { const result=await fn(ctx); if(result instanceof Response) return new Response(result.body,{status:result.status,headers:{...CORS,...Object.fromEntries(result.headers.entries())}}); }
      return json({ok:true});
    }
    return error("Route not found.",404);
  };
}

type Profile = {
  userId:string; displayName:string; handle:string; followers:number;
  following:number; booksRead:number; chaptersRead:number; createdAt:string;
  avatarPath?:string; avatarFrame?:string; genderPreference?:string; genrePreferences?:string[];
  notificationsEnabled?:boolean;
};
type Comic = {
  id:string; title:string; synopsis:string; genre:string; genres?:string[]; authorId:string;
  authorName:string; status:string; createdAt:string; storyType?:'comic'|'novel';
  scheduleAt?:string; coverPath?:string; tags?:string[]; contentWarnings?:string[]; expectedPanelCount?:number; expectedChapterCount?:number; contentComplete?:boolean; panelCount?:number; chapterCount?:number; episodeCount?:number;
};
type Follow = { id:string; followerId:string; authorId:string; createdAt:string };
type RewardRecord = {
  id:string; userId:string; coins:number; votes:number; chapterVouchers:number;
  welcomeExpiresAt:string; dailyClaimAt?:string|null;
};
type AdminSecurity = { id:string; pinHash:string; updatedAt:string };

const ADMIN_EMAILS = ['willoughbyadewalejudah@gmail.com'];
const ownerOnly = () => requireAdminEmailAllowlist(ADMIN_EMAILS);

function lagosDay(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Lagos'}).format(date);
}
async function publishStoryNotice(comic:Comic) {
  const follows = await listFollowsFor(comic.authorId,'authorId');
  const userIds = [...new Set(follows.map(item=>item.followerId))];
  if (!userIds.length) return;
  await db.add('notifications',userIds.map(userId=>({userId,title:'New story published',body:comic.title+' is now available on Phantom Novels.',createdAt:new Date().toISOString(),read:false})));
  await notifications.send({userIds,notification:{title:'A story you may like is here',body:comic.title+' has just been published.',url:'/'},data:{kind:'story-published',storyId:comic.id}});
}
async function publishChapterNotice(comic:Comic,chapterNumber:number,title:string) {
  const follows = await listFollowsFor(comic.authorId,'authorId');
  const userIds = [...new Set(follows.map(item=>item.followerId))];
  if (!userIds.length) return;
  const body = comic.title+' · Chapter '+chapterNumber+': '+title;
  await db.add('notifications',userIds.map(userId=>({userId,title:'New chapter from a creator you follow',body,createdAt:new Date().toISOString(),read:false})));
  await notifications.send({userIds,notification:{title:'A new chapter is here',body:comic.title+' has a new chapter: '+title,url:'/'},data:{kind:'chapter-published',storyId:comic.id,chapterNumber:String(chapterNumber)}});
}
export const scheduledStoryPublisher = async (_event:{type:'cron';name:string;scheduledTime:string}) => {
  const page = await db.list<Comic>('comics',{limit:100});
  const now = Date.now();
  let released = 0;
  for (const comic of page.items) {
    if (comic.status !== 'scheduled' || !comic.scheduleAt || new Date(comic.scheduleAt).getTime() > now) continue;
    if (!(await hasAuthorAgreement(comic.authorId))) continue;
    const [updated] = await db.tx.update('comics',[{id:comic.id,record:{status:'published',publishedAt:new Date().toISOString()},if:{status:'scheduled',scheduleAt:comic.scheduleAt}}],{patch:true});
    if (updated) { released++; await publishStoryNotice(comic); }
  }
  const chapters = await db.list<{id:string;comicId:string;chapterNumber:number;title:string;status?:string;scheduleAt?:string}>('novel_chapters',{limit:1000});
  let releasedChapters = 0;
  for (const chapter of chapters.items) {
    if (chapter.status !== 'scheduled' || !chapter.scheduleAt || new Date(chapter.scheduleAt).getTime() > now) continue;
    const [comic] = await db.get<Comic>('comics',[chapter.comicId]);
    if (!comic || comic.status !== 'published' || !(await hasAuthorAgreement(comic.authorId))) continue;
    const [updated] = await db.tx.update('novel_chapters',[{id:chapter.id,record:{status:'published',publishedAt:new Date().toISOString()},if:{status:'scheduled',scheduleAt:chapter.scheduleAt}}],{patch:true});
    if (updated) { releasedChapters++; await publishChapterNotice(comic,chapter.chapterNumber,chapter.title); }
  }
  return {statusCode:200,body:JSON.stringify({released,releasedChapters})};
};
export const dailyReadingReminder = async (_event:{type:'cron';name:string;scheduledTime:string}) => {
  const profiles = await db.list<Profile>('profiles',{limit:100});
  const today = lagosDay();
  const eligible = profiles.items.filter(profile=>profile.notificationsEnabled);
  if (!eligible.length) return {statusCode:200};
  const records = await db.get<{id:string}>('reading_challenge_days',eligible.map(profile=>profile.userId+'_'+today));
  const userIds = eligible.filter((_profile,index)=>!records[index]).map(profile=>profile.userId);
  if (userIds.length) {
    await notifications.send({userIds,notification:{title:'Your Phantom reading challenge awaits',body:'Read a story today to keep your 7-day challenge moving.',url:'/'},data:{kind:'daily-reading-reminder',day:today}});
    await db.add('notifications',userIds.map(userId=>({userId,title:'Daily reading reminder',body:'Read a story today to keep your 7-day challenge moving.',createdAt:new Date().toISOString(),read:false})));
  }
  return {statusCode:200,body:JSON.stringify({reminded:userIds.length})};
};

async function hashPin(pin:string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pin));
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2,'0')).join('');
}
async function checkPin(pin:string) {
  const {data:allowed,error:guardError} = await service.rpc('phantom_consume_admin_pin_attempt');
  if (guardError || allowed !== true) return false;
  const [record] = await db.get<AdminSecurity>('admin_security',['owner'],{consistent:true});
  const valid = Boolean(record && (await hashPin(pin)) === record.pinHash);
  if (valid) {
    const {error:resetError} = await service.rpc('phantom_reset_admin_pin_attempts');
    if (resetError) console.error('Admin PIN attempt counter could not be reset.');
  }
  return valid;
}
async function ensureProfile(user:{userId:string;email?:string;name?:string}) {
  const [existing] = await db.get<Profile>('profiles',[user.userId],{consistent:true});
  if (!existing) throw new Error('Choose a unique display name before submitting a story.');
  return existing;
}
async function hasAuthorAgreement(userId:string) {
  const [acceptance] = await db.get<{id:string;userId:string;agreementType:string;version:string}>('agreement_acceptances',[userId+'_author_1.0'],{consistent:true});
  return Boolean(acceptance && acceptance.userId===userId && acceptance.agreementType==='author' && acceptance.version==='1.0');
}
function requireAuthorAgreement() {
  return async (ctx:any) => await hasAuthorAgreement(ctx.user!.userId) ? undefined : error('Please review and accept the Creator Agreement before creating, editing or publishing stories.',403);
}
async function getAudioAccess(userId:string,email?:string) {
  const isOwner = String(email || '').toLowerCase() === ADMIN_EMAILS[0].toLowerCase();
  if (isOwner) return {isOwner:true,freeUntil:null,freeDaysRemaining:null,hasActiveSubscription:true,requiresSubscription:false};
  const [profile] = await db.get<Profile>('profiles',[userId],{consistent:true});
  const createdAt = profile?.createdAt ? new Date(profile.createdAt).getTime() : 0;
  const freeUntilTime = Number.isFinite(createdAt) && createdAt > 0 ? createdAt + 30*24*60*60*1000 : 0;
  const now = Date.now();
  const freePeriodActive = freeUntilTime > now;
  const subscriptions = await db.list<{id:string;userId:string;status:string;currentPeriodEnd?:string}>('audio_subscriptions',{limit:1000});
  const hasActiveSubscription = subscriptions.items.some(item => item.userId === userId && item.status === 'active' && (!item.currentPeriodEnd || new Date(item.currentPeriodEnd).getTime() > now));
  return {isOwner:false,freeUntil:freeUntilTime ? new Date(freeUntilTime).toISOString() : null,freeDaysRemaining:freePeriodActive ? Math.ceil((freeUntilTime-now)/(24*60*60*1000)) : 0,hasActiveSubscription,requiresSubscription:!freePeriodActive && !hasActiveSubscription};
}
function normalizeName(value:string) {
  return value.trim().normalize('NFKC').toLocaleLowerCase('en-US').replace(/\s+/g,' ');
}
async function profileWithAvatar(profile:Profile) {
  if (!profile.avatarPath) return profile;
  const [asset] = await storage.url([profile.avatarPath]);
  return {...profile,avatarUrl:asset?.url || ''};
}
async function ensureRewards(userId:string) {
  const [existing] = await db.get<RewardRecord>('rewards',[userId],{consistent:true});
  if (existing) return existing;
  const now = Date.now();
  const reward:RewardRecord = {
    id:userId,userId,coins:5,votes:5,chapterVouchers:1,
    welcomeExpiresAt:new Date(now + 7*24*60*60*1000).toISOString(),dailyClaimAt:null
  };
  const [id] = await db.tx.add('rewards',[reward]);
  if (id) return reward;
  const [raced] = await db.get<RewardRecord>('rewards',[userId],{consistent:true});
  if (!raced) throw new Error('Could not create welcome reward.');
  return raced;
}
async function listFollowsFor(userId:string, field:'followerId'|'authorId') {
  const page = await db.list<Follow>('follows',{limit:100});
  return page.items.filter(item => item[field] === userId);
}

async function verifyPaystackWebhookSignature(rawBody:Uint8Array,header:string,secret:string) {
  const fields=header.split(',').map(value=>value.trim());
  const timestamp=fields.find(value=>value.startsWith('t='))?.slice(2);
  const signatures=fields.filter(value=>value.startsWith('v1=')).map(value=>value.slice(3).split(':').pop()||'');
  const seconds=Number(timestamp);
  if(!timestamp || !Number.isFinite(seconds) || Math.abs(Date.now()/1000-seconds)>300 || !signatures.length) return false;
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-512'},false,['sign']);
  const prefix=new TextEncoder().encode(timestamp+'.');
  const payload=new Uint8Array(prefix.length+rawBody.length); payload.set(prefix); payload.set(rawBody,prefix.length);
  const digest=new Uint8Array(await crypto.subtle.sign('HMAC',key,payload));
  const expected=Array.from(digest).map(value=>value.toString(16).padStart(2,'0')).join('');
  return signatures.some(signature=>{
    if(!/^[a-f0-9]{128}$/i.test(signature)) return false;
    let mismatch=0; for(let i=0;i<expected.length;i++) mismatch |= expected.charCodeAt(i)^signature.toLowerCase().charCodeAt(i);
    return mismatch===0;
  });
}

export const handler = router({
  'POST /api/paystack/webhook': [async ctx => {
    if (!(ctx.rawWebhookBody instanceof Uint8Array) || ctx.rawWebhookBody.length===0) return error('Invalid webhook body.',400);
    const signature=ctx.req.headers.get('Paystack-Signature') || '';
    if (!signature) return error('Missing Paystack signature.',401);
    let webhookSecret:string;
    try { webhookSecret=await secrets.readPaystackWebhookSecret(); }
    catch { return error('Paystack test webhook signing secret is not configured.',503); }
    if (!(await verifyPaystackWebhookSignature(ctx.rawWebhookBody,signature,webhookSecret))) return error('Invalid Paystack webhook signature.',401);
    let event:any;
    try { event=JSON.parse(new TextDecoder().decode(ctx.rawWebhookBody)); }
    catch { return error('Invalid webhook JSON.',400); }
    const eventId=String(event?.data?.id || event?.data?.reference || crypto.randomUUID());
    const recordId='paystack_test_'+String(event.event||'event')+'_'+eventId;
    const [existing]=await db.get<{id:string}>('paystack_webhook_events',[recordId],{consistent:true});
    if(!existing) {
      const [saved]=await db.tx.add('paystack_webhook_events',[{id:recordId,provider:'paystack',mode:'test',event:String(event.event||'unknown'),reference:String(event?.data?.reference||''),receivedAt:new Date().toISOString()}]);
      if(!saved) return error('Webhook receipt could not be recorded.',500);
    }
    return json({received:true,duplicate:Boolean(existing)});
  }],
  'POST /api/internal/publish-scheduled': [async ctx => {
    const supplied = String(ctx.req.headers.get('x-phantom-cron-secret') || '');
    if (!supplied) return error('Forbidden.',403);
    const {data:secretRow,error:secretError}=await service.from('phantom_app_records').select('data').eq('collection','system_secrets').eq('id','scheduled_publish_token').maybeSingle();
    if (secretError || !secretRow?.data?.value || supplied !== secretRow.data.value) return error('Forbidden.',403);
    const now = Date.now();
    const comicPage = await db.list<Comic>('comics',{limit:1000});
    let releasedStories = 0;
    for (const comic of comicPage.items) {
      if (comic.status !== 'scheduled' || !comic.scheduleAt || new Date(comic.scheduleAt).getTime() > now) continue;
      if (!(await hasAuthorAgreement(comic.authorId))) continue;
      const [updated] = await db.tx.update('comics',[{id:comic.id,record:{status:'published',publishedAt:new Date().toISOString()},if:{status:'scheduled',scheduleAt:comic.scheduleAt}}],{patch:true});
      if (updated) { releasedStories++; await publishStoryNotice(comic); }
    }
    const chapterPage = await db.list<{id:string;comicId:string;chapterNumber:number;title:string;status?:string;scheduleAt?:string}>('novel_chapters',{limit:2000});
    let releasedChapters = 0;
    for (const chapter of chapterPage.items) {
      if (chapter.status !== 'scheduled' || !chapter.scheduleAt || new Date(chapter.scheduleAt).getTime() > now) continue;
      const [comic] = await db.get<Comic>('comics',[chapter.comicId]);
      if (!comic || comic.status !== 'published' || !(await hasAuthorAgreement(comic.authorId))) continue;
      const [updated] = await db.tx.update('novel_chapters',[{id:chapter.id,record:{status:'published',publishedAt:new Date().toISOString()},if:{status:'scheduled',scheduleAt:chapter.scheduleAt}}],{patch:true});
      if (updated) { releasedChapters++; await publishChapterNotice(comic,chapter.chapterNumber,chapter.title); }
    }
    return json({ok:true,releasedStories,releasedChapters});
  }],
  'POST /api/admin/migration/records': [requireAuth(),ownerOnly(),async ctx => {
    const body = ctx.body as {pin?:string;collection?:string;records?:any[];legacyOwnerIds?:string[]};
    if (!await checkPin(String(body.pin || ''))) return error('Admin PIN required.',401);
    const allowed = new Set(['comics','novel_chapters','comic_panels','profiles','profile_names','notifications','reading_challenge_days','audio_subscriptions','rewards','follows','story_stats','story_reviews','saved_stories','reading_progress','reading_lists','reading_list_items','story_reports','chapter_comments','reading_bookmarks']);
    const collection = String(body.collection || '');
    if (!allowed.has(collection)) return error('This collection is not allowed for migration.',400);
    if (!Array.isArray(body.records) || body.records.length<1 || body.records.length>100) return error('Send between 1 and 100 records per batch.',400);
    const legacyOwnerIds = new Set((Array.isArray(body.legacyOwnerIds)?body.legacyOwnerIds:[]).map(value=>String(value)).filter(Boolean));
    const rows = [];
    for (const source of body.records) {
      if (!source || typeof source!=='object' || Array.isArray(source)) return error('A migration record has an invalid format.',400);
      const record = structuredClone(source);
      const id = String(record.id || '');
      if (!id || id.length>200) return error('Every migration record needs a valid id.',400);
      for (const field of ['userId','authorId','ownerId','followerId','followingId']) {
        if (typeof record[field]==='string' && legacyOwnerIds.has(record[field])) record[field]=ctx.user!.userId;
      }
      if (typeof record.email==='string' && record.email.toLowerCase()===String(ctx.user!.email||'').toLowerCase()) record.userId=ctx.user!.userId;
      delete record.id;
      rows.push({collection,id,data:record,owner_id:ctx.user!.userId,is_public:collection==='comics'&&record.status==='published'});
    }
    const {data,error:err}=await service.from('phantom_app_records').upsert(rows,{onConflict:'collection,id',ignoreDuplicates:true}).select('id');
    if (err) return error('Migration batch could not be saved: '+err.message,500);
    return json({ok:true,collection,received:rows.length,inserted:(data||[]).length,skipped:rows.length-(data||[]).length});
  }],
  'POST /api/admin/migration/assets': [requireAuth(),ownerOnly(),async ctx => {
    const body=ctx.body as {pin?:string;assets?:{path?:string;content?:string;contentType?:string}[]};
    if (!await checkPin(String(body.pin||''))) return error('Admin PIN required.',401);
    if (!Array.isArray(body.assets)||body.assets.length<1||body.assets.length>5) return error('Send between 1 and 5 assets per batch.',400);
    for (const asset of body.assets) {
      const path=String(asset.path||'');
      if (!/^(story-covers|comic-panels|avatars)\/[a-zA-Z0-9_./-]+$/.test(path)||path.includes('..')) return error('An asset path is invalid.',400);
      if (!['image/jpeg','image/png','image/webp'].includes(String(asset.contentType||''))) return error('Only JPG, PNG and WebP images can be imported.',400);
      if (!asset.content||asset.content.length>7000000) return error('An asset is empty or larger than 5 MB.',413);
    }
    const saved=await storage.write(body.assets.map(asset=>({path:asset.path,content:asset.content,contentType:asset.contentType})));
    const inserted=saved.filter(Boolean).length;
    return json({ok:inserted===body.assets.length,received:body.assets.length,uploaded:inserted,failed:body.assets.length-inserted},inserted===body.assets.length?200:500);
  }],
  'POST /api/internal/import-legacy': [async ctx => {
    if(!ctx.user||String(ctx.user.email||'').toLowerCase()!=='willoughbyadewalejudah@gmail.com') return error('Owner access only.',403);
    if(!await checkPin(String(ctx.body?.pin||''))) return error('Admin PIN required.',401);
    const offset=Math.max(0,Math.floor(Number(ctx.body?.offset)||0));
    const limit=Math.min(3,Math.max(1,Math.floor(Number(ctx.body?.limit)||1)));
    const legacyBase='https://api-v2.appdeploy.ai/app/phantom-novels-vlq8qq';
    const listResponse=await fetch(legacyBase+'/api/comics',{signal:AbortSignal.timeout(20000)});
    if(!listResponse.ok) return error('The old Phantom Novels story list is not reachable ('+listResponse.status+').',502);
    const listPayload=await listResponse.json();
    const allStories=Array.isArray(listPayload?.items)?listPayload.items:[];
    const selected=allStories.slice(offset,offset+limit);
    const results:any[]=[];
    for(const legacy of selected) {
      const storyId=String(legacy.id||'');
      if(!storyId) { results.push({ok:false,title:legacy.title||'',reason:'Missing story id'}); continue; }
      const contentResponse=await fetch(legacyBase+'/api/comics/'+encodeURIComponent(storyId)+'/offline',{signal:AbortSignal.timeout(25000)});
      if(!contentResponse.ok) { results.push({ok:false,id:storyId,title:legacy.title,reason:'Story content unavailable: '+contentResponse.status}); continue; }
      const content=await contentResponse.json();
      let coverPath=legacy.coverPath||null;
      if(typeof content.cover==='string'&&content.cover.startsWith('data:')) {
        const match=content.cover.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
        if(match) {
          const ext=match[1]==='image/png'?'png':match[1]==='image/webp'?'webp':'jpg';
          coverPath='story-covers/'+storyId.replace(/[^a-zA-Z0-9_-]/g,'_')+'.'+ext;
          const saved=await storage.write([{path:coverPath,content:match[2],contentType:match[1]}]);
          if(!saved[0]) { results.push({ok:false,id:storyId,title:legacy.title,reason:'Cover upload failed'}); continue; }
        }
      }
      const story={...legacy,authorId:ctx.user.userId,coverPath,importedFrom:'legacy-phantom-novels',legacyStoryId:storyId};
      delete story.cover; delete story.views; delete story.rating; delete story.reviewCount;
      const {error:storyError}=await service.from('phantom_app_records').upsert({
        collection:'comics',id:storyId,data:story,owner_id:ctx.user.userId,is_public:true
      },{onConflict:'collection,id'});
      if(storyError) { results.push({ok:false,id:storyId,title:legacy.title,reason:'Story record failed: '+storyError.message}); continue; }
      let chapterCount=0, panelCount=0, panelFailures=0;
      if(Array.isArray(content.chapters)&&content.chapters.length) {
        const chapterRows=content.chapters.filter((chapter:any)=>chapter&&chapter.id&&chapter.title&&chapter.content).map((chapter:any)=>({
          collection:'novel_chapters',id:String(chapter.id),data:{...chapter,comicId:storyId},owner_id:ctx.user.userId,is_public:true
        }));
        if(chapterRows.length) {
          const {error:chapterError}=await service.from('phantom_app_records').upsert(chapterRows,{onConflict:'collection,id'});
          if(chapterError) results.push({ok:false,id:storyId,title:legacy.title,reason:'Chapter import failed: '+chapterError.message});
          else chapterCount=chapterRows.length;
        }
      }
      if(Array.isArray(content.panels)&&content.panels.length) {
        for(let start=0;start<content.panels.length;start+=8) {
          const batch=content.panels.slice(start,start+8);
          const loaded=await Promise.all(batch.map(async (panel:any)=>{
            const number=Number(panel.panelNumber);
            if(!Number.isInteger(number)||number<1) return null;
            try {
              const response=await fetch(legacyBase+'/api/comics/'+encodeURIComponent(storyId)+'/offline-panel/'+number,{signal:AbortSignal.timeout(20000)});
              if(!response.ok) return null;
              const payload=await response.json();
              const match=String(payload?.url||'').match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
              if(!match) return null;
              const ext=match[1]==='image/png'?'png':match[1]==='image/webp'?'webp':'jpg';
              const imagePath='comic-panels/'+storyId+'/'+String(panel.episodeNumber||1)+'-'+number+'.'+ext;
              return {panel,number,content:match[2],contentType:match[1],imagePath};
            } catch { return null; }
          }));
          for(const asset of loaded.filter(Boolean) as any[]) {
            const saved=await storage.write([{path:asset.imagePath,content:asset.content,contentType:asset.contentType}]);
            if(!saved[0]) { panelFailures++; continue; }
            const record={...asset.panel,comicId:storyId,imagePath:asset.imagePath};
            const {error:panelError}=await service.from('phantom_app_records').upsert({
              collection:'comic_panels',id:String(record.id||storyId+'_'+record.panelNumber),data:record,owner_id:ctx.user.userId,is_public:true
            },{onConflict:'collection,id'});
            if(panelError) panelFailures++; else panelCount++;
          }
          panelFailures+=batch.length-loaded.filter(Boolean).length;
        }
      }
      results.push({ok:true,id:storyId,title:legacy.title,storyType:legacy.storyType||'novel',chapters:chapterCount,panels:panelCount,panelFailures,coverImported:Boolean(coverPath)});
    }
    return json({ok:true,totalPublicStories:allStories.length,offset,processed:selected.length,hasMore:offset+selected.length<allStories.length,results});
  }],
  'GET /api/_healthcheck': [async () => json({ok:true,app:'Phantom Novels'})],
  'GET /api/comics': [async () => {
    const page = await db.list<Comic>('comics',{limit:100});
    const published = page.items.filter(item => item.status === 'published');
    const views = await db.list<{id:string;comicId:string;views:number}>('story_stats',{limit:500});
    const reviews = await db.list<{id:string;comicId:string;rating:number}>('story_reviews',{limit:1000});
    const coverPaths = published.map(item => item.coverPath).filter((path): path is string => Boolean(path));
    const coverAssets = coverPaths.length ? await storage.url(coverPaths) : [];
    const coverMap = new Map(coverAssets.map(asset => [asset.path, asset.url]));
    return json({items:published.map(item=>({...item,cover:item.coverPath ? coverMap.get(item.coverPath) || '' : '',views:views.items.find(v=>v.comicId===item.id)?.views||0,rating:(reviews.items.filter(r=>r.comicId===item.id).reduce((sum,r)=>sum+r.rating,0)/(reviews.items.filter(r=>r.comicId===item.id).length||1)),reviewCount:reviews.items.filter(r=>r.comicId===item.id).length}))});
  }],
  'GET /api/me': [requireAuth(), async ctx => {
    const [profile] = await db.get<Profile>('profiles',[ctx.user!.userId],{consistent:true});
    if (!profile) return json({profile:null,rewards:null,saved:[],reading:[]});
    const follows = await listFollowsFor(ctx.user!.userId,'followerId');
    const rewards = await ensureRewards(ctx.user!.userId);
    const savedPage = await db.list<{id:string;userId:string;comicId:string}>('saved_stories',{limit:500});
    const readingPage = await db.list<{id:string;userId:string;comicId:string;updatedAt:string}>('reading_progress',{limit:500});
    const audioAccess = await getAudioAccess(ctx.user!.userId,ctx.user!.email);
    return json({profile:await profileWithAvatar({...profile,following:follows.length}),rewards:{coins:rewards.coins,votes:rewards.votes,chapterVouchers:Date.now() <= new Date(rewards.welcomeExpiresAt).getTime() ? rewards.chapterVouchers : 0,welcomeExpiresAt:rewards.welcomeExpiresAt,dailyClaimAt:rewards.dailyClaimAt},audioAccess,saved:savedPage.items.filter(item=>item.userId===ctx.user!.userId).map(item=>item.comicId),reading:readingPage.items.filter(item=>item.userId===ctx.user!.userId)});
  }],
  'POST /api/profile/claim-name': [requireAuth(), async ctx => {
    const body = ctx.body as {displayName?:string;genderPreference?:string;genrePreferences?:string[]};
    const displayName = String(body.displayName || '').trim();
    const allowedGenders = ['Male','Female','Non-Binary','Other'];
    const allowedGenres = ['Action','Adventure','Comedy','Drama','Fantasy','Historical','Horror','Mystery','Romance','Science Fiction','Slice of Life','Supernatural','Thriller','Isekai','School Life','Others'];
    if (!allowedGenders.includes(String(body.genderPreference || ''))) return error('Choose a valid gender preference.',400);
    const selectedGenres = Array.isArray(body.genrePreferences) ? [...new Set(body.genrePreferences.map(String))].filter(g => allowedGenres.includes(g)) : [];
    if (selectedGenres.length === 0 || selectedGenres.length !== body.genrePreferences?.length) return error('Choose at least one valid genre preference.',400);
    if (displayName.length < 3 || displayName.length > 24) return error('Name must be 3 to 24 characters.',400);
    const key = normalizeName(displayName);
    const [existingProfile] = await db.get<Profile>('profiles',[ctx.user!.userId],{consistent:true});
    if (existingProfile) return error('Your profile already exists. Edit your profile to change the name.',409);
    const [taken] = await db.get<{id:string;userId:string}>('profile_names',[key],{consistent:true});
    if (taken) return error('That name is already taken. Choose another.',409);
    const page = await db.list<Profile>('profiles',{limit:500});
    if (page.items.some(p => normalizeName(p.displayName) === key)) return error('That name is already taken. Choose another.',409);
    const [reserved] = await db.tx.add('profile_names',[{id:key,userId:ctx.user!.userId,displayName}]);
    if (!reserved) return error('That name is already taken. Choose another.',409);
    const profile:Profile = {userId:ctx.user!.userId,displayName,handle:displayName.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'').slice(0,24),followers:0,following:0,booksRead:0,chaptersRead:0,createdAt:new Date().toISOString(),avatarFrame:'gold',genderPreference:String(body.genderPreference),genrePreferences:selectedGenres};
    const [created] = await db.tx.add('profiles',[{id:ctx.user!.userId,...profile}]);
    if (!created) { await db.delete('profile_names',[key]); return error('Profile could not be created.',500); }
    const rewards = await ensureRewards(ctx.user!.userId);
    return json({profile,rewards});
  }],
  'POST /api/profile/update': [requireAuth(), async ctx => {
    const body = ctx.body as {displayName?:string;avatarData?:string;contentType?:string;avatarFrame?:string};
    const [profile] = await db.get<Profile>('profiles',[ctx.user!.userId],{consistent:true});
    if (!profile) return error('Choose a display name first.',409);
    const displayName = String(body.displayName || '').trim();
    if (displayName.length < 3 || displayName.length > 24) return error('Name must be 3 to 24 characters.',400);
    const frame = ['gold','violet','rose','plain'].includes(String(body.avatarFrame)) ? String(body.avatarFrame) : 'gold';
    const newKey = normalizeName(displayName), oldKey = normalizeName(profile.displayName);
    if (newKey !== oldKey) {
      const [taken] = await db.get<{id:string;userId:string}>('profile_names',[newKey],{consistent:true});
      if (taken && taken.userId !== ctx.user!.userId) return error('That name is already taken. Choose another.',409);
      const existingProfiles = await db.list<Profile>('profiles',{limit:500});
      if (existingProfiles.items.some(p => p.userId !== ctx.user!.userId && normalizeName(p.displayName) === newKey)) return error('That name is already taken. Choose another.',409);
      if (!taken) {
        const [reserved] = await db.tx.add('profile_names',[{id:newKey,userId:ctx.user!.userId,displayName}]);
        if (!reserved) return error('That name is already taken. Choose another.',409);
      }
    }
    let avatarPath = profile.avatarPath;
    if (body.avatarData) {
      const contentType = String(body.contentType || '');
      const ext = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
      if (!['image/jpeg','image/png','image/webp'].includes(contentType)) return error('Unsupported profile picture format.',400);
      if (body.avatarData.length > 2800000) return error('Profile picture is too large. Choose an image under 2 MB.',413);
      avatarPath = 'avatars/' + ctx.user!.userId + '.' + ext;
      const [saved] = await storage.write([{path:avatarPath,content:body.avatarData,contentType}]);
      if (!saved) return error('Profile picture could not be uploaded.',500);
    }
    const updatedProfile:Profile = {...profile,displayName,handle:displayName.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'').slice(0,24),avatarPath,avatarFrame:frame};
    const [updated] = await db.tx.update('profiles',[{id:ctx.user!.userId,record:updatedProfile}],{patch:true});
    if (!updated) return error('Profile could not be updated.',500);
    if (newKey !== oldKey) await db.delete('profile_names',[oldKey]);
    return json({profile:await profileWithAvatar(updatedProfile)});
  }],
  'POST /api/rewards/daily': [requireAuth(), async ctx => {
    const userId = ctx.user!.userId;
    const reward = await ensureRewards(userId);
    const now = Date.now();
    const last = reward.dailyClaimAt ? new Date(reward.dailyClaimAt).getTime() : 0;
    if (now - last < 24*60*60*1000) return error('Your next daily reward is available in 24 hours.',429);
    const [updated] = await db.tx.update('rewards',[{
      id:userId,
      record:{coins:reward.coins+5,votes:reward.votes+5,dailyClaimAt:new Date(now).toISOString()},
      if:{dailyClaimAt:reward.dailyClaimAt ?? undefined}
    }],{patch:true});
    if (!updated) return error('Reward claim changed. Refresh and try again.',409);
    const [fresh] = await db.get<RewardRecord>('rewards',[userId],{consistent:true});
    return json({rewards:fresh});
  }],
  'GET /api/reading-lists': [requireAuth(), async ctx => {
    const lists = await db.list<{id:string;userId:string;title:string;createdAt:string}>('reading_lists',{limit:500});
    const items = await db.list<{id:string;listId:string;userId:string;comicId:string;createdAt:string}>('reading_list_items',{limit:1000});
    const ownLists = lists.items.filter(item=>item.userId===ctx.user!.userId).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
    return json({items:ownLists.map(list=>({...list,stories:items.items.filter(item=>item.listId===list.id&&item.userId===ctx.user!.userId).map(item=>item.comicId)}))});
  }],
  'POST /api/reading-lists': [requireAuth(), async ctx => {
    const body=ctx.body as {title?:string};
    const title=String(body.title||'').trim();
    if(title.length<2||title.length>40) return error('List names must be 2 to 40 characters.',400);
    const page=await db.list<{id:string;userId:string}>('reading_lists',{limit:500});
    if(page.items.filter(item=>item.userId===ctx.user!.userId).length>=30) return error('You can create up to 30 reading lists.',409);
    const id=ctx.user!.userId+'_'+crypto.randomUUID();
    const [created]=await db.tx.add('reading_lists',[{id,userId:ctx.user!.userId,title,createdAt:new Date().toISOString()}]);
    if(!created) return error('Reading list could not be created.',500);
    return json({id,title,stories:[]},201);
  }],
  'POST /api/reading-lists/:id/items': [requireAuth(), async ctx => {
    const body=ctx.body as {comicId?:string};
    const comicId=String(body.comicId||'');
    const [list]=await db.get<{id:string;userId:string}>('reading_lists',[ctx.params.id],{consistent:true});
    const [comic]=await db.get<Comic>('comics',[comicId]);
    if(!list||list.userId!==ctx.user!.userId) return error('Reading list not found.',404);
    if(!comic||comic.status!=='published') return error('Published story not found.',404);
    const id=ctx.params.id+'_'+comicId;
    const [created]=await db.tx.add('reading_list_items',[{id,listId:ctx.params.id,userId:ctx.user!.userId,comicId,createdAt:new Date().toISOString()}]);
    if(!created) return error('This story is already in that list.',409);
    return json({ok:true},201);
  }],
  'DELETE /api/reading-lists/:id/items/:comicId': [requireAuth(), async ctx => {
    const [list]=await db.get<{id:string;userId:string}>('reading_lists',[ctx.params.id],{consistent:true});
    if(!list||list.userId!==ctx.user!.userId) return error('Reading list not found.',404);
    const id=ctx.params.id+'_'+ctx.params.comicId;
    const [item]=await db.get<{id:string;userId:string}>('reading_list_items',[id],{consistent:true});
    if(!item||item.userId!==ctx.user!.userId) return error('Story is not in this list.',404);
    await db.delete('reading_list_items',[id]);
    return json({ok:true});
  }],
  'DELETE /api/reading-lists/:id': [requireAuth(), async ctx => {
    const [list]=await db.get<{id:string;userId:string}>('reading_lists',[ctx.params.id],{consistent:true});
    if(!list||list.userId!==ctx.user!.userId) return error('Reading list not found.',404);
    const items=await db.list<{id:string;listId:string;userId:string}>('reading_list_items',{limit:1000});
    const owned=items.items.filter(item=>item.listId===ctx.params.id&&item.userId===ctx.user!.userId);
    for(const item of owned) await db.delete('reading_list_items',[item.id]);
    await db.delete('reading_lists',[ctx.params.id]);
    return json({ok:true});
  }],
  'POST /api/library/save': [requireAuth(), async ctx => {
    const body = ctx.body as {comicId?:string};
    const comicId = String(body.comicId || '');
    const [comic] = await db.get<Comic>('comics',[comicId]);
    if (!comic || comic.status !== 'published') return error('Published story not found.',404);
    const id = ctx.user!.userId + '_' + comicId;
    const [existing] = await db.get<{id:string;userId:string;comicId:string}>('saved_stories',[id],{consistent:true});
    if (existing) { await db.delete('saved_stories',[id]); return json({saved:false}); }
    const [created] = await db.tx.add('saved_stories',[{id,userId:ctx.user!.userId,comicId,createdAt:new Date().toISOString()}]);
    if (!created) return error('Could not save this story.',500);
    return json({saved:true});
  }],
  'POST /api/comics/:id/view': [requireAuth(), async ctx => {
    const [comic] = await db.get<Comic>('comics',[ctx.params.id]);
    if (!comic || comic.status !== 'published') return error('Published story not found.',404);
    const [current] = await db.get<{id:string;comicId:string;views:number}>('story_stats',[ctx.params.id],{consistent:true});
    if (current) await db.tx.update('story_stats',[{id:ctx.params.id,record:{views:(current.views||0)+1,lastViewedAt:new Date().toISOString()},if:{views:current.views}}],{patch:true});
    else await db.tx.add('story_stats',[{id:ctx.params.id,comicId:ctx.params.id,views:1,lastViewedAt:new Date().toISOString()}]);
    const progressId = ctx.user!.userId + '_' + ctx.params.id;
    const [progress] = await db.get<{id:string;userId:string;comicId:string;updatedAt:string}>('reading_progress',[progressId],{consistent:true});
    if (progress) await db.tx.update('reading_progress',[{id:progressId,record:{updatedAt:new Date().toISOString()},if:{updatedAt:progress.updatedAt}}],{patch:true});
    else await db.tx.add('reading_progress',[{id:progressId,userId:ctx.user!.userId,comicId:ctx.params.id,updatedAt:new Date().toISOString()}]);
    return json({ok:true});
  }],
  'GET /api/comics/:id/reviews': [async ctx => {
    const page = await db.list<{id:string;comicId:string;rating:number;body:string;displayName:string;createdAt:string}>('story_reviews',{limit:100});
    const items = page.items.filter(item=>item.comicId===ctx.params.id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
    return json({items,average:items.length?items.reduce((sum,item)=>sum+item.rating,0)/items.length:0});
  }],
  'POST /api/comics/:id/reviews': [requireAuth(), async ctx => {
    const body = ctx.body as {rating?:number;body?:string};
    const rating = Number(body.rating);
    const reviewText = String(body.body||'').trim();
    if (!Number.isInteger(rating)||rating<1||rating>5||reviewText.length<3||reviewText.length>1000) return error('Choose a 1–5 star rating and write a review of 3–1000 characters.',400);
    const [comic] = await db.get<Comic>('comics',[ctx.params.id]);
    if (!comic||comic.status!=='published') return error('Published story not found.',404);
    const [profile] = await db.get<Profile>('profiles',[ctx.user!.userId]);
    const id = ctx.user!.userId + '_' + ctx.params.id;
    const record = {id,comicId:ctx.params.id,userId:ctx.user!.userId,displayName:profile?.displayName||'Reader',rating,body:reviewText,createdAt:new Date().toISOString()};
    const [existing] = await db.get('story_reviews',[id]);
    const [saved] = existing ? await db.tx.update('story_reviews',[{id,record}],{patch:false}) : await db.tx.add('story_reviews',[record]);
    if (!saved) return error('Review could not be saved.',500);
    return json({review:record});
  }],
  'POST /api/comics/:id/report': [requireAuth(), async ctx => {
    const body = ctx.body as {reason?:string;details?:string};
    const reason = String(body.reason||'').trim();
    if (!['Copyright','Inappropriate content','Harassment','Spam','Other'].includes(reason)) return error('Choose a valid report reason.',400);
    const [id] = await db.add('story_reports',[{comicId:ctx.params.id,userId:ctx.user!.userId,reason,details:String(body.details||'').slice(0,1000),status:'pending',createdAt:new Date().toISOString()}]);
    if (!id) return error('Report could not be submitted.',500);
    return json({ok:true},201);
  }],
  'GET /api/notifications': [requireAuth(), async ctx => {
    const page = await db.list<{id:string;userId:string;title:string;body:string;createdAt:string;read?:boolean}>('notifications',{limit:200});
    return json({items:page.items.filter(item=>item.userId===ctx.user!.userId).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))});
  }],
  'POST /api/notifications/read': [requireAuth(), async ctx => {
    const page = await db.list<{id:string;userId:string;read?:boolean}>('notifications',{limit:200});
    const unread = page.items.filter(item=>item.userId===ctx.user!.userId&&!item.read);
    for (const item of unread.slice(0,50)) await db.tx.update('notifications',[{id:item.id,record:{read:true}}],{patch:true});
    return json({ok:true,updated:unread.length});
  }],
  'GET /api/reading/challenge': [requireAuth(), async ctx => {
    const today = lagosDay();
    const keys = Array.from({length:7},(_,index)=>{const date=new Date(Date.now()-(6-index)*86400000);return lagosDay(date);});
    const ids = keys.map(day=>ctx.user!.userId+'_'+day);
    const records = await db.get<{id:string;day:string;storyId:string;storyTitle:string}>('reading_challenge_days',ids,{consistent:true});
    const days = keys.map((day,index)=>({day,completed:Boolean(records[index]),storyTitle:records[index]?.storyTitle||''}));
    let streak=0;
    for(let i=days.length-1;i>=0;i--){if(days[i].completed)streak++;else break;}
    return json({today,completedToday:days[6].completed,completedDays:days.filter(day=>day.completed).length,streak,days});
  }],
  'POST /api/reading/challenge/complete': [requireAuth(), async ctx => {
    const body = ctx.body as {storyId?:string};
    const storyId = String(body.storyId||'');
    const [comic] = await db.get<Comic>('comics',[storyId]);
    if(!comic||comic.status!=='published') return error('Choose a published story to complete the reading challenge.',404);
    const day = lagosDay();
    const id = ctx.user!.userId+'_'+day;
    const [existing] = await db.get<{id:string}>('reading_challenge_days',[id],{consistent:true});
    if(existing) return error('You have already completed today’s reading challenge.',409);
    const [created] = await db.tx.add('reading_challenge_days',[{id,userId:ctx.user!.userId,day,storyId,storyTitle:comic.title,completedAt:new Date().toISOString()}]);
    if(!created) return error('Today’s challenge has already been recorded.',409);
    return json({ok:true,day,storyTitle:comic.title});
  }],
  'GET /api/notifications/preferences': [requireAuth(), async ctx => {
    const [profile] = await db.get<Profile>('profiles',[ctx.user!.userId]);
    return json({enabled:Boolean(profile?.notificationsEnabled)});
  }],
  'POST /api/notifications/preferences': [requireAuth(), async ctx => {
    const body = ctx.body as {enabled?:boolean};
    const [profile] = await db.get<Profile>('profiles',[ctx.user!.userId],{consistent:true});
    if(!profile) return error('Create your reader profile first.',409);
    const enabled = Boolean(body.enabled);
    const [updated] = await db.tx.update('profiles',[{id:ctx.user!.userId,record:{notificationsEnabled:enabled}}],{patch:true});
    if(!updated) return error('Notification preference could not be saved.',500);
    return json({enabled});
  }],
  'GET /api/my-stories/:id/analytics': [requireAuth(), async ctx => {
    const [comic]=await db.get<Comic>('comics',[ctx.params.id],{consistent:true});
    if(!comic||comic.authorId!==ctx.user!.userId) return error('Story not found or access denied.',404);
    const [stats]=await db.get<{views:number}>('story_stats',[comic.id]);
    const progress=await db.list<{comicId:string;userId:string;updatedAt:string}>('reading_progress',{limit:1000});
    const reviews=await db.list<{comicId:string;rating:number;body:string;createdAt:string}>('story_reviews',{limit:1000});
    const ownProgress=progress.items.filter(item=>item.comicId===comic.id);
    const ownReviews=reviews.items.filter(item=>item.comicId===comic.id);
    const average=ownReviews.length?ownReviews.reduce((sum,item)=>sum+item.rating,0)/ownReviews.length:0;
    return json({views:stats?.views||0,readers:new Set(ownProgress.map(item=>item.userId)).size,progressRecords:ownProgress.length,reviewCount:ownReviews.length,averageRating:average,publishedAt:(comic as any).publishedAt||null});
  }],
  'GET /api/my-stories': [requireAuth(), async ctx => {
    const page = await db.list<Comic>('comics',{limit:500});
    const own = page.items.filter(item=>item.authorId===ctx.user!.userId).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
    const paths = own.map(item=>item.coverPath).filter((path):path is string=>Boolean(path));
    const assets = paths.length ? await storage.url(paths) : [];
    const coverMap = new Map(assets.map(asset=>[asset.path,asset.url]));
    return json({items:own.map(item=>({...item,id:item.id,cover:item.coverPath ? coverMap.get(item.coverPath)||'' : ''}))});
  }],
  'PATCH /api/comics/:id': [requireAuth(), requireAuthorAgreement(), async ctx => {
    const [record] = await db.get<Omit<Comic,'id'>>('comics',[ctx.params.id],{consistent:true});
    const comic:Comic|null = record ? {...record,id:ctx.params.id} : null;
    if (!comic || comic.authorId!==ctx.user!.userId) return error('Story not found or access denied.',404);
    const body = ctx.body as {title?:string;synopsis?:string;genre?:string;genres?:string[];tags?:string[];contentWarnings?:string[];coverData?:string;coverContentType?:string};
    const title = String(body.title ?? comic.title).trim();
    const synopsis = String(body.synopsis ?? comic.synopsis).trim();
    if (!title || title.length>120 || !synopsis || synopsis.length>3000) return error('Enter a valid title and synopsis.',400);
    const allowedGenres = ['Action','Adventure','Comedy','Drama','Fantasy','Historical','Horror','Mystery','Romance','Science Fiction','Slice of Life','Supernatural','Thriller','Isekai','School Life','Others'];
    const genres = Array.isArray(body.genres) ? [...new Set(body.genres.map(value=>String(value).trim()).filter(value=>allowedGenres.includes(value)))].slice(0,3) : [String(body.genre ?? comic.genre)];
    if (!genres.length || genres.length !== (Array.isArray(body.genres) ? body.genres.length : 1)) return error('Choose between 1 and 3 valid genres.',400);
    const tags = Array.isArray(body.tags) ? [...new Set(body.tags.map(tag=>String(tag).trim().replace(/^#/,'').toLowerCase()).filter(Boolean))].slice(0,10) : comic.tags||[];
    if (tags.some(tag=>!/^[a-z0-9 _-]{1,24}$/.test(tag))) return error('Each tag must be 1 to 24 valid characters.',400);
    const allowedWarnings=['Violence','Strong language','Mature themes','Scary scenes'];
    const contentWarnings=Array.isArray(body.contentWarnings)?[...new Set(body.contentWarnings.map(String).filter(value=>allowedWarnings.includes(value)))]:comic.contentWarnings||[];
    if(contentWarnings.length!==(body.contentWarnings||contentWarnings).length) return error('Choose valid content warnings.',400);
    let coverPath = comic.coverPath;
    if (body.coverData) {
      const type=String(body.coverContentType||'');
      if (!['image/jpeg','image/png','image/webp'].includes(type)) return error('Choose a JPG, PNG or WebP cover image.',400);
      // Base64 expands a 5 MB image to approximately 6.99 MB.
      if (body.coverData.length>7000000) return error('Cover image must be no larger than 5 MB.',413);
      const ext=type==='image/png'?'png':type==='image/webp'?'webp':'jpg';
      coverPath='story-covers/'+ctx.user!.userId+'/'+crypto.randomUUID()+'.'+ext;
      const [saved]=await storage.write([{path:coverPath,content:body.coverData,contentType:type}]);
      if (!saved) return error('Cover could not be uploaded.',500);
    }
    const [updated]=await db.tx.update('comics',[{id:comic.id,record:{title,synopsis,genre:genres[0],genres,tags,contentWarnings,coverPath}}],{patch:true});
    if (!updated) return error('Story details could not be saved.',500);
    const [asset]=coverPath ? await storage.url([coverPath]) : [];
    return json({ok:true,cover:asset?.url||''});
  }],
  'POST /api/comics': [requireAuth(), requireAuthorAgreement(), async ctx => {
    const body = ctx.body as {title?:string;synopsis?:string;genre?:string;genres?:string[];tags?:string[];contentWarnings?:string[];storyType?:'comic'|'novel';scheduleAt?:string;coverData?:string;coverContentType?:string;expectedPanelCount?:number;expectedChapterCount?:number};
    const title = String(body.title || '').trim();
    const synopsis = String(body.synopsis || '').trim();
    if (!title || !synopsis) return error('A title and synopsis are required.',400);
    if (title.length > 120 || synopsis.length > 3000) return error('Comic details are too long.',400);
    const storyType = body.storyType === 'novel' ? 'novel' : 'comic';
    const expectedPanelCount = Number(body.expectedPanelCount || 0);
    const expectedChapterCount = Number(body.expectedChapterCount || 0);
    const allowedGenres = ['Action','Adventure','Comedy','Drama','Fantasy','Historical','Horror','Mystery','Romance','Science Fiction','Slice of Life','Supernatural','Thriller','Isekai','School Life','Others'];
    const rawGenres = Array.isArray(body.genres) ? body.genres.map(value=>String(value).trim()) : [String(body.genre || 'Fantasy')];
    const selectedGenres = [...new Set(rawGenres)].filter(value=>allowedGenres.includes(value));
    if (!selectedGenres.length || selectedGenres.length > 3 || selectedGenres.length !== rawGenres.length) return error('Choose between 1 and 3 valid genres.',400);
    const rawTags = Array.isArray(body.tags) ? body.tags.map(tag=>String(tag).trim().replace(/^#/,'').toLowerCase()).filter(Boolean) : [];
    if (rawTags.some(tag=>!/^[a-z0-9 _-]{1,24}$/.test(tag))) return error('Each story tag must use letters, numbers, spaces, hyphens or underscores and be 1 to 24 characters.',400);
    const tags = [...new Set(rawTags)].slice(0,10);
    const allowedWarnings=['Violence','Strong language','Mature themes','Scary scenes'];
    const contentWarnings=Array.isArray(body.contentWarnings)?[...new Set(body.contentWarnings.map(String).filter(value=>allowedWarnings.includes(value)))]:[];
    if(contentWarnings.length!==(body.contentWarnings||[]).length) return error('Choose valid content warnings.',400);
    if (storyType === 'comic' && (expectedPanelCount < 45 || expectedPanelCount > 50)) return error('A comic episode must contain 45 to 50 panels.',400);
    if (storyType === 'novel' && (expectedChapterCount < 1 || expectedChapterCount > 100)) return error('A novella must contain between 1 and 100 chapters.',400);
    const profile = await ensureProfile(ctx.user!);
    const scheduleAt = body.scheduleAt ? new Date(body.scheduleAt).toISOString() : undefined;
    if(body.scheduleAt && (!scheduleAt || new Date(scheduleAt).getTime() < Date.now()+5*60*1000 || new Date(scheduleAt).getTime() > Date.now()+365*86400000)) return error('Choose a publication time at least 5 minutes from now and within one year.',400);
    let coverPath:string|undefined;
    if (body.coverData) {
      const contentType = String(body.coverContentType || '');
      if (!['image/jpeg','image/png','image/webp'].includes(contentType)) return error('Choose a JPG, PNG or WebP cover image.',400);
      // Base64 expands a 5 MB image to approximately 6.99 MB.
      if (body.coverData.length > 7000000) return error('Cover image must be no larger than 5 MB.',413);
      const extension = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
      coverPath = 'story-covers/' + ctx.user!.userId + '/' + crypto.randomUUID() + '.' + extension;
      const [uploaded] = await storage.write([{path:coverPath,content:body.coverData,contentType}]);
      if (!uploaded) return error('Cover image could not be uploaded. Please try again.',500);
    }
    const [id] = await db.add('comics',[{
      title,synopsis,genre:selectedGenres[0],genres:selectedGenres,tags,contentWarnings,
      authorId:ctx.user!.userId,authorName:profile.displayName,status:'pending',scheduleAt,coverPath,
      storyType,expectedPanelCount,expectedChapterCount,contentComplete:false,createdAt:new Date().toISOString()
    }]);
    if (!id) {
      if (coverPath) await storage.delete([coverPath]);
      return error('The comic could not be saved.',500);
    }
    return json({id,status:'pending',coverUploaded:Boolean(coverPath)},201);
  }],
  'POST /api/comics/:id/content': [requireAuth(), requireAuthorAgreement(), async ctx => {
    const [comicRecord] = await db.get<Omit<Comic,'id'>>('comics',[ctx.params.id],{consistent:true});
    const comic:Comic|null = comicRecord ? {...comicRecord,id:ctx.params.id} : null;
    if (!comic || comic.authorId !== ctx.user!.userId || (comic.status !== 'pending' && !(comic.status === 'published' && comic.storyType === 'comic'))) return error('This story is not available for editing.',404);
    const body = ctx.body as {storyType?:'comic'|'novel';panels?:{panelNumber:number;episodeNumber?:number;episodePanelNumber?:number;data:string;contentType:string}[];chapters?:{title:string;content:string}[]};
    if (comic.storyType === 'comic') {
      if (body.storyType !== 'comic' || !Array.isArray(body.panels) || body.panels.length < 1 || body.panels.length > 5) return error('Upload comic panels in groups of up to five.',400);
      const existing = await db.list<{id:string;comicId:string;panelNumber:number;episodeNumber?:number;episodePanelNumber?:number;imagePath:string}>('comic_panels',{limit:1000});
      const savedNumbers = new Set(existing.items.filter(item=>item.comicId===comic.id).map(item=>item.panelNumber));
      const paths:string[] = [];
      const records:{id:string;comicId:string;panelNumber:number;episodeNumber:number;episodePanelNumber:number;imagePath:string}[] = [];
      for (const panel of body.panels) {
        const number = Number(panel.panelNumber);
        const episodeNumber = Number(panel.episodeNumber || 1);
        const episodePanelNumber = Number(panel.episodePanelNumber || number);
        if (!Number.isInteger(number) || number < 1 || number > 5000 || !Number.isInteger(episodeNumber) || episodeNumber < 1 || episodeNumber > 100 || !Number.isInteger(episodePanelNumber) || episodePanelNumber < 1 || episodePanelNumber > 50 || savedNumbers.has(number) || (episodeNumber === 1 && number > (comic.expectedPanelCount || 50)) || !['image/jpeg','image/png','image/webp'].includes(panel.contentType) || panel.data.length > 1400000) return error('A panel is invalid, duplicated or too large.',400);
        const ext = panel.contentType === 'image/png' ? 'png' : panel.contentType === 'image/webp' ? 'webp' : 'jpg';
        const path = 'comic-panels/' + comic.id + '/' + number + '.' + ext;
        paths.push(path);
        records.push({id:comic.id+'_'+number,comicId:comic.id,panelNumber:number,episodeNumber,episodePanelNumber,imagePath:path});
      }
      const uploaded = await storage.write(body.panels.map((panel,index)=>({path:paths[index],content:panel.data,contentType:panel.contentType})));
      if (uploaded.length !== body.panels.length) return error('Some panel images could not be uploaded. Please retry.',500);
      const added = await db.tx.add('comic_panels',records);
      if (added.length !== records.length || added.some(id=>!id)) return error('Panel records could not be saved. Please retry.',500);
      const all = await db.list<{id:string;comicId:string;panelNumber:number;episodeNumber?:number}>('comic_panels',{limit:1000});
      const ownPanels = all.items.filter(item=>item.comicId===comic.id);
      const count = ownPanels.length;
      const episodeCount = Math.max(1,...ownPanels.map(item=>item.episodeNumber || 1));
      if (count >= (comic.expectedPanelCount || 45)) await db.tx.update('comics',[{id:comic.id,record:{contentComplete:true,panelCount:count,episodeCount}}],{patch:true});
      return json({saved:records.length,panelCount:count,episodeCount,complete:count >= (comic.expectedPanelCount || 45)});
    }
    if (body.storyType !== 'novel' || !Array.isArray(body.chapters) || body.chapters.length !== comic.expectedChapterCount || body.chapters.some(chapter=>!String(chapter.title||'').trim() || !String(chapter.content||'').trim() || chapter.content.length>50000)) return error('Add complete chapter titles and text before submitting.',400);
    const records = body.chapters.map((chapter,index)=>({id:comic.id+'_'+(index+1),comicId:comic.id,chapterNumber:index+1,title:String(chapter.title).trim().slice(0,120),content:String(chapter.content).trim(),createdAt:new Date().toISOString()}));
    const added = await db.tx.add('novel_chapters',records);
    if (added.length !== records.length || added.some(id=>!id)) return error('Some chapters could not be saved.',500);
    await db.tx.update('comics',[{id:comic.id,record:{contentComplete:true,chapterCount:records.length}}],{patch:true});
    return json({saved:records.length,complete:true});
  }],
  'POST /api/comics/:id/chapters': [requireAuth(), requireAuthorAgreement(), async ctx => {
    const [record] = await db.get<Comic>('comics',[ctx.params.id],{consistent:true});
    if(!record || record.authorId!==ctx.user!.userId || record.storyType!=='novel') return error('Novella not found or access denied.',404);
    const body=ctx.body as {chapterId?:string;title?:string;content?:string;authorThoughts?:string;status?:string;scheduleAt?:string};
    const title=String(body.title||'').trim(),content=String(body.content||'').trim(),authorThoughts=String(body.authorThoughts||'').trim();
    if(!title||title.length>120||!content||content.length>50000||authorThoughts.length>5000)return error('Enter a valid chapter title and content.',400);
    const scheduleAt=body.scheduleAt?new Date(body.scheduleAt).toISOString():undefined;
    if(body.status==='scheduled'&&(!scheduleAt||new Date(scheduleAt).getTime()<Date.now()+5*60*1000||new Date(scheduleAt).getTime()>Date.now()+365*86400000)) return error('Choose a chapter publication time at least 5 minutes from now and within one year.',400);
    const status=body.status==='published'?'published':body.status==='scheduled'?'scheduled':'draft';
    const page=await db.list<{id:string;comicId:string;chapterNumber:number;title:string;content:string;status?:string}>('novel_chapters',{limit:1000});
    const own=page.items.filter(item=>item.comicId===ctx.params.id);
    if(body.chapterId){const existing=own.find(item=>item.id===body.chapterId);if(!existing)return error('Chapter not found.',404);const [updated]=await db.tx.update('novel_chapters',[{id:existing.id,record:{title,content,authorThoughts,status,scheduleAt:scheduleAt||null,updatedAt:new Date().toISOString()}}],{patch:true});if(!updated)return error('Chapter could not be updated.',500);if(status==='published') await publishChapterNotice(record,existing.chapterNumber,title);return json({ok:true,id:existing.id,status});}
    const chapterNumber=Math.max(0,...own.map(item=>item.chapterNumber||0))+1,id=ctx.params.id+'_'+chapterNumber;
    const [created]=await db.tx.add('novel_chapters',[{id,comicId:ctx.params.id,chapterNumber,title,content,authorThoughts,status,scheduleAt:scheduleAt||null,createdAt:new Date().toISOString()}]);
    if(!created)return error('Chapter could not be saved.',500);
    await db.tx.update('comics',[{id:ctx.params.id,record:{chapterCount:chapterNumber}}],{patch:true});
    if(status==='published') await publishChapterNotice(record,chapterNumber,title);
    return json({ok:true,id,status,scheduleAt:scheduleAt||null},201);
  }],
  'GET /api/comics/:id/offline': [async ctx => {
    const [comicRecord] = await db.get<Omit<Comic,'id'>>('comics',[ctx.params.id]);
    const comic:Comic|null = comicRecord ? {...comicRecord,id:ctx.params.id} : null;
    if (!comic || comic.status !== 'published') return error('Published story not found.',404);
    let cover = '';
    if (comic.coverPath) {
      const [asset] = await storage.read([comic.coverPath]);
      if (asset?.content) { const ext = comic.coverPath.split('.').pop()?.toLowerCase(); const mime = ext==='png'?'image/png':ext==='webp'?'image/webp':'image/jpeg'; cover = `data:${mime};base64,${asset.content}`; }
    }
    if (comic.storyType === 'novel') {
      const page = await db.list<{id:string;comicId:string;chapterNumber:number;title:string;content:string;authorThoughts?:string;status?:string}>('novel_chapters',{limit:1000});
      const chapters = page.items.filter(item=>item.comicId===comic.id && item.status!=='draft' && item.status!=='scheduled').sort((a,b)=>a.chapterNumber-b.chapterNumber);
      return json({cover,chapters,panels:[]});
    }
    const page = await db.list<{id:string;comicId:string;panelNumber:number;episodeNumber?:number;episodePanelNumber?:number;imagePath:string}>('comic_panels',{limit:1000});
    const panels = page.items.filter(item=>item.comicId===comic.id).sort((a,b)=>(a.episodeNumber||1)-(b.episodeNumber||1)||(a.episodePanelNumber||a.panelNumber)-(b.episodePanelNumber||b.panelNumber));
    return json({cover,chapters:[],panels:panels.map(panel=>({id:panel.id,panelNumber:panel.panelNumber,episodeNumber:panel.episodeNumber||1,episodePanelNumber:panel.episodePanelNumber||panel.panelNumber}))});
  }],
  'GET /api/comics/:id/offline-panel/:panelNumber': [async ctx => {
    const [comic] = await db.get<Comic>('comics',[ctx.params.id]);
    if (!comic || comic.status!=='published' || comic.storyType!=='comic') return error('Published comic not found.',404);
    const number = Number(ctx.params.panelNumber);
    if (!Number.isInteger(number) || number<1 || number>5000) return error('Invalid panel number.',400);
    const page = await db.list<{id:string;comicId:string;panelNumber:number;imagePath:string}>('comic_panels',{limit:1000});
    const panel = page.items.find(item=>item.comicId===comic.id && item.panelNumber===number);
    if (!panel) return error('Comic panel not found.',404);
    const [asset] = await storage.read([panel.imagePath]);
    if (!asset?.content) return error('Comic panel image is missing.',404);
    const ext = panel.imagePath.split('.').pop()?.toLowerCase();
    const mime = ext==='png'?'image/png':ext==='webp'?'image/webp':'image/jpeg';
    return json({url:`data:${mime};base64,${asset.content}`});
  }],
  'GET /api/comics/:id/audio/:chapterNumber/:voice': [requireAuth(),async ctx => {
    const audioAccess = await getAudioAccess(ctx.user!.userId,ctx.user!.email);
    if (audioAccess.requiresSubscription) return error('AUDIO_SUBSCRIPTION_REQUIRED: Your 30-day free audiobook period has ended. Subscribe to continue listening.',402);
    const [comicRecord] = await db.get<Omit<Comic,'id'>>('comics',[ctx.params.id],{consistent:true});
    const comic:Comic|null = comicRecord ? {...comicRecord,id:ctx.params.id} : null;
    if (!comic || comic.status !== 'published' || comic.storyType !== 'novel') return error('Published novella not found.',404);
    const chapterNumber = Number(ctx.params.chapterNumber);
    if (!Number.isInteger(chapterNumber) || chapterNumber < 1 || chapterNumber > 100) return error('Invalid chapter number.',400);
    const chapterPage = await db.list<{id:string;comicId:string;chapterNumber:number;title:string;content:string;status?:string;updatedAt?:string}>('novel_chapters',{limit:1000});
    const matchingChapters = chapterPage.items.filter(item => item.comicId === ctx.params.id && Number(item.chapterNumber) === chapterNumber && item.status !== 'draft' && item.status !== 'scheduled');
    if (matchingChapters.length !== 1) return error(matchingChapters.length ? 'This chapter has duplicate records. Audio is paused to avoid reading another story.' : 'Published chapter not found for this story.',404);
    const chapter = matchingChapters[0];
    const chapterText = String(chapter.content || '').trim();
    if (!chapterText) return error('This published chapter has no readable text.',404);
    const allowedVoices = ['en-US-ChristopherNeural','en-US-GuyNeural','en-US-AriaNeural','en-US-JennyNeural'];
    const voice = String(ctx.params.voice || '');
    if (!allowedVoices.includes(voice)) return error('Choose one of the available audiobook voices.',400);
    const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ctx.params.id + '\n' + chapter.id + '\n' + chapter.title + '\n' + chapterText + '\n' + voice));
    const hash = Array.from(new Uint8Array(digest)).map(value => value.toString(16).padStart(2,'0')).join('');
    const path = 'audio/chapters/' + ctx.params.id + '/' + chapterNumber + '-' + hash + '.mp3';
    const [cached] = await storage.read([path]);
    if (!cached?.content) {
      const tts = new EdgeTTS({voice,lang:'en-US',outputFormat:'audio-24khz-48kbitrate-mono-mp3',timeout:25000});
      const audioParts:Uint8Array[] = [];
      for await (const part of tts.streamAudio(comic.title + '. By ' + comic.authorName + '. Chapter ' + chapterNumber + '. ' + chapter.title + '. ' + chapterText)) {
        if (part instanceof Uint8Array) audioParts.push(part);
      }
      if (!audioParts.length) return error('Edge TTS did not return audio. Please try again.',502);
      const audioBase64 = Buffer.concat(audioParts.map(part => Buffer.from(part))).toString('base64');
      const [saved] = await storage.write([{path,content:audioBase64,contentType:'audio/mpeg'}]);
      if (!saved) return error('The chapter audio could not be saved. Please try again.',500);
    }
    const [asset] = await storage.url([path]);
    if (!asset?.url) return error('The chapter audio is not available yet. Please try again.',503);
    return json({url:asset.url,voice,format:'audio/mpeg',cached:Boolean(cached?.content),storyId:ctx.params.id,chapterNumber,chapterTitle:chapter.title,chapterId:chapter.id});
  }],
  'GET /api/comics/:id/comments': [async ctx => {
    const page=await db.list<{id:string;comicId:string;chapterNumber:number;paragraphIndex:number;anchorText:string;userId:string;displayName:string;body:string;parentId?:string;createdAt:string}>('chapter_comments',{limit:1000});
    return json({items:page.items.filter(item=>item.comicId===ctx.params.id).sort((a,b)=>a.createdAt.localeCompare(b.createdAt))});
  }],
  'POST /api/comics/:id/comments': [requireAuth(),async ctx => {
    const [comic]=await db.get<Comic>('comics',[ctx.params.id]);
    if(!comic||comic.status!=='published') return error('Published story not found.',404);
    const body=ctx.body as {chapterNumber?:number;paragraphIndex?:number;anchorText?:string;body?:string;parentId?:string};
    const chapterNumber=Number(body.chapterNumber),paragraphIndex=Number(body.paragraphIndex);
    const message=String(body.body||'').trim(),anchorText=String(body.anchorText||'').trim().slice(0,500);
    if(!Number.isInteger(chapterNumber)||chapterNumber<1||!Number.isInteger(paragraphIndex)||paragraphIndex<0||!message||message.length>2000) return error('Write a comment of 1 to 2,000 characters.',400);
    if(comic.storyType!=='novel') return error('Line comments are available on text chapters.',400);
    if(body.parentId){
      const page=await db.list<{id:string;comicId:string;chapterNumber:number;paragraphIndex:number}>('chapter_comments',{limit:1000});
      const parent=page.items.find(item=>item.id===body.parentId&&item.comicId===comic.id&&item.chapterNumber===chapterNumber&&item.paragraphIndex===paragraphIndex);
      if(!parent) return error('The comment you are replying to could not be found.',404);
    }
    const [profile]=await db.get<Profile>('profiles',[ctx.user!.userId]);
    const id=crypto.randomUUID();
    const [created]=await db.tx.add('chapter_comments',[{id,comicId:comic.id,chapterNumber,paragraphIndex,anchorText,userId:ctx.user!.userId,displayName:profile?.displayName||ctx.user!.name||'Reader',body:message,parentId:body.parentId||null,createdAt:new Date().toISOString()}]);
    if(!created) return error('Your comment could not be posted.',500);
    return json({ok:true,id},201);
  }],
  'GET /api/reading/continue': [requireAuth(),async ctx => {
    const page=await db.list<{id:string;userId:string;comicId:string;chapterNumber?:number;paragraphIndex?:number;panelNumber?:number;audioPosition?:number;updatedAt:string}>('reading_progress',{limit:1000});
    const own=page.items.filter(item=>item.userId===ctx.user!.userId).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
    for(const progress of own){
      const [comic]=await db.get<Comic>('comics',[progress.comicId]);
      if(comic?.status==='published') return json({progress,comic});
    }
    return json({progress:null,comic:null});
  }],
  'GET /api/reading/progress/:comicId': [requireAuth(),async ctx => {
    const id=ctx.user!.userId+'_'+ctx.params.comicId;
    const [progress]=await db.get<{id:string;userId:string;comicId:string;chapterNumber?:number;paragraphIndex?:number;panelNumber?:number;audioPosition?:number;updatedAt?:string}>('reading_progress',[id],{consistent:true});
    if(!progress||progress.userId!==ctx.user!.userId) return json({progress:null});
    return json({progress});
  }],
  'POST /api/reading/progress': [requireAuth(),async ctx => {
    const body=ctx.body as {comicId?:string;chapterNumber?:number;paragraphIndex?:number;panelNumber?:number;audioPosition?:number};
    const comicId=String(body.comicId||'');
    const [comic]=await db.get<Comic>('comics',[comicId]);
    if(!comic||comic.status!=='published') return error('Published story not found.',404);
    const id=ctx.user!.userId+'_'+comicId;
    const [existing]=await db.get<{id:string;chapterNumber?:number;paragraphIndex?:number;panelNumber?:number;audioPosition?:number}>('reading_progress',[id],{consistent:true});
    const chapterNumber=body.chapterNumber===undefined?(existing?.chapterNumber||0):Math.max(0,Math.min(100,Number(body.chapterNumber)||0));
    const paragraphIndex=body.paragraphIndex===undefined?(existing?.paragraphIndex||0):Math.max(0,Math.min(5000,Number(body.paragraphIndex)||0));
    const panelNumber=body.panelNumber===undefined?(existing?.panelNumber||0):Math.max(0,Math.min(5000,Number(body.panelNumber)||0));
    const audioPosition=body.audioPosition===undefined?(existing?.audioPosition||0):Math.max(0,Math.min(86400,Number(body.audioPosition)||0));
    const record={userId:ctx.user!.userId,comicId,chapterNumber,paragraphIndex,panelNumber,audioPosition,updatedAt:new Date().toISOString()};
    const [saved]=existing?await db.tx.update('reading_progress',[{id,record}],{patch:true}):await db.tx.add('reading_progress',[{id,...record}]);
    if(!saved) return error('Reading progress could not be saved.',500);
    return json({ok:true});
  }],
  'GET /api/bookmarks': [requireAuth(),async ctx => {
    const page=await db.list<{id:string;userId:string;comicId:string;chapterNumber:number;paragraphIndex:number;anchorText:string;createdAt:string}>('reading_bookmarks',{limit:1000});
    return json({items:page.items.filter(item=>item.userId===ctx.user!.userId).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))});
  }],
  'POST /api/bookmarks': [requireAuth(),async ctx => {
    const body=ctx.body as {comicId?:string;chapterNumber?:number;paragraphIndex?:number;anchorText?:string};
    const comicId=String(body.comicId||''),chapterNumber=Number(body.chapterNumber),paragraphIndex=Number(body.paragraphIndex);
    const [comic]=await db.get<Comic>('comics',[comicId]);
    if(!comic||comic.status!=='published'||comic.storyType!=='novel') return error('Published text chapter not found.',404);
    if(!Number.isInteger(chapterNumber)||chapterNumber<1||!Number.isInteger(paragraphIndex)||paragraphIndex<0) return error('Choose a valid paragraph to bookmark.',400);
    const id=ctx.user!.userId+'_'+comicId+'_'+chapterNumber+'_'+paragraphIndex;
    const [created]=await db.tx.add('reading_bookmarks',[{id,userId:ctx.user!.userId,comicId,chapterNumber,paragraphIndex,anchorText:String(body.anchorText||'').slice(0,500),createdAt:new Date().toISOString()}]);
    if(!created) return error('This paragraph is already bookmarked.',409);
    return json({ok:true},201);
  }],
  'DELETE /api/bookmarks/:id': [requireAuth(),async ctx => {
    const [bookmark]=await db.get<{id:string;userId:string}>('reading_bookmarks',[ctx.params.id],{consistent:true});
    if(!bookmark||bookmark.userId!==ctx.user!.userId) return error('Bookmark not found.',404);
    const [deleted]=await db.delete('reading_bookmarks',[ctx.params.id]);
    return deleted ? json({ok:true}) : error('Bookmark could not be removed.',500);
  }],
  'GET /api/comics/:id/content': [async ctx => {
    const [comicRecord] = await db.get<Omit<Comic,'id'>>('comics',[ctx.params.id]);
    const comic:Comic|null = comicRecord ? {...comicRecord,id:ctx.params.id} : null;
    if (!comic) return error('Story not found.',404);
    const isAuthor = ctx.user?.userId === comic.authorId;
    if (comic.status !== 'published' && !isAuthor) return error('Story content is not public yet.',403);
    if (comic.storyType === 'novel') {
      const page = await db.list<{id:string;comicId:string;chapterNumber:number;title:string;content:string;authorThoughts?:string;status?:string}>('novel_chapters',{limit:1000});
      return json({storyId:comic.id,panels:[],chapters:page.items.filter(item=>item.comicId===comic.id && (isAuthor || (item.status!=='draft' && item.status!=='scheduled'))).sort((a,b)=>a.chapterNumber-b.chapterNumber)});
    }
    const page = await db.list<{id:string;comicId:string;panelNumber:number;episodeNumber?:number;episodePanelNumber?:number;imagePath:string}>('comic_panels',{limit:1000});
    const panels = page.items.filter(item=>item.comicId===comic.id).sort((a,b)=>(a.episodeNumber||1)-(b.episodeNumber||1)||(a.episodePanelNumber||a.panelNumber)-(b.episodePanelNumber||b.panelNumber));
    const assets = panels.length ? await storage.url(panels.map(panel=>panel.imagePath)) : [];
    const urls = new Map(assets.map(asset=>[asset.path,asset.url]));
    return json({chapters:[],panels:panels.map(panel=>({id:panel.id,panelNumber:panel.panelNumber,episodeNumber:panel.episodeNumber||1,episodePanelNumber:panel.episodePanelNumber||panel.panelNumber,url:urls.get(panel.imagePath)||''}))});
  }],
  'GET /api/agreements': [requireAuth(), async ctx => {
    const userId = ctx.user!.userId;
    const [reader,author] = await db.get<{id:string;userId:string;agreementType:string;version:string;acceptedAt:string}>(
      'agreement_acceptances',[userId+'_reader_1.0',userId+'_author_1.0'],{consistent:true}
    );
    return json({reader:reader || null,author:author || null});
  }],
  'POST /api/agreements/accept': [requireAuth(), async ctx => {
    const body = ctx.body as {agreementType?:string;version?:string};
    const agreementType = String(body.agreementType || '');
    const version = String(body.version || '');
    if (!['reader','author'].includes(agreementType)) return error('Choose a valid agreement.',400);
    if (version !== '1.0') return error('This agreement version is no longer current. Refresh and review the latest version.',409);
    if (agreementType === 'author') {
      const [profile] = await db.get<Profile>('profiles',[ctx.user!.userId]);
      if (!profile) return error('Complete your reader profile before entering the creator area.',409);
    }
    const id = ctx.user!.userId + '_' + agreementType + '_' + version;
    const [existing] = await db.get('agreement_acceptances',[id],{consistent:true});
    if (existing) return json({accepted:true,agreementType,version,acceptedAt:(existing as any).acceptedAt});
    const acceptedAt = new Date().toISOString();
    const [saved] = await db.tx.add('agreement_acceptances',[{id,userId:ctx.user!.userId,agreementType,version,acceptedAt}]);
    if (!saved) {
      const [raced] = await db.get<{acceptedAt:string}>('agreement_acceptances',[id],{consistent:true});
      if (raced) return json({accepted:true,agreementType,version,acceptedAt:raced.acceptedAt});
      return error('Your agreement could not be saved. Please try again.',500);
    }
    return json({accepted:true,agreementType,version,acceptedAt},201);
  }],
  'GET /api/profile/:userId': [async ctx => {
    const [profile] = await db.get<Profile>('profiles',[ctx.params.userId]);
    if (!profile) return error('Creator not found.',404);
    const followers = await listFollowsFor(ctx.params.userId,'authorId');
    const following = await listFollowsFor(ctx.params.userId,'followerId');
    return json({profile:await profileWithAvatar({...profile,followers:followers.length,following:following.length})});
  }],
  'POST /api/follow': [requireAuth(), async ctx => {
    const body = ctx.body as {authorId?:string};
    const authorId = String(body.authorId || '');
    if (!authorId || authorId === ctx.user!.userId) return error('Choose another creator.',400);
    const [target] = await db.get<Profile>('profiles',[authorId]);
    if (!target) return error('Creator not found.',404);
    const follows = await listFollowsFor(ctx.user!.userId,'followerId');
    const existing = follows.find(item => item.authorId === authorId);
    if (existing) {
      await db.delete('follows',[existing.id]);
      const remaining = await listFollowsFor(authorId,'authorId');
      return json({followed:false,following:Math.max(0,follows.length-1),followers:remaining.length});
    }
    const id = ctx.user!.userId + '_' + authorId;
    const [created] = await db.tx.add('follows',[{
      id,followerId:ctx.user!.userId,authorId,createdAt:new Date().toISOString()
    }]);
    if (!created) return error('You already follow this creator.',409);
    await db.add('notifications',[{userId:authorId,title:'New follower',body:'Someone started following your creator profile.',createdAt:new Date().toISOString(),read:false}]);
    const followers = await listFollowsFor(authorId,'authorId');
    return json({followed:true,following:follows.length+1,followers:followers.length});
  }],
  'POST /api/reading/analytics': [requireAuth(),ownerOnly(),async ctx => {
    const body = ctx.body as {pin?:string};
    if (!await checkPin(String(body.pin||''))) return error('Admin PIN required.',401);
    const comics = await db.list<Comic>('comics',{limit:500});
    const stats = await db.list<{id:string;comicId:string;views:number}>('story_stats',{limit:500});
    const reviews = await db.list<{id:string;comicId:string;rating:number}>('story_reviews',{limit:1000});
    const reports = await db.list<{id:string;comicId:string;reason:string;status:string}>('story_reports',{limit:500});
    return json({published:comics.items.filter(c=>c.status==='published').length,pending:comics.items.filter(c=>c.status==='pending').length,totalViews:stats.items.reduce((sum,item)=>sum+(item.views||0),0),reviews:reviews.items.length,pendingReports:reports.items.filter(r=>r.status==='pending').length,topStories:comics.items.filter(c=>c.status==='published').map(c=>({id:c.id,title:c.title,views:stats.items.find(s=>s.comicId===c.id)?.views||0})).sort((a,b)=>b.views-a.views).slice(0,10)});
  }],
  'GET /api/admin/pin-status': [requireAuth(),ownerOnly(),async () => {
    const [pin] = await db.get<AdminSecurity>('admin_security',['owner'],{consistent:true});
    return json({configured:Boolean(pin)});
  }],
  'POST /api/admin/pin-setup': [requireAuth(),ownerOnly(),async ctx => {
    const body = ctx.body as {pin?:string};
    const pin = String(body.pin || '');
    if (!/^\d{6,12}$/.test(pin)) return error('PIN must contain 6 to 12 digits.',400);
    const [existing] = await db.get<AdminSecurity>('admin_security',['owner'],{consistent:true});
    if (existing) return error('PIN is already set. Verify the current PIN and use Change PIN.',409);
    const [id] = await db.tx.add('admin_security',[{
      id:'owner',pinHash:await hashPin(pin),updatedAt:new Date().toISOString()
    }]);
    if (!id) return error('PIN setup could not be saved.',500);
    return json({ok:true});
  }],
  'POST /api/admin/pin-verify': [requireAuth(),ownerOnly(),async ctx => {
    const body = ctx.body as {pin?:string};
    if (!await checkPin(String(body.pin || ''))) return error('Incorrect Admin PIN.',401);
    return json({ok:true});
  }],
  'POST /api/admin/pin-change': [requireAuth(),ownerOnly(),async ctx => {
    const body = ctx.body as {currentPin?:string;newPin?:string};
    if (!await checkPin(String(body.currentPin || ''))) return error('Current PIN is incorrect.',401);
    const next = String(body.newPin || '');
    if (!/^\d{6,12}$/.test(next)) return error('New PIN must contain 6 to 12 digits.',400);
    const [updated] = await db.tx.update('admin_security',[{
      id:'owner',record:{pinHash:await hashPin(next),updatedAt:new Date().toISOString()}
    }],{patch:true});
    if (!updated) return error('Could not update PIN.',500);
    return json({ok:true});
  }],
  'GET /api/admin/groq-key-status': [requireAuth(),ownerOnly(),async () => {
    return json({configured:await secrets.hasGroqKey()});
  }],
  'POST /api/admin/groq-key': [requireAuth(),ownerOnly(),async ctx => {
    const body=ctx.body as {pin?:string;apiKey?:string};
    if (!await checkPin(String(body.pin||''))) return error('Admin PIN required.',401);
    const apiKey=String(body.apiKey||'').trim();
    if (!/^gsk_[A-Za-z0-9_-]{20,}$/.test(apiKey)) return error('That does not look like a valid Groq API key.',400);
    try { await secrets.saveGroqKey(apiKey); return json({ok:true,configured:true}); }
    catch { return error('The key could not be saved securely. No key value was returned.',500); }
  }],
  'GET /api/public/payment-setup/status': [async () => {
    return json({configured:await secrets.hasPaystackTestCredentials(),webhookConfigured:await secrets.hasPaystackWebhookSecret(),mode:'test',liveEnabled:false});
  }],
  'POST /api/public/payment-setup/credentials': [async ctx => {
    const body=ctx.body as {pin?:string;publicKey?:string;secretKey?:string};
    if (!await checkPin(String(body.pin||''))) return error('Admin PIN is incorrect or temporarily locked. Try again later.',401);
    const publicKey=String(body.publicKey||'').trim(), secretKey=String(body.secretKey||'').trim();
    if (!/^pk_test_[A-Za-z0-9_-]{10,}$/.test(publicKey) || publicKey.length>300) return error('Enter a valid Paystack test public key.',400);
    if (!/^sk_test_[A-Za-z0-9_-]{10,}$/.test(secretKey) || secretKey.length>500) return error('Enter a valid Paystack test secret key. Live keys are not accepted here.',400);
    try { await secrets.savePaystackTestCredentials(publicKey,secretKey); return json({ok:true,configured:true,mode:'test',liveEnabled:false}); }
    catch { return error('The Paystack test keys could not be saved securely. No key value was returned.',500); }
  }],
  'POST /api/public/payment-setup/webhook-secret': [async ctx => {
    const body=ctx.body as {pin?:string;signingSecret?:string};
    if (!await checkPin(String(body.pin||''))) return error('Admin PIN is incorrect or temporarily locked. Try again later.',401);
    const signingSecret=String(body.signingSecret||'').trim();
    if (!/^whsec_[A-Za-z0-9_-]{16,}$/.test(signingSecret) || signingSecret.length>500) return error('Enter a valid Paystack test webhook signing secret.',400);
    try { await secrets.savePaystackWebhookSecret(signingSecret); return json({ok:true,webhookConfigured:true,mode:'test'}); }
    catch { return error('The webhook signing secret could not be saved securely.',500); }
  }],
  'GET /api/admin/paystack-test-status': [requireAuth(),ownerOnly(),async () => {
    return json({configured:await secrets.hasPaystackTestCredentials(),webhookConfigured:await secrets.hasPaystackWebhookSecret(),mode:'test',liveEnabled:false});
  }],
  'POST /api/admin/paystack-test-credentials': [requireAuth(),ownerOnly(),async ctx => {
    const body=ctx.body as {pin?:string;publicKey?:string;secretKey?:string};
    if (!await checkPin(String(body.pin||''))) return error('Admin PIN required.',401);
    const publicKey=String(body.publicKey||'').trim(), secretKey=String(body.secretKey||'').trim();
    if (!/^pk_test_[A-Za-z0-9_-]{10,}$/.test(publicKey) || publicKey.length>300) return error('Enter a valid Paystack test public key.',400);
    if (!/^sk_test_[A-Za-z0-9_-]{10,}$/.test(secretKey) || secretKey.length>500) return error('Enter a valid Paystack test secret key. Live keys are not accepted here.',400);
    try { await secrets.savePaystackTestCredentials(publicKey,secretKey); return json({ok:true,configured:true,mode:'test',liveEnabled:false}); }
    catch { return error('The Paystack test keys could not be saved securely. No key value was returned.',500); }
  }],
  'POST /api/admin/paystack-test-webhook-secret': [requireAuth(),ownerOnly(),async ctx => {
    const body=ctx.body as {pin?:string;signingSecret?:string};
    if (!await checkPin(String(body.pin||''))) return error('Admin PIN required.',401);
    const signingSecret=String(body.signingSecret||'').trim();
    if (!/^whsec_[A-Za-z0-9_-]{16,}$/.test(signingSecret) || signingSecret.length>500) return error('Enter a valid Paystack test webhook signing secret.',400);
    try { await secrets.savePaystackWebhookSecret(signingSecret); return json({ok:true,webhookConfigured:true,mode:'test'}); }
    catch { return error('The webhook signing secret could not be saved securely.',500); }
  }],
  'POST /api/admin/ai/create-story': [requireAuth(),ownerOnly(),requireAuthorAgreement(),async ctx => {
    const body = ctx.body as {pin?:string;genres?:string[];premise?:string;chapterCount?:number;wordsPerChapter?:number};
    if (!await checkPin(String(body.pin || ''))) return error('Admin PIN required.',401);
    const allowedGenres = ['Action','Adventure','Comedy','Drama','Fantasy','Historical','Horror','Mystery','Romance','Science Fiction','Slice of Life','Supernatural','Thriller','Isekai','School Life','Others'];
    const rawGenres = Array.isArray(body.genres) ? body.genres.map(value=>String(value).trim()) : [];
    const selectedGenres = [...new Set(rawGenres)].filter(value=>allowedGenres.includes(value));
    if (!selectedGenres.length || selectedGenres.length > 3 || selectedGenres.length !== rawGenres.length) return error('Choose 1 to 3 valid genres.',400);
    const premise = String(body.premise || '').trim().slice(0,3000);
    const chapterCount = Number(body.chapterCount || 10);
    const wordsPerChapter = Number(body.wordsPerChapter || 500);
    if (!Number.isInteger(chapterCount) || chapterCount < 1 || chapterCount > 100) return error('Choose between 1 and 100 chapters for this story.',400);
    if (!Number.isInteger(wordsPerChapter) || wordsPerChapter < 500 || wordsPerChapter > 700) return error('Each chapter must target 500 to 700 words.',400);
    let apiKey = '';
    try { apiKey = await secrets.readGroqKey(); } catch { return error('The Groq API key is not connected yet. Add it in Admin Dashboard settings.',503); }
    try {
      const modelResponse = await fetch('https://api.groq.com/openai/v1/models',{headers:{Authorization:'Bearer '+apiKey},signal:AbortSignal.timeout(5000)});
      if (!modelResponse.ok) return error('Groq could not provide its active model list. Check that the API key is valid and try again.',503);
      const modelPayload = await modelResponse.json() as {data?:{id:string;active?:boolean}[]};
      const activeModelIds = new Set((modelPayload.data || []).filter(item=>item.active!==false).map(item=>item.id));
      const model = ['openai/gpt-oss-120b','openai/gpt-oss-20b'].find(id=>activeModelIds.has(id));
      if (!model) return error('This Groq key does not currently have access to GPT-OSS 120B or GPT-OSS 20B. Check model access in your Groq console.',503);
      const profile = await ensureProfile(ctx.user!);
      const system = 'You are the private Phantom Novels story-writing engine. Create original, coherent, engaging fiction for a broad teen-friendly audience. Follow all requested genres. Do not use existing copyrighted characters or imitate a living author. Keep romance age-appropriate and non-explicit; do not include sexual content involving minors, graphic violence, self-harm instructions, or explicit sexual content. Return valid JSON only.';
      const userPrompt = 'Create a new original novel for Phantom Novels. Selected genres: '+selectedGenres.join(', ')+'. Story idea or theme from the producer: '+(premise || 'Invent a compelling original premise that naturally combines the selected genres.')+'. Plan exactly '+chapterCount+' chapters, each intended to be about '+wordsPerChapter+' words when written. Return a JSON object with: title (string, max 100 characters), synopsis (string, 2-4 engaging paragraphs), outline (array with exactly '+chapterCount+' objects, each containing title and a 2-3 sentence summary; ensure a clear beginning, development and satisfying progression), and coverPrompt (a detailed text-only visual concept for a vertical book cover, including main characters, setting, mood, palette and title placement; no lettering other than the story title). Do not write the full chapters yet.';
      const completionResponse = await fetch('https://api.groq.com/openai/v1/chat/completions',{
        method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},
        body:JSON.stringify({model,messages:[{role:'system',content:system},{role:'user',content:userPrompt}],temperature:0.85,max_completion_tokens:12000,response_format:{type:'json_object'}}),
        signal:AbortSignal.timeout(60000)
      });
      if (!completionResponse.ok) return error('Groq could not prepare the story outline. Please try again.',502);
      const completion = await completionResponse.json() as {choices?:{message?:{content?:string}}[]};
      const raw = completion.choices?.[0]?.message?.content || '';
      let generated:{title?:string;synopsis?:string;outline?:{title?:string;summary?:string}[];coverPrompt?:string};
      try { generated = JSON.parse(raw.replace(/^\s*```(?:json)?\s*/i,'').replace(/\s*```\s*$/,'')); }
      catch { return error('The story outline came back in an unreadable format. Please try again.',502); }
      const title = String(generated.title || '').trim().slice(0,120);
      const synopsis = String(generated.synopsis || '').trim().slice(0,3000);
      const outline = Array.isArray(generated.outline) ? generated.outline.slice(0,chapterCount).map(item=>({title:String(item.title||'').trim().slice(0,120),summary:String(item.summary||'').trim().slice(0,1200)})) : [];
      const coverPrompt = String(generated.coverPrompt || '').trim().slice(0,5000);
      if (!title || !synopsis || outline.length !== chapterCount || outline.some(item=>!item.title || !item.summary)) return error('The story outline was incomplete. Please generate it again.',502);
      const [storyId] = await db.add('comics',[{
        title,synopsis,genre:selectedGenres[0],genres:selectedGenres,tags:[],contentWarnings:[],
        authorId:ctx.user!.userId,authorName:profile.displayName,status:'draft',storyType:'novel',
        expectedChapterCount:chapterCount,contentComplete:false,chapterCount:0,aiGenerated:true,
        aiOutline:outline,coverPrompt,createdAt:new Date().toISOString()
      }]);
      if (!storyId) return error('The story draft could not be saved.',500);
      return json({storyId,title,synopsis,genres:selectedGenres,outline,coverPrompt,model});
    } catch (err) {
      return error('The Groq story service is temporarily unavailable. Please try again.',503);
    }
  }],
  'POST /api/admin/ai/generate-chapter': [requireAuth(),ownerOnly(),requireAuthorAgreement(),async ctx => {
    const body = ctx.body as {pin?:string;storyId?:string;chapterNumber?:number;wordsPerChapter?:number};
    if (!await checkPin(String(body.pin || ''))) return error('Admin PIN required.',401);
    const storyId = String(body.storyId || '');
    const chapterNumber = Number(body.chapterNumber || 0);
    const wordsPerChapter = Number(body.wordsPerChapter || 500);
    if (!storyId || !Number.isInteger(chapterNumber) || chapterNumber < 1 || chapterNumber > 100 || !Number.isInteger(wordsPerChapter) || wordsPerChapter < 500 || wordsPerChapter > 700) return error('Invalid chapter request.',400);
    const [stored] = await db.get<Comic & {aiGenerated?:boolean;aiOutline?:{title:string;summary:string}[]}>('comics',[storyId],{consistent:true});
    const comic = stored ? {...stored,id:storyId} : null;
    if (!comic || comic.authorId!==ctx.user!.userId || comic.aiGenerated!==true || comic.storyType!=='novel' || comic.status!=='draft') return error('AI story draft not found or access denied.',404);
    const outline = comic.aiOutline || [];
    const chapterPlan = outline[chapterNumber-1];
    if (!chapterPlan) return error('Chapter number is outside this story outline.',400);
    const chapterId = storyId+'_'+chapterNumber;
    const [existing] = await db.get<{title:string;content:string}>('novel_chapters',[chapterId],{consistent:true});
    if (existing) return json({saved:true,alreadyGenerated:true,chapterNumber,title:existing.title});
    let apiKey = '';
    try { apiKey = await secrets.readGroqKey(); } catch { return error('The Groq API key is not connected yet. Add it in Admin Dashboard settings.',503); }
    try {
      const modelResponse = await fetch('https://api.groq.com/openai/v1/models',{headers:{Authorization:'Bearer '+apiKey},signal:AbortSignal.timeout(5000)});
      if (!modelResponse.ok) return error('Groq could not provide its active model list. Check that the API key is valid and try again.',503);
      const modelPayload = await modelResponse.json() as {data?:{id:string;active?:boolean}[]};
      const activeModelIds = new Set((modelPayload.data || []).filter(item=>item.active!==false).map(item=>item.id));
      const model = ['openai/gpt-oss-120b','openai/gpt-oss-20b'].find(id=>activeModelIds.has(id));
      if (!model) return error('This Groq key does not currently have access to GPT-OSS 120B or GPT-OSS 20B. Check model access in your Groq console.',503);
      const chapterPage = await db.list<{id:string;comicId:string;chapterNumber:number;title:string;content:string}>('novel_chapters',{limit:1000});
      const previous = chapterPage.items.filter(item=>item.comicId===storyId && item.chapterNumber<chapterNumber).sort((a,b)=>a.chapterNumber-b.chapterNumber).slice(-2);
      const continuity = previous.map(item=>'Chapter '+item.chapterNumber+' — '+item.title+': '+item.content.slice(-1800)).join('\n\n');
      const system = 'You are Phantom Novels private story writer. Write original, polished, emotionally engaging fiction for a broad teen-friendly audience. Maintain continuity and character consistency. Do not imitate living authors or use copyrighted characters. Keep romance age-appropriate and non-explicit; do not include sexual content involving minors, graphic violence, self-harm instructions, or explicit sexual content. Return valid JSON only.';
      const userPrompt = 'Write Chapter '+chapterNumber+' of the original novel "'+comic.title+'". Genres: '+(comic.genres||[comic.genre]).join(', ')+'. Full premise: '+comic.synopsis+'. Chapter plan: '+chapterPlan.title+'. '+chapterPlan.summary+'. Target length: about '+wordsPerChapter+' words. '+(continuity ? 'Recent continuity from earlier chapters:\n'+continuity : 'This is the opening chapter; introduce the main character, setting and central story question naturally.')+' Make the chapter feel complete while giving readers a reason to continue. Return JSON with title, content (the complete chapter prose), and authorThoughts (one short private writing note).';
      const completionResponse = await fetch('https://api.groq.com/openai/v1/chat/completions',{
        method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},
        body:JSON.stringify({model,messages:[{role:'system',content:system},{role:'user',content:userPrompt}],temperature:0.85,max_completion_tokens:5000,reasoning_effort:'medium',response_format:{type:'json_object'}}),
        signal:AbortSignal.timeout(24000)
      });
      if (!completionResponse.ok) return error('Groq could not write Chapter '+chapterNumber+'. You can safely retry this chapter.',502);
      const completion = await completionResponse.json() as {choices?:{message?:{content?:string}}[]};
      const raw = completion.choices?.[0]?.message?.content || '';
      let generated:{title?:string;content?:string;authorThoughts?:string};
      try { generated = JSON.parse(raw.replace(/^\s*```(?:json)?\s*/i,'').replace(/\s*```\s*$/,'')); }
      catch { return error('Chapter '+chapterNumber+' came back in an unreadable format. You can retry it.',502); }
      const title = String(generated.title || chapterPlan.title).trim().slice(0,120);
      const content = String(generated.content || '').trim();
      const authorThoughts = String(generated.authorThoughts || '').trim().slice(0,5000);
      if (!content || content.length>50000) return error('Chapter '+chapterNumber+' was incomplete. You can retry it.',502);
      const [savedId] = await db.tx.add('novel_chapters',[{
        id:chapterId,comicId:storyId,chapterNumber,title,content,authorThoughts,status:'draft',createdAt:new Date().toISOString()
      }]);
      if (!savedId) return error('Chapter '+chapterNumber+' could not be saved. Please retry.',500);
      await db.tx.update('comics',[{id:storyId,record:{chapterCount:chapterNumber}}],{patch:true});
      return json({saved:true,chapterNumber,title,model});
    } catch {
      return error('Groq could not complete Chapter '+chapterNumber+'. Please retry it.',503);
    }
  }],
  'POST /api/admin/ai/publish-story': [requireAuth(),ownerOnly(),requireAuthorAgreement(),async ctx => {
    const body = ctx.body as {pin?:string;storyId?:string};
    if (!await checkPin(String(body.pin || ''))) return error('Admin PIN required.',401);
    const storyId = String(body.storyId || '');
    const [stored] = await db.get<Comic & {aiGenerated?:boolean;expectedChapterCount?:number}>('comics',[storyId],{consistent:true});
    const comic = stored ? {...stored,id:storyId} : null;
    if (!comic || comic.authorId!==ctx.user!.userId || comic.aiGenerated!==true || comic.storyType!=='novel') return error('AI story draft not found or access denied.',404);
    if (!(await hasAuthorAgreement(comic.authorId))) return error('The story owner must accept the Creator Agreement before publication.',403);
    const chapterPage = await db.list<{id:string;comicId:string;chapterNumber:number;title:string;content:string}>('novel_chapters',{limit:1000});
    const chapters = chapterPage.items.filter(item=>item.comicId===storyId).sort((a,b)=>a.chapterNumber-b.chapterNumber);
    if (chapters.length !== comic.expectedChapterCount || chapters.some((item,index)=>item.chapterNumber!==index+1 || !item.content)) return error('The story is not complete yet. Finish every chapter before publishing.',409);
    const now = new Date().toISOString();
    const [updatedChapters] = await Promise.all([
      db.tx.update('novel_chapters',chapters.map(item=>({id:item.id,record:{status:'published',publishedAt:now}})),{patch:true})
    ]);
    if (!updatedChapters || updatedChapters.some(value=>!value)) return error('Some chapters could not be published. Please retry.',500);
    const [updatedStory] = await db.tx.update('comics',[{id:storyId,record:{status:'published',contentComplete:true,chapterCount:chapters.length,publishedAt:now}}],{patch:true});
    if (!updatedStory) return error('The story chapters are ready, but the story could not be published. Please retry.',500);
    await publishStoryNotice(comic);
    return json({published:true,storyId,title:comic.title,chapterCount:chapters.length});
  }],
  'POST /api/admin/queue': [requireAuth(),ownerOnly(),async ctx => {
    const body = ctx.body as {pin?:string};
    if (!await checkPin(String(body.pin || ''))) return error('Admin PIN required.',401);
    const page = await db.list<Comic>('comics',{limit:100});
    return json({items:page.items.filter(item => item.status === 'pending' && item.contentComplete !== false)});
  }],
  'POST /api/admin/comics/:id/decision': [requireAuth(),ownerOnly(),async ctx => {
    const body = ctx.body as {decision?:string;pin?:string};
    if (!await checkPin(String(body.pin || ''))) return error('Admin PIN required.',401);
    if (body.decision !== 'published' && body.decision !== 'rejected') return error('Invalid review decision.',400);
    const [comic] = await db.get<Comic>('comics',[ctx.params.id],{consistent:true});
    if (!comic) return error('Comic not found.',404);
    if (body.decision === 'published' && !(await hasAuthorAgreement(comic.authorId))) return error('The story owner must accept the Creator Agreement before publication.',403);
    const publishStatus = body.decision === 'published' && comic.scheduleAt && new Date(comic.scheduleAt).getTime()>Date.now() ? 'scheduled' : body.decision;
    const [updated] = await db.tx.update('comics',[{
      id:ctx.params.id,
      record:{status:publishStatus,reviewedAt:new Date().toISOString()},
      if:{status:'pending'}
    }],{patch:true});
    if (!updated) return error('This comic has already been reviewed. Refresh the queue.',409);
    if(publishStatus==='published') await publishStoryNotice(comic);
    return json({ok:true,status:publishStatus});
  }]
});

Deno.serve(handler);
