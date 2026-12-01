import { defineNodeSpec } from '@prosekit/core';

export type MentionKind = 'tag' | 'note';

export interface MentionPayload {
  kind: MentionKind;
  label: string;
  target: string;
  color?: string;
}

const MENTION_LABEL_MAX = 60;
const MENTION_TARGET_MAX = 500;
const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

interface MentionAttrs {
  kind: MentionKind;
  label: string;
  target: string;
  color: string;
}

// 外部 .mdrf 与粘贴内容里的属性不可信，超长或非法值会污染整个文档，所以在解析入口收口
const normalizeMentionAttrs = (source: {
  kind: string | null;
  label: string;
  target: string | null;
  color: string | null;
}): MentionAttrs | false => {
  const label = source.label.trim().slice(0, MENTION_LABEL_MAX);
  const target = (source.target ?? '').slice(0, MENTION_TARGET_MAX);
  if (!label || !target) return false;
  const color = source.color && HEX_COLOR_PATTERN.test(source.color) ? source.color : '';
  return { kind: source.kind === 'note' ? 'note' : 'tag', label, target, color };
};

export const mentionNode = defineNodeSpec({
  name: 'mention',
  inline: true,
  group: 'inline',
  atom: true,
  selectable: true,
  attrs: {
    kind: { default: 'tag' },
    label: { default: '' },
    target: { default: '' },
    color: { default: '' },
  },
  parseDOM: [
    {
      tag: 'span[data-mention]',
      getAttrs(dom) {
        const element = dom as HTMLElement;
        return normalizeMentionAttrs({
          kind: element.getAttribute('data-mention-kind'),
          label: element.textContent ?? '',
          target: element.getAttribute('data-mention-target'),
          color: element.getAttribute('data-mention-color'),
        });
      },
    },
  ],
  // 原子节点默认不产出文本，复制/导出纯文本时用 @ 标签补回可读内容
  leafText(node) {
    return `@${String(node.attrs.label ?? '')}`;
  },
  toDOM(node) {
    const { kind, label, target, color } = node.attrs as MentionAttrs;
    return [
      'span',
      {
        'data-mention': '',
        'data-mention-kind': kind,
        'data-mention-target': target,
        ...(color ? { 'data-mention-color': color } : {}),
        ...(color ? { style: `--md-mention-color: ${color}` } : {}),
        class: `md-mention md-mention-${kind}`,
        title: kind === 'tag' ? `标签：${label}` : `便签：${label}`,
      },
      label,
    ];
  },
});
