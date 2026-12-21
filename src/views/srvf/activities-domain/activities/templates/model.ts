import type {
  ActivityOption,
  SingleTemplateDefinition,
  TemplateDetails,
  TemplateSummary,
  TemplateOptions
} from "@/api/srvf-activity-templates";
import type {
  ActivityVisibility,
  RegistrationMode
} from "../components/participation-settings";

export const starters = [
  { name: "队伍训练", category: "training_exercise", type: "team_training" },
  { name: "赛事保障", category: "event_support", type: "event_support" },
  { name: "救援行动", category: "emergency_response", type: "rescue_mission" },
  { name: "部门轮值", category: "duty_readiness", type: "department_duty" }
] as const;

export function templateForm(starter?: (typeof starters)[number]) {
  return {
    name: String(starter?.name ?? ""),
    category: String(starter?.category ?? ""),
    type: String(starter?.type ?? ""),
    role: "member",
    position: "参与队员",
    capacity: undefined as number | undefined,
    duration: 60,
    registration: "open_apply" as RegistrationMode,
    visibility: "internal" as ActivityVisibility,
    insurance: false,
    description: "",
    notes: ""
  };
}
export type TemplateForm = ReturnType<typeof templateForm>;

export function validateTemplate(form: TemplateForm, options: TemplateOptions) {
  if (!form.name.trim()) return "请填写模板名称";
  if (
    !options.categories.some(
      o => o.code === form.category && o.code !== "pending_classification"
    )
  )
    return "请选择有效的活动分类";
  if (!options.types.some(o => o.code === form.type))
    return "请选择有效的活动类型";
  if (!options.roles.some(o => o.code === form.role))
    return "请选择有效的考勤角色";
  if (!form.position.trim()) return "请填写岗位名称";
  if (
    !Number.isInteger(form.duration) ||
    form.duration < 1 ||
    form.duration > 1440
  )
    return "请填写 1 到 1440 之间的整数分钟";
  if (
    form.capacity != null &&
    (!Number.isInteger(form.capacity) ||
      form.capacity < 1 ||
      form.capacity > 2147483647)
  )
    return "名额请填正整数，不限人数就留空";
  return "";
}

// 常规模板只给一场、一个岗位提供初始值。实际活动时间由发起人填写。
export function templateDefinition(
  form: TemplateForm
): SingleTemplateDefinition {
  const capacity = form.capacity ?? null;
  return {
    activity: {
      allocationModeCode: "first_come",
      capacity,
      registrationModeCode: form.registration,
      visibilityCode: form.visibility,
      isPublicRegistration: form.registration === "open_apply",
      requiresInsurance: form.insurance,
      defaultLocationRequired: false,
      description: form.description.trim() || null,
      registrationNotes: form.notes.trim() || null
    },
    sessions: [
      {
        code: "main",
        name: "主场次",
        startOffsetMinutes: 0,
        endOffsetMinutes: form.duration,
        locationText: "以本次活动地点为准",
        capacity,
        checkInOpenOffsetMinutes: 0,
        checkInCloseOffsetMinutes: form.duration,
        checkOutOpenOffsetMinutes: -form.duration,
        checkOutCloseOffsetMinutes: 0,
        locationRequired: false,
        lateGraceMinutes: 15,
        earlyLeaveThresholdMinutes: 15,
        sortOrder: 0,
        positions: [
          {
            code: "member",
            name: form.position.trim(),
            attendanceRoleCode: form.role,
            capacity,
            sortOrder: 0
          }
        ]
      }
    ],
    registrationForm: null,
    metricSelection: {
      metricRequirementCode: "not_required",
      metricSetPointer: null
    }
  };
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map(k => [k, v[k]])
        )
      : v
  );
}

// 草稿保存会整体替换定义。只允许编辑能无损还原的版本，不抹掉额外岗位、报名表或政策。
export function editableTemplate(detail: TemplateDetails): TemplateForm | null {
  const { activity, sessions } = detail.definition;
  const session = sessions[0];
  const position = session?.positions[0];
  if (detail.schemaVersion !== 3 || !position) return null;
  const form: TemplateForm = {
    name: detail.name,
    category: detail.family.categoryCode,
    type: detail.activityTypeCode,
    role: position.attendanceRoleCode,
    position: position.name,
    capacity: activity.capacity ?? undefined,
    duration: session.endOffsetMinutes,
    registration: activity.registrationModeCode ?? "open_apply",
    visibility: activity.visibilityCode ?? "internal",
    insurance: activity.requiresInsurance ?? false,
    description: activity.description ?? "",
    notes: activity.registrationNotes ?? ""
  };
  return canonical(templateDefinition(form)) === canonical(detail.definition)
    ? form
    : null;
}

export function distinctOptions(options: ActivityOption[]): ActivityOption[] {
  const counts = new Map<string, number>();
  for (const { label } of options)
    counts.set(label, (counts.get(label) ?? 0) + 1);
  return options.map(item => {
    if (counts.get(item.label) === 1) return item;
    const name =
      item.label === "救援" && item.code === "rescue"
        ? "大类"
        : item.label === "救援" && item.code === "rescue_mission"
          ? "具体行动"
          : item.code;
    return { ...item, label: item.label + "（" + name + "）" };
  });
}

export function templateNumber(row: Pick<TemplateSummary, "family">) {
  return row.family.id.slice(-8).toUpperCase();
}

export function templateLabel(
  row: Pick<TemplateSummary, "family" | "name" | "version">
) {
  const prefix = row.family.name === row.name ? "" : row.family.name + " · ";
  return (
    prefix + row.name + "（第 " + row.version + " 版） · " + templateNumber(row)
  );
}
