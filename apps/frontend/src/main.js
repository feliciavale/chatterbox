import { createApp } from "vue";
import "@fontsource-variable/archivo/wdth.css";
import App from "./App.vue";
import { router } from "./router.js";
import { textSize, applyTextSize } from "./settings.js";
import { theme, applyTheme } from "./theme.js";
import "./style.css";

// Restore saved appearance before the first paint
applyTextSize(textSize.value);
applyTheme(theme.value);

createApp(App).use(router).mount("#app");
