/**
 * 手机模式高频操控层（原生 DOM，保持独立于 Vue）：
 * - 左下大范围触控区 + 浮动虚拟摇杆：左下区域任意位置按下即可操作，松手后底座平滑回到默认位置；
 * - 右下攻击按钮：按住连发，松手 / 取消时复位。
 * 游戏内核每帧直接读取 joystickX / joystickY / attackHeld，不经过响应式系统。
 */
const JOYSTICK_KNOB_RADIUS = 25;

export class MobileControls {
  /** 摇杆水平 / 垂直方向（约 -1~1，右为 +X、下为 +Y） */
  joystickX = 0;
  joystickY = 0;
  /** 攻击按钮是否按住（按住连发） */
  attackHeld = false;

  private readonly joystickZoneEl = document.getElementById('joystick-zone');
  private readonly joystickEl = document.getElementById('joystick');
  private readonly joystickKnobEl = document.getElementById('joystick-knob');
  private readonly attackBtnEl = document.getElementById('attack-btn');
  private joystickPointerId: number | null = null;
  private joystickOriginX = 0;
  private joystickOriginY = 0;

  constructor() {
    this.bindJoystick();
    this.bindAttackButton();
  }

  /** 重置摇杆与攻击按钮（击毁、游戏结束、重新开始等时机调用） */
  reset(): void {
    this.resetJoystick();
    this.attackHeld = false;
    this.attackBtnEl?.classList.remove('pressed');
  }

  private bindJoystick(): void {
    const zone = this.joystickZoneEl;
    if (!zone) {
      return;
    }
    zone.addEventListener('pointerdown', (event) => {
      if (!document.documentElement.classList.contains('is-mobile')) {
        return;
      }
      event.preventDefault();
      this.joystickPointerId = event.pointerId;
      this.joystickEl?.classList.add('active');
      zone.setPointerCapture(event.pointerId);
      this.beginJoystick(event.clientX, event.clientY);
    });
    zone.addEventListener('pointermove', (event) => {
      if (this.joystickPointerId !== event.pointerId) {
        return;
      }
      event.preventDefault();
      this.updateFromPointer(event.clientX, event.clientY);
    });
    const endJoystick = (event: PointerEvent): void => {
      if (this.joystickPointerId !== event.pointerId) {
        return;
      }
      if (zone.hasPointerCapture(event.pointerId)) {
        zone.releasePointerCapture(event.pointerId);
      }
      this.resetJoystick();
    };
    zone.addEventListener('pointerup', endJoystick);
    zone.addEventListener('pointercancel', endJoystick);
    zone.addEventListener('lostpointercapture', () => {
      if (this.joystickPointerId !== null) {
        this.resetJoystick();
      }
    });
  }

  private bindAttackButton(): void {
    const button = this.attackBtnEl;
    if (!button) {
      return;
    }
    button.addEventListener('pointerdown', (event) => {
      if (!document.documentElement.classList.contains('is-mobile')) {
        return;
      }
      event.preventDefault();
      this.attackHeld = true;
      button.classList.add('pressed');
      button.setPointerCapture(event.pointerId);
    });
    const endAttack = (event: PointerEvent): void => {
      if (button.hasPointerCapture(event.pointerId)) {
        button.releasePointerCapture(event.pointerId);
      }
      this.attackHeld = false;
      button.classList.remove('pressed');
    };
    button.addEventListener('pointerup', endAttack);
    button.addEventListener('pointercancel', endAttack);
    button.addEventListener('lostpointercapture', () => {
      this.attackHeld = false;
      button.classList.remove('pressed');
    });
  }

  /** 手指按下：摇杆底座移动到触点位置（拖动时底座跟随起点，松手后回到左下角默认位置） */
  private beginJoystick(clientX: number, clientY: number): void {
    const joystickEl = this.joystickEl;
    if (!joystickEl) {
      return;
    }
    const defaultCenterX = joystickEl.offsetLeft + joystickEl.offsetWidth / 2;
    const defaultCenterY = joystickEl.offsetTop + joystickEl.offsetHeight / 2;
    this.joystickOriginX = clientX;
    this.joystickOriginY = clientY;
    joystickEl.style.transform = `translate(${(clientX - defaultCenterX).toFixed(1)}px, ${(clientY - defaultCenterY).toFixed(1)}px)`;
    this.joystickX = 0;
    this.joystickY = 0;
    if (this.joystickKnobEl) {
      this.joystickKnobEl.style.transform = 'translate(0px, 0px)';
    }
  }

  private updateFromPointer(clientX: number, clientY: number): void {
    const joystickEl = this.joystickEl;
    const joystickKnobEl = this.joystickKnobEl;
    if (!joystickEl || !joystickKnobEl) {
      return;
    }
    const maxRadius = Math.max(24, joystickEl.offsetWidth / 2 - JOYSTICK_KNOB_RADIUS);
    let dx = clientX - this.joystickOriginX;
    let dy = clientY - this.joystickOriginY;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    const nx = dx / maxRadius;
    const ny = dy / maxRadius;
    if (Math.hypot(nx, ny) < 0.12) {
      this.joystickX = 0;
      this.joystickY = 0;
    } else {
      this.joystickX = nx;
      this.joystickY = ny;
    }
    joystickKnobEl.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
  }

  private resetJoystick(): void {
    this.joystickPointerId = null;
    this.joystickX = 0;
    this.joystickY = 0;
    this.joystickEl?.classList.remove('active');
    if (this.joystickEl) {
      // 清除拖动偏移，CSS 过渡会让底座平滑回到左下角默认位置
      this.joystickEl.style.transform = '';
    }
    if (this.joystickKnobEl) {
      // 旋钮回到默认中心
      this.joystickKnobEl.style.transform = 'translate(0px, 0px)';
    }
  }
}
