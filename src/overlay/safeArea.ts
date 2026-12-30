/**
 * WXEngine 屏幕安全区域适配（见 docs/wxengine-js-bridge.md 的 device.getInfo().safeArea）。
 *
 * 原生桥返回 safeArea = { left, top, right, bottom }（单位 dp，即 CSS px）。
 * 这里把左侧 / 底部安全边距写入 CSS 变量 --safe-left / --safe-bottom，
 * 手机虚拟摇杆（src/styles/mobile.css 的 .joystick / .joystick-zone）通过它们避开刘海、挖孔与导航栏。
 *
 * 约定：非 WXEngine 环境，或 safeArea 为 null / undefined / 0 时完全不处理，
 * 摇杆保持 CSS 默认位置（left: 24px, bottom: 20px）；
 * safeArea 为对象时按其 left / bottom 设置（对应边为 0 则偏移 0px）。
 */

interface SafeAreaLike {
  left?: unknown;
  top?: unknown;
  right?: unknown;
  bottom?: unknown;
}

interface WxEngineDeviceInfoLike {
  safeArea?: SafeAreaLike | number | null;
}

interface WxEngineLike {
  device?: {
    getInfo?: () => Promise<WxEngineDeviceInfoLike | null | undefined>;
  };
  on?: (event: string, handler: () => void) => unknown;
}

declare global {
  interface Window {
    WxEngine?: WxEngineLike;
  }
}

function toInset(value: unknown): number {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : NaN;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * 应用安全区域到 CSS 变量：
 * - safeArea 为 null / undefined / 0：不处理（保持默认，不修改 CSS 变量）；
 * - 对象 / 正数：取 left 与 bottom 的正数边距，其余按 0px 写入（恢复默认）。
 */
export function applySafeArea(safeArea: unknown): void {
  if (safeArea === null || safeArea === undefined || safeArea === 0) {
    return;
  }
  let left = 0;
  let bottom = 0;
  if (typeof safeArea === 'number') {
    left = toInset(safeArea);
    bottom = toInset(safeArea);
  } else if (typeof safeArea === 'object') {
    const insets = safeArea as SafeAreaLike;
    left = toInset(insets.left);
    bottom = toInset(insets.bottom);
  } else {
    return;
  }
  // 对象有效（非 null / 0）时同时写入两边：某一侧为 0 时写 0px，
  // 这样横竖屏切换后安全区变化（例如刘海从左移到右侧）不会残留旧偏移
  const root = document.documentElement;
  root.style.setProperty('--safe-left', `${left}px`);
  root.style.setProperty('--safe-bottom', `${bottom}px`);
}

let safeAreaInitialized = false;

/**
 * 初始化安全区读取：调用 WxEngine.device.getInfo() 获取 safeArea 并应用；
 * 横竖屏切换（resize / orientationchange）与回到前台（lifecycle.resume）时重新读取。
 * 非 WXEngine 环境直接跳过；任何失败都静默忽略，不影响摇杆默认位置。
 */
export function initSafeArea(): void {
  if (safeAreaInitialized) {
    return;
  }
  safeAreaInitialized = true;

  const wx = window.WxEngine;
  if (!wx?.device?.getInfo) {
    return;
  }

  const refresh = (): void => {
    const device = window.WxEngine?.device;
    if (!device?.getInfo) {
      return;
    }
    Promise.resolve()
      .then(() => device.getInfo!())
      .then((info) => {
        if (info) {
          applySafeArea(info.safeArea);
        }
      })
      .catch(() => {
        /* 桥未连接 / 不支持：忽略，保持默认位置 */
      });
  };

  // 旋转屏幕时 resize / orientationchange 可能连续触发，做轻量防抖
  let timer: number | null = null;
  const scheduleRefresh = (): void => {
    if (timer !== null) {
      window.clearTimeout(timer);
    }
    timer = window.setTimeout(() => {
      timer = null;
      refresh();
    }, 150);
  };

  refresh();
  window.addEventListener('resize', scheduleRefresh);
  window.addEventListener('orientationchange', scheduleRefresh);
  wx.on?.('lifecycle.resume', scheduleRefresh);
}
