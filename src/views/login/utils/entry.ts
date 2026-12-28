import { prepareWecomReturn } from "./wecomReturn";

// 打包后静态依赖可能先初始化路由并记录原片段。清理完成后才载入原启动模块。
if (prepareWecomReturn()) void import("../../../main");
