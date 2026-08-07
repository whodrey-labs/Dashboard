import { createApp } from "vue";
import { createPinia } from "pinia";
import piniaPluginPersistedstate from "pinia-plugin-persistedstate";

import App from "./App.vue";
import router from "./router";
import vuetify from "./config/vuetify.js";
import { useJournalStore } from "./stores/journalStore";

const pinia = createPinia();
pinia.use(piniaPluginPersistedstate);

const app = createApp(App);

app.use(vuetify);
app.use(pinia);
app.use(router);

useJournalStore(pinia).initializeJournals();

app.mount("#app");
