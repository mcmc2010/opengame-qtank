<script setup lang="ts">
import { computed } from 'vue';
import { gameOverState, hideGameOverPanel } from '../state/gameOver';
import { lobbyState } from '../state/lobby';

const title = computed(() => (gameOverState.playerWon ? '胜利' : '失败'));
const resultText = computed(() =>
  gameOverState.playerWon ? '玩家队获胜！' : 'AI 队获胜！',
);

/** 结算后返回大厅（不再直接重开，给玩家一个缓一缓的空隙并重新选择坦克） */
function backToLobby(): void {
  hideGameOverPanel();
  lobbyState.phase = 'lobby';
}
</script>

<template>
  <div
    id="game-over"
    class="game-over"
    :class="{ 'is-defeat': !gameOverState.playerWon }"
    :hidden="!gameOverState.visible"
  >
    <div class="game-over-card">
      <div id="game-over-title" class="game-over-title">{{ title }}</div>
      <div id="game-over-result" class="game-over-result">{{ resultText }}</div>
      <div id="game-over-reason" class="game-over-reason">{{ gameOverState.reason }}</div>
      <div id="game-over-stats" class="game-over-stats">
        <div class="game-over-summary">{{ gameOverState.summary }}</div>
        <table class="game-over-table" aria-label="对局结算统计">
          <thead>
            <tr>
              <th class="col-name">坦克</th>
              <th>击杀</th>
              <th>死亡</th>
              <th>伤害</th>
              <th>抗伤</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in gameOverState.rows"
              :key="row.name"
              class="game-over-row"
              :class="{ 'is-player': row.isPlayer }"
              :data-tank="row.name"
            >
              <td class="col-name">
                <i class="stat-team-dot" :class="row.isPlayer ? 'player' : 'ai'"></i>
                <span class="stat-name">{{ row.name }}</span>
                <span class="stat-level">Lv.{{ row.level }}</span>
              </td>
              <td class="num-kills">{{ row.kills }}</td>
              <td class="num-deaths">{{ row.deaths }}</td>
              <td class="num-dealt">{{ row.damageDealt }}</td>
              <td class="num-taken">{{ row.damageTaken }}</td>
            </tr>
          </tbody>
        </table>
        <div class="game-over-note">
          伤害 = 命中敌方坦克造成的实际伤害 · 抗伤 = 被敌方炮弹命中承受的实际伤害
        </div>
      </div>
      <button
        id="game-over-back-lobby"
        type="button"
        class="game-over-restart"
        @click="backToLobby"
      >
        返回大厅
      </button>
    </div>
  </div>
</template>
