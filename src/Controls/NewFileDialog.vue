<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { error as LogError } from '@tauri-apps/plugin-log';

import {
  fileOperations,
  isValidNoteFileName,
  NOTE_FILE_NAME_RULE_HINT,
  workspaceLocationOf,
} from '../fileOperations';
import { getErrorMessage } from '../utils/getErrorMessage';
import { invalidateNoteSetEntries } from '../utils/noteSetStore';
import { useOpenNote } from '../utils/useOpenNote';

const props = defineProps<{ isOpen: boolean; dir?: string }>();
const emit = defineEmits<{ 'update:close': [value: { status: boolean }] }>();

const dialog = ref(false);
const title = ref('');
const description = ref('');
const fileName = ref('');
const fileNameAsyncError = ref<true | string>(true);
const infoForm = ref();
const openNote = useOpenNote();

watch(
  () => props.isOpen,
  (newVal) => {
    dialog.value = newVal;
  },
  { immediate: true },
);

watch(dialog, (newVal) => {
  if (!newVal) emit('update:close', { status: false });
});

const shortRules = [(v: unknown) => !!v || '不可为空', (v: string) => v.length <= 30 || '太长了'];
const longRules = [(v: string) => v.length <= 1000 || '太长了'];
// Vuetify 规则以 true 通过、字符串为错误提示
const fileRules = [() => fileNameAsyncError.value];

const FILE_NAME_CHECK_DEBOUNCE_MS = 500;
let debounceTimer: number | null = null;

async function checkFileName(name: string) {
  if (!name) {
    fileNameAsyncError.value = true;
    return;
  }
  if (!isValidNoteFileName(name)) {
    fileNameAsyncError.value = NOTE_FILE_NAME_RULE_HINT;
    return;
  }
  try {
    const workspace = workspaceLocationOf(props.dir);
    const valid = await fileOperations.isFileNameAvailable(name, workspace);
    fileNameAsyncError.value = valid ? true : '文件名已被占用';
  } catch {
    fileNameAsyncError.value = '校验失败，请重试';
  }
}

const debouncedCheck = (name: string) => {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = window.setTimeout(() => checkFileName(name), FILE_NAME_CHECK_DEBOUNCE_MS);
};

watch(fileName, debouncedCheck);

onBeforeUnmount(() => {
  if (debounceTimer) clearTimeout(debounceTimer);
});

async function submit() {
  const { valid } = await infoForm.value.validate();
  if (!valid) return;

  try {
    const workspace = workspaceLocationOf(props.dir);
    const createdFileName = await fileOperations.createNote({
      meta: {
        title: title.value,
        description: description.value,
        tag: ['新笔记'],
      },
      fileName: fileName.value,
      workspace,
    });
    dialog.value = false;
    invalidateNoteSetEntries();
    await openNote({ kind: 'workspace', fileName: createdFileName, workspace });
  } catch (error) {
    LogError(getErrorMessage(error));
  }
}
</script>
<template>
  <v-dialog v-model="dialog" max-width="500">
    <v-card>
      <v-card-title>新建便签</v-card-title>
      <v-card-text>
        <v-form ref="infoForm">
          <v-text-field v-model="title" :counter="30" :rules="shortRules" label="标题" />
          <v-textarea
            v-model="description"
            :counter="1000"
            :rules="longRules"
            label="描述"
            auto-grow
          />
          <v-text-field
            v-model="fileName"
            :counter="30"
            :rules="fileRules"
            label="文件名（可选）"
            hint="留空则自动生成"
            persistent-hint
          />
        </v-form>
      </v-card-text>

      <v-card-actions>
        <v-btn color="error" variant="text" @click="dialog = false">取消</v-btn>
        <v-spacer />
        <v-btn color="primary" variant="text" @click="submit()">提交</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
