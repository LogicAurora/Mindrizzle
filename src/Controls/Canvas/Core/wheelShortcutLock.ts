import { ref } from 'vue';

// 选项清单/网格展开期间冻结滚轮的快捷切换，滚轮留给列表滚动，避免误切换
const lockedCount = ref(0);

export const isWheelShortcutLocked = (): boolean => lockedCount.value > 0;

export const lockWheelShortcuts = () => {
  lockedCount.value += 1;
};

export const unlockWheelShortcuts = () => {
  if (lockedCount.value > 0) lockedCount.value -= 1;
};
