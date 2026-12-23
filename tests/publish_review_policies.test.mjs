import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,next){return next(c.parentURL?.includes('/publish-review/')&&s.startsWith('.') && !s.endsWith('.ts')?s+'.ts':s,c);}});
const binding=await import('../src/views/srvf/workbench/publish-review/policy-binding.ts');
const state=await import('../src/views/srvf/workbench/publish-review/state.ts');
const {verifyRegistrationForms}=await import('../src/views/srvf/workbench/publish-review/registration-form.ts');
const data=()=>JSON.parse(readFileSync(new URL('./fixtures/publish-review-v5.synthetic.json',import.meta.url)));
test('source-shaped V5 non-null policies support approval without catalog permissions',()=>{
  const {review,policies}=data();const coverage=binding.bindReferencedPolicies(review,policies);
  assert.deepEqual(state.projectReview(review,coverage).issues,[]);
  assert(state.canDecide(review,'reviewer',['activity-review.read.request','activity.publish.record'],'approve',coverage));
  assert.equal(coverage.versions.length,2);
  assert(coverage.versions.every(v=>v.uses.some(s=>s.includes('申请内容'))&&v.uses.some(s=>s.includes('变更前'))));
});
function activityContributionOnly() {
  const fixture = data();
  const { review, policies } = fixture;
  review.snapshot.timePolicySelectionExplicit = false;
  review.snapshot.contributionPolicySelectionExplicit = true;
  policies.timePolicies = [];
  for (const side of [review.snapshot.base, review.snapshot]) {
    side.timePolicyPointers = null;
    const policy = side.contributionPolicyPointers;
    const root = Object.values(policy.selection.items).find(item => item.scope.layerCode === 'activity');
    root.selection = { mode: 'explicit', pointer: structuredClone(policy.resolved[0].pointer) };
    for (const row of policy.resolved) row.sourceLayerCode = 'activity';
  }
  return fixture;
}
test('V9 single-session single-position initial review admits the verified activity-only contribution choice', () => {
  const { review, policies } = activityContributionOnly();
  const allowed = ['activity-review.read.request', 'activity.publish.record'];
  const coverage = binding.bindReferencedPolicies(review, policies);
  assert.deepEqual(state.projectReview(review, coverage).issues, []);
  assert(state.canDecide(review, 'reviewer', allowed, 'approve', coverage));
  assert(!state.canDecide(review, review.submittedByUserId, allowed, 'approve', coverage));
  assert(!state.canDecide(review, 'reviewer', ['activity-review.read.request'], 'approve', coverage));
  assert(!state.canDecide(review, 'reviewer', allowed, 'approve'));
  assert(!state.canDecide(review, 'reviewer', allowed, 'approve', structuredClone(coverage)));
});
test('activity-only approval remains bound to the complete initial snapshot and its single activity root', () => {
  const allowed = ['activity-review.read.request', 'activity.publish.record'];
  const assertBlocked = change => {
    const { review, policies } = activityContributionOnly();
    change(review, policies);
    let coverage;
    try {
      coverage = binding.bindReferencedPolicies(review, policies);
    } catch (error) {
      assert(error instanceof Error);
      return;
    }
    assert(!state.canDecide(review, 'reviewer', allowed, 'approve', coverage));
  };
  assertBlocked(review => { review.requestType = 'change'; });
  assertBlocked(review => { review.snapshot.timePolicySelectionExplicit = true; });
  assertBlocked(review => { review.snapshot.contributionPolicySelectionExplicit = false; });
  assertBlocked(review => { delete review.snapshot.base.timePolicyPointers; });
  assertBlocked(review => { review.snapshot.base.contributionPolicyPointers = null; });
  assertBlocked(review => { review.snapshot.sessions.push(structuredClone(review.snapshot.sessions[0])); });
  assertBlocked(review => { review.snapshot.sessions[0].positions[0].cancelled = true; });
  assertBlocked(review => { review.audienceTagCodes = ['restricted']; });
  assertBlocked(review => { review.snapshot.contributionPolicyPointers.resolved[0].sourceLayerCode = 'position'; });
  assertBlocked((review, policies) => { policies.contributionPolicies[0].definitionHash = 'e'.repeat(64); });
});
test('binding rejects another review/activity/hash/schema and incomplete or unrelated versions',()=>{
  for(const mutate of [p=>p.reviewId='other-review',p=>p.activityId='other-activity',p=>p.snapshotHash='c'.repeat(64),p=>p.snapshotSchemaVersion=8,
    p=>p.timePolicies=[],p=>p.contributionPolicies=[],p=>p.timePolicies.push({...p.timePolicies[0],versionId:'unrelated'}),
    p=>p.timePolicies.push(p.timePolicies[0]),p=>p.timePolicies[0].definitionHash='d'.repeat(64),p=>p.contributionPolicies[0].evaluatorVersion=2,
    p=>p.timePolicies[0].effectiveUntil='2090-01-01T00:00:00.000Z',p=>delete p.contributionPolicies[0].definition.roleRules]){
    const {review,policies}=data();mutate(policies);assert.throws(()=>binding.bindReferencedPolicies(review,policies));
  }
});
test('every explicit and resolved base/target reference must have a definition, including overridden references',()=>{
  const {review,policies}=data();const item=Object.values(review.snapshot.base.timePolicyPointers.selection.items).find(x=>x.selection.mode==='explicit');
  item.selection.pointer={...item.selection.pointer,versionId:'overridden-version',definitionHash:'f'.repeat(64)};
  assert.throws(()=>binding.bindReferencedPolicies(review,policies));
});
test('default-only scope rejects overrides, multiple sessions and change after binding complete facts',()=>{
  for(const mutate of [r=>r.requestType='change',r=>r.snapshot.sessions.push(structuredClone(r.snapshot.sessions[0])),
    r=>r.snapshot.activity.allocationModeCode='lottery']){
    const {review,policies}=data();mutate(review);
    let coverage;try{coverage=binding.bindReferencedPolicies(review,policies);}catch(error){assert(error instanceof Error);continue;}
    assert(!state.canDecide(review,'reviewer',['activity-review.read.request','activity.publish.record'],'approve',coverage));
  }
});
test('V9 with missing mandatory policy envelopes is not a policy-free approval shortcut',()=>{
  const {review}=data();for(const target of [review.snapshot,review.snapshot.base]){target.timePolicyPointers=null;target.contributionPolicyPointers=null;}
  assert(!state.canDecide(review,'reviewer',['activity-review.read.request','activity.publish.record'],'approve'));
});
test('coverage cannot be forged or carried into a changed snapshot with the same claimed hash',()=>{
  const {review,policies}=data(),coverage=binding.bindReferencedPolicies(review,policies);
  assert(!state.canDecide(review,'reviewer',['activity-review.read.request','activity.publish.record'],'approve',JSON.parse(JSON.stringify(coverage))));
  review.snapshot.activity.title='not the displayed proposal';
  assert(!state.canDecide(review,'reviewer',['activity-review.read.request','activity.publish.record'],'approve',coverage));
});
test('definitions/versions remain immutable; changed display facts require another confirmation',()=>{
  const {review,policies}=data(),coverage=binding.bindReferencedPolicies(review,policies);
  assert(Object.isFrozen(coverage.versions[0].definition));
  const changed=structuredClone(policies);changed.contributionPolicies[0].definition.defaultResult.recognizedPoints='9.00';
  const later=binding.bindReferencedPolicies(review,changed);
  assert.notEqual(binding.policyToken(coverage),binding.policyToken(later));
});
test('exact referenced-policy contract source bytes are retained separately from mocks/live evidence',()=>{
  const bytes=readFileSync(new URL('./fixtures/referenced-policies-contract.txt',import.meta.url));
  assert.equal(bytes.length,8678);assert.equal(createHash('sha256').update(bytes).digest('hex'),'0bf652c3bcf64644b661edc5ce93315777c7b1a43c79b1699a0a64c452b85f64');
});

const attachmentField = {
  label: '合成报名附件', options: null, helpText: null, maxValue: null,
  minValue: null, required: true, typeCode: 'file', fieldCode: 'qa_proof',
  maxLength: null, minLength: null, sortOrder: 0, exportable: false,
  maxSelections: null, visibilityCode: 'self_only'
};
const attachmentForm = {
  definition: { fields: [attachmentField] },
  schemaHash: '5e0122ac4ee1b8fa7e8afa146f695bbcd75ef583014a8399300043cc1159d0c5'
};
const approver = ['activity-review.read.request', 'activity.publish.record'];

function withForms(form = attachmentForm) {
  const { review, policies } = data();
  review.snapshot.registrationForm = structuredClone(form);
  review.snapshot.base.registrationForm = structuredClone(form);
  return { review, policies };
}

function definitionHash(definition) {
  const json = JSON.stringify(definition, (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
      : value);
  return createHash('sha256').update(json, 'utf8').digest('hex');
}

test('审核页准确展示三档活动可见范围，未知代码不能误读成全队', async () => {
  const {frozenActivityVisibility}=await import('../src/views/srvf/workbench/publish-review/snapshot.ts');
  assert.equal(frozenActivityVisibility(undefined),undefined);
  assert.equal(frozenActivityVisibility({}),undefined);
  for (const [code,label] of [[null,'全队可见'],['internal','全队可见'],['department','仅本部门可见'],['invitation','仅受邀人可见'],['unknown',null]]) {
    const {review,policies} = withForms();
    for (const side of [review.snapshot,review.snapshot.base]) {
      side.activity.visibilityCode=code;
      side.contentVisibilitySummary.visibilityCode=code;
    }
    assert.equal(frozenActivityVisibility(review.snapshot.activity.visibilityCode),label ?? undefined);
    await verifyRegistrationForms(review.snapshot);
    const coverage = binding.bindReferencedPolicies(review,policies);
    const {sections,issues}=state.projectReview(review,coverage);
    if (label===null) {
      assert(issues.some(v=>v.includes('无法识别活动可见范围')));
      assert(!state.canDecide(review,'reviewer',approver,'approve',coverage));
      continue;
    }
    assert.deepEqual(issues,[]);
    const activity=sections.find(f=>f.label==='活动安排');
    assert.equal(activity.children.find(f=>f.label==='活动可见范围').value,label);
  }
});

test('V9 renders the full frozen attachment requirement on both sides before allowing independent approval', async () => {
  const { review, policies } = withForms();
  const coverage = binding.bindReferencedPolicies(review, policies);
  assert(!state.canDecide(review, 'reviewer', approver, 'approve', coverage));
  await verifyRegistrationForms(review.snapshot);
  const { sections, issues } = state.projectReview(review, coverage);
  assert.deepEqual(issues, []);
  const target = sections.find(fact => fact.label === '报名表单');
  const base = sections.find(fact => fact.label.includes('提交申请时的原安排'))
    .children.find(fact => fact.label === '报名表单');
  assert.deepEqual(base, target);
  const fields = target.children.find(fact => fact.label === '报名填写项').children;
  assert.equal(fields.length, 1);
  assert.equal(fields[0].children.find(fact=>fact.label==="填报项编号").technical,true);
  assert.equal(target.children.find(fact=>fact.label==="报名表内容摘要").technical,true);
  assert.deepEqual(Object.fromEntries(fields[0].children.map(({label, value}) => [label, value])), {
    填报项编号: 'qa_proof', 填报项名称: '合成报名附件', 填写方式: '文件附件',
    填写说明: '未设置', 必填: '是', 答案可见范围: '仅本人', 可导出: '否',
    排序: '0', 最小值: '未设置', 最大值: '未设置', 最短长度: '未设置', 最长长度: '未设置',
    最多可选项数: '未设置', 选项: '未设置'
  });
  assert.equal(target.children.find(fact => fact.label === '报名表内容摘要').value,
    attachmentForm.schemaHash);
  assert(state.canDecide(review, 'reviewer', approver, 'approve', coverage));
  assert(!state.canDecide(review, review.submittedByUserId, approver, 'approve', coverage));
  assert(!state.canDecide(review, 'reviewer', [approver[0]], 'approve', coverage));
  assert(!state.canDecide(review, 'reviewer', approver, 'approve'));
});

test('V9 distinguishes null from a missing form and renders different base and target values', async () => {
  const { review, policies } = withForms(null);
  const coverage = binding.bindReferencedPolicies(review, policies);
  const projection = state.projectReview(review, coverage);
  assert.deepEqual(projection.issues, []);
  assert.equal(projection.sections.find(fact => fact.label === '报名表单').value, '未设置');
  review.snapshot.registrationForm = structuredClone(attachmentForm);
  await verifyRegistrationForms(review.snapshot);
  const different = state.projectReview(review, binding.bindReferencedPolicies(review, policies));
  assert.deepEqual(different.issues, []);
  const base = different.sections.find(fact => fact.label.includes('提交申请时的原安排'));
  assert.equal(base.children.find(fact => fact.label === '报名表单').value, '未设置');
  assert(different.sections.find(fact => fact.label === '报名表单').children.length);
});

test('V9 keeps either side fail-closed on unknown or malformed form contracts', async () => {
  const bad = [
    target => delete target.registrationForm,
    target => { target.registrationForm = []; },
    target => { target.registrationForm.schemaHash = 'not-a-hash'; },
    target => { target.registrationForm.extra = true; },
    target => { target.registrationForm.definition.extra = true; },
    target => { target.registrationForm.definition.fields = []; },
    target => target.registrationForm.definition.fields.push(structuredClone(attachmentField)),
    ...[
      field => { field.extra = true; },
      field => { field.typeCode = 'unknown_file'; },
      field => { field.visibilityCode = 'public'; },
      field => { field.required = 'true'; },
      field => { field.sortOrder = -1; },
      field => { field.options = []; },
      field => { field.maxLength = 1; },
      field => { field.governance = { purposeCode: 'unknown' }; },
      field => { field.typeCode = 'single_choice'; field.options = [{ value: 'a', label: '甲', extra: true }]; },
      field => { field.typeCode = 'number'; field.minValue = '999999999999.999999'; field.maxValue = '999999999999.999998'; },
      field => { delete field.exportable; }
    ].map(mutate => target => mutate(target.registrationForm.definition.fields[0]))
  ];
  for (const side of ['base', 'target']) {
    for (const mutate of bad) {
      const { review, policies } = withForms();
      const target = side === 'base' ? review.snapshot.base : review.snapshot;
      mutate(target);
      const form = target.registrationForm;
      if (/^[0-9a-f]{64}$/.test(form?.schemaHash))
        form.schemaHash = definitionHash(form.definition);
      await verifyRegistrationForms(review.snapshot);
      const coverage = binding.bindReferencedPolicies(review, policies);
      const path = side === 'base' ? '冻结申请.base.registrationForm' : '冻结申请.registrationForm';
      assert(state.projectReview(review, coverage).issues.some(issue => issue.startsWith(path)));
      assert(!state.canDecide(review, 'reviewer', approver, 'approve', coverage));
      assert(state.canDecide(review, 'reviewer', [...approver, 'activity-review.return.request'], 'return', coverage));
    }
  }
});

test('V9 binds both definitions to their own hashes and preserves independent return', async () => {
  for (const side of ['base', 'target']) {
    const {review, policies} = withForms();
    const form = (side === 'base' ? review.snapshot.base : review.snapshot).registrationForm;
    await verifyRegistrationForms(review.snapshot);
    const canApprove = () => state.canDecide(review, 'reviewer', approver, 'approve',
      binding.bindReferencedPolicies(review, policies));
    assert(canApprove());
    form.definition.fields[0].required = false;
    assert(!canApprove(), 'previous proof must not cover mutated content');
    await verifyRegistrationForms(review.snapshot);
    const coverage = binding.bindReferencedPolicies(review, policies);
    const path = side === 'base' ? '冻结申请.base.registrationForm' : '冻结申请.registrationForm';
    assert(state.projectReview(review, coverage).issues.some(issue => issue.startsWith(path)));
    assert(!canApprove());
    assert(state.canDecide(review, 'reviewer', [...approver, 'activity-review.return.request'], 'return', coverage));
    form.schemaHash = '73549e1534fe48052def68e17d1b3ea434e22121b0aa005ccf0677fb4009d21b';
    assert(!canApprove());
    await verifyRegistrationForms(review.snapshot);
    assert(canApprove(), 'valid differing base and target must pass');
  }
});

test('a failed form digest blocks approval but does not prevent return', async ({mock}) => {
  mock.method(globalThis.crypto.subtle, 'digest', async () => {
    throw new Error('digest unavailable');
  });
  const {review, policies} = withForms();
  await verifyRegistrationForms(review.snapshot);
  const coverage = binding.bindReferencedPolicies(review, policies);
  assert(!state.canDecide(review, 'reviewer', approver, 'approve', coverage));
  assert(state.canDecide(review, 'reviewer', [...approver, 'activity-review.return.request'], 'return', coverage));
});

test('V9 covers the closed canonical field types and ordinary governance without dropping constraints', async () => {
  const options = [{value: 'a', label: '甲'}, {value: 'b', label: '乙'}];
  const variants = {
    short_text: {minLength: 0, maxLength: 40},
    long_text: {maxLength: 200},
    number: {minValue: '-0.25', maxValue: '12.345678'},
    date: {},
    single_choice: {options},
    multi_choice: {options, maxSelections: 2},
    file: {},
    confirmation: {}
  };
  const governance = {
    purposeCode: 'activity_specific_note', dataClassCode: 'ordinary',
    retentionPolicyCode: 'activity_lifecycle', maskingPolicyCode: 'none', prefillSourceCode: null
  };
  const fields = Object.entries(variants).map(([typeCode, constraints], sortOrder) => ({
    ...attachmentField, ...constraints, typeCode, fieldCode: typeCode, sortOrder: sortOrder < 2 ? 0 : sortOrder,
    helpText: '合成填写说明', visibilityCode: 'self_and_registration_staff', governance
  }));
  // API sorts long_text before short_text for the shared sortOrder.
  [fields[0], fields[1]] = [fields[1], fields[0]];
  const definition = { fields };
  const { review, policies } = withForms({ definition, schemaHash: definitionHash(definition) });
  review.snapshot.registrationForm.definition.fields.reverse();
  await verifyRegistrationForms(review.snapshot);
  const projection = state.projectReview(review, binding.bindReferencedPolicies(review, policies));
  assert.deepEqual(projection.issues, []);
  assert.deepEqual(
    projection.sections.find(fact => fact.label === '报名表单'),
    projection.sections.find(fact => fact.label.includes('提交申请时的原安排'))
      .children.find(fact => fact.label === '报名表单')
  );
  const rendered = JSON.stringify(projection.sections.find(fact => fact.label === '报名表单'));
  for (const text of ['短文本','长文本','数字','日期','单选','多选','文件附件','确认','普通信息','不隐藏','本人和报名工作人员',...Object.keys(variants), '-0.25', '12.345678', '合成填写说明',
    '活动说明', '在活动存续期间保存', '甲', '乙']) {
    assert(rendered.includes(text), text);
  }
});

test('V9 structural change approves only with complete, unchanged default policies and bound new scopes', () => {
  const {review,policies} = data();
  review.requestType = 'change';
  review.changeDiff = {kind:'proposal-v9',activityFields:[]};
  const s = review.snapshot;
  s.metricSelectionExplicit = s.timePolicySelectionExplicit = s.contributionPolicySelectionExplicit = false;
  const session = s.sessions[0];
  const resolution = s.resolvedConfig.sessions[0];
  const [position] = session.positions;
  const [resolved] = resolution.positions;
  session.positions.push({...position,positionId:null,clientRef:'mobile-new-job',code:'new-job',name:'新岗位'});
  resolution.positions.push({...resolved,positionId:null,code:'new-job'});
  for (const env of [s.timePolicyPointers,s.contributionPolicyPointers]) {
    const prior = env.resolved.find(item => item.scope.layerCode === 'position');
    const scope = {...prior.scope,positionId:'mobile-new-job'};
    env.resolved.push({...prior,scope});
    env.referenceKinds[[scope.layerCode,btoa(scope.sessionId),btoa(scope.positionId)].join(":")] =
      {sessionRefKind:'id',positionRefKind:'clientRef'};
  }

  const actor = 'reviewer';
  const permissions = ['activity-review.read.request','activity.publish.record'];
  const coverage = binding.bindReferencedPolicies(review,policies);
  assert.deepEqual(state.projectReview(review,coverage).issues,[]);
  assert(state.canDecide(review,actor,permissions,'approve',coverage));
  assert(!state.canDecide(review,actor,permissions,'approve'));
  const bad = structuredClone(review);
  bad.snapshot.timePolicyPointers.selectionRevision++;
  const changed = binding.bindReferencedPolicies(bad,policies);
  assert(!state.canDecide(bad,actor,permissions,'approve',changed));
  bad.snapshot.timePolicyPointers.resolved.pop();
  assert.throws(()=>binding.bindReferencedPolicies(bad,policies));
});

test('V9 Markdown-only change can be approved with its unchanged policies fully verified', () => {
  const { review, policies } = data();
  review.requestType = 'change';
  review.changeDiff = { kind: 'proposal-v9', activityFields: ['content'] };
  const snapshot = review.snapshot;
  snapshot.metricSelectionExplicit = false;
  snapshot.timePolicySelectionExplicit = false;
  snapshot.contributionPolicySelectionExplicit = false;
  snapshot.base.activity.content = { format: 'markdown', body: '## 原正文' };
  snapshot.activity.content = { format: 'markdown', body: '## 新正文\n\n- 参与准备' };

  const coverage = binding.bindReferencedPolicies(review, policies);
  assert.deepEqual(state.projectReview(review, coverage).issues, []);
  assert(state.canDecide(review, 'reviewer', approver, 'approve', coverage));
  assert(!state.canDecide(review, 'reviewer', approver, 'approve'));

  const differentPolicy = structuredClone(review);
  differentPolicy.snapshot.timePolicyPointers.selectionRevision++;
  const changedCoverage = binding.bindReferencedPolicies(differentPolicy, policies);
  assert(!state.canDecide(differentPolicy, 'reviewer', approver, 'approve', changedCoverage));

  const extraChange = structuredClone(review);
  extraChange.snapshot.activity.title = '本次并非只改正文';
  extraChange.changeDiff.activityFields.push('title');
  const extraCoverage = binding.bindReferencedPolicies(extraChange, policies);
  assert(!state.canDecide(extraChange, 'reviewer', approver, 'approve', extraCoverage));
});

test('审核摘要严格读取送审等级，不能把提醒、场次或岗位限制说成整场限制', async () => {
  const {reviewGrades}=await import('../src/views/srvf/workbench/publish-review/qualification-rules.ts');
  const { review } = data();
  const { snapshot } = review;
  assert.equal(reviewGrades({}), undefined);
  snapshot.qualificationRuleSets={ruleSets:[]};
  assert.equal(reviewGrades(snapshot),'不限');
  const rules = [{ruleTypeCode:'grade',operator:'in',enforcementCode:'block',sortOrder:0,
    warnScore:null,message:null,codes:Array.from({length:7},(_,i)=>`level-${i+1}`)}];
  const definition = { scope:{sessionId:null,positionId:null},rules };
  const summary=()=>{
    snapshot.qualificationRuleSets.ruleSets=[{...definition,definitionHash:definitionHash(definition)}];
    return reviewGrades(snapshot);
  };
  assert.equal(summary(),'仅正式队员');
  rules[0].codes=['volunteer','reserve'];
  assert.equal(summary(),'志愿者、后备队员');
  rules[0].enforcementCode='warn';
  rules[0].warnScore=0;
  assert.match(summary(),/见下方/);
  rules[0].enforcementCode='block';
  rules[0].warnScore=null;
  definition.scope.sessionId=snapshot.sessions[0].sessionId;
  assert.match(summary(),/见下方/);
});

test('V9 initial review shows the allocation method and frozen qualification conditions', () => {
  for (const method of ['lottery', 'qualification_rank']) {
    const { review, policies } = data();
    for (const side of [review.snapshot.base, review.snapshot]) {
      side.activity.allocationModeCode = method;
      if (method === 'qualification_rank') {
        const session = side.sessions[0];
        const position = session.positions[0];
        const definition = {
          scope: { sessionId: session.sessionId, positionId: position.positionId },
          rules: [{ ruleTypeCode: 'age', enforcementCode: 'warn', operator: 'between',
            minYears: 18, maxYears: 60, message: '优先安排有经验队员', warnScore: 20, sortOrder: 0 }]
        };
        side.qualificationRuleSets.ruleSets = [{ ...definition, definitionHash: definitionHash(definition) }];
        position.qualificationRuleSetId = 'synthetic-position-rule-set';
      }
    }
    const coverage = binding.bindReferencedPolicies(review, policies);
    const projection = state.projectReview(review, coverage);
    assert.deepEqual(projection.issues, []);
    const displayed = JSON.stringify(projection.sections);
    assert(displayed.includes(method === 'lottery' ? '抽签' : '资格排序'));
    if (method === 'qualification_rank') {
      for (const text of ['年龄', '18', '60', '提示', '20', '优先安排有经验队员']) {
        assert(displayed.includes(text), text);
      }
    }
    assert(state.canDecide(review, 'reviewer', approver, 'approve', coverage));
    assert(!state.canDecide(review, review.submittedByUserId, approver, 'approve', coverage));
  }
});

test('V9 published description and Markdown can be approved together without changing policies', () => {
  for (const method of ['first_come', 'lottery']) {
    const { review, policies } = data();
    review.requestType = 'change';
    review.changeDiff = { kind: 'proposal-v9', activityFields: ['content', 'description'] };
    const snapshot = review.snapshot;
    snapshot.metricSelectionExplicit = false;
    snapshot.timePolicySelectionExplicit = false;
    snapshot.contributionPolicySelectionExplicit = false;
    snapshot.base.activity.allocationModeCode = snapshot.activity.allocationModeCode = method;
    snapshot.base.activity.description = '原活动短说明';
    snapshot.activity.description = '新活动短说明';
    snapshot.base.activity.content = { format: 'markdown', body: '## 原正文' };
    snapshot.activity.content = { format: 'markdown', body: '## 新正文' };

    const coverage = binding.bindReferencedPolicies(review, policies);
    const projection = state.projectReview(review, coverage);
    assert.deepEqual(projection.issues, []);
    const changes = projection.sections.find(section => section.label === '本次变更');
    assert.deepEqual(changes.children.map(fact => fact.value), [
      '原活动短说明', '新活动短说明', '## 原正文', '## 新正文'
    ]);
    assert(state.canDecide(review, 'reviewer', approver, 'approve', coverage));

    const hiddenChange = structuredClone(review);
    hiddenChange.snapshot.activity.title = '未声明的标题变更';
    assert(!state.canDecide(hiddenChange, 'reviewer', approver, 'approve',
      binding.bindReferencedPolicies(hiddenChange, policies)));
  }
});

test('V7 and V8 frozen forms show the verified attachment on both sides and reject tampering', async () => {
  for (const version of [7, 8]) {
    const { review } = withForms();
    const snapshot = review.snapshot;
    snapshot.schemaVersion = version;
    const project = () => state.projectReview(review);
    const formIssues = () => project().issues.filter(issue => issue.includes('registrationForm'));
    assert.equal(formIssues().length, 2);
    await verifyRegistrationForms(snapshot);
    assert.deepEqual(formIssues(), []);
    const sections = project().sections;
    const proposal = sections.find(section => section.label === '报名表单');
    const baseline = sections.find(section => section.label.includes('提交申请时的原安排')).children
      .find(section => section.label === '报名表单');
    assert.deepEqual(proposal, baseline);
    assert(JSON.stringify(proposal).includes('文件附件'));
    for (const side of [snapshot, snapshot.base]) {
      side.registrationForm.definition.fields[0].required = false;
      await verifyRegistrationForms(snapshot);
      assert(formIssues().length > 0);
      side.registrationForm.definition.fields[0].required = true;
      await verifyRegistrationForms(snapshot);
      assert.deepEqual(formIssues(), []);
    }
  }
});
