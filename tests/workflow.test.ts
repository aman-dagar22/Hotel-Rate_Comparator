import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import { CancelledFailure, ApplicationFailure } from '@temporalio/common';
import express from 'express';
import { createActivities } from '../backend/activities';
import { createApp } from '../backend/app';
import { supplierRouter } from '../backend/suppliers';
import type { searchHotels } from '../backend/workflows';
import type { Scenario } from '../shared/types';
import { listen } from './http-helper';

// Real Temporal dev test server, real Worker, real HTTP mock suppliers; no fake workflow execution.
test('Temporal workflow scenarios', { timeout: 180000 }, async t => {
  const env = await TestWorkflowEnvironment.createLocal();
  let http: Awaited<ReturnType<typeof listen>> | undefined;
  let api: Awaited<ReturnType<typeof listen>> | undefined;
  try {
    const supplierApp=express();
    const calls: {supplier:string; scenario:unknown; attempt:number; at:number; finishedAt?:number}[]=[];
    const aborted: string[]=[];
    supplierApp.use((req,res,next)=>{
      const call: (typeof calls)[number] = {supplier:req.path,scenario:req.query.scenario,attempt:Number(req.get('x-attempt')),at:Date.now()};
      calls.push(call); res.on('finish',()=>{call.finishedAt=Date.now();});
      res.on('close',()=>{if(!res.writableEnded)aborted.push(req.path);}); next();
    });
    supplierApp.use(supplierRouter()); http=await listen(supplierApp);
    const taskQueue=`test-${randomUUID()}`;
    const worker=await Worker.create({connection:env.nativeConnection,taskQueue,workflowsPath:require.resolve('../backend/workflows'),activities:createActivities(http.url),maxHeartbeatThrottleInterval:'500 milliseconds'});
    const input=(scenario:Scenario)=>({city:'Delhi',checkIn:'2027-01-01',checkOut:'2027-01-03',scenario});
    const start=(scenario:Scenario)=>env.client.workflow.start<typeof searchHotels>('searchHotels',{taskQueue,workflowId:randomUUID(),args:[input(scenario)],workflowExecutionTimeout:'30 seconds'});
    const execute=async(scenario:Scenario)=>(await start(scenario)).result();
    const waitFor=async(predicate:()=>boolean,ms=4000)=>{const end=Date.now()+ms;while(!predicate()){if(Date.now()>end)throw Error('Condition not reached');await delay(30);}};
    await worker.runUntil(async()=>{
      await t.test('A cheaper; both calls started in parallel',async()=>{
        const found=await execute('a-cheaper');assert.equal(found.best?.supplier,'A');assert.equal(found.best?.price,3200);
        const requests=calls.filter(c=>c.scenario==='a-cheaper');assert.equal(requests.length,2);assert.ok(requests.every(c=>c.finishedAt!==undefined));assert.ok(Math.max(...requests.map(c=>c.at))<Math.min(...requests.map(c=>c.finishedAt!)),'Supplier requests should overlap');
      });
      await t.test('B cheaper',async()=>assert.equal((await execute('b-cheaper')).best?.supplier,'B'));
      await t.test('same rate: A deterministically',async()=>assert.equal((await execute('tie')).best?.supplier,'A'));
      await t.test('A fails, B succeeds',async()=>{const r=await execute('a-fails');assert.equal(r.best?.supplier,'B');assert.equal(r.suppliers[0].status,'unavailable');});
      await t.test('both fail',async()=>{await assert.rejects(execute('both-fail'),(e:unknown)=>{const cause=(e as Error).cause;return cause instanceof ApplicationFailure && cause.type==='SUPPLIERS_UNAVAILABLE';});});
      await t.test('one empty',async()=>{const r=await execute('a-empty');assert.equal(r.best?.supplier,'B');assert.equal(r.suppliers[0].status,'empty');});
      await t.test('both empty',async()=>{const r=await execute('both-empty');assert.equal(r.best,null);assert.ok(r.suppliers.every(s=>s.status==='empty'));});
      await t.test('A >5s: deadline cancels activity, B returned',async()=>{
        const before=aborted.length;const startTime=Date.now();const r=await execute('a-slow');const elapsed=Date.now()-startTime;
        assert.equal(r.best?.supplier,'B');assert.equal(r.suppliers[0].status,'timeout');assert.ok(elapsed>=4500 && elapsed<8500,`Unexpected deadline ${elapsed}ms`);
        await waitFor(()=>aborted.slice(before).includes('/supplierA/hotels'));
      });
      await t.test('A fails twice, succeeds on third attempt',async()=>{const r=await execute('a-retry');assert.equal(r.best?.supplier,'A');assert.deepEqual(calls.filter(c=>c.scenario==='a-retry'&&c.supplier==='/supplierA/hotels').map(c=>c.attempt),[1,2,3]);});
      await t.test('user cancels running workflow; both supplier requests stop',async()=>{
        const before=aborted.length;const handle=await start('cancel');
        await waitFor(()=>calls.filter(c=>c.scenario==='cancel').length===2);await handle.cancel();
        await assert.rejects(handle.result(),(e:unknown)=>(e as Error).cause instanceof CancelledFailure);
        await waitFor(()=>aborted.length>=before+2);assert.equal((await handle.describe()).status.name,'CANCELLED');
      });
      await t.test('end-to-end API uses actual Temporal workflow',async()=>{
        api=await listen(createApp({start:(search,id)=>env.client.workflow.start<typeof searchHotels>('searchHotels',{taskQueue,workflowId:`api-${id}`,args:[search]})}));
        const r=await fetch(`${api.url}/api/search-hotels`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input('b-cheaper'))});assert.equal(r.status,200);assert.equal((await r.json()).best.supplier,'B');
      });
    });
  } finally {if(api)await api.close();if(http)await http.close();await env.teardown();}
});
