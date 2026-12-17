<script setup>
// Message text with clickable links. Each part is rendered as text or as a link element,
// never as HTML, so a message cannot inject markup or scripts.
import { computed } from "vue";
import { splitLinks } from "../links.js";

const props = defineProps({ text: { type: String, required: true } });
const parts = computed(() => splitLinks(props.text));
</script>

<template>
  <!-- One line on purpose: the text keeps its own spacing (white-space: pre-wrap) -->
  <p class="msg-body"><template v-for="(part, i) in parts" :key="i"><RouterLink v-if="part.internal" :to="part.path">{{ part.text }}</RouterLink><a v-else-if="part.href" :href="part.href" target="_blank" rel="noopener noreferrer nofollow">{{ part.text }}</a><template v-else>{{ part.text }}</template></template></p>
</template>
