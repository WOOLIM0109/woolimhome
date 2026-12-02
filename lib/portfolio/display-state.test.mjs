import assert from 'node:assert/strict';
import test from 'node:test';
import {portfolioDisplayState} from './display-state.ts';
import {PORTFOLIO_DRAFT_STALE_MS} from './draft-state.ts';

const NOW = Date.parse('2026-12-02T03:00:00.000Z');
test('real hold reasons have distinct badges and visible missing fonts',()=>{
 assert.deepEqual(portfolioDisplayState({status:'on_hold',review_note:'MISSING_FONTS: PowerPoint cannot find these source fonts: Work Sans SemiBold, Söhne.'}),
   {label:'글꼴 대기',detail:'Work Sans SemiBold, Söhne'});
 assert.equal(portfolioDisplayState({status:'on_hold',review_note:'PC worker retry limit reached (3/3).'}).label,'변환 실패(재시도 한도)');
 assert.equal(portfolioDisplayState({status:'draft_waiting',review_note:'오늘 상한 도달'}).detail,'오늘 상한 도달');
 assert.equal(portfolioDisplayState({status:'published',metadata:{portfolioStage:'design_completed'}}),null);
});

test('confirmed image-only work waits for the admin to start drafting even with an empty or held job queue', () => {
  const item = {status: 'draft_waiting', review_note: '이전 작업의 보류 사유', metadata: {
    portfolioImageSet: {activeSetId: 'confirmed-set'}, portfolioStage: 'draft_failed',
  }};
  for (const portfolio_jobs of [[], [{job_type: 'draft', status: 'on_hold'}], undefined]) {
    for (const generated of [undefined, null]) {
      assert.deepEqual(portfolioDisplayState({...item, portfolio_jobs, metadata: {...item.metadata, generated}}), {
        label: '본문 작성 대기', detail: '이미지가 확정되었습니다. ‘글만 다시 쓰기’를 누르면 본문을 작성합니다.',
      });
    }
  }
  assert.equal(portfolioDisplayState({...item, status: 'published'}), null);
  assert.equal(portfolioDisplayState({...item, status: 'review_required'}).label, '검수 필요');
  assert.equal(portfolioDisplayState({...item, portfolio_jobs: [], metadata: {...item.metadata,
    generated: {bodyHtml: ''},
  }}).label, '본문 다시 만들기 필요');
});

test('a missing body and empty job queue ask for manual recovery instead of waiting', () => {
  const item = {
    status: 'creating',
    metadata: {
      portfolioStage: 'design_completed',
      portfolioAssets: Array.from({length: 5}, (_, index) => ({
        kind: index === 0 ? 'thumbnail' : 'body_image', url: `/mockup-${index}.png`,
      })),
    },
    portfolio_jobs: [],
  };
  assert.deepEqual(portfolioDisplayState(item), {
    label: '본문 다시 만들기 필요',
    detail: '본문을 작성할 작업이 없어 자동으로 이어지지 않습니다. ‘글만 다시 쓰기’ 또는 ‘이미지와 글 전부 다시 만들기’를 눌러 주세요.',
  });
  for (const generated of [{}, {bodyHtml: ''}, {bodyHtml: '   '}]) {
    assert.equal(portfolioDisplayState({...item, metadata: {...item.metadata, generated}}).label, '본문 다시 만들기 필요');
  }
  assert.equal(portfolioDisplayState({...item, status: 'published'}), null);
});

test('existing jobs, saved body, and unknown job data keep their current display', () => {
  const item = {status: 'creating', metadata: {portfolioStage: 'design_completed'}};
  for (const status of ['queued', 'failed', 'draft_waiting', 'completed']) {
    assert.deepEqual(portfolioDisplayState({...item, portfolio_jobs: [{job_type: 'draft', status}]}), {
      label: '본문 작성 대기', detail: '대기열에서 순서대로 작성합니다.',
    });
  }
  assert.equal(portfolioDisplayState(item).label, '본문 작성 대기');
  assert.equal(portfolioDisplayState({...item, portfolio_jobs: [], metadata: {
    ...item.metadata, generated: {bodyHtml: '<p>저장된 본문</p>'},
  }}).label, '본문 작성 대기');
  assert.equal(portfolioDisplayState({...item, portfolio_jobs: [], review_note: 'MISSING_FONTS: fonts: Work Sans.'}).label, '글꼴 대기');
});

test('queued drafts that cron cannot pick ask for manual retry with or without an old body', () => {
  const metadata = {portfolioStage: 'design_completed', portfolioImageSet: {activeSetId: 'current-set'}};
  for (const payload of [undefined, {}, {recoverStoredMockup: false, portfolioImageSetId: 'current-set'},
    {recoverStoredMockup: true, portfolioImageSetId: 'previous-set'}, {recoverStoredMockup: true}]) {
    for (const generated of [undefined, {bodyHtml: '<p>예전 본문</p>'}]) {
      const state = portfolioDisplayState({status: 'draft_waiting', metadata: {...metadata, generated},
        portfolio_jobs: [{job_type: 'draft', status: 'queued', payload}],
      });
      assert.equal(state.label, '본문 다시 만들기 필요');
      assert.match(state.detail, /글만 다시 쓰기/);
      assert.doesNotMatch(state.detail, /순서대로/);
    }
  }
});

test('same-set authorized drafts and legacy queued drafts keep automatic queue display', () => {
  const payload = {recoverStoredMockup: true, portfolioImageSetId: 'current-set'};
  for (const metadata of [{portfolioImageSet: {activeSetId: 'current-set'}}, {}]) {
    assert.deepEqual(portfolioDisplayState({status: 'draft_waiting', metadata,
      portfolio_jobs: [{job_type: 'draft', status: 'queued', payload}],
    }), {label: '본문 작성 대기', detail: '대기열에서 순서대로 작성합니다.'});
  }
});

test('running and checkpointed drafts show progress instead of asking to start again', () => {
  const item = {status: 'draft_waiting', metadata: {portfolioImageSet: {activeSetId: 'current-set'}}};
  const payload = {recoverStoredMockup: true, portfolioImageSetId: 'current-set'};
  assert.equal(portfolioDisplayState({...item,
    portfolio_jobs: [{job_type: 'draft', status: 'running', payload}],
  }).label, '본문 작성 중');
  assert.deepEqual(portfolioDisplayState({...item,
    portfolio_jobs: [{job_type: 'draft', status: 'queued', payload, checkpointed: true,
      updated_at: new Date(NOW - 60_000).toISOString()}],
  }, NOW), {label: '이어서 쓰는 중', detail: '저장된 단계부터 본문 작성을 이어갑니다.'});
  const unauthorizedCheckpoint = portfolioDisplayState({...item,
    portfolio_jobs: [{job_type: 'draft', status: 'queued', payload: {}, checkpointed: true}],
  });
  assert.equal(unauthorizedCheckpoint.label, '본문 다시 만들기 필요');
  for (const status of ['published', 'approved', 'scheduled']) {
    assert.equal(portfolioDisplayState({...item, status,
      portfolio_jobs: [{job_type: 'draft', status: 'running', payload}],
    }), null);
  }
});

test('running continuations show active progress even when their last checkpoint is old', () => {
  const item = {status: 'draft_waiting', metadata: {portfolioImageSet: {activeSetId: 'current-set'}},
    portfolio_jobs: [{job_type: 'draft', status: 'running', checkpointed: true,
      payload: {recoverStoredMockup: true, portfolioImageSetId: 'current-set'},
      updated_at: new Date(NOW - PORTFOLIO_DRAFT_STALE_MS - 1).toISOString()}],
  };
  assert.deepEqual(portfolioDisplayState(item, NOW), {
    label: '이어서 쓰는 중', detail: '저장된 단계부터 본문 작성을 이어갑니다.',
  });
});

test('queued continuations use the worker stale threshold and reveal a broken chain as waiting', () => {
  const item = {status: 'draft_waiting', metadata: {portfolioImageSet: {activeSetId: 'current-set'}}};
  const job = {job_type: 'draft', status: 'queued', checkpointed: true,
    payload: {recoverStoredMockup: true, portfolioImageSetId: 'current-set'},
  };
  const recent = new Date(NOW - PORTFOLIO_DRAFT_STALE_MS + 1).toISOString();
  assert.equal(portfolioDisplayState({...item, portfolio_jobs: [{...job, updated_at: recent}]}, NOW).label, '이어서 쓰는 중');
  for (const updated_at of [new Date(NOW - PORTFOLIO_DRAFT_STALE_MS).toISOString(),
    new Date(NOW - PORTFOLIO_DRAFT_STALE_MS - 1).toISOString(), undefined, null, '', 'invalid',
    new Date(NOW + 60_000).toISOString()]) {
    const state = portfolioDisplayState({...item, portfolio_jobs: [{...job, updated_at}]}, NOW);
    assert.equal(state.label, '이어쓰기 대기');
    assert.match(state.detail, /중간 저장/);
    assert.match(state.detail, /다음 자동 실행.*기다리/);
    assert.doesNotMatch(state.detail, /이어서 쓰는 중/);
  }
});

test('an image-set invalidation explains why a held draft needs manual retry', () => {
  const item = {metadata: {
    portfolioImageSet: {activeSetId: 'new-set'}, generated: {bodyHtml: '<p>예전 본문</p>'},
  }, portfolio_jobs: [{job_type: 'draft', status: 'draft_waiting',
    payload: {recoverStoredMockup: true, portfolioImageSetId: 'old-set'},
    last_error_code: 'PORTFOLIO_IMAGE_SET_CHANGED',
  }]};
  for (const status of ['draft_waiting', 'review_required']) {
    const state = portfolioDisplayState({...item, status});
    assert.equal(state.label, '본문 다시 만들기 필요');
    assert.match(state.detail, /이미지가 새 묶음으로 바뀌어/);
    assert.match(state.detail, /글만 다시 쓰기/);
    assert.doesNotMatch(state.detail, /순서대로/);
  }
});

test('first-time writing failures and stops remain visible after polling ends', () => {
  const item = {status: 'draft_waiting', metadata: {portfolioImageSet: {activeSetId: 'current-set'}},
    review_note: '본문 자동 생성 보류: 실제 실패 사유',
  };
  const payload = {recoverStoredMockup: true, portfolioImageSetId: 'current-set'};
  for (const code of ['PORTFOLIO_DRAFT_ERROR', 'AI_STEP_TIMEOUT', 'PORTFOLIO_DRAFT_CONTINUATION_LIMIT',
    'GEMINI_DISABLED', 'GEMINI_BUDGET_EXCEEDED']) {
    const portfolio_jobs = [{job_type: 'draft', status: 'draft_waiting', payload, last_error_code: code}];
    const state = portfolioDisplayState({...item, portfolio_jobs});
    assert.equal(state.label, code === 'PORTFOLIO_DRAFT_ERROR' ? '본문 작성 실패' : '본문 작성 중단');
    assert.match(state.detail, /실제 실패 사유/);
    assert.match(state.detail, /글만 다시 쓰기/);
    assert.doesNotMatch(state.detail, /이미지가 확정되었습니다|순서대로/);
    const withoutReason = portfolioDisplayState({...item, review_note: null, portfolio_jobs});
    assert.match(withoutReason.detail, new RegExp(code));
    assert.equal(portfolioDisplayState({...item, status: 'published', portfolio_jobs}), null);
  }
});
