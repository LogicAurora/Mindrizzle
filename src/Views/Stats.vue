<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useTheme } from 'vuetify';
import { use } from 'echarts/core';
import { BarChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import VChart from 'vue-echarts';
import {
  mdiCalendarMonthOutline,
  mdiChartTimelineVariant,
  mdiFileDocumentOutline,
  mdiFire,
  mdiFolderMultipleOutline,
  mdiFormatListBulleted,
} from '@mdi/js';

import {
  loadFileActivity,
  type FileActivityEvent,
  type FileActivityKind,
} from '../utils/homeActivity';
import { loadWorkspaceState, workspaceDirectories, externalNotes } from '../utils/workspaceStore';
import { loadNoteSetEntries, type NoteSetEntry } from '../utils/noteSetStore';
import { loadTagLibrary, resolveTagColor, tagLibrary } from '../utils/tagStore';
import { getErrorMessage } from '../utils/getErrorMessage';

use([BarChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer]);

const HEATMAP_DAYS = 90;
const HEATMAP_MONTHS = 3;
const DAYS_PER_WEEK = 7;
const HEATMAP_LEVEL_MINS = [1, 3, 5, 7];
const HEATMAP_LEVEL_ALPHAS = [0.18, 0.38, 0.62, 1];
const HEATMAP_GAP = 4;
const HEATMAP_GROUP_GAP = 28;
const HEATMAP_MIN_CELL = 12;
const HEATMAP_MAX_CELL = 32;
// v-heatmap 自带左右各 12px 内边距与行头占位，算可用宽度时先扣掉
const HEATMAP_CHROME_WIDTH = 64;
// 沿用原热力图周一开头的行序，row-header 槽按行值取标签
const HEATMAP_ROWS = [1, 2, 3, 4, 5, 6, 0];
const HEATMAP_ROW_LABELS: Record<number, string> = { 1: '一', 3: '三', 5: '五' };
const MONTHS_TREND = 6;
const HOURS_PER_DAY = 24;
const TOP_TAG_LIMIT = 12;

const theme = useTheme();
const notes = ref<NoteSetEntry[]>([]);
const activity = ref<FileActivityEvent[]>([]);
const errorMessage = ref('');
const today = ref(new Date());
let todayTimer: number | undefined;

const hasActivity = computed(() => activity.value.length > 0);

const dateKey = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const activityByDay = computed(() => {
  const counts = new Map<string, Record<FileActivityKind, number>>();
  for (const event of activity.value) {
    const key = dateKey(new Date(event.timestamp));
    const day = counts.get(key) ?? { created: 0, modified: 0, deleted: 0 };
    day[event.kind] += 1;
    counts.set(key, day);
  }
  return counts;
});

const totalOf = (key: string): number => {
  const day = activityByDay.value.get(key);
  return day ? day.created + day.modified + day.deleted : 0;
};

interface HeatmapDay {
  date: Date;
  group: string;
  value: number | null;
  created: number;
  modified: number;
  deleted: number;
}

const buildHeatmapDay = (date: Date): HeatmapDay => {
  const group = `${date.getMonth() + 1}月`;
  const counts = activityByDay.value.get(dateKey(date)) ?? {
    created: 0,
    modified: 0,
    deleted: 0,
  };
  const isFuture = date.getTime() > today.value.getTime();
  const value = counts.created + counts.modified + counts.deleted;
  return {
    date,
    group,
    value: isFuture ? null : value,
    ...counts,
  };
};

// 覆盖完整月份，末尾补本月未到的日期，否则末列太窄会顶出月份标签
const heatmapDays = computed<HeatmapDay[]>(() => {
  const start = new Date(today.value.getFullYear(), today.value.getMonth() - HEATMAP_MONTHS + 1, 1);
  const end = new Date(today.value.getFullYear(), today.value.getMonth() + 1, 0);
  const days: HeatmapDay[] = [];
  const cursor = new Date(start);
  while (cursor <= end) {
    days.push(buildHeatmapDay(new Date(cursor)));
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
});

const heatmapThresholds = HEATMAP_LEVEL_MINS.map((min, index) => ({
  min,
  color: `rgba(var(--v-theme-primary), ${HEATMAP_LEVEL_ALPHAS[index]})`,
}));

const HEATMAP_LEGEND = { labels: ['少', '多'], cellSize: 12 };

const heatmapGroupBy = (item: Record<string, any>): string => String(item.group);

const heatmapItemRow = (item: Record<string, any>): number => (item.date as Date).getDay();

interface HeatmapMetrics {
  columns: number;
  overlaps: number;
  groups: number;
}

// 月份分组会让月初那列不足七天，组件按首列是否留空决定与前一组重叠一格
const heatmapMetrics = computed<HeatmapMetrics>(() => {
  const rowIndexByDay = new Map(HEATMAP_ROWS.map((day, index) => [day, index]));
  let columns = 0;
  let overlaps = 0;
  let currentGroup = '';
  let lastRowIndex = -1;
  for (const day of heatmapDays.value) {
    const rowIndex = rowIndexByDay.get(day.date.getDay()) ?? 0;
    if (day.group !== currentGroup) {
      // 首组没有前一组可重叠
      if (currentGroup && rowIndex > 0) overlaps += 1;
      currentGroup = day.group;
      columns += 1;
    } else if (rowIndex <= lastRowIndex) {
      columns += 1;
    }
    lastRowIndex = rowIndex;
  }
  const groups = new Set(heatmapDays.value.map((day) => day.group)).size;
  return { columns, overlaps, groups };
});

const heatmapWrapRef = ref<HTMLElement | null>(null);
const heatmapCellSize = ref(HEATMAP_MIN_CELL);
let heatmapResizeObserver: ResizeObserver | undefined;

function applyHeatmapCellSize() {
  const width = heatmapWrapRef.value?.clientWidth ?? 0;
  const { columns, overlaps, groups } = heatmapMetrics.value;
  if (!width || columns <= overlaps) return;
  const fixed = (columns - 1 - overlaps) * HEATMAP_GAP + (groups - 1) * HEATMAP_GROUP_GAP;
  const cell = Math.floor((width - HEATMAP_CHROME_WIDTH - fixed) / (columns - overlaps));
  heatmapCellSize.value = Math.min(HEATMAP_MAX_CELL, Math.max(HEATMAP_MIN_CELL, cell));
}

watch(heatmapMetrics, applyHeatmapCellSize);
watch(heatmapWrapRef, (element) => {
  heatmapResizeObserver?.disconnect();
  heatmapResizeObserver = undefined;
  if (!element) return;
  heatmapResizeObserver = new ResizeObserver(applyHeatmapCellSize);
  heatmapResizeObserver.observe(element);
  applyHeatmapCellSize();
});

const activeDays = computed(() => {
  let count = 0;
  const cursor = new Date(today.value);
  for (let i = 0; i < HEATMAP_DAYS; i += 1) {
    if (totalOf(dateKey(cursor)) > 0) count += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return count;
});

const weekActivityCount = computed(() => {
  let sum = 0;
  const cursor = new Date(today.value);
  for (let i = 0; i < DAYS_PER_WEEK; i += 1) {
    sum += totalOf(dateKey(cursor));
    cursor.setDate(cursor.getDate() - 1);
  }
  return sum;
});

const streak = computed(() => {
  let count = 0;
  const cursor = new Date(today.value);
  for (let i = 0; i < 366; i += 1) {
    const total = totalOf(dateKey(cursor));
    if (total > 0) count += 1;
    else if (i > 0) break;
    cursor.setDate(cursor.getDate() - 1);
  }
  return count;
});

const stats = computed(() => [
  { label: '全部笔记', value: `${notes.value.length}`, icon: mdiFileDocumentOutline },
  { label: '近 7 天操作', value: `${weekActivityCount.value}`, icon: mdiChartTimelineVariant },
  { label: '连续创作', value: `${streak.value} 天`, icon: mdiFire },
  { label: '近 90 天活跃', value: `${activeDays.value} 天`, icon: mdiCalendarMonthOutline },
]);

const tagCloud = computed(() => {
  const counts = new Map<string, number>();
  for (const note of notes.value) {
    for (const tag of note.tag) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...tagLibrary.value]
    .map((entry) => ({ ...entry, count: counts.get(entry.name) ?? 0 }))
    .filter((entry) => entry.count > 0)
    .sort((left, right) => right.count - left.count)
    .slice(0, TOP_TAG_LIMIT);
});

const workspaceSummary = computed(() => ({
  defaultCount: notes.value.filter((note) => !note.dir && !note.filePath && !note.draft).length,
  directories: workspaceDirectories.value.map((dir) => ({
    ...dir,
    count: notes.value.filter((note) => note.dir === dir.dir).length,
  })),
  externalCount: externalNotes.value.length,
}));

interface ChartColors {
  primary: string;
  success: string;
  error: string;
  info: string;
  onSurface: string;
}

// Vuetify 的 theme.global.current 在 computed 里追踪不稳，改成 ref + watch 显式刷新
const readChartColors = (): ChartColors => {
  const c = theme.current.value.colors;
  return {
    primary: String(c.primary ?? '#1867C0'),
    success: String(c.success ?? '#2E7D32'),
    error: String(c.error ?? '#D32F2F'),
    info: String(c.info ?? '#0288D1'),
    onSurface: String(c['on-surface'] ?? c['on-background'] ?? '#212121'),
  };
};

const chartColors = ref<ChartColors>(readChartColors());

watch(
  () => theme.global.name.value,
  () => {
    chartColors.value = readChartColors();
  },
);

// ECharts 各版本对 8 位 hex 支持不一致，统一输出 rgba()
const withAlpha = (hex: string, alpha: number): string => {
  if (!hex.startsWith('#')) return hex;
  const raw = hex.slice(1);
  const full =
    raw.length === 3
      ? raw
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : raw;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

const weeklyCompare = computed(() => {
  const labels: string[] = [];
  const thisWeek: number[] = [];
  const lastWeek: number[] = [];
  for (let i = 0; i < DAYS_PER_WEEK; i += 1) {
    const d = new Date(today.value);
    d.setDate(d.getDate() - (DAYS_PER_WEEK - 1 - i));
    labels.push(d.toLocaleDateString('zh-CN', { weekday: 'short' }));
    thisWeek.push(totalOf(dateKey(d)));
    const last = new Date(d);
    last.setDate(last.getDate() - DAYS_PER_WEEK);
    lastWeek.push(totalOf(dateKey(last)));
  }
  return { labels, thisWeek, lastWeek };
});

const weeklyOption = computed(() => {
  const c = chartColors.value;
  const data = weeklyCompare.value;
  const axisText = withAlpha(c.onSurface, 0.6);
  return {
    tooltip: { trigger: 'axis' },
    legend: {
      data: ['本周', '上周'],
      top: 4,
      right: 8,
      icon: 'roundRect',
      itemWidth: 10,
      itemHeight: 10,
      textStyle: { color: axisText, fontSize: 11 },
    },
    grid: { left: 36, right: 12, top: 36, bottom: 24 },
    xAxis: {
      type: 'category',
      data: data.labels,
      axisLine: { lineStyle: { color: withAlpha(c.onSurface, 0.18) } },
      axisLabel: { color: axisText, fontSize: 11 },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      axisLabel: { color: axisText, fontSize: 11 },
      splitLine: { lineStyle: { color: withAlpha(c.onSurface, 0.08) } },
    },
    series: [
      {
        name: '本周',
        type: 'bar',
        data: data.thisWeek,
        barWidth: 10,
        itemStyle: { color: c.primary, borderRadius: [3, 3, 0, 0] },
      },
      {
        name: '上周',
        type: 'bar',
        data: data.lastWeek,
        barWidth: 10,
        itemStyle: { color: withAlpha(c.primary, 0.3), borderRadius: [3, 3, 0, 0] },
      },
    ],
  };
});

const hourlyActivity = computed(() => {
  const counts = new Array<number>(HOURS_PER_DAY).fill(0);
  for (const event of activity.value) {
    counts[new Date(event.timestamp).getHours()] += 1;
  }
  return counts;
});

const hourlyOption = computed(() => {
  const c = chartColors.value;
  const axisText = withAlpha(c.onSurface, 0.6);
  return {
    tooltip: { trigger: 'axis' },
    grid: { left: 36, right: 12, top: 16, bottom: 24 },
    xAxis: {
      type: 'category',
      data: Array.from({ length: HOURS_PER_DAY }, (_, i) => `${i}`),
      axisLine: { lineStyle: { color: withAlpha(c.onSurface, 0.18) } },
      axisLabel: { color: axisText, fontSize: 10, interval: 3 },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      axisLabel: { color: axisText, fontSize: 11 },
      splitLine: { lineStyle: { color: withAlpha(c.onSurface, 0.08) } },
    },
    series: [
      {
        type: 'bar',
        data: hourlyActivity.value,
        barWidth: '60%',
        itemStyle: { color: c.info, borderRadius: [2, 2, 0, 0] },
      },
    ],
  };
});

const monthlyTrend = computed(() => {
  const months = Array.from({ length: MONTHS_TREND }, (_, i) => {
    const d = new Date(
      today.value.getFullYear(),
      today.value.getMonth() - (MONTHS_TREND - 1 - i),
      1,
    );
    return {
      label: d.toLocaleDateString('zh-CN', { month: 'short' }),
      created: 0,
      modified: 0,
      deleted: 0,
    };
  });
  for (const event of activity.value) {
    const d = new Date(event.timestamp);
    const monthDiff =
      (today.value.getFullYear() - d.getFullYear()) * 12 + today.value.getMonth() - d.getMonth();
    if (monthDiff < 0 || monthDiff >= MONTHS_TREND) continue;
    months[MONTHS_TREND - 1 - monthDiff][event.kind] += 1;
  }
  return months;
});

const monthlyOption = computed(() => {
  const c = chartColors.value;
  const data = monthlyTrend.value;
  const axisText = withAlpha(c.onSurface, 0.6);
  return {
    tooltip: { trigger: 'axis' },
    legend: {
      data: ['新建', '修改', '删除'],
      top: 4,
      right: 8,
      icon: 'roundRect',
      itemWidth: 10,
      itemHeight: 10,
      textStyle: { color: axisText, fontSize: 11 },
    },
    grid: { left: 36, right: 12, top: 36, bottom: 24 },
    xAxis: {
      type: 'category',
      data: data.map((m) => m.label),
      axisLine: { lineStyle: { color: withAlpha(c.onSurface, 0.18) } },
      axisLabel: { color: axisText, fontSize: 11 },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      axisLabel: { color: axisText, fontSize: 11 },
      splitLine: { lineStyle: { color: withAlpha(c.onSurface, 0.08) } },
    },
    series: [
      {
        name: '新建',
        type: 'bar',
        stack: 'total',
        data: data.map((m) => m.created),
        barWidth: 16,
        itemStyle: { color: c.success },
      },
      {
        name: '修改',
        type: 'bar',
        stack: 'total',
        data: data.map((m) => m.modified),
        itemStyle: { color: c.primary },
      },
      {
        name: '删除',
        type: 'bar',
        stack: 'total',
        data: data.map((m) => m.deleted),
        itemStyle: { color: c.error, borderRadius: [3, 3, 0, 0] },
      },
    ],
  };
});

async function loadStatsData() {
  errorMessage.value = '';
  try {
    await Promise.all([loadWorkspaceState(), loadTagLibrary()]);
    const directories = [undefined, ...workspaceDirectories.value.map((dir) => dir.dir)];
    const entries = await Promise.all(
      directories.map((directory) => loadNoteSetEntries(directory)),
    );
    notes.value = entries.flat();
    activity.value = loadFileActivity();
  } catch (error) {
    errorMessage.value = `统计数据加载失败：${getErrorMessage(error)}`;
  }
}

onMounted(() => {
  void loadStatsData();
  todayTimer = window.setInterval(() => {
    const now = new Date();
    if (dateKey(now) !== dateKey(today.value)) today.value = now;
  }, 60_000);
});

onBeforeUnmount(() => {
  heatmapResizeObserver?.disconnect();
  if (todayTimer !== undefined) window.clearInterval(todayTimer);
});
</script>

<template>
  <v-sheet class="stats-page" elevation="0">
    <v-snackbar v-if="errorMessage" color="error" timeout="4000" location="bottom">
      {{ errorMessage }}
    </v-snackbar>
    <v-container fluid class="stats-container pa-4 pa-md-6">
      <v-row density="compact" class="mb-2">
        <v-col v-for="stat in stats" :key="stat.label" cols="6" sm="3">
          <v-card variant="flat" border rounded="lg">
            <div class="d-flex align-center ga-3 pa-3">
              <v-avatar color="primary" variant="tonal" rounded="lg" size="36">
                <v-icon :icon="stat.icon" size="20" />
              </v-avatar>
              <div>
                <div class="text-h6 font-weight-bold">{{ stat.value }}</div>
                <div class="text-caption text-medium-emphasis">{{ stat.label }}</div>
              </div>
            </div>
          </v-card>
        </v-col>
      </v-row>

      <v-row density="compact">
        <v-col cols="12" md="8" class="d-flex flex-column ga-4">
          <v-card variant="flat" border rounded="lg">
            <v-card-item>
              <template #prepend>
                <v-avatar color="info" variant="tonal" rounded="lg">
                  <v-icon :icon="mdiChartTimelineVariant" />
                </v-avatar>
              </template>
              <v-card-title>文件活动</v-card-title>
              <v-card-subtitle>本周对比 · 活跃时段 · 月度趋势</v-card-subtitle>
            </v-card-item>
            <v-card-text class="pt-0">
              <template v-if="hasActivity">
                <div class="text-caption text-medium-emphasis mb-1">本周 vs 上周</div>
                <VChart :option="weeklyOption" autoresize class="chart chart--tall" />
                <v-divider class="my-3" />
                <div class="text-caption text-medium-emphasis mb-1">24 小时活跃时段</div>
                <VChart :option="hourlyOption" autoresize class="chart" />
                <v-divider class="my-3" />
                <div class="text-caption text-medium-emphasis mb-1">近 6 月操作趋势</div>
                <VChart :option="monthlyOption" autoresize class="chart chart--tall" />
              </template>
              <v-empty-state
                v-else
                :icon="mdiChartTimelineVariant"
                title="还没有文件活动"
                text="新建或编辑笔记后，这里会记录本设备的操作"
              />
            </v-card-text>
          </v-card>
        </v-col>

        <v-col cols="12" md="4" class="d-flex flex-column ga-4">
          <v-card variant="flat" border rounded="lg">
            <v-card-item>
              <template #prepend>
                <v-avatar color="success" variant="tonal" rounded="lg">
                  <v-icon :icon="mdiCalendarMonthOutline" />
                </v-avatar>
              </template>
              <v-card-title>创作热力图</v-card-title>
              <v-card-subtitle>近 3 个月的文件活动</v-card-subtitle>
            </v-card-item>
            <v-card-text class="pt-0">
              <div v-if="hasActivity" ref="heatmapWrapRef">
                <v-heatmap
                  :items="heatmapDays"
                  :rows="HEATMAP_ROWS"
                  :group-by="heatmapGroupBy"
                  :item-row="heatmapItemRow"
                  :thresholds="heatmapThresholds"
                  :legend="HEATMAP_LEGEND"
                  :cell-size="heatmapCellSize"
                  :gap="HEATMAP_GAP"
                  :group-gap="HEATMAP_GROUP_GAP"
                  :rounded="4"
                  empty-color="rgba(var(--v-theme-on-surface), 0.07)"
                  style="max-width: 100%"
                  hover
                  role="img"
                  aria-label="近 3 个月文件活动热力图"
                >
                  <template #row-header="{ row }">
                    {{ HEATMAP_ROW_LABELS[row] ?? '' }}
                  </template>
                  <template #cell="{ item }">
                    <v-menu
                      :close-delay="0"
                      :open-delay="400"
                      activator="parent"
                      location="bottom"
                      open-on-hover
                    >
                      <v-card min-width="220" rounded="lg">
                        <v-card-text>
                          <div class="text-body-1 mb-3">
                            {{ item.raw.date.toLocaleDateString('zh-CN') }}
                          </div>
                          <div class="text-caption text-medium-emphasis">文件操作</div>
                          <div class="d-flex align-center ga-2 mt-1">
                            <div
                              :style="{
                                background: item.color,
                                width: '14px',
                                height: '14px',
                                borderRadius: '2px',
                              }"
                            />
                            <span class="text-h6">{{ item.value ?? 0 }}</span>
                          </div>
                          <div class="text-caption text-medium-emphasis mt-2">
                            新建 {{ item.raw.created }} · 修改 {{ item.raw.modified }} · 删除
                            {{ item.raw.deleted }}
                          </div>
                        </v-card-text>
                      </v-card>
                    </v-menu>
                  </template>
                </v-heatmap>
              </div>
              <v-empty-state
                v-else
                :icon="mdiCalendarMonthOutline"
                title="暂无热力图"
                text="产生文件操作后开始绘制"
              />
            </v-card-text>
          </v-card>

          <v-card variant="flat" border rounded="lg">
            <v-card-item>
              <template #prepend>
                <v-avatar color="info" variant="tonal" rounded="lg">
                  <v-icon :icon="mdiFormatListBulleted" />
                </v-avatar>
              </template>
              <v-card-title>标签分布</v-card-title>
              <v-card-subtitle>点击标签筛选便签</v-card-subtitle>
            </v-card-item>
            <v-card-text class="pt-0">
              <div v-if="tagCloud.length" class="d-flex flex-wrap ga-2">
                <v-chip
                  v-for="tag in tagCloud"
                  :key="tag.name"
                  :color="resolveTagColor(tag.name)"
                  variant="tonal"
                  :to="{ path: '/set', query: { tags: tag.name } }"
                >
                  {{ tag.name }}
                  <span class="text-caption ms-1">[ {{ tag.count }} ]</span>
                </v-chip>
              </div>
              <v-empty-state
                v-else
                :icon="mdiFormatListBulleted"
                title="还没有标签"
                text="给笔记打上标签后会显示在这里"
              />
            </v-card-text>
          </v-card>

          <v-card variant="flat" border rounded="lg">
            <v-card-item>
              <template #prepend>
                <v-avatar color="primary" variant="tonal" rounded="lg">
                  <v-icon :icon="mdiFolderMultipleOutline" />
                </v-avatar>
              </template>
              <v-card-title>工作区汇总</v-card-title>
              <v-card-subtitle>
                默认 {{ workspaceSummary.defaultCount }} 篇 · 外部
                {{ workspaceSummary.externalCount }} 个
              </v-card-subtitle>
            </v-card-item>
            <v-card-text class="pt-0">
              <v-list density="compact" class="pa-0">
                <v-list-item
                  v-for="dir in workspaceSummary.directories"
                  :key="dir.id"
                  rounded="lg"
                  :to="{ path: '/set', query: { workspace: dir.dir } }"
                >
                  <v-list-item-title>{{ dir.name }}</v-list-item-title>
                  <v-list-item-subtitle>{{ dir.count }} 篇 · {{ dir.dir }}</v-list-item-subtitle>
                </v-list-item>
              </v-list>
              <v-btn variant="text" size="small" to="/workspaces" block class="mt-2">
                管理全部工作区
              </v-btn>
            </v-card-text>
          </v-card>
        </v-col>
      </v-row>
    </v-container>
  </v-sheet>
</template>

<style scoped>
.stats-container {
  max-width: 1400px;
  margin: 0 auto;
}

.chart {
  width: 100%;
  height: 200px;
}

.chart--tall {
  height: 240px;
}
</style>
