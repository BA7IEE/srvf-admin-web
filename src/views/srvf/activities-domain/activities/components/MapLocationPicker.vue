<script setup lang="ts">
import { friendlyText } from "@/api/srvf-error";
import { nextTick, onBeforeUnmount, ref } from "vue";
import {
  mapConfigured,
  openLocationMap,
  type LocationMap,
  type MapCoordinateSystem,
  type MapLocation,
  type MapSearchResult
} from "./amap-picker";

const props = defineProps<{
  address: string;
  longitude?: number | null;
  latitude?: number | null;
  coordinateSystem?: MapCoordinateSystem;
}>();
const emit = defineEmits<{ select: [location: MapLocation] }>();
const open = ref(false);
const ready = ref(false);
const place = ref<MapLocation | null>(null);
const notice = ref("");
const query = ref("");
const results = ref<MapSearchResult[]>([]);
const searching = ref(false);
const container = ref<HTMLDivElement>();
let map: LocationMap | undefined;
let generation = 0;
let searchGeneration = 0;

function close() {
  generation++;
  searchGeneration++;
  map?.destroy();
  map = undefined;
  open.value = false;
  ready.value = false;
  searching.value = false;
}
onBeforeUnmount(close);

async function start() {
  open.value = true;
  place.value = null;
  results.value = [];
  notice.value = "正在加载地图";
  query.value = props.address;
  const request = ++generation;
  await nextTick();
  if (!container.value) return;
  try {
    const instance = await openLocationMap(
      container.value,
      props,
      (selection, message) => {
        if (request !== generation) return;
        place.value = selection;
        notice.value = message ?? "";
      }
    );
    if (request !== generation) {
      instance.destroy();
      return;
    }
    map = instance;
    ready.value = true;
  } catch (error) {
    if (request === generation)
      notice.value = friendlyText(
        (error as Error)?.message,
        "暂时无法读取地图信息，请稍后再试。"
      );
  }
}

async function search() {
  if (!map || !query.value.trim()) return;
  const request = ++searchGeneration;
  searching.value = true;
  results.value = [];
  try {
    const matches = await map.search(query.value.trim());
    if (request !== searchGeneration) return;
    results.value = matches;
    if (matches.length === 1) map?.select(matches[0]);
    else
      notice.value = matches.length
        ? "请选择搜索结果"
        : "没有找到这个地点，请换个关键词";
  } catch (error) {
    if (request === searchGeneration)
      notice.value = friendlyText(
        (error as Error)?.message,
        "暂时无法读取地图信息，请稍后再试。"
      );
  } finally {
    if (request === searchGeneration) searching.value = false;
  }
}

function select(result: MapSearchResult) {
  map?.select(result);
  results.value = [];
}

function confirm() {
  if (!place.value) return;
  emit("select", place.value);
  close();
}
</script>

<template>
  <div>
    <p v-if="!mapConfigured()" class="text-sm text-gray-500">
      地图暂不可用，请选择常用地点或稍后再试。
    </p>
    <el-button v-else type="primary" plain @click="open ? close() : start()">
      {{ open ? "关闭地图" : "地图选点" }}
    </el-button>
    <section v-if="open" class="mt-2 space-y-2" aria-label="选择地点">
      <div class="flex gap-2">
        <el-input
          v-model="query"
          aria-label="搜索地点"
          placeholder="输入地名"
          @keydown.enter.prevent="search"
        />
        <el-button
          :disabled="!ready || !query.trim()"
          :loading="searching"
          @click="search"
        >
          搜索
        </el-button>
      </div>
      <ul v-if="results.length > 1" class="max-h-36 overflow-auto">
        <li v-for="result in results" :key="result.id">
          <el-button link type="primary" @click="select(result)">
            {{ result.label }} {{ result.address }}
          </el-button>
        </li>
      </ul>
      <div ref="container" class="h-64 w-full overflow-hidden rounded" />
      <p role="status">
        {{ notice || place?.address || "点击地图或拖动图钉微调" }}
      </p>
      <div class="flex gap-2">
        <el-button :disabled="!ready" @click="map?.locate()"
          >使用当前位置</el-button
        >
        <el-button :disabled="!place" type="primary" @click="confirm"
          >使用这个地点</el-button
        >
      </div>
    </section>
  </div>
</template>
