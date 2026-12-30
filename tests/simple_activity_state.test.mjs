import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { simpleChangeChildren } from "../src/views/srvf/activities-domain/activities/simple/published-layout.ts";
import {
  canReadAdminDraft, useLegacyDraftEditor, departmentFieldsChanged, departmentEditAllowed, activityFields, activityChanges, canKeepPreviousPlace, sameFields, templateSettings, templateHasOverrides, beijingInput, beijingIso, displayTime, deadlineText, timeProblem, fieldsFromDraft, placeLabel, saveBody,
  matchesTarget, recoveryStore, canEditPrimaryPlace, policyLine, reviewLabel, simpleDraftSaveAccess
} from "../src/views/srvf/activities-domain/activities/simple/state.ts";

const draft = {
  activityId: "activity-fixture", title: "测试活动", organizationId: "organization-fixture",
  startAt: "2026-12-01T01:00:00.123Z", endAt: "2026-12-01T03:00:00.123Z",
  isOnline:false,locationSupplement:null,location: "主地点", draftHash: "a".repeat(64),
  instance: { capacity: 10, registrationDeadline: null, description: null, registrationNotes: "准备水" },
  places: [
    { roleCode: "primary", visibilityCode: "accepted", inline: { name: "主地点", addressText: "主地点",coordinate:{longitude:114.002,latitude:22.56,coordinateSystemCode:"wgs84"}, checkInEligible: false } },
    { roleCode: "meeting", visibilityCode: "staff", inline: { name: "集合", addressText: "集合地址", checkInEligible: true, radiusMeters: 30, coordinate: { longitude: 112, latitude: 23, coordinateSystemCode: "gcj02" }, instruction: "保留说明" } }
  ]
};

const ownDraft = { ...draft, statusCode: "draft", editable: true, review: null };
const creationAccess = {
  canUpdate: false,
  canCreate: true,
  creationOrganizationId: draft.organizationId,
  accountInvalid: false
};

test("本人简单草稿可凭原组织创建权限保存，退回后可改，不能据此办理其他更新", () => {
  assert.equal(simpleDraftSaveAccess(ownDraft, creationAccess), "create");
  const returned = { ...ownDraft, selectedTemplateVersionId: "v5", review: { status: "returned" } };
  assert.equal(simpleDraftSaveAccess(returned, creationAccess), "create");
  assert.equal(saveBody(returned, fieldsFromDraft(returned)).organizationId, draft.organizationId);
  for (const denied of [
    { canCreate: false },
    { creationOrganizationId: undefined },
    { creationOrganizationId: "another" }
  ]) {
    assert.equal(simpleDraftSaveAccess(ownDraft, { ...creationAccess, ...denied }), null);
  }
});

test("原有修改权限不依赖可发起组织，两条路径都尊重只读、待审、非草稿和账号切换", () => {
  const update = { canCreate: false, canUpdate: true, accountInvalid: false };
  assert.equal(simpleDraftSaveAccess(ownDraft, update), "update");
  assert.equal(simpleDraftSaveAccess(ownDraft, { ...creationAccess, canUpdate: true }), "update");
  for (const access of [creationAccess, update]) {
    assert.equal(simpleDraftSaveAccess(ownDraft, { ...access, accountInvalid: true }), null);
    for (const blocked of [
      null,
      { ...ownDraft, editable: false },
      { ...ownDraft, statusCode: "published" },
      { ...ownDraft, review: { status: "pending" } }
    ]) {
      assert.equal(simpleDraftSaveAccess(blocked, access), null);
    }
  }
});

test("活动时间按北京时间跨年，报名审核保留秒，纯日期不换日", () => {
  assert.equal(displayTime("2026-12-31T17:30:00Z"), "2027-01-01 01:30");
  assert.equal(displayTime("2027-01-01T01:30:00+08:00"), "2027-01-01 01:30");
  assert.equal(displayTime("2026-12-31T15:59:59.999Z", "—", "second"), "2026-12-31 23:59:59");
  assert.equal(displayTime("2026-12-31T16:00:00Z"), "2027-01-01 00:00");
  assert.equal(displayTime("2026-12-31"), "2026-12-31");
  assert.equal(displayTime("2027-01-01", "—", "second"), "2027-01-01");
  assert.equal(displayTime(null), "未设置");
  assert.equal(displayTime(undefined, "未签退"), "未签退");
  assert.equal(displayTime("", "未记录"), "未记录");
  assert.equal(displayTime("invalid", "—"), "—");
});

test("Beijing timestamps round-trip independently of machine timezone, retaining milliseconds", () => {
  assert.equal(beijingInput(draft.startAt), "2026-12-01T09:00:00.123");
  assert.equal(beijingIso(beijingInput(draft.startAt)), draft.startAt);
  assert.equal(timeProblem("2026-12-01T23:00:00", "2026-12-02T01:00:00"), "");
  assert.equal(timeProblem("2026-12-01T23:00:00", "2026-12-05T01:00:00", "2026-12-01T23:00:00"), "");
  assert.equal(timeProblem("2026-12-01T23:00:00", "2026-12-02T01:00:00", "2026-12-01T23:01:00"), "");

  assert.match(timeProblem("2026-12-01T10:00:00", "2026-12-01T09:00:00"), /晚于/);
  assert.match(timeProblem("2026-12-01T09:00:00", "2026-12-01T10:00:00", "2026-12-01T11:00:00"), /截止/);
});

test("旧草稿默认全队可见，切换到仅本部门可见不公开原有受限地点", () => {
  const fields = fieldsFromDraft(draft);
  assert.equal(fields.visibilityCode,"internal");
  fields.visibilityCode="department";
  const body=saveBody(draft,fields);
  assert.equal(body.instance.visibilityCode,"department");
  assert.deepEqual(body.places,draft.places);
  const saved={...draft,instance:{...draft.instance,visibilityCode:"department"}};
  assert.equal(fieldsFromDraft(saved).visibilityCode,"department");
  assert.equal(saveBody(saved,fieldsFromDraft(saved)).instance.visibilityCode,undefined);
});

test("同一编辑页能设置、清空、保留等级，不覆盖其他资格规则或只读的主地点", () => {
  const source = {...draft,instance:{...draft.instance,gradeCodes:["volunteer","reserve"]}};
  const fields = fieldsFromDraft(source);
  fields.gradeCodes.reverse();
  assert.equal(saveBody(source, fields).instance.gradeCodes,undefined);
  fields.gradeCodes = [];
  assert.deepEqual(saveBody(source, fields).instance.gradeCodes,[]);
  const a={...draft,visibilityCode:"department",registrationModeCode:"open_apply",
    locationLongitude:114.002,locationLatitude:22.56,locationSupplement:"北门",isOnline:false};
  const pc = activityFields(a,["volunteer","reserve"]);
  const other = {...pc,gradeCodes:["reserve","volunteer"]};
  assert.deepEqual(activityChanges(other,pc),{});
  const changes=activityChanges({...other,gradeCodes:[],genderRequirementCode:"male",registrationModeCode:"admin_only"},pc);
  assert.deepEqual(changes,{genderRequirementCode:"male",gradeCodes:[],registrationModeCode:"admin_only"});
  const advanced = activityFields(a,undefined);
  assert.deepEqual(activityChanges({...advanced, gradeCodes:[], title:"改名"},advanced),{title:"改名"});
  assert.deepEqual(activityChanges({...pc,locationSupplement:" 南门 "},pc),{locationSupplement:"南门"});
});

test("队员等级支持一键正式七级、恢复不限和个别勾选", async () => {
  const settings=await import("../src/views/srvf/activities-domain/activities/components/participation-settings.ts");
  assert.equal(settings.gradeLabel(undefined),"请查看详细资格条件");
  assert.equal(settings.gradeLabel([]),"不限");
  assert.equal(settings.gradeLabel([...settings.formalGrades].reverse()),"仅正式队员");
  assert.deepEqual(settings.formalGrades,Array.from({length:7},(_,i)=>`level-${i+1}`));
  assert.equal(settings.gradeOptions.length,9);
  assert.deepEqual(settings.orderedGrades(["unknown","reserve"]),["reserve","unknown"]);
  assert.deepEqual(settings.orderedGrades(["level-7","reserve","volunteer"]),["volunteer","reserve","level-7"]);
  assert.equal(settings.gradeLabel(["volunteer","reserve"]),"志愿者、后备队员");
});

test("complete save preserves nullable instance fields, secondary places and coordinate metadata", () => {
  const fields = fieldsFromDraft(draft);
  fields.location = "新的地图地址"; fields.capacity = null;
  fields.coordinate={longitude:114.22,latitude:22.55,coordinateSystemCode:"wgs84"};
  fields.pointMoved=true;fields.locationSupplement=" 北门停车场 ";
  const body = saveBody(draft, fields);
  assert.equal(body.expectedDraftHash, draft.draftHash);
  assert.deepEqual(body.instance, { capacity: null, registrationDeadline: null, description: null, registrationNotes: "准备水" });
  assert.deepEqual(body.places[1], draft.places[1]);
  assert.equal(body.places[0].inline.addressText, fields.location);
  assert.equal(body.places[0].inline.instruction,"北门停车场");
  assert.equal(draft.places[0].inline.addressText, "主地点");
  assert(!("allocationModeCode" in body));
});

test("published date changes submit session time and preparation without rewriting stored punch times", () => {
  const patch = {
    startAt: "2026-12-02T01:00:00.123Z",
    endAt: "2026-12-03T03:00:00.123Z"
  };
  const savedSession = {
    startAt: draft.startAt,
    endAt: draft.endAt,
    preparationStartAt: "2026-12-01T00:45:00.123Z",
    checkInOpenAt: "2026-12-01T00:30:00.123Z",
    checkInCloseAt: "2026-12-01T02:00:00.123Z",
    checkOutOpenAt: "2026-12-01T02:30:00.123Z",
    checkOutCloseAt: "2026-12-01T03:30:00.123Z"
  };
  assert.deepEqual(
    simpleChangeChildren(patch, savedSession, { startAt: null, endAt: null }),
    { session: { ...patch, preparationStartAt: "2026-12-02T00:45:00.123Z" }, position: {} }
  );
});

test("手写地点不能沿用旧坐标，地图改点同时更新地址和经纬度", () => {
  const mapped = structuredClone(draft);
  mapped.places[0].inline.coordinate = { longitude: 112, latitude: 23, coordinateSystemCode: "gcj02" };
  assert.equal(canEditPrimaryPlace(mapped), true);
  const fields = fieldsFromDraft(mapped);
  fields.location = "另一城市";
  assert.throws(()=>saveBody(mapped,fields),/地图/);
  fields.location = "地图定位地址";
  fields.pointMoved = true;
  fields.coordinate = { longitude: 113, latitude: 24, coordinateSystemCode: "wgs84" };
  const moved = saveBody(mapped, fields);
  assert.equal(moved.places[0].inline.addressText, "地图定位地址");
  assert.deepEqual(moved.places[0].inline.coordinate, fields.coordinate);
  assert.equal(mapped.places[0].inline.addressText, "主地点");
});

test("uncertain save compares the entire target including hidden place facts", () => {
  const target = saveBody(draft, fieldsFromDraft(draft));
  assert(matchesTarget(draft, target));
  const changed = structuredClone(draft);
  changed.places[1].inline.radiusMeters = 40;
  assert.equal(matchesTarget(changed, target), false);
  assert.equal(matchesTarget({ ...draft, instance: { ...draft.instance, registrationNotes: "其他编辑" } }, target), false);
  assert.equal(reviewLabel(null), "尚未提交审核");
});

class MemoryStorage {
  values = new Map();
  get length() { return this.values.size; }
  key(i) { return [...this.values.keys()][i] ?? null; }
  getItem(k) { return this.values.get(k) ?? null; }
  setItem(k,v) { this.values.set(k,String(v)); }
  removeItem(k) { this.values.delete(k); }
}
test("recovery is account/origin scoped and separate items survive multi-tab writes", () => {
  const local = new MemoryStorage(), session = new MemoryStorage();
  const a = recoveryStore(local, session, "https://test.invalid", "user-a");
  const tab = recoveryStore(local, session, "https://test.invalid", "user-a");
  const b = recoveryStore(local, session, "https://test.invalid", "user-b");
  a.remember("activity-one"); tab.remember("activity-two");
  assert.deepEqual(new Set(a.recent()), new Set(["activity-one", "activity-two"]));
  assert.deepEqual(b.recent(), []);
  assert.deepEqual(recoveryStore(local, session, "https://other.invalid", "user-a").recent(), []);
  const record = { body: { operationKey: "same-key", templateVersionId: "version-id", title: "原内容" } };
  a.putPending(record);
  assert.deepEqual(tab.pending(), record); assert.equal(b.pending(), null);
  a.forget("activity-one"); assert.deepEqual(a.recent(), ["activity-two"]);
  a.clearPending(); assert.equal(a.pending(), null);
  assert([...local.values.values()].every(value => /^\d+$/.test(value)));
});

test("relayed live subset has the exact digest and all recursive references resolve", () => {
  const raw = readFileSync(new URL("./fixtures/simple-activity.live.openapi.json", import.meta.url));
  assert.equal(raw.length, 37896);
  assert.equal(createHash("sha256").update(raw).digest("hex"), "48ff27edc0fea03ffe4c30cc2a5c617a600bb5cc093e43034076b6a8ad25c858");
  const doc = JSON.parse(raw);
  assert.equal(Object.keys(doc.paths).length, 5);
  assert.equal(Object.values(doc.paths).reduce((n, ops) => n + Object.keys(ops).length, 0), 6);
  assert.equal(Object.keys(doc.components.schemas).length, 18);
  function check(value) {
    if (!value || typeof value !== "object") return;
    if (value.$ref) {
      assert(value.$ref.startsWith("#/"));
      let target = doc;
      for (const segment of value.$ref.slice(2).split("/")) target = target[segment.replaceAll("~1", "/").replaceAll("~0", "~")];
      assert(target);
    }
    Object.values(value).forEach(check);
  }
  check(doc);
  assert.equal(doc.components.schemas.AdminSimpleDraftResponseDto.properties.review.nullable, true);
  assert.deepEqual(doc.components.schemas.AdminSimpleDraftResponseDto.properties.allocationModeCode.enum, ["first_come"]);
});

test("simple draft policy display distinguishes inherited settings and named versions", () => {
  const policy = { kind: "time", layerCode: "activity", mode: "inherit", name: null, version: null };
  assert.equal(policyLine(policy), "活动时长：沿用模板设置");
  assert.equal(policyLine({ ...policy, kind: "contribution" }), "活动贡献：沿用模板设置");
  assert.equal(policyLine({ ...policy, layerCode: "position" }), "岗位时长：沿用上级设置");
  assert.equal(policyLine({ ...policy, mode: "explicit", layerCode: "template", name: "日常", version: 2 }), "模板时长：日常（第 2 版）");
  assert.equal(policyLine({ ...policy, mode: "explicit" }), "活动时长：未提供政策名称");
});

test("线上活动无需地图，原坐标、半径、旧集合点不能带过去",()=>{
 const fields=fieldsFromDraft(draft);
 fields.isOnline=true;fields.location="线上直播";fields.pointMoved=true;
 const body=saveBody(draft,fields);
 assert.equal(body.isOnline,true);
 assert.equal(body.places[0].inline.coordinate,undefined);
 assert.equal(body.places[0].inline.instruction,undefined);
 assert.equal(body.places[0].inline.checkInEligible,false);
 assert.equal(body.places[0].inline.addressText,"线上直播");
 assert.equal(matchesTarget(draft,body),false);
});
test("改期时完整传递同址活动和场次的地图点与集合点",()=>{
 const result = simpleChangeChildren({location:"培训中心",locationLongitude:114.1,locationLatitude:22.51,locationSupplement:"北门"},{},{});
 assert.deepEqual(result,{session:{locationText:"培训中心",longitude:114.1,latitude:22.51,locationSupplement:"北门"},position:{}});
});

test("地点摘要保留不同的名称和地址，同名时只展示一遍", () => {
  assert.equal(placeLabel({name:" 体育馆 ",addressText:"体育馆"}),"体育馆");
  assert.equal(placeLabel({name:"体育馆", addressText:"合成路 3 号"}),"体育馆 · 合成路 3 号");
  assert.equal(placeLabel({addressText:"历史地点"}),"历史地点");
  assert.equal(placeLabel(undefined),"未填写");
});

test("切换模板隔离报名、等级、保险与定位覆盖项，不清空本次活动资料", () => {
  const form = {
    ...templateSettings(),
    title: "上午训练",
    registrationModeCode: "open_apply",
    gradeCodes:["level-2"],
    genderRequirementCode:"male",
    requiresInsurance:false,
    defaultLocationRequired:true,
    defaultCheckInRadiusMeters:500
  };
  assert.ok(templateHasOverrides(form,"internal"));
  Object.assign(form, templateSettings("invitation"));
  assert.equal(form.title, "上午训练");
  assert.equal(form.visibilityCode, "invitation");
  for(const key of ["registrationModeCode","genderRequirementCode","requiresInsurance","defaultLocationRequired","defaultCheckInRadiusMeters"]) {
    assert.equal(form[key],undefined);
  }
  assert.deepEqual(form.gradeCodes,[]);
  assert.equal(templateHasOverrides(form,"invitation"),false);
});
test("不同的字段顺序不触发放弃编辑提示，切换定位开关不提交隐藏半径",()=>{
  const fields=activityFields(draft,["volunteer"]);
  assert.ok(sameFields({location:fields.location,coordinate:fields.coordinate,...fields},fields));
  assert.equal(sameFields({...fields,gradeCodes:[]},fields),false);
  assert.deepEqual(activityChanges({...fields,defaultCheckInRadiusMeters:500},fields),{});
  assert.deepEqual(activityChanges({...fields,defaultCheckInRadiusMeters:500},{...fields,defaultLocationRequired:true}),{
    defaultLocationRequired:false,defaultCheckInRadiusMeters:null
  });
  const simple = {...draft,instance:{...draft.instance,defaultLocationRequired:false}};
  const original=fieldsFromDraft(simple);
  assert.deepEqual(saveBody(simple,{...original,defaultCheckInRadiusMeters:500}),saveBody(simple,original));
  assert.equal(sameFields({...original,defaultCheckInRadiusMeters:500},original),true);
  const active={...original,defaultLocationRequired:true,defaultCheckInRadiusMeters:100};
  assert.equal(sameFields({...active,defaultCheckInRadiusMeters:500},active),false);
  assert.equal(sameFields(active,original),false);
});
test("旧的未选点草稿可以单独修改标题或等级，修改地点或新开定位不能沿用缺失的坐标",()=>{
  const original=activityFields(draft,[]);
  const next={...original, title:"训练", gradeCodes:["reserve"]};
  assert.ok(canKeepPreviousPlace(next,original));
  assert.deepEqual(activityChanges(next,original),{title:"训练",gradeCodes:["reserve"]});
  assert.equal(canKeepPreviousPlace({...next,location:"新地点"},original),false);
  assert.equal(canKeepPreviousPlace({...next,defaultLocationRequired:true},original),false);
  assert.throws(()=>activityChanges({...next,location:"新地点"},original),/地图/);
});

test("管理员不能接手私人草稿，本人仍可编辑旧稿和调整承办组织", () => {
  assert.equal(departmentEditAllowed("self","self","department"),false);
  assert.equal(departmentEditAllowed("self",undefined,"department"),false);
  assert.equal(departmentEditAllowed("self","other","department"),false);
  assert.equal(departmentEditAllowed(null,"other","department"),false);
  assert.equal(departmentEditAllowed(null,null,"department"),false);
  assert.equal(departmentEditAllowed("self","self","ownership"),true);
  assert.equal(departmentEditAllowed("","", "legacy"),false);
  assert.equal(departmentEditAllowed("self","self","legacy"),true);
  assert.equal(departmentEditAllowed("self","other","legacy"),false);
  assert.equal(departmentEditAllowed("self","other","ownership"),false);
});

test("切换模板后仍会提交的报名说明、正文等应计入折叠提示", () => {
  const fields=templateSettings("department");
  for(const patch of [{registrationNotes:"记得带帽子"},{description:"外展"},{content:"正文"},{isOnline:true},{registrationDeadline:"2026-12-22 09:00"}])
    assert.equal(templateHasOverrides({...fields,...patch},"department"),true);
});

test("后台草稿读取保留原访问限制，部门管理员与超级管理员再按实际修改权限操作", () => {
  for(const role of ["ADMIN","SUPER_ADMIN"]) assert.equal(canReadAdminDraft(role), true);
  for(const role of ["USER",undefined,""]) assert.equal(canReadAdminDraft(role), false);
});
test("本人没有场次的旧草稿和没有坐标的旧地点都可以局部编辑，正常单场仍读原草稿",()=>{
  const detail={activity:{...draft,isOnline:false,allocationModeCode:"first_come",locationLongitude:114,locationLatitude:22},counts:{sessions:1}};
  assert.equal(useLegacyDraftEditor(detail),false);
  assert.equal(useLegacyDraftEditor({...detail,counts:{sessions:0}}),true);
  assert.equal(useLegacyDraftEditor({...detail,counts:{}}),false);
  assert.equal(useLegacyDraftEditor({...detail,draftCreationMode:"direct",counts:{sessions:0}}),false);
  assert.equal(useLegacyDraftEditor({...detail,activity:{...detail.activity,locationLongitude:null,locationLatitude:null}}),true);
  assert.equal(useLegacyDraftEditor({...detail,activity:{...detail.activity,isOnline:true,locationLongitude:null,locationLatitude:null}}),false);
  assert.equal(useLegacyDraftEditor({...detail,activity:{...detail.activity,allocationModeCode:"lottery"}}),true);
  assert.equal(useLegacyDraftEditor({...detail,draftCreationMode:"managed"}),false);
});
test("部门草稿不把未生效的半径或顺序当作修改，未完成的地点修改也不能静默丢失",()=>{
  const original=activityFields({...draft,isOnline:false,defaultLocationRequired:false},["reserve","volunteer"]);
  assert.equal(departmentFieldsChanged({...original,defaultCheckInRadiusMeters:500},original),false);
  assert.equal(departmentFieldsChanged({...original,gradeCodes:["volunteer","reserve"]},original),false);
  assert.equal(departmentFieldsChanged({...original,defaultCheckInRadiusMeters:500,defaultLocationRequired:true},original),true);
  assert.equal(departmentFieldsChanged({...original,location:"新地点",coordinate:undefined},original),true);
});

test("存稿允许中途截止，保留毫秒，并按缩短后的结束时间复核", () => {
  const start = "2027-01-03T09:00:00.000", end = "2027-01-03T17:00:00.123";
  for (const at of ["", "2027-01-03T12:00:00.000", "2027-01-03T17:00:00.122", end])
    assert.equal(timeProblem(start, end, at), "");
  for (const at of ["invalid", "2027-01-03T17:00:00.124"])
    assert.match(timeProblem(start, end, at), /截止/);
  const deadline = "2027-01-03T04:00:00.789Z";
  const old = {...draft, startAt: beijingIso(start), endAt: beijingIso(end),
    instance: {...draft.instance, registrationDeadline: deadline}};
  const fields = fieldsFromDraft(old), titled = {...fields, title: "只改标题"};
  assert.match(timeProblem(start, "2027-01-03T12:00:00.788", fields.registrationDeadline), /截止/);
  const managed = activityFields({...old, registrationDeadline: deadline}, []);
  assert.deepEqual(activityChanges({...managed, title:titled.title}, managed), {title: titled.title});
  assert.equal(deadlineText(deadline), "2027-01-03 12:00:00.789");
  assert.equal(deadlineText(null), "随活动结束");
  assert.equal(deadlineText(undefined), "未提供");
  const body = saveBody(old, titled);
  assert.equal(body.instance.registrationDeadline, deadline);
  assert.equal(body.endAt, old.endAt);
  const cleared = {...fields, registrationDeadline: ""};
  assert.deepEqual(activityChanges({...managed, registrationDeadline:""}, managed), {registrationDeadline: null});
  assert.equal(saveBody(old, cleared).instance.registrationDeadline, null);
});
