/**
 * TÓMBOLA - Navegación entre modalidades independientes:
 *   1) Tómbola tradicional (ruleta y ganadores)
 *   2) Intercambio (asignaciones con restricciones)
 * Cada modalidad mantiene su propio estado, lista, historial y reinicio.
 */
(() => {
  'use strict';

  const active = { mode: 'traditional' };

  function isActive(mode) {
    return active.mode === mode;
  }

  function switchMode(mode) {
    if (mode !== 'traditional' && mode !== 'secret') return;
    active.mode = mode;

    const tradView = document.getElementById('view-traditional');
    const secretView = document.getElementById('view-secret');
    const tradBtn = document.getElementById('modeBtnTraditional');
    const secretBtn = document.getElementById('modeBtnSecret');

    tradView.hidden = mode !== 'traditional';
    secretView.hidden = mode !== 'secret';

    tradBtn.classList.toggle('is-active', mode === 'traditional');
    secretBtn.classList.toggle('is-active', mode === 'secret');
    tradBtn.setAttribute('aria-selected', mode === 'traditional' ? 'true' : 'false');
    secretBtn.setAttribute('aria-selected', mode === 'secret' ? 'true' : 'false');

    // Cerrar cualquier modal abierto de la otra modalidad
    document.querySelectorAll('.modal-overlay.is-open').forEach(m => {
      m.classList.remove('is-open');
      m.setAttribute('aria-hidden', 'true');
    });
    document.body.style.overflow = '';

    // Redibujar la ruleta visible con el tamaño correcto
    window.dispatchEvent(new Event('tombola:modechange'));
    window.dispatchEvent(new Event('resize'));
  }

  function init() {
    const tradBtn = document.getElementById('modeBtnTraditional');
    const secretBtn = document.getElementById('modeBtnSecret');
    tradBtn.addEventListener('click', () => switchMode('traditional'));
    secretBtn.addEventListener('click', () => switchMode('secret'));
    switchMode('traditional');
  }

  window.TOMBOLA_APP = { isActive, switchMode };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

/**
 * TÓMBOLA - Intercambio
 * - Gestión de participantes (agregar, eliminar, excluir)
 * - Restricciones personalizadas por participante (por ID)
 * - Sorteo de intercambio con asignación completa válida (backtracking)
 * - Revelación completa o individual de resultados
 */
(() => {
  'use strict';

  // --------------------------------------------------
  // ESTADO
  // --------------------------------------------------
  const state = {
    participants: [],   // { id, name, excluded, restrictedIds: string[] }
    // baseline conserva participantes y restricciones para reiniciar el sorteo
    baseline: [],       // { name: string, restrictedNames: string[] }
    assignment: null,   // [{ giverId, receiverId }] | null
    resultsHidden: false,
    isSpinning: false,
    rotation: 0,
    pendingAssignment: null
  };

  // --------------------------------------------------
  // DOM
  // --------------------------------------------------
  const dom = {
    statTotal: document.getElementById('statTotal'),
    statEligible: document.getElementById('statEligible'),
    statExcluded: document.getElementById('statExcluded'),
    statRemaining: document.getElementById('statRemaining'),

    canvas: document.getElementById('wheelCanvas'),
    wheelStatus: document.getElementById('wheelStatus'),
    spinBtn: document.getElementById('spinBtn'),

    tabBtnParticipants: document.getElementById('tabBtnParticipants'),
    tabBtnHistory: document.getElementById('tabBtnHistory'),
    tabParticipants: document.getElementById('tab-participants'),
    tabHistory: document.getElementById('tab-history'),
    tabCountParticipants: document.getElementById('tabCountParticipants'),
    tabCountHistory: document.getElementById('tabCountHistory'),

    nameInput: document.getElementById('nameInput'),
    addBtn: document.getElementById('addBtn'),
    bulkInput: document.getElementById('bulkInput'),
    addBulkBtn: document.getElementById('addBulkBtn'),
    feedbackMsg: document.getElementById('feedbackMsg'),
    participantsList: document.getElementById('participantsList'),
    listSummary: document.getElementById('listSummary'),
    enableAllBtn: document.getElementById('enableAllBtn'),
    excludeAllBtn: document.getElementById('excludeAllBtn'),
    resetBtn: document.getElementById('resetBtn'),
    restrictionsBtn: document.getElementById('restrictionsBtn'),

    historyList: document.getElementById('historyList'),
    clearHistoryBtn: document.getElementById('clearHistoryBtn'),
    toggleResultsBtn: document.getElementById('toggleResultsBtn'),
    openRevealBtn: document.getElementById('openRevealBtn'),
    resultControls: document.getElementById('resultControls'),

    winnerModal: document.getElementById('winnerModal'),
    winnerName: document.getElementById('winnerName'),
    closeWinnerBtn: document.getElementById('closeWinnerBtn'),
    modalConfetti: document.getElementById('modalConfetti'),
    assignmentTableWrap: document.getElementById('assignmentTableWrap'),
    openRevealFromModalBtn: document.getElementById('openRevealFromModalBtn'),

    restrictionsModal: document.getElementById('restrictionsModal'),
    restrictionOwnerSelect: document.getElementById('restrictionOwnerSelect'),
    restrictionTargetSelect: document.getElementById('restrictionTargetSelect'),
    addRestrictionBtn: document.getElementById('addRestrictionBtn'),
    restrictionTags: document.getElementById('restrictionTags'),
    restrictionCount: document.getElementById('restrictionCount'),
    restrictionsSummary: document.getElementById('restrictionsSummary'),
    closeRestrictionsBtn: document.getElementById('closeRestrictionsBtn'),
    restrictionOwnerHint: document.getElementById('restrictionOwnerHint'),

    revealModal: document.getElementById('revealModal'),
    revealPersonSelect: document.getElementById('revealPersonSelect'),
    revealCard: document.getElementById('revealCard'),
    revealShowBtn: document.getElementById('revealShowBtn'),
    revealHideBtn: document.getElementById('revealHideBtn'),
    closeRevealBtn: document.getElementById('closeRevealBtn'),

    confirmModal: document.getElementById('confirmModal'),
    confirmTitle: document.getElementById('confirmTitle'),
    confirmMessage: document.getElementById('confirmMessage'),
    confirmOkBtn: document.getElementById('confirmOkBtn'),
    confirmCancelBtn: document.getElementById('confirmCancelBtn')
  };

  const ctx = dom.canvas.getContext('2d');

  const WHEEL_COLORS = [
    '#E86A58', '#3D9B8F', '#F2B45C', '#5B7FB8', '#8A6BB1', '#4FAF7B',
    '#E07C9A', '#6C8EAD', '#D98E5A', '#7AAE8A', '#B07AAE', '#5FA8A0'
  ];

  // --------------------------------------------------
  // UTILIDADES
  // --------------------------------------------------
  function uid() {
    return 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
  }

  function normalizeName(name) {
    return String(name || '').trim().replace(/\s+/g, ' ');
  }

  function nameKey(name) {
    return normalizeName(name).toLocaleLowerCase('es');
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getEligibleParticipants() {
    return state.participants.filter(p => !p.excluded);
  }

  function getParticipantById(id) {
    return state.participants.find(p => p.id === id) || null;
  }

  function isNameTaken(name, excludeId) {
    const key = nameKey(name);
    return state.participants.some(p => p.id !== excludeId && nameKey(p.name) === key);
  }

  function showFeedback(message, type) {
    dom.feedbackMsg.textContent = message;
    dom.feedbackMsg.className = 'feedback-msg' + (type ? ' is-' + type : '');
  }

  function clearFeedback() {
    dom.feedbackMsg.textContent = '';
    dom.feedbackMsg.className = 'feedback-msg';
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = a[i];
      a[i] = a[j];
      a[j] = tmp;
    }
    return a;
  }

  // --------------------------------------------------
  // BASELINE (conserva participantes y restricciones)
  // --------------------------------------------------
  function findBaselineEntry(name) {
    const key = nameKey(name);
    return state.baseline.find(b => nameKey(b.name) === key) || null;
  }

  function ensureBaselineEntry(name) {
    const clean = normalizeName(name);
    if (!clean) return null;
    let entry = findBaselineEntry(clean);
    if (!entry) {
      entry = { name: clean, restrictedNames: [] };
      state.baseline.push(entry);
    }
    return entry;
  }

  function removeBaselineEntry(name) {
    const key = nameKey(name);
    state.baseline = state.baseline.filter(b => nameKey(b.name) !== key);
    // También quitar referencias en restricciones de otros
    state.baseline.forEach(b => {
      b.restrictedNames = (b.restrictedNames || []).filter(n => nameKey(n) !== key);
    });
  }

  function syncBaselineFromState() {
    // Asegura que baseline refleje participantes actuales y sus restricciones (por nombre)
    state.participants.forEach(p => {
      const entry = ensureBaselineEntry(p.name);
      entry.name = p.name; // conserva casing más reciente
    });
    // Sincronizar restricciones
    state.participants.forEach(p => {
      const entry = ensureBaselineEntry(p.name);
      const names = (p.restrictedIds || [])
        .map(id => getParticipantById(id))
        .filter(Boolean)
        .map(x => x.name);
      // única por nombre
      const seen = new Set();
      entry.restrictedNames = [];
      names.forEach(n => {
        const k = nameKey(n);
        if (!seen.has(k) && k !== nameKey(p.name)) {
          seen.add(k);
          entry.restrictedNames.push(n);
        }
      });
    });
    // Eliminar del baseline a quienes ya no existen en participantes
    const currentKeys = new Set(state.participants.map(p => nameKey(p.name)));
    state.baseline = state.baseline.filter(b => currentKeys.has(nameKey(b.name)));
  }

  function rebuildStateFromBaseline() {
    // Reconstruye participantes con nuevos IDs y remapea restricciones por nombre
    state.participants = state.baseline.map(b => ({
      id: uid(),
      name: normalizeName(b.name),
      excluded: false,
      restrictedIds: []
    }));
    // Remapear restricciones
    state.participants.forEach(p => {
      const entry = findBaselineEntry(p.name);
      const restrictedNames = (entry && entry.restrictedNames) ? entry.restrictedNames : [];
      p.restrictedIds = restrictedNames
        .map(rName => {
          const target = state.participants.find(x => nameKey(x.name) === nameKey(rName));
          return target ? target.id : null;
        })
        .filter(Boolean)
        .filter(id => id !== p.id);
    });
  }

  // --------------------------------------------------
  // PARTICIPANTES
  // --------------------------------------------------
  function createParticipant(name) {
    return {
      id: uid(),
      name: normalizeName(name),
      excluded: false,
      restrictedIds: []
    };
  }

  function addParticipant(rawName, options) {
    const opts = options || {};
    const name = normalizeName(rawName);
    if (!name) return { ok: false, reason: 'empty' };
    if (isNameTaken(name)) return { ok: false, reason: 'duplicate', name };

    const p = createParticipant(name);
    state.participants.push(p);
    ensureBaselineEntry(name);
    syncBaselineFromState();

    if (!opts.silent) renderAll();
    return { ok: true, name, participant: p };
  }

  function addParticipantsBulk(rawText) {
    if (state.isSpinning) return;

    const lines = String(rawText || '').split(/\r?\n/);
    let added = 0;
    let duplicates = 0;

    lines.forEach(line => {
      const name = normalizeName(line);
      if (!name) return;
      if (isNameTaken(name)) {
        duplicates++;
        return;
      }
      state.participants.push(createParticipant(name));
      ensureBaselineEntry(name);
      added++;
    });

    syncBaselineFromState();
    renderAll();

    const parts = [];
    if (added > 0) parts.push('Se agregaron ' + added + ' participante' + (added === 1 ? '' : 's') + '.');
    if (duplicates > 0) parts.push(duplicates + ' duplicado' + (duplicates === 1 ? '' : 's') + ' omitido' + (duplicates === 1 ? '' : 's') + '.');
    const hasAnyMeaningful = lines.some(l => normalizeName(l));
    if (added === 0 && duplicates === 0 && !hasAnyMeaningful) {
      showFeedback('No se encontró ningún nombre válido para agregar.', 'error');
      return;
    }
    if (added === 0 && duplicates > 0) {
      showFeedback('No se agregó ninguno: todos eran duplicados o vacíos.', 'error');
      return;
    }
    if (parts.length > 0) {
      showFeedback(parts.join(' '), added > 0 ? 'success' : 'error');
    }
  }

  function cleanupRestrictionsForRemovedId(removedId) {
    state.participants.forEach(p => {
      p.restrictedIds = (p.restrictedIds || []).filter(id => id !== removedId);
    });
  }

  function removeParticipant(id) {
    if (state.isSpinning) return;
    const p = getParticipantById(id);
    if (!p) return;

    state.participants = state.participants.filter(x => x.id !== id);
    cleanupRestrictionsForRemovedId(id);
    removeBaselineEntry(p.name);
    syncBaselineFromState();

    // Si se eliminó alguien del resultado actual, invalidar resultado
    if (state.assignment) {
      clearAssignmentResults(true);
      showFeedback('Se eliminó a "' + p.name + '". El resultado anterior se limpió porque la lista cambió.', 'success');
      renderAll();
      return;
    }

    showFeedback('Se eliminó a "' + p.name + '" de la lista.', 'success');
    renderAll();
  }

  function toggleExcluded(id, excluded) {
    if (state.isSpinning) return;
    const p = getParticipantById(id);
    if (!p) return;
    p.excluded = !!excluded;
    if (state.assignment) {
      clearAssignmentResults(true);
    }
    renderAll();
  }

  function setAllExcluded(excluded) {
    if (state.isSpinning) return;
    if (state.participants.length === 0) return;
    state.participants.forEach(p => { p.excluded = !!excluded; });
    if (state.assignment) clearAssignmentResults(true);
    renderAll();
  }

  function clearAssignmentResults(silent) {
    state.assignment = null;
    state.pendingAssignment = null;
    state.resultsHidden = false;
    if (!silent) {
      // no-op
    }
  }

  // --------------------------------------------------
  // RESTRICCIONES
  // --------------------------------------------------
  function getRestrictionTargets(ownerId) {
    const owner = getParticipantById(ownerId);
    if (!owner) return [];
    const ids = Array.isArray(owner.restrictedIds) ? owner.restrictedIds : [];
    return ids.map(id => getParticipantById(id)).filter(Boolean);
  }

  function addRestriction(ownerId, targetId) {
    if (state.isSpinning) return { ok: false, reason: 'spinning' };
    const owner = getParticipantById(ownerId);
    const target = getParticipantById(targetId);
    if (!owner || !target) return { ok: false, reason: 'missing' };
    if (owner.id === target.id) return { ok: false, reason: 'self' };

    owner.restrictedIds = Array.isArray(owner.restrictedIds) ? owner.restrictedIds : [];
    target.restrictedIds = Array.isArray(target.restrictedIds) ? target.restrictedIds : [];
    if (owner.restrictedIds.includes(target.id) || target.restrictedIds.includes(owner.id)) {
      return { ok: false, reason: 'duplicate' };
    }

    // Restricciones mutuas: ninguno de los dos puede regalarle al otro
    owner.restrictedIds.push(target.id);
    target.restrictedIds.push(owner.id);
    syncBaselineFromState();
    if (state.assignment) clearAssignmentResults(true);
    return { ok: true };
  }

  function removeRestriction(ownerId, targetId) {
    if (state.isSpinning) return;
    const owner = getParticipantById(ownerId);
    const target = getParticipantById(targetId);
    if (!owner || !target) return;
    owner.restrictedIds = (owner.restrictedIds || []).filter(id => id !== targetId);
    target.restrictedIds = (target.restrictedIds || []).filter(id => id !== ownerId);
    syncBaselineFromState();
    if (state.assignment) clearAssignmentResults(true);
    renderAll();
    renderRestrictionsModal();
  }

  function openRestrictionsModal() {
    if (state.isSpinning) return;
    renderRestrictionsModal();
    openModal(dom.restrictionsModal);
  }

  function closeRestrictionsModal() {
    closeModal(dom.restrictionsModal);
  }

  function renderRestrictionsModal() {
    const participants = state.participants.slice();
    const previousOwner = dom.restrictionOwnerSelect.value;

    if (participants.length === 0) {
      dom.restrictionOwnerSelect.innerHTML = '<option value="">No hay participantes</option>';
      dom.restrictionTargetSelect.innerHTML = '<option value="">No hay participantes</option>';
      dom.restrictionOwnerSelect.disabled = true;
      dom.restrictionTargetSelect.disabled = true;
      dom.addRestrictionBtn.disabled = true;
    } else {
      dom.restrictionOwnerSelect.disabled = false;
      dom.restrictionOwnerSelect.innerHTML = participants.map(p =>
        '<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.name) + '</option>'
      ).join('');

      if (previousOwner && participants.some(p => p.id === previousOwner)) {
        dom.restrictionOwnerSelect.value = previousOwner;
      }
    }

    renderRestrictionTargets();
    renderRestrictionTags();
    renderRestrictionsSummary();
  }

  function renderRestrictionTargets() {
    const ownerId = dom.restrictionOwnerSelect.value;
    const owner = getParticipantById(ownerId);
    if (!owner) {
      dom.restrictionTargetSelect.innerHTML = '<option value="">—</option>';
      dom.restrictionTargetSelect.disabled = true;
      dom.addRestrictionBtn.disabled = true;
      return;
    }

    const restricted = new Set(owner.restrictedIds || []);
    const options = state.participants.filter(p => p.id !== owner.id && !restricted.has(p.id));

    if (options.length === 0) {
      const msg = state.participants.length <= 1
        ? 'No hay otros participantes'
        : 'No hay más personas disponibles';
      dom.restrictionTargetSelect.innerHTML = '<option value="">' + escapeHtml(msg) + '</option>';
      dom.restrictionTargetSelect.disabled = true;
      dom.addRestrictionBtn.disabled = true;
    } else {
      dom.restrictionTargetSelect.disabled = false;
      dom.addRestrictionBtn.disabled = false;
      dom.restrictionTargetSelect.innerHTML = options.map(p =>
        '<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.name) + '</option>'
      ).join('');
    }

    dom.restrictionOwnerHint.textContent = owner
      ? 'Configura a quiénes no pueden intercambiar regalos con "' + owner.name + '" (restricción mutua). Nadie puede regalarse a sí mismo (regla automática).'
      : 'Las restricciones son mutuas. Nadie puede regalarse a sí mismo (regla automática).';
  }

  function renderRestrictionTags() {
    const ownerId = dom.restrictionOwnerSelect.value;
    const owner = getParticipantById(ownerId);
    const targets = owner ? getRestrictionTargets(ownerId) : [];

    dom.restrictionCount.textContent = String(targets.length);

    if (!owner) {
      dom.restrictionTags.innerHTML = '<p class="restrictions-empty">Agrega participantes para configurar restricciones.</p>';
      return;
    }
    if (targets.length === 0) {
      dom.restrictionTags.innerHTML = '<p class="restrictions-empty">Sin restricciones. Esta persona puede regalarle a cualquiera (excepto a sí misma).</p>';
      return;
    }

    dom.restrictionTags.innerHTML = targets.map(t =>
      '<span class="restriction-tag">' +
        '<span title="' + escapeHtml(t.name) + '">' + escapeHtml(t.name) + '</span>' +
        '<button type="button" class="tag-remove" data-action="remove-restriction" data-owner="' + escapeHtml(owner.id) + '" data-target="' + escapeHtml(t.id) + '" aria-label="Quitar restricción a ' + escapeHtml(t.name) + '">✕</button>' +
      '</span>'
    ).join('');
  }

  function renderRestrictionsSummary() {
    if (state.participants.length === 0) {
      dom.restrictionsSummary.innerHTML = '<p class="restrictions-empty" style="padding:12px;">No hay participantes.</p>';
      return;
    }

    dom.restrictionsSummary.innerHTML = state.participants.map(p => {
      const targets = getRestrictionTargets(p.id);
      const rule = targets.length === 0
        ? '<span class="restriction-row-rule is-none">Sin restricciones</span>'
        : '<span class="restriction-row-rule">No intercambia regalos con: <strong>' + targets.map(t => escapeHtml(t.name)).join(', ') + '</strong></span>';
      return (
        '<div class="restriction-row">' +
          '<div class="restriction-row-name">' + escapeHtml(p.name) + '</div>' +
          rule +
        '</div>'
      );
    }).join('');
  }



  // --------------------------------------------------
  // ALGORITMO DE ASIGNACIÓN (INTERCAMBIO)
  // --------------------------------------------------
  function buildAssignment(eligible) {
    const givers = eligible.slice();
    const receiverIds = eligible.map(p => p.id);
    const receiverSet = new Set(receiverIds);

    if (givers.length < 2) {
      return { ok: false, reason: 'min' };
    }

    // Construir opciones permitidas por giver
    const optionsByGiver = new Map();
    for (const g of givers) {
      const restricted = new Set(Array.isArray(g.restrictedIds) ? g.restrictedIds : []);
      const options = receiverIds.filter(rid => rid !== g.id && !restricted.has(rid) && receiverSet.has(rid));
      optionsByGiver.set(g.id, options);
      if (options.length === 0) {
        return { ok: false, reason: 'impossible', detail: 'sin opciones para ' + g.name };
      }
    }

    // Ordenar givers por MRV (menos opciones primero) para podar rápido; empate aleatorio
    const order = givers.slice().sort((a, b) => {
      const da = optionsByGiver.get(a.id).length;
      const db = optionsByGiver.get(b.id).length;
      if (da !== db) return da - db;
      return Math.random() - 0.5;
    });

    const used = new Set();
    const assignment = new Map();
    let steps = 0;
    const maxSteps = 250000; // límite de seguridad para evitar ejecuciones infinitas

    function backtrack(index) {
      steps++;
      if (steps > maxSteps) return false;
      if (index >= order.length) return true;

      const giver = order[index];
      // candidatos disponibles (no usados) en orden aleatorio
      const candidates = shuffle((optionsByGiver.get(giver.id) || []).filter(rid => !used.has(rid)));

      // Heurística simple: probar primero candidatos que dejan más opciones a otros (least constraining)
      candidates.sort((a, b) => {
        const scoreA = remainingScore(index + 1, a);
        const scoreB = remainingScore(index + 1, b);
        return scoreB - scoreA;
      });

      for (const rid of candidates) {
        used.add(rid);
        assignment.set(giver.id, rid);
        if (backtrack(index + 1)) return true;
        assignment.delete(giver.id);
        used.delete(rid);
      }
      return false;
    }

    function remainingScore(nextIndex, candidateId) {
      // Puntaje: cuántas opciones seguirían disponibles para los givers restantes
      let score = 0;
      for (let i = nextIndex; i < order.length; i++) {
        const g = order[i];
        const opts = optionsByGiver.get(g.id) || [];
        let count = 0;
        for (const rid of opts) {
          if (rid !== candidateId && !used.has(rid)) count++;
        }
        if (count === 0) return -1; // dead-end
        score += count;
      }
      return score;
    }

    const ok = backtrack(0);
    if (!ok) {
      return { ok: false, reason: 'impossible' };
    }

    // Construir resultado en formato estable (orden por nombre del giver)
    const pairs = givers.map(g => ({
      giverId: g.id,
      receiverId: assignment.get(g.id)
    }));

    // Validación final estricta
    const validation = validateAssignment(pairs, eligible);
    if (!validation.ok) {
      return { ok: false, reason: 'impossible' };
    }

    return { ok: true, pairs };
  }

  function validateAssignment(pairs, eligible) {
    const eligibleIds = new Set(eligible.map(p => p.id));
    if (!Array.isArray(pairs) || pairs.length !== eligible.length) return { ok: false, error: 'size' };

    const giverSeen = new Set();
    const receiverSeen = new Set();

    for (const pair of pairs) {
      if (!pair || !eligibleIds.has(pair.giverId) || !eligibleIds.has(pair.receiverId)) {
        return { ok: false, error: 'member' };
      }
      if (pair.giverId === pair.receiverId) return { ok: false, error: 'self' };
      if (giverSeen.has(pair.giverId)) return { ok: false, error: 'dup-giver' };
      if (receiverSeen.has(pair.receiverId)) return { ok: false, error: 'dup-receiver' };
      giverSeen.add(pair.giverId);
      receiverSeen.add(pair.receiverId);

      const giver = getParticipantById(pair.giverId);
      const restricted = new Set((giver && giver.restrictedIds) || []);
      if (restricted.has(pair.receiverId)) return { ok: false, error: 'restriction' };
    }

    if (giverSeen.size !== eligible.length || receiverSeen.size !== eligible.length) {
      return { ok: false, error: 'coverage' };
    }

    return { ok: true };
  }



  // --------------------------------------------------
  // RENDERIZADO
  // --------------------------------------------------
  function renderStats() {
    const total = state.participants.length;
    const eligible = getEligibleParticipants().length;
    const excluded = total - eligible;
    dom.statTotal.textContent = String(total);
    dom.statEligible.textContent = String(eligible);
    dom.statExcluded.textContent = String(excluded);
    dom.statRemaining.textContent = String(eligible);
    dom.tabCountParticipants.textContent = String(total);
    dom.tabCountHistory.textContent = state.assignment ? String(state.assignment.length) : '0';
  }

  function renderParticipantsList() {
    const total = state.participants.length;
    const eligible = getEligibleParticipants().length;
    const excluded = total - eligible;

    dom.listSummary.textContent = total + ' participante' + (total === 1 ? '' : 's') +
      ' · ' + eligible + ' elegible' + (eligible === 1 ? '' : 's') +
      ' · ' + excluded + ' excluido' + (excluded === 1 ? '' : 's');

    if (total === 0) {
      dom.participantsList.innerHTML =
        '<div class="empty-state">' +
          '<span class="empty-state-icon" aria-hidden="true">🎁</span>' +
          '<strong>No hay participantes todavía</strong>' +
          'Agrega nombres uno por uno o pega una lista para comenzar.' +
        '</div>';
      return;
    }

    const disabledAttr = state.isSpinning ? ' disabled' : '';
    dom.participantsList.innerHTML = state.participants.map((p, index) => {
      const isExcluded = !!p.excluded;
      const statusClass = isExcluded ? 'status-excluded' : 'status-active';
      const statusText = isExcluded ? 'Excluido' : 'Habilitado';
      const itemClass = 'participant-item' + (isExcluded ? ' is-excluded' : '');
      const safeName = escapeHtml(p.name);
      const restrictionCount = (p.restrictedIds || []).length;
      const restrictionLabel = restrictionCount > 0
        ? '<span class="participant-restrictions" title="Restricciones configuradas">' + restrictionCount + ' restricción' + (restrictionCount === 1 ? '' : 'es') + '</span>'
        : '<span class="participant-restrictions is-none">Sin restricciones</span>';

      return (
        '<div class="' + itemClass + '" data-id="' + escapeHtml(p.id) + '">' +
          '<span class="participant-num">' + (index + 1) + '</span>' +
          '<div class="toggle-wrap" title="' + (isExcluded ? 'Habilitar' : 'Excluir') + '">' +
            '<input type="checkbox" class="toggle-input" data-action="toggle" data-id="' + escapeHtml(p.id) + '" ' +
              (isExcluded ? '' : 'checked') +
              ' aria-label="Habilitar a ' + safeName + '"' + disabledAttr + '>' +
            '<span class="toggle-ui" aria-hidden="true"></span>' +
          '</div>' +
          '<div class="participant-main">' +
            '<span class="participant-name" title="' + safeName + '">' + safeName + '</span>' +
            restrictionLabel +
          '</div>' +
          '<span class="participant-status ' + statusClass + '">' + statusText + '</span>' +
          '<button type="button" class="icon-btn" data-action="edit-restrictions" data-id="' + escapeHtml(p.id) + '" aria-label="Administrar restricciones de ' + safeName + '" title="Restricciones"' + disabledAttr + '>' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
              '<circle cx="12" cy="12" r="3"></circle>' +
              '<path d="M19 12a7 7 0 0 0-.1-1l2.1-1.6-1.5-2.6-2.4 1a7 7 0 0 0-1.7-1l-.3-2.6h-3l-.3 2.6a7 7 0 0 0-1.7 1l-2.4-1-1.5 2.6L5.1 11a7 7 0 0 0 0 2l-2.1 1.6 1.5 2.6 2.4-1a7 7 0 0 0 1.7 1l.3 2.6h3l.3-2.6a7 7 0 0 0 1.7-1l2.4 1 1.5-2.6L18.9 13a7 7 0 0 0 .1-1Z"></path>' +
            '</svg>' +
          '</button>' +
          '<button type="button" class="icon-btn" data-action="delete" data-id="' + escapeHtml(p.id) + '" aria-label="Eliminar a ' + safeName + '" title="Eliminar"' + disabledAttr + '>' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
              '<path d="M18 6 6 18"></path><path d="m6 6 12 12"></path>' +
            '</svg>' +
          '</button>' +
        '</div>'
      );
    }).join('');
  }

  function renderWheelStatus() {
    const total = state.participants.length;
    const eligible = getEligibleParticipants().length;
    dom.wheelStatus.className = 'wheel-status';

    if (state.isSpinning) {
      dom.wheelStatus.textContent = 'Generando sorteo...';
      dom.wheelStatus.classList.add('is-ready');
      return;
    }
    if (total === 0) {
      dom.wheelStatus.textContent = 'Agrega participantes para comenzar.';
      return;
    }
    if (eligible === 0) {
      dom.wheelStatus.textContent = 'No hay participantes elegibles. Habilita al menos 2 para sortear.';
      dom.wheelStatus.classList.add('is-warn');
      return;
    }
    if (eligible === 1) {
      dom.wheelStatus.textContent = 'Solo hay 1 participante elegible. Se necesitan al menos 2 para el intercambio.';
      dom.wheelStatus.classList.add('is-warn');
      return;
    }
    if (state.assignment) {
      dom.wheelStatus.textContent = 'Ya hay un sorteo generado para ' + eligible + ' participantes. Puedes ver el resultado o reiniciar.';
      dom.wheelStatus.classList.add('is-ready');
      return;
    }
    dom.wheelStatus.textContent = eligible + ' participantes elegibles listos para el sorteo.';
    dom.wheelStatus.classList.add('is-ready');
  }

  function renderControls() {
    const eligibleCount = getEligibleParticipants().length;
    const locked = state.isSpinning || !!state.pendingAssignment;
    dom.spinBtn.disabled = locked || eligibleCount < 2;
    dom.nameInput.disabled = locked;
    dom.addBtn.disabled = locked;
    dom.bulkInput.disabled = locked;
    dom.addBulkBtn.disabled = locked;
    dom.resetBtn.disabled = locked;
    dom.enableAllBtn.disabled = locked || state.participants.length === 0;
    dom.excludeAllBtn.disabled = locked || state.participants.length === 0;
    dom.clearHistoryBtn.disabled = locked || !state.assignment;
    dom.restrictionsBtn.disabled = locked || state.participants.length === 0;
    dom.openRevealBtn.disabled = !state.assignment;
    dom.toggleResultsBtn.disabled = !state.assignment;
  }

  function renderAssignmentResult() {
    const has = !!state.assignment;
    dom.resultControls.style.display = has ? 'flex' : 'none';
    dom.toggleResultsBtn.textContent = state.resultsHidden ? 'Mostrar resultados' : 'Ocultar resultados';

    if (!has) {
      dom.historyList.innerHTML =
        '<div class="empty-state">' +
          '<span class="empty-state-icon" aria-hidden="true">🎁</span>' +
          '<strong>Aún no hay un sorteo</strong>' +
          'Cuando generes el intercambio, la asignación aparecerá aquí.' +
        '</div>';
      return;
    }

    if (state.resultsHidden) {
      dom.historyList.innerHTML =
        '<div class="result-hidden-panel">' +
          '<strong>Resultados ocultos</strong>' +
          'Usa "Mostrar resultados" para ver la tabla completa o "Revelar individualmente" para consultar uno por uno.' +
        '</div>';
      return;
    }

    dom.historyList.innerHTML = buildAssignmentTableHtml(state.assignment);
  }

  function buildAssignmentTableHtml(assignment) {
    const rows = assignment.map(pair => {
      const giver = getParticipantById(pair.giverId);
      const receiver = getParticipantById(pair.receiverId);
      const giverName = giver ? giver.name : '(eliminado)';
      const receiverName = receiver ? receiver.name : '(eliminado)';
      return (
        '<tr>' +
          '<td>' + escapeHtml(giverName) + '</td>' +
          '<td class="assignment-arrow">→</td>' +
          '<td><span class="gift-name"><span class="gift-icon" aria-hidden="true">🎁</span>' + escapeHtml(receiverName) + '</span></td>' +
        '</tr>'
      );
    }).join('');

    return (
      '<div class="assignment-table-wrap">' +
        '<table class="assignment-table">' +
          '<thead><tr><th>Participante</th><th></th><th>Le regala a</th></tr></thead>' +
          '<tbody>' + rows + '</tbody>' +
        '</table>' +
      '</div>'
    );
  }

  function renderAll() {
    renderStats();
    renderParticipantsList();
    renderWheelStatus();
    renderControls();
    renderAssignmentResult();
    setupCanvas();
    drawWheel();
  }



  // --------------------------------------------------
  // RULETA (CANVAS)
  // --------------------------------------------------
  function setupCanvas() {
    // Medir el contenedor (no el canvas) para evitar bucles de crecimiento al
    // asignar width/height en pixels físicos según el devicePixelRatio.
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const wrapper = dom.canvas.parentElement;
    const rect = wrapper.getBoundingClientRect();
    if (rect.width <= 0) return; // vista oculta: se recalculará al hacer visible
    const padding = parseFloat(getComputedStyle(wrapper).paddingLeft) * 2 || 20;
    const displaySize = Math.max(120, Math.floor(rect.width - padding));
    const size = Math.round(displaySize * dpr);
    if (dom.canvas.width !== size || dom.canvas.height !== size) {
      dom.canvas.width = size;
      dom.canvas.height = size;
    }
  }

  function getCanvasSize() {
    return {
      size: dom.canvas.width,
      cx: dom.canvas.width / 2,
      cy: dom.canvas.height / 2,
      radius: (dom.canvas.width / 2) - 10
    };
  }

  function drawWheel() {
    const { size, cx, cy, radius } = getCanvasSize();
    ctx.clearRect(0, 0, size, size);
    const eligible = getEligibleParticipants();
    if (eligible.length === 0) {
      drawEmptyWheel(cx, cy, radius);
      return;
    }

    const n = eligible.length;
    const segmentAngle = (Math.PI * 2) / n;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(state.rotation);

    for (let i = 0; i < n; i++) {
      const start = i * segmentAngle;
      const end = start + segmentAngle;
      const color = WHEEL_COLORS[i % WHEEL_COLORS.length];
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, radius, start, end);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      const baseStroke = n > 80 ? 1 : (n > 40 ? 1.5 : 2.5);
      ctx.lineWidth = Math.max(0.5, baseStroke * (radius / 340));
      ctx.stroke();
      drawSegmentLabel(eligible[i].name, start, segmentAngle, radius, n);
    }

    const ringScale = radius / 340;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 6 * ringScale;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, radius - (3 * ringScale), 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(31, 42, 55, 0.08)';
    ctx.lineWidth = 2 * ringScale;
    ctx.stroke();
    ctx.restore();
    drawCenterCap(cx, cy, radius / 340);
  }

  function drawSegmentLabel(name, startAngle, segmentAngle, radius, total) {
    const mid = startAngle + segmentAngle / 2;
    const scale = radius / 340;
    ctx.save();
    ctx.rotate(mid);
    let fontSize;
    if (total <= 6) fontSize = 22;
    else if (total <= 10) fontSize = 19;
    else if (total <= 16) fontSize = 16;
    else if (total <= 24) fontSize = 14;
    else if (total <= 36) fontSize = 12;
    else if (total <= 50) fontSize = 10;
    else fontSize = 9;
    if (total > 60) fontSize = 8;
    fontSize = Math.max(7, Math.round(fontSize * scale));
    ctx.font = '700 ' + fontSize + 'px Manrope, Arial, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    const outerPadding = 22 * scale;
    const innerPadding = 58 * scale;
    const available = radius - outerPadding - innerPadding;
    const maxWidth = Math.max(24 * scale, available);
    let label = String(name);
    label = truncateText(ctx, label, maxWidth);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
    ctx.shadowBlur = 4 * scale;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 1;
    if (segmentAngle < 0.07) { ctx.restore(); return; }
    ctx.fillText(label, radius - outerPadding, 0);
    ctx.restore();
  }

  function truncateText(context, text, maxWidth) {
    if (context.measureText(text).width <= maxWidth) return text;
    const ellipsis = '…';
    let trimmed = text;
    while (trimmed.length > 1 && context.measureText(trimmed + ellipsis).width > maxWidth) {
      trimmed = trimmed.slice(0, -1);
    }
    return trimmed.length < text.length ? trimmed.trimEnd() + ellipsis : trimmed;
  }

  function drawEmptyWheel(cx, cy, radius) {
    const scale = radius / 340;
    ctx.save();
    ctx.translate(cx, cy);
    const grad = ctx.createRadialGradient(0, 0, radius * 0.1, 0, 0, radius);
    grad.addColorStop(0, '#FAFAFC');
    grad.addColorStop(1, '#ECEEF3');
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    const n = 12;
    const seg = (Math.PI * 2) / n;
    for (let i = 0; i < n; i++) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, radius, i * seg, (i + 1) * seg);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? '#F3F4F8' : '#EAECEF';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2 * scale;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.strokeStyle = '#DDE1E9';
    ctx.lineWidth = 5 * scale;
    ctx.stroke();
    ctx.fillStyle = '#7B8794';
    ctx.font = '700 ' + Math.round(22 * scale) + 'px Manrope, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Agrega participantes', 0, -12 * scale);
    ctx.font = '500 ' + Math.round(15 * scale) + 'px Manrope, Arial, sans-serif';
    ctx.fillStyle = '#9AA3AF';
    ctx.fillText('para activar la ruleta', 0, 18 * scale);
    ctx.restore();
    drawCenterCap(cx, cy, scale);
  }

  function drawCenterCap(cx, cy, scale) {
    const s = scale || (dom.canvas.width / 700);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 38 * s, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = 'rgba(31, 42, 55, 0.18)';
    ctx.shadowBlur = 10 * s;
    ctx.shadowOffsetY = 2 * s;
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, 38 * s, 0, Math.PI * 2);
    ctx.strokeStyle = '#E8EAEE';
    ctx.lineWidth = 2 * s;
    ctx.stroke();
    const grad = ctx.createLinearGradient(cx, cy - 24 * s, cx, cy + 24 * s);
    grad.addColorStop(0, '#F59E7B');
    grad.addColorStop(1, '#D85A3A');
    ctx.beginPath();
    ctx.arc(cx, cy, 26 * s, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 ' + Math.round(20 * s) + 'px Manrope, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★', cx, cy + 1 * s);
  }



  // --------------------------------------------------
  // SORTEO (ASIGNACIÓN COMPLETA)
  // --------------------------------------------------
  function spin() {
    if (state.isSpinning || state.pendingAssignment) return;

    const eligible = getEligibleParticipants();
    if (eligible.length < 2) {
      renderWheelStatus();
      wiggleSpinButton();
      return;
    }

    // Generar asignación válida antes de animar
    const result = buildAssignment(eligible);
    if (!result.ok) {
      showFeedback('No existe una combinación válida con las restricciones actuales. Modifica algunas restricciones para continuar', 'error');
      dom.wheelStatus.textContent = 'No existe una combinación válida con las restricciones actuales.';
      dom.wheelStatus.className = 'wheel-status is-warn';
      wiggleSpinButton();
      // Abrir modal informativo simple usando el modal de confirmación? Mejor usar feedback + status.
      openInfoModal(
        'No hay combinación válida',
        'No existe una combinación válida con las restricciones actuales. Modifica algunas restricciones para continuar'
      );
      return;
    }

    // Animación visual de ruleta
    const startRotation = state.rotation;
    const fullSpins = 6 + Math.floor(Math.random() * 3);
    const extra = Math.random() * Math.PI * 2;
    const targetRotation = startRotation + (Math.PI * 2 * fullSpins) + extra;
    const duration = 5000 + Math.random() * 1200;
    const startTime = performance.now();

    state.isSpinning = true;
    state.pendingAssignment = result.pairs;
    renderWheelStatus();
    renderControls();
    renderParticipantsList();

    function easeOutQuart(t) {
      return 1 - Math.pow(1 - t, 4);
    }

    function animate(now) {
      const elapsed = now - startTime;
      const t = clamp(elapsed / duration, 0, 1);
      state.rotation = startRotation + (targetRotation - startRotation) * easeOutQuart(t);
      drawWheel();
      if (t < 1) {
        requestAnimationFrame(animate);
        return;
      }
      state.rotation = normalizeRotation(targetRotation);
      drawWheel();
      state.isSpinning = false;
      renderControls();
      renderParticipantsList();
      renderWheelStatus();
      showAssignmentResult(state.pendingAssignment);
    }

    requestAnimationFrame(animate);
  }

  function normalizeRotation(rotation) {
    const twoPi = Math.PI * 2;
    return ((rotation % (twoPi * 20)) + (twoPi * 20)) % (twoPi * 20);
  }

  function wiggleSpinButton() {
    dom.spinBtn.classList.remove('is-wiggle');
    void dom.spinBtn.offsetWidth;
    dom.spinBtn.classList.add('is-wiggle');
  }

  function showAssignmentResult(pairs) {
    state.assignment = pairs;
    state.pendingAssignment = null;
    state.resultsHidden = false;
    syncBaselineFromState();

    dom.winnerName.textContent = 'Se generó una asignación válida para ' + pairs.length + ' participantes.';
    dom.assignmentTableWrap.innerHTML = buildAssignmentTableHtml(pairs);
    openModal(dom.winnerModal);
    launchConfetti();
    renderAll();
    // Cambiar a pestaña resultado para que quede visible al cerrar modal
    // (lo dejamos disponible; el usuario puede verla)
  }

  function openInfoModal(title, message) {
    // Reutiliza el modal de confirmación como aviso simple
    dom.confirmTitle.textContent = title;
    dom.confirmMessage.textContent = message;
    dom.confirmOkBtn.textContent = 'Entendido';
    dom.confirmCancelBtn.style.display = 'none';
    confirmAction = () => {
      dom.confirmCancelBtn.style.display = '';
      dom.confirmOkBtn.textContent = 'Sí, reiniciar';
    };
    // Al cerrar por cancelar/overlay/escape también restaurar
    confirmCancelAction = () => {
      dom.confirmCancelBtn.style.display = '';
      dom.confirmOkBtn.textContent = 'Sí, reiniciar';
    };
    openModal(dom.confirmModal);
  }



  // --------------------------------------------------
  // MODALES / CONFETTI
  // --------------------------------------------------
  let confirmAction = null;
  let confirmCancelAction = null;

  function openModal(modalEl) {
    modalEl.classList.add('is-open');
    modalEl.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => {
      const focusTarget = modalEl.querySelector('button:not([disabled]), select, input, textarea');
      if (focusTarget) focusTarget.focus({ preventScroll: true });
    });
  }

  function closeModal(modalEl) {
    modalEl.classList.remove('is-open');
    modalEl.setAttribute('aria-hidden', 'true');
    if (!document.querySelector('.modal-overlay.is-open')) {
      document.body.style.overflow = '';
    }
  }

  function launchConfetti() {
    const container = dom.modalConfetti;
    container.innerHTML = '';
    const colors = ['#F59E7B', '#D85A3A', '#3D9B8F', '#F2B45C', '#5B7FB8', '#8A6BB1', '#4FAF7B', '#F7D7CF'];
    const pieceCount = 42;
    for (let i = 0; i < pieceCount; i++) {
      const piece = document.createElement('span');
      piece.className = 'confetti-piece';
      const sizeW = 6 + Math.random() * 8;
      const sizeH = 8 + Math.random() * 12;
      piece.style.left = (Math.random() * 100) + '%';
      piece.style.width = sizeW.toFixed(1) + 'px';
      piece.style.height = sizeH.toFixed(1) + 'px';
      piece.style.backgroundColor = colors[i % colors.length];
      piece.style.animationDuration = (2.4 + Math.random() * 2.2).toFixed(2) + 's';
      piece.style.animationDelay = (Math.random() * 0.6).toFixed(2) + 's';
      piece.style.borderRadius = Math.random() > 0.5 ? '50%' : '2px';
      container.appendChild(piece);
    }
  }

  function clearConfetti() {
    dom.modalConfetti.innerHTML = '';
  }

  function openConfirm({ title, message, okText, cancelText, onConfirm, onCancel }) {
    dom.confirmTitle.textContent = title;
    dom.confirmMessage.textContent = message;
    dom.confirmOkBtn.textContent = okText || 'Confirmar';
    dom.confirmCancelBtn.textContent = cancelText || 'Cancelar';
    dom.confirmCancelBtn.style.display = '';
    confirmAction = typeof onConfirm === 'function' ? onConfirm : null;
    confirmCancelAction = typeof onCancel === 'function' ? onCancel : null;
    openModal(dom.confirmModal);
  }

  function closeConfirm(runCancel) {
    const cancelFn = confirmCancelAction;
    confirmAction = null;
    confirmCancelAction = null;
    closeModal(dom.confirmModal);
    if (runCancel && typeof cancelFn === 'function') cancelFn();
  }

  function runConfirmAction() {
    const action = confirmAction;
    const cancelFn = confirmCancelAction;
    confirmAction = null;
    confirmCancelAction = null;
    closeModal(dom.confirmModal);
    // restaurar por si venía de info modal
    dom.confirmCancelBtn.style.display = '';
    if (typeof action === 'function') action();
    // no ejecutar cancel
    void cancelFn;
  }

  // --------------------------------------------------
  // REVELACIÓN INDIVIDUAL
  // --------------------------------------------------
  function openRevealModal() {
    if (!state.assignment) {
      showFeedback('Primero genera un sorteo para poder revelar resultados.', 'error');
      return;
    }
    renderRevealSelect();
    hideRevealResult();
    openModal(dom.revealModal);
  }

  function renderRevealSelect() {
    const eligibleIdsInAssignment = new Set();
    (state.assignment || []).forEach(p => {
      eligibleIdsInAssignment.add(p.giverId);
      eligibleIdsInAssignment.add(p.receiverId);
    });

    // Mostrar givers presentes en la asignación
    const givers = (state.assignment || []).map(pair => getParticipantById(pair.giverId)).filter(Boolean);
    if (givers.length === 0) {
      dom.revealPersonSelect.innerHTML = '<option value="">No hay resultados</option>';
      dom.revealPersonSelect.disabled = true;
      return;
    }
    dom.revealPersonSelect.disabled = false;
    dom.revealPersonSelect.innerHTML = '<option value="">Selecciona un participante...</option>' +
      givers.map(g => '<option value="' + escapeHtml(g.id) + '">' + escapeHtml(g.name) + '</option>').join('');
  }

  function hideRevealResult() {
    dom.revealCard.innerHTML = '<p class="reveal-placeholder">Selecciona un nombre y pulsa "Mostrar".</p>';
  }

  function showRevealResult() {
    const giverId = dom.revealPersonSelect.value;
    if (!giverId) {
      dom.revealCard.innerHTML = '<p class="reveal-placeholder">Selecciona un participante primero.</p>';
      return;
    }
    const pair = (state.assignment || []).find(p => p.giverId === giverId);
    const giver = getParticipantById(giverId);
    const receiver = pair ? getParticipantById(pair.receiverId) : null;
    if (!giver || !pair || !receiver) {
      dom.revealCard.innerHTML = '<p class="reveal-placeholder">No se encontró una asignación para esta persona.</p>';
      return;
    }
    dom.revealCard.innerHTML =
      '<p class="reveal-result-label">Resultado para <strong>' + escapeHtml(giver.name) + '</strong>:</p>' +
      '<p class="reveal-result-name">' + escapeHtml(giver.name) + '</p>' +
      '<p class="reveal-result-arrow">le regala a</p>' +
      '<p class="reveal-result-name"><span>' + escapeHtml(receiver.name) + '</span></p>';
  }



  // --------------------------------------------------
  // REINICIO / LIMPIAR RESULTADO / TABS
  // --------------------------------------------------
  function resetDraw() {
    if (state.isSpinning) return;
    openConfirm({
      title: 'Reiniciar sorteo',
      message: 'Se limpiarán los resultados del sorteo y se quitarán las exclusiones. Los participantes y sus restricciones se conservarán. ¿Deseas continuar?',
      okText: 'Sí, reiniciar',
      onConfirm: () => {
        closeModal(dom.winnerModal);
        clearConfetti();
        clearAssignmentResults(true);
        syncBaselineFromState();
        rebuildStateFromBaseline();
        state.rotation = 0;
        renderAll();
        showFeedback('Resultados limpiados. Se conservaron participantes y restricciones.', 'success');
      }
    });
  }

  function clearCurrentResult() {
    if (state.isSpinning) return;
    if (!state.assignment) return;
    openConfirm({
      title: 'Limpiar resultado',
      message: 'Se eliminará la asignación actual del intercambio. Los participantes y sus restricciones no se modificarán.',
      okText: 'Sí, limpiar',
      onConfirm: () => {
        clearAssignmentResults(true);
        renderAll();
        showFeedback('Resultado limpiado.', 'success');
      }
    });
  }

  function switchTab(tabName) {
    const isParticipants = tabName === 'participants';
    dom.tabBtnParticipants.classList.toggle('is-active', isParticipants);
    dom.tabBtnHistory.classList.toggle('is-active', !isParticipants);
    dom.tabBtnParticipants.setAttribute('aria-selected', isParticipants ? 'true' : 'false');
    dom.tabBtnHistory.setAttribute('aria-selected', !isParticipants ? 'true' : 'false');
    dom.tabBtnParticipants.tabIndex = isParticipants ? 0 : -1;
    dom.tabBtnHistory.tabIndex = !isParticipants ? 0 : -1;
    dom.tabParticipants.hidden = !isParticipants;
    dom.tabHistory.hidden = isParticipants;
  }

  // --------------------------------------------------
  // EVENTOS
  // --------------------------------------------------
  function bindEvents() {
    dom.addBtn.addEventListener('click', handleAddSingle);
    dom.nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleAddSingle();
      }
    });
    dom.nameInput.addEventListener('input', () => {
      dom.nameInput.classList.remove('input-error');
      if (dom.feedbackMsg.classList.contains('is-error')) clearFeedback();
    });

    dom.addBulkBtn.addEventListener('click', () => {
      if (state.isSpinning) return;
      const text = dom.bulkInput.value;
      if (!normalizeName(text)) {
        showFeedback('Pega al menos un nombre en la lista.', 'error');
        return;
      }
      addParticipantsBulk(text);
      dom.bulkInput.value = '';
    });

    // Lista (delegación)
    dom.participantsList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn || state.isSpinning) return;
      const action = btn.getAttribute('data-action');
      const id = btn.getAttribute('data-id');
      if (!id) return;
      if (action === 'delete') {
        removeParticipant(id);
      } else if (action === 'edit-restrictions') {
        renderRestrictionsModal();
        dom.restrictionOwnerSelect.value = id;
        renderRestrictionTargets();
        renderRestrictionTags();
        openModal(dom.restrictionsModal);
      }
    });

    dom.participantsList.addEventListener('change', (e) => {
      const input = e.target.closest('[data-action="toggle"]');
      if (!input) return;
      const id = input.getAttribute('data-id');
      if (id) toggleExcluded(id, !input.checked);
    });

    dom.enableAllBtn.addEventListener('click', () => setAllExcluded(false));
    dom.excludeAllBtn.addEventListener('click', () => setAllExcluded(true));
    dom.restrictionsBtn.addEventListener('click', openRestrictionsModal);

    // Restricciones modal
    dom.restrictionOwnerSelect.addEventListener('change', () => {
      renderRestrictionTargets();
      renderRestrictionTags();
    });

    dom.addRestrictionBtn.addEventListener('click', () => {
      const ownerId = dom.restrictionOwnerSelect.value;
      const targetId = dom.restrictionTargetSelect.value;
      if (!ownerId || !targetId) {
        showFeedback('Selecciona un participante y una persona a restringir.', 'error');
        return;
      }
      const res = addRestriction(ownerId, targetId);
      if (!res.ok) {
        if (res.reason === 'self') showFeedback('Una persona no puede agregarse a sí misma como restricción; ya es regla automática.', 'error');
        else if (res.reason === 'duplicate') showFeedback('Esa restricción ya existe.', 'error');
        return;
      }
      renderAll();
      renderRestrictionsModal();
    });

    dom.restrictionTags.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action="remove-restriction"]');
      if (!btn) return;
      removeRestriction(btn.getAttribute('data-owner'), btn.getAttribute('data-target'));
    });

    dom.closeRestrictionsBtn.addEventListener('click', closeRestrictionsModal);
    dom.restrictionsModal.addEventListener('click', (e) => {
      if (e.target === dom.restrictionsModal) closeRestrictionsModal();
    });

    // Sorteo
    dom.spinBtn.addEventListener('click', spin);

    // Tabs
    dom.tabBtnParticipants.addEventListener('click', () => switchTab('participants'));
    dom.tabBtnHistory.addEventListener('click', () => switchTab('history'));

    // Resultados
    dom.resetBtn.addEventListener('click', resetDraw);
    dom.clearHistoryBtn.addEventListener('click', clearCurrentResult);
    dom.toggleResultsBtn.addEventListener('click', () => {
      state.resultsHidden = !state.resultsHidden;
      renderAssignmentResult();
      renderControls();
    });
    dom.openRevealBtn.addEventListener('click', openRevealModal);
    dom.openRevealFromModalBtn.addEventListener('click', () => {
      closeModal(dom.winnerModal);
      clearConfetti();
      switchTab('history');
      openRevealModal();
    });

    // Modal resultado
    dom.closeWinnerBtn.addEventListener('click', () => {
      closeModal(dom.winnerModal);
      clearConfetti();
      switchTab('history');
      renderControls();
    });
    dom.winnerModal.addEventListener('click', (e) => {
      if (e.target === dom.winnerModal) {
        closeModal(dom.winnerModal);
        clearConfetti();
        switchTab('history');
        renderControls();
      }
    });

    // Reveal
    dom.revealShowBtn.addEventListener('click', showRevealResult);
    dom.revealHideBtn.addEventListener('click', hideRevealResult);
    dom.revealPersonSelect.addEventListener('change', hideRevealResult);
    dom.closeRevealBtn.addEventListener('click', () => closeModal(dom.revealModal));
    dom.revealModal.addEventListener('click', (e) => {
      if (e.target === dom.revealModal) closeModal(dom.revealModal);
    });

    // Confirm
    dom.confirmCancelBtn.addEventListener('click', () => closeConfirm(true));
    dom.confirmOkBtn.addEventListener('click', runConfirmAction);
    dom.confirmModal.addEventListener('click', (e) => {
      if (e.target === dom.confirmModal) closeConfirm(true);
    });

    // Escape (solo cuando la modalidad intercambio está activa)
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!window.TOMBOLA_APP || !window.TOMBOLA_APP.isActive('secret')) return;
      if (dom.revealModal.classList.contains('is-open')) { closeModal(dom.revealModal); return; }
      if (dom.restrictionsModal.classList.contains('is-open')) { closeRestrictionsModal(); return; }
      if (dom.winnerModal.classList.contains('is-open')) {
        closeModal(dom.winnerModal);
        clearConfetti();
        switchTab('history');
        renderControls();
        return;
      }
      if (dom.confirmModal.classList.contains('is-open')) { closeConfirm(true); return; }
    });

    window.addEventListener('resize', () => {
      if (window.TOMBOLA_APP && window.TOMBOLA_APP.isActive('secret')) handleResize();
    });
    window.addEventListener('tombola:modechange', () => {
      if (window.TOMBOLA_APP && window.TOMBOLA_APP.isActive('secret')) {
        setupCanvas();
        drawWheel();
      }
    });
  }

  function handleAddSingle() {
    if (state.isSpinning) return;
    const name = normalizeName(dom.nameInput.value);
    if (!name) {
      dom.nameInput.classList.add('input-error');
      showFeedback('Escribe un nombre antes de agregar.', 'error');
      dom.nameInput.focus();
      return;
    }
    const result = addParticipant(name);
    if (!result.ok) {
      if (result.reason === 'duplicate') {
        dom.nameInput.classList.add('input-error');
        showFeedback('"' + name + '" ya está en la lista.', 'error');
      } else {
        showFeedback('No se pudo agregar el nombre.', 'error');
      }
      dom.nameInput.focus();
      return;
    }
    dom.nameInput.value = '';
    dom.nameInput.classList.remove('input-error');
    showFeedback('Se agregó "' + name + '".', 'success');
    dom.nameInput.focus();
  }

  let resizeTimer = null;
  function handleResize() {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      setupCanvas();
      drawWheel();
    }, 80);
  }

  // --------------------------------------------------
  // INICIALIZACIÓN
  // --------------------------------------------------
  function seedInitialParticipants() {
    const demoNames = ['Ana', 'Luis', 'María', 'Carlos', 'Sofía', 'Pedro', 'Valentina', 'Diego'];
    demoNames.forEach(name => {
      state.participants.push(createParticipant(name));
      ensureBaselineEntry(name);
    });
    syncBaselineFromState();
  }

  function init() {
    seedInitialParticipants();
    bindEvents();
    switchTab('participants');
    renderAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();

/**
 * TÓMBOLA - Ruleta de sorteos (modalidad tradicional con regalos encadenados)
 * Basada en el código original de la ruleta, ampliada con restricciones por ID.
 * Al iniciar un ciclo se elige al azar quién regala; las restricciones quitan a
 * las personas no válidas de la ruleta, que solo gira entre los destinatarios
 * posibles. Quien recibe pasa a ser el nuevo regalador y sale de la ruleta al
 * haber dado y recibido; el primer regalador se mantiene hasta recibir.
 */
(() => {
  'use strict';

  // --------------------------------------------------
  // ESTADO
  // --------------------------------------------------
  const state = {
    participants: [],   // { id: string, name: string, excluded: boolean, restrictedIds: string[] }
    baseline: [],       // { name: string, restrictedNames: string[] } (conserva participantes y restricciones)
    winners: [],        // { number: number, giverName: string, receiverName: string }
    receivedIds: [],    // IDs de quienes ya recibieron regalo
    gaveIds: [],        // IDs de quienes ya regalaron
    currentGiverId: null,
    firstGiverId: null, // primer regalador del ciclo: no sale de la ruleta hasta recibir
    isSpinning: false,
    rotation: 0,        // radianes
    pendingResult: null // { giver, receiver } mientras el modal está abierto
  };

  // --------------------------------------------------
  // DOM (sufijo Trad para la modalidad tradicional)
  // --------------------------------------------------
  function getEl(id) {
    return document.getElementById(id + 'Trad');
  }

  const dom = {
    statTotal: getEl('statTotal'),
    statEligible: getEl('statEligible'),
    statExcluded: getEl('statExcluded'),
    statRemaining: getEl('statRemaining'),

    canvas: getEl('wheelCanvas'),
    giverBanner: getEl('giverBanner'),
    giverName: getEl('giverName'),
    wheelStatus: getEl('wheelStatus'),
    spinBtn: getEl('spinBtn'),

    tabBtnParticipants: getEl('tabBtnParticipants'),
    tabBtnHistory: getEl('tabBtnHistory'),
    tabParticipants: getEl('tab-participants'),
    tabHistory: getEl('tab-history'),
    tabCountParticipants: getEl('tabCountParticipants'),
    tabCountHistory: getEl('tabCountHistory'),

    nameInput: getEl('nameInput'),
    addBtn: getEl('addBtn'),
    bulkInput: getEl('bulkInput'),
    addBulkBtn: getEl('addBulkBtn'),
    feedbackMsg: getEl('feedbackMsg'),
    participantsList: getEl('participantsList'),
    listSummary: getEl('listSummary'),
    enableAllBtn: getEl('enableAllBtn'),
    excludeAllBtn: getEl('excludeAllBtn'),
    restrictionsBtn: getEl('restrictionsBtn'),
    resetBtn: getEl('resetBtn'),

    historyList: getEl('historyList'),
    clearHistoryBtn: getEl('clearHistoryBtn'),

    winnerModal: getEl('winnerModal'),
    giverNameModal: getEl('giverNameModal'),
    winnerName: getEl('winnerName'),
    winnerNote: getEl('winnerNote'),
    closeWinnerBtn: getEl('closeWinnerBtn'),
    modalConfetti: getEl('modalConfetti'),

    restrictionsModal: getEl('restrictionsModal'),
    restrictionOwnerSelect: getEl('restrictionOwnerSelect'),
    restrictionTargetSelect: getEl('restrictionTargetSelect'),
    addRestrictionBtn: getEl('addRestrictionBtn'),
    restrictionTags: getEl('restrictionTags'),
    restrictionCount: getEl('restrictionCount'),
    restrictionsSummary: getEl('restrictionsSummary'),
    closeRestrictionsBtn: getEl('closeRestrictionsBtn'),
    restrictionOwnerHint: getEl('restrictionOwnerHint'),

    confirmModal: getEl('confirmModal'),
    confirmTitle: getEl('confirmTitle'),
    confirmMessage: getEl('confirmMessage'),
    confirmOkBtn: getEl('confirmOkBtn'),
    confirmCancelBtn: getEl('confirmCancelBtn')
  };

  const ctx = dom.canvas.getContext('2d');

  // Paleta de colores para los segmentos (buen contraste con texto blanco/oscuro)
  const WHEEL_COLORS = [
    '#E86A58', // coral
    '#3D9B8F', // teal
    '#F2B45C', // amber
    '#5B7FB8', // blue
    '#8A6BB1', // purple
    '#4FAF7B', // green
    '#E07C9A', // pink
    '#6C8EAD', // slate blue
    '#D98E5A', // orange
    '#7AAE8A', // sage
    '#B07AAE', // mauve
    '#5FA8A0'  // sea
  ];

  const NO_SOLUTION_MESSAGE = 'No existe una combinación válida con las restricciones actuales. Modifica algunas restricciones para continuar';

  // --------------------------------------------------
  // UTILIDADES
  // --------------------------------------------------
  function uid() {
    return 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
  }

  function normalizeName(name) {
    return String(name || '').trim().replace(/\s+/g, ' ');
  }

  function nameKey(name) {
    return normalizeName(name).toLocaleLowerCase('es');
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = a[i];
      a[i] = a[j];
      a[j] = tmp;
    }
    return a;
  }

  function getEligibleParticipants() {
    return state.participants.filter(p => !p.excluded);
  }

  function getParticipantById(id) {
    return state.participants.find(p => p.id === id) || null;
  }

  function hasReceived(id) {
    return state.receivedIds.includes(id);
  }

  function hasGave(id) {
    return state.gaveIds.includes(id);
  }

  // Quien ya dio y recibió completó su participación y sale de la ruleta.
  function isCompleted(id) {
    return hasReceived(id) && hasGave(id);
  }

  // Participantes aún activos en el ciclo (no excluidos y sin completar).
  function getActivePool() {
    return state.participants.filter(p => !p.excluded && !isCompleted(p.id));
  }

  function isCycleCompleted() {
    return getEligibleParticipants().length >= 2 && getActivePool().length === 0;
  }

  // Segmentos reales de la ruleta: solo las personas a las que el regalador
  // actual sí puede regalar (sin restringidas, sin sí mismo y sin completadas).
  function getWheelSegments() {
    const giver = ensureCurrentGiver();
    if (!giver) return [];
    return getRawValidCandidates(giver.id, getActivePool());
  }

  function isRestricted(giverId, targetId) {
    const giver = getParticipantById(giverId);
    return !!(giver && Array.isArray(giver.restrictedIds) && giver.restrictedIds.includes(targetId));
  }

  function isNameTaken(name, excludeId) {
    const key = nameKey(name);
    return state.participants.some(p => p.id !== excludeId && nameKey(p.name) === key);
  }

  function showFeedback(message, type) {
    dom.feedbackMsg.textContent = message;
    dom.feedbackMsg.className = 'feedback-msg' + (type ? ' is-' + type : '');
  }

  function clearFeedback() {
    dom.feedbackMsg.textContent = '';
    dom.feedbackMsg.className = 'feedback-msg';
  }

  // --------------------------------------------------
  // BASELINE (conserva participantes y restricciones)
  // --------------------------------------------------
  function findBaselineEntry(name) {
    const key = nameKey(name);
    return state.baseline.find(b => nameKey(b.name) === key) || null;
  }

  function ensureBaselineEntry(name) {
    const clean = normalizeName(name);
    if (!clean) return null;
    let entry = findBaselineEntry(clean);
    if (!entry) {
      entry = { name: clean, restrictedNames: [] };
      state.baseline.push(entry);
    }
    return entry;
  }

  function removeBaselineEntry(name) {
    const key = nameKey(name);
    state.baseline = state.baseline.filter(b => nameKey(b.name) !== key);
    state.baseline.forEach(b => {
      b.restrictedNames = (b.restrictedNames || []).filter(n => nameKey(n) !== key);
    });
  }

  function syncBaselineFromState() {
    state.participants.forEach(p => {
      const entry = ensureBaselineEntry(p.name);
      entry.name = p.name;
    });
    state.participants.forEach(p => {
      const entry = ensureBaselineEntry(p.name);
      const names = (p.restrictedIds || [])
        .map(id => getParticipantById(id))
        .filter(Boolean)
        .map(x => x.name);
      const seen = new Set();
      entry.restrictedNames = [];
      names.forEach(n => {
        const k = nameKey(n);
        if (!seen.has(k) && k !== nameKey(p.name)) {
          seen.add(k);
          entry.restrictedNames.push(n);
        }
      });
    });
    const currentKeys = new Set(state.participants.map(p => nameKey(p.name)));
    state.baseline = state.baseline.filter(b => currentKeys.has(nameKey(b.name)));
  }

  function rebuildStateFromBaseline() {
    state.participants = state.baseline.map(b => ({
      id: uid(),
      name: normalizeName(b.name),
      excluded: false,
      restrictedIds: []
    }));
    state.participants.forEach(p => {
      const entry = findBaselineEntry(p.name);
      const restrictedNames = (entry && entry.restrictedNames) ? entry.restrictedNames : [];
      p.restrictedIds = restrictedNames
        .map(rName => {
          const target = state.participants.find(x => nameKey(x.name) === nameKey(rName));
          return target ? target.id : null;
        })
        .filter(Boolean)
        .filter(id => id !== p.id);
    });
  }

  // --------------------------------------------------
  // RESTRICCIONES (mismo sistema que la modalidad Intercambio)
  // --------------------------------------------------
  function getRestrictionTargets(ownerId) {
    const owner = getParticipantById(ownerId);
    if (!owner) return [];
    const ids = Array.isArray(owner.restrictedIds) ? owner.restrictedIds : [];
    return ids.map(id => getParticipantById(id)).filter(Boolean);
  }

  function resetChainProgress(notify) {
    const wasActive = state.receivedIds.length > 0 || state.gaveIds.length > 0 || !!state.currentGiverId;
    state.receivedIds = [];
    state.gaveIds = [];
    state.currentGiverId = null;
    state.firstGiverId = null;
    state.pendingResult = null;
    if (wasActive && notify) {
      showFeedback('Se reinició la cadena de regalos actual; los participantes y restricciones se conservaron.', 'success');
    }
  }

  function addRestriction(ownerId, targetId) {
    if (state.isSpinning) return { ok: false, reason: 'spinning' };
    const owner = getParticipantById(ownerId);
    const target = getParticipantById(targetId);
    if (!owner || !target) return { ok: false, reason: 'missing' };
    if (owner.id === target.id) return { ok: false, reason: 'self' };

    owner.restrictedIds = Array.isArray(owner.restrictedIds) ? owner.restrictedIds : [];
    target.restrictedIds = Array.isArray(target.restrictedIds) ? target.restrictedIds : [];
    if (owner.restrictedIds.includes(target.id) || target.restrictedIds.includes(owner.id)) {
      return { ok: false, reason: 'duplicate' };
    }

    // Restricciones mutuas: ninguno de los dos puede regalarle al otro
    owner.restrictedIds.push(target.id);
    target.restrictedIds.push(owner.id);
    syncBaselineFromState();
    resetChainProgress(true);
    return { ok: true };
  }

  function removeRestriction(ownerId, targetId) {
    if (state.isSpinning) return;
    const owner = getParticipantById(ownerId);
    const target = getParticipantById(targetId);
    if (!owner || !target) return;
    owner.restrictedIds = (owner.restrictedIds || []).filter(id => id !== targetId);
    target.restrictedIds = (target.restrictedIds || []).filter(id => id !== ownerId);
    syncBaselineFromState();
    resetChainProgress(true);
    renderAll();
    renderRestrictionsModal();
  }

  function openRestrictionsModal() {
    if (state.isSpinning) return;
    renderRestrictionsModal();
    openModal(dom.restrictionsModal);
  }

  function closeRestrictionsModal() {
    closeModal(dom.restrictionsModal);
  }

  function renderRestrictionsModal() {
    const participants = state.participants.slice();
    const previousOwner = dom.restrictionOwnerSelect.value;

    if (participants.length === 0) {
      dom.restrictionOwnerSelect.innerHTML = '<option value="">No hay participantes</option>';
      dom.restrictionTargetSelect.innerHTML = '<option value="">No hay participantes</option>';
      dom.restrictionOwnerSelect.disabled = true;
      dom.restrictionTargetSelect.disabled = true;
      dom.addRestrictionBtn.disabled = true;
    } else {
      dom.restrictionOwnerSelect.disabled = false;
      dom.restrictionOwnerSelect.innerHTML = participants.map(p =>
        '<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.name) + '</option>'
      ).join('');
      if (previousOwner && participants.some(p => p.id === previousOwner)) {
        dom.restrictionOwnerSelect.value = previousOwner;
      }
    }

    renderRestrictionTargets();
    renderRestrictionTags();
    renderRestrictionsSummary();
  }

  function renderRestrictionTargets() {
    const ownerId = dom.restrictionOwnerSelect.value;
    const owner = getParticipantById(ownerId);
    if (!owner) {
      dom.restrictionTargetSelect.innerHTML = '<option value="">—</option>';
      dom.restrictionTargetSelect.disabled = true;
      dom.addRestrictionBtn.disabled = true;
      return;
    }

    const restricted = new Set(owner.restrictedIds || []);
    const options = state.participants.filter(p => p.id !== owner.id && !restricted.has(p.id));

    if (options.length === 0) {
      const msg = state.participants.length <= 1
        ? 'No hay otros participantes'
        : 'No hay más personas disponibles';
      dom.restrictionTargetSelect.innerHTML = '<option value="">' + escapeHtml(msg) + '</option>';
      dom.restrictionTargetSelect.disabled = true;
      dom.addRestrictionBtn.disabled = true;
    } else {
      dom.restrictionTargetSelect.disabled = false;
      dom.addRestrictionBtn.disabled = false;
      dom.restrictionTargetSelect.innerHTML = options.map(p =>
        '<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.name) + '</option>'
      ).join('');
    }

    dom.restrictionOwnerHint.textContent = owner
      ? 'Configura a quiénes no pueden intercambiar regalos con "' + owner.name + '" (restricción mutua). Nadie puede regalarse a sí mismo (regla automática).'
      : 'Las restricciones son mutuas. Nadie puede regalarse a sí mismo (regla automática).';
  }

  function renderRestrictionTags() {
    const ownerId = dom.restrictionOwnerSelect.value;
    const owner = getParticipantById(ownerId);
    const targets = owner ? getRestrictionTargets(ownerId) : [];

    dom.restrictionCount.textContent = String(targets.length);

    if (!owner) {
      dom.restrictionTags.innerHTML = '<p class="restrictions-empty">Agrega participantes para configurar restricciones.</p>';
      return;
    }
    if (targets.length === 0) {
      dom.restrictionTags.innerHTML = '<p class="restrictions-empty">Sin restricciones. Esta persona puede regalarle a cualquiera (excepto a sí misma).</p>';
      return;
    }

    dom.restrictionTags.innerHTML = targets.map(t =>
      '<span class="restriction-tag">' +
        '<span title="' + escapeHtml(t.name) + '">' + escapeHtml(t.name) + '</span>' +
        '<button type="button" class="tag-remove" data-action="remove-restriction" data-owner="' + escapeHtml(owner.id) + '" data-target="' + escapeHtml(t.id) + '" aria-label="Quitar restricción a ' + escapeHtml(t.name) + '">✕</button>' +
      '</span>'
    ).join('');
  }

  function renderRestrictionsSummary() {
    if (state.participants.length === 0) {
      dom.restrictionsSummary.innerHTML = '<p class="restrictions-empty" style="padding:12px;">No hay participantes.</p>';
      return;
    }

    dom.restrictionsSummary.innerHTML = state.participants.map(p => {
      const targets = getRestrictionTargets(p.id);
      const rule = targets.length === 0
        ? '<span class="restriction-row-rule is-none">Sin restricciones</span>'
        : '<span class="restriction-row-rule">No intercambia regalos con: <strong>' + targets.map(t => escapeHtml(t.name)).join(', ') + '</strong></span>';
      return (
        '<div class="restriction-row">' +
          '<div class="restriction-row-name">' + escapeHtml(p.name) + '</div>' +
          rule +
        '</div>'
      );
    }).join('');
  }

  // --------------------------------------------------
  // CADENA DE REGALOS Y VALIDACIÓN CON BACKTRACKING
  // --------------------------------------------------
  // Al iniciar el ciclo se elige al azar quién regala entre quienes siguen activos,
  // prefiriendo a alguien con cadena válida para no bloquear el sorteo sin motivo.
  function ensureCurrentGiver() {
    if (state.currentGiverId) {
      const giver = getParticipantById(state.currentGiverId);
      if (giver && !giver.excluded && !isCompleted(giver.id)) return giver;
    }
    const pool = getActivePool();
    if (pool.length === 0) {
      state.currentGiverId = null;
      return null;
    }

    const candidates = shuffle(pool);
    for (const candidate of candidates) {
      state.currentGiverId = candidate.id;
      state.firstGiverId = candidate.id;
      if (getRawValidCandidates(candidate.id, pool).length > 0) return candidate;
    }
    // Ningún regalador permite completar la cadena: se conserva uno con su
    // regla de cierre para que la ruleta quede vacía y muestre el mensaje.
    state.currentGiverId = candidates[0].id;
    state.firstGiverId = candidates[0].id;
    return candidates[0];
  }

  // Comprueba si desde giverId se puede completar la cadena para que todos los
  // integrantes de `remaining` reciban exactamente un regalo respetando restricciones.
  // El primer regalador solo puede ser el último destinatario (cierra el ciclo).
  function canCompleteChain(giverId, remaining) {
    const memo = new Map();
    let steps = 0;
    const maxSteps = 100000;

    function recurse(currentGiverId, pending) {
      if (pending.length === 0) return true;
      steps++;
      if (steps > maxSteps) return false;

      const key = currentGiverId + '|' + pending.map(p => p.id).sort().join(',');
      if (memo.has(key)) return memo.get(key);

      const candidates = pending.filter(p =>
        p.id !== currentGiverId &&
        !isRestricted(currentGiverId, p.id) &&
        (p.id !== state.firstGiverId || pending.length === 1)
      );

      let ok = false;
      const shuffled = shuffle(candidates);
      for (const c of shuffled) {
        const nextPending = pending.filter(x => x.id !== c.id);
        if (recurse(c.id, nextPending)) {
          ok = true;
          break;
        }
      }
      memo.set(key, ok);
      return ok;
    }

    return recurse(giverId, remaining);
  }

  // Destinatarios posibles para un regalador dado dentro de `pool`:
  // solo quienes aún no recibieron, respetando restricciones y cadena completa.
  function getRawValidCandidates(giverId, pool) {
    const pendingAll = pool.filter(p => !hasReceived(p.id));
    const firstGiverCanReceive = pendingAll.length === 1;
    const candidates = pendingAll.filter(p =>
      p.id !== giverId &&
      !isRestricted(giverId, p.id) &&
      (p.id !== state.firstGiverId || firstGiverCanReceive)
    );
    return candidates.filter(c =>
      canCompleteChain(c.id, pendingAll.filter(x => x.id !== c.id))
    );
  }

  // --------------------------------------------------
  // GESTIÓN DE PARTICIPANTES
  // --------------------------------------------------
  function createParticipant(name) {
    return { id: uid(), name: normalizeName(name), excluded: false, restrictedIds: [] };
  }

  function addParticipant(rawName, options) {
    const opts = options || {};
    const name = normalizeName(rawName);

    if (!name) return { ok: false, reason: 'empty' };
    if (isNameTaken(name)) return { ok: false, reason: 'duplicate', name: name };

    state.participants.push(createParticipant(name));
    ensureBaselineEntry(name);
    syncBaselineFromState();
    resetChainProgress(false);

    if (!opts.silent) renderAll();
    return { ok: true, name: name };
  }

  function addParticipantsBulk(rawText) {
    if (state.isSpinning) return;

    const lines = String(rawText || '').split(/\r?\n/);
    let added = 0;
    let duplicates = 0;
    let empty = 0;

    lines.forEach(line => {
      const name = normalizeName(line);
      if (!name) {
        empty++;
        return;
      }
      if (isNameTaken(name)) {
        duplicates++;
        return;
      }
      state.participants.push(createParticipant(name));
      ensureBaselineEntry(name);
      added++;
    });

    syncBaselineFromState();
    resetChainProgress(false);
    renderAll();

    const parts = [];
    if (added > 0) parts.push('Se agregaron ' + added + ' participante' + (added === 1 ? '' : 's') + '.');
    if (duplicates > 0) parts.push(duplicates + ' duplicado' + (duplicates === 1 ? '' : 's') + ' omitido' + (duplicates === 1 ? '' : 's') + '.');
    const meaningfulEmpty = lines.length > 1 || (lines.length === 1 && normalizeName(lines[0]) === '');
    if (added === 0 && duplicates === 0 && meaningfulEmpty) {
      showFeedback('No se encontró ningún nombre válido para agregar.', 'error');
      return;
    }
    if (added === 0 && duplicates > 0) {
      showFeedback('No se agregó ninguno: todos eran duplicados o vacíos.', 'error');
      return;
    }
    if (parts.length > 0) {
      showFeedback(parts.join(' '), added > 0 ? 'success' : 'error');
    }
  }

  function removeParticipant(id) {
    if (state.isSpinning) return;
    const p = getParticipantById(id);
    if (!p) return;

    state.participants = state.participants.filter(x => x.id !== id);
    removeBaselineEntry(p.name);
    state.participants.forEach(x => {
      x.restrictedIds = (x.restrictedIds || []).filter(rid => rid !== id);
    });
    syncBaselineFromState();
    resetChainProgress(false);
    showFeedback('Se eliminó a "' + p.name + '" de la lista.', 'success');
    renderAll();
  }

  function toggleExcluded(id, excluded) {
    if (state.isSpinning) return;
    const p = getParticipantById(id);
    if (!p) return;
    p.excluded = !!excluded;
    resetChainProgress(false);
    renderAll();
  }

  function setAllExcluded(excluded) {
    if (state.isSpinning) return;
    if (state.participants.length === 0) return;
    state.participants.forEach(p => { p.excluded = !!excluded; });
    resetChainProgress(false);
    renderAll();
  }

  // --------------------------------------------------
  // RENDERIZADO
  // --------------------------------------------------
  function renderStats() {
    const total = state.participants.length;
    const eligible = getEligibleParticipants().length;
    const excluded = total - eligible;

    dom.statTotal.textContent = String(total);
    dom.statEligible.textContent = String(eligible);
    dom.statExcluded.textContent = String(excluded);
    dom.statRemaining.textContent = String(getWheelSegments().length);

    dom.tabCountParticipants.textContent = String(total);
    dom.tabCountHistory.textContent = String(state.winners.length);
  }

  function renderParticipantsList() {
    const total = state.participants.length;
    const eligible = getEligibleParticipants().length;
    const excluded = total - eligible;
    const wheelIds = new Set(getWheelSegments().map(p => p.id));
    const completed = state.participants.filter(p => !p.excluded && isCompleted(p.id)).length;
    const outThisTurn = getActivePool().filter(p => !wheelIds.has(p.id)).length;

    dom.listSummary.textContent = total + ' participante' + (total === 1 ? '' : 's') +
      ' · ' + wheelIds.size + ' en ruleta' +
      ' · ' + outThisTurn + ' fuera este tiro' +
      ' · ' + completed + ' completaron' +
      ' · ' + excluded + ' excluido' + (excluded === 1 ? '' : 's');

    if (total === 0) {
      dom.participantsList.innerHTML =
        '<div class="empty-state">' +
          '<span class="empty-state-icon" aria-hidden="true">📝</span>' +
          '<strong>No hay participantes todavía</strong>' +
          'Agrega nombres uno por uno o pega una lista para comenzar.' +
        '</div>';
      return;
    }

    const disabledAttr = state.isSpinning ? ' disabled' : '';
    const html = state.participants.map((p, index) => {
      const isExcluded = !!p.excluded;
      const isGiver = p.id === state.currentGiverId && wheelIds.size > 0;
      const isCompletedPerson = !isExcluded && isCompleted(p.id);
      const isInWheel = wheelIds.has(p.id);
      let statusClass = 'status-active';
      let statusText = 'En juego';
      let itemClass = 'participant-item';

      if (isExcluded) {
        statusClass = 'status-excluded';
        statusText = 'Excluido';
        itemClass += ' is-excluded';
      } else if (isCompletedPerson) {
        statusClass = 'status-received';
        statusText = 'Completó';
        itemClass += ' is-received';
      } else if (isGiver) {
        statusClass = 'status-giver';
        statusText = 'Regala ahora';
        itemClass += ' is-giver';
      } else if (!isInWheel) {
        statusClass = 'status-restricted';
        statusText = 'Fuera por restricción';
        itemClass += ' is-restricted';
      }

      const safeName = escapeHtml(p.name);
      const label = 'Excluir a ' + safeName;
      const restrictionCount = (p.restrictedIds || []).length;
      const restrictionLabel = restrictionCount > 0
        ? '<span class="participant-restrictions" title="Restricciones configuradas">' + restrictionCount + ' restricción' + (restrictionCount === 1 ? '' : 'es') + '</span>'
        : '<span class="participant-restrictions is-none">Sin restricciones</span>';

      return (
        '<div class="' + itemClass + '" data-id="' + escapeHtml(p.id) + '">' +
          '<span class="participant-num">' + (index + 1) + '</span>' +
          '<div class="toggle-wrap" title="' + (isExcluded ? 'Habilitar' : 'Excluir') + '">' +
            '<input type="checkbox" class="toggle-input" data-action="toggle" data-id="' + escapeHtml(p.id) + '" ' +
              (isExcluded ? '' : 'checked') +
              ' aria-label="' + label + '"' + disabledAttr + '>' +
            '<span class="toggle-ui" aria-hidden="true"></span>' +
          '</div>' +
          '<div class="participant-main">' +
            '<span class="participant-name" title="' + safeName + '">' + safeName + '</span>' +
            restrictionLabel +
          '</div>' +
          '<span class="participant-status ' + statusClass + '">' + statusText + '</span>' +
          '<button type="button" class="icon-btn" data-action="edit-restrictions" data-id="' + escapeHtml(p.id) + '" ' +
            'aria-label="Administrar restricciones de ' + safeName + '" title="Restricciones"' + disabledAttr + '>' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
              '<circle cx="12" cy="12" r="3"></circle>' +
              '<path d="M19 12a7 7 0 0 0-.1-1l2.1-1.6-1.5-2.6-2.4 1a7 7 0 0 0-1.7-1l-.3-2.6h-3l-.3 2.6a7 7 0 0 0-1.7 1l-2.4-1-1.5 2.6L5.1 11a7 7 0 0 0 0 2l-2.1 1.6 1.5 2.6 2.4-1a7 7 0 0 0 1.7 1l.3 2.6h3l.3-2.6a7 7 0 0 0 1.7-1l2.4 1 1.5-2.6L18.9 13a7 7 0 0 0 .1-1Z"></path>' +
            '</svg>' +
          '</button>' +
          '<button type="button" class="icon-btn" data-action="delete" data-id="' + escapeHtml(p.id) + '" ' +
            'aria-label="Eliminar a ' + safeName + '" title="Eliminar"' + disabledAttr + '>' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
              '<path d="M18 6 6 18"></path>' +
              '<path d="m6 6 12 12"></path>' +
            '</svg>' +
          '</button>' +
        '</div>'
      );
    }).join('');

    dom.participantsList.innerHTML = html;
  }

  function renderHistory() {
    if (state.winners.length === 0) {
      dom.historyList.innerHTML =
        '<div class="empty-state">' +
          '<span class="empty-state-icon" aria-hidden="true">🎁</span>' +
          '<strong>Aún no hay regalos asignados</strong>' +
          'Cuando gires la ruleta, cada asignación aparecerá aquí.' +
        '</div>';
      return;
    }

    const items = state.winners.slice().reverse();
    dom.historyList.innerHTML = items.map(w => {
      return (
        '<div class="history-item">' +
          '<div class="history-rank">#' + w.number + '</div>' +
          '<div class="history-info">' +
            '<span class="history-name"><span class="history-giver" title="' + escapeHtml(w.giverName) + '">' + escapeHtml(w.giverName) + '</span>' +
              '<span class="history-arrow">→ 🎁</span>' +
              '<span title="' + escapeHtml(w.receiverName) + '">' + escapeHtml(w.receiverName) + '</span></span>' +
            '<span class="history-meta">Tiro ' + w.number + ' · ' + escapeHtml(w.receiverName) + ' pasa a regalar</span>' +
          '</div>' +
          '<span class="history-badge">Tiro ' + w.number + '</span>' +
        '</div>'
      );
    }).join('');
  }

  function renderWheelStatus() {
    const total = state.participants.length;
    const eligibleCount = getEligibleParticipants().length;
    const segments = getWheelSegments();
    const giver = getParticipantById(state.currentGiverId);
    const completed = isCycleCompleted();

    dom.wheelStatus.className = 'wheel-status';
    if (giver && !state.isSpinning && segments.length > 0) {
      dom.giverBanner.hidden = false;
      dom.giverName.textContent = giver.name;
    } else {
      dom.giverBanner.hidden = true;
    }

    if (state.isSpinning) {
      dom.wheelStatus.textContent = 'Girando... ¡Buena suerte!';
      dom.wheelStatus.classList.add('is-ready');
      return;
    }

    if (total === 0) {
      dom.wheelStatus.textContent = 'Agrega participantes para comenzar.';
      return;
    }

    if (eligibleCount < 2) {
      dom.wheelStatus.textContent = 'Se necesitan al menos 2 participantes elegibles para el intercambio.';
      dom.wheelStatus.classList.add('is-warn');
      return;
    }

    if (completed) {
      dom.wheelStatus.textContent = '¡Intercambio completado! Todos los participantes dieron y recibieron su regalo. Reinicia el sorteo para volver a empezar.';
      dom.wheelStatus.classList.add('is-ready');
      return;
    }

    if (segments.length === 0) {
      dom.wheelStatus.textContent = NO_SOLUTION_MESSAGE;
      dom.wheelStatus.classList.add('is-warn');
      return;
    }

    const giverText = giver ? giver.name + ' regala ahora · ' : '';
    const pool = getActivePool();
    const blocked = pool.length - 1 - segments.length;
    const blockedText = blocked > 0 ? ' · ' + blocked + ' fuera por restricciones' : '';
    dom.wheelStatus.textContent = giverText + segments.length + ' persona' + (segments.length === 1 ? '' : 's') + ' en la ruleta' + blockedText;
    dom.wheelStatus.classList.add('is-ready');
  }

  function renderControls() {
    const locked = state.isSpinning || !!state.pendingResult;
    const segments = getWheelSegments();
    const canSpin = segments.length > 0 && getEligibleParticipants().length >= 2;

    dom.spinBtn.disabled = locked || !canSpin;
    dom.nameInput.disabled = locked;
    dom.addBtn.disabled = locked;
    dom.bulkInput.disabled = locked;
    dom.addBulkBtn.disabled = locked;
    dom.resetBtn.disabled = locked;
    dom.enableAllBtn.disabled = locked || state.participants.length === 0;
    dom.excludeAllBtn.disabled = locked || state.participants.length === 0;
    dom.restrictionsBtn.disabled = locked;
    dom.clearHistoryBtn.disabled = locked || state.winners.length === 0;
  }

  function renderAll() {
    if (!state.isSpinning && !state.pendingResult) ensureCurrentGiver();
    renderStats();
    renderParticipantsList();
    renderHistory();
    renderWheelStatus();
    renderControls();
    setupCanvas();
    drawWheel();
  }

  // --------------------------------------------------
  // RULETA (CANVAS)
  // --------------------------------------------------
  function setupCanvas() {
    // Medir el contenedor (no el canvas) para evitar bucles de crecimiento al
    // asignar width/height en pixels físicos según el devicePixelRatio.
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const wrapper = dom.canvas.parentElement;
    const rect = wrapper.getBoundingClientRect();
    if (rect.width <= 0) return; // vista oculta: se recalculará al hacer visible
    const padding = parseFloat(getComputedStyle(wrapper).paddingLeft) * 2 || 20;
    const displaySize = Math.max(120, Math.floor(rect.width - padding));
    const size = Math.round(displaySize * dpr);
    if (dom.canvas.width !== size || dom.canvas.height !== size) {
      dom.canvas.width = size;
      dom.canvas.height = size;
    }
  }

  function getCanvasSize() {
    return {
      size: dom.canvas.width,
      cx: dom.canvas.width / 2,
      cy: dom.canvas.height / 2,
      radius: (dom.canvas.width / 2) - 10
    };
  }

  function drawWheel() {
    const { size, cx, cy, radius } = getCanvasSize();
    ctx.clearRect(0, 0, size, size);

    const segments = getWheelSegments();

    if (segments.length === 0) {
      const title = isCycleCompleted() ? '¡Intercambio completado!' : 'Sin destinatarios válidos';
      const subtitle = isCycleCompleted() ? 'Todos dieron y recibieron' : 'Revisa las restricciones';
      drawEmptyWheel(cx, cy, radius, title, subtitle);
      return;
    }

    const n = segments.length;
    const segmentAngle = (Math.PI * 2) / n;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(state.rotation);

    for (let i = 0; i < n; i++) {
      const start = i * segmentAngle;
      const end = start + segmentAngle;
      const color = WHEEL_COLORS[i % WHEEL_COLORS.length];

      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, radius, start, end);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();

      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      const baseStroke = n > 80 ? 1 : (n > 40 ? 1.5 : 2.5);
      ctx.lineWidth = Math.max(0.5, baseStroke * (radius / 340));
      ctx.stroke();

      drawSegmentLabel(segments[i].name, start, segmentAngle, radius, n);
    }

    const ringScale = radius / 340;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 6 * ringScale;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, radius - (3 * ringScale), 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(31, 42, 55, 0.08)';
    ctx.lineWidth = 2 * ringScale;
    ctx.stroke();

    ctx.restore();
    drawCenterCap(cx, cy, radius / 340);
  }

  function drawSegmentLabel(name, startAngle, segmentAngle, radius, total) {
    const mid = startAngle + segmentAngle / 2;
    const scale = radius / 340;

    ctx.save();
    ctx.rotate(mid);

    let fontSize;
    if (total <= 6) fontSize = 22;
    else if (total <= 10) fontSize = 19;
    else if (total <= 16) fontSize = 16;
    else if (total <= 24) fontSize = 14;
    else if (total <= 36) fontSize = 12;
    else if (total <= 50) fontSize = 10;
    else fontSize = 9;

    if (total > 60) {
      fontSize = 8;
    }
    fontSize = Math.max(7, Math.round(fontSize * scale));

    ctx.font = '700 ' + fontSize + 'px Manrope, Arial, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';

    const outerPadding = 22 * scale;
    const innerPadding = 58 * scale;
    const available = radius - outerPadding - innerPadding;
    const maxWidth = Math.max(24 * scale, available);

    let label = String(name);
    label = truncateText(ctx, label, maxWidth);

    ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
    ctx.shadowBlur = 4 * scale;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 1;

    if (segmentAngle < 0.07) {
      ctx.restore();
      return;
    }

    ctx.fillText(label, radius - outerPadding, 0);
    ctx.restore();
  }

  function truncateText(context, text, maxWidth) {
    if (context.measureText(text).width <= maxWidth) return text;
    const ellipsis = '…';
    let trimmed = text;
    while (trimmed.length > 1 && context.measureText(trimmed + ellipsis).width > maxWidth) {
      trimmed = trimmed.slice(0, -1);
    }
    return trimmed.length < text.length ? trimmed.trimEnd() + ellipsis : trimmed;
  }

  function drawEmptyWheel(cx, cy, radius, title, subtitle) {
    const scale = radius / 340;
    const line1 = title || 'Agrega participantes';
    const line2 = subtitle || 'para activar la ruleta';
    ctx.save();
    ctx.translate(cx, cy);

    const grad = ctx.createRadialGradient(0, 0, radius * 0.1, 0, 0, radius);
    grad.addColorStop(0, '#FAFAFC');
    grad.addColorStop(1, '#ECEEF3');
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    const n = 12;
    const seg = (Math.PI * 2) / n;
    for (let i = 0; i < n; i++) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, radius, i * seg, (i + 1) * seg);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? '#F3F4F8' : '#EAECEF';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2 * scale;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.strokeStyle = '#DDE1E9';
    ctx.lineWidth = 5 * scale;
    ctx.stroke();

    ctx.fillStyle = '#7B8794';
    ctx.font = '700 ' + Math.round(22 * scale) + 'px Manrope, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(line1, 0, -12 * scale);
    ctx.font = '500 ' + Math.round(15 * scale) + 'px Manrope, Arial, sans-serif';
    ctx.fillStyle = '#9AA3AF';
    ctx.fillText(line2, 0, 18 * scale);

    ctx.restore();
    drawCenterCap(cx, cy, scale);
  }

  function drawCenterCap(cx, cy, scale) {
    const s = scale || (dom.canvas.width / 700);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 38 * s, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = 'rgba(31, 42, 55, 0.18)';
    ctx.shadowBlur = 10 * s;
    ctx.shadowOffsetY = 2 * s;
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(cx, cy, 38 * s, 0, Math.PI * 2);
    ctx.strokeStyle = '#E8EAEE';
    ctx.lineWidth = 2 * s;
    ctx.stroke();

    const grad = ctx.createLinearGradient(cx, cy - 24 * s, cx, cy + 24 * s);
    grad.addColorStop(0, '#F59E7B');
    grad.addColorStop(1, '#D85A3A');
    ctx.beginPath();
    ctx.arc(cx, cy, 26 * s, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 ' + Math.round(20 * s) + 'px Manrope, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★', cx, cy + 1 * s);
  }

  // --------------------------------------------------
  // SORTEO / GIRO
  // --------------------------------------------------
  function spin() {
    if (state.isSpinning) return;

    const giver = ensureCurrentGiver();
    const segments = getWheelSegments();
    if (getEligibleParticipants().length < 2) {
      renderWheelStatus();
      wiggleSpinButton();
      return;
    }

    if (isCycleCompleted()) {
      renderWheelStatus();
      wiggleSpinButton();
      return;
    }

    if (segments.length === 0) {
      showFeedback(NO_SOLUTION_MESSAGE, 'error');
      renderWheelStatus();
      renderControls();
      wiggleSpinButton();
      return;
    }

    // Selección aleatoria uniforme entre los segmentos de la ruleta
    // (ya filtrados por restricciones, propio regalador y personas completadas)
    const winner = segments[Math.floor(Math.random() * segments.length)];
    state.pendingResult = { giver: giver, receiver: winner };

    if (segments.length === 1) {
      announceResult(giver, winner);
      renderControls();
      renderParticipantsList();
      return;
    }

    // Calcular rotación objetivo para que el segmento del destinatario quede bajo la flecha (arriba)
    const n = segments.length;
    const winnerIndex = segments.findIndex(p => p.id === winner.id);
    const segmentAngle = (Math.PI * 2) / n;
    const pointerAngle = -Math.PI / 2;
    const segmentMid = (winnerIndex * segmentAngle) + (segmentAngle / 2);
    const maxOffset = segmentAngle * 0.35;
    const randomOffset = (Math.random() * 2 - 1) * maxOffset;

    let targetRotation = pointerAngle - segmentMid + randomOffset;
    const minSpins = 6;
    const maxSpins = 9;
    const fullSpins = minSpins + Math.floor(Math.random() * (maxSpins - minSpins + 1));
    const minTarget = state.rotation + (Math.PI * 2 * minSpins);

    while (targetRotation < minTarget) {
      targetRotation += Math.PI * 2;
    }
    const extraSpins = Math.max(0, fullSpins - minSpins);
    targetRotation += extraSpins * Math.PI * 2;

    const startRotation = state.rotation;
    const totalDelta = targetRotation - startRotation;
    const duration = 5500 + Math.random() * 1500; // 5.5s - 7s
    const startTime = performance.now();

    state.isSpinning = true;
    renderWheelStatus();
    renderControls();
    renderParticipantsList();

    function easeOutQuart(t) {
      return 1 - Math.pow(1 - t, 4);
    }

    function animate(now) {
      const elapsed = now - startTime;
      const t = clamp(elapsed / duration, 0, 1);
      const eased = easeOutQuart(t);

      state.rotation = startRotation + totalDelta * eased;
      drawWheel();

      if (t < 1) {
        requestAnimationFrame(animate);
        return;
      }

      state.rotation = targetRotation;
      state.rotation = normalizeRotation(state.rotation);
      drawWheel();

      state.isSpinning = false;
      renderControls();
      renderParticipantsList();
      renderWheelStatus();

      announceResult(giver, winner);
    }

    requestAnimationFrame(animate);
  }

  function normalizeRotation(rotation) {
    const twoPi = Math.PI * 2;
    return ((rotation % (twoPi * 20)) + (twoPi * 20)) % (twoPi * 20);
  }

  function wiggleSpinButton() {
    dom.spinBtn.classList.remove('is-wiggle');
    void dom.spinBtn.offsetWidth;
    dom.spinBtn.classList.add('is-wiggle');
  }

  // --------------------------------------------------
  // RESULTADO / MODAL
  // --------------------------------------------------
  function announceResult(giver, receiver) {
    state.pendingResult = { giver: giver, receiver: receiver };
    dom.giverNameModal.textContent = giver.name;
    dom.winnerName.textContent = receiver.name;

    const firstGiverNote = (state.firstGiverId === giver.id)
      ? ' ' + giver.name + ' permanece en la ruleta hasta recibir su propio regalo.'
      : '';
    dom.winnerNote.textContent = receiver.name + ' recibió el regalo y pasa a regalar en el siguiente tiro; al hacerlo quedará fuera de la ruleta.' + firstGiverNote;

    openModal(dom.winnerModal);
    launchConfetti();
  }

  function confirmWinnerAndClose() {
    const result = state.pendingResult;
    closeModal(dom.winnerModal);
    clearConfetti();

    if (!result) return;

    const record = {
      number: state.winners.length + 1,
      giverName: result.giver.name,
      receiverName: result.receiver.name
    };
    state.winners.push(record);

    state.receivedIds.push(result.receiver.id);
    state.gaveIds.push(result.giver.id);
    state.currentGiverId = result.receiver.id;
    state.pendingResult = null;

    const completed = isCycleCompleted();
    showFeedback(completed
      ? '¡Intercambio completado! Todos los participantes elegibles regalaron y recibieron.'
      : 'Regalo: "' + record.giverName + '" → "' + record.receiverName + '". Ahora regala "' + record.receiverName + '".', 'success');
    renderAll();
  }

  function openModal(modalEl) {
    modalEl.classList.add('is-open');
    modalEl.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => {
      const focusTarget = modalEl.querySelector('button:not([disabled])');
      if (focusTarget) focusTarget.focus({ preventScroll: true });
    });
  }

  function closeModal(modalEl) {
    modalEl.classList.remove('is-open');
    modalEl.setAttribute('aria-hidden', 'true');
    if (!document.querySelector('.modal-overlay.is-open')) {
      document.body.style.overflow = '';
    }
  }

  function launchConfetti() {
    const container = dom.modalConfetti;
    container.innerHTML = '';
    const colors = ['#F59E7B', '#D85A3A', '#3D9B8F', '#F2B45C', '#5B7FB8', '#8A6BB1', '#4FAF7B', '#F7D7CF'];
    const pieceCount = 42;
    for (let i = 0; i < pieceCount; i++) {
      const piece = document.createElement('span');
      piece.className = 'confetti-piece';
      const sizeW = 6 + Math.random() * 8;
      const sizeH = 8 + Math.random() * 12;
      piece.style.left = (Math.random() * 100) + '%';
      piece.style.width = sizeW.toFixed(1) + 'px';
      piece.style.height = sizeH.toFixed(1) + 'px';
      piece.style.backgroundColor = colors[i % colors.length];
      piece.style.animationDuration = (2.4 + Math.random() * 2.2).toFixed(2) + 's';
      piece.style.animationDelay = (Math.random() * 0.6).toFixed(2) + 's';
      piece.style.borderRadius = Math.random() > 0.5 ? '50%' : '2px';
      container.appendChild(piece);
    }
  }

  function clearConfetti() {
    dom.modalConfetti.innerHTML = '';
  }

  // --------------------------------------------------
  // CONFIRMACIÓN
  // --------------------------------------------------
  let confirmAction = null;

  function openConfirm({ title, message, okText, onConfirm }) {
    dom.confirmTitle.textContent = title;
    dom.confirmMessage.textContent = message;
    dom.confirmOkBtn.textContent = okText || 'Confirmar';
    confirmAction = typeof onConfirm === 'function' ? onConfirm : null;
    openModal(dom.confirmModal);
  }

  function closeConfirm() {
    confirmAction = null;
    closeModal(dom.confirmModal);
  }

  function runConfirmAction() {
    const action = confirmAction;
    closeConfirm();
    if (action) action();
  }

  // --------------------------------------------------
  // REINICIO / HISTORIAL
  // --------------------------------------------------
  function resetDraw() {
    if (state.isSpinning) return;

    openConfirm({
      title: 'Reiniciar sorteo',
      message: 'Se restaurarán todos los participantes originales con sus restricciones, se quitarán las exclusiones y se limpiará el historial de regalos. ¿Deseas continuar?',
      okText: 'Sí, reiniciar',
      onConfirm: () => {
        rebuildStateFromBaseline();
        state.winners = [];
        resetChainProgress(false);
        state.rotation = 0;
        clearFeedback();
        closeModal(dom.winnerModal);
        clearConfetti();
        renderAll();
        showFeedback('Sorteo reiniciado. Se restauraron los participantes originales y sus restricciones.', 'success');
      }
    });
  }

  function clearHistory() {
    if (state.isSpinning) return;
    if (state.winners.length === 0) return;

    openConfirm({
      title: 'Limpiar historial',
      message: 'Se eliminará el historial de regalos. Los participantes, su progreso y sus restricciones no se modificarán. ¿Deseas continuar?',
      okText: 'Sí, limpiar',
      onConfirm: () => {
        state.winners = [];
        renderHistory();
        renderStats();
        renderControls();
        showFeedback('Historial limpiado.', 'success');
      }
    });
  }

  // --------------------------------------------------
  // TABS
  // --------------------------------------------------
  function switchTab(tabName) {
    const isParticipants = tabName === 'participants';

    dom.tabBtnParticipants.classList.toggle('is-active', isParticipants);
    dom.tabBtnHistory.classList.toggle('is-active', !isParticipants);

    dom.tabBtnParticipants.setAttribute('aria-selected', isParticipants ? 'true' : 'false');
    dom.tabBtnHistory.setAttribute('aria-selected', !isParticipants ? 'true' : 'false');

    dom.tabBtnParticipants.tabIndex = isParticipants ? 0 : -1;
    dom.tabBtnHistory.tabIndex = !isParticipants ? 0 : -1;

    dom.tabParticipants.hidden = !isParticipants;
    dom.tabHistory.hidden = isParticipants;
  }

  // --------------------------------------------------
  // EVENTOS
  // --------------------------------------------------
  function bindEvents() {
    dom.addBtn.addEventListener('click', handleAddSingle);
    dom.nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleAddSingle();
      }
    });
    dom.nameInput.addEventListener('input', () => {
      dom.nameInput.classList.remove('input-error');
      if (dom.feedbackMsg.classList.contains('is-error')) {
        clearFeedback();
      }
    });

    dom.addBulkBtn.addEventListener('click', () => {
      if (state.isSpinning) return;
      const text = dom.bulkInput.value;
      if (!normalizeName(text)) {
        showFeedback('Pega al menos un nombre en la lista.', 'error');
        return;
      }
      addParticipantsBulk(text);
      dom.bulkInput.value = '';
    });

    dom.participantsList.addEventListener('click', (e) => {
      const editBtn = e.target.closest('[data-action="edit-restrictions"]');
      if (editBtn) {
        const ownerId = editBtn.getAttribute('data-id');
        if (ownerId) {
          renderRestrictionsModal();
          if (ownerId) dom.restrictionOwnerSelect.value = ownerId;
          renderRestrictionTargets();
          renderRestrictionTags();
          openModal(dom.restrictionsModal);
        }
        return;
      }
      const btn = e.target.closest('[data-action="delete"]');
      if (!btn) return;
      const id = btn.getAttribute('data-id');
      if (id) removeParticipant(id);
    });

    dom.participantsList.addEventListener('change', (e) => {
      const input = e.target.closest('[data-action="toggle"]');
      if (!input) return;
      const id = input.getAttribute('data-id');
      if (id) toggleExcluded(id, !input.checked);
    });

    dom.enableAllBtn.addEventListener('click', () => setAllExcluded(false));
    dom.excludeAllBtn.addEventListener('click', () => setAllExcluded(true));
    dom.restrictionsBtn.addEventListener('click', openRestrictionsModal);

    // Restricciones modal
    dom.restrictionOwnerSelect.addEventListener('change', () => {
      renderRestrictionTargets();
      renderRestrictionTags();
    });

    dom.addRestrictionBtn.addEventListener('click', () => {
      const ownerId = dom.restrictionOwnerSelect.value;
      const targetId = dom.restrictionTargetSelect.value;
      if (!ownerId || !targetId) {
        showFeedback('Selecciona un participante y una persona a restringir.', 'error');
        return;
      }
      const res = addRestriction(ownerId, targetId);
      if (!res.ok) {
        if (res.reason === 'self') showFeedback('Una persona no puede agregarse a sí misma como restricción; ya es regla automática.', 'error');
        else if (res.reason === 'duplicate') showFeedback('Esa restricción ya existe.', 'error');
        return;
      }
      renderAll();
      renderRestrictionsModal();
    });

    dom.restrictionTags.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action="remove-restriction"]');
      if (!btn) return;
      removeRestriction(btn.getAttribute('data-owner'), btn.getAttribute('data-target'));
    });

    dom.closeRestrictionsBtn.addEventListener('click', closeRestrictionsModal);
    dom.restrictionsModal.addEventListener('click', (e) => {
      if (e.target === dom.restrictionsModal) closeRestrictionsModal();
    });

    dom.spinBtn.addEventListener('click', spin);

    dom.tabBtnParticipants.addEventListener('click', () => switchTab('participants'));
    dom.tabBtnHistory.addEventListener('click', () => switchTab('history'));

    dom.resetBtn.addEventListener('click', resetDraw);
    dom.clearHistoryBtn.addEventListener('click', clearHistory);

    dom.closeWinnerBtn.addEventListener('click', confirmWinnerAndClose);
    dom.winnerModal.addEventListener('click', (e) => {
      if (e.target === dom.winnerModal) {
        confirmWinnerAndClose();
      }
    });

    dom.confirmCancelBtn.addEventListener('click', closeConfirm);
    dom.confirmOkBtn.addEventListener('click', runConfirmAction);
    dom.confirmModal.addEventListener('click', (e) => {
      if (e.target === dom.confirmModal) {
        closeConfirm();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (!window.TOMBOLA_APP || !window.TOMBOLA_APP.isActive('traditional')) return;
      if (e.key === 'Escape') {
        if (dom.restrictionsModal.classList.contains('is-open')) {
          closeRestrictionsModal();
          return;
        }
        if (dom.winnerModal.classList.contains('is-open')) {
          confirmWinnerAndClose();
          return;
        }
        if (dom.confirmModal.classList.contains('is-open')) {
          closeConfirm();
          return;
        }
      }
    });

    window.addEventListener('resize', handleResize);
    window.addEventListener('tombola:modechange', () => {
      if (window.TOMBOLA_APP && window.TOMBOLA_APP.isActive('traditional')) {
        setupCanvas();
        drawWheel();
      }
    });
  }

  function handleAddSingle() {
    if (state.isSpinning) return;
    const raw = dom.nameInput.value;
    const name = normalizeName(raw);

    if (!name) {
      dom.nameInput.classList.add('input-error');
      showFeedback('Escribe un nombre antes de agregar.', 'error');
      dom.nameInput.focus();
      return;
    }

    const result = addParticipant(name);
    if (!result.ok) {
      if (result.reason === 'duplicate') {
        dom.nameInput.classList.add('input-error');
        showFeedback('"' + name + '" ya está en la lista.', 'error');
      } else {
        showFeedback('No se pudo agregar el nombre.', 'error');
      }
      dom.nameInput.focus();
      return;
    }

    dom.nameInput.value = '';
    dom.nameInput.classList.remove('input-error');
    showFeedback('Se agregó "' + name + '".', 'success');
    dom.nameInput.focus();
  }

  let resizeTimer = null;
  function handleResize() {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      setupCanvas();
      drawWheel();
    }, 80);
  }

  // --------------------------------------------------
  // INICIALIZACIÓN
  // --------------------------------------------------
  function seedInitialParticipants() {
    const demoNames = [
      'Ana',
      'Luis',
      'María',
      'Carlos',
      'Sofía',
      'Pedro',
      'Valentina',
      'Diego'
    ];

    demoNames.forEach(name => {
      state.participants.push(createParticipant(name));
      ensureBaselineEntry(name);
    });
    syncBaselineFromState();
  }

  function init() {
    seedInitialParticipants();
    bindEvents();
    switchTab('participants');
    renderAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
