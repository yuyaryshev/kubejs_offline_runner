// Offline dump for kubejs_offline_runner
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
