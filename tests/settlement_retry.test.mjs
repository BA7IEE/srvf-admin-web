import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import * as vue from "vue";
import { displayTime } from "../src/views/srvf/activities-domain/activities/simple/state.ts";
import ts from "typescript";
import { createAdminClient } from "../.generated/admin/client.ts";
import { forEachVisible } from "../src/srvf-kit/utils/page-reads.ts";
import * as state from "../src/views/srvf/workbench/settlement-review/state.ts";

const read = path =>
  readFileSync(new URL("../" + path, import.meta.url), "utf8");
const sfc = read("src/views/srvf/workbench/settlement-review/index.vue");
function execute(source, imports) {
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText;
  const exports = {};
  new Function("require", "exports", js)(name => {
    assert.ok(imports[name], name);
    return imports[name];
  }, exports);
  return exports;
}

// 运行原组件 setup、API 适配器及生成客户端，只替换网络边界。
function mount(stage, outcome, receiptOverrides = {}) {
  const calls = [];
  const checks = [];
  const access = { read: true, write: true, epoch: 1 };
  const row = {
    settlementVersionId: "v1",
    activityId: "event",
    version: 1,
    reviewStage: stage,
    statusCode: "submitted",
    submittedBy: { id: "organizer" }
  };
  const detail = {
    isCurrentUserFirstReviewer: false,
    results: {
      page: 1,
      pageSize: 20,
      total: 2,
      items: [
        { participationIdentityId: "a", revision: 1 },
        {
          participationIdentityId: "b",
          revision: 2,
          recognizedServiceHours: "5",
          nativeRecognizedContributionPoints: "0"
        }
      ]
    },
    version: {
      id: "v1",
      version: 1,
      statusCode: "submitted",
      evidenceSealId: "sealed-v1",
      evidenceRevision: 1,
      populationRevision: 2,
      workflowRevision: 3,
      contentHash: "hash-v1"
    }
  };
  const live = structuredClone({ row, detail });
  const http = {
    async request(method, path, { data, params }) {
      if (
        method === "get" &&
        (params?.activityId ||
          (path.endsWith("/review-detail") && vm.dialogOpen.value))
      ) {
        checks.push({ path, params });
        await live.beforeRead?.(params);
        if (live.fail) throw Error("offline");
        return {
          code: 0,
          data: structuredClone(
            params.activityId
              ? { items: [live.row], total: 1 }
              : (live.pages?.[params.page] ?? live.detail)
          )
        };
      }
      calls.push({ method, path, data, ...(params ? { params } : {}) });
      if (method === "get") {
        if (path.endsWith("/review-detail"))
          return {
            code: 0,
            data: structuredClone(live.pages?.[params.page] ?? live.detail)
          };
        if (live.queue && params.pageSize === 20)
          return {
            code: 0,
            data: { items: [structuredClone(live.row)], total: 41 }
          };
        return { code: 0, data: { items: [], total: 0 } };
      }
      if (live.write) return live.write(data, path);
      if (calls.length === 1) {
        if (outcome === "bad-receipt")
          return { code: 0, data: { settlementVersionId: "other" } };
        if (outcome === "offline") throw new Error("offline");
        throw { response: { status: 503 } };
      }
      const action = path.endsWith("-return") ? "return" : "approve";
      return {
        code: 0,
        data: {
          replayed: outcome === "already-approved",
          activityId: "event",
          settlementVersion: data.contributionChanges ? 2 : 1,
          runStatusAfter:
            outcome !== "already-approved" && stage === "first"
              ? "pending_final_review"
              : "approved",
          settlementVersionId: data.contributionChanges ? "v2" : "v1",
          stageCode: stage,
          actionCode: action,
          versionStatusAfter:
            outcome === "already-approved"
              ? "approved"
              : action === "return"
                ? "returned"
                : stage === "first"
                  ? "submitted"
                  : "approved",
          ...receiptOverrides
        }
      };
    }
  };
  const client = execute(read("src/api/srvf-settlement-review.ts"), {
    "@/utils/http": { http },
    "../../.generated/admin/client": { createAdminClient }
  });
  const setup = sfc.match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1];
  const exposed =
    "reviewerId,selected,detail,drawerOpen,dialogOpen,note,pending,decisionError,startDecision,decide,receipt,rows,editContribution,edits,invalidEdits,openDetail,filter,appliedKeyword,page,loadDetail,detailPage,detailLoading,loadList,stage,drawerHeading";
  const vm = execute(setup + "\nexport {" + exposed + "};", {
    vue: { ...vue, onMounted: () => {}, onBeforeUnmount: () => {} },
    "vue-router": { useRoute: () => ({ query: {} }) },
    "@/utils/message": { message: () => {} },
    "../utils/todos": { useApprovalTodos: () => ({ refresh: () => {} }) },
    "@/srvf-kit/utils/page-reads": { forEachVisible },
    "@/views/srvf/activities-domain/activities/simple/state": { displayTime },
    "@/api/srvf-error": {
      businessMessage: (_code, msg, f) => msg || f,
      bizErrorMessage: (_e, f) => f
    },
    "@/api/srvf-settlement-review": client,
    "@/utils/auth": {
      hasPerms: code => access.write && (!access.only || code === access.only),
      recentSessionEpoch: { value: 1 },
      isCurrentSessionEpoch: epoch => epoch === access.epoch
    },
    "../../menu-access": {
      globalAllowed: code =>
        code === state.settlementReadPermission && access.read
    },
    "@/api/user": {},
    "./state": state
  });
  vm.reviewerId.value = "reviewer";
  vm.selected.value = row;
  vm.detail.value = detail;
  vm.rows.value = [row];
  vm.drawerOpen.value = true;
  return { vm, calls, checks, live, access };
}

for (const stage of ["first", "final"]) {
  for (const decision of ["approve", "return"]) {
    test(
      stage + " " + decision + " 未收到结果时允许关闭，只重读列表",
      async () => {
        const { vm, calls } = mount(stage, "offline");
        vm.startDecision(decision);
        vm.note.value = "原备注";
        await vm.decide();
        assert.ok(vm.pending.value);
        assert.match(vm.decisionError.value, /重试/);
        assert.match(
          vm.decisionError.value,
          decision === "approve" ? /通过/ : /退回/
        );
        vm.dialogOpen.value = false;
        await vue.nextTick();
        assert.equal(vm.dialogOpen.value, false);
        assert.equal(vm.drawerOpen.value, false);
        assert.equal(vm.selected.value, null);
        assert.equal(vm.pending.value, null);
        await vm.decide();
        // 等待当前页和另外五个状态的只读统计全部返回。
        await new Promise(resolve => setImmediate(resolve));
        assert.ok(
          calls
            .slice(1)
            .every(call => call.path === "/api/admin/v1/attendance-settlements")
        );
        assert.deepEqual(
          calls.map(call => call.method),
          ["post", ...Array(6).fill("get")]
        );
        assert.match(
          calls[0].path,
          new RegExp("/v1/" + stage + "-" + decision + "$")
        );
        assert.equal(vm.rows.value.length, 0);
        assert.equal(vm.receipt.value, null);
      }
    );
    test(
      stage + " " + decision + " 明确重试沿用原操作键，重复点击只发一次",
      async () => {
        const { vm, calls } = mount(stage, "503");
        vm.startDecision(decision);
        vm.note.value = "原备注";
        await vm.decide();
        assert.ok(vm.pending.value);
        assert.equal(vm.receipt.value, null);
        await Promise.all([vm.decide(), vm.decide()]);
        const writes = calls.filter(c => c.method === "post");
        assert.equal(writes.length, 2);
        assert.equal(writes[0].data.note, "原备注");
        assert.ok(writes[0].data.operationKey);
        assert.deepEqual(writes[1], writes[0]);
        assert.deepEqual(vm.receipt.value, { stage, decision });
        assert.equal(vm.dialogOpen.value, false);
        assert.equal(vm.pending.value, null);
      }
    );
  }
}
test("错误版本的回执不算成功，切换单据后不能重发旧操作", async () => {
  const { vm, calls } = mount("final", "bad-receipt");
  vm.startDecision("approve");
  await vm.decide();
  assert.ok(vm.pending.value);
  assert.equal(vm.receipt.value, null);
  vm.selected.value = { ...vm.selected.value, settlementVersionId: "v2" };
  await vm.decide();
  assert.equal(calls.length, 1);
});
// 只改变一个回执字段，其余与成功用例完全相同，避免靠缺字段误过。
for (const [label, overrides] of [
  ["其他活动", { activityId: "other" }],
  ["其他版次", { settlementVersion: 3 }],
  ["其他单据", { settlementVersionId: "different" }],
  ["其他阶段", { stageCode: "first" }],
  ["其他决定", { actionCode: "return" }]
]) {
  test("终审通过重试收到" + label + "的成功回执时仍需核对", async () => {
    const { vm, calls } = mount("final", "offline", overrides);
    vm.startDecision("approve");
    await vm.decide();
    await vm.decide();
    assert.equal(calls.length, 2);
    assert.equal(calls[0].method, "post");
    assert.ok(calls[0].data.operationKey);
    assert.deepEqual(calls[1], calls[0]);
    assert.equal(vm.receipt.value, null);
    assert.equal(vm.selected.value.settlementVersionId, "v1");
    assert.ok(vm.pending.value);
    assert.match(vm.decisionError.value, /重试/);
  });
}

test("提示清楚区分只读刷新和重试审核", () => {
  assert.doesNotMatch(sfc, /查询本次(操作)?回执/);
  assert.match(sfc, /关闭并刷新列表/);
  assert.match(sfc, /重试退回/);
  assert.match(sfc, /重试通过/);
});

const person = {
  participationIdentityId: "person",
  resultCode: "present",
  member: { label: "队员甲" },
  session: { name: "上午" },
  submittedContributionPoints: "1.00",
  contributionResultState: "ready",
  nativeRecognizedContributionPoints: "1.00"
};
test("首审调整必须有效并说明理由，重试保持原内容，成功后打开新版本", async () => {
  const { vm, calls } = mount("first", "503");
  vm.editContribution(person);
  const edit = vm.edits.value.get("person");
  for (const points of ["1.00", "", "1.123", "-1", "1000", "1e2", "0"]) {
    edit.points = points;
    edit.reason = points === "0" ? "   " : "复核";
    vm.startDecision("approve");
    assert.equal(vm.dialogOpen.value, false);
  }
  edit.reason = " 核对纸质表 ";
  vm.editContribution({
    ...person,
    participationIdentityId: "afternoon",
    contributionResultState: "legacy"
  });
  Object.assign(vm.edits.value.get("afternoon"), {
    points: "0.75",
    reason: "下午场复核"
  });
  vm.startDecision("approve");
  assert.equal(vm.dialogOpen.value, true);
  await vm.decide();
  assert.deepEqual(calls[0].data.contributionChanges, [
    {
      participationIdentityId: "person",
      recognizedContributionPoints: 0,
      reason: "核对纸质表"
    },
    {
      participationIdentityId: "afternoon",
      recognizedContributionPoints: 0.75,
      reason: "下午场复核"
    }
  ]);
  edit.points = "2";
  await vm.decide();
  assert.deepEqual(calls[1], calls[0]);
  assert.equal(vm.selected.value.settlementVersionId, "v2");
  assert.equal(vm.edits.value.size, 0);
  assert.match(calls[2].path, /v2\/review-detail$/);
});
test("终审只对照原值、调整值与理由；缺席、待核算和退回均不发送改分", async () => {
  const final = mount("final", "503");
  final.vm.editContribution(person);
  assert.equal(final.vm.edits.value.size, 0);
  assert.match(
    sfc.replace(/\s+/g, " "),
    /原提交 {{ row.submittedContributionPoints }} → 一审 {{ row.firstReviewContributionPoints }}/
  );
  assert.match(
    sfc.replace(/\s+/g, " "),
    /一审修改理由 · {{ row.firstReviewAdjustmentReason }}/
  );
  const { vm, calls } = mount("first", "503");
  vm.editContribution({ ...person, resultCode: "absent" });
  vm.editContribution({ ...person, contributionResultState: "pending" });
  assert.equal(vm.edits.value.size, 0);
  vm.editContribution(person);
  vm.startDecision("return");
  vm.note.value = "请核实";
  await vm.decide();
  assert.equal("contributionChanges" in calls[0].data, false);
});
test("一审改分回执丢失，重试时终审已通过，刷新新版本而不重复审核", async () => {
  const { vm, calls } = mount("first", "already-approved");
  vm.editContribution(person);
  Object.assign(vm.edits.value.get("person"), {
    points: "1.25",
    reason: "复核"
  });
  vm.startDecision("approve");
  await vm.decide();
  await vm.decide();
  assert.deepEqual(calls[1], calls[0]);
  assert.equal(vm.pending.value, null);
  assert.equal(vm.selected.value.statusCode, "approved");
  assert.equal(vm.selected.value.reviewStage, null);
});

for (const stage of ["first", "final"]) {
  for (const [label, change] of [
    [
      "同人数换人",
      ({ detail }) => {
        detail.results.items[1].participationIdentityId = "c";
      }
    ],
    [
      "末行修订",
      ({ detail }) => {
        detail.results.items[1].revision++;
      }
    ],
    [
      "整版变化",
      ({ detail }) => {
        detail.version.contentHash = "other";
      }
    ],
    [
      "退回原因变化",
      ({ detail }) => {
        detail.version.returnReason = "补证";
      }
    ],
    [
      "已撤回",
      ({ row }) => {
        row.statusCode = "voided";
        row.reviewStage = null;
      }
    ],
    [
      "重提新版本",
      ({ row }) => {
        row.settlementVersionId = "v2";
        row.reviewStage = "first";
      }
    ],
    [
      "别人先审核",
      ({ row }) => {
        row.reviewStage = stage === "first" ? "final" : null;
      }
    ],
    [
      "提交人变成本人",
      ({ row }) => {
        row.submittedBy.id = "reviewer";
      }
    ],
    [
      "跨活动",
      ({ row }) => {
        row.activityId = "another";
      }
    ],
    [
      "只读复查失败",
      live => {
        live.fail = true;
      }
    ]
  ]) {
    test(stage + " " + label + "，旧确认零写，按键不补发", async () => {
      const { vm, live, calls } = mount(stage, "offline");
      vm.startDecision("approve");
      change(live);
      await vm.decide();
      await vm.decide();
      assert.equal(calls.filter(c => c.method === "post").length, 0);
      assert.equal(vm.dialogOpen.value, false);
      assert.match(vm.decisionError.value, /重新核对/);
      assert.equal(vm.receipt.value, null);
    });
  }
  test(stage + " 退回原因必填，旧页失权不能发请求", async () => {
    const { vm, calls, access, checks } = mount(stage, "offline");
    vm.startDecision("return");
    vm.note.value = "  ";
    await vm.decide();
    assert.equal(checks.length, 0);
    vm.note.value = "请补签退";
    access.write = false;
    await vm.decide();
    assert.equal(calls.length, 0);
  });
}
test("复查期间切会话、撤读权、关闭抽屉或同人终审均零写", async () => {
  for (const mutate of [
    ({ access }) => access.epoch++,
    ({ access }) => (access.read = false),
    ({ vm }) => (vm.drawerOpen.value = false),
    ({ live }) => (live.detail.isCurrentUserFirstReviewer = true)
  ]) {
    const m = mount("final", "offline");
    m.vm.startDecision("return");
    m.vm.note.value = "漏人";
    m.live.beforeRead = () => mutate(m);
    await m.vm.decide();
    assert.equal(m.calls.filter(c => c.method === "post").length, 0);
  }
});
test("原页变更后重新打开才可手动确认，保留筛选和页码", async () => {
  const { vm, live, checks, calls } = mount("first", "offline");
  vm.filter.value = "first";
  vm.appliedKeyword.value = "夜训";
  vm.page.value = 3;
  vm.startDecision("approve");
  live.detail.version.workflowRevision++;
  await vm.decide();
  assert.equal(calls.filter(c => c.method === "post").length, 0);
  assert.equal(vm.filter.value, "first");
  assert.equal(vm.appliedKeyword.value, "夜训");
  assert.equal(vm.page.value, 3);
  vm.openDetail(live.row);
  await new Promise(resolve => setImmediate(resolve));
  await vm.decide();
  assert.equal(calls.filter(c => c.method === "post").length, 0);
  vm.startDecision("approve");
  await vm.decide();
  assert.equal(checks[0].params.activityId, "event");
  const writes = calls.filter(c => c.method === "post");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].data.workflowRevision, 4);
  assert.equal("recognizedServiceHours" in writes[0].data, false);
});

test("从队列筛选、打开到末页，第一页换人挡住旧确认，焦点回详情", async () => {
  const { vm, live, calls, checks } = mount("first", "offline");
  live.queue = true;
  vm.filter.value = "first";
  vm.appliedKeyword.value = "夜训";
  await vm.loadList(3);
  assert.deepEqual(calls[0].params, {
    q: "夜训",
    reviewStage: "first",
    page: 3,
    pageSize: 20
  });
  let focused = 0;
  vm.drawerHeading.value = {
    focus() {
      focused++;
    },
    scrollIntoView() {}
  };
  live.pages = {
    1: structuredClone(live.detail),
    2: structuredClone(live.detail)
  };
  live.pages[2].results.page = 2;
  live.pages[2].results.items = [
    { participationIdentityId: "last", revision: 1 }
  ];
  vm.openDetail(vm.rows.value[0]);
  await new Promise(resolve => setImmediate(resolve));
  await vm.loadDetail(vm.selected.value, 2);
  vm.startDecision("approve");
  live.pages[1].results.items[1].participationIdentityId = "replacement";
  await vm.decide();
  await vue.nextTick();
  assert.equal(checks[1].params.page, 1);
  assert.equal(vm.page.value, 3);
  assert.ok(focused >= 2);
  assert.equal(calls.filter(c => c.method === "post").length, 0);
});
test("请求结果未知后重试被拒，不能新建操作或覆盖未知结果", async () => {
  const { vm, live, calls } = mount("first", "offline");
  vm.startDecision("approve");
  await vm.decide();
  live.write = () => ({ code: 30100 });
  await vm.decide();
  assert.match(vm.decisionError.value, /仍未确认/);
  assert.equal(
    vm.pending.value.command.operationKey,
    calls[0].data.operationKey
  );
  live.row.reviewStage = "final";
  await vm.decide();
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(vm.receipt.value, null);
  vm.dialogOpen.value = false;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(vm.pending.value, null);
  assert.equal(vm.note.value, "");
  assert.equal(vm.edits.value.size, 0);
  vm.openDetail(live.row);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(vm.decisionError.value, "");
  await vm.decide();
  assert.equal(calls.filter(c => c.method === "post").length, 2);
});
test("退回重提的新版本按一审重新检查，原提交人、只读及错阶段不能办理", async () => {
  const { vm, live, access, calls } = mount("final", "offline");
  live.row = {
    ...live.row,
    settlementVersionId: "v2",
    version: 2,
    reviewStage: "first"
  };
  Object.assign(live.detail.version, {
    id: "v2",
    version: 2,
    priorVersionId: "v1"
  });
  for (const role of ["self", "read", "other", "first"]) {
    access.write = role !== "read";
    access.only = role === "other" ? state.stagePermission.final : null;
    vm.reviewerId.value = role === "self" ? "organizer" : "reviewer";
    vm.openDetail({ ...live.row });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(vm.stage.value, role === "first" ? "first" : null);
    vm.startDecision("approve");
    if (role !== "first") assert.equal(vm.dialogOpen.value, false);
  }
  assert.equal(calls.filter(c => c.method === "post").length, 0);
});
test("乙跨日5小时更正为6小时后仍核0，终审只提交审核依据", async () => {
  const { vm, live, calls } = mount("final", "offline");
  const hours = start =>
    (Date.parse("2099-01-02T02:00:00+08:00") -
      Date.parse("2099-01-01T" + start + ":00+08:00")) /
    3600000;
  const second = live.detail.results.items[1];
  assert.equal(hours("21:00"), Number(second.recognizedServiceHours));
  vm.startDecision("approve");
  second.recognizedServiceHours = String(hours("20:00"));
  second.revision++;
  await vm.decide();
  assert.equal(calls.length, 0);
  vm.openDetail(live.row);
  await new Promise(resolve => setImmediate(resolve));
  const readback = vm.detail.value.results.items[1];
  assert.equal(readback.recognizedServiceHours, "6");
  assert.equal(readback.nativeRecognizedContributionPoints, "0");
  vm.startDecision("approve");
  await vm.decide();
  const writes = calls.filter(c => c.method === "post");
  assert.equal(writes.length, 1);
  assert.deepEqual(Object.keys(writes[0].data).sort(), [
    "contentHash",
    "evidenceRevision",
    "evidenceSealId",
    "operationKey",
    "populationRevision",
    "workflowRevision"
  ]);
});

// 这里只模拟服务端裁决，验证页面发出的请求及对冲突的处理，不证明数据库互斥。
for (const first of ["撤回", "一审"]) {
  test(first + "先成功，另一操作不再生效，旧按键不再提交", async () => {
    const { vm, calls, live } = mount("first", "offline");
    let phase = "first";
    const effects = [];
    function take(action) {
      if (phase !== "first") return false;
      effects.push(action);
      phase = action === "一审" ? "final" : "voided";
      return true;
    }
    live.write = () => {
      if (first === "撤回") assert.ok(take("撤回"));
      if (!take("一审")) return { code: 20116, message: "待审版本已变化" };
      assert.equal(take("撤回"), false);
      return {
        code: 0,
        data: {
          activityId: "event",
          settlementVersionId: "v1",
          settlementVersion: 1,
          stageCode: "first",
          actionCode: "approve",
          versionStatusAfter: "submitted",
          runStatusAfter: "pending_final_review"
        }
      };
    };
    vm.openDetail(live.row);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.filter(c => c.method === "post").length, 0);
    vm.startDecision("approve");
    await Promise.all([vm.decide(), vm.decide()]);
    await vm.decide();
    assert.deepEqual(effects, [first]);
    assert.equal(calls.filter(c => c.method === "post").length, 1);
    assert.equal(vm.receipt.value !== null, first === "一审");
    if (first === "撤回") assert.match(vm.decisionError.value, /变化|刷新/);
  });
}

test("确认时本地详情已被另一版替换，不能把旧决定套到新内容", async () => {
  const { vm, calls, live } = mount("first", "offline");
  vm.startDecision("approve");
  live.detail.version.contentHash = "updated";
  vm.detail.value = structuredClone(live.detail);
  await vm.decide();
  assert.equal(calls.length, 0);
  assert.match(vm.decisionError.value, /重新核对/);
});
