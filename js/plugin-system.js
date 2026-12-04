/* ==========================================================================
   PantauMoM — Modular Plugin Architecture (PantauPluginAPI)
   Hooks: onInit, getKpiCards, getInsights, renderPanel, onExport
   ========================================================================== */

(function (global) {
  'use strict';

  const PantauMoM = (global.PantauMoM = global.PantauMoM || {});

  const registry = new Map();
  let hostCallbacks = {
    getState: () => null,
    saveState: () => {},
    notify: () => {},
    requestRender: () => {}
  };

  function initHost(callbacks) {
    hostCallbacks = { ...hostCallbacks, ...callbacks };
    for (const plugin of registry.values()) {
      safeCall(plugin, 'onInit', [createPluginAPI(plugin.id)]);
    }
  }

  function createPluginAPI(pluginId) {
    return {
      pluginId,
      getConfig() {
        const state = hostCallbacks.getState();
        const plugin = registry.get(pluginId);
        const defaults = (plugin && plugin.defaultConfig) || {};
        const saved = (state && state.plugins && state.plugins.configs && state.plugins.configs[pluginId]) || {};
        return deepMerge(defaults, saved);
      },
      setConfig(nextConfig) {
        const state = hostCallbacks.getState();
        if (!state) return;
        state.plugins = state.plugins || { enabled: {}, configs: {}, customScripts: [] };
        state.plugins.configs = state.plugins.configs || {};
        state.plugins.configs[pluginId] = nextConfig;
        hostCallbacks.saveState();
        hostCallbacks.requestRender();
      },
      notify(message, type = 'info') {
        hostCallbacks.notify(message, type);
      },
      requestRender() {
        hostCallbacks.requestRender();
      },
      utils: PantauMoM.Utils,
      analytics: PantauMoM.Analytics
    };
  }

  function deepMerge(target, source) {
    const out = Array.isArray(target) ? [...target] : { ...target };
    if (!source || typeof source !== 'object') return out;
    for (const key of Object.keys(source)) {
      const val = source[key];
      if (val && typeof val === 'object' && !Array.isArray(val) && target[key] && typeof target[key] === 'object' && !Array.isArray(target[key])) {
        out[key] = deepMerge(target[key], val);
      } else {
        out[key] = val;
      }
    }
    return out;
  }

  function safeCall(plugin, hookName, args) {
    if (!plugin || typeof plugin[hookName] !== 'function') return null;
    try {
      return plugin[hookName](...args);
    } catch (err) {
      console.error(`[PantauMoM Plugin Error: ${plugin.id}.${hookName}]`, err);
      return null;
    }
  }

  function register(pluginDef) {
    if (!pluginDef || !pluginDef.id || !pluginDef.name) {
      throw new Error('Definisi plugin wajib memiliki "id" dan "name".');
    }
    const normalized = {
      version: '1.0.0',
      author: 'Komunitas',
      description: '',
      builtIn: false,
      defaultConfig: {},
      ...pluginDef
    };
    registry.set(normalized.id, normalized);

    if (hostCallbacks.getState()) {
      safeCall(normalized, 'onInit', [createPluginAPI(normalized.id)]);
    }
    return normalized;
  }

  function unregister(pluginId) {
    registry.delete(pluginId);
  }

  function listAll() {
    return Array.from(registry.values());
  }

  function isEnabled(pluginId) {
    const state = hostCallbacks.getState();
    if (!state || !state.plugins || !state.plugins.enabled) return true;
    if (Object.prototype.hasOwnProperty.call(state.plugins.enabled, pluginId)) {
      return Boolean(state.plugins.enabled[pluginId]);
    }
    return true;
  }

  function setEnabled(pluginId, enabled) {
    const state = hostCallbacks.getState();
    if (!state) return;
    state.plugins = state.plugins || { enabled: {}, configs: {}, customScripts: [] };
    state.plugins.enabled = state.plugins.enabled || {};
    state.plugins.enabled[pluginId] = Boolean(enabled);
    hostCallbacks.saveState();
    hostCallbacks.requestRender();
  }

  function getActivePlugins() {
    return listAll().filter((p) => isEnabled(p.id));
  }

  function collectKpiCards(context) {
    const cards = [];
    for (const plugin of getActivePlugins()) {
      const api = createPluginAPI(plugin.id);
      const result = safeCall(plugin, 'getKpiCards', [context, api.getConfig(), api]);
      if (Array.isArray(result)) {
        for (const c of result) {
          cards.push({ ...c, pluginId: plugin.id, pluginName: plugin.name });
        }
      }
    }
    return cards;
  }

  function collectInsights(context) {
    const items = [];
    for (const plugin of getActivePlugins()) {
      const api = createPluginAPI(plugin.id);
      const result = safeCall(plugin, 'getInsights', [context, api.getConfig(), api]);
      if (Array.isArray(result)) {
        for (const ins of result) {
          items.push({ ...ins, pluginId: plugin.id });
        }
      }
    }
    return items;
  }

  function collectExportData(context) {
    const data = {};
    for (const plugin of getActivePlugins()) {
      const api = createPluginAPI(plugin.id);
      const res = safeCall(plugin, 'onExport', [context, api.getConfig(), api]);
      if (res !== null && res !== undefined) {
        data[plugin.id] = res;
      }
    }
    return data;
  }

  function renderActivePanels(mountContainer, context) {
    if (!mountContainer) return;
    mountContainer.innerHTML = '';
    const active = getActivePlugins().filter((p) => typeof p.renderPanel === 'function');
    if (active.length === 0) {
      mountContainer.innerHTML = `
        <div class="card">
          <div class="empty-state">
            <strong>Tidak ada panel plugin yang aktif</strong>
            Aktifkan plugin seperti <b>Komisi Sales</b> di daftar atas untuk menampilkan panel kerjanya di sini.
          </div>
        </div>
      `;
      return;
    }

    for (const plugin of active) {
      const wrapper = document.createElement('div');
      wrapper.className = 'card';
      wrapper.dataset.pluginPanel = plugin.id;
      mountContainer.appendChild(wrapper);
      const api = createPluginAPI(plugin.id);
      safeCall(plugin, 'renderPanel', [wrapper, context, api]);
    }
  }

  /* Load user-authored JSON/JS plugin definitions stored in localStorage */
  function registerCustomPluginCode(codeString, persist = true) {
    const trimmed = String(codeString || '').trim();
    if (!trimmed) throw new Error('Kode plugin tidak boleh kosong.');

    // Execute plugin factory with controlled PantauMoM reference
    const factory = new Function('PantauMoM', `"use strict"; ${trimmed}`);
    const beforeIds = new Set(registry.keys());
    factory(PantauMoM);
    const addedIds = Array.from(registry.keys()).filter((id) => !beforeIds.has(id));

    if (addedIds.length === 0) {
      throw new Error('Kode plugin tidak memanggil PantauMoM.Plugins.register({ id, name, ... }).');
    }

    if (persist) {
      const state = hostCallbacks.getState();
      if (state) {
        state.plugins.customScripts = state.plugins.customScripts || [];
        state.plugins.customScripts.push({
          id: addedIds[0],
          code: trimmed,
          addedAt: new Date().toISOString()
        });
        state.plugins.enabled[addedIds[0]] = true;
        hostCallbacks.saveState();
      }
    }

    return addedIds;
  }

  function loadPersistedCustomPlugins() {
    const state = hostCallbacks.getState();
    const list = (state && state.plugins && state.plugins.customScripts) || [];
    for (const item of list) {
      try {
        registerCustomPluginCode(item.code, false);
      } catch (err) {
        console.warn('Gagal memuat custom plugin tersimpan:', item.id, err);
      }
    }
  }

  const SDK_EXAMPLE = `PantauMoM.Plugins.register({
  id: 'target-bulanan-mini',
  name: 'Target Omzet Bulanan',
  version: '1.0.0',
  author: 'Tim Anda',
  description: 'Memantau pencapaian omzet terhadap target bulanan.',
  defaultConfig: { targetRevenue: 50000000 },
  getKpiCards(ctx, cfg) {
    const pct = cfg.targetRevenue > 0 ? (ctx.current.revenue / cfg.targetRevenue) * 100 : 0;
    const prevPct = cfg.targetRevenue > 0 ? (ctx.previous.revenue / cfg.targetRevenue) * 100 : 0;
    return [{
      id: 'target_achievement',
      label: 'Pencapaian Target',
      value: pct,
      prevValue: prevPct,
      format: 'percent',
      isPP: true,
      goodDirection: 'higher'
    }];
  }
});`;

  PantauMoM.Plugins = {
    initHost,
    register,
    unregister,
    listAll,
    isEnabled,
    setEnabled,
    getActivePlugins,
    collectKpiCards,
    collectInsights,
    collectExportData,
    renderActivePanels,
    registerCustomPluginCode,
    loadPersistedCustomPlugins,
    SDK_EXAMPLE
  };
})(window);
