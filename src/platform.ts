import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;
const apiBase = (import.meta.env.VITE_PHANTOM_API_URL as string) || (supabaseUrl + '/functions/v1/phantom-api');
export const supabase = createClient(supabaseUrl, publishableKey, { auth: { persistSession:true, autoRefreshToken:true, detectSessionInUrl:true } });

function mapUser(user:any) {
  if (!user) return null;
  return { userId:user.id, email:user.email, name:user.user_metadata?.full_name || user.user_metadata?.name || user.email?.split('@')[0], picture:user.user_metadata?.avatar_url || user.user_metadata?.picture, role:user.email?.toLowerCase()==='willoughbyadewalejudah@gmail.com'?'owner':'reader' };
}
export const auth = {
  async getUser() {
    const {data,error} = await supabase.auth.getUser();
    if (error && error.message !== 'Auth session missing!') throw error;
    return mapUser(data.user);
  },
  onAuthStateChange(callback:(user:any)=>void) {
    const {data:{subscription}} = supabase.auth.onAuthStateChange((_event,session) => {
      callback(mapUser(session?.user));
    });
    return () => subscription.unsubscribe();
  },
  async signInWithGoogle() {
    const {error} = await supabase.auth.signInWithOAuth({
      provider:'google',
      options:{redirectTo:window.location.origin}
    });
    if (error) throw error;
  },
  async signInWithEmail(email:string) {
    const {error} = await supabase.auth.signInWithOtp({
      email:email.trim(),
      options:{emailRedirectTo:window.location.origin}
    });
    if (error) throw error;
  },
  async signOut() { const {error}=await supabase.auth.signOut(); if(error) throw error; }
};
async function request(method:string,path:string,body?:unknown) {
  const {data:{session}}=await supabase.auth.getSession();
  const url=apiBase.replace(/\/$/,'')+path;
  const init:RequestInit={method,headers:{'Content-Type':'application/json','apikey':publishableKey,...(session?.access_token?{Authorization:'Bearer '+session.access_token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})};
  let response:Response|undefined;
  let networkError:unknown;
  for(let attempt=0;attempt<2;attempt++){
    try { response=await fetch(url,init); break; }
    catch(error) {
      networkError=error;
      if(attempt===0) await new Promise(resolve=>window.setTimeout(resolve,500));
    }
  }
  if(!response){
    console.error('[Phantom API] Network request failed',method,path,networkError);
    const detail=networkError instanceof Error?networkError.message:'Network connection unavailable';
    throw new Error('Could not connect to Phantom Novels server for '+path+'. '+detail+' Please check your connection and try again.');
  }
  const payload=await response.json().catch(()=>({error:'The server returned an unreadable response.'}));
  if(!response.ok) throw new Error(payload.error || payload.message || 'Request '+path+' failed ('+response.status+').');
  return {data:payload};
}
export const api = {
  get:(path:string)=>request('GET',path),
  post:(path:string,body?:unknown)=>request('POST',path,body),
  patch:(path:string,body?:unknown)=>request('PATCH',path,body),
  delete:(path:string)=>request('DELETE',path)
};
export const notifications = {
  onMessage(callback:(payload:any)=>void) {
    const listener=(event:Event)=>callback((event as CustomEvent).detail||{});
    window.addEventListener('phantom-notification',listener);
    navigator.serviceWorker?.addEventListener('message',listener as EventListener);
    return ()=>{window.removeEventListener('phantom-notification',listener);navigator.serviceWorker?.removeEventListener('message',listener as EventListener);};
  },
  async subscribe() {
    if (!('Notification' in window)) throw new Error('Notifications are not supported by this browser.');
    const permission=await Notification.requestPermission();
    if(permission!=='granted') throw new Error('Please allow notifications in your browser settings.');
    return {permission};
  },
  async unsubscribe() { return {ok:true}; }
};
