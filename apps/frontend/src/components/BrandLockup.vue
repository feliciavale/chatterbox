<script setup>
import { site } from "../config.js";
import logo from "../assets/logo.png";

defineProps({
  size: { type: String, default: "large" }, // "large" | "small"
});
</script>

<template>
  <span class="lockup" :class="size">
    <img :src="logo" alt="" />
    <span class="name">{{ site.name }}</span>
  </span>
</template>

<style scoped>
.lockup {
  display: inline-flex;
  flex-direction: row;
  align-items: center;
  gap: 0.5rem;
  color: var(--heading);
}
.lockup img { display: block; height: auto; }
.name { font-weight: 900; font-stretch: 125%; line-height: 1; letter-spacing: -0.01em; white-space: nowrap; }

.large { gap: 0.375rem; }
.large img { width: 1.5rem; }
.large .name { font-size: 0.8125rem; font-stretch: 100%; }

.small img { width: 2.25rem; }
.small .name { font-size: var(--step-0); }
</style>
