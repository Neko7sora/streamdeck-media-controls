import {expect, test} from 'vitest';
import {createHash} from 'node:crypto';
import {load} from '../support/load.mjs';
const {ChromeWire}=await load('chrome/chrome-wire');
const {NativeWire}=await load('native/native-wire');
const {InspectorUpdates}=await load('streamdeck/inspector-updates');
const image='data:image/png;base64,AQ==',hash=createHash('sha256').update(image).digest('hex');
const packet={protocol:2,tab_id:1,frame_id:0,document_id:'doc',sequence:1,base:null,media:{title:'Track',artist:'Artist',artwork_data_url:{image:hash}},images:{[hash]:image}};

test('Chrome deltas preserve identity and images, reject forged hashes, and request lost bases and images',()=>{
  const wire=new ChromeWire();
  const initial=wire.decode(packet);expect(initial.media.artwork_data_url).toBe(image);
  const delta={...packet,sequence:2,base:1,media:{playback_state:'paused'},images:{}};
  expect(wire.decode(delta).media).toStrictEqual({title:'Track',artist:'Artist',artwork_data_url:image,playback_state:'paused'});
  expect(wire.decode({...delta,base:0})).toStrictEqual({resync:true});
  wire.clear();expect(wire.decode(delta)).toStrictEqual({resync:true});
  expect(wire.decode({...packet,images:{}})).toStrictEqual({missing:[hash]});
  expect(()=>wire.decode({...packet,images:{[hash]:image+'AA'}})).toThrow(/hash/);
  expect(wire.decode(packet).media.artwork_data_url).toBe(image);
  expect(wire.decode({...packet,document_id:'next-doc',sequence:3,media:{title:'Next'},images:{}}).media).toStrictEqual({title:'Next'});
  expect(wire.decode({...packet,media:null}).media).toBe(null);
});

test('Windows wire shares current/session images, applies partial updates, heartbeats, and resets',()=>{
  const wire=new NativeWire();
  const first=wire.decode({reset:true,changes:{current:'a',sessions:[{session_id:'a',title:'Track',artwork_data_url:{image:'1'}}],audio:null},images:{1:image}});
  expect(first.current.artwork_data_url).toBe(image);expect(first.sessions[0].artwork_data_url).toBe(image);
  expect(wire.decode({changes:{},images:{}})).toBe(undefined);
  const updated=wire.decode({changes:{audio:{master:{volume:0.5}}},images:{}});
  expect(updated.current.title).toBe('Track');expect(updated.audio.master.volume).toBe(0.5);
  expect(wire.decode({reset:true,changes:{current:null,sessions:[],audio:null},images:{}}).current).toBe(null);
  expect(()=>wire.decode({changes:{sessions:[{artwork_data_url:{image:'1'}}]},images:{}})).toThrow(/Missing/);
});

test('Chrome delta bases remain independent across profiles and navigation',()=>{
  const wire=new ChromeWire(),a='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',b='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  wire.decode({...packet,client_id:a});
  wire.decode({...packet,client_id:b,media:{title:'Profile B'},images:{}});
  wire.decode({...packet,client_id:b,document_id:'next-doc',media:{title:'Navigated B'},images:{}});
  const delta={...packet,client_id:a,base:1,sequence:2,media:{playback_state:'paused'},images:{}};
  expect(wire.decode(delta).media).toStrictEqual({title:'Track',artist:'Artist',artwork_data_url:image,playback_state:'paused'});
  wire.remove(1,b);
  expect(wire.decode({...delta,base:2,sequence:3}).media.title).toBe('Track');
  expect(wire.decode({...delta,client_id:b,document_id:'next-doc'})).toStrictEqual({resync:true});
  expect(()=>wire.decode({...packet,client_id:'invalid'})).toThrow(/client ID/);
});

test('Chrome image eviction requests only missing content and navigation invalidates old delta bases',()=>{
  const wire=new ChromeWire();wire.decode(packet);
  for(let index=0;index<128;index++) {
    const data=`data:image/png;base64,${Buffer.from(String(index)).toString('base64')}`,id=createHash('sha256').update(data).digest('hex');
    wire.decode({...packet,tab_id:2,sequence:index+1,media:{title:'Other'},images:{[id]:data}});
  }
  const delta={...packet,sequence:2,base:1,media:{playback_state:'paused'},images:{}};
  expect(wire.decode(delta)).toStrictEqual({missing:[hash]});
  expect(wire.decode({...delta,images:{[hash]:image}}).media.title).toBe('Track');
  wire.decode({...packet,sequence:3,document_id:'replacement',media:{title:'Next'},images:{}});
  expect(wire.decode({...delta,sequence:4,base:2})).toStrictEqual({resync:true});
});

test('inspector sends only changed collections, ignoring observation clocks but retaining metadata changes',()=>{
  const updates=new InspectorUpdates();
  const state={sessions:[{id:'a',details:JSON.stringify({title:'Track',observed_at:1})}],audio:[],chromeConnection:{state:'connected',lastSeen:1,sessions:1}};
  expect(Object.keys(updates.changes(state))).toStrictEqual(['sessions','audio','chromeConnection']);
  expect(updates.changes({...state,sessions:[{id:'a',details:JSON.stringify({title:'Track',observed_at:500})}],chromeConnection:{...state.chromeConnection,lastSeen:500}})).toStrictEqual({});
  const changed=updates.changes({...state,sessions:[{id:'a',details:JSON.stringify({title:'Next',observed_at:501})}]});
  expect(Object.keys(changed)).toStrictEqual(['sessions']);
  updates.reset();expect(Object.keys(updates.changes(state)).length).toBe(3);
});
