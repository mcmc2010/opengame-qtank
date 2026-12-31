<script setup lang="ts">
import { computed } from 'vue';
import type { CHARACTER_SETTING } from '../game/const';
import {
  getVehicleSettings,
  lobbyState,
  PLAYER_VEHICLE_OPTIONS,
  requestStartGame,
  selectVehicle,
} from '../state/lobby';

const selectedOption = computed(
  () =>
    PLAYER_VEHICLE_OPTIONS.find((option) => option.id === lobbyState.selectedVehicle) ??
    PLAYER_VEHICLE_OPTIONS[0],
);

const selectedSettings = computed(() => getVehicleSettings(lobbyState.selectedVehicle));

interface VehicleStatRow {
  key: string;
  label: string;
  value: string;
  percent: number;
}

/** 以玩家可选载具中的最大值做比例条，方便直观对比当前载具强弱项 */
const maxOf = (pick: (settings: CHARACTER_SETTING) => number): number =>
  Math.max(
    1,
    ...PLAYER_VEHICLE_OPTIONS.map((option) => pick(getVehicleSettings(option.id))),
  );

const stats = computed<VehicleStatRow[]>(() => {
  const s = selectedSettings.value;
  const maxHp = maxOf((v) => v.HP);
  const maxSpeed = maxOf((v) => v.Speed);
  const maxDamage = maxOf((v) => v.Damage);
  const maxAttackSpeed = maxOf((v) => v.AttackSpeed);
  const maxArmor = maxOf((v) => v.Armor);
  const maxRange = maxOf((v) => v.Range);
  const maxRegen = maxOf((v) => v.Regen);
  const pct = (value: number, max: number): number =>
    Math.min(100, Math.max(0, (value / max) * 100));
  return [
    { key: 'hp', label: '生命', value: `${s.HP}`, percent: pct(s.HP, maxHp) },
    {
      key: 'speed',
      label: '速度',
      value: `${s.Speed.toFixed(2)}×`,
      percent: pct(s.Speed, maxSpeed),
    },
    { key: 'damage', label: '攻击', value: `${s.Damage}`, percent: pct(s.Damage, maxDamage) },
    {
      key: 'attackspeed',
      label: '攻速',
      value: `${s.AttackSpeed.toFixed(2)}/s`,
      percent: pct(s.AttackSpeed, maxAttackSpeed),
    },
    { key: 'armor', label: '护甲', value: `${s.Armor}`, percent: pct(s.Armor, maxArmor) },
    { key: 'range', label: '攻击距离', value: `${s.Range}`, percent: pct(s.Range, maxRange) },
    {
      key: 'regen',
      label: '回血',
      value: `${s.Regen}/s`,
      percent: pct(s.Regen, maxRegen),
    },
  ];
});
</script>

<template>
  <div v-if="lobbyState.phase === 'lobby'" id="lobby-screen" class="lobby-screen">
    <div class="lobby-panel">
      <header class="lobby-header">
        <div class="lobby-brand">
          QTANK
          <span>坦克对战</span>
        </div>
        <div class="lobby-subtitle">选择你的坦克，进入 1v5 战场</div>
      </header>

      <div class="lobby-body">
        <section class="lobby-showcase" :class="`vehicle-${selectedOption.id}`">
          <img
            class="lobby-cg"
            :src="selectedOption.image"
            :alt="selectedOption.name"
            draggable="false"
          />
          <div class="lobby-showcase-caption">
            <div class="lobby-showcase-name">
              {{ selectedOption.name }}
              <span>{{ selectedOption.tagline }}</span>
            </div>
            <div class="lobby-showcase-desc">{{ selectedOption.description }}</div>
          </div>
        </section>

        <section class="lobby-side">
          <div class="lobby-section-title">选择载具</div>
          <div class="lobby-vehicles" role="radiogroup" aria-label="选择坦克">
            <button
              v-for="option in PLAYER_VEHICLE_OPTIONS"
              :key="option.id"
              type="button"
              class="lobby-vehicle-card"
              :class="{ active: lobbyState.selectedVehicle === option.id }"
              role="radio"
              :aria-checked="lobbyState.selectedVehicle === option.id"
              :data-vehicle="option.id"
              :disabled="lobbyState.starting"
              @click="selectVehicle(option.id)"
            >
              <img
                class="lobby-vehicle-icon"
                :src="option.icon"
                :alt="option.name"
                draggable="false"
              />
              <span class="lobby-vehicle-info">
                <span class="lobby-vehicle-name">
                  {{ option.name }}
                  <small>{{ option.tagline }}</small>
                </span>
                <span class="lobby-vehicle-brief">{{ option.description }}</span>
              </span>
            </button>
          </div>

          <div class="lobby-stats" aria-label="载具属性">
            <div
              v-for="stat in stats"
              :key="stat.key"
              class="lobby-stat"
              :class="`stat-${stat.key}`"
            >
              <span class="lobby-stat-label">{{ stat.label }}</span>
              <span class="lobby-stat-bar">
                <i :style="{ width: `${stat.percent.toFixed(1)}%` }"></i>
              </span>
              <span class="lobby-stat-value">{{ stat.value }}</span>
            </div>
          </div>

          <button
            id="lobby-start"
            type="button"
            class="lobby-start-btn"
            :disabled="lobbyState.starting"
            @click="requestStartGame"
          >
            {{ lobbyState.starting ? '进入战场…' : '开始游戏' }}
          </button>
        </section>
      </div>
    </div>
  </div>
</template>
