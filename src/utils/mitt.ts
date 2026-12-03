import type { Emitter } from "mitt";
import type { RouteConfigs } from "@/layout/types";
import mitt from "mitt";

/** 全局公共事件需要在此处添加类型 */
type Events = {
  openPanel: string;
  tagOnClick: RouteConfigs;
  logoChange: boolean;
  tagViewsChange: string;
  changLayoutRoute: string;
  tagViewsTagsStyle: string;
};

export const emitter: Emitter<Events> = mitt<Events>();
