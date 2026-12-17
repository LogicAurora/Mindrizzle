<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { mdiChevronDown, mdiChevronUp, mdiFolderOutline } from '@mdi/js';

import NoteTagEditor from './NoteTagEditor.vue';
import {
  fileOperations,
  isValidNoteFileName,
  NOTE_FILE_NAME_MAX_LEN,
  NOTE_FILE_NAME_RULE_HINT,
  workspaceLocationOf,
  type NoteMeta,
  type WorkspaceLocation,
} from '../fileOperations';
import { loadWorkspaceState, workspaceDirectories } from '../utils/workspaceStore';
import { sanitizeTags } from '../utils/tagStore';

export interface SaveAsPayload {
  workspace: WorkspaceLocation;
  fileName: string;
  meta: NoteMeta;
}

const DESCRIPTION_MAX_LEN = 1000;
const NAME_CHECK_DELAY = 400;

const props = defineProps<{
  isOpen: boolean;
  defaultName: string;
  isSaving: boolean;
  errorMessage: string;
}>();

const emit = defineEmits<{
  'update:close': [value: { status: boolean }];
  submit: [payload: SaveAsPayload];
}>();

const dialog = ref(false);
const workspaceId = ref('default');
const fileName = ref('');
const description = ref('');
const tags = ref<string[]>([]);
const showMore = ref(false);
const nameError = ref<true | string>(true);
const formRef = ref();
let checkTimer: number | undefined;

const workspaceOptions = computed(() => [
  { id: 'default', title: '默认工作区', dir: undefined as string | undefined },
  ...workspaceDirectories.value.map((entry) => ({
    id: entry.id,
    title: entry.name,
    dir: entry.dir,
  })),
]);

const selectedDir = computed(
  () => workspaceOptions.value.find((option) => option.id === workspaceId.value)?.dir,
);

const descriptionRules = [(value: string) => value.length <= DESCRIPTION_MAX_LEN || '太长了'];
const fileRules = [() => nameError.value];

const checkName = (name: string) => {
  window.clearTimeout(checkTimer);
  if (!name) {
    nameError.value = '不可为空';
    return;
  }
  if (!isValidNoteFileName(name)) {
    nameError.value = NOTE_FILE_NAME_RULE_HINT;
    return;
  }
  nameError.value = true;
  checkTimer = window.setTimeout(async () => {
    try {
      const available = await fileOperations.isFileNameAvailable(
        name,
        workspaceLocationOf(selectedDir.value),
      );
      nameError.value = available ? true : '文件名已被占用';
    } catch {
      nameError.value = '校验失败，请重试';
    }
  }, NAME_CHECK_DELAY);
};

watch(fileName, checkName);
watch(selectedDir, () => checkName(fileName.value));

watch(
  () => props.isOpen,
  (isOpen) => {
    dialog.value = isOpen;
    if (!isOpen) return;
    fileName.value = props.defaultName;
    description.value = '';
    tags.value = [];
    workspaceId.value = 'default';
    showMore.value = false;
    nameError.value = true;
    void loadWorkspaceState();
  },
  { immediate: true },
);

watch(dialog, (isOpen) => {
  if (!isOpen) emit('update:close', { status: false });
});

async function submit(): Promise<void> {
  if (nameError.value !== true) return;
  if (!isValidNoteFileName(fileName.value)) {
    nameError.value = NOTE_FILE_NAME_RULE_HINT;
    return;
  }
  const { valid } = await formRef.value.validate();
  if (!valid) return;
  emit('submit', {
    workspace: workspaceLocationOf(selectedDir.value),
    fileName: fileName.value.trim(),
    meta: {
      title: fileName.value.trim(),
      description: description.value.trim(),
      tag: sanitizeTags(tags.value),
    },
  });
}
</script>

<template>
  <v-dialog v-model="dialog" max-width="520">
    <v-card>
      <v-card-title>另存为工作区文件</v-card-title>
      <v-card-text>
        <v-form ref="formRef">
          <v-select
            v-model="workspaceId"
            :items="workspaceOptions"
            item-title="title"
            item-value="id"
            label="工作区"
            :prepend-inner-icon="mdiFolderOutline"
            density="comfortable"
          />
          <v-text-field
            v-model="fileName"
            label="文件名"
            :counter="NOTE_FILE_NAME_MAX_LEN"
            :maxlength="NOTE_FILE_NAME_MAX_LEN"
            :rules="fileRules"
            density="comfortable"
            autofocus
          />
          <v-btn
            variant="text"
            size="small"
            :append-icon="showMore ? mdiChevronUp : mdiChevronDown"
            @click="showMore = !showMore"
          >
            更多（标签、描述）
          </v-btn>
          <template v-if="showMore">
            <NoteTagEditor v-model="tags" class="mt-2" />
            <v-textarea
              v-model="description"
              class="mt-2"
              label="描述"
              :counter="DESCRIPTION_MAX_LEN"
              :rules="descriptionRules"
              auto-grow
              density="comfortable"
            />
          </template>
        </v-form>
        <p v-if="errorMessage" class="text-error text-caption mt-2">{{ errorMessage }}</p>
      </v-card-text>
      <v-card-actions>
        <v-btn variant="text" @click="dialog = false">取消</v-btn>
        <v-spacer />
        <v-btn color="primary" variant="text" :loading="isSaving" @click="submit">另存</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
