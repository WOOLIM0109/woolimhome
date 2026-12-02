import assert from 'node:assert/strict';
import test from 'node:test';
import { markInvalidatedPortfolioImageSetDraftJobs, PORTFOLIO_IMAGE_SET_CHANGED } from './image-set-supabase.ts';

const activeSetId='11111111-1111-4111-8111-111111111111';
const previousSetId='22222222-2222-4222-8222-222222222222';
const workItemId='work-a';
function harness(jobs,{published=false,beforeJobsRead,beforeItemRead,beforeWrite,afterWrite,readError=false,writeError=false}={}){
  const rows=structuredClone(jobs),writes=[];
  const item={status:published?'published':'draft_waiting',metadata:{portfolioImageSet:{activeSetId}}};
  let writeStarted=false;
  const db={from(table){
    let values=null,returning=false;const filters=[];
    const chain={select(){if(values)returning=true;return chain;},eq(key,value){filters.push([key,value,false]);return chain;},
      is(key,value){filters.push([key,value,true]);return chain;},update(value){values=value;return chain;}};
    const matches=row=>filters.every(([key,value,is])=>{
      if(key==='payload'&&!is)return JSON.stringify(row[key])===value;
      return row[key]===value;
    });
    const execute=async()=>{
      if(table==='content_work_items'){
        beforeItemRead?.(rows,item);
        return {data:structuredClone(item),error:readError?{message:'read failed'}:null};
      }
      assert.equal(table,'content_jobs');
      if(!values){beforeJobsRead?.(rows,item);return {data:structuredClone(rows.filter(matches)),error:readError?{message:'read failed'}:null};}
      if(!writeStarted){writeStarted=true;beforeWrite?.(rows,item);}
      writes.push({values,filters});
      if(writeError)return {data:null,error:{message:'write failed'}};
      const changed=rows.filter(matches);
      for(const row of changed)Object.assign(row,values);
      const data=returning?structuredClone(changed[0]??null):null;
      afterWrite?.(rows,item,writes.length);
      return {data,error:null};
    };
    chain.maybeSingle=execute;chain.then=(resolve,reject)=>execute().then(resolve,reject);return chain;
  }};
  return {db,rows,writes,item};
}
const job=(id,payload,status='queued')=>({id,work_item_id:workItemId,job_type:'draft',status,payload,
  updated_at:'2026-12-02T01:00:00.000Z',next_retry_at:'2026-12-02T02:00:00.000Z'});

test('new image set marks only unusable queued draft jobs as retry required and starts no generation',async()=>{
  const h=harness([
    job('legacy',{}),job('previous',{recoverStoredMockup:true,portfolioImageSetId:previousSetId}),
    job('unauthorized',{recoverStoredMockup:false,portfolioImageSetId:activeSetId}),
    job('authorized',{recoverStoredMockup:true,portfolioImageSetId:activeSetId}),
    job('running',{},'running'),job('completed',{},'completed'),
    {...job('mockup',{}),job_type:'mockup'}, {...job('other',{}),work_item_id:'other-work'},
  ]);
  await markInvalidatedPortfolioImageSetDraftJobs(h.db,workItemId);
  assert.equal(h.writes.length,3);
  for(const id of ['legacy','previous','unauthorized']){
    const row=h.rows.find(row=>row.id===id);
    assert.equal(row.status,'draft_waiting');assert.equal(row.last_error_code,PORTFOLIO_IMAGE_SET_CHANGED);
    assert.match(row.error_message,/이미지가 새 묶음/);assert.match(row.error_message,/글만 다시 쓰기/);
    assert.equal(row.next_retry_at,null);
  }
  assert.equal(h.rows.find(row=>row.id==='authorized').status,'queued');
  assert.equal(h.rows.find(row=>row.id==='running').status,'running');
  assert.equal(h.rows.find(row=>row.id==='completed').status,'completed');
  assert.equal(h.rows.find(row=>row.id==='mockup').status,'queued');
  assert.equal(h.rows.find(row=>row.id==='other').status,'queued');
});

test('job status, payload and revision CAS preserve concurrent claims and fresh manual requests',async()=>{
  for(const change of ['claim','payload','revision']){
    const h=harness([job('draft',{})],{beforeWrite(rows){
      if(change==='claim')rows[0].status='running';
      if(change==='payload')rows[0].payload={recoverStoredMockup:true,portfolioImageSetId:activeSetId};
      if(change==='revision')rows[0].updated_at='2026-12-02T01:00:01.000Z';
    }});
    await markInvalidatedPortfolioImageSetDraftJobs(h.db,workItemId);
    assert.equal(h.rows[0].status,change==='claim'?'running':'queued');
    assert.equal(h.rows[0].last_error_code,undefined);
  }
});

test('concurrent activation and fresh retry before the jobs read use the current matching set',async()=>{
  const h=harness([job('draft',{recoverStoredMockup:true,portfolioImageSetId:activeSetId})],{
    beforeJobsRead(rows,item){
      item.metadata.portfolioImageSet.activeSetId=previousSetId;
      rows[0].payload={recoverStoredMockup:true,portfolioImageSetId:previousSetId};
      rows[0].updated_at='2026-12-02T01:00:01.000Z';
    },
  });
  await markInvalidatedPortfolioImageSetDraftJobs(h.db,workItemId);
  assert.equal(h.writes.length,0);
  assert.equal(h.rows[0].status,'queued');
  assert.equal(h.rows[0].payload.portfolioImageSetId,previousSetId);
});

test('concurrent activation and fresh retry after the jobs read fail the old job snapshot CAS',async()=>{
  const h=harness([job('draft',{})],{
    beforeItemRead(rows,item){
      item.metadata.portfolioImageSet.activeSetId=previousSetId;
      rows[0].payload={recoverStoredMockup:true,portfolioImageSetId:previousSetId};
      rows[0].updated_at='2026-12-02T01:00:01.000Z';
    },
  });
  await markInvalidatedPortfolioImageSetDraftJobs(h.db,workItemId);
  assert.equal(h.rows[0].status,'queued');
  assert.equal(h.rows[0].last_error_code,undefined);
});

test('a concurrent restore keeps an already authorized matching payload queued after stale invalidation',async()=>{
  const h=harness([job('draft',{recoverStoredMockup:true,portfolioImageSetId:previousSetId})],{
    beforeWrite(_rows,item){item.metadata.portfolioImageSet.activeSetId=previousSetId;},
  });
  await markInvalidatedPortfolioImageSetDraftJobs(h.db,workItemId);
  assert.equal(h.writes.length,2);
  assert.equal(h.writes[0].values.status,'draft_waiting');
  assert.equal(h.writes[1].values.status,'queued');
  assert.equal(h.rows[0].status,'queued');
  assert.equal(h.rows[0].last_error_code,null);
  assert.equal(h.rows[0].error_message,null);
  assert.equal(h.rows[0].next_retry_at,'2026-12-02T02:00:00.000Z');
});

test('restore correction changes only rows actually invalidated by this call and preserves later job writes',async()=>{
  for(const change of ['claim','retry','error']){
    const h=harness([job('draft',{recoverStoredMockup:true,portfolioImageSetId:previousSetId})],{
      beforeWrite(_rows,item){item.metadata.portfolioImageSet.activeSetId=previousSetId;},
      afterWrite(rows,_item,writeCount){
        if(writeCount!==1)return;
        if(change==='claim')rows[0].status='running';
        if(change==='retry')rows[0].payload={recoverStoredMockup:true,portfolioImageSetId:activeSetId};
        if(change==='error')rows[0].last_error_code='ANOTHER_ERROR';
        rows[0].updated_at='2099-12-02T01:00:01.000Z';
      },
    });
    await markInvalidatedPortfolioImageSetDraftJobs(h.db,workItemId);
    assert.equal(h.rows[0].status,change==='claim'?'running':'draft_waiting');
    assert.equal(h.rows[0].updated_at,'2099-12-02T01:00:01.000Z');
    if(change==='error')assert.equal(h.rows[0].last_error_code,'ANOTHER_ERROR');
    if(change==='retry')assert.equal(h.rows[0].payload.portfolioImageSetId,activeSetId);
  }
});

test('published work and legacy portfolios without a selected set leave all jobs unchanged',async()=>{
  for(const published of [false,true]){
    const h=harness([job('draft',{})],{published});
    if(!published)delete h.item.metadata.portfolioImageSet;
    await markInvalidatedPortfolioImageSetDraftJobs(h.db,workItemId);
    assert.equal(h.writes.length,0);assert.equal(h.rows[0].status,'queued');
  }
});

test('a failed post-commit read or write reports retryable bookkeeping failure',async()=>{
  for(const options of [{readError:true},{writeError:true}]){
    const h=harness([job('draft',{})],options);
    await assert.rejects(markInvalidatedPortfolioImageSetDraftJobs(h.db,workItemId),/IMAGE_SET_DRAFT_INVALIDATION_FAILED/);
    assert.equal(h.rows[0].status,'queued');
  }
});
