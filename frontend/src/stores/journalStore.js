import { computed, ref } from "vue";
import { defineStore } from "pinia";
import {
  createJournal as createJournalRequest,
  deleteJournal as deleteJournalRequest,
  importJournals,
  loadJournals as loadJournalsRequest,
  updateJournal as updateJournalRequest,
} from "@/api/journals";
import {
  journalDayTemplate,
  journalDays,
  journalFeedbackTemplate,
} from "@/templates/journalTemplate";
import {
  getDayName,
  getIsoWeek,
  getIsoWeekYear,
} from "@/composables/dateUtils";

export const useJournalStore = defineStore(
  "journal",
  () => {
    const journals = ref([]);
    const isLoading = ref(false);
    const isSaving = ref(false);
    const loadError = ref("");
    const saveError = ref("");
    const migrationMessage = ref("");
    const hasLoaded = ref(false);
    const saveTimers = new Map();
    const saveVersions = new Map();
    let initializePromise = null;

    function findEntry(entries, key) {
      return entries?.find((entry) => entry.key === key);
    }

    function getActivityLines(activities) {
      const activityText = Array.isArray(activities)
        ? activities.join("\n")
        : typeof activities === "string"
          ? activities
          : "";

      return activityText.split("\n").filter(function (activity) {
        return activity.trim();
      });
    }

    function normalizeActivities(activities) {
      return getActivityLines(activities).join("\n");
    }

    function normalizeMorningRoutineActivities(activities) {
      return [
        ...new Set(
          getActivityLines(activities).map(function (activity) {
            return `- ${activity.replace(/^\s*-\s*/, "")}`;
          }),
        ),
      ].join("\n");
    }

    function mergeActivities(...activities) {
      return [...new Set(activities.flatMap(getActivityLines))].join("\n");
    }

    function isDayCompleted(day) {
      if (!Array.isArray(day?.entries)) {
        return false;
      }

      const morningRoutine = findEntry(day.entries, "morningRoutine");

      const morningWork = findEntry(day.entries, "morningWork");

      const afternoonWork = findEntry(day.entries, "afternoonWork");

      return (
        Boolean(morningRoutine?.objective?.trim()) &&
        getActivityLines(morningWork?.activities).length > 0 &&
        getActivityLines(afternoonWork?.activities).length > 0
      );
    }

    function countUserActivities(day) {
      if (!Array.isArray(day?.entries)) {
        return 0;
      }

      return day.entries.reduce((total, entry) => {
        if (entry.key === "morningRoutine") {
          return total;
        }

        return total + getActivityLines(entry.activities).length;
      }, 0);
    }

    function getTemplateEntry(key) {
      return structuredClone(
        journalDayTemplate.find((entry) => entry.key === key),
      );
    }

    function normalizeDayEntries(entries = []) {
      const oldMorningRoutine = findEntry(entries, "morningRoutine");
      const oldStandup = findEntry(entries, "standup");
      const oldMorningWork = findEntry(entries, "morningWork");
      const oldLunchBreak = findEntry(entries, "lunchBreak");
      const oldAfternoonWork = findEntry(entries, "afternoonWork");

      const isCurrentTemplate =
        !oldStandup &&
        !oldLunchBreak &&
        oldMorningRoutine?.timeLabel &&
        oldMorningWork?.timeLabel &&
        oldAfternoonWork?.timeLabel;

      if (isCurrentTemplate) {
        return [
          {
            ...getTemplateEntry("morningRoutine"),
            ...oldMorningRoutine,
            activities:
              oldMorningRoutine.activities ??
              getTemplateEntry("morningRoutine").activities,
            objective: oldMorningRoutine.objective ?? "",
            notes: oldMorningRoutine.notes ?? "",
          },
          {
            ...getTemplateEntry("morningWork"),
            ...oldMorningWork,
            activities: normalizeActivities(oldMorningWork.activities),
            notes: oldMorningWork.notes ?? "",
          },
          {
            ...getTemplateEntry("afternoonWork"),
            ...oldAfternoonWork,
            activities: normalizeActivities(oldAfternoonWork.activities),
            notes: oldAfternoonWork.notes ?? "",
          },
        ];
      }

      const morningRoutine = {
        ...getTemplateEntry("morningRoutine"),
        activities: normalizeMorningRoutineActivities(
          mergeActivities(
            getTemplateEntry("morningRoutine").activities,
            oldMorningRoutine?.activities,
            oldStandup?.activities,
          ),
        ),
        objective: oldMorningRoutine?.objective ?? oldStandup?.objective ?? "",
        notes: combineNotes(oldMorningRoutine?.notes, oldStandup?.notes),
      };

      const morningWork = {
        ...getTemplateEntry("morningWork"),
        activities: normalizeActivities(oldMorningWork?.activities),
        notes: oldMorningWork?.notes ?? "",
      };

      const afternoonWork = {
        ...getTemplateEntry("afternoonWork"),
        activities: normalizeActivities(oldAfternoonWork?.activities),
        notes: oldAfternoonWork?.notes ?? "",
      };

      return [morningRoutine, morningWork, afternoonWork];
    }

    function normalizeJournal(journal) {
      return {
        ...journal,
        completed: journal.completed ?? false,
        content: {
          ...journal.content,
          days: (journal.content?.days ?? []).map((day) => ({
            ...day,
            entries: normalizeDayEntries(day.entries),
          })),
          feedback: {
            ...structuredClone(journalFeedbackTemplate),
            ...(journal.content?.feedback ?? {}),
          },
        },
      };
    }

    function normalizeJournalsToCurrentTemplate() {
      journals.value = journals.value.map(normalizeJournal);
    }

    function createNewJournal(date = new Date()) {
      const weekNumber = getIsoWeek(date);
      const year = getIsoWeekYear(date);
      const now = new Date().toISOString();
      const previousWeekDate = new Date(date);
      previousWeekDate.setDate(previousWeekDate.getDate() - 7);
      const previousJournal = journals.value.find(function (journal) {
        return (
          journal.weekNumber === getIsoWeek(previousWeekDate) &&
          journal.year === getIsoWeekYear(previousWeekDate)
        );
      });

      return {
        name: `Journal de travail S${weekNumber}`,
        year,
        weekNumber,
        completed: false,
        createdAt: now,
        editedAt: now,

        content: {
          days: journalDays.map(function (day) {
            const previousDay = previousJournal?.content?.days?.find(
              function (previousDay) {
                return previousDay.name === day.name;
              },
            );
            const previousMorningRoutine = findEntry(
              previousDay?.entries,
              "morningRoutine",
            );
            const entries = structuredClone(journalDayTemplate);
            const morningRoutine = findEntry(entries, "morningRoutine");

            if (previousMorningRoutine?.activities !== undefined) {
              morningRoutine.activities = previousMorningRoutine.activities;
            }

            return {
              ...day,
              entries,
            };
          }),

          feedback: structuredClone(journalFeedbackTemplate),
        },
      };
    }

    function replaceJournal(savedJournal) {
      const normalizedJournal = normalizeJournal(savedJournal);
      const existingJournal = journals.value.find(function (journal) {
        return journal.id === normalizedJournal.id;
      });

      if (existingJournal) {
        Object.assign(existingJournal, normalizedJournal);
        return existingJournal;
      }

      journals.value.push(normalizedJournal);
      return normalizedJournal;
    }

    function readLocalJournals() {
      try {
        const persisted = localStorage.getItem("journal");

        if (!persisted) {
          return { raw: null, journals: [] };
        }

        const data = JSON.parse(persisted);
        return {
          raw: persisted,
          journals: Array.isArray(data?.journals) ? data.journals : [],
        };
      } catch (error) {
        return { raw: null, journals: [] };
      }
    }

    async function importLocalJournals() {
      if (localStorage.getItem("journalMongoMigrationCompleted") === "true") {
        return null;
      }

      const local = readLocalJournals();

      if (!local.journals.length) {
        return null;
      }

      if (!localStorage.getItem("journalLocalBackupBeforeMongoMigration")) {
        localStorage.setItem(
          "journalLocalBackupBeforeMongoMigration",
          local.raw,
        );
      }

      migrationMessage.value = "Importation de vos journaux locaux…";
      const result = await importJournals(local.journals);

      if (result.failed > 0) {
        migrationMessage.value = "Certains journaux locaux n’ont pas pu être importés.";
        return result;
      }

      localStorage.setItem("journalMongoMigrationCompleted", "true");
      migrationMessage.value = "Vos journaux locaux ont été importés.";
      return result;
    }

    async function loadJournals() {
      isLoading.value = true;
      loadError.value = "";

      try {
        await importLocalJournals();
        const loadedJournals = await loadJournalsRequest();
        journals.value = loadedJournals.map(normalizeJournal);
        hasLoaded.value = true;
        return journals.value;
      } catch (error) {
        loadError.value = "Impossible de charger les journaux depuis le serveur.";
        throw error;
      } finally {
        isLoading.value = false;
      }
    }

    async function initializeJournals() {
      if (!initializePromise) {
        initializePromise = loadJournals()
          .then(async function () {
            await ensureCurrentWeekJournal();
          })
          .catch(function () {
            return null;
          });
      }

      return initializePromise;
    }

    async function createJournal(date = new Date()) {
      const journal = createNewJournal(date);
      isSaving.value = true;
      saveError.value = "";

      try {
        return replaceJournal(await createJournalRequest(journal));
      } catch (error) {
        saveError.value = "Impossible d’enregistrer le nouveau journal.";
        throw error;
      } finally {
        isSaving.value = false;
      }
    }

    async function ensureJournalForDate(date = new Date()) {
      if (!hasLoaded.value) {
        await initializeJournals();
      }

      if (!hasLoaded.value) {
        return null;
      }

      normalizeJournalsToCurrentTemplate();

      const weekNumber = getIsoWeek(date);
      const year = getIsoWeekYear(date);

      const existingJournal = journals.value.find(
        (journal) => journal.weekNumber === weekNumber && journal.year === year,
      );

      if (existingJournal) {
        return existingJournal;
      }

      return createJournal(date);
    }

    async function ensureCurrentWeekJournal() {
      return ensureJournalForDate(new Date());
    }

    async function saveJournal(journal, version = saveVersions.get(journal?.id)) {
      if (!journal?.id) {
        return journal;
      }

      isSaving.value = true;
      saveError.value = "";

      try {
        const savedJournal = await updateJournalRequest(journal.id, journal);

        if (saveVersions.get(journal.id) === version) {
          return replaceJournal(savedJournal);
        }

        return journal;
      } catch (error) {
        if (saveVersions.get(journal.id) === version) {
          saveError.value = "Impossible d’enregistrer vos modifications. Elles restent visibles dans cette page.";
        }
        throw error;
      } finally {
        isSaving.value = false;
      }
    }

    function queueJournalSave(journal) {
      if (!journal?.id) {
        return;
      }

      const version = (saveVersions.get(journal.id) ?? 0) + 1;
      saveVersions.set(journal.id, version);
      clearTimeout(saveTimers.get(journal.id));
      saveTimers.set(
        journal.id,
        setTimeout(function () {
          saveTimers.delete(journal.id);
          saveJournal(journal, version).catch(function () {});
        }, 750),
      );
    }

    async function flushPendingSaves() {
      const journalsToSave = [];

      for (const [id, timer] of saveTimers) {
        clearTimeout(timer);
        saveTimers.delete(id);
        const journal = journals.value.find(function (item) {
          return item.id === id;
        });

        if (journal) {
          journalsToSave.push(saveJournal(journal, saveVersions.get(id)));
        }
      }

      await Promise.allSettled(journalsToSave);
    }

    async function updateJournal(journal, changes = {}) {
      Object.assign(journal, changes, { editedAt: new Date().toISOString() });
      queueJournalSave(journal);
      return journal;
    }

    async function deleteJournal(journal) {
      if (!journal?.id) {
        return;
      }

      isSaving.value = true;
      saveError.value = "";

      try {
        await deleteJournalRequest(journal.id);
        journals.value = journals.value.filter(function (item) {
          return item.id !== journal.id;
        });
      } catch (error) {
        saveError.value = "Impossible de supprimer le journal.";
        throw error;
      } finally {
        isSaving.value = false;
      }
    }

    /*
     * Homepage journal values
     */

    const currentWeekJournal = computed(() => {
      const today = new Date();
      const weekNumber = getIsoWeek(today);
      const year = getIsoWeekYear(today);

      return (
        journals.value.find(
          (journal) =>
            journal.weekNumber === weekNumber && journal.year === year,
        ) ?? null
      );
    });

    const currentDay = computed(() => {
      const journal = currentWeekJournal.value;

      if (!journal) {
        return null;
      }

      return (
        journal.content?.days?.find((day) => day.name === getDayName()) ?? null
      );
    });

    const isCurrentDayFilled = computed(() => {
      return isDayCompleted(currentDay.value);
    });

    const filledDaysThisWeek = computed(() => {
      const days = currentWeekJournal.value?.content?.days ?? [];

      return days.filter(isDayCompleted).length;
    });

    const currentDayActivityCount = computed(() => {
      return countUserActivities(currentDay.value);
    });

    const activitiesThisWeek = computed(() => {
      const days = currentWeekJournal.value?.content?.days ?? [];

      return days.reduce((total, day) => {
        return total + countUserActivities(day);
      }, 0);
    });

    const totalJournalCount = computed(() => {
      return journals.value.length;
    });

    const newJournal = ref(createNewJournal());

    return {
      journals,
      newJournal,
      isLoading,
      isSaving,
      loadError,
      saveError,
      migrationMessage,
      hasLoaded,

      currentWeekJournal,
      currentDay,
      isCurrentDayFilled,
      currentDayActivityCount,
      filledDaysThisWeek,
      activitiesThisWeek,
      totalJournalCount,

      createNewJournal,
      createJournal,
      updateJournal,
      deleteJournal,
      loadJournals,
      importLocalJournals,
      initializeJournals,
      ensureCurrentWeekJournal,
      ensureJournalForDate,
      queueJournalSave,
      flushPendingSaves,
      normalizeJournalsToCurrentTemplate,
    };
  },
);
