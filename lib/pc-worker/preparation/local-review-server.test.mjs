import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import test from "node:test";
import { startLocalReviewServer, LocalReviewServerError } from "./local-review-server.ts";
import { LocalPowerPointAdapterError } from "./powerpoint-adapter.ts";
import { createMockupFixture } from "./mockup-fixture.mjs";
import { openPreparationWorkStore } from "./work-store.ts";
import { createHash, randomUUID } from "node:crypto";
import { THUMBNAIL_TITLE_REJECTED_CHARACTER_PATTERN } from "../../portfolio/thumbnail-title-overlay.ts";
import { REDACTION_RULE_VERSION } from "./redaction-types.ts";
import { redactionManualEditFingerprint, redactionUncertaintyFingerprint, renderRedactedPng } from "./redaction-renderer.ts";
import { readRedactionCarry } from "./redaction-carry-store.ts";

const PNG = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="225"><rect width="400" height="225" fill="#fff"/><rect x="40" y="30" width="160" height="70" fill="#345"/><text x="50" y="75" font-size="20" fill="#fff">sample@example.test</text></svg>')).png().toBuffer();

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function createFixture(t, options = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "woolim-local-review-"));
  const store = await openPreparationWorkStore({ root });
  const servers = [];
  t.after(async () => {
    for (const server of servers.reverse()) await server.close().catch(() => undefined);
    await store.release().catch(() => undefined);
    await rm(root, { recursive: true, force: true });
  });
  const started = await store.beginOrResumeBuild({
    expectedWorkRevision: null,
    fingerprint: {
      source: { sha256: sha256("source"), bytes: 6 },
      conversionSettingsFingerprint: "converter-v1",
      fontFingerprint: "fonts-v1",
    },
  });
  let build = await store.completeStage({
    buildId: started.build.buildId,
    stage: "source_inspection",
    expectedRevision: started.build.revision,
    inputFingerprint: "inspection-v1",
    data: {
      version: "local-preparation-1",
      sourceHash: sha256("source"),
      sourcePath: root,
      totalSlides: 3,
      width: 13.333,
      height: 7.5,
      aspect: "16:9",
      issues: [{ code: "CHECK", detail: "로컬 검사 알림" }],
      slides: [
        {
          sourceSlideNumber: 1,
          hidden: false,
          title: '</script><img src=x onerror="alert(1)"> & 첫 장표',
          contentHash: sha256("slide-1"),
          missingFonts: ["Example <Font>"],
          issues: [{ code: "PHOTO_DENSE", detail: "사진 비중 < 45% 확인" }],
        },
        { sourceSlideNumber: 2, hidden: false, title: "두 번째", contentHash: sha256("slide-2"), missingFonts: [], issues: [] },
        { sourceSlideNumber: 3, hidden: true, title: "세 번째", contentHash: sha256("slide-3"), missingFonts: [], issues: [] },
      ],
    },
  });

  const previewPath = await store.prepareArtifactPath(build.buildId, "previews/slide001.png");
  await writeFile(previewPath, PNG);
  build = await store.recordArtifact({
    buildId: build.buildId,
    key: "preview:1",
    expectedRevision: build.revision,
    relativePath: "previews/slide001.png",
  });
  build = await store.completeStage({
    buildId: build.buildId,
    stage: "preview_generation",
    expectedRevision: build.revision,
    inputFingerprint: "preview-v1",
    artifactKeys: ["preview:1"],
  });
  build = await store.recordSelection({
    buildId: build.buildId,
    expectedRevision: build.revision,
    expectedSelectionRevision: build.selectionRevision,
    selectionFingerprint: "selection-v1",
    data: {
      selected: [1],
      reserves: [2],
      holds: ["로컬 육안 확인 필요"],
      slides: [
        { sourceSlideNumber: 1, disposition: "selected", reasons: ["대표 장표 <선정>"] },
        { sourceSlideNumber: 2, disposition: "reserve", reason: "예비 장표" },
        { sourceSlideNumber: 3, disposition: "excluded", reasons: ["숨김 장표"] },
      ],
      environment: { secret: "must-not-be-shown" },
    },
  });
  const highresPath = await store.prepareArtifactPath(build.buildId, "highres/slide001.png");
  await writeFile(highresPath, PNG);
  build = await store.recordArtifact({
    buildId: build.buildId,
    key: "highres:1",
    expectedRevision: build.revision,
    relativePath: "highres/slide001.png",
  });
  build = await store.completeStage({
    buildId: build.buildId,
    stage: "high_resolution_conversion",
    expectedRevision: build.revision,
    inputFingerprint: "highres-v1",
    artifactKeys: ["highres:1"],
  });
  const redactionState = {
    version: 1,
    ruleVersion: REDACTION_RULE_VERSION,
    workId: started.work.workId,
    buildId: build.buildId,
    sourceSlideNumber: 1,
    sourceHash: sha256("source"),
    slideContentHash: sha256("slide-1"),
    imageHash: sha256(PNG),
    width: 400,
    height: 225,
    revision: 0,
    candidates: [{
      id: "email-1",
      rect: { x: 0.1, y: 0.12, width: 0.4, height: 0.32 },
      category: "email",
      required: true,
      reason: "EMAIL_PATTERN_REQUIRES_OPAQUE_REDACTION",
    }],
    warnings: options.warnings ?? ["REQUIRED_CANDIDATE_GEOMETRY_UNRESOLVED_MANUAL_RECT_REQUIRED"],
    regions: [{
      id: "auto-email-1",
      candidateId: "email-1",
      rect: { x: 0.1, y: 0.12, width: 0.4, height: 0.32 },
      mode: "opaque",
    }],
    exceptions: [],
    uncertainties: options.uncertainties ?? [],
    manualResolutions: [],
    review: { reviewer: "", originalInspected: false, layoutAcceptable: true },
    status: options.redactionStatus ?? "editing",
    output: null,
    ...(options.savedAt ? { savedAt: options.savedAt } : {}),
    ...(options.carryOver ? { carryOver: options.carryOver } : {}),
  };
  const redactionStatePath = await store.prepareArtifactPath(build.buildId, "redaction/1/state.json");
  if (!options.skipRedactionState) {
    await writeFile(redactionStatePath, JSON.stringify(redactionState));
    build = await store.recordArtifact({
      buildId: build.buildId,
      key: "redaction-state:1",
      expectedRevision: build.revision,
      relativePath: "redaction/1/state.json",
    });
  }
  return {
    root,
    store,
    build,
    previewPath,
    recordPath: path.join(root, "builds", build.buildId, "record.json"),
    workPath: path.join(root, "work.json"),
    redactionState,
    redactionStatePath,
    async start(extra = {}) {
      const server = await startLocalReviewServer({ root, buildId: build.buildId, ...extra });
      servers.push(server);
      return server;
    },
  };
}

function request(baseUrl, requestPath, options = {}) {
  const target = new URL(requestPath, baseUrl);
  const body = options.body === undefined
    ? undefined
    : Buffer.isBuffer(options.body) ? options.body : Buffer.from(String(options.body));
  const headers = { Connection: "close", ...(options.headers ?? {}) };
  if (body && headers["Content-Length"] === undefined && headers["content-length"] === undefined) {
    headers["Content-Length"] = String(body.length);
  }
  return new Promise((resolve, reject) => {
    const request = http.request({
      hostname: target.hostname,
      port: target.port,
      path: `${target.pathname}${target.search}`,
      method: options.method ?? "GET",
      headers,
    }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.once("error", reject);
      response.on("end", () => resolve({
        status: response.statusCode,
        headers: response.headers,
        body: Buffer.concat(chunks),
        requestFinished: request.writableFinished,
      }));
    });
    request.once("error", reject);
    if (options.bodyChunks) {
      let index = 0;
      const writeNext = () => {
        if (request.destroyed) return;
        if (index === options.bodyChunks.length) request.end();
        else request.write(options.bodyChunks[index++], () => options.bodyChunkDelayMs
          ? setTimeout(writeNext, options.bodyChunkDelayMs) : setImmediate(writeNext));
      };
      writeNext();
    } else request.end(body);
  });
}

function directHeaders() {
  return { "Sec-Fetch-Site": "none", "Sec-Fetch-Mode": "navigate" };
}

function authenticatedHeaders(cookie, extra = {}) {
  return { Cookie: cookie, "Sec-Fetch-Site": "same-origin", ...extra };
}

function mutationHeaders(server, cookie, csrfToken, extra = {}) {
  return authenticatedHeaders(cookie, {
    Origin: new URL(server.url).origin,
    "Content-Type": "application/json",
    "X-Woolim-CSRF": csrfToken,
    ...extra,
  });
}

function assertSecurityHeaders(response) {
  assert.equal(response.headers["cache-control"], "no-store, max-age=0");
  assert.equal(response.headers["x-content-type-options"], "nosniff");
  assert.equal(response.headers["referrer-policy"], "no-referrer");
  assert.equal(response.headers["x-frame-options"], "DENY");
  assert.equal(response.headers["cross-origin-resource-policy"], "same-origin");
  assert.match(response.headers["content-security-policy"], /default-src 'none'/);
  assert.doesNotMatch(response.headers["content-security-policy"], /unsafe-inline|unsafe-eval/);
  assert.equal(response.headers["access-control-allow-origin"], undefined);
}

async function bootstrap(server) {
  const response = await request(server.url, "/", { headers: directHeaders() });
  assert.equal(response.status, 200);
  const setCookie = response.headers["set-cookie"]?.[0];
  assert.ok(setCookie);
  return { response, cookie: setCookie.split(";", 1)[0] };
}

async function registerFixtureArtifact(fixture, key, relativePath, bytes) {
  const build = await fixture.store.readBuild(fixture.build.buildId);
  const destination = await fixture.store.prepareArtifactPath(build.buildId, relativePath);
  await writeFile(destination, bytes);
  await fixture.store.recordArtifact({ buildId: build.buildId, key, expectedRevision: build.revision, relativePath });
}

async function persistedRedactionState(fixture, sourceSlideNumber) {
  const record = JSON.parse(await readFile(fixture.recordPath, "utf8"));
  return JSON.parse(await readFile(path.join(fixture.root, "builds", fixture.build.buildId, "artifacts",
    record.artifacts[`redaction-state:${sourceSlideNumber}`].relativePath), "utf8"));
}

async function preparationFixture(t){
  const fixture=await createFixture(t),calls=[];
  const view={version:1,workId:fixture.build.workId,buildId:fixture.build.buildId,revision:fixture.build.revision,sourceHash:sha256('source'),
    source:{width:612,height:859,aspect:'unknown',pageSizeVariant:'custom'},customPortrait:{allowed:true,reviewSlideNumber:1,currentChoice:false,reason:'고정 A4 세로 패딩만 허용'},
    slides:[{sourceSlideNumber:1,slideContentHash:sha256('slide-1'),previewHash:sha256('preview'),evidence:{imageHash:sha256(PNG),width:400,height:225},artworkEligible:true,artworkReviewed:false,reasons:['PHOTO_DENSE']}],
    slideSelection:{minimum:8,manual:false,slides:[{sourceSlideNumber:1,disposition:'excluded',score:82,reasons:['PHOTO_DENSE: 육안 확인 필요'],previewHash:sha256('preview'),sourcePath:'MUST_NOT_LEAK'},
      {sourceSlideNumber:10,disposition:'candidate',score:84,reasons:['같은 배치의 장표가 이미 본선에 있어 다양성 점수가 낮습니다.'],previewHash:sha256('preview-10')}]},
    holds:['합성 보류'],localOnly:true,sourcePath:'MUST_NOT_LEAK',extractedText:'MUST_NOT_LEAK'};
  const build=()=>({buildId:view.buildId,revision:view.revision,sourceHash:view.sourceHash});
  const assertExpected=input=>{assert.deepEqual(input.expectedCurrentBuild,build());};
  let evidenceDelay=null,evidenceError=null,getError=null,readCorrupt=false,applyBad=false;
  const server=await fixture.start({preparationReview:{get:async()=>{if(getError)throw getError;return structuredClone(view);},
    prepareEvidence:async input=>{calls.push(['evidence',input]);assertExpected(input);if(evidenceDelay)await evidenceDelay;if(evidenceError)throw evidenceError;return structuredClone(view);},
    readEvidence:async input=>{calls.push(['read',input]);assertExpected(input);assert.equal(input.imageHash,sha256(PNG));return readCorrupt?Buffer.from('not png'):PNG;},
    apply:async input=>{calls.push(['apply',input]);assertExpected(input);return {applied:true,buildId:'77777777-7777-4777-8777-777777777777',launchUrl:applyBad?'https://example.invalid/':'http://127.0.0.1:9031/launch/'+'a'.repeat(64)};}}});
  const {cookie}=await bootstrap(server),get=()=>request(server.url,'/api/preparation-review',{headers:authenticatedHeaders(cookie)});
  const initial=JSON.parse((await get()).body.toString('utf8'));
  const post=(action,body,headers=mutationHeaders(server,cookie,initial.csrfToken))=>request(server.url,`/api/preparation-review/${action}`,{method:'POST',headers,body:JSON.stringify(body)});
  const decision={sourceSlideNumber:1,slideContentHash:sha256('slide-1'),previewHash:sha256('preview'),imageHash:sha256(PNG),inspectedAtActualSize:true,reason:'원본 추상 그래픽을 직접 확대 확인함'};
  return {...fixture,server,cookie,get,post,initial,calls,view,build,decision,delay:value=>{evidenceDelay=value;},failEvidence:value=>{evidenceError=value;},failGet:value=>{getError=value;},corrupt:()=>{readCorrupt=true;},badApply:()=>{applyBad=true;}};
}

test('preparation optional route has loopback auth, strict public DTO and no automatic preparation',async t=>{
  const f=await preparationFixture(t);assert.equal(f.calls.length,0);
  assert.equal((await request(f.server.url,'/api/preparation-review')).status,401);
  assert.equal((await request(f.server.url,'/api/preparation-review',{headers:authenticatedHeaders(f.cookie,{Origin:'https://example.invalid'})})).status,403);
  const read=await f.get();assert.equal(read.status,200);assertSecurityHeaders(read);assert.doesNotMatch(read.body.toString('utf8'),/MUST_NOT_LEAK|sourcePath|extractedText/);
  const home=await request(f.server.url,'/',{headers:authenticatedHeaders(f.cookie)});assert.match(home.body.toString('utf8'),/href="\/preparation"/);
  const page=await request(f.server.url,'/preparation',{headers:authenticatedHeaders(f.cookie)});assert.match(page.body.toString('utf8'),/원본 비율|자동 승인/);assertSecurityHeaders(page);
  assert.match(page.body.toString('utf8'),/<button id="preparation-evidence"[^>]* disabled>확인에 필요한 원본 전부 준비<\/button>/);
  assert.match(page.body.toString('utf8'),/<p id="preparation-apply-summary"[^>]*aria-live="polite"/);
  assert.match(page.body.toString('utf8'),/<section id="preparation-slide-selection"/);
  assert.equal(f.initial.review.slideSelection.minimum,8);
  assert.deepEqual(f.initial.review.slideSelection.slides.map(row=>[row.sourceSlideNumber,row.disposition,row.score]),[[1,'excluded',82],[10,'candidate',84]]);
  const plain=await f.start();assert.equal((await request(plain.url,'/preparation',{headers:authenticatedHeaders((await bootstrap(plain)).cookie)})).status,404);
});

test('preparation review preserves manual selection mode in state and evidence responses',async t=>{
  const f=await preparationFixture(t);assert.equal(f.initial.review.slideSelection.manual,false);
  for(const manual of [true,false]){
    f.view.slideSelection.manual=manual;
    const state=await f.get();assert.equal(state.status,200);
    assert.equal(JSON.parse(state.body.toString('utf8')).review.slideSelection.manual,manual);
    const evidence=await f.post('evidence',{expectedCurrentBuild:f.build(),slideNumbers:[1]});
    assert.equal(evidence.status,200);
    assert.equal(JSON.parse(evidence.body.toString('utf8')).review.slideSelection.manual,manual);
  }
});

test('preparation failures expose and log allowlisted internal codes without private diagnostics',async t=>{
  const logs=[];t.mock.method(console,'error',(...values)=>logs.push(values.join(' ')));
  const f=await preparationFixture(t),body={expectedCurrentBuild:f.build(),slideNumbers:[1]};
  const privateDetails='C:\\customer-private\\secret-source.pptx 원본내용 비공개_입력사유';
  const cleanupReason=' PowerPoint 종료를 안전하게 확인하지 못했습니다. 남아 있는 PowerPoint 세션을 확인해 주세요.';
  for(const code of ['POWERPOINT_PREPARATION_FAILED','POWERPOINT_BUSY','POWERPOINT_CANCELLED','POWERPOINT_CLEANUP_FAILED','PREPARATION_EVIDENCE_PATH_TOO_LONG']){
    f.failEvidence(new LocalPowerPointAdapterError(code,privateDetails));
    const result=await f.post('evidence',body),message=JSON.parse(result.body.toString('utf8')).error;
    assert.equal(result.status,409);assert.match(message,new RegExp(`\\[${code}\\]`));
    assert.doesNotMatch(message,/customer-private|secret-source|pptx|원본내용|비공개_입력사유/);
    assert.equal(logs.at(-1),`[preparation-review] ${code}${code==='POWERPOINT_CLEANUP_FAILED'?cleanupReason:''}`);
  }
  const environmentCode='PREPARATION_ENVIRONMENT_CHANGED_NEW_BUILD_REQUIRED';
  f.failGet(new Error(`${environmentCode}: ${privateDetails}`));
  const read=await f.get();assert.equal(read.status,409);
  assert.match(JSON.parse(read.body.toString('utf8')).error,new RegExp(`\\[${environmentCode}\\]`));
  assert.equal(logs.at(-1),`[preparation-review] ${environmentCode}`);
  for(const error of [new Error(privateDetails),new LocalPowerPointAdapterError('PRIVATE_SOURCE_FILENAME',privateDetails)]){
    f.failEvidence(error);
    const result=await f.post('evidence',body);assert.equal(result.status,409);
    assert.match(JSON.parse(result.body.toString('utf8')).error,/\[PREPARATION_REVIEW_FAILED\]/);
    assert.doesNotMatch(result.body.toString('utf8'),/customer-private|secret-source|pptx|PRIVATE_SOURCE_FILENAME|원본내용|비공개_입력사유/);
    assert.equal(logs.at(-1),'[preparation-review] PREPARATION_REVIEW_FAILED');
  }
  assert.doesNotMatch(logs.join('\n'),/customer-private|secret-source|pptx|PRIVATE_SOURCE_FILENAME|원본내용|비공개_입력사유/);
});

test('preparation keeps the original failure and reports cleanup failure safely in the screen and log',async t=>{
  const logs=[];t.mock.method(console,'error',(...values)=>logs.push(values.join(' ')));
  const f=await preparationFixture(t),body={expectedCurrentBuild:f.build(),slideNumbers:[1]};
  const privateDetails='C:\\customer-private\\secret-source.pptx 원본내용 비공개_입력사유';
  const cleanupReason=' PowerPoint 종료를 안전하게 확인하지 못했습니다. 남아 있는 PowerPoint 세션을 확인해 주세요.';
  for(const code of ['SOURCE_HASH_MISMATCH','SLIDE_EXPORT_FAILED','POWERPOINT_TIMEOUT']){
    f.failEvidence(Object.assign(new LocalPowerPointAdapterError(code,privateDetails),{
      cleanupError:new LocalPowerPointAdapterError('POWERPOINT_CLEANUP_FAILED',privateDetails),
    }));
    const response=await f.post('evidence',body),message=JSON.parse(response.body.toString('utf8')).error;
    assert.equal(response.status,409);
    assert.match(message,new RegExp(`^\\[${code}\\]`));
    assert.match(message,/\[POWERPOINT_CLEANUP_FAILED\] PowerPoint 종료를 안전하게 확인하지 못했습니다/);
    assert.equal(logs.at(-1),`[preparation-review] ${code} POWERPOINT_CLEANUP_FAILED${cleanupReason}`);
    assert.doesNotMatch(message,/customer-private|secret-source|pptx|원본내용|비공개_입력사유/);
  }
  f.failEvidence(new LocalPowerPointAdapterError('POWERPOINT_CLEANUP_FAILED',privateDetails));
  const cleanupOnly=await f.post('evidence',body),cleanupMessage=JSON.parse(cleanupOnly.body.toString('utf8')).error;
  assert.equal(cleanupOnly.status,409);
  assert.match(cleanupMessage,/^\[POWERPOINT_CLEANUP_FAILED\]/);
  assert.match(cleanupMessage,/PowerPoint 종료를 안전하게 확인하지 못했습니다/);
  assert.equal(logs.at(-1),`[preparation-review] POWERPOINT_CLEANUP_FAILED${cleanupReason}`);
  for(const cleanupError of [{code:'PRIVATE_SOURCE_FILENAME',message:privateDetails},privateDetails,null]){
    f.failEvidence(Object.assign(new LocalPowerPointAdapterError('SLIDE_EXPORT_FAILED',privateDetails),{cleanupError}));
    const response=await f.post('evidence',body);
    assert.doesNotMatch(response.body.toString('utf8'),/POWERPOINT_CLEANUP_FAILED|customer-private|secret-source|pptx|PRIVATE_SOURCE_FILENAME|원본내용|비공개_입력사유/);
    assert.equal(logs.at(-1),'[preparation-review] SLIDE_EXPORT_FAILED');
  }
  assert.doesNotMatch(logs.join('\n'),/customer-private|secret-source|pptx|PRIVATE_SOURCE_FILENAME|원본내용|비공개_입력사유/);
});

test('preparation mutations require CSRF and strictly bounded explicit evidence decisions',async t=>{
  const f=await preparationFixture(t),body={expectedCurrentBuild:f.build(),slideNumbers:[1]};
  assert.equal((await f.post('evidence',body,authenticatedHeaders(f.cookie,{'Content-Type':'application/json',Origin:new URL(f.server.url).origin}))).status,403);
  for(const invalid of [{...body,sourcePath:'C:/private.pptx'},{...body,slideNumbers:[1,1]},{...body,expectedCurrentBuild:{...f.build(),actor:'browser'}},{...body,slideNumbers:Array.from({length:9},(_,i)=>i+1)}])assert.equal((await f.post('evidence',invalid)).status,400);
  const apply={expectedCurrentBuild:f.build(),artworkReviews:[{...f.decision,classification:'abstract_graphic'}]};
  for(const invalid of [{...apply,upload:true},{...apply,artworkReviews:[{...apply.artworkReviews[0],inspectedAtActualSize:false}]},{...apply,artworkReviews:[{...apply.artworkReviews[0],classification:'photo'}]},{...apply,sourceFormatChoice:{...f.decision,kind:'stretch_to_a4'}},{...apply,artworkReviews:[]}])assert.equal((await f.post('apply',invalid)).status,400);
  assert.equal(f.calls.length,0);
  assert.equal((await f.post('evidence',body)).status,200);assert.deepEqual(f.calls[0],['evidence',body]);
});

test('preparation has one active mutation and immutable hash-bound evidence images',async t=>{
  const f=await preparationFixture(t);let release;f.delay(new Promise(resolve=>{release=resolve;}));
  const first=f.post('evidence',{expectedCurrentBuild:f.build(),slideNumbers:[1]});
  while(!f.calls.length)await new Promise(resolve=>setImmediate(resolve));
  const second=await f.post('evidence',{expectedCurrentBuild:f.build(),slideNumbers:[1]});assert.equal(second.status,409);assert.equal(f.calls.length,1);release();assert.equal((await first).status,200);
  const url=f.initial.review.slides[0].evidence.url,image=await request(f.server.url,url,{headers:authenticatedHeaders(f.cookie)});
  assert.equal(image.status,200);assert.deepEqual(image.body,PNG);assertSecurityHeaders(image);
  f.corrupt();assert.equal((await request(f.server.url,url,{headers:authenticatedHeaders(f.cookie)})).status,409);
});

test('preparation apply exposes only safe new local launch receipt and cannot repeat',async t=>{
  const f=await preparationFixture(t),body={expectedCurrentBuild:f.build(),sourceFormatChoice:{...f.decision,kind:'custom_portrait_to_a4'},artworkReviews:[]};
  const result=await f.post('apply',body);assert.equal(result.status,200);assert.equal(JSON.parse(result.body.toString('utf8')).applied,true);assert.deepEqual(f.calls[0],['apply',body]);
  assert.equal((await f.post('apply',body)).status,409);assert.equal(f.calls.length,1);
  const g=await preparationFixture(t);g.badApply();assert.equal((await g.post('apply',{...body,expectedCurrentBuild:g.build()})).status,409);
});

test('preparation selection-only apply rejects malformed numbers and forwards manual or empty automatic selection',async t=>{
  for(const selectedSlideNumbers of [[1,1],[1.5],['1'],[0],[-1],[501],{},null]){
    const f=await preparationFixture(t);
    const response=await f.post('apply',{expectedCurrentBuild:f.build(),artworkReviews:[],selectedSlideNumbers});
    assert.equal(response.status,400);assert.equal(f.calls.length,0);
  }
  for(const selectedSlideNumbers of [[1,2,3,4,5,6,10,14],[]]){
    const f=await preparationFixture(t),body={expectedCurrentBuild:f.build(),artworkReviews:[],selectedSlideNumbers};
    const response=await f.post('apply',body);assert.equal(response.status,200);
    assert.deepEqual(f.calls,[['apply',body]]);
  }
});

test('bridge launch can be reissued once without rotating the existing editing session',async t=>{
  const f=await createFixture(t),plain=await f.start();assert.equal(plain.issueLaunchUrl,undefined);
  const server=await f.start({productionBridge:{sessionId:'11111111-1111-4111-8111-111111111111',workItemId:'22222222-2222-4222-8222-222222222222',stage:async()=>({sessionId:'11111111-1111-4111-8111-111111111111',staged:true})}});
  const {cookie}=await bootstrap(server),old=server.launchUrl,fresh=server.issueLaunchUrl();assert.notEqual(fresh,old);
  const navigation={'Sec-Fetch-Site':'cross-site','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document'};
  assert.equal((await request(server.url,new URL(old).pathname,{headers:navigation})).status,403);
  assert.equal((await request(server.url,new URL(fresh).pathname,{headers:navigation})).status,303);
  assert.equal((await request(server.url,new URL(fresh).pathname,{headers:navigation})).status,403);
  assert.equal((await request(server.url,'/api/review',{headers:authenticatedHeaders(cookie)})).status,200);
  assert.doesNotMatch((await request(server.url,'/',{headers:authenticatedHeaders(cookie)})).body.toString('utf8'),new RegExp(new URL(fresh).pathname));
});

test("binds only to 127.0.0.1 and renders an escaped Korean read-only gallery while the store lock is held", async (t) => {
  const fixture = await createFixture(t);
  const beforeWork = await readFile(fixture.workPath, "utf8");
  const beforeBuild = await readFile(fixture.recordPath, "utf8");
  const server = await fixture.start();
  const parsedUrl = new URL(server.url);
  assert.equal(parsedUrl.hostname, "127.0.0.1");
  assert.equal(parsedUrl.pathname, "/");
  assert.equal(parsedUrl.search, "");

  const { response, cookie } = await bootstrap(server);
  assertSecurityHeaders(response);
  const setCookie = response.headers["set-cookie"][0];
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Strict/i);
  assert.match(setCookie, /Path=\//i);
  assert.doesNotMatch(server.url, /woolim_review_session|token|session/i);
  const html = response.body.toString("utf8");
  assert.match(html, /로컬 확인 전용 · 업로드 안 함/);
  assert.match(html, /href="\/editor\/1">가림 편집/);
  assert.doesNotMatch(html, /href="\/editor\/2">가림 편집/);
  assert.match(html, /선정 1/);
  assert.match(html, /예비 1/);
  assert.match(html, /제외·보류 1/);
  assert.match(html, /대표 장표 &lt;선정&gt;/);
  assert.match(html, /예비 장표/);
  assert.match(html, /&lt;\/script&gt;&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  assert.doesNotMatch(html, /<script|<img src=x onerror/);
  assert.doesNotMatch(html, new RegExp(fixture.root.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.doesNotMatch(html, /must-not-be-shown/);
  assert.ok(!html.includes(cookie.split("=")[1]));

  const api = await request(server.url, "/api/review", { headers: authenticatedHeaders(cookie) });
  assert.equal(api.status, 200);
  assert.equal(api.headers["content-type"], "application/json; charset=utf-8");
  assertSecurityHeaders(api);
  const review = JSON.parse(api.body.toString("utf8"));
  assert.deepEqual(review.counts, { selected: 1, reserve: 1, excluded: 1, pending: 0 });
  assert.equal(review.slides[0].sourceSlideNumber, 1);
  assert.equal(review.slides[0].status, "selected");
  assert.ok(review.slides[0].reasons.includes("대표 장표 <선정>"));
  assert.equal(review.slides[1].status, "reserve");
  assert.equal(review.slides[2].status, "excluded");
  assert.ok(!api.body.toString("utf8").includes(fixture.root));
  assert.ok(!api.body.toString("utf8").includes("sourceHash"));
  assert.ok(!api.body.toString("utf8").includes("relativePath"));
  assert.ok(!api.body.toString("utf8").includes("must-not-be-shown"));

  const image = await request(server.url, "/artifact/preview%3A1", {
    headers: authenticatedHeaders(cookie),
  });
  assert.equal(image.status, 200);
  assert.equal(image.headers["content-type"], "image/png");
  assert.deepEqual(image.body, PNG);
  assertSecurityHeaders(image);

  const styles = await request(server.url, "/style.css", { headers: authenticatedHeaders(cookie) });
  assert.equal(styles.status, 200);
  assert.equal(styles.headers["content-type"], "text/css; charset=utf-8");
  assertSecurityHeaders(styles);
  assert.equal(await readFile(fixture.workPath, "utf8"), beforeWork);
  assert.equal(await readFile(fixture.recordPath, "utf8"), beforeBuild);
});

test("requires exact Host, direct-navigation bootstrap, the session cookie, and same-origin fetch metadata", async (t) => {
  const fixture = await createFixture(t);
  const server = await fixture.start();
  const { cookie } = await bootstrap(server);
  const port = new URL(server.url).port;

  const cases = [
    request(server.url, "/", { headers: { ...directHeaders(), Host: `localhost:${port}` } }),
    request(server.url, "/", { headers: { ...directHeaders(), Host: `127.0.0.1:${Number(port) + 1}` } }),
    request(server.url, "/", { headers: { ...directHeaders(), Host: `127.0.0.1.evil:${port}` } }),
    request(server.url, "/", { headers: { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate" } }),
    request(server.url, "/api/review", { headers: { "Sec-Fetch-Site": "same-origin" } }),
    request(server.url, "/api/review", { headers: authenticatedHeaders(cookie, { "Sec-Fetch-Site": "cross-site" }) }),
    request(server.url, "/api/review", { headers: authenticatedHeaders(cookie, { "Sec-Fetch-Site": "same-site" }) }),
    request(server.url, "/api/review", { headers: { Cookie: cookie } }),
    request(server.url, "/api/review", { headers: authenticatedHeaders(cookie, { Origin: "https://attacker.example" }) }),
    request(server.url, "/api/review", { headers: authenticatedHeaders(cookie, { Origin: "null" }) }),
    request(server.url, "/api/review", { headers: authenticatedHeaders(`${cookie}; ${cookie}`) }),
  ];
  const responses = await Promise.all(cases);
  assert.deepEqual(
    responses.map((response) => response.status),
    [403, 403, 403, 401, 401, 403, 403, 403, 403, 403, 401],
  );
  for (const response of responses) assertSecurityHeaders(response);

  const origin = new URL(server.url).origin;
  const allowedOrigin = await request(server.url, "/api/review", {
    headers: authenticatedHeaders(cookie, { Origin: origin }),
  });
  assert.equal(allowedOrigin.status, 200);
  const post = await request(server.url, "/api/review", {
    method: "POST",
    headers: authenticatedHeaders(cookie),
  });
  assert.equal(post.status, 405);
  assert.equal(post.headers.allow, "GET");
  const unknown = await request(server.url, "/not-a-route", { headers: authenticatedHeaders(cookie) });
  assert.equal(unknown.status, 404);
});

test("does not accept a cookie minted by another review-server instance", async (t) => {
  const fixture = await createFixture(t);
  const first = await fixture.start();
  const second = await fixture.start();
  const { cookie } = await bootstrap(first);
  const replay = await request(second.url, "/api/review", { headers: authenticatedHeaders(cookie) });
  assert.equal(replay.status, 401);
  assertSecurityHeaders(replay);
  const freshNavigation = await request(second.url, "/", {
    headers: { ...directHeaders(), Cookie: cookie },
  });
  assert.equal(freshNavigation.status, 200);
  assert.ok(freshNavigation.headers["set-cookie"]?.[0]);
  assert.notEqual(freshNavigation.headers["set-cookie"][0].split(";", 1)[0], cookie);
  const expiredCookieReopen = await request(first.url, "/", { headers: directHeaders() });
  assert.equal(expiredCookieReopen.status, 200);
  assert.ok(expiredCookieReopen.headers["set-cookie"]?.[0]);
});

test("gallery shows every redaction status, highlights approval, and counts only editable slides", async (t) => {
  for (const [status, label] of [[undefined, "가림 시작 안 함"], ["editing", "편집 중"], ["needs_review", "편집 중"], ["rendered", "블러본 만듦 · 승인 전"], ["verified", "승인됨"]]) {
    await t.test(status ?? "not started", async (t) => {
      const fixture = await createFixture(t, { redactionStatus: status, skipRedactionState: !status });
      const server = await fixture.start();
      const { response, cookie } = await bootstrap(server);
      const html = response.body.toString("utf8");
      const cards = html.match(/<article class="card[\s\S]*?<\/article>/g);
      assert.equal(cards.length, 3);
      assert.match(cards[0], new RegExp(`class="redaction-state[^\"]*">${label}<`));
      assert.doesNotMatch(cards[1], /redaction-state|redaction-approved/);
      assert.doesNotMatch(cards[2], /redaction-state|redaction-approved/);
      assert.match(html, new RegExp(`가림 승인 ${status === "verified" ? 1 : 0} / 1`));
      if (status === "verified") {
        assert.match(cards[0], /class="card status-selected redaction-approved"/);
        assert.match(cards[0], /class="redaction-state redaction-approved-label">승인됨</);
        const styles = await request(server.url, "/style.css", { headers: authenticatedHeaders(cookie) });
        assert.match(styles.body.toString("utf8"), /\.redaction-approved\{outline:3px solid #7c3aed/);
      } else assert.doesNotMatch(cards[0], /redaction-approved/);
      const refreshed = await request(server.url, "/", { headers: authenticatedHeaders(cookie) });
      assert.equal(refreshed.status, 200);
      assert.match(refreshed.body.toString("utf8"), new RegExp(`가림 승인 ${status === "verified" ? 1 : 0} / 1`));
    });
  }
});

test("gallery includes an editable reserve without a redaction record in the approval total", async (t) => {
  const fixture = await createFixture(t, { redactionStatus: "verified" });
  const highresPath = await fixture.store.prepareArtifactPath(fixture.build.buildId, "highres/slide002.png");
  await writeFile(highresPath, PNG);
  await fixture.store.recordArtifact({ buildId: fixture.build.buildId, key: "highres:2", expectedRevision: fixture.build.revision, relativePath: "highres/slide002.png" });
  const server = await fixture.start();
  const { response } = await bootstrap(server);
  const html = response.body.toString("utf8");
  assert.match(html, /가림 승인 1 \/ 2/);
  const cards = html.match(/<article class="card[\s\S]*?<\/article>/g);
  assert.match(cards[1], /class="redaction-state">가림 시작 안 함</);
  assert.match(cards[1], /href="\/editor\/2">가림 편집/);
  assert.doesNotMatch(cards[2], /redaction-state|redaction-approved/);
});

test("gallery rejects a redaction status whose registered fingerprint no longer matches", async (t) => {
  const fixture = await createFixture(t);
  const server = await fixture.start();
  const { cookie } = await bootstrap(server);
  await writeFile(fixture.redactionStatePath, JSON.stringify({ ...fixture.redactionState, status: "verified" }));
  const response = await request(server.url, "/", { headers: authenticatedHeaders(cookie) });
  assert.notEqual(response.status, 200);
  assert.doesNotMatch(response.body.toString("utf8"), /가림 승인 1|redaction-approved/);
});

test("gallery distinguishes carried masks from slides that need new masks and exposes only approval history", async (t) => {
  const carryOver = { savedAt: "2026-11-01T03:00:00.000Z", approvedAt: "2026-11-01T04:00:00.000Z", approvedBy: "이전 승인자" };
  const fixture = await createFixture(t, { carryOver });
  const highresPath = await fixture.store.prepareArtifactPath(fixture.build.buildId, "highres/slide002.png");
  await writeFile(highresPath, PNG);
  await fixture.store.recordArtifact({ buildId: fixture.build.buildId, key: "highres:2", expectedRevision: fixture.build.revision, relativePath: "highres/slide002.png" });
  const server = await fixture.start();
  const { response, cookie } = await bootstrap(server);
  const cards = response.body.toString("utf8").match(/<article class="card[\s\S]*?<\/article>/g);
  assert.match(cards[0], /class="redaction-origin-label redaction-carried">가림 이어받음</);
  assert.match(cards[1], /class="redaction-origin-label redaction-new">새로 가릴 장표</);
  assert.doesNotMatch(cards[2], /redaction-origin-label/);
  const modelResponse = await request(server.url, "/api/review", { headers: authenticatedHeaders(cookie) });
  const model = JSON.parse(modelResponse.body.toString("utf8"));
  assert.equal(model.slides[0].redactionCarried, true);
  assert.equal(model.slides[1].redactionCarried, false);
  await fixture.store.release();
  const stateResponse = await request(server.url, "/api/redaction/1", { headers: authenticatedHeaders(cookie) });
  assert.equal(stateResponse.status, 200, stateResponse.body.toString("utf8"));
  assert.deepEqual(JSON.parse(stateResponse.body.toString("utf8")).state.carryOver, carryOver);
  assert.doesNotMatch(stateResponse.body.toString("utf8"), /carryStoreRoot|artifactKey|relativePath|workId|buildId/);
  const editor = await request(server.url, "/editor/1", { headers: authenticatedHeaders(cookie) });
  assert.match(editor.body.toString("utf8"), /id="redaction-origin"/);
  assert.match(editor.body.toString("utf8"), /id="redaction-approval-history"/);
});

test("gallery labels saved and approved masks as saved in this build when reopened", async (t) => {
  for (const status of ["editing", "rendered", "verified"]) {
    await t.test(status, async (t) => {
      const savedAt = "2026-11-01T03:00:00.000Z";
      const fixture = await createFixture(t, { redactionStatus: status, savedAt });
      const server = await fixture.start();
      const { response, cookie } = await bootstrap(server);
      const cards = response.body.toString("utf8").match(/<article class="card[\s\S]*?<\/article>/g);
      assert.match(cards[0], /class="redaction-origin-label redaction-saved">이 빌드에서 저장함</);
      assert.doesNotMatch(cards[0], /새로 가릴 장표|가림 이어받음/);
      await fixture.store.release();
      const current = await request(server.url, "/api/redaction/1", { headers: authenticatedHeaders(cookie) });
      assert.equal(current.status, 200, current.body.toString("utf8"));
      assert.equal(JSON.parse(current.body.toString("utf8")).state.savedAt, savedAt);
    });
  }
});

test("serves the editor and CSRF token only after local authentication without mutating on GET", async (t) => {
  const fixture = await createFixture(t);
  const server = await fixture.start();
  const { response: home, cookie } = await bootstrap(server);
  await fixture.store.release();
  const before = await readFile(fixture.recordPath, "utf8");

  const editor = await request(server.url, "/editor/1", { headers: authenticatedHeaders(cookie) });
  assert.equal(editor.status, 200);
  assertSecurityHeaders(editor);
  const html = editor.body.toString("utf8");
  assert.match(html, /1번 장표 가림 편집/);
  assert.match(html, /id="fit-image"[^>]*>화면 맞춤/);
  assert.match(html, /id="zoom"[^>]*min="10"[^>]*max="400"[^>]*step="1"/);
  assert.match(html, /id="zoom-label"[^>]*>확대 100% · 실제크기/);
  assert.match(html, /사각형 영역 추가/);
  assert.match(html, /id="mask-mode"><option value="opaque">불투명 가림<\/option><option value="blur" selected>강한 흐림<\/option>/);
  assert.match(html, /실행 취소/);
  assert.match(html, /적용 전후 비교|적용 전/);
  assert.match(html, /id="reviewer"/);
  assert.match(html, /이 장표를 계속 사용합니까\?/);
  assert.match(html, /id="copy-previous-regions"[^>]*hidden[^>]*>앞 장표에서 그린 영역 그대로 넣기/);
  assert.match(html, /id="save-redaction"[^>]*>저장하고 블러본 만들기/);
  assert.match(html, /id="approve-redaction"[^>]*>블러본을 확인했고 승인합니다/);
  assert.doesNotMatch(html, /candidate-list|candidate-box|render-redaction|original-inspected|output-inspected|exception-dialog|자동 확인 후보|공개 예외|원본 영역 100% 확대|확대 확인 후 이 항목 기록/);
  assert.match(html, /redaction-editor-client\.mjs/);
  assert.doesNotMatch(html, /sourceHash|workId|csrf|[A-Z]:\\/i);

  const client = await request(server.url, "/redaction-editor-client.mjs", { headers: authenticatedHeaders(cookie) });
  assert.equal(client.status, 200);
  assert.equal(client.headers["content-type"], "text/javascript; charset=utf-8");
  assertSecurityHeaders(client);
  const script = client.body.toString("utf8");
  const styles = await request(server.url, "/style.css", { headers: authenticatedHeaders(cookie) });
  assert.match(styles.body.toString("utf8"), /\.field\[hidden\]\{display:none\}/);
  assert.match(styles.body.toString("utf8"), /\.region-box\{z-index:2\}/);
  assert.match(styles.body.toString("utf8"), /\.region-box\.locator-active\{border-width:4px;border-color:/);
  assert.match(styles.body.toString("utf8"), /\.region-row\.locator-active\{border:3px solid/);
  assert.match(script, /pointerdown/);
  assert.match(script, /replaceChildren/);
  assert.match(script, /state\.width \* zoom \/ 100/);
  assert.match(script, /imageScroller\.clientWidth - padding\) \/ state\.width \* 100/);
  assert.match(script, /fitButton\.addEventListener\("click", fitImage\)/);
  assert.doesNotMatch(script, /candidate-box|candidate-list|manualResolutions|inspectedAtActualSize|exception-dialog|원본 영역 100% 확대/);
  assert.doesNotMatch(script, /innerHTML|outerHTML|eval\(|new Function|https?:\/\//);

  const unauthorized = await request(server.url, "/api/redaction/1", {
    headers: { "Sec-Fetch-Site": "same-origin" },
  });
  assert.equal(unauthorized.status, 401);
  assert.doesNotMatch(unauthorized.body.toString("utf8"), /csrf|sourceHash/i);

  const redaction = await request(server.url, "/api/redaction/1", { headers: authenticatedHeaders(cookie) });
  assert.equal(redaction.status, 200);
  assertSecurityHeaders(redaction);
  const payload = JSON.parse(redaction.body.toString("utf8"));
  assert.equal(payload.state.sourceSlideNumber, 1);
  assert.equal(payload.state.revision, 0);
  assert.equal(payload.previousSavedSlide, null);
  assert.equal(payload.state.candidates[0].category, "이메일");
  assert.match(payload.state.candidates[0].reason, /불투명하게 가려야/);
  assert.match(payload.state.warnings[0], /원본의 일부 내용을\/좌표를 확정하지 못했습니다/);
  assert.equal(payload.state.renderBlocked, true);
  assert.equal(typeof payload.csrfToken, "string");
  assert.ok(payload.csrfToken.length >= 32);
  for (const key of ['sourceHash','slideContentHash','imageHash']) assert.match(payload.state[key], /^[a-f0-9]{64}$/);
  assert.doesNotMatch(redaction.body.toString("utf8"), /sourcePath|workId|buildId|artifactKey|relativePath/);
  assert.doesNotMatch(home.body.toString("utf8"), new RegExp(payload.csrfToken));

  const review = await request(server.url, "/api/review", { headers: authenticatedHeaders(cookie) });
  assert.doesNotMatch(review.body.toString("utf8"), /csrfToken/);
  assert.equal(await readFile(fixture.recordPath, "utf8"), before);
});

test("requires exact same-origin CSRF and a bounded strict JSON body before any edit", async (t) => {
  const fixture = await createFixture(t);
  const server = await fixture.start();
  const { cookie } = await bootstrap(server);
  await fixture.store.release();
  const stateResponse = await request(server.url, "/api/redaction/1", { headers: authenticatedHeaders(cookie) });
  const { csrfToken } = JSON.parse(stateResponse.body.toString("utf8"));
  const before = await readFile(fixture.recordPath, "utf8");
  const validBody = JSON.stringify({
    expectedRevision: 0,
    regions: fixture.redactionState.regions,
    exceptions: [],
    review: { reviewer: "검토자", originalInspected: true, layoutAcceptable: true },
  });

  const missingProof = await request(server.url, "/api/redaction/1/save", {
    method: "POST",
    headers: authenticatedHeaders(cookie, { "Content-Type": "application/json" }),
    body: validBody,
  });
  assert.equal(missingProof.status, 403);
  const foreignOrigin = await request(server.url, "/api/redaction/1/save", {
    method: "POST",
    headers: mutationHeaders(server, cookie, csrfToken, { Origin: "https://attacker.example" }),
    body: validBody,
  });
  assert.equal(foreignOrigin.status, 403);
  const wrongToken = await request(server.url, "/api/redaction/1/save", {
    method: "POST",
    headers: mutationHeaders(server, cookie, "wrong-token"),
    body: validBody,
  });
  assert.equal(wrongToken.status, 403);
  const extraField = await request(server.url, "/api/redaction/1/save", {
    method: "POST",
    headers: mutationHeaders(server, cookie, csrfToken),
    body: JSON.stringify({ ...JSON.parse(validBody), sourcePath: "C:\\secret.pptx" }),
  });
  assert.equal(extraField.status, 400);
  const oversized = await request(server.url, "/api/redaction/1/save", {
    method: "POST",
    headers: mutationHeaders(server, cookie, csrfToken),
    body: Buffer.alloc(256 * 1024 + 1, 0x20),
  });
  assert.equal(oversized.status, 413);
  for (const response of [missingProof, foreignOrigin, wrongToken, extraField, oversized]) {
    assertSecurityHeaders(response);
    assert.doesNotMatch(response.body.toString("utf8"), /secret\.pptx|csrfToken|sourceHash|at /i);
  }
  assert.equal(await readFile(fixture.recordPath, "utf8"), before);
});

test("oversized declared and streamed bodies receive complete 413 responses under concurrent uploads", async (t) => {
  const fixture = await createFixture(t);
  const server = await fixture.start();
  const { cookie } = await bootstrap(server);
  await fixture.store.release();
  const state = await request(server.url, "/api/redaction/1", { headers: authenticatedHeaders(cookie) });
  const { csrfToken } = JSON.parse(state.body.toString("utf8"));
  const before = await readFile(fixture.recordPath, "utf8");
  const payload = Buffer.alloc(256 * 1024 + 1, 0x20);
  const bodyChunks = Array.from({ length: 7 }, () => Buffer.alloc(65536, 0x20));
  const responses = await Promise.all(Array.from({ length: 12 }, (_, index) => request(server.url, "/api/redaction/1/save", {
    method: "POST",
    headers: mutationHeaders(server, cookie, csrfToken),
    ...(index % 2 ? { bodyChunks, bodyChunkDelayMs: 10 } : { body: payload }),
  })));
  for (const response of responses) {
    assert.equal(response.status, 413);
    assertSecurityHeaders(response);
    assert.equal(response.body.length, Number(response.headers["content-length"]));
    assert.equal(response.requestFinished, true, "the rejected upload must be consumed before closing the connection");
    assert.match(JSON.parse(response.body.toString("utf8")).error, /크기를 넘었습니다/);
  }
  assert.equal(await readFile(fixture.recordPath, "utf8"), before);
});

test("saves manual rectangles without inspection claims, renders, approves separately, and holds an unwanted slide", async (t) => {
  const fixture = await createFixture(t, { warnings: [] });
  const server = await fixture.start();
  const { cookie } = await bootstrap(server);
  await fixture.store.release();
  const initial = JSON.parse((await request(server.url, "/api/redaction/1", {
    headers: authenticatedHeaders(cookie),
  })).body.toString("utf8"));
  const manualOpaque = {
    id: "manual-unlocated-1",
    rect: { x: 0.68, y: 0.68, width: 0.18, height: 0.16 },
    mode: "opaque",
  };
  const saved = await request(server.url, "/api/redaction/1/save", {
    method: "POST",
    headers: mutationHeaders(server, cookie, initial.csrfToken),
    body: JSON.stringify({
      expectedRevision: initial.state.revision,
      regions: [...initial.state.regions, manualOpaque],
      exceptions: [],
      review: { reviewer: "로컬 검토자", layoutAcceptable: true },
    }),
  });
  assert.equal(saved.status, 200);
  const savedState = JSON.parse(saved.body.toString("utf8")).state;
  assert.equal(savedState.revision, 1);
  assert.equal(savedState.output, null);
  const stored = await persistedRedactionState(fixture, 1);
  assert.equal(stored.review.originalInspected, false);
  assert.deepEqual(stored.manualResolutions, []);

  const rendered = await request(server.url, "/api/redaction/1/render", {
    method: "POST",
    headers: mutationHeaders(server, cookie, initial.csrfToken),
    body: JSON.stringify({ expectedRevision: savedState.revision }),
  });
  assert.equal(rendered.status, 200);
  const renderedState = JSON.parse(rendered.body.toString("utf8")).state;
  assert.equal(renderedState.status, "rendered");
  assert.equal(renderedState.revision, 2);
  assert.match(renderedState.output.sha256, /^[0-9a-f]{64}$/);

  const after = await request(server.url, `/redacted/1/${renderedState.output.sha256}`, {
    headers: authenticatedHeaders(cookie),
  });
  assert.equal(after.status, 200);
  assert.equal(after.headers["content-type"], "image/png");
  assert.notDeepEqual(after.body, PNG);
  assertSecurityHeaders(after);

  const approved = await request(server.url, "/api/redaction/1/approve", {
    method: "POST",
    headers: mutationHeaders(server, cookie, initial.csrfToken),
    body: JSON.stringify({
      expectedRevision: renderedState.revision,
      outputHash: renderedState.output.sha256,
      reviewer: "로컬 검토자",
      outputInspected: true,
    }),
  });
  assert.equal(approved.status, 200);
  const approvedState = JSON.parse(approved.body.toString("utf8")).state;
  assert.equal(approvedState.status, "verified");
  assert.equal(approvedState.revision, 3);
  assert.equal(approvedState.output.approvedBy, "로컬 검토자");

  const replacement = await request(server.url, "/api/redaction/1/save", {
    method: "POST",
    headers: mutationHeaders(server, cookie, initial.csrfToken),
    body: JSON.stringify({
      expectedRevision: approvedState.revision,
      regions: approvedState.regions,
      exceptions: approvedState.exceptions,
      review: { reviewer: "로컬 검토자", layoutAcceptable: false },
    }),
  });
  assert.equal(replacement.status, 200);
  const replacementState = JSON.parse(replacement.body.toString("utf8")).state;
  assert.equal(replacementState.status, "replacement_required");
  assert.equal(replacementState.output, null);
  const blockedRender = await request(server.url, "/api/redaction/1/render", {
    method: "POST",
    headers: mutationHeaders(server, cookie, initial.csrfToken),
    body: JSON.stringify({ expectedRevision: replacementState.revision }),
  });
  assert.equal(blockedRender.status, 409);
});

test("serves only registered preview:N and highres:N artifact IDs and rejects encoded path attempts", async (t) => {
  const fixture = await createFixture(t);
  const server = await fixture.start();
  const { cookie } = await bootstrap(server);
  const paths = [
    "/artifact/preview%3A999",
    "/artifact/source%3A1",
    "/artifact/%252e%252e%252fwork.json",
    "/artifact/preview%253A1",
    "/artifact/C%253Asecret",
    "/artifact/preview%3A1/extra",
  ];
  for (const pathname of paths) {
    const response = await request(server.url, pathname, { headers: authenticatedHeaders(cookie) });
    assert.equal(response.status, 404, pathname);
    assertSecurityHeaders(response);
    assert.doesNotMatch(response.body.toString("utf8"), /work\.json|record\.json|[A-Z]:\\/i);
  }
  const highres = await request(server.url, "/artifact/highres%3A1", {
    headers: authenticatedHeaders(cookie),
  });
  assert.equal(highres.status, 200);
  assert.deepEqual(highres.body, PNG);
});

test("optional candidates and located uncertainty do not require new inspection records before rendering and approval", async (t) => {
  const uncertainty = { id: "geometry-email-1", candidateId: "email-1", code: "TEXT_RENDER_BOUNDS_UNRESOLVED", rect: { x: .1, y: .12, width: .4, height: .32 } };
  const fixture = await createFixture(t, { warnings: [], uncertainties: [uncertainty] });
  const optional = { id: "photo-1", category: "image_review", required: false, reason: "IMAGE_REGION_REQUIRES_MANUAL_REVIEW", rect: { x: .6, y: .1, width: .2, height: .2 } };
  await registerFixtureArtifact(fixture, "redaction-state:1", "redaction/1/with-optional.json", JSON.stringify({
    ...fixture.redactionState, candidates: [...fixture.redactionState.candidates, optional],
  }));
  const server = await fixture.start();
  const { cookie } = await bootstrap(server);
  await fixture.store.release();
  const initial = JSON.parse((await request(server.url, "/api/redaction/1", { headers: authenticatedHeaders(cookie) })).body.toString("utf8"));
  const post = (action, body) => request(server.url, `/api/redaction/1/${action}`, { method: "POST", headers: mutationHeaders(server, cookie, initial.csrfToken), body: JSON.stringify(body) });
  const saved = await post("save", { expectedRevision: initial.state.revision, regions: initial.state.regions, exceptions: [],
    review: { reviewer: "직접 그리기 검토자", layoutAcceptable: true } });
  assert.equal(saved.status, 200, saved.body.toString("utf8"));
  const savedState = JSON.parse(saved.body.toString("utf8")).state;
  const rendered = await post("render", { expectedRevision: savedState.revision });
  assert.equal(rendered.status, 200, rendered.body.toString("utf8"));
  const renderedState = JSON.parse(rendered.body.toString("utf8")).state;
  const approved = await post("approve", { expectedRevision: renderedState.revision, outputHash: renderedState.output.sha256,
    reviewer: "직접 그리기 검토자", outputInspected: true });
  assert.equal(approved.status, 200, approved.body.toString("utf8"));
  assert.equal(JSON.parse(approved.body.toString("utf8")).state.status, "verified");
  const stored = await persistedRedactionState(fixture, 1);
  assert.equal(stored.review.originalInspected, false);
  assert.deepEqual(stored.manualResolutions, []);
  assert.deepEqual(stored.exceptions, []);
});

test("save rejects an empty reviewer and changes that uncover a required opaque region without writing", async (t) => {
  const fixture = await createFixture(t, { warnings: [] });
  const server = await fixture.start();
  const { cookie } = await bootstrap(server);
  await fixture.store.release();
  const initial = JSON.parse((await request(server.url, "/api/redaction/1", { headers: authenticatedHeaders(cookie) })).body.toString("utf8"));
  const before = await readFile(fixture.recordPath, "utf8");
  const body = { expectedRevision: initial.state.revision, regions: initial.state.regions, exceptions: [],
    review: { reviewer: "검토자", layoutAcceptable: true } };
  const invalidBodies = [
    { ...body, review: { ...body.review, reviewer: "   " } },
    { ...body, regions: [{ ...body.regions[0], mode: "blur" }] },
    { ...body, regions: [] },
    { ...body, regions: [{ ...body.regions[0], rect: { x: .7, y: .7, width: .1, height: .1 } }] },
  ];
  for (const invalid of invalidBodies) {
    const response = await request(server.url, "/api/redaction/1/save", { method: "POST",
      headers: mutationHeaders(server, cookie, initial.csrfToken), body: JSON.stringify(invalid) });
    assert.equal(response.status, 400, response.body.toString("utf8"));
    assertSecurityHeaders(response);
    assert.equal(await readFile(fixture.recordPath, "utf8"), before);
  }
});

test("previous saved slide data follows the latest explicit save and includes only manual regions", async (t) => {
  const fixture = await createFixture(t, { warnings: [] });
  await registerFixtureArtifact(fixture, "highres:2", "highres/slide002.png", PNG);
  const secondState = { ...fixture.redactionState, sourceSlideNumber: 2, slideContentHash: sha256("slide-2"),
    candidates: [], regions: [], exceptions: [], uncertainties: [], manualResolutions: [] };
  await registerFixtureArtifact(fixture, "redaction-state:2", "redaction/2/state.json", JSON.stringify(secondState));
  const server = await fixture.start();
  const { cookie } = await bootstrap(server);
  await fixture.store.release();
  const get = async (number) => {
    const response = await request(server.url, `/api/redaction/${number}`, { headers: authenticatedHeaders(cookie) });
    assert.equal(response.status, 200, response.body.toString("utf8"));
    return JSON.parse(response.body.toString("utf8"));
  };
  const first = await get(1);
  const second = await get(2);
  assert.equal(first.previousSavedSlide, null);
  assert.equal(second.previousSavedSlide, null);
  const manual = { id: "manual-company", rect: { x: .16, y: .72, width: .24, height: .12 }, mode: "blur" };
  const save = (number, body) => request(server.url, `/api/redaction/${number}/save`, { method: "POST",
    headers: mutationHeaders(server, cookie, first.csrfToken), body: JSON.stringify(body) });
  const savedSecond = await save(2, { expectedRevision: second.state.revision, regions: [manual], exceptions: [],
    review: { reviewer: "앞 장표 검토자", layoutAcceptable: true } });
  assert.equal(savedSecond.status, 200, savedSecond.body.toString("utf8"));
  assert.deepEqual((await get(1)).previousSavedSlide,
    { sourceSlideNumber: 2, regions: [manual], reviewer: "앞 장표 검토자" });
  const savedFirst = await save(1, { expectedRevision: first.state.revision, regions: first.state.regions, exceptions: [],
    review: { reviewer: "다음 장표 검토자", layoutAcceptable: true } });
  assert.equal(savedFirst.status, 200, savedFirst.body.toString("utf8"));
  assert.deepEqual((await get(2)).previousSavedSlide,
    { sourceSlideNumber: 1, regions: [], reviewer: "다음 장표 검토자" });
});

test("opening legacy exceptions and inspection records preserves the exact approved receipt without writing", async (t) => {
  const uncertainty = { id: "geometry-email-1", candidateId: "email-1", code: "TEXT_RENDER_BOUNDS_UNRESOLVED", rect: { x: .1, y: .12, width: .4, height: .32 } };
  const fixture = await createFixture(t, { warnings: [], uncertainties: [uncertainty] });
  const state = { ...fixture.redactionState, revision: 4,
    candidates: [...fixture.redactionState.candidates, { id: "photo-1", category: "image_review", required: false,
      reason: "IMAGE_REGION_REQUIRES_MANUAL_REVIEW", rect: { x: .65, y: .15, width: .2, height: .2 } }],
    exceptions: [{ candidateId: "photo-1", actor: "기존 검토자", reason: "공개 가능한 원본 사진" }],
    review: { reviewer: "기존 검토자", originalInspected: true, layoutAcceptable: true } };
  state.manualResolutions = [{ uncertaintyId: uncertainty.id, decision: "opaque_confirmed", actor: "기존 검토자",
    reason: "원본을 확대하여 불투명 영역의 위치를 확인했음", inspectedAtActualSize: true, reviewedRevision: 1,
    sourceHash: state.sourceHash, slideContentHash: state.slideContentHash, imageHash: state.imageHash,
    uncertaintyHash: redactionUncertaintyFingerprint(uncertainty), editHash: redactionManualEditFingerprint(state), regionId: "auto-email-1" }];
  const rendered = await renderRedactedPng(PNG, state);
  await registerFixtureArtifact(fixture, "redacted:1:legacy", "redaction/1/legacy.png", rendered.png);
  state.status = "verified";
  state.output = { artifactKey: "redacted:1:legacy", sha256: rendered.sha256, width: rendered.width, height: rendered.height,
    inputFingerprint: rendered.inputFingerprint, checks: rendered.checks, createdAt: "2026-10-29T01:00:00.000Z",
    approvedAt: "2026-10-29T01:01:00.000Z", approvedBy: "기존 검토자" };
  await registerFixtureArtifact(fixture, "redaction-state:1", "redaction/1/legacy-state.json", JSON.stringify(state));
  const server = await fixture.start();
  const { cookie } = await bootstrap(server);
  await fixture.store.release();
  const before = await readFile(fixture.recordPath, "utf8");
  for (let attempt = 0; attempt < 2; attempt++) {
    const editor = await request(server.url, "/editor/1", { headers: authenticatedHeaders(cookie) });
    assert.equal(editor.status, 200);
    assert.doesNotMatch(editor.body.toString("utf8"), /candidate-list|exception-dialog|확대 확인 후 이 항목 기록/);
    const response = await request(server.url, "/api/redaction/1", { headers: authenticatedHeaders(cookie) });
    assert.equal(response.status, 200, response.body.toString("utf8"));
    const current = JSON.parse(response.body.toString("utf8")).state;
    assert.equal(current.status, "verified");
    assert.equal(current.revision, 4);
    assert.equal(current.output.sha256, state.output.sha256);
    assert.equal(current.output.approvedAt, state.output.approvedAt);
    assert.equal(current.output.approvedBy, state.output.approvedBy);
    const image = await request(server.url, `/redacted/1/${state.output.sha256}`, { headers: authenticatedHeaders(cookie) });
    assert.equal(image.status, 200);
    assert.deepEqual(image.body, rendered.png);
  }
  assert.equal(await readFile(fixture.recordPath, "utf8"), before);
  assert.deepEqual(await persistedRedactionState(fixture, 1), state);
});

test("starting a review server archives existing saved masks and approval without changing ledger or state bytes", async (t) => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "woolim-review-carry-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const carryStoreRoot = path.join(temporary, "WoolimWorker", "redaction-carry");
  const fixture = await createFixture(t, { warnings: [] });
  const state = { ...fixture.redactionState, revision: 4, savedAt: "2026-11-01T03:00:00.000Z",
    candidates: [...fixture.redactionState.candidates, { id: "photo-1", category: "image_review", required: false,
      reason: "IMAGE_REGION_REQUIRES_MANUAL_REVIEW", rect: { x: .65, y: .15, width: .2, height: .2 } }],
    regions: [...fixture.redactionState.regions, { id: "manual-legacy", mode: "blur", rect: { x: .1, y: .6, width: .2, height: .1 } }],
    exceptions: [{ candidateId: "photo-1", actor: "기존 검토자", reason: "공개 가능한 원본 사진" }],
    review: { reviewer: "기존 검토자", originalInspected: true, layoutAcceptable: true } };
  const rendered = await renderRedactedPng(PNG, state);
  await registerFixtureArtifact(fixture, "redacted:1:legacy", "redaction/1/legacy.png", rendered.png);
  state.status = "verified";
  state.output = { artifactKey: "redacted:1:legacy", sha256: rendered.sha256, width: rendered.width, height: rendered.height,
    inputFingerprint: rendered.inputFingerprint, checks: rendered.checks, createdAt: "2026-11-01T03:01:00.000Z",
    approvedAt: "2026-11-01T03:02:00.000Z", approvedBy: "이전 승인자" };
  const relativePath = "redaction/1/legacy-state.json";
  await registerFixtureArtifact(fixture, "redaction-state:1", relativePath, JSON.stringify(state));
  await fixture.store.release();
  const key = { root: carryStoreRoot, workRoot: fixture.root,
    sourceFingerprint: fixture.build.fingerprint.source, sourceHash: sha256(PNG) };
  assert.equal(await readRedactionCarry(key), null);
  const statePath = path.join(fixture.root, "builds", fixture.build.buildId, "artifacts", relativePath);
  const before = await Promise.all([readFile(fixture.workPath), readFile(fixture.recordPath), readFile(statePath)]);
  const server = await fixture.start({ carryStoreRoot });
  const archived = await readRedactionCarry(key);
  assert.deepEqual(archived.state, state);
  assert.equal(archived.savedAt, state.output.approvedAt);
  assert.deepEqual(await Promise.all([readFile(fixture.workPath), readFile(fixture.recordPath), readFile(statePath)]), before);
  const { cookie } = await bootstrap(server);
  const response = await request(server.url, "/api/redaction/1", { headers: authenticatedHeaders(cookie) });
  assert.equal(response.status, 200, response.body.toString("utf8"));
  const current = JSON.parse(response.body.toString("utf8")).state;
  assert.equal(current.status, "verified");
  assert.equal(current.output.approvedAt, state.output.approvedAt);
  assert.equal(current.output.approvedBy, state.output.approvedBy);
});

test("starting a review server with a carry store succeeds when no redaction state exists", async (t) => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "woolim-review-carry-empty-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const carryStoreRoot = path.join(temporary, "WoolimWorker", "redaction-carry");
  const fixture = await createFixture(t, { skipRedactionState: true });
  await fixture.store.release();
  const before = await Promise.all([readFile(fixture.workPath), readFile(fixture.recordPath)]);
  const server = await fixture.start({ carryStoreRoot });
  const { response } = await bootstrap(server);
  assert.match(response.body.toString("utf8"), /가림 시작 안 함/);
  assert.deepEqual(await Promise.all([readFile(fixture.workPath), readFile(fixture.recordPath)]), before);
  assert.equal(await readRedactionCarry({ root: carryStoreRoot, workRoot: fixture.root,
    sourceFingerprint: fixture.build.fingerprint.source, sourceHash: sha256(PNG) }), null);
});

test("rejects a traversal path injected into the ledger before opening a listener", async (t) => {
  const fixture = await createFixture(t);
  const record = JSON.parse(await readFile(fixture.recordPath, "utf8"));
  record.artifacts["preview:1"].relativePath = "../../outside.png";
  await writeFile(fixture.recordPath, JSON.stringify(record));
  await assert.rejects(
    startLocalReviewServer({ root: fixture.root, buildId: fixture.build.buildId }),
    (error) => error instanceof LocalReviewServerError && error.code === "INVALID_LEDGER",
  );
});

test("fails closed when a registered image becomes corrupt and never exposes a filesystem path", async (t) => {
  const fixture = await createFixture(t);
  const server = await fixture.start();
  const { cookie } = await bootstrap(server);
  await writeFile(fixture.previewPath, Buffer.concat([PNG, Buffer.from("changed") ]));
  const response = await request(server.url, "/artifact/preview%3A1", {
    headers: authenticatedHeaders(cookie),
  });
  assert.equal(response.status, 409);
  assertSecurityHeaders(response);
  const body = response.body.toString("utf8");
  assert.match(body, /안전하게 읽지 못했습니다/);
  assert.ok(!body.includes(fixture.root));
  assert.doesNotMatch(body, /LocalReviewServerError|STALE_ARTIFACT|at /);
});

test("rejects a symlinked artifact parent instead of reading the target", async (t) => {
  const fixture = await createFixture(t);
  const outside = await mkdtemp(path.join(os.tmpdir(), "woolim-local-review-outside-"));
  t.after(() => rm(outside, { recursive: true, force: true }));
  const previewDirectory = path.dirname(fixture.previewPath);
  await rm(previewDirectory, { recursive: true, force: true });
  try {
    await symlink(outside, previewDirectory, process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    if (["EPERM", "EACCES", "ENOSYS"].includes(error.code)) {
      t.skip(`symlinks unavailable on this host: ${error.code}`);
      return;
    }
    throw error;
  }
  await writeFile(path.join(outside, "slide001.png"), PNG);
  const server = await fixture.start();
  const { cookie } = await bootstrap(server);
  const response = await request(server.url, "/artifact/preview%3A1", {
    headers: authenticatedHeaders(cookie),
  });
  assert.equal(response.status, 409);
  assert.ok(!response.body.toString("utf8").includes(outside));
});

async function mockupBrowserFixture(t, options = {}) {
  const fixture = await createMockupFixture({ count: 8, approveCount: 8 });
  const server = await startLocalReviewServer({ root: fixture.root, buildId: fixture.buildId, ...options });
  t.after(async () => {
    await server.close().catch(() => undefined);
    await fixture.cleanup();
  });
  const { cookie } = await bootstrap(server);
  return { ...fixture, server, cookie };
}

async function getMockupReview(fixture) {
  const response = await request(fixture.server.url, "/api/mockups", {
    headers: authenticatedHeaders(fixture.cookie),
  });
  assert.equal(response.status, 200);
  return JSON.parse(response.body.toString("utf8"));
}

test("serves a five-board local mockup UI and read API without creating an assignment", async (t) => {
  const fixture = await mockupBrowserFixture(t);
  const recordPath = path.join(fixture.root, "builds", fixture.buildId, "record.json");
  const before = await readFile(recordPath, "utf8");
  const page = await request(fixture.server.url, "/mockups", {
    headers: authenticatedHeaders(fixture.cookie),
  });
  assert.equal(page.status, 200);
  assertSecurityHeaders(page);
  const html = page.body.toString("utf8");
  assert.match(html, /목업 배정·미리보기/);
  assert.match(html, /배정 만들기/);
  assert.match(html, /초안 만들기 · 0\.5배/);
  assert.match(html, /최종본 만들기 · 1배/);
  assert.match(html, /업로드·활성화 안 함/);
  assert.match(html, /자동 처리와 연결되지 않았/);
  assert.match(html, /mockup-editor-client\.mjs/);
  assert.doesNotMatch(html, /<script(?![^>]*src=)/);

  const client = await request(fixture.server.url, "/mockup-editor-client.mjs", {
    headers: authenticatedHeaders(fixture.cookie),
  });
  assert.equal(client.status, 200);
  assertSecurityHeaders(client);
  const script = client.body.toString("utf8");
  assert.match(script, /initializeButton\.addEventListener\("click"/);
  assert.match(script, /draftButton\.addEventListener\("click"/);
  assert.match(script, /finalButton\.addEventListener\("click"/);
  assert.match(script, /debugInput\.addEventListener\("change"/);
  assert.match(script, /titleInput\.disabled = busy/);
  assert.match(script, /완료된 로컬 체크포인트를 다시 불러왔습니다/);
  assert.doesNotMatch(script, /innerHTML|outerHTML|eval\(|new Function|https?:\/\//);

  const payload = await getMockupReview(fixture);
  assert.equal(payload.review.state, null);
  assert.equal(payload.review.boards.length, 5);
  assert.equal(payload.review.candidates.filter((entry) => entry.status === "approved").length, 8);
  assert.equal(payload.review.candidates.at(-1).status, "needs_preparation");
  assert.equal(payload.review.activeSetUnchanged, true);
  assert.equal(payload.review.visualReview, "not_performed");
  assert.equal(typeof payload.csrfToken, "string");
  const json = JSON.stringify(payload.review);
  assert.doesNotMatch(json, /artifactKey|debugArtifactKey|debugHash|manifestArtifactKey|inputFingerprint|sourceHash|workId|buildId|relativePath/i);
  assert.equal(await readFile(recordPath, "utf8"), before);
});

test("serves the client with the shared title character policy and existing local security", async (t) => {
  const fixture = await mockupBrowserFixture(t);
  const recordPath = path.join(fixture.root, "builds", fixture.buildId, "record.json");
  const before = await readFile(recordPath, "utf8");
  const clientPath = "/mockup-editor-client.mjs";
  const response = await request(fixture.server.url, clientPath, { headers: authenticatedHeaders(fixture.cookie) });
  assert.equal(response.status, 200);
  assert.equal(response.headers["content-type"], "text/javascript; charset=utf-8");
  assertSecurityHeaders(response);
  const firstLine = response.body.toString("utf8").split(/\r?\n/, 1)[0];
  assert.equal(firstLine, `const THUMBNAIL_TITLE_REJECTED_CHARACTER_PATTERN = ${THUMBNAIL_TITLE_REJECTED_CHARACTER_PATTERN.toString()};`);
  const policyModule = Buffer.from(`export ${firstLine}`).toString("base64");
  const policy = await import(`data:text/javascript;base64,${policyModule}`);
  assert.equal(policy.THUMBNAIL_TITLE_REJECTED_CHARACTER_PATTERN.source, THUMBNAIL_TITLE_REJECTED_CHARACTER_PATTERN.source);
  assert.equal(policy.THUMBNAIL_TITLE_REJECTED_CHARACTER_PATTERN.flags, THUMBNAIL_TITLE_REJECTED_CHARACTER_PATTERN.flags);
  const denied = await Promise.all([
    request(fixture.server.url, clientPath),
    request(fixture.server.url, clientPath, { headers: authenticatedHeaders(fixture.cookie, { Origin: "https://example.invalid" }) }),
    request(fixture.server.url, clientPath, { method: "POST", headers: authenticatedHeaders(fixture.cookie) }),
  ]);
  assert.deepEqual(denied.map(entry => entry.status), [401, 403, 404]);
  for (const entry of denied) assertSecurityHeaders(entry);
  assert.equal(await readFile(recordPath, "utf8"), before);
});

test("requires CSRF and strict bodies, records preparation locally, and blocks duplicate board rendering", async (t) => {
  const fixture = await mockupBrowserFixture(t);
  const initial = await getMockupReview(fixture);
  const noCsrf = await request(fixture.server.url, "/api/mockups/initialize", {
    method: "POST",
    headers: authenticatedHeaders(fixture.cookie, {
      Origin: new URL(fixture.server.url).origin,
      "Content-Type": "application/json",
    }),
    body: JSON.stringify({ title: "합성 목업 시험" }),
  });
  assert.equal(noCsrf.status, 403);
  const extraField = await request(fixture.server.url, "/api/mockups/initialize", {
    method: "POST",
    headers: mutationHeaders(fixture.server, fixture.cookie, initial.csrfToken),
    body: JSON.stringify({ title: "합성 목업 시험", activate: true }),
  });
  assert.equal(extraField.status, 400);

  const initialized = await request(fixture.server.url, "/api/mockups/initialize", {
    method: "POST",
    headers: mutationHeaders(fixture.server, fixture.cookie, initial.csrfToken),
    body: JSON.stringify({ title: "합성 목업 시험" }),
  });
  assert.equal(initialized.status, 200);
  const initializedReview = JSON.parse(initialized.body.toString("utf8")).review;
  assert.equal(initializedReview.state.initialized, true);
  assert.equal(initializedReview.boards.length, 5);
  assert.ok(initializedReview.boards.every((board) => board.slots.every((slot) => slot.sourceSlideNumber !== null)));

  const boards = structuredClone(initializedReview.boards.map((board) => ({
    templateId: board.templateId,
    slots: board.slots.map((slot) => ({ slotId: slot.slotId, sourceSlideNumber: slot.sourceSlideNumber })),
  })));
  boards[0].slots[1].sourceSlideNumber = boards[0].slots[0].sourceSlideNumber;
  const duplicate = await request(fixture.server.url, "/api/mockups/save", {
    method: "POST",
    headers: mutationHeaders(fixture.server, fixture.cookie, initial.csrfToken),
    body: JSON.stringify({ expectedRevision: initializedReview.revision, title: initializedReview.title, boards }),
  });
  assert.equal(duplicate.status, 200);
  const duplicateReview = JSON.parse(duplicate.body.toString("utf8")).review;
  assert.ok(duplicateReview.boards[0].holds.some((hold) => /중복/.test(hold)));
  const blocked = await request(fixture.server.url, "/api/mockups/render", {
    method: "POST",
    headers: mutationHeaders(fixture.server, fixture.cookie, initial.csrfToken),
    body: JSON.stringify({ expectedRevision: duplicateReview.revision, scale: 0.5 }),
  });
  assert.equal(blocked.status, 409);
  assert.doesNotMatch(blocked.body.toString("utf8"), /DUPLICATE|MOCKUP_|artifactKey|at /);

  const preparation = await request(fixture.server.url, "/api/mockups/request", {
    method: "POST",
    headers: mutationHeaders(fixture.server, fixture.cookie, initial.csrfToken),
    body: JSON.stringify({
      expectedRevision: duplicateReview.revision,
      sourceSlideNumber: 9,
      reason: "가림 후 디자인을 유지할 대체 장표 준비",
    }),
  });
  assert.equal(preparation.status, 200);
  const requestedReview = JSON.parse(preparation.body.toString("utf8")).review;
  assert.deepEqual(requestedReview.requests.map((entry) => ({ sourceSlideNumber: entry.sourceSlideNumber, status: entry.status })), [
    { sourceSlideNumber: 9, status: "pending" },
  ]);
  assert.equal(requestedReview.activeSetUnchanged, true);
});

test("renders the same five assignments as draft and final and serves only current normal or debug PNGs", async (t) => {
  const fixture = await mockupBrowserFixture(t);
  const initial = await getMockupReview(fixture);
  const initializedResponse = await request(fixture.server.url, "/api/mockups/initialize", {
    method: "POST",
    headers: mutationHeaders(fixture.server, fixture.cookie, initial.csrfToken),
    body: JSON.stringify({ title: "합성 목업 렌더 시험" }),
  });
  const initialized = JSON.parse(initializedResponse.body.toString("utf8")).review;
  const draftResponse = await request(fixture.server.url, "/api/mockups/render", {
    method: "POST",
    headers: mutationHeaders(fixture.server, fixture.cookie, initial.csrfToken),
    body: JSON.stringify({ expectedRevision: initialized.revision, scale: 0.5 }),
  });
  assert.equal(draftResponse.status, 200);
  const draft = JSON.parse(draftResponse.body.toString("utf8")).review;
  assert.ok(draft.boards.every((board) => board.draft?.sha256));
  assert.ok(draft.boards.every((board) => board.final === null));

  const first = draft.boards[0];
  const normal = await request(fixture.server.url, `/mockup-image/${first.templateId}/draft/${first.draft.sha256}`, {
    headers: authenticatedHeaders(fixture.cookie),
  });
  const debug = await request(fixture.server.url, `/mockup-image/${first.templateId}/draft/${first.draft.sha256}/debug`, {
    headers: authenticatedHeaders(fixture.cookie),
  });
  assert.equal(normal.status, 200);
  assert.equal(debug.status, 200);
  assert.equal(normal.headers["content-type"], "image/png");
  assert.notDeepEqual(normal.body, debug.body);
  assertSecurityHeaders(normal);
  assertSecurityHeaders(debug);
  const wrongHash = await request(fixture.server.url, `/mockup-image/${first.templateId}/draft/${"0".repeat(64)}`, {
    headers: authenticatedHeaders(fixture.cookie),
  });
  assert.equal(wrongHash.status, 404);

  const finalResponse = await request(fixture.server.url, "/api/mockups/render", {
    method: "POST",
    headers: mutationHeaders(fixture.server, fixture.cookie, initial.csrfToken),
    body: JSON.stringify({ expectedRevision: draft.revision, scale: 1 }),
  });
  assert.equal(finalResponse.status, 200);
  const final = JSON.parse(finalResponse.body.toString("utf8")).review;
  assert.ok(final.boards.every((board) => board.final?.sha256));
  const finalFirst = final.boards[0];
  const download = await request(fixture.server.url, `/mockup-image/${finalFirst.templateId}/final/${finalFirst.final.sha256}/download`, {
    headers: authenticatedHeaders(fixture.cookie),
  });
  assert.equal(download.status, 200);
  assert.equal(download.headers["content-type"], "image/png");
  assert.match(download.headers["content-disposition"], /^attachment; filename="[a-z0-9-]+\.png"$/);

  const sourceImages = await Promise.all(final.candidates.filter((candidate) => candidate.status === "approved").map((source) => (
    request(fixture.server.url, `/mockup-source/${source.sourceSlideNumber}/${source.imageHash}`, {
      headers: authenticatedHeaders(fixture.cookie),
    })
  )));
  for (const sourceImage of sourceImages) {
    assert.equal(sourceImage.status, 200);
    assert.equal(sourceImage.headers["content-type"], "image/png");
    assertSecurityHeaders(sourceImage);
  }
  const unapprovedSource = await request(fixture.server.url, `/mockup-source/9/${"0".repeat(64)}`, {
    headers: authenticatedHeaders(fixture.cookie),
  });
  assert.equal(unapprovedSource.status, 404);
});

async function titleBrowserFixture(t, options) {
  const fixture = await mockupBrowserFixture(t, options);
  const initial = await getMockupReview(fixture);
  const headers = mutationHeaders(fixture.server, fixture.cookie, initial.csrfToken);
  const initialized = await request(fixture.server.url, "/api/mockups/initialize", {
    method: "POST", headers, body: JSON.stringify({ title: "기존 작업물명 유지" }),
  });
  assert.equal(initialized.status, 200);
  const getTitle = async () => {
    const response = await request(fixture.server.url, "/api/mockups/title", { headers: authenticatedHeaders(fixture.cookie) });
    assert.equal(response.status, 200);
    return JSON.parse(response.body.toString("utf8")).review;
  };
  const postTitle = (action, body, overrideHeaders = headers) => request(fixture.server.url, `/api/mockups/title/${action}`, {
    method: "POST", headers: overrideHeaders, body: JSON.stringify(body),
  });
  return { ...fixture, getTitle, postTitle };
}

test("title review is read-only, local-auth protected and public DTO excludes paths and artifacts", async (t) => {
  const fixture = await titleBrowserFixture(t);
  const recordPath = path.join(fixture.root, "builds", fixture.buildId, "record.json");
  const before = await readFile(recordPath, "utf8");
  const unauthenticated = await request(fixture.server.url, "/api/mockups/title");
  assert.equal(unauthenticated.status, 401);
  const crossOrigin = await request(fixture.server.url, "/api/mockups/title", {
    headers: authenticatedHeaders(fixture.cookie, { Origin: "https://example.invalid" }),
  });
  assert.equal(crossOrigin.status, 403);
  const review = await fixture.getTitle();
  assert.equal(review.available, true);
  assert.equal(review.revision, null);
  assert.deepEqual(review.title, { main: "", sub: "", showSub: false, style: "bold" });
  assert.equal(review.legacyTitle, "기존 작업물명 유지");
  assert.equal(review.localOnly, true);
  assert.equal(await readFile(recordPath, "utf8"), before);
  assert.doesNotMatch(JSON.stringify(review), /artifactKey|relativePath|sourceHash|sourcePath|workId|buildId|manifest|[A-Z]:\\/);
  const page = await request(fixture.server.url, "/mockups", { headers: authenticatedHeaders(fixture.cookie) });
  assert.match(page.body.toString("utf8"), /메인 제목 · 작업물 종류/);
  assert.match(page.body.toString("utf8"), /보조 제목 · 브랜드명\(선택\)/);
  assert.match(page.body.toString("utf8"), /이 제목으로 로컬 확정/);
  assert.match(page.body.toString("utf8"), /id="mockup-title-discard"[^>]*>제목 편집 되돌리기/);
  assert.match(page.body.toString("utf8"), /id="mockup-render-reason"[^>]*role="status"/);
});

test("title mutations require CSRF, exact allowed keys and checked final image hash", async (t) => {
  const fixture = await titleBrowserFixture(t);
  const review = await fixture.getTitle();
  const body = { expectedRevision: null, expectedBaseFingerprint: review.baseFingerprint, title: { main: "행사 제안서", sub: "", showSub: false, style: "bold" } };
  const noCsrf = await fixture.postTitle("save", body, authenticatedHeaders(fixture.cookie, {
    Origin: new URL(fixture.server.url).origin, "Content-Type": "application/json",
  }));
  assert.equal(noCsrf.status, 403);
  for (const malformed of [
    { ...body, publish: true },
    { ...body, title: { ...body.title, html: "<script>secret()</script>" } },
    { ...body, expectedBaseFingerprint: "invalid" },
    { ...body, expectedRevision: -1 },
  ]) {
    const response = await fixture.postTitle("save", malformed);
    assert.equal(response.status, 400);
    assert.doesNotMatch(response.body.toString("utf8"), /script|secret|sourcePath|artifactKey|at /);
  }
  const saved = await fixture.postTitle("save", body);
  assert.equal(saved.status, 200);
  const current = JSON.parse(saved.body.toString("utf8")).review;
  const noConfirm = await fixture.postTitle("confirm", {
    expectedRevision: current.revision, expectedBaseFingerprint: current.baseFingerprint,
    expectedFinalHash: "a".repeat(64), visualConfirmed: false,
  });
  assert.equal(noConfirm.status, 400);
  const conflict = await fixture.postTitle("save", body);
  assert.equal(conflict.status, 409);
  assert.match(conflict.body.toString("utf8"), /입력 문구는 유지/);
  const wide = await fixture.postTitle("save", { ...body, expectedRevision: current.revision, title: { ...body.title, main: "W".repeat(40) } });
  assert.equal(wide.status, 400);
  assert.match(wide.body.toString("utf8"), /짧게 줄여/);
  const emoji = await fixture.postTitle("save", { ...body, expectedRevision: current.revision, title: { ...body.title, main: "제안서😀" } });
  assert.equal(emoji.status, 400);
  assert.match(emoji.body.toString("utf8"), /특수문자/);
});

test("title-only HTTP flow preserves legacy assignments, confirms explicitly, and serves exact hash only", async (t) => {
  const fixture = await titleBrowserFixture(t);
  const beforeLegacy = (await getMockupReview(fixture)).review;
  let review = await fixture.getTitle();
  const advance = async (action, extra) => {
    const response = await fixture.postTitle(action, {
      expectedRevision: review.revision, expectedBaseFingerprint: review.baseFingerprint, ...extra,
    });
    assert.equal(response.status, 200, response.body.toString("utf8"));
    review = JSON.parse(response.body.toString("utf8")).review;
  };
  await advance("save", { title: { main: "행사 제안서", sub: "합성 브랜드", showSub: true, style: "bold" } });
  const premature = await fixture.postTitle("render", {
    expectedRevision: review.revision, expectedBaseFingerprint: review.baseFingerprint, scale: 1,
  });
  assert.equal(premature.status, 409);
  await advance("render", { scale: 0.5 });
  await advance("render", { scale: 1 });
  assert.equal(review.active, null);
  assert.ok(review.draft);
  assert.ok(review.final);
  const imagePath = `/mockup-title-image/final/${review.final.sha256}`;
  const bytes = await request(fixture.server.url, imagePath, { headers: authenticatedHeaders(fixture.cookie) });
  assert.equal(bytes.status, 200);
  assert.equal(bytes.headers["content-type"], "image/png");
  assertSecurityHeaders(bytes);
  assert.equal(createHash("sha256").update(bytes.body).digest("hex"), review.final.sha256);
  const wrongHash = await request(fixture.server.url, `/mockup-title-image/final/${"0".repeat(64)}`, { headers: authenticatedHeaders(fixture.cookie) });
  assert.notEqual(wrongHash.status, 200);
  const noCookieImage = await request(fixture.server.url, imagePath);
  assert.equal(noCookieImage.status, 401);
  await advance("confirm", { expectedFinalHash: review.final.sha256, visualConfirmed: true });
  assert.equal(review.active.sha256, review.final.sha256);
  const active = await request(fixture.server.url, `/mockup-title-image/active/${review.active.sha256}`, { headers: authenticatedHeaders(fixture.cookie) });
  assert.equal(active.status, 200);
  assert.deepEqual((await getMockupReview(fixture)).review, beforeLegacy);
  assert.doesNotMatch(JSON.stringify(review), /artifactKey|relativePath|sourcePath|sourceHash|workId|buildId|manifest/);
});

test("title review distinguishes actual assignment and redaction holds without exposing slot details", async (t) => {
  const f = await titleBrowserFixture(t);
  const initial = await getMockupReview(f);
  const headers = mutationHeaders(f.server, f.cookie, initial.csrfToken);
  const boards = initial.review.boards.map((board) => ({ templateId: board.templateId,
    slots: board.slots.map(({ slotId, sourceSlideNumber }) => ({ slotId, sourceSlideNumber })) }));
  boards[0].slots[0].sourceSlideNumber = null;
  const saved = await request(f.server.url, "/api/mockups/save", { method: "POST", headers,
    body: JSON.stringify({ expectedRevision: initial.review.revision, title: initial.review.title, boards }) });
  assert.equal(saved.status, 200, saved.body.toString("utf8"));
  let review = await f.getTitle();
  assert.deepEqual(review.holds, [{ kind: "EMPTY_SLOT", message: "비어 있는 슬롯에 장표를 배정하고 배정표를 저장해 주세요." }]);
  assert.doesNotMatch(JSON.stringify(review.holds), /artifact|path|slotId|:[0-9]|[A-Z]:\\/);

  boards[0].slots[0].sourceSlideNumber = initial.review.boards[0].slots[0].sourceSlideNumber;
  const restored = await request(f.server.url, "/api/mockups/save", { method: "POST", headers,
    body: JSON.stringify({ expectedRevision: JSON.parse(saved.body.toString("utf8")).review.revision,
      title: initial.review.title, boards }) });
  assert.equal(restored.status, 200, restored.body.toString("utf8"));
  const slide = await request(f.server.url, "/api/redaction/1", { headers: authenticatedHeaders(f.cookie) });
  const state = JSON.parse(slide.body.toString("utf8")).state;
  const edited = await request(f.server.url, "/api/redaction/1/save", { method: "POST", headers,
    body: JSON.stringify({ expectedRevision: state.revision, regions: state.regions, exceptions: [],
      review: { reviewer: "합성 검토", originalInspected: true, layoutAcceptable: true } }) });
  assert.equal(edited.status, 200, edited.body.toString("utf8"));
  review = await f.getTitle();
  assert.ok(review.holds.some((hold) => hold.kind === "SLIDE_NOT_APPROVED" && /가림본.*승인/.test(hold.message)));
  assert.ok(review.holds.every((hold) => Object.keys(hold).sort().join() === "kind,message"));
});

test("discard title HTTP action validates CSRF, exact keys and revision, then clears editing state", async (t) => {
  const f = await titleBrowserFixture(t);
  let review = await f.getTitle();
  const saved = await f.postTitle("save", { expectedRevision: review.revision,
    expectedBaseFingerprint: review.baseFingerprint, title: { main: "행사 제안서", sub: "", showSub: false, style: "bold" } });
  assert.equal(saved.status, 200);
  review = JSON.parse(saved.body.toString("utf8")).review;
  const noCsrf = await f.postTitle("discard", { expectedRevision: review.revision }, authenticatedHeaders(f.cookie, {
    Origin: new URL(f.server.url).origin, "Content-Type": "application/json",
  }));
  assert.equal(noCsrf.status, 403);
  for (const body of [{ expectedRevision: review.revision, deleteActive: true }, {}, { expectedRevision: -1 }]) {
    assert.equal((await f.postTitle("discard", body)).status, 400);
  }
  assert.equal((await f.postTitle("discard", { expectedRevision: review.revision + 1 })).status, 409);
  assert.equal((await f.getTitle()).revision, review.revision);
  const discarded = await f.postTitle("discard", { expectedRevision: review.revision });
  assert.equal(discarded.status, 200, discarded.body.toString("utf8"));
  const clean = JSON.parse(discarded.body.toString("utf8")).review;
  assert.equal(clean.revision, null);
  assert.equal(clean.active, null);
  assert.equal(clean.title.main, "");
  assert.deepEqual(await f.getTitle(), clean);
});

test("discard cleanup failure returns a factual safe notice after committing the cleared title state", async (t) => {
  const f = await titleBrowserFixture(t);
  const initial = await f.getTitle();
  const saved = await f.postTitle("save", { expectedRevision: initial.revision,
    expectedBaseFingerprint: initial.baseFingerprint, title: { main: "행사 제안서", sub: "", showSub: false, style: "bold" } });
  assert.equal(saved.status, 200);
  const review = JSON.parse(saved.body.toString("utf8")).review;
  const store = await openPreparationWorkStore({ root: f.root });
  const orphanKey = `mockup-title:${randomUUID()}:image`;
  let orphanPath;
  try {
    const build = await store.readBuild(f.buildId);
    const relativePath = "mockups/unused-private-image.png";
    orphanPath = await store.prepareArtifactPath(f.buildId, relativePath);
    await writeFile(orphanPath, "unused");
    await store.recordArtifact({ buildId: f.buildId, expectedRevision: build.revision, key: orphanKey, relativePath });
  } finally { await store.release(); }
  // A directory in place of an unused sidecar makes unlink fail on every OS,
  // without preventing the valid title state from being read or discarded.
  await unlink(orphanPath);
  await mkdir(orphanPath);

  const response = await f.postTitle("discard", { expectedRevision: review.revision });
  assert.equal(response.status, 500);
  assertSecurityHeaders(response);
  assert.deepEqual(JSON.parse(response.body.toString("utf8")), {
    error: "제목 편집 되돌리기는 끝났지만, 쓰지 않는 로컬 파일 하나를 치우지 못했습니다. 최신 상태를 다시 확인해 주세요.",
  });
  assert.doesNotMatch(response.body.toString("utf8"), /ARTIFACT_|unused-private|artifactKey|relativePath|[A-Z]:\\|at /);
  const clean = await f.getTitle();
  assert.equal(clean.revision, null);
  assert.deepEqual(clean.title, { main: "", sub: "", showSub: false, style: "bold" });
  const committed = JSON.parse(await readFile(path.join(f.root, "builds", f.buildId, "record.json"), "utf8"));
  assert.equal(committed.artifacts["mockup-title-edit-state"], undefined);
  assert.equal(committed.artifacts[orphanKey], undefined);
});

test("production HTTP preserves fixed failure codes, masks other errors and accepts titleless output after discard", async (t) => {
  const sessionId = "11111111-1111-4111-8111-111111111111";
  let stageError = new Error("unexpected private C:\\customer\\source.pptx");
  const f = await titleBrowserFixture(t, { productionBridge: { sessionId,
    workItemId: "22222222-2222-4222-8222-222222222222", stage: async () => { throw stageError; } } });
  const auth = authenticatedHeaders(f.cookie);
  const preview = () => request(f.server.url, "/api/production/preview", { headers: auth });
  const initial = await getMockupReview(f);
  const headers = mutationHeaders(f.server, f.cookie, initial.csrfToken);
  const incomplete = await preview();
  assert.equal(incomplete.status, 409);
  assert.deepEqual(JSON.parse(incomplete.body.toString("utf8")), { error: "PRODUCTION_SNAPSHOT_INCOMPLETE" });
  let title = await f.getTitle();
  const saved = await f.postTitle("save", { expectedRevision: title.revision, expectedBaseFingerprint: title.baseFingerprint,
    title: { main: "행사 제안서", sub: "", showSub: false, style: "bold" } });
  title = JSON.parse(saved.body.toString("utf8")).review;
  assert.deepEqual(JSON.parse((await preview()).body.toString("utf8")), { error: "PRODUCTION_SNAPSHOT_TITLE_CONFIRMATION_REQUIRED" });
  assert.equal((await f.postTitle("discard", { expectedRevision: title.revision })).status, 200);
  let revision = initial.review.revision;
  for (const scale of [0.5, 1]) {
    const rendered = await request(f.server.url, "/api/mockups/render", { method: "POST", headers,
      body: JSON.stringify({ expectedRevision: revision, scale }) });
    assert.equal(rendered.status, 200, rendered.body.toString("utf8"));
    revision = JSON.parse(rendered.body.toString("utf8")).review.revision;
  }
  const ready = await preview();
  assert.equal(ready.status, 200, ready.body.toString("utf8"));
  const { snapshotHash, descriptor } = JSON.parse(ready.body.toString("utf8"));
  assert.equal(descriptor.boards.length, 5);
  assert.equal(descriptor.thumbnail.titleSpec, null);
  const stage = () => request(f.server.url, "/api/production/stage", { method: "POST", headers,
    body: JSON.stringify({ expectedSnapshotHash: snapshotHash, outputInspected: true }) });
  for (const code of ["MOCKUP_TITLE_STALE", "PRODUCTION_SNAPSHOT_TITLE_STALE", "PRODUCTION_SNAPSHOT_REDACTION_STALE", "IMAGE_SET_REVISION_CONFLICT"]) {
    stageError = new Error(`${code}: C:\\customer\\source.pptx private content`);
    const response = await stage();
    assert.equal(response.status, 409);
    assert.deepEqual(JSON.parse(response.body.toString("utf8")), { error: code });
  }
  for (const unsafe of ["private C:\\customer\\source.pptx", "MOCKUP_bad C:\\customer\\source.pptx", "PRODUCTION_FAILURE secret source.pptx"]) {
    stageError = new Error(unsafe);
    const response = await stage();
    assert.equal(response.status, 500);
    assert.match(JSON.parse(response.body.toString("utf8")).error, /관리자 검토용 전송을 완료하지 못했습니다/);
    assert.doesNotMatch(response.body.toString("utf8"), /private|customer|pptx|secret|MOCKUP_bad/);
  }
  // An unrelated ledger read failure on preview gets the existing safe fallback.
  await writeFile(path.join(f.root, "builds", f.buildId, "record.json"), "{}");
  const failed = await preview();
  assert.equal(failed.status, 409);
  assert.deepEqual(JSON.parse(failed.body.toString("utf8")), {
    error: "현재 확정된 최종 5장을 준비하지 못했습니다. 장표·가림·제목 확정을 다시 확인해 주세요.",
  });
});
