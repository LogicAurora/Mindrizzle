import { isTauri } from '@tauri-apps/api/core';
import { error as logError } from '@tauri-apps/plugin-log';
import { definePasteRule, definePlugin } from '@prosekit/core';
import { Fragment, Slice } from 'prosekit/pm/model';
import type { Node as ProseMirrorNode } from 'prosekit/pm/model';
import { Plugin } from 'prosekit/pm/state';
import type { EditorView } from 'prosekit/pm/view';

import { claimMappedUuid } from '../../../../../utils/blockUuid.ts';
import {
  copyComponentFiles,
  isValidComponentUuid,
} from '../../../../../utils/componentDataStore.ts';
import { getErrorMessage } from '../../../../../utils/getErrorMessage.ts';
import { getCurrentNote, type CurrentNoteRef } from '../../../../../utils/noteContext.ts';

// 跨笔记粘贴要按复制时的笔记找组件目录，uuid 在目标笔记里查不到来源
const embedSources = new Map<string, CurrentNoteRef>();

const remapPastedNode = (node: ProseMirrorNode, uuidMap: Map<string, string>): ProseMirrorNode => {
  if (node.type.name === 'vueComponent') {
    const uuid = node.attrs.uuid;
    if (typeof uuid !== 'string' || !isValidComponentUuid(uuid)) return node;
    const next = claimMappedUuid(uuid, uuidMap);
    return node.type.create({ ...node.attrs, uuid: next }, null, node.marks);
  }
  if (node.isLeaf) return node;
  const children: ProseMirrorNode[] = [];
  node.forEach((child) => children.push(remapPastedNode(child, uuidMap)));
  return node.copy(Fragment.fromArray(children));
};

const collectEmbedUuids = (fragment: Fragment, uuids: string[]): void => {
  fragment.forEach((node) => {
    const uuid = node.type.name === 'vueComponent' ? node.attrs.uuid : null;
    if (typeof uuid === 'string' && isValidComponentUuid(uuid)) uuids.push(uuid);
    if (!node.isLeaf) collectEmbedUuids(node.content, uuids);
  });
};

const recordEmbedSources = (view: EditorView): void => {
  const source = { ...getCurrentNote() };
  const uuids: string[] = [];
  collectEmbedUuids(view.state.selection.content().content, uuids);
  uuids.forEach((uuid) => embedSources.set(uuid, source));
};

const copyEmbedAssets = (uuidMap: Map<string, string>): void => {
  uuidMap.forEach((target, source) => {
    void copyComponentFiles(source, target, embedSources.get(source)).catch((cause: unknown) => {
      if (isTauri()) void logError(`粘贴行内组件数据失败：${getErrorMessage(cause)}`);
    });
  });
};

// 剪贴板节点从 data-uuid 还原 uuid，不换新会和源节点共用同一个组件数据目录
const remapPastedSlice = (slice: Slice): Slice => {
  const uuidMap = new Map<string, string>();
  const children: ProseMirrorNode[] = [];
  slice.content.forEach((node) => children.push(remapPastedNode(node, uuidMap)));
  if (!uuidMap.size) return slice;
  copyEmbedAssets(uuidMap);
  return new Slice(Fragment.fromArray(children), slice.openStart, slice.openEnd);
};

export const embedPasteRule = definePasteRule({
  // 编辑器内拖拽是节点搬家，沿用原 uuid；只有剪贴板粘贴才需要独立目录
  handler: ({ slice, view }) => (view.dragging ? slice : remapPastedSlice(slice)),
});

export const embedCopySourcePlugin = definePlugin(
  () =>
    new Plugin({
      props: {
        handleDOMEvents: {
          copy: (view) => {
            recordEmbedSources(view);
            return false;
          },
          cut: (view) => {
            recordEmbedSources(view);
            return false;
          },
        },
      },
    }),
);
