/** 触屏能力检测 */
export function isTouchDevice(): boolean {
  return navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
}

/**
 * 手机模式判断：
 * - 手机 UA（含 iPadOS 13+ 伪装成 Mac + 多点触控）
 * - 或主输入为触摸/不可悬停（hover:none + pointer:coarse）
 * - 且具备触控能力、短边 ≤ 1024
 * 桌面触屏超极本一般 hover 可用且 UA 非移动端，不会被误判。
 */
export function isMobileMode(): boolean {
  const ua = navigator.userAgent;
  const uaData = (
    navigator as Navigator & { userAgentData?: { mobile?: boolean } }
  ).userAgentData;

  const mobileUA =
    uaData?.mobile === true ||
    /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|Windows Phone/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  const coarsePointer =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(hover: none) and (pointer: coarse)').matches;

  const touchCapable = isTouchDevice();
  const shortSide = Math.min(window.innerWidth, window.innerHeight);

  return (mobileUA || coarsePointer) && touchCapable && shortSide <= 1024;
}
