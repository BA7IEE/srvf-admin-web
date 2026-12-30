import assert from "node:assert/strict";
import test from "node:test";
import {
  activityScopes,
  canOpenActivity,
  readActivityPage
} from "../src/api/srvf-activity-scope.ts";
import {
  actionableIds,
  departmentChoices,
  ownDrafts,
  scopedRows
} from "../src/views/srvf/activities-domain/activities/utils/workspace.ts";

const page = (items, index, size) => ({
  code: 0,
  data: {
    page: index,
    pageSize: size,
    total: items.length,
    items: items.slice((index - 1) * size, index * size)
  }
});
const rows = (statusCode, n) =>
  Array.from({ length: n }, (_, i) => ({
    id: statusCode + "-" + i,
    title: "山地救援 " + i,
    statusCode
  }));
const active = () => true;

test("承办部门可按路径区分同名小组，选上级不自动扩大查询", () => {
  const source = ["北区", "南区"].map(label => ({
    id: label,
    label,
    children: [{ id: label + "1", label: "培训组", children: [] }]
  }));
  assert.deepEqual(
    departmentChoices(source).map(({ id, path }) => [id, path]),
    [
      ["北区", "北区"],
      ["北区1", "北区 / 培训组"],
      ["南区", "南区"],
      ["南区1", "南区 / 培训组"]
    ]
  );
  assert.deepEqual(departmentChoices([]), []);
});

test("页码与每页条数必须符合接口上限，非法输入不能触发分组读取", async () => {
  let requests = 0;
  for (const query of [
    { page: 0 },
    { page: 1.5 },
    { pageSize: -1 },
    { pageSize: 0 },
    { pageSize: 101 },
    { page: Infinity }
  ]) {
    await assert.rejects(
      readActivityPage(
        query,
        false,
        async () => {
          requests++;
          throw new Error("已发出非法请求");
        },
        active
      )
    );
  }
  assert.equal(requests, 0);
});

test("正式列表、全局搜索和计数只查询明确的公开生命周期，跨组分页不重不漏", async () => {
  const groups = {
    published: rows("published", 7),
    completed: rows("completed", 13),
    terminated: rows("terminated", 9)
  };
  const expected = Object.values(groups).flat();
  for (const size of [1, 3, 7, 10, 20, 100]) {
    for (
      let index = 1;
      index <= Math.ceil(expected.length / size) + 1;
      index++
    ) {
      const requests = [];
      const result = await readActivityPage(
        {
          q: "山地",
          page: index,
          pageSize: size,
          organizationId: "o-123456",
          includeDescendants: true,
          initiatedByMe: true
        },
        false,
        async query => {
          requests.push(query.statusCode);
          assert.equal(query.q, "山地");
          assert.equal(query.organizationId, "o-123456");
          assert.equal(query.includeDescendants, true);
          assert.equal(query.initiatedByMe, true);
          assert.ok(Object.hasOwn(groups, query.statusCode));
          return page(groups[query.statusCode], query.page, query.pageSize);
        },
        active
      );
      assert.deepEqual(result.data, page(expected, index, size).data);
      assert.ok(requests.length <= 5, "按状态取页，不在每行查详情");
    }
  }
});

test("未发布取消、归档或草稿仅请求本人范围，不能把未经授权的响应算进数字", async () => {
  for (const statusCode of ["draft", "cancelled", "archived"]) {
    const received = await readActivityPage(
      { statusCode, initiatedByMe: false },
      false,
      async query => {
        assert.equal(query.initiatedByMe, true);
        assert.equal(query.statusCode, statusCode);
        return page(rows(statusCode, 1), 1, 20);
      },
      active
    );
    assert.equal(received.data.total, 1);
  }
  assert.throws(() => activityScopes("future"));
  for (const statusCode of ["draft", "cancelled", "archived", "missing"]) {
    await assert.rejects(
      readActivityPage(
        { statusCode: "published" },
        false,
        async () => page(rows(statusCode, 1), 1, 20),
        active
      )
    );
  }
});

test("Q-A7 固定两态只查一次，搜索不能带出本人或他人的草稿", async () => {
  let reads = 0;
  const result = await readActivityPage(
    { q: "山", pageSize: 10 },
    true,
    async query => {
      reads++;
      assert.equal(query.statusCode, "published");
      return page([...rows("published", 2), ...rows("completed", 1)], 1, 10);
    },
    active
  );
  assert.equal(reads, 1);
  assert.equal(result.data.total, 3);
  await assert.rejects(
    readActivityPage(
      {},
      true,
      async () => page(rows("draft", 1), 1, 20),
      active
    )
  );
});

test("直达以当前活动和已核实成员为准，保留发布后取消与归档", () => {
  const a = {
    id: "a",
    statusCode: "draft",
    initiatorMemberId: "m",
    publishedAt: null
  };
  for (const statusCode of ["draft", "archived", "cancelled"]) {
    const item = { ...a, statusCode };
    assert.equal(canOpenActivity(item, "a", "m"), true);
    assert.equal(canOpenActivity(item, "b", "m"), false);
    for (const member of ["other", "", null, undefined]) {
      assert.equal(canOpenActivity(item, "a", member), false);
      assert.equal(
        canOpenActivity({ ...item, initiatorMemberId: null }, "a", member),
        false
      );
    }
    assert.equal(
      canOpenActivity({ ...item, publishedAt: "unknown" }, "a", "other"),
      false
    );
    assert.equal(
      canOpenActivity(
        { ...item, publishedAt: "2026-12-22T01:00:00Z" },
        "a",
        "other"
      ),
      statusCode !== "draft"
    );
  }
  for (const statusCode of ["published", "completed", "terminated"])
    assert.equal(canOpenActivity({ ...a, statusCode }, "a", null), true);
  assert.equal(
    canOpenActivity({ ...a, statusCode: "invalid" }, "a", "m"),
    false
  );
});

test("状态页重复、计数漂移、换号和迟到响应均不能落表", async () => {
  const data = rows("published", 2);
  await assert.rejects(
    readActivityPage(
      { statusCode: "published" },
      false,
      async () => page([data[0], data[0]], 1, 20),
      active
    )
  );
  await assert.rejects(
    readActivityPage(
      { statusCode: "published" },
      false,
      async () => page(data, 1, 100),
      active
    )
  );
  let current = true;
  await assert.rejects(
    readActivityPage(
      { statusCode: "published" },
      false,
      async () => {
        current = false;
        return page(data, 1, 20);
      },
      () => current
    )
  );
  await assert.rejects(
    readActivityPage(
      { page: 2, pageSize: 2 },
      false,
      async q => {
        if (q.statusCode === "published")
          return page(rows("published", 1), q.page, q.pageSize);
        return page(
          rows(q.statusCode, q.page === 1 ? 6 : 5),
          q.page,
          q.pageSize
        );
      },
      active
    )
  );
});

test("管理列表只显示本人发起的草稿，协作、负责人和未知关系不进入检索计数", async () => {
  const input = ["initiator", "owner", "collaborator", undefined].flatMap(
    (relationship, i) =>
      rows("draft", 51).map(r => ({
        ...r,
        relationship,
        activityId: i + "-" + r.id
      }))
  );
  input.push({ ...input[0], activityId: "former", statusCode: "published" });
  const selected = await scopedRows(
    async (p, s) => page(input, p, s),
    r => r.activityId,
    async part => ownDrafts(part, "救援 4"),
    active
  );
  assert.equal(selected.length, 11);
  assert.ok(
    selected.every(
      row =>
        row.managed.relationship === "initiator" &&
        row.managed.statusCode === "draft"
    )
  );
  assert.deepEqual(ownDrafts(input, "未提交的内部调整"), []);
  const mismatched = [...input];
  mismatched[100] = input[0];
  await assert.rejects(
    scopedRows(
      async (p, s) => page(mismatched, p, s),
      r => r.activityId,
      async () => [],
      active
    )
  );
  await assert.rejects(
    scopedRows(
      async (p, s) => page(p === 1 ? input : input.slice(1), p, s),
      r => r.activityId,
      async () => [],
      active
    )
  );
  let valid = true;
  await assert.rejects(
    scopedRows(
      async (p, s) => page(input, p, s),
      r => r.activityId,
      async part => {
        valid = false;
        return ownDrafts(part);
      },
      () => valid
    )
  );
});

test("一批申请只接受同申请、同动作和同资源类型的真实允许结果", () => {
  const asked = ["one", "two"].flatMap(resourceId =>
    ["activity.publish.record", "activity-review.return.request"].map(
      action => ({
        resourceId,
        resourceType: "activity_publish_review",
        action
      })
    )
  );
  const answers = asked.map((r, i) => ({ ...r, allowed: i === 1 }));
  assert.deepEqual([...actionableIds(asked, answers)], ["one"]);
  for (const patch of [
    { resourceId: "two" },
    { resourceType: "activity" },
    { action: "other" },
    { allowed: "true" }
  ])
    assert.throws(() =>
      actionableIds(asked, [{ ...answers[0], ...patch }, ...answers.slice(1)])
    );
  assert.throws(() => actionableIds(asked, answers.slice(1)));
});
