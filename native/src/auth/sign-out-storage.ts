import * as SecureStore from 'expo-secure-store';
import { CorruptSignOutMarker, UnreadableSignOutMarker, type SignOutMarker, type SignOutStorage } from './sign-out';
const key='insight.sign-out-pending.v1';
/** One small native SecureStore item; deliberately separate from auth session chunks and SQLite. */
export const signOutStorage: SignOutStorage = {
  async read() {
    let raw:string|null;
    try {raw=await SecureStore.getItemAsync(key);}catch {throw new UnreadableSignOutMarker();}
    if(raw===null)return null;
    try {
      const value:unknown=JSON.parse(raw);
      if(!value || typeof value!=='object')throw new Error();
      const marker=value as SignOutMarker;
      if(typeof marker.owner!=='string' || !/^(demo|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.test(marker.owner)
        || !Number.isSafeInteger(marker.startedAt) || marker.startedAt<0
        || !['pending','wiped','session-cleared'].includes(marker.phase)
        || (marker.erase!==undefined && typeof marker.erase!=='boolean'))throw new Error();
      const read:SignOutMarker={owner:marker.owner,startedAt:marker.startedAt,phase:marker.phase};
      if(marker.erase!==undefined)read.erase=marker.erase;
      return read;
    } catch {throw new CorruptSignOutMarker();}
  },
  async write(marker) {
    try {await SecureStore.setItemAsync(key,JSON.stringify(marker),{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY});}
    catch {throw new Error('Sign-out recovery unavailable.');}
  },
  async remove() {
    try {await SecureStore.deleteItemAsync(key);}
    catch {throw new Error('Sign-out recovery unavailable.');}
  },
};
