import { useEffect, useMemo, useRef, useState } from 'react';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { HEALTH_TILES, RING_TILES, addHealthTiles, type TileStorage } from '../home/tiles';
import { oura } from './oura-client';
import { OURA_RETURN, finishParams, startedState, syncNow, type OuraSource, type OuraStatus } from './oura';
import { healthChanged } from './focus-read';
import { forgetOuraLogin, rememberOuraLogin, takeOuraReturn } from './oura-pending';

const stateOf = (status: OuraStatus | null): OuraState['state'] => !status ? 'unavailable' : !status.connected ? 'off' : status.expired ? 'expired' : 'on';

export type OuraState = { state: 'unavailable' | 'unreachable' | 'off' | 'on' | 'expired'; busy: boolean; failed: boolean; connect: () => void; refresh: () => void;
  /** Resolves true once the account reads as no longer connected; false when it failed, is still connected or was already busy. */
  disconnect: () => Promise<boolean> };

/** The Oura connection for the signed-in account: whether it is on, and connecting, refreshing and disconnecting it.
 * It holds no Oura values; those are read where they are shown. */
export function useOura(storage: TileStorage | null | undefined, injected?: OuraSource | null): OuraState {
  const source = useMemo(() => injected !== undefined ? injected : oura(), [injected]);
  const [state, setState] = useState<OuraState['state']>('unavailable');
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  // Nothing may land after the page closes, and a second press before the first one draws "busy" is ignored.
  const live = useRef(false), working = useRef(false);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    if (!source) return;
    let mine = true;
    (async () => {
      const status = await source.status();
      if (mine) setState(stateOf(status));
      // Not knowing is not the same as not connected: the card stays, says so, and offers to try again.
    })().catch(() => { if (mine) { setState('unreachable'); setFailed(true); } });
    return () => { mine = false; };
  }, [source]);
  // Runs one action at a time. It is only ever called from a press, never while drawing.
  const run = (work: (source: OuraSource) => Promise<void>): Promise<boolean> => {
    if (working.current || !source) return Promise.resolve(false);
    working.current = true; setBusy(true); setFailed(false);
    return work(source).then(() => true, () => { if (live.current) setFailed(true); return false; }).finally(() => { working.current = false; healthChanged(); if (live.current) setBusy(false); });
  };
  /** Reads the connection again and shows it. The status, or null when nobody is signed in. */
  const check = async (from: OuraSource) => {
    const status = await from.status();
    if (live.current) setState(stateOf(status));
    return status;
  };
  // Hands Oura's one-time code back to the server, which saves the login only for the account that started it,
  // then reads the account again, so what came back is never trusted on its own.
  const finish = async (from: OuraSource, back: { code: string; state: string } | null) => {
    if (back && from.finish) {
      const finished = await from.finish(back.code, back.state);
      if (finished !== 'connected') { await check(from); throw new Error('Oura was not connected.'); }
    }
    const status = await check(from);
    if (!status?.connected || status.expired) return;
    // Connecting puts the Steps and Sleep tiles on Home. They can be removed again from Home's Edit.
    if (live.current) addHealthTiles(storage, Platform.OS === 'ios' ? HEALTH_TILES : RING_TILES);
    await syncNow(from, status);
  };
  // A login that came back after Android closed the app mid sign-in: it arrives with a fresh start and is
  // finished here, once, if it is the one this phone started.
  useEffect(() => {
    if (!source?.finish) return;
    void takeOuraReturn().then(back => { if (back) void run(from => finish(from, back)); });
    // Once per source: `run` and `finish` are remade each draw, and the held return can only be taken once anyway.
  }, [source]); // eslint-disable-line react-hooks/exhaustive-deps
  const connect = () => { void run(async from => {
    // Oura's own page opens in a sign-in sheet. Once the person approves (or cancels), the server sends the sheet
    // to insight://oura, which closes it and comes back here; closing it by hand does the same. When the address
    // carries Oura's one-time code, it is finished above. Reconnecting after Oura signed Insight out is the same path.
    const url = await from.connectUrl();
    const started = startedState(url);
    await rememberOuraLogin(started);
    const opened = await WebBrowser.openAuthSessionAsync(url, OURA_RETURN).finally(forgetOuraLogin);
    const back = opened.type === 'success' ? finishParams(opened.url) : null;
    // A return for a login this phone didn't just start is not sent anywhere.
    await finish(from, back && back.state === started ? back : null);
  }); };
  // Check again also tries a refused sign-in: a brief outage at Oura looks the same, and a refresh that works clears it.
  // A sync that fails may have just found Oura's login expired, so the card is read again either way; the
  // failure still shows. `check` draws nothing once the page has closed.
  const refresh = () => { void run(async from => {
    const status = await check(from);
    if (!status?.connected) return;
    try { await syncNow(from, status); }
    catch (cause) { await check(from).catch(() => undefined); throw cause; }
    if (status.expired) await check(from);
  }); };
  // Done only once the account reads as not connected: a request that failed, or a connection still there, is a failure.
  const disconnect = () => run(async from => { await from.disconnect(); const status = await check(from); if (status?.connected) throw new Error('Oura is still connected.'); });
  return { state: source ? state : 'unavailable', busy, failed, connect, refresh, disconnect };
}
