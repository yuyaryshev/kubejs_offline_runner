import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadOrRefreshSnapshot, SnapshotData } from "./kubejs_offline_runner/snapshot.js";
import { gatherKubejsFiles, runOfflineScripts } from "./kubejs_offline_runner/runner.js";
import { formatRunnerError } from "./kubejs_offline_runner/errors.js";
import { readLogDelta } from "./logs.js";
import { Settings, updateSettings, withInstanceDefaults } from "./settings.js";
import { loadState, saveState, RuntimeState } from "./state.js";

const DEFAULT_DUMP_SCRIPT = `// Offline dump for kubejs_offline_runner
// Run Minecraft once with this script enabled to emit snapshot JSON in logs.

if (globalThis.__KUBEJS_OFFLINE__) {
  // Skip in offline runner.
} else {
  const BuiltInRegistries = Java.loadClass('net.minecraft.core.registries.BuiltInRegistries');
  const DUMP_START = 'KUBEJS_OFFLINE_DUMP_START';
  const DUMP_END = 'KUBEJS_OFFLINE_DUMP_END';

  const snapshot = {
    items: [],
    blocks: [],
    fluids: [],
    recipeTypes: [],
    recipes: [],
    tags: {
      item: {},
    },
  };

  function toIdList(keySet) {
    const out = [];
    const arr = keySet.toArray();
    for (let i = 0; i < arr.length; i++) {
      out.push(String(arr[i]));
    }
    return out;
  }

  function extractOutputs(jsonObj) {
    if (!jsonObj) return [];
    const outputs = new Set();

    function addFromValue(v) {
      if (!v) return;
      if (typeof v === 'string') {
        outputs.add(v);
        return;
      }
      if (typeof v === 'object') {
        if (typeof v.item === 'string') outputs.add(v.item);
        if (typeof v.id === 'string') outputs.add(v.id);
      }
    }

    addFromValue(jsonObj.result);
    addFromValue(jsonObj.output);

    if (Array.isArray(jsonObj.results)) {
      for (const r of jsonObj.results) addFromValue(r);
    }
    if (Array.isArray(jsonObj.outputs)) {
      for (const r of jsonObj.outputs) addFromValue(r);
    }

    return Array.from(outputs);
  }

  function extractInputs(jsonObj) {
    if (!jsonObj) return [];
    const inputs = new Set();

    function addIngredient(v) {
      if (!v) return;
      if (typeof v === 'string') {
        inputs.add(v);
        return;
      }
      if (Array.isArray(v)) {
        for (const entry of v) addIngredient(entry);
        return;
      }
      if (typeof v === 'object') {
        if (typeof v.item === 'string') inputs.add(v.item);
        if (typeof v.tag === 'string') inputs.add('#' + v.tag);
        if (typeof v.id === 'string') inputs.add(v.id);
        if (v.ingredient) addIngredient(v.ingredient);
        if (v.ingredients) addIngredient(v.ingredients);
        if (v.input) addIngredient(v.input);
        if (v.inputs) addIngredient(v.inputs);
        if (v.key && typeof v.key === 'object') {
          const values = Object.values(v.key);
          for (const entry of values) addIngredient(entry);
        }
      }
    }

    addIngredient(jsonObj.ingredient);
    addIngredient(jsonObj.ingredients);
    addIngredient(jsonObj.input);
    addIngredient(jsonObj.inputs);
    if (jsonObj.key && typeof jsonObj.key === 'object') {
      const values = Object.values(jsonObj.key);
      for (const entry of values) addIngredient(entry);
    }

    return Array.from(inputs);
  }

  // Note: tag dump is disabled to avoid class filter issues in KubeJS.
  // ServerEvents.tags('item', event => { ... });

  ServerEvents.recipes(event => {
    try {
      snapshot.items = toIdList(BuiltInRegistries.ITEM.keySet());
      snapshot.blocks = toIdList(BuiltInRegistries.BLOCK.keySet());
      snapshot.fluids = toIdList(BuiltInRegistries.FLUID.keySet());
      snapshot.recipeTypes = toIdList(BuiltInRegistries.RECIPE_SERIALIZER.keySet());

      var recipeEntries = event.originalRecipes.entrySet().toArray();
      for (var i = 0; i < recipeEntries.length; i++) {
        var entry = recipeEntries[i];
        var recipeId = String(entry.getKey());
        var recipe = entry.getValue();
        var typeId = null;
        if (recipe.type && recipe.type.idString) {
          typeId = String(recipe.type.idString);
        }

        var outputs = [];
        var inputs = [];
        try {
          var json = recipe.originalJson || recipe.json;
          if (json) {
            const parsed = JSON.parse(String(json));
            outputs = extractOutputs(parsed);
            inputs = extractInputs(parsed);
          }
        } catch (e) {
          // ignore JSON parse errors
        }

        var entryObj = {
          id: recipeId,
          outputs: outputs,
          inputs: inputs,
        };
        if (typeId) {
          entryObj.type = typeId;
        }
        snapshot.recipes.push(entryObj);
      }

      console.info(DUMP_START + JSON.stringify(snapshot) + DUMP_END);
    } catch (e) {
      console.error('Offline dump failed: ' + e);
    }
  });
}
`;

export interface ActionResult<T = unknown> {
    ok: boolean;
    message?: string;
    data?: T;
}

export function selectInstance(instancePath: string): ActionResult<Settings> {
    const next = withInstanceDefaults({}, instancePath);
    updateSettings(next);
    return { ok: true, data: next };
}

export function installDumpScript(settings: Settings): ActionResult {
    if (!settings.instancePath) {
        return { ok: false, message: "Instance path is not set. Run select first." };
    }
    const targetDir = join(settings.instancePath, "kubejs", "server_scripts");
    const targetPath = join(targetDir, "offline_dump.js");
    const sourcePath = fileURLToPath(new URL("./assets/offline_dump.js", import.meta.url));
    let content = DEFAULT_DUMP_SCRIPT;
    try {
        content = readFileSync(sourcePath, "utf8");
    } catch {
        // fall back to embedded script
    }
    mkdirSync(targetDir, { recursive: true });
    writeFileSync(targetPath, content);
    return { ok: true, message: `Dump script installed at ${targetPath}` };
}

export function extractDump(settings: Settings, state: RuntimeState): ActionResult<SnapshotData> {
    if (!settings.logPath || !settings.snapshotPath) {
        return { ok: false, message: "Log path or snapshot path is not set." };
    }

    const logResult = readLogDelta(settings.logPath, state.log);
    state.log = logResult.logState;
    state.logErrors.push(...logResult.kubejsErrors);

    const attemptAt = new Date().toISOString();
    state.dump.lastAttemptAt = attemptAt;

    if (logResult.dumpErrorLines.length > 0) {
        state.dump.lastError = logResult.dumpErrorLines[logResult.dumpErrorLines.length - 1];
        saveState(state);
        return {
            ok: false,
            message: `Dump failed at ${attemptAt}: ${state.dump.lastError}`,
        };
    }

    if (!logResult.dumpSeen) {
        saveState(state);
        return { ok: false, message: "No new dump found in log." };
    }

    try {
        const snapshot = loadOrRefreshSnapshot(settings.logPath, settings.snapshotPath);
        state.dump.lastSuccessAt = attemptAt;
        state.dump.lastError = undefined;
        state.dumpUpdatedAt = new Date().toISOString();
        saveState(state);
        return { ok: true, data: snapshot };
    } catch (e: any) {
        state.dump.lastError = String(e?.message ?? e);
        saveState(state);
        return { ok: false, message: state.dump.lastError };
    }
}

export function checkScripts(settings: Settings, state: RuntimeState): ActionResult {
    if (!settings.instancePath || !settings.snapshotPath) {
        return { ok: false, message: "Instance path or snapshot path is not set." };
    }

    try {
        if (settings.logPath) {
            const logResult = readLogDelta(settings.logPath, state.log);
            state.log = logResult.logState;
            state.logErrors.push(...logResult.kubejsErrors);
            saveState(state);
        }
        const snapshotText = readFileSync(settings.snapshotPath, "utf8");
        const snapshot = JSON.parse(snapshotText) as SnapshotData;
        const files = gatherKubejsFiles(settings.instancePath);
        const result = runOfflineScripts(files, snapshot);

        state.errors = result.errors;
        state.errorsUpdatedAt = new Date().toISOString();
        saveState(state);

        if (result.errors.length > 0) {
            for (const err of result.errors) {
                console.error(formatRunnerError(err));
            }
        }

        return {
            ok: true,
            message: result.errors.length > 0 ? `${result.errors.length} errors found.` : "No errors.",
        };
    } catch (e: any) {
        return { ok: false, message: `Check failed: ${e?.message ?? e}` };
    }
}

export function loadRuntime(): RuntimeState {
    return loadState();
}

export function saveRuntime(state: RuntimeState) {
    saveState(state);
}
