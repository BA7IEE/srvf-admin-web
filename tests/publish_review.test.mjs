import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
// Production uses the repository's extensionless TS imports; resolve relative TypeScript dependencies for native Node tests.
registerHooks({resolve(specifier, context, nextResolve) {
  return nextResolve(context.parentURL?.includes('/publish-review/') && specifier.startsWith('.') && !specifier.endsWith('.ts') ? specifier+'.ts' : specifier, context);
}});
const state = await import('../src/views/srvf/workbench/publish-review/state.ts');

function record() {
  const value = JSON.parse(readFileSync(new URL('./fixtures/publish-review.synthetic.json', import.meta.url)));
  value.snapshot.base = structuredClone(Object.fromEntries(Object.entries(value.snapshot).filter(([k]) =>
    !['schemaVersion','baseWorkflowRevision','baseSnapshotHash','snapshotHash','metricSelectionExplicit','base'].includes(k))));
  return value;
}
class Memory {
  values = new Map();
  getItem(k) { return this.values.get(k) ?? null; }
  setItem(k, v) { this.values.set(k, v); }
  removeItem(k) { this.values.delete(k); }
}
const permissions = ['activity-review.read.request', 'activity.publish.record', 'activity-review.return.request'];
const pending = () => ({version:2, reviewId:record().id, activityId:record().activityId, requestType:'initial', requestVersion:2,
  action:'return', body:{operationKey:'return-review-intent-0001', reviewNote:'  请修正活动时间  '}});
const store = (m = new Memory(), user='reviewer-a', id=record().id) => state.decisionJournal(m, 'https://synthetic.invalid', user, id);
const receipt = () => ({...record(), status:'returned', reviewedByUserId:'actual-reviewer', reviewedAt:'2099-01-02T00:00:00Z', reviewNote:'请修正活动时间'});

test('审核只显示快照中的承办组织，当前活动组织变化或快照缺字段时不回填', async () => {
  const { frozenOrganizationId, frozenOrganizationName } = await import('../src/views/srvf/workbench/publish-review/snapshot.ts');
  const row = { ...record(), organizationDisplayName: '送审时组织' };
  const id = row.organizationId;
  assert.equal(frozenOrganizationId(row.snapshot), id);
  assert.equal(frozenOrganizationName(row), '送审时组织');
  row.organizationId = 'changed-privately';
  row.organizationDisplayName = '送审后修改的组织';
  assert.equal(frozenOrganizationId(row.snapshot), id);
  assert.equal(frozenOrganizationName(row), undefined);
  for (const bad of [undefined, null, '', '  ', [], { id }]) {
    row.snapshot.activity.organizationId = bad;
    assert.equal(frozenOrganizationId(row.snapshot), '');
    assert.equal(frozenOrganizationName(row), undefined);
  }
});

test('initial V7 full frozen facts can be reviewed without claiming simple provenance', () => {
  const projection = state.projectReview(record());
  assert.deepEqual(projection.issues, []);
  const text = JSON.stringify(projection.sections);
  for (const value of ['冻结的合成培训','合成社区中心','带水','first_come']) assert(text.includes(value));
  assert.doesNotMatch(text, /签到开放|签到截止|签退开放|签退截止/);
  assert(state.canDecide(record(), 'reviewer-a', permissions, 'approve'));
  assert(!state.canDecide(record(), record().submittedByUserId, permissions, 'approve'));
  assert(!state.canDecide(record(), record().submittedByUserId, permissions, 'return'));
});
test('frozen activity Markdown is reviewable and remains distinct from participation notes', () => {
  const r = record();
  r.snapshot.activity.content = { format: 'markdown', body: '# 正文标题' };
  const projection = state.projectReview(r);
  assert.deepEqual(projection.issues, []);
  const text = JSON.stringify(projection.sections);
  assert(text.includes('# 正文标题'));
  assert(text.includes('带水'));
  assert(state.canDecide(r, 'reviewer-a', permissions, 'approve'));
});
test('an already published activity can change Markdown through review with both versions visible', () => {
  const r = record();
  r.requestType = 'change';
  r.changeDiff.activityFields = ['content'];
  const before = '# 原正文\n\n原参与安排';
  const after = '# 新正文\n\n新参与安排';
  r.snapshot.base.activity.content = { format: 'markdown', body: before };
  r.snapshot.activity.content = { format: 'markdown', body: after };

  const projection = state.projectReview(r);
  assert.deepEqual(projection.issues, []);
  assert.deepEqual(projection.sections[0].children, [
    { label: '原详情正文', value: before },
    { label: '申请的新详情正文', value: after }
  ]);
  assert(state.canDecide(r, 'reviewer-a', permissions, 'approve'));
  assert(!state.canDecide(r, r.submittedByUserId, permissions, 'approve'));

  const missingDiff = structuredClone(r);
  missingDiff.changeDiff.activityFields = [];
  assert(!state.canDecide(missingDiff, 'reviewer-a', permissions, 'approve'));
});
test('unchanged Markdown objects do not obscure another valid change', () => {
  const r = record();
  r.requestType = 'change';
  r.changeDiff.activityFields = ['title'];
  r.snapshot.activity.title = '申请的新活动标题';
  r.snapshot.base.activity.content = { format: 'markdown', body: '# 正文' };
  r.snapshot.activity.content = { body: '# 正文', format: 'markdown' };
  assert.deepEqual(state.projectReview(r).issues, []);
  assert(state.canDecide(r, 'reviewer-a', permissions, 'approve'));
});
test('reviews the frozen classification on both sides, rejects unknown or malformed assignments', () => {
  const row = { dimensionCode: 'format', optionCode: 'event_support' };
  const r = record();
  for (const side of [r.snapshot, r.snapshot.base]) side.plannedSemanticAssignments = [row];
  const p = state.projectReview(r);
  assert.deepEqual(p.issues, []);
  assert(JSON.stringify(p.sections).includes('赛事保障'));
  for (const bad of [[{ ...row, hidden: true }], [{ ...row, optionCode: 'future' }], [{ ...row, dimensionCode: 'action' }], [row, row], [null], {}]) {
    for (const side of ['target','base']) {
      const invalid = structuredClone(r);
      (side === 'base' ? invalid.snapshot.base : invalid.snapshot).plannedSemanticAssignments = bad;
      assert(!state.canDecide(invalid, 'reviewer-a', permissions, 'approve'));
    }
  }
});
test('V8 and V9 are not mistaken for a professional/simple provenance flag', () => {
  for (const version of [8,9]) {
    const r=record();r.snapshot.schemaVersion=version;r.snapshot.timePolicySelectionExplicit=false;
    if(version===9) r.snapshot.contributionPolicySelectionExplicit=false;
    r.snapshot.timePolicyPointers={selectionRevision:1};
    if(version===9)r.snapshot.contributionPolicyPointers={selectionRevision:1};
    const issues=state.projectReview(r).issues;
    assert(issues.length);
    assert(!issues.some(x=>x.includes('仅支持 V7')));
    assert(!state.canDecide(r,'reviewer-a',permissions,'approve'));
  }
});
test('source contract is exact evidence, separate from live or synthetic claims', () => {
  const bytes=readFileSync(new URL('./fixtures/publish-review-contract.txt',import.meta.url));
  assert.equal(bytes.length,25781);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),'8807a3453f676e97197f8b49ca6a0c43bc80e3ac4365564ab03e72e84f374e6a');
});
test('unknown, missing and nested professional facts disable approval instead of being omitted', () => {
  for (const mutate of [
    r=>r.snapshot.unseenPolicy={value:1},
    r=>r.snapshot.base.activity.hiddenDefault=true,
    r=>r.snapshot.sessions[0].positions[0].qualificationRuleSetId='rule-hidden',
    r=>delete r.snapshot.sessions[0].checkInOpenAt,
    r=>r.snapshot.activity.content={privatePolicy:true},
    r=>r.snapshot.timePolicyPointers={selection:'unexpanded-policy'},
    r=>r.snapshot.qualificationRuleSets.ruleSets.push({rules:[]}),
    r=>delete r.snapshot.base,
    r=>delete r.snapshot.activity.requiresInsurance,
    r=>r.snapshot.schemaVersion=99
  ]) {
    const r=record(); mutate(r);
    assert(state.projectReview(r).issues.length);
    assert(!state.canDecide(r,'reviewer-a',permissions,'approve'));
    assert(state.canDecide(r,'reviewer-a',permissions,'return'));
  }
});
test('malformed audience/identity fields cannot be treated as unrestricted readable facts', () => {
  for(const mutate of [r=>delete r.audienceTagCodes,r=>r.audienceOrganizationIds={},r=>r.directPublish=null,
    r=>r.submittedByUserId='',r=>r.baseRevision=-1]) {
    const r=record();mutate(r);assert.throws(()=>state.reviewRecord(r,r.id));
  }
});
test('change reviews remain readable but cannot be approved by an initial-only projection', () => {
  const r=record();r.requestType='change';
  assert(state.projectReview(r).issues.length);
  assert(!state.canDecide(r,'reviewer-a',permissions,'approve'));
  assert(state.canDecide(r,'reviewer-a',permissions,'return'));
});
test('read, approve and return permissions are independent; role names grant nothing', () => {
  assert(!state.canDecide(record(),'reviewer-a',['SUPER_ADMIN'],'approve'));
  assert(!state.canDecide(record(),'reviewer-a',[permissions[0]],'approve'));
  assert(state.canDecide(record(),'reviewer-a',[permissions[0],permissions[2]],'return'));
  assert(!state.canDecide({...record(),status:'approved'},'reviewer-a',permissions,'return'));
});
test('decision DTOs contain only real contract fields and preserve original whitespace', () => {
  assert.deepEqual(state.decisionBody('approve','intent-approve-1',''), {operationKey:'intent-approve-1'});
  const body=state.decisionBody('return','intent-return-1','  请修正  ');
  assert.deepEqual(body,{operationKey:'intent-return-1',reviewNote:'  请修正  '});
  assert(Object.isFrozen(body));
  for (const text of ['', '  ', '中'.repeat(501)]) assert.throws(()=>state.decisionBody('return','intent-return-1',text));
  assert.throws(()=>state.decisionBody('approve','short',''));
});
test('confirmation identity binds the frozen review rather than a current title or changeDiff', () => {
  const r=record(), token=state.reviewToken(r);
  r.activityTitle='现在活动已改名';r.changeDiff={activityFields:['title']};
  assert.equal(state.reviewToken(r),token);
  r.snapshot.activity.title='另一个冻结标题';assert.notEqual(state.reviewToken(r),token);
});
test('exact decision survives reload and cloned sessionStorage; GET status never completes it', () => {
  const m=new Memory(), original=pending();store(m).write(original);
  const copy=new Memory();copy.values=new Map(m.values);
  assert.deepEqual(store(copy).read(),original);
  const r=receipt();assert.equal(r.status,'returned');
  assert.deepEqual(store(m).read(),original);
  assert.equal(store(m,'another-account').read(),null);
  assert.equal(store(m,'reviewer-a','another-review').read(),null);
});
test('correlated POST success archives exact input, not server-trimmed note, before clearing', () => {
  const m=new Memory(), journal=store(m), original=pending();journal.write(original);
  journal.complete(original,state.decisionReceipt(receipt(),original));
  assert.equal(journal.read(),null);
  assert.deepEqual(journal.lastReceipt().body,original.body);
  assert.equal(journal.lastReceipt().receipt.reviewedByUserId,'actual-reviewer');
});
test('unrelated/malformed success cannot release a pending intent', () => {
  for(const mutate of [r=>r.id='other-review',r=>r.activityId='other-activity',r=>r.status='approved',r=>r.requestVersion=3,
    r=>r.reviewedByUserId=null,r=>r.reviewedAt=null]) {
    const r=receipt();mutate(r);assert.throws(()=>state.decisionReceipt(r,pending()));
  }
});
test('journal rejects corrupted records, extra fields, or substituted action bodies', () => {
  for(const mutate of [p=>p.body.expectedDraftHash='a'.repeat(64),p=>p.body.reviewNote=' ',p=>p.action='approve',p=>p.reviewId='other-review',p=>p.activityId='',p=>p.requestVersion=0]) {
    const p=pending(); mutate(p);assert.throws(()=>store().write(p));
  }
});
test('pending legacy approvals are recovered without rewriting the previous request', () => {
  const original = { ...pending(), version: 1, action: 'approve',
    body: { operationKey: 'old-approval-0001', requiresInsuranceConfirmed: true } };
  const journal = store();
  journal.write(original);
  assert.deepEqual(journal.read(), original);
});
test('archive failure retains the original request for conservative recovery', () => {
  const m=new Memory(), journal=store(m), original=pending();journal.write(original);
  const write=m.setItem.bind(m);m.setItem=(k,v)=>{if(k.includes(':receipt:'))throw Error('quota');write(k,v);};
  assert.throws(()=>journal.complete(original,state.decisionReceipt(receipt(),original)));
  assert.deepEqual(journal.read().body,original.body);
});
test('a malformed stored success receipt cannot unlock a sent request', () => {
  const p=pending();p.receipt={id:p.reviewId,status:'returned'};
  assert.throws(()=>store().write(p));
  const m=new Memory(), journal=store(m);journal.write(pending());
  assert.throws(()=>journal.complete(pending(),{...state.decisionReceipt(receipt(),pending()),id:'other-review'}));
  assert.equal(journal.read().body.operationKey,pending().body.operationKey);
});
test('distinct server failures remain distinct and never imply cancellation', () => {
  for (const code of [20143,20144,20146,20033,30100,20004]) {
    const m=new Memory(), journal=store(m);journal.write(pending());
    assert.equal(state.decisionFailure({response:{status:409,data:{code,message:'合成失败'}}}).code,code);
    assert.deepEqual(journal.read(),pending());
  }
});

function structuralReview(mixed = false) {
  const r = record();
  r.requestType = 'change';
  const {snapshot: s} = r;
  const baseSession = s.base.sessions[0];
  const baseRules = s.base.resolvedConfig.sessions[0];
  const [session] = s.sessions;
  const [rules] = s.resolvedConfig.sessions;
  session.name = '合成新名称';
  session.positions[0].cancelled = rules.positions[0].cancelled = true;
  session.positions.push({...baseSession.positions[0], positionId:null, clientRef:'new-job', code:'new-job', name:'新增合成岗位'});
  rules.positions.push({...baseRules.positions[0], positionId:null, code:'new-job'});
  const addSession = (id, code, name, statusCode, existing = false) => {
    const target = existing ? s.base : s;
    target.sessions.push({...structuredClone(baseSession), sessionId:id, clientRef:id ? null : code, code, name, statusCode, positions:[]});
    target.resolvedConfig.sessions.push({...structuredClone(baseRules), sessionId:id, code, statusCode, positions:[]});
  };
  addSession('old-session', 'old', '取消合成场次', 'scheduled', true);
  addSession('old-session', 'old', '取消合成场次', 'cancelled');
  addSession(null, 'new', '新增合成场次', 'scheduled');
  if (mixed) {
    s.activity.title = '混合申请标题';
    r.changeDiff.activityFields = ['title'];
  }
  return r;
}

test('不能通过取消全部有效场次的申请，仍允许退回和核对差异', () => {
  const r = record();
  r.requestType = 'change';
  for (const scope of [r.snapshot, r.snapshot.resolvedConfig]) {
    scope.sessions[0].statusCode = 'cancelled';
  }
  const { issues } = state.projectReview(r);
  assert(issues.includes('变更后至少需要保留一个有效场次。请退回修改。'));
  assert(!state.canDecide(r, 'reviewer-a', permissions, 'approve'));
  assert(state.canDecide(r, 'reviewer-a', permissions, 'return'));
});

test('structural-only and mixed proposals show frozen session and position differences and permit independent approval', () => {
  for (const mixed of [false,true]) {
    const r = structuralReview(mixed);
    const {sections,issues} = state.projectReview(r);
    assert.deepEqual(issues, []);
    const summary = JSON.stringify(sections[0]);
    for (const text of ['本次活动','合成新名称','取消岗位','新增岗位','新增合成岗位','新增合成场次','取消合成场次','变更前','变更后'])
      assert(summary.includes(text), text);
    assert.doesNotMatch(summary, /签到开放|签到截止|签退开放|签退截止/);
    assert.equal(summary.includes('混合申请标题'),mixed);
    assert(state.canDecide(r,'reviewer-a',permissions,'approve'));
    assert(!state.canDecide(r,r.submittedByUserId,permissions,'approve'));
    assert(!state.canDecide(r,'reviewer-a',[permissions[0]],'approve'));
  }
});

test('withdrawn or returned structural proposal is terminal; return still requires an independent reviewer and a reason', () => {
  const r = structuralReview();
  assert(state.canDecide(r,'reviewer-a',permissions,'return'));
  assert.throws(() => state.decisionBody('return','structural-return-1',''));
  assert(!state.canDecide(r,r.submittedByUserId,permissions,'return'));
  for (const status of ['returned','withdrawn']) {
    const closed = {...r,status};
    assert.notEqual(state.reviewToken(r),state.reviewToken(closed));
    for (const action of ['approve','return'])
      assert(!state.canDecide(closed,'reviewer-a',permissions,action));
  }
  assert.notEqual(state.reviewToken(r),state.reviewToken({...r,requestVersion:r.requestVersion+1}));
});

test('structural approval fails closed on unrendered fields, lost identities and unrelated changes', () => {
  for (const mutate of [
    s=>s.sessions[0].positions[1].unseen=true,
    s=>s.base.sessions[0].unseen=true,
    s=>s.sessions.pop() && s.sessions.pop(),
    s=>s.resolvedConfig.sessions[0].code='wrong-binding',
    s=>s.sessions[0].positions[0].positionId='different',
    s=>s.activity.registrationNotes='unsupported',
    s=>s.schemaVersion=99
  ]) {
    const r = structuralReview(true);
    mutate(r.snapshot);
    assert(!state.canDecide(r,'reviewer-a',permissions,'approve'));
    assert(state.canDecide(r,'reviewer-a',permissions,'return'));
  }
});
