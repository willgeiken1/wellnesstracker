import path from 'node:path';
import { crashEvent, scrubText, usageEvent, sanitizeCapture, type CrashEvent } from '../src/telemetry/scrub';
import { ROUTINE_SENTINELS, routineFixtureRows } from '../fixtures/routines';

const mockSentry={init:jest.fn(),close:jest.fn(()=>Promise.resolve()),setUser:jest.fn(),captureException:jest.fn(),nativeCrash:jest.fn()};
const mockPh={identify:jest.fn(),reset:jest.fn(),capture:jest.fn(),optIn:jest.fn(()=>Promise.resolve()),optOut:jest.fn(()=>Promise.resolve())};
const mockPostHogCtor=jest.fn(()=>mockPh);
jest.mock('@sentry/react-native',()=>mockSentry);
jest.mock('posthog-react-native',()=>({__esModule:true,default:function(...a:unknown[]){return mockPostHogCtor(...(a as []));}}));
jest.mock('expo-router',()=>({usePathname:()=>'/'}));
jest.mock('../src/features/onboarding/device-preferences',()=>({onDevicePreferencesSaved:()=>()=>{},readDevicePreferences:()=>Promise.resolve({crashReports:false,analytics:false})}));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const sdk=require('../src/telemetry/sdk') as typeof import('../src/telemetry/sdk');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { tabForPath }=require('../src/telemetry/runtime') as typeof import('../src/telemetry/runtime');
const ID='3f1c2a9e-1b2c-4d5e-8f90-123456789abc';
const keys={sentryDsn:'https://public@o0.ingest.us.mockSentry.io/1',posthogKey:'phc_test'};
beforeEach(()=>{jest.clearAllMocks();sdk.resetTelemetryForTests();});

describe('scrubbing',()=>{
  test('error text loses emails, tokens, ids, URL queries and every number',()=>{
    const out=scrubText(`Weight 82.5 kg for will@example.com at https://x.supabase.co/rest/v1/rows?id=eq.5 Bearer abc.def eyJa.eyJb.sig ${ID} token=zzz`)!;
    expect(out).not.toMatch(/\d|example\.com|eq\.|abc\.def|eyJ|zzz/);
    expect(out).toContain('[email]');
  });
  test('error text loses quoted text and web address paths, and keeps ordinary words',()=>{
    const out=scrubText(`Couldn't save "chicken salad with avocado" or 'night sweats' or “felt dizzy” at https://x.supabase.co/functions/v1/food-describe/oatmeal`)!;
    expect(out).not.toMatch(/chicken|avocado|night sweats|dizzy|oatmeal|food-describe|functions/);
    expect(out).toContain("Couldn't save [text]");
    expect(out).toContain('https://x.supabase.co');
  });
  test('error text keeps error words and code names, and drops every other word',()=>{
    // Codex review of #192, Nov 17: words that carry a check-in or a reading reached Sentry.
    const out=scrubText("TypeError: Cannot read property 'x' of undefined in saveCheckIn; mood sad; stress high, energy low, deep sleep short")!;
    expect(out).not.toMatch(/mood|sad|stress|high|energy|low|deep|sleep|short/i);
    expect(out).toContain('TypeError: Cannot read property [text] of undefined in saveCheckIn');
  });
  test('a crash event keeps only the error, frames and app basics',()=>{
    const event={event_id:'e1',level:'error',release:'insight@1',message:'HRV 55 too low',
      exception:{values:[{type:'TypeError',value:'Cannot read 82.5',stacktrace:{frames:[{filename:'app:///index.bundle?x=1',function:'save',lineno:3,colno:4,in_app:true,vars:{weight:82.5}}]}}]},
      breadcrumbs:[{message:'food: oatmeal 350 kcal'}],extra:{weight:82.5},tags:{meal:'oatmeal'},request:{url:'https://x?y=1',data:{kcal:350}},
      user:{id:ID,email:'will@example.com',ip_address:'1.2.3.4'},
      contexts:{os:{name:'iOS',version:'26.1'},device:{family:'iPhone',model:'iPhone17,1',memory_size:1},app:{app_version:'1.0.0',app_build:'5'},health:{hrv:55}}} as unknown as CrashEvent;
    const out=crashEvent(event);
    const json=JSON.stringify(out);
    expect(json).not.toMatch(/oatmeal|kcal|82|55|hrv|weight|example\.com|1\.2\.3\.4|vars|breadcrumbs|"extra"|"tags"|request/);
    expect(out.user).toEqual({id:ID});
    expect(out.exception?.values?.[0]).toMatchObject({type:'TypeError',stacktrace:{frames:[{filename:'app:///index.bundle',function:'save',lineno:3}]}});
    expect(out.contexts?.os).toEqual({name:'iOS',version:'26.1'});
  });
  test('a user id that is not an account id is dropped',()=>{
    expect(crashEvent({user:{id:'will@example.com'}}).user).toBeUndefined();
  });
  test('usage events are an allowlist of names and properties',()=>{
    expect(usageEvent({event:'$screen',properties:{$screen_name:'food'}})).toBeNull();
    expect(usageEvent({event:'weight_logged',properties:{kg:82}})).toBeNull();
    expect(usageEvent({event:'tab_viewed',properties:{tab:'diary'}})).toBeNull();
    const out=usageEvent({event:'tab_viewed',properties:{tab:'food',$os:'iOS',$hrv:55,$screen_width:390,calories:350,token:'phc_test'},$set:{$os:'iOS',weight:82}})!;
    expect(out.properties).toEqual({tab:'food',$os:'iOS',token:'phc_test',$geoip_disable:true});
    expect(out.$set).toEqual({$os:'iOS'});
    expect(usageEvent({event:'$identify',properties:{$anon_distinct_id:'a',email:'x@y.z'}})!.properties).toEqual({$anon_distinct_id:'a',$geoip_disable:true});
    expect(sanitizeCapture('food_logged',{method:'describe'})).toBeNull();
  });
  test('routine names, doses, units, notes, sites and supply reach neither Sentry nor PostHog',()=>{
    // Daily routines are medication data. Every synthetic value is pushed at each way out.
    const rows=routineFixtureRows(),text=rows.map(row=>Object.values(row.data).join(' ')).join(' | ');
    for(const sentinel of ROUTINE_SENTINELS)expect(text).toContain(sentinel);
    const event={event_id:'e1',level:'error',message:text,
      exception:{values:[{type:'Error',value:text,stacktrace:{frames:[{filename:'app:///index.bundle',function:'logItem',lineno:1,colno:1,in_app:true,vars:{rows}}]}}]},
      breadcrumbs:[{category:'ui.click',message:text,data:{rows}}],extra:{dailyRoutines:rows,note:text},tags:{item:ROUTINE_SENTINELS[0],site:'right-thigh'},
      request:{url:`https://example.invalid/routines?note=${encodeURIComponent(text)}`,data:{rows}},user:{id:ID},contexts:{routines:{rows}}} as unknown as CrashEvent;
    const crash=JSON.stringify(crashEvent(event))+String(scrubText(text));
    const usage=JSON.stringify([
      usageEvent({event:'tab_viewed',properties:{tab:'home',note:text,item:ROUTINE_SENTINELS[0],amount:13.25,unit:'zq-unit',site:'right-thigh',onHand:4417,rows},$set:{routine:text}}),
      usageEvent({event:'routine_logged',properties:{item:ROUTINE_SENTINELS[0],amount:13.25}}),
      sanitizeCapture('tab_viewed',{tab:'home',note:text,rows}),
      sanitizeCapture('routine_logged',{item:ROUTINE_SENTINELS[0],amount:13.25,unit:'zq-unit'}),
    ]);
    for(const sentinel of ROUTINE_SENTINELS){expect(crash).not.toContain(sentinel);expect(usage).not.toContain(sentinel);}
    expect(crash+usage).not.toMatch(/Zzyq|zq-unit|scribble|thigh|U-100/i);
    expect(usageEvent({event:'routine_logged',properties:{}})).toBeNull();
    expect(tabForPath('/routines')).toBeUndefined();
    expect(tabForPath('/daily-routines')).toBeUndefined();
  });
  test('routes map to tabs and nothing else',()=>{
    expect(['/','/workouts','/food/log','/settings/privacy','/workout','/score'].map(tabForPath)).toEqual(['home','workouts','food','settings',undefined,undefined]);
  });
});

describe('switches',()=>{
  test('nothing starts without keys or with both switches off',()=>{
    sdk.applyTelemetry({crashReports:true,analytics:true},{});
    sdk.applyTelemetry({crashReports:false,analytics:false},keys);
    expect(mockSentry.init).not.toHaveBeenCalled();expect(mockPostHogCtor).not.toHaveBeenCalled();
  });
  test('crash reports start private and stop when switched off',()=>{
    sdk.setTelemetryUser(ID);
    sdk.applyTelemetry({crashReports:true,analytics:false},keys);
    const options=mockSentry.init.mock.calls[0][0];
    expect(options).toMatchObject({dsn:keys.sentryDsn,sendDefaultPii:false,maxBreadcrumbs:0,attachScreenshot:false,attachViewHierarchy:false,enableAutoPerformanceTracing:false});
    expect(options.tracesSampleRate).toBeUndefined();
    expect(options.beforeBreadcrumb({message:'x'})).toBeNull();
    expect(options.beforeSend({extra:{weight:82},user:{id:ID,email:'a@b.c'}})).toEqual({contexts:{os:{},device:{},app:{}},user:{id:ID}});
    expect(mockSentry.setUser).toHaveBeenCalledWith({id:ID});
    sdk.applyTelemetry({crashReports:false,analytics:false},keys);
    expect(mockSentry.close).toHaveBeenCalled();
    expect(options.beforeSend({message:'late'})).toBeNull();
    expect(mockPostHogCtor).not.toHaveBeenCalled();
  });
  test('analytics switched on after a restart opt PostHog back in, since it remembers an earlier opt-out',()=>{
    // Codex review of #192, Nov 17: a new client never called optIn, so the switch showed On and nothing was sent.
    sdk.applyTelemetry({crashReports:false,analytics:true},keys);
    expect(mockPostHogCtor).toHaveBeenCalledTimes(1);
    expect(mockPh.optIn).toHaveBeenCalledTimes(1);
  });
  test('analytics start only on opt-in, on the US host, and pause when switched off',()=>{
    sdk.applyTelemetry({crashReports:false,analytics:true},keys);
    expect(mockPostHogCtor).toHaveBeenCalledWith('phc_test',expect.objectContaining({host:'https://us.i.posthog.com',disableGeoip:true,captureAppLifecycleEvents:false,enableSessionReplay:false}));
    sdk.track('tab_viewed',{tab:'food',kcal:350});
    sdk.track('weight_logged',{kg:82});
    expect(mockPh.capture).toHaveBeenCalledTimes(1);
    expect(mockPh.capture).toHaveBeenCalledWith('tab_viewed',{tab:'food'});
    sdk.setTelemetryUser(ID);expect(mockPh.identify).toHaveBeenCalledWith(ID);
    sdk.setTelemetryUser(undefined);expect(mockPh.reset).toHaveBeenCalled();
    sdk.applyTelemetry({crashReports:false,analytics:false},keys);
    expect(mockPh.optOut).toHaveBeenCalled();
    sdk.track('tab_viewed',{tab:'home'});
    expect(mockPh.capture).toHaveBeenCalledTimes(1);
    const before=(mockPostHogCtor.mock.calls[0] as unknown as [string,{before_send:(e:unknown)=>unknown}])[1].before_send;
    expect(before({event:'tab_viewed',properties:{tab:'home'}})).toBeNull();
    sdk.applyTelemetry({crashReports:false,analytics:true},keys);
    expect(mockPh.optIn).toHaveBeenCalled();expect(mockPostHogCtor).toHaveBeenCalledTimes(1);
  });
  test('an account change while analytics is off clears the old id, keeps the opt-out, and links the new account on opt-in',()=>{
    const B='9a8b7c6d-1b2c-4d5e-8f90-abcdefabcdef';
    sdk.applyTelemetry({crashReports:false,analytics:true},keys);
    sdk.setTelemetryUser(ID);expect(mockPh.identify).toHaveBeenLastCalledWith(ID);
    sdk.applyTelemetry({crashReports:false,analytics:false},keys);expect(mockPh.optOut).toHaveBeenCalled();
    sdk.setTelemetryUser(undefined);
    expect(mockPh.reset).toHaveBeenCalledTimes(1);expect(mockPh.reset).toHaveBeenCalledWith(['opted_out']);
    sdk.setTelemetryUser(B);expect(mockPh.identify).toHaveBeenCalledTimes(1);
    sdk.applyTelemetry({crashReports:false,analytics:true},keys);
    expect(mockPh.optIn).toHaveBeenCalled();expect(mockPh.identify).toHaveBeenLastCalledWith(B);expect(mockPh.identify).toHaveBeenCalledTimes(2);
  });
  test('switching straight from one account to another clears the first before linking the second',()=>{
    const B='9a8b7c6d-1b2c-4d5e-8f90-abcdefabcdef';
    sdk.applyTelemetry({crashReports:false,analytics:true},keys);
    sdk.setTelemetryUser(ID);sdk.setTelemetryUser(B);
    expect(mockPh.reset.mock.invocationCallOrder[0]).toBeLessThan(mockPh.identify.mock.invocationCallOrder[1]);
    expect(mockPh.identify).toHaveBeenLastCalledWith(B);
  });
  test('a guest never gets an id, even with analytics on',()=>{
    sdk.applyTelemetry({crashReports:false,analytics:true},keys);sdk.setTelemetryUser('guest');
    expect(mockPh.identify).not.toHaveBeenCalled();expect(mockPh.reset).not.toHaveBeenCalled();
  });
});

test('the phone-only build swaps the SDK file for a no-op',()=>{
  jest.doMock('expo/metro-config',()=>({getDefaultConfig:()=>({resolver:{}})}));
  const before=process.env.APP_VARIANT;process.env.APP_VARIANT='freeiphone';
  let config:{resolver:{resolveRequest:(c:unknown,n:string,p:string)=>{filePath:string}}}|undefined;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  try{jest.isolateModules(()=>{config=require('../metro.config.js');});}finally{if(before===undefined)delete process.env.APP_VARIANT;else process.env.APP_VARIANT=before;}
  const root=path.resolve(__dirname,'..');
  const context={resolveRequest:()=>({type:'sourceFile',filePath:path.join(root,'src/telemetry/sdk.ts')})};
  expect(config!.resolver.resolveRequest(context,'./sdk','ios').filePath).toBe(path.join(root,'src/phone-only/telemetry-sdk.ts'));
  expect(()=>config!.resolver.resolveRequest(context,'@sentry/react-native','ios')).toThrow();
  expect(()=>config!.resolver.resolveRequest(context,'posthog-react-native','ios')).toThrow();
});

test('a crash a screen caught is sent only while crash reports are on, and goes through the same scrubbing',()=>{
  const error=new Error('Fixture crash');
  sdk.reportCrash(error);
  expect(mockSentry.captureException).not.toHaveBeenCalled();
  sdk.applyTelemetry({crashReports:true,analytics:false},keys);
  sdk.reportCrash(error);
  expect(mockSentry.captureException).toHaveBeenCalledWith(error);
  const beforeSend=(mockSentry.init.mock.calls[0] as unknown as [{beforeSend:(e:unknown)=>unknown}])[0].beforeSend;
  expect(JSON.stringify(beforeSend({message:'weight 82.5 for will@example.com'}))).not.toMatch(/82|example\.com/);
  sdk.applyTelemetry({crashReports:false,analytics:false},keys);
  sdk.reportCrash(error);
  expect(mockSentry.captureException).toHaveBeenCalledTimes(1);
});

describe('the hidden test reports',()=>{
  test('nothing is sent and no crash happens while crash reports are off or not set up',()=>{
    expect(sdk.crashReportState({})).toBe('missing');expect(sdk.crashReportState(keys)).toBe('off');
    sdk.sendTestError();sdk.sendTestCrash();
    sdk.applyTelemetry({crashReports:true,analytics:false},{});
    sdk.sendTestError();sdk.sendTestCrash();
    sdk.applyTelemetry({crashReports:true,analytics:false},keys);
    expect(sdk.crashReportState(keys)).toBe('on');
    sdk.applyTelemetry({crashReports:false,analytics:false},keys);
    expect(sdk.crashReportState(keys)).toBe('off');
    sdk.sendTestError();sdk.sendTestCrash();
    expect(mockSentry.captureException).not.toHaveBeenCalled();expect(mockSentry.nativeCrash).not.toHaveBeenCalled();
  });
  test('the test error keeps its name and text through the scrubbing, and the test crash is a real native crash',()=>{
    sdk.applyTelemetry({crashReports:true,analytics:false},keys);
    sdk.sendTestError();
    expect(mockSentry.captureException).toHaveBeenCalledTimes(1);
    const error=mockSentry.captureException.mock.calls[0][0] as Error;
    const out=crashEvent({exception:{values:[{type:error.name,value:error.message}]}});
    expect(out.exception?.values?.[0]).toEqual({type:'InsightTestError',value:'Error from sendTestError'});
    expect(mockSentry.nativeCrash).not.toHaveBeenCalled();
    sdk.sendTestCrash();expect(mockSentry.nativeCrash).toHaveBeenCalledTimes(1);
  });
  test('the phone-only build says reports are not set up and sends nothing',()=>{
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const phone=require('../src/phone-only/telemetry-sdk') as typeof import('../src/telemetry/sdk');
    expect(Object.keys(phone).sort()).toEqual(Object.keys(sdk).filter(k=>k!=='POSTHOG_HOST').sort());
    expect(phone.crashReportState(keys)).toBe('missing');
    phone.sendTestError();phone.sendTestCrash();
    expect(mockSentry.captureException).not.toHaveBeenCalled();expect(mockSentry.nativeCrash).not.toHaveBeenCalled();
  });
});
