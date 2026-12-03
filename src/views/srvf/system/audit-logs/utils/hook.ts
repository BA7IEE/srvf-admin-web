import { h } from "vue";
import { addDrawer } from "@/components/ReDrawer";
import DetailDrawer from "../detail-drawer.vue";
import type { AuditLogItem } from "@/api/srvf-audit-log";
import {
  auditActorLabel,
  auditResourceLabel,
  formatAuditTime
} from "./business";
import { useAuditQuery } from "./query";

export function useAuditLogs() {
  const query = useAuditQuery();

  const columns: TableColumnList = [
    {
      label: "时间（北京时间）",
      prop: "createdAt",
      minWidth: 170,
      align: "left",
      formatter: ({ createdAt }) => formatAuditTime(createdAt)
    },
    {
      label: "事件",
      prop: "event",
      minWidth: 190,
      align: "left",
      slot: "event"
    },
    {
      label: "资源类型",
      prop: "resourceType",
      minWidth: 140,
      align: "left",
      formatter: ({ resourceType }) => auditResourceLabel(resourceType)
    },
    {
      label: "资源 ID",
      prop: "resourceId",
      minWidth: 160,
      align: "left",
      formatter: ({ resourceId }) => resourceId ?? "—"
    },
    {
      label: "操作者角色",
      prop: "actorRoleSnap",
      minWidth: 120,
      align: "left",
      formatter: ({ actorRoleSnap }) => auditActorLabel(actorRoleSnap)
    },
    { label: "结果", prop: "success", minWidth: 90, slot: "success" },
    { label: "操作", fixed: "right" as const, width: 100, slot: "operation" }
  ];

  /** 详情抽屉（点开单条,重拉 GET .../{id}，与列表内存态各自独立） */
  function openDetail(row: AuditLogItem) {
    if (!query.canRead.value) return;
    addDrawer({
      title: "审计记录详情",
      size: "min(560px, 100vw)",
      hideFooter: true,
      contentRenderer: () =>
        h(DetailDrawer, { id: row.id, canRead: () => query.canRead.value })
    });
  }

  return { ...query, columns, openDetail };
}
