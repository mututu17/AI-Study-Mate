import { asset } from './basePath';

/**
 * 브라우저 알림·앱 배지·서비스 워커.
 * 서버가 없으므로 알림은 사이트 탭이 열려 있을 때만 보낼 수 있다(탭이 닫혀 있을 때의 푸시는 범위 밖).
 * 지원하지 않는 브라우저에서는 모두 조용히 생략한다.
 */

export const notificationsSupported = () => typeof window !== 'undefined' && 'Notification' in window;

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!notificationsSupported()) return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export async function showNotification(title: string, body: string): Promise<void> {
  if (!notificationsSupported() || Notification.permission !== 'granted') return;
  const options: NotificationOptions = { body, icon: asset('/icons/icon-192.png'), badge: asset('/icons/icon-192.png'), tag: 'vocab-review' };
  try {
    // 모바일 크롬 등은 서비스 워커를 통해서만 알림을 띄울 수 있다.
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) { await registration.showNotification(title, options); return; }
  } catch { /* 아래 방식으로 시도 */ }
  try {
    const notification = new Notification(title, options);
    notification.onclick = () => { window.focus(); notification.close(); };
  } catch { /* 지원하지 않는 환경 */ }
}

/** 설치한 앱 아이콘 배지에 복습 수 표시 (navigator.setAppBadge 지원 브라우저만) */
export function setAppBadge(count: number): void {
  const nav = navigator as Navigator & { setAppBadge?: (count?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  try {
    if (count > 0) nav.setAppBadge?.(count)?.catch(() => {});
    else nav.clearAppBadge?.()?.catch(() => {});
  } catch { /* 미지원 */ }
}

/** 홈 화면 설치(PWA)용 서비스 워커. 개발 서버에서는 캐시 문제를 피하려고 등록하지 않는다. */
export function registerServiceWorker(): void {
  if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register(asset('/sw.js'), { scope: asset('/') }).catch(() => {});
}
