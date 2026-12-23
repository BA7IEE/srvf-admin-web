import type { Router } from "vue-router";

type CycleSource =
  | { kind: "overview"; cycleId: string }
  | { kind: "list"; cycleId: string; page: number; pageSize: number };

const sourceRoutes = {
  overview: "SrvfRecruitmentOverview",
  list: "SrvfRecruitmentCycles"
} as const;
const cockpitRoute = "SrvfRecruitmentCycleCockpit";

// History state survives reload. A new document must not trust the old source.
const documentKey = crypto.getRandomValues(new Uint32Array(4)).join("-");

type Visit = {
  documentKey: string;
  source: CycleSource;
  sourceLocation: string;
  sourcePosition: number;
};

export function openRecruitmentCycle(
  router: Router,
  source: CycleSource,
  status?: string
) {
  const history = router.options.history;
  const route = router.currentRoute.value;
  const target = {
    name: cockpitRoute,
    params: { id: source.cycleId },
    ...(status ? { query: { status } } : {})
  };

  if (route.name !== sourceRoutes[source.kind]) return router.push(target);

  const visit: Visit = {
    documentKey,
    source,
    sourceLocation: route.fullPath,
    sourcePosition: Number(history.state.position)
  };
  // Save the source entry as well so native Back restores its context.
  history.replace(route.fullPath, { recruitmentSource: visit });
  return router.push({ ...target, state: { recruitmentDetail: visit } });
}

export function recruitmentSourceAt(router: Router) {
  const { recruitmentSource, position } = router.options.history.state;
  const visit = recruitmentSource as Visit | undefined;
  const route = router.currentRoute.value;
  if (
    visit?.documentKey === documentKey &&
    visit.sourcePosition === position &&
    visit.sourceLocation === route.fullPath &&
    route.name === sourceRoutes[visit.source.kind]
  ) {
    return visit.source;
  }
}

export function recruitmentReturnSource(router: Router) {
  const { recruitmentDetail, position, back } = router.options.history.state;
  const visit = recruitmentDetail as Visit | undefined;
  const route = router.currentRoute.value;
  if (
    visit?.documentKey === documentKey &&
    position === visit.sourcePosition + 1 &&
    back === visit.sourceLocation &&
    route.name === cockpitRoute &&
    route.params.id === visit.source.cycleId &&
    router.resolve(visit.sourceLocation).name ===
      sourceRoutes[visit.source.kind]
  ) {
    return visit.source;
  }
}
