import { ref } from 'vue';

const APP_NOTICE_DURATION = 3000;

export const appNoticeMessage = ref('');
let hideTimer: number | undefined;

export function showAppNotice(message: string): void {
  if (hideTimer !== undefined) window.clearTimeout(hideTimer);
  appNoticeMessage.value = message;
  hideTimer = window.setTimeout(() => {
    hideTimer = undefined;
    appNoticeMessage.value = '';
  }, APP_NOTICE_DURATION);
}
