import { shallowRef } from "vue";
import type {
  groupRoster,
  GroupRosterOptionDto,
  SupervisedRosterOptionDto
} from "@/api/srvf-group-roster";

export type RosterChoice = {
  kind: "group" | "supervised";
  id: string;
  key: string;
  label: string;
};

// 姓名、组名、同名部门都不能用作查询或切换依据。序号只区分当前可见范围内的同名项。
export function rosterChoices(
  groups: GroupRosterOptionDto[],
  scopes: SupervisedRosterOptionDto[]
): RosterChoice[] {
  const options: RosterChoice[] = [];
  for (const g of groups) {
    options.push({
      kind: "group",
      id: g.groupId,
      key: "group:" + g.groupId,
      label: "本组 · " + g.departmentName + " / " + g.groupName
    });
  }
  for (const scope of scopes) {
    options.push({
      kind: "supervised",
      id: scope.organizationId,
      key: "supervised:" + scope.organizationId,
      label:
        "分管 · " +
        scope.organizationName +
        (scope.includeDescendants ? "（含下级）" : "（仅本部门）")
    });
  }
  const counts = new Map<string, number>();
  const order = new Map<string, number>();
  for (const { label } of options)
    counts.set(label, (counts.get(label) ?? 0) + 1);
  for (const option of options) {
    const name = option.label;
    if (counts.get(name) === 1) continue;
    const position = (order.get(name) ?? 0) + 1;
    order.set(name, position);
    option.label += "（" + position + "）";
  }
  return options;
}

export function responseStatus(error: unknown) {
  return (error as { response?: { status?: number } })?.response?.status;
}

type RowContact =
  | { memberNo: string; status: "pending" | "empty" | "limited" | "failed" }
  | { memberNo: string; status: "visible"; mobile: string };

const displayMs = 30_000;

// 号码只属于当前这一次主动查看，不进入表格数据、持久状态或错误消息。
export function useRosterContact() {
  const contact = shallowRef<RowContact>();
  let version = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function clearContact() {
    ++version;
    contact.value = undefined;
    clearTimeout(timer);
    timer = undefined;
  }

  async function revealContact(
    memberNo: string,
    read: () => ReturnType<typeof groupRoster.contact>,
    current: () => boolean,
    denied: () => void
  ) {
    if (!memberNo || !current() || contact.value?.memberNo === memberNo) return;
    clearContact();
    const ticket = version;
    const expires = Date.now() + displayMs;
    const accept = () => {
      if (ticket !== version) return false;
      if (current() && Date.now() < expires) return true;
      clearContact();
      return false;
    };
    contact.value = { memberNo, status: "pending" };
    timer = setTimeout(clearContact, displayMs);
    try {
      const { code, data } = await read();
      if (!accept()) return;
      if (code === 0 && data?.mobile === null) {
        contact.value = { memberNo, status: "empty" };
      } else if (
        code === 0 &&
        typeof data?.mobile === "string" &&
        data.mobile.trim()
      ) {
        contact.value = { memberNo, status: "visible", mobile: data.mobile };
      } else {
        contact.value = { memberNo, status: "failed" };
      }
    } catch (error) {
      if (!accept()) return;
      const status = responseStatus(error);
      if (status === 401 || status === 403 || status === 404) {
        clearContact();
        denied();
        return;
      }
      contact.value = {
        memberNo,
        status: status === 429 ? "limited" : "failed"
      };
    }
  }

  return { contact, clearContact, revealContact };
}
