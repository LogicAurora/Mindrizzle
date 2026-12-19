import { isTauri } from '@tauri-apps/api/core';
import { error as logError } from '@tauri-apps/plugin-log';
import { definePlugin } from '@prosekit/core';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { DOMParser, Slice } from 'prosekit/pm/model';
import { Plugin, TextSelection } from 'prosekit/pm/state';
import type { Transaction } from 'prosekit/pm/state';
import type { EditorView } from 'prosekit/pm/view';

import { generateBlockUuid } from '../../../../../utils/blockUuid.ts';
import { getErrorMessage } from '../../../../../utils/getErrorMessage.ts';
import { createBlockFiles } from '../../../Sdk/blockFiles.ts';
import { embeddedBlockOf } from '../../../Sdk/blockRegistry.ts';
import { MAX_IMAGE_BYTES, imageExtensionOf } from '../../ImageBlock/imageConfig.ts';

const FETCH_TIMEOUT_MS = 8000;
const CODE_LANGUAGE_PATTERN = /(?:language|lang)-([\w+#.-]+)/i;
const DATA_URL_PATTERN = /^data:([^;,]+)(;base64)?,(.*)$/s;
const SUPPORTED_CODE_LANGUAGES = new Set([
  'plaintext',
  'javascript',
  'typescript',
  'python',
  'html',
  'css',
  'json',
  'sql',
  'cpp',
  'java',
  'go',
  'rust',
  'php',
]);
const CODE_LANGUAGE_ALIASES: Record<string, string> = {
  js: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  py: 'python',
  sh: 'plaintext',
  shell: 'plaintext',
  bash: 'plaintext',
  zsh: 'plaintext',
  md: 'plaintext',
  markdown: 'plaintext',
  yaml: 'plaintext',
  yml: 'plaintext',
  toml: 'plaintext',
  xml: 'html',
  svg: 'html',
};
const MARKDOWN_INLINE_TYPES = new Set(['strong', 'em', 'codespan', 'link', 'image', 'del', 'br']);
const EXTERNAL_EMBED_ATTRS = [
  'data-vue-component',
  'data-component-name',
  'data-props',
  'data-uuid',
  'data-width',
  'data-height',
  'data-node-view-root',
];

interface MarkdownToken {
  type: string;
  tokens?: MarkdownToken[];
}

interface ImageAsset {
  bytes: Uint8Array;
  mime: string;
}

interface PasteInput {
  html: string;
  text: string;
  isMarkdown: boolean;
  files: File[];
}

const logPasteFailure = (message: string, cause: unknown): void => {
  if (isTauri()) void logError(`${message}：${getErrorMessage(cause)}`);
};

const hasMarkdownInline = (tokens?: readonly MarkdownToken[]): boolean =>
  !!tokens?.some(
    (token) => MARKDOWN_INLINE_TYPES.has(token.type) || hasMarkdownInline(token.tokens),
  );

export const looksLikeMarkdown = (text: string): boolean => {
  if (!text.trim()) return false;
  const tokens = marked.lexer(text) as unknown as MarkdownToken[];
  return tokens.some((token) => {
    if (token.type === 'space') return false;
    if (token.type === 'paragraph' || token.type === 'text') return hasMarkdownInline(token.tokens);
    return true;
  });
};

const createEmbedElement = (
  nodeName: string,
  configOverrides: Record<string, unknown> = {},
  uuid = generateBlockUuid(),
): HTMLElement | null => {
  const definition = embeddedBlockOf(nodeName);
  const embed = definition?.embed;
  if (!definition || !embed) return null;
  const props = embed.toProps({ ...definition.defaultConfig(), ...configOverrides });
  const element = document.createElement('div');
  element.setAttribute('data-vue-component', '');
  element.setAttribute('data-component-name', nodeName);
  element.setAttribute('data-props', JSON.stringify(props));
  element.setAttribute('data-uuid', uuid);
  return element;
};

// 外部 HTML 里的嵌入标记可能伪造 uuid/props，先剥掉再由转换器重新生成
const stripExternalEmbedMarkers = (container: HTMLElement): void => {
  container.querySelectorAll('[data-vue-component], [data-node-view-root]').forEach((element) => {
    EXTERNAL_EMBED_ATTRS.forEach((name) => element.removeAttribute(name));
  });
};

const detectCodeLanguage = (className: string): string => {
  const matched = CODE_LANGUAGE_PATTERN.exec(className)?.[1]?.toLowerCase() ?? '';
  const language = CODE_LANGUAGE_ALIASES[matched] ?? matched;
  return SUPPORTED_CODE_LANGUAGES.has(language) ? language : 'plaintext';
};

const convertCodeBlocks = (container: HTMLElement): void => {
  container.querySelectorAll('pre').forEach((pre) => {
    const codeElement = pre.querySelector('code');
    const code = (codeElement ?? pre).textContent ?? '';
    const language = detectCodeLanguage(`${pre.className} ${codeElement?.className ?? ''}`);
    const embed = createEmbedElement('CodeBlock', { code, language });
    pre.replaceWith(embed ?? document.createTextNode(code));
  });
};

const normalizeCellText = (cell: Element): string =>
  (cell.textContent ?? '').replace(/\s+/g, ' ').trim();

const rowCellsOf = (row: Element): Element[] =>
  Array.from(row.children).filter((cell) => cell.tagName === 'TD' || cell.tagName === 'TH');

const hasTableHeader = (table: Element): boolean => {
  if (table.querySelector('thead')) return true;
  const firstRow = table.querySelector('tr');
  return !!firstRow && rowCellsOf(firstRow).some((cell) => cell.tagName === 'TH');
};

const convertTables = (container: HTMLElement): void => {
  container.querySelectorAll('table').forEach((table) => {
    if (table.parentElement?.closest('table')) return;
    const rows = Array.from(table.querySelectorAll('tr'))
      .filter((row) => row.closest('table') === table)
      .map((row) => rowCellsOf(row).map((cell) => normalizeCellText(cell)))
      .filter((row) => row.length > 0);
    if (!rows.length) {
      table.remove();
      return;
    }
    const embed = createEmbedElement('TableBlock', { rows, header: hasTableHeader(table) });
    table.replaceWith(
      embed ?? document.createTextNode(rows.map((row) => row.join(' ')).join('\n')),
    );
  });
};

const decodeDataUrl = (src: string): ImageAsset | null => {
  const matched = DATA_URL_PATTERN.exec(src);
  if (!matched) return null;
  const mime = matched[1].toLowerCase();
  if (!mime.startsWith('image/')) return null;
  try {
    const bytes = matched[2]
      ? Uint8Array.from(atob(matched[3]), (char) => char.charCodeAt(0))
      : new TextEncoder().encode(decodeURIComponent(matched[3]));
    return bytes.byteLength > MAX_IMAGE_BYTES ? null : { bytes, mime };
  } catch {
    return null;
  }
};

const fetchImageAsset = async (src: string): Promise<ImageAsset | null> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(src, { signal: controller.signal });
    if (!response.ok) return null;
    const mime = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!mime.startsWith('image/')) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.byteLength > MAX_IMAGE_BYTES ? null : { bytes, mime };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

const loadImageAsset = async (src: string): Promise<ImageAsset | null> => {
  if (src.startsWith('data:')) return decodeDataUrl(src);
  if (!/^https?:\/\//i.test(src) && !src.startsWith('blob:')) return null;
  return fetchImageAsset(src);
};

const createImageEmbed = async (src: string, alt: string): Promise<HTMLElement | null> => {
  const asset = await loadImageAsset(src);
  if (!asset) return null;
  const uuid = generateBlockUuid();
  const path = `image.${imageExtensionOf(asset.mime)}`;
  try {
    await createBlockFiles(uuid).write(path, asset.bytes);
  } catch (cause) {
    logPasteFailure('粘贴图片写入失败', cause);
    return null;
  }
  return createEmbedElement('ImageBlock', { path, mime: asset.mime, alt }, uuid);
};

const createImageFallback = (src: string, alt: string): HTMLElement => {
  const text = alt || (src.startsWith('data:') ? '图片' : src);
  if (!/^https?:\/\//i.test(src)) {
    const span = document.createElement('span');
    span.textContent = text;
    return span;
  }
  const anchor = document.createElement('a');
  anchor.href = src;
  anchor.textContent = text;
  return anchor;
};

const replaceImagesWithEmbeds = async (container: HTMLElement): Promise<void> => {
  const images = Array.from(container.querySelectorAll('img'));
  const converted = await Promise.all(
    images.map(async (img) => {
      const src = img.getAttribute('src')?.trim() ?? '';
      const alt = img.getAttribute('alt')?.trim() ?? '';
      return { img, src, alt, embed: src ? await createImageEmbed(src, alt) : null };
    }),
  );
  converted.forEach(({ img, src, alt, embed }) => {
    img.replaceWith(embed ?? createImageFallback(src, alt));
  });
};

const appendImageFileEmbeds = async (container: HTMLElement, files: File[]): Promise<void> => {
  for (const file of files) {
    if (file.size > MAX_IMAGE_BYTES) continue;
    const uuid = generateBlockUuid();
    const path = `image.${imageExtensionOf(file.type)}`;
    try {
      await createBlockFiles(uuid).write(path, new Uint8Array(await file.arrayBuffer()));
    } catch (cause) {
      logPasteFailure('粘贴图片保存失败', cause);
      continue;
    }
    const embed = createEmbedElement('ImageBlock', { path, mime: file.type, alt: file.name }, uuid);
    if (embed) container.appendChild(embed);
  }
};

const buildContainerFromHtml = (html: string): HTMLElement => {
  const container = document.createElement('div');
  container.innerHTML = DOMPurify.sanitize(html);
  stripExternalEmbedMarkers(container);
  convertCodeBlocks(container);
  convertTables(container);
  return container;
};

const markdownToHtml = (markdown: string): string =>
  marked.parse(markdown, { async: false, gfm: true, breaks: false }) as string;

const parseSliceFromContainer = (view: EditorView, container: HTMLElement): Slice | null => {
  const parser = DOMParser.fromSchema(view.state.schema);
  return parser.parseSlice(container, { context: view.state.selection.$from });
};

// 只有单个段落才允许按行内合并粘贴；标题/列表/嵌入块或多块内容都必须作为完整块插入，否则会被拆进当前段落
const normalizePastedSlice = (slice: Slice): Slice => {
  const firstNode = slice.content.firstChild;
  if (slice.content.childCount === 1 && firstNode?.type.name === 'paragraph') return slice;
  return new Slice(slice.content, 0, 0);
};

// 粘贴块后若文档末尾不是文本块，补一个空段落：既给光标落点，也保证拖出成块删掉节点后文档仍合法
const ensureTrailingParagraph = (tr: Transaction): void => {
  if (tr.doc.lastChild?.isTextblock) return;
  tr.insert(tr.doc.content.size, tr.doc.type.schema.nodes.paragraph.create());
  tr.setSelection(TextSelection.near(tr.doc.resolve(tr.doc.content.size), -1));
};

const dispatchSlice = (view: EditorView, slice: Slice): void => {
  if (view.isDestroyed || !slice.content.size) return;
  const tr = view.state.tr.replaceSelection(normalizePastedSlice(slice));
  ensureTrailingParagraph(tr);
  view.dispatch(tr.scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'));
  view.focus();
};

const runPaste = async (view: EditorView, input: PasteInput): Promise<void> => {
  const container = input.html
    ? buildContainerFromHtml(input.html)
    : input.isMarkdown
      ? buildContainerFromHtml(markdownToHtml(input.text))
      : document.createElement('div');
  await replaceImagesWithEmbeds(container);
  if (input.files.length) await appendImageFileEmbeds(container, input.files);
  const slice = parseSliceFromContainer(view, container);
  if (slice) dispatchSlice(view, slice);
};

const imageFilesOf = (clipboard: DataTransfer): File[] =>
  Array.from(clipboard.files).filter((file) => file.type.startsWith('image/'));

// VS Code 等 markdown 编辑器复制时会同时给语法高亮的 HTML 和纯文本，识别出 markdown 后要用纯文本
const hasRichHtmlContent = (html: string): boolean =>
  /<(?:table|pre|h[1-6]|ul|ol|li|blockquote|p|strong|em|b|i|a|code)[\s>]/i.test(html);

// 外部富文本/markdown 统一经 DOM 转换后直接插入，自带 data-pm-slice 的内部复制仍走默认流程
const handlePaste = (view: EditorView, event: ClipboardEvent): boolean => {
  const clipboard = event.clipboardData;
  if (!clipboard) return false;
  const rawHtml = clipboard.getData('text/html');
  if (rawHtml.includes('data-pm-slice')) return false;
  const html = rawHtml.trim() ? rawHtml : '';
  const text = clipboard.getData('text/plain');
  const useMarkdown = looksLikeMarkdown(text) && (!html || !hasRichHtmlContent(html));
  const useHtml = !!html && !useMarkdown;
  const files = useHtml || useMarkdown ? [] : imageFilesOf(clipboard);
  if (!useHtml && !useMarkdown && !files.length) return false;
  void runPaste(view, {
    html: useHtml ? html : '',
    text,
    isMarkdown: useMarkdown,
    files,
  }).catch((cause) => logPasteFailure('粘贴内容转换失败', cause));
  return true;
};

export const clipboardPastePlugin = definePlugin(
  () =>
    new Plugin({
      props: {
        handlePaste: (view, event) => handlePaste(view, event),
      },
    }),
);
