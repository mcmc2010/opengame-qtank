<script setup lang="ts">
import { AIM_MODE_OPTIONS, settingsState, type AimTargetMode } from '../state/settings';

function selectMode(mode: AimTargetMode): void {
  settingsState.aimTargetMode = mode;
}

function close(): void {
  settingsState.open = false;
}
</script>

<template>
  <div
    id="settings-panel"
    class="settings-panel"
    :hidden="!settingsState.open"
    :style="{
      top: `${settingsState.panelTop}px`,
      right: `${settingsState.panelRight}px`,
    }"
  >
    <div class="settings-head">
      <span class="settings-title">设置</span>
      <button
        id="settings-close"
        type="button"
        class="settings-close"
        aria-label="关闭设置"
        @click="close"
      >
        ×
      </button>
    </div>
    <div class="settings-label">自动瞄准</div>
    <div class="settings-options" role="radiogroup" aria-label="自动瞄准目标选择">
      <button
        v-for="option in AIM_MODE_OPTIONS"
        :key="option.value"
        type="button"
        class="settings-option"
        :class="{ active: settingsState.aimTargetMode === option.value }"
        :data-aim-mode="option.value"
        role="radio"
        :aria-checked="settingsState.aimTargetMode === option.value"
        @click="selectMode(option.value)"
      >
        {{ option.label }}
      </button>
    </div>
    <p class="settings-note">
      自动瞄准锁定目标时生效：自动（默认：目标残血低于 10% 时不切换目标，否则攻击最近敌人）/ 距离最近 / 血量最少。
    </p>
  </div>
</template>
