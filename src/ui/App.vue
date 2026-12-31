<script setup lang="ts">
import GameOverPanel from './GameOverPanel.vue';
import LobbyScreen from './LobbyScreen.vue';
import SettingsPanel from './SettingsPanel.vue';
</script>

<template>
  <!-- Vue 界面层根组件：后续面板按需从 index.html / main.ts 迁移到这里 -->
  <LobbyScreen />
  <SettingsPanel />
  <GameOverPanel />
</template>
