import assert from "node:assert/strict";
import { test } from "node:test";
import {
  starters,
  distinctOptions,
  editableTemplate,
  templateDefinition,
  templateForm,
  templateLabel,
  validateTemplate
} from "../src/views/srvf/activities-domain/activities/templates/model.ts";
import { recoveryStore } from "../src/views/srvf/activities-domain/activities/simple/state.ts";

import { activityVisibilityOptions, activityVisibilityLabel } from "../src/views/srvf/activities-domain/activities/components/participation-settings.ts";

test("新模板默认全队可见，三档活动范围与报名方式分别保存", () => {
  assert.deepEqual(activityVisibilityOptions.map(({value,label}) => [value,label]), [
    ["internal","全队可见"],["department","仅本部门可见"],["invitation","仅受邀人可见"]
  ]);
  assert.equal(activityVisibilityLabel(null),"全队可见");
  assert.equal(activityVisibilityLabel("unsupported"),undefined);
  const defaults=templateForm(starters[0]);
  assert.equal(defaults.visibility,"internal");
  for (const {value} of activityVisibilityOptions) {
    const form={...defaults,visibility:value};
    const definition=templateDefinition(form);
    assert.equal(definition.activity.visibilityCode,value);
    assert.equal(definition.activity.registrationModeCode,defaults.registration);
    assert.deepEqual(editableTemplate(row(form,definition)),form);
  }
});

const options = {
  types: starters.map(({ type: code, name: label }) => ({ code, label })),
  categories: starters.map(({ category: code }) => ({ code, label: code })),
  roles: [{ code: "member", label: "队员" }]
};
function row(form, definition = templateDefinition(form)) {
  return {
    schemaVersion: 3, version: 1,
    name: form.name,
    family: { id: "unique-family-a", name: form.name, categoryCode: form.category },
    activityTypeCode: form.type,
    definition
  };
}
test("每个快捷选项仅预填单场单岗，停用类型和待人工分类不能保存", () => {
  assert.deepEqual(starters.map(s => s.name), ["队伍训练","赛事保障","救援行动","部门轮值"]);
  for (const starter of starters) {
    const form = templateForm(starter);
    assert.equal(validateTemplate(form, options), "");
    assert.match(validateTemplate(form, { ...options, types: [] }), /活动类型/);
    assert.match(validateTemplate(form, { ...options, roles: [] }), /考勤角色/);
    const definition = templateDefinition(form);
    assert.equal(definition.activity.allocationModeCode,"first_come");
    assert.equal(definition.sessions.length,1);
    assert.equal(definition.sessions[0].positions.length,1);
    assert.equal(definition.sessions[0].positions[0].capacity,null);
    assert.deepEqual(editableTemplate(row(form)),form);
  }
  assert.match(validateTemplate({...templateForm(starters[0]),category:"pending_classification"},
    {...options,categories:[{code:"pending_classification"}]}),/分类/);
});
test("模板草稿人数、保险、报名与岗位能无损读回，不能把仅邀请改成仅管理员", () => {
  const form={...templateForm(starters[1]),capacity:18,insurance:true,registration:"invitation_only",visibility:"invitation",duration:85,position:"现场保障",notes:"集合前报到"};
  const definition=templateDefinition(form);
  const {activity,sessions:[session]}=definition;
  assert.deepEqual([activity.capacity,session.capacity,session.positions[0].capacity],[18,18,18]);
  assert.equal(activity.isPublicRegistration,false);
  assert.equal(activity.registrationModeCode,"invitation_only");
  assert.equal(activity.requiresInsurance,true);
  assert.equal(session.endOffsetMinutes,85);
  assert.deepEqual(editableTemplate(row(form,definition)),form);
  for(const invalid of [0,0.5,-2,Infinity])assert.match(validateTemplate({...form,capacity:invalid},options),/名额/);
});
test("简单编辑器不得覆盖含额外业务设置的版本",()=>{
  const form=templateForm(starters[2]);
  for (const change of [
    x=>x.sessions.push(structuredClone(x.sessions[0])),
    x=>x.sessions[0].positions.push(structuredClone(x.sessions[0].positions[0])),
    x=>{x.sessions[0].capacity=15},
    x=>{x.registrationForm={fields:[{fieldCode:"first"}]}},
    x=>{x.activity.allocationModeCode="lottery"},
    x=>{x.metricSelection={metricRequirementCode:"required",metricSetPointer:{id:"existing"}}},
    x=>{x.activity.genderRequirementCode="any"}
  ]) {
    const d=templateDefinition(form);
    change(d);
    assert.equal(editableTemplate(row(form,d)),null);
  }
  for(const schemaVersion of [1,2,4,5])assert.equal(editableTemplate({...row(form),schemaVersion}),null);
});
test("同名活动类型和同名同版的不同模板可以分辨",()=>{
  const duplicated=distinctOptions([{code:"rescue",label:"救援"},{code:"rescue_mission",label:"救援"},{code:"team_training",label:"训练"}]);
  assert.deepEqual(duplicated.map(s=>s.label),["救援（大类）","救援（具体行动）","训练"]);
  assert.equal(duplicated[1].code,"rescue_mission");
  const record=row(templateForm(starters[0]));
  const other={...record,family:{...record.family,id:"unique-family-b"}};
  const rows=[record,other];
  assert.notEqual(templateLabel(record,rows,0),templateLabel(other,rows,0));
  assert.equal(templateLabel(record,rows,0),"第 1 项 · 队伍训练（第 1 版）");
  assert.equal(templateLabel(other,rows,20),"第 22 项 · 队伍训练（第 1 版）");
  const repeated=distinctOptions([{code:"raw_one",label:"训练"},{code:"raw_two",label:"训练"}]);
  assert.deepEqual(repeated.map(s=>s.label),["训练（选项 1）","训练（选项 2）"]);
  assert.deepEqual(repeated.map(s=>s.code),["raw_one","raw_two"]);
});
test("同账号恢复直接创建的原请求，不混用模板命令，不跨账号",()=>{
  const map=new Map();
  const storage={setItem:(k,v)=>map.set(k,v),getItem:k=>map.get(k)??null,removeItem:k=>map.delete(k)};
  const createStore=user=>recoveryStore(storage,storage,"https://test.invalid",user);
  const body={operationKey:"direct-example",activityTypeCode:"team_training",instance:{capacity:15,requiresInsurance:true}};
  createStore("one").putPending({body});
  assert.deepEqual(createStore("one").pending(),{body});
  assert.equal(createStore("two").pending(),null);
  for (const invalid of [{...body,templateVersionId:"conflict"},{operationKey:"empty"}]){
    createStore("one").putPending({body:invalid});
    assert.throws(()=>createStore("one").pending(),/待确认创建记录/);
  }
});
