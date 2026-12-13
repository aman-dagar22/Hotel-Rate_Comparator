import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp, type SearchGateway } from '../backend/app';
import { listen } from './http-helper';
import { summarize } from '../backend/compare';
import type { SearchResult } from '../shared/types';
const input = { city:'Delhi', checkIn:'2027-01-01', checkOut:'2027-01-03' };
const available = summarize([{supplier:'A',status:'available',hotels:[{hotelId:'1',name:'Delhi Hotel',price:100}]}]);
const empty = summarize([{supplier:'A',status:'empty',hotels:[]}]);
const post = (url: string, body: object, signal?: AbortSignal) => fetch(`${url}/api/search-hotels`, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
function gateway(value: SearchResult): SearchGateway { return {start: async () => ({result:async()=>value,cancel:async()=>{}})}; }
test('API validates input and returns cheapest rate', async () => {
  const http = await listen(createApp(gateway(available)));
  try { assert.equal((await post(http.url,{...input,city:''})).status,400); const res = await post(http.url,input); assert.equal(res.status,200); assert.equal((await res.json()).best.price,100); } finally { await http.close(); }
});
test('API sends no hotels found', async () => {
  const http=await listen(createApp(gateway(empty))); try { const res=await post(http.url,input); assert.equal(res.status,200); assert.equal((await res.json()).message,'No hotels found'); } finally {await http.close();}
});
test('API maps workflow supplier outage to 502', async () => {
  const http=await listen(createApp({start:async()=>({cancel:async()=>{},result:async()=>{throw {cause:{type:'SUPPLIERS_UNAVAILABLE'}};}})}));
  try {assert.equal((await post(http.url,input)).status,502);} finally {await http.close();}
});
test('explicit cancellation and client disconnect both cancel the workflow', async () => {
  for (const mode of ['explicit','disconnect']) {
    let started!:()=>void, cancelled!:()=>void;
    const ready=new Promise<void>(r=>started=r), stopped=new Promise<void>(r=>cancelled=r);
    const http=await listen(createApp({start:async()=>{started();return {result:async()=>{await stopped;throw Error('cancelled');},cancel:async()=>{cancelled();}};}}));
    try {
      const requestId=randomUUID(); const controller=new AbortController();
      const pending=post(http.url,{...input,requestId},controller.signal).catch(()=>null); await ready;
      if(mode==='explicit'){const res=await fetch(`${http.url}/api/search-hotels/${requestId}`,{method:'DELETE'});assert.equal(res.status,202);assert.equal((await pending)?.status,409);}
      else {controller.abort(); await pending;}
      await Promise.race([stopped,new Promise<never>((_,reject)=>{const timer=setTimeout(()=>reject(Error('Cancellation not received')),2000);timer.unref();})]);
    } finally {await http.close();}
  }
});
test('mock supplier HTTP endpoints: lists, empty, retry status, invalid input', async () => {
  const http=await listen(createApp(gateway(available))); try {
    const query=(scenario:string)=>new URLSearchParams({...input,scenario}).toString();
    const a=await fetch(`${http.url}/supplierA/hotels?${query('a-cheaper')}`);assert.equal(a.status,200);assert.equal((await a.json()).length,3);
    const b=await fetch(`${http.url}/supplierB/hotels?${query('both-empty')}`);assert.deepEqual(await b.json(),[]);
    assert.equal((await fetch(`${http.url}/supplierA/hotels?${query('a-retry')}`,{headers:{'x-attempt':'2'}})).status,503);
    assert.equal((await fetch(`${http.url}/supplierA/hotels?${query('a-retry')}`,{headers:{'x-attempt':'3'}})).status,200);
    assert.equal((await fetch(`${http.url}/supplierB/hotels`)).status,400);
  } finally {await http.close();}
});
