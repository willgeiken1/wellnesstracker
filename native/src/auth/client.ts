import 'react-native-url-polyfill/auto';
import { createClient, processLock, type SupabaseClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { authConfig } from './config';
import { chunkedStorage } from './storage';
let client: SupabaseClient | null | undefined;
let localSession: {storage: ReturnType<typeof chunkedStorage>; key: string; config: {url:string;key:string}} | undefined;
/** Also used after network failure: server revocation must not prevent device erasure. */
export async function clearLocalSession(requireConfiguredStorage=false) {
  const sessionStorage=getSessionStorage();
  if (!sessionStorage) {
    if(requireConfiguredStorage)throw new Error('Session storage unavailable.');
    return;
  }
  const {storage,key}=sessionStorage;
  for (const suffix of ['', '-user', '-code-verifier']) await storage.removeItem(key+suffix);
}
/** The account whose session is stored on this phone, without starting the sign-in client (which could refresh it).
 * Null when there is none or it can't be read. */
export async function storedSessionOwner(): Promise<string|null> {
  const sessionStorage=getSessionStorage();
  if(!sessionStorage)return null;
  const {storage,key}=sessionStorage;
  for(const suffix of ['-user','']) {
    try {
      const raw=await storage.getItem(key+suffix);if(!raw)continue;
      const value=JSON.parse(raw) as {id?:unknown;user?:{id?:unknown}};
      const id=suffix?value?.user?.id ?? value?.id:value?.user?.id;
      if(typeof id==='string')return id;
    } catch {/* unreadable: try the other place, else unknown */}
  }
  return null;
}
function getSessionStorage() {
  if(localSession)return localSession;
  const config=authConfig(process.env.EXPO_PUBLIC_SUPABASE_URL,process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  if (!config)return null;
  const storage=chunkedStorage({
    getItemAsync: key => SecureStore.getItemAsync(key),
    setItemAsync: (key,value) => SecureStore.setItemAsync(key,value,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY}),
    deleteItemAsync: key => SecureStore.deleteItemAsync(key),
  });
  // Explicitly preserve supabase-js's existing default key for installed sessions.
  const key=`sb-${new URL(config.url).hostname.split('.')[0]}-auth-token`;
  return localSession={storage,key,config};
}
export function getAuthClient() {
  if (client !== undefined) return client;
  const sessionStorage=getSessionStorage();
  if(!sessionStorage){client=null;return client;}
  const {storage,key,config}=sessionStorage;
  client=createClient(config.url,config.key,{auth:{storage,storageKey:key,autoRefreshToken:true,persistSession:true,detectSessionInUrl:false,lock:processLock}});
  return client;
}

/**
 * A second sign-in client that keeps its session in memory only and never refreshes it, for proving who someone is
 * without touching the app's own session: a password reset code, or the current password before a change. What it
 * signs in is signed out again by its caller and is never stored on this phone. Null where accounts aren't set up.
 */
export function sideAuthClient(): SupabaseClient | null {
  const sessionStorage=getSessionStorage();
  if(!sessionStorage)return null;
  const memory=new Map<string,string>();
  const storage={getItem:(k:string)=>memory.get(k) ?? null,setItem:(k:string,v:string)=>{memory.set(k,v);},removeItem:(k:string)=>{memory.delete(k);}};
  const {config}=sessionStorage;
  return createClient(config.url,config.key,{auth:{storage,storageKey:'insight-side-auth',autoRefreshToken:false,persistSession:false,detectSessionInUrl:false}});
}
