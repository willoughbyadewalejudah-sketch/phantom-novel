import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { supabase } from './platform';
import './payment-setup.css';

const API = (import.meta.env.VITE_PHANTOM_API_URL as string) || ((import.meta.env.VITE_SUPABASE_URL as string) + '/functions/v1/phantom-api');
const PUBLIC_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;
const OWNER = 'willoughbyadewalejudah@gmail.com';

function PaymentSetup() {
  const [userEmail,setUserEmail] = useState('');
  const [email,setEmail] = useState('');
  const [pin,setPin] = useState('');
  const [publicKey,setPublicKey] = useState('');
  const [secretKey,setSecretKey] = useState('');
  const [webhookSecret,setWebhookSecret] = useState('');
  const [configured,setConfigured] = useState(false);
  const [webhookConfigured,setWebhookConfigured] = useState(false);
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState('');
  const [error,setError] = useState('');

  async function refresh() {
    const {data:{session}} = await supabase.auth.getSession();
    if (!session) { setUserEmail(''); return; }
    const {data:{user},error:authError} = await supabase.auth.getUser();
    if (authError) throw authError;
    const current = (user?.email || '').toLowerCase();
    setUserEmail(current);
    if (current !== OWNER) { setError('This account is not authorised to configure Phantom Novels payments. Sign out and use the owner account.'); return; }
    const result = await call('/api/admin/paystack-test-status','GET');
    setConfigured(Boolean(result.configured));
    setWebhookConfigured(Boolean(result.webhookConfigured));
  }

  async function call(path:string,method:'GET'|'POST',body?:unknown) {
    const {data:{session}} = await supabase.auth.getSession();
    const response = await fetch(API.replace(/\/$/,'')+path,{
      method,
      headers:{'Content-Type':'application/json','apikey':PUBLIC_KEY,...(session?.access_token?{Authorization:'Bearer '+session.access_token}:{})},
      ...(body===undefined?{}:{body:JSON.stringify(body)})
    });
    const data = await response.json().catch(()=>({error:'The server returned an unreadable response.'}));
    if (!response.ok) throw new Error(data.error || 'Request failed. Please try again.');
    return data;
  }

  useEffect(()=>{ refresh().catch(e=>setError(e instanceof Error?e.message:'Could not check sign-in status.')); const {data:{subscription}}=supabase.auth.onAuthStateChange(()=>{ refresh().catch(e=>setError(e instanceof Error?e.message:'Could not check sign-in status.')); }); return ()=>subscription.unsubscribe(); },[]);

  async function sendLink(e:React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const {error:authError}=await supabase.auth.signInWithOtp({email:email.trim(),options:{emailRedirectTo:window.location.href}});
      if(authError) throw authError;
      setNotice('A secure sign-in link has been sent. Open it on this device to continue.');
    } catch(e) { setError(e instanceof Error?e.message:'Could not send sign-in link.'); } finally { setBusy(false); }
  }

  async function googleSignIn() {
    setBusy(true); setError('');
    try { const {error:authError}=await supabase.auth.signInWithOAuth({provider:'google',options:{redirectTo:window.location.href}}); if(authError) throw authError; }
    catch(e) { setError(e instanceof Error?e.message:'Google sign-in could not start.'); setBusy(false); }
  }

  async function saveCredentials(e:React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await call('/api/admin/paystack-test-credentials','POST',{pin,publicKey:publicKey.trim(),secretKey:secretKey.trim()});
      setPublicKey(''); setSecretKey('');
      setConfigured(true);
      setNotice('Paystack test keys saved securely. The key fields have been cleared.');
    } catch(e) { setError(e instanceof Error?e.message:'The keys could not be saved.'); } finally { setBusy(false); }
  }

  async function saveWebhook(e:React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await call('/api/admin/paystack-test-webhook-secret','POST',{pin,signingSecret:webhookSecret.trim()});
      setWebhookSecret(''); setWebhookConfigured(true);
      setNotice('Webhook signing secret saved securely. Its field has been cleared.');
    } catch(e) { setError(e instanceof Error?e.message:'The webhook secret could not be saved.'); } finally { setBusy(false); }
  }

  async function signOut() { await supabase.auth.signOut(); setUserEmail(''); setPin(''); setError(''); setNotice(''); }

  return <main className="shell">
    <header><div className="mark">P</div><div><p className="eyebrow">PHANTOM NOVELS</p><h1>Private payment setup</h1></div></header>
    <p className="intro">A separate, one-time setup page for an authorised adult managing the Paystack test account. This page is not part of the reading app.</p>
    <section className="panel">
      {!userEmail ? <>
        <h2>Adult account sign-in</h2>
        <p>Sign in with the Phantom Novels owner account. Only the authorised owner can save payment credentials.</p>
        <form onSubmit={sendLink}><label>Email address</label><input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="Owner email address"/><button disabled={busy}>Send secure sign-in link</button></form>
        <div className="or">or</div><button className="secondary" onClick={googleSignIn} disabled={busy}>Continue with Google</button>
      </> : userEmail !== OWNER ? <>
        <h2>Account not authorised</h2><p>Sign out and use the Phantom Novels owner account.</p><button onClick={signOut}>Sign out</button>
      </> : <>
        <div className="signed"><span className="dot"/> Signed in as {userEmail}<button className="textButton" onClick={signOut}>Sign out</button></div>
        <h2>Save test credentials</h2>
        <p>Enter the test-mode details from the adult-managed Paystack dashboard. They are sent directly to the protected backend and are never shown again after saving.</p>
        <form onSubmit={saveCredentials}>
          <label>Admin PIN</label><input type="password" inputMode="numeric" autoComplete="off" required value={pin} onChange={e=>setPin(e.target.value)} placeholder="Your existing Admin PIN"/>
          <label>Test public key</label><input type="password" autoComplete="off" required value={publicKey} onChange={e=>setPublicKey(e.target.value)} placeholder="pk_test_..." />
          <label>Test secret key</label><input type="password" autoComplete="new-password" required value={secretKey} onChange={e=>setSecretKey(e.target.value)} placeholder="sk_test_..." />
          <button disabled={busy || !pin || !publicKey || !secretKey}>{busy?'Saving securely…':'Save test keys'}</button>
        </form>
        <p className="status">{configured?'✓ Test keys are already configured.':'Test keys have not been configured yet.'}</p>
        <div className="rule"/>
        <h2>Webhook signing secret</h2>
        <p>Use the test webhook signing secret from Paystack's webhook settings. This is separate from the API secret key.</p>
        <form onSubmit={saveWebhook}>
          <label>Webhook signing secret</label><input type="password" autoComplete="new-password" value={webhookSecret} onChange={e=>setWebhookSecret(e.target.value)} placeholder="Webhook signing secret"/>
          <button className="secondary" disabled={busy || !pin || !webhookSecret}>{busy?'Saving securely…':'Save webhook secret'}</button>
        </form>
        <p className="status">{webhookConfigured?'✓ Webhook signing secret is configured.':'Webhook signing secret has not been configured yet.'}</p>
      </>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
    <footer><strong>Security note</strong><span>Never send API keys, passwords, PINs, or one-time codes in chat or screenshots. Test mode is not live payment mode. Live payments remain disabled.</span></footer>
  </main>;
}

createRoot(document.getElementById('root')!).render(<PaymentSetup/>);
