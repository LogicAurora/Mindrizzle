// 优先用原生 UUID；非安全上下文下 randomUUID 缺失，改用 CSPRNG 生成 UUID v4 形态
export const generateBlockUuid = (): string => {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

// 同一次复制/粘贴内同一旧 uuid 只换一次，重复引用仍指向同一份新数据
export const claimMappedUuid = (uuid: string, uuidMap: Map<string, string>): string => {
  const mapped = uuidMap.get(uuid);
  if (mapped) return mapped;
  const next = generateBlockUuid();
  uuidMap.set(uuid, next);
  return next;
};
