/**
 * Urban Intelligence & Building Telemetry Controller
 * Interactive Drag-and-Drop & Arbitrary N-Point Creation / Re-Plotting Engine
 */

document.addEventListener('DOMContentLoaded', () => {
  const viewportCard = document.getElementById('viewportCard');
  const spotlightImage = document.getElementById('spotlightImage');
  const svgOverlay = document.getElementById('svgOverlay');
  const hudCard = document.getElementById('hudCard');
  const copyToast = document.getElementById('copyToast');

  // Toolbar Elements
  const editToggleBtn = document.getElementById('editToggleBtn');
  const editorBar = document.getElementById('editorBar');
  const editBuildingSelect = document.getElementById('editBuildingSelect');
  const newBuildingBtn = document.getElementById('newBuildingBtn');
  const modeDragBtn = document.getElementById('modeDragBtn');
  const modeReplotBtn = document.getElementById('modeReplotBtn');
  const editStatusReadout = document.getElementById('editStatusReadout');
  const plotActionCluster = document.getElementById('plotActionCluster');
  const finishPlotBtn = document.getElementById('finishPlotBtn');
  const undoPlotBtn = document.getElementById('undoPlotBtn');
  const cancelPlotBtn = document.getElementById('cancelPlotBtn');
  const deleteBuildingBtn = document.getElementById('deleteBuildingBtn');
  const exportCodeBtn = document.getElementById('exportCodeBtn');
  const resetDefaultsBtn = document.getElementById('resetDefaultsBtn');
  const footerModeInfo = document.getElementById('footerModeInfo');
  const indexedCountText = document.getElementById('indexedCountText');
  const undoEditBtn = document.getElementById('undoEditBtn');
  const redoEditBtn = document.getElementById('redoEditBtn');
  const pointX = document.getElementById('pointX');
  const pointY = document.getElementById('pointY');
  const saveStatus = document.getElementById('saveStatus');
  const newBuildingDialog = document.getElementById('newBuildingDialog');
  const buildingNameInput = document.getElementById('buildingNameInput');

  const STORAGE_KEY = 'building_telemetry_custom_coords_v4';

  // Deep clone initial defaults for reset support
  const DEFAULT_BUILDINGS = JSON.parse(JSON.stringify(BUILDINGS));

  // Load any saved custom coordinates & custom buildings from localStorage
  loadSavedCoordinates();

  // Application State
  let activeHoverBuildingId = null;
  let isEditing = false;
  let editBuildingId = BUILDINGS[0] ? BUILDINGS[0].id : 'bldg-terrace';
  let editSubMode = 'drag'; // 'drag' or 'replot'
  let replotPoints = [];
  let dragPointIndex = null;
  let selectedPointIndex = null;
  let pendingBuilding = null;
  let toastTimer;
  const undoStack = [];
  const redoStack = [];

  // Initialize SVG vector overlay
  initSvgLayers();

  // Populate building select options
  populateBuildingSelect();

  // Initialize HUD in standby state
  setHudStandby();

  // Setup Visual Editor Controller
  setupEditorController();

  // Synchronize building geometry (wireframes and roof)
  BUILDINGS.forEach(syncBuildingGeometry);
  new ResizeObserver(() => {
    const width = svgOverlay.getBoundingClientRect().width;
    if (width) viewportCard.style.setProperty('--handle-scale', IMAGE_CONFIG.width / width);
  }).observe(svgOverlay);

  // Check URL parameters for direct edit mode activation
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get('edit') === '1' || urlParams.get('edit') === 'true') {
    toggleEditMode();
    if (urlParams.get('submode') === 'replot') {
      setEditSubMode('replot');
    }
  } else if (urlParams.get('hover')) {
    const targetBldg = BUILDINGS.find((b) => b.id === urlParams.get('hover'));
    if (targetBldg) {
      setTimeout(() => activateBuildingHover(targetBldg), 60);
    }
  }

  /**
   * Builds the entire SVG overlay: hit zones, wireframes, callouts, and editor handles
   */
  function initSvgLayers() {
    svgOverlay.innerHTML = '';

    // Create SVG Defs
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    defs.innerHTML = `
      <filter id="glow-subtle" x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur stdDeviation="3" result="blur" />
        <feMerge>
          <feMergeNode in="blur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
    `;
    svgOverlay.appendChild(defs);

    // Render SVG group for each building
    BUILDINGS.forEach(renderBuildingSvgGroup);

    // Layer for Re-plotting Preview Elements
    const replotLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    replotLayer.setAttribute('id', 'replotLayer');
    svgOverlay.appendChild(replotLayer);

    // Layer for Draggable Handle Groups
    const handlesLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    handlesLayer.setAttribute('id', 'handlesLayer');
    svgOverlay.appendChild(handlesLayer);
  }

  /**
   * Renders or re-renders an individual building's SVG vector group and hit zone
   */
  function renderBuildingSvgGroup(bldg) {
    const existing = document.getElementById(`group-${bldg.id}`);
    if (existing) existing.remove();

    const replotLayer = document.getElementById('replotLayer');

    const bldgGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    bldgGroup.setAttribute('class', 'building-vector-group');
    bldgGroup.setAttribute('id', `group-${bldg.id}`);
    bldgGroup.setAttribute('data-id', bldg.id);

    // 1. Roof Wireframe Polygon
    const roofPoly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    roofPoly.setAttribute('class', 'wireframe-roof');
    roofPoly.setAttribute('id', `roof-${bldg.id}`);
    roofPoly.setAttribute('points', pointsToString(bldg.roofPolygon || bldg.polygon || []));
    bldgGroup.appendChild(roofPoly);

    // 2. Wireframe Edges Group
    const edgesGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    edgesGroup.setAttribute('id', `edges-${bldg.id}`);
    bldgGroup.appendChild(edgesGroup);
    renderWireframeEdges(bldg, edgesGroup);

    // 3. Sub-Features (e.g. circular terrace garden)
    if (bldg.subFeatures && bldg.subFeatures.length > 0) {
      bldg.subFeatures.forEach((feat) => {
        if (feat.circle) {
          const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
          circle.setAttribute('class', 'wireframe-subfeature');
          circle.setAttribute('cx', feat.circle.cx);
          circle.setAttribute('cy', feat.circle.cy);
          circle.setAttribute('r', feat.circle.r);
          circle.setAttribute('stroke', '#ffffff');
          circle.setAttribute('stroke-width', '1.6');
          circle.setAttribute('stroke-dasharray', '5 4');
          circle.setAttribute('fill', 'rgba(255, 255, 255, 0.04)');
          bldgGroup.appendChild(circle);
        }
      });
    }

    // 4. Hit Zone Polygon
    const hitZone = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    hitZone.setAttribute('class', 'building-hit-zone');
    hitZone.setAttribute('id', `hitzone-${bldg.id}`);
    hitZone.setAttribute('points', pointsToString(bldg.polygon || []));
    hitZone.setAttribute('data-id', bldg.id);

    hitZone.addEventListener('mouseenter', () => {
      if (!isEditing) {
        activateBuildingHover(bldg);
      }
    });

    hitZone.addEventListener('mouseleave', () => {
      if (!isEditing && activeHoverBuildingId === bldg.id) {
        deactivateBuildingHover();
      }
    });

    hitZone.addEventListener('click', () => {
      if (isEditing && editSubMode === 'drag') selectBuilding(bldg.id);
    });

    bldgGroup.appendChild(hitZone);

    if (replotLayer) {
      svgOverlay.insertBefore(bldgGroup, replotLayer);
    } else {
      svgOverlay.appendChild(bldgGroup);
    }
  }

  /**
   * Populates the building select dropdown and updates stats
   */
  function populateBuildingSelect() {
    if (!editBuildingSelect) return;
    editBuildingSelect.innerHTML = '';

    BUILDINGS.forEach((bldg, idx) => {
      const opt = document.createElement('option');
      opt.value = bldg.id;
      opt.textContent = `${String(idx + 1).padStart(2, '0')}  ${bldg.name}${bldg.isCustom ? ' · Custom' : ''}`;
      editBuildingSelect.appendChild(opt);
    });

    if (BUILDINGS.some((b) => b.id === editBuildingId)) {
      editBuildingSelect.value = editBuildingId;
    } else if (BUILDINGS.length > 0) {
      editBuildingId = BUILDINGS[0].id;
      editBuildingSelect.value = editBuildingId;
    }

    // Update delete button visibility (only custom buildings can be deleted)
    const currentBldg = getEditBuilding();
    if (deleteBuildingBtn) {
      deleteBuildingBtn.hidden = !currentBldg?.isCustom;
    }

    // Update footer indexed count
    if (indexedCountText) {
      indexedCountText.textContent = `INDEXED: ${BUILDINGS.length} STRUCTURES`;
    }
  }

  /**
   * Renders wireframe edge line elements for a building
   */
  function renderWireframeEdges(bldg, container) {
    if (!container) return;
    container.innerHTML = '';
    (bldg.wireframeEdges || []).forEach(([p1, p2]) => {
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('class', 'wireframe-edge');
      line.setAttribute('x1', p1[0]);
      line.setAttribute('y1', p1[1]);
      line.setAttribute('x2', p2[0]);
      line.setAttribute('y2', p2[1]);
      container.appendChild(line);
    });
  }

  /**
   * Synchronizes building roof and 3D wireframe edges from its polygon
   */
  function syncBuildingGeometry(bldg) {
    const pts = bldg.polygon;
    if (!pts || pts.length < 3) {
      bldg.roofPolygon = [];
      bldg.wireframeEdges = [];
      return;
    }

    // Known default geometry mapping
    if (bldg.id === 'bldg-terrace' && pts.length === 6) {
      bldg.roofPolygon = [pts[0], pts[1], pts[2], pts[5]];
      bldg.wireframeEdges = [
        [pts[0], pts[1]],
        [pts[1], pts[2]],
        [pts[2], pts[5]],
        [pts[5], pts[0]],
        [pts[2], pts[3]],
        [pts[5], pts[4]],
        [pts[4], pts[3]],
      ];
    } else if (bldg.id === 'bldg-left-tower' && pts.length === 4) {
      bldg.roofPolygon = [pts[0], pts[1], [pts[1][0], 120], [pts[0][0], 120]];
      const rightX = pts[1][0];
      bldg.wireframeEdges = [
        [pts[1], pts[2]],
        [pts[0], pts[1]],
        [[0, 240], [rightX + (pts[2][0] - rightX) * 0.16, 240]],
        [[0, 480], [rightX + (pts[2][0] - rightX) * 0.32, 480]],
        [[0, 720], [rightX + (pts[2][0] - rightX) * 0.48, 720]],
        [[0, 960], [rightX + (pts[2][0] - rightX) * 0.65, 960]],
        [[0, 1200], [rightX + (pts[2][0] - rightX) * 0.81, 1200]],
      ];
    } else if (bldg.id === 'bldg-dark-midrise' && pts.length === 6) {
      bldg.roofPolygon = [pts[0], pts[1], pts[2], pts[5]];
      bldg.wireframeEdges = [
        [pts[0], pts[1]],
        [pts[1], pts[2]],
        [pts[2], pts[5]],
        [pts[5], pts[0]],
        [pts[5], pts[4]],
        [pts[2], pts[3]],
        [pts[4], pts[3]],
      ];
    } else if (bldg.id === 'bldg-civic-pavilion' && pts.length === 7) {
      bldg.roofPolygon = [pts[0], pts[1], pts[2], pts[6]];
      bldg.wireframeEdges = [
        [pts[0], pts[1]],
        [pts[1], pts[2]],
        [pts[2], pts[6]],
        [pts[6], pts[0]],
        [pts[2], pts[3]],
        [pts[3], pts[4]],
      ];
    } else {
      // General arbitrary N-point polygon wireframe:
      // Continuous closed perimeter loop with glowing vector strokes
      bldg.roofPolygon = pts;
      bldg.wireframeEdges = pts.map((p, i) => [p, pts[(i + 1) % pts.length]]);
    }

    // Update SVG elements live
    const hitZone = document.getElementById(`hitzone-${bldg.id}`);
    if (hitZone) hitZone.setAttribute('points', pointsToString(bldg.polygon));

    const roofPoly = document.getElementById(`roof-${bldg.id}`);
    if (roofPoly && bldg.roofPolygon) roofPoly.setAttribute('points', pointsToString(bldg.roofPolygon));

    const edgesGroup = document.getElementById(`edges-${bldg.id}`);
    if (edgesGroup) renderWireframeEdges(bldg, edgesGroup);
  }

  /**
   * Applies CSS percentage clip-path to spotlight image
   */
  function applySpotlightCutout(bldg) {
    if (!bldg || !bldg.polygon || bldg.polygon.length < 3) {
      spotlightImage.style.clipPath = 'none';
      spotlightImage.style.webkitClipPath = 'none';
      return;
    }
    const clipString = bldg.polygon
      .map(([x, y]) => {
        const xPct = ((x / IMAGE_CONFIG.width) * 100).toFixed(3);
        const yPct = ((y / IMAGE_CONFIG.height) * 100).toFixed(3);
        return `${xPct}% ${yPct}%`;
      })
      .join(', ');

    spotlightImage.style.clipPath = `polygon(${clipString})`;
    spotlightImage.style.webkitClipPath = `polygon(${clipString})`;
  }

  /**
   * Activates building hover state
   */
  function activateBuildingHover(bldg) {
    activeHoverBuildingId = bldg.id;
    viewportCard.classList.add('has-focus');

    applySpotlightCutout(bldg);

    // Dynamic transform-origin based on building centroid for realistic perspective lift
    if (bldg.polygon && bldg.polygon.length > 0) {
      let sumX = 0;
      let sumY = 0;
      bldg.polygon.forEach(([x, y]) => {
        sumX += x;
        sumY += y;
      });
      const avgX = sumX / bldg.polygon.length;
      const avgY = sumY / bldg.polygon.length;
      const cxPct = ((avgX / IMAGE_CONFIG.width) * 100).toFixed(2);
      const cyPct = ((avgY / IMAGE_CONFIG.height) * 100).toFixed(2);
      spotlightImage.style.transformOrigin = `${cxPct}% ${cyPct}%`;
    } else {
      spotlightImage.style.transformOrigin = 'center center';
    }

    document.querySelectorAll('.building-vector-group').forEach((grp) => {
      grp.classList.remove('active-building');
    });

    const activeGroup = document.getElementById(`group-${bldg.id}`);
    if (activeGroup) activeGroup.classList.add('active-building');

    // Smart HUD Docking
    const isLeftBuilding = bldg.polygon && bldg.polygon.some(([x]) => x < 500);
    hudCard.classList.toggle('dock-right', isLeftBuilding);

    updateHudCard(bldg);
  }

  /**
   * Deactivates building hover state
   */
  function deactivateBuildingHover() {
    activeHoverBuildingId = null;
    viewportCard.classList.remove('has-focus');
    hudCard.classList.remove('dock-right');
    spotlightImage.style.transformOrigin = 'center center';

    document.querySelectorAll('.building-vector-group').forEach((grp) => {
      grp.classList.remove('active-building');
      grp.classList.remove('is-editing');
    });

    setHudStandby();
  }

  /**
   * Updates HUD Card with building information
   */
  function updateHudCard(bldg) {
    hudCard.classList.remove('state-standby');
    document.getElementById('hudBldgName').textContent = bldg.name;
    document.getElementById('hudBldgMeta').textContent = `${bldg.address || 'San Francisco SOMA'} • ${bldg.category || 'Architectural Asset'}`;

    renderPillMeter('meterCondition', bldg.sensitivity?.physicalCondition ?? 4);
    renderPillMeter('meterMomentum', bldg.sensitivity?.developmentMomentum ?? 4);
    renderPillMeter('meterTrajectory', bldg.sensitivity?.neighborhoodTrajectory ?? 4);

    document.getElementById('metricValuation').textContent = (bldg.metrics && bldg.metrics.valuation) || '$45.0 M';
    document.getElementById('metricEfficiency').textContent = (bldg.metrics && bldg.metrics.efficiency) || '92%';

    const facts = bldg.facts && bldg.facts.length > 0 ? bldg.facts : ['Asset telemetry active in SOMA district monitoring model.'];
    const randomFact = facts[Math.floor(Math.random() * facts.length)];
    document.getElementById('hudFactText').textContent = randomFact;
  }

  function renderPillMeter(containerId, activeCount) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = '';
    for (let i = 1; i <= 5; i++) {
      const seg = document.createElement('div');
      seg.className = `pill-segment ${i <= activeCount ? 'active' : ''}`;
      container.appendChild(seg);
    }
  }

  function setHudStandby() {
    hudCard.classList.add('state-standby');
    document.getElementById('hudBldgName').textContent = 'District Telemetry';
    document.getElementById('hudBldgMeta').textContent = 'Hover over a building to inspect';
  }

  function pointsToString(points) {
    return (points || []).map(([x, y]) => `${x},${y}`).join(' ');
  }

  function showToast(msg) {
    clearTimeout(toastTimer);
    copyToast.textContent = msg;
    copyToast.classList.add('show');
    toastTimer = setTimeout(() => {
      copyToast.classList.remove('show');
    }, 2400);
  }

  // ==========================================================================
  // INTERACTIVE VISUAL EDITOR LOGIC (WITH ARBITRARY POINT CREATION)
  // ==========================================================================

  function setupEditorController() {
    editToggleBtn.addEventListener('click', toggleEditMode);
    window.addEventListener('keydown', (e) => {
      if (newBuildingDialog.open || e.target.closest('input, textarea, select, [contenteditable="true"]') || dragPointIndex !== null) return;
      const key = e.key.toLowerCase();
      if (key === 'e' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) {
        e.preventDefault();
        toggleEditMode();
        return;
      }
      if (!isEditing) return;
      if (editSubMode === 'replot') {
        if (e.key === 'Enter' && !e.target.closest('button')) {
          e.preventDefault();
          finishCurrentPlot();
        } else if (e.key === 'Backspace' || (key === 'z' && (e.ctrlKey || e.metaKey) && !e.shiftKey)) {
          e.preventDefault();
          undoLastPlotPoint();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          cancelPlotting();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')) {
        e.preventDefault();
        restoreHistory(e.shiftKey || key === 'y');
      } else if (selectedPointIndex !== null && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        const [x, y] = getEditBuilding().polygon[selectedPointIndex];
        const step = e.shiftKey ? 10 : 1;
        moveSelectedPoint(x + (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0),
          y + (e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0));
      } else if (e.key === 'Escape') {
        selectedPointIndex = null;
        updatePointInspector();
      }
    });
    editBuildingSelect.addEventListener('change', () => selectBuilding(editBuildingSelect.value));
    newBuildingBtn.addEventListener('click', () => {
      buildingNameInput.value = '';
      newBuildingDialog.showModal();
    });
    document.getElementById('cancelNewBuildingBtn').addEventListener('click', () => newBuildingDialog.close());
    document.getElementById('newBuildingForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = buildingNameInput.value.trim();
      if (!name) {
        buildingNameInput.setCustomValidity('Enter a building name.');
        buildingNameInput.reportValidity();
        return;
      }
      newBuildingDialog.close();
      handleNewBuildingClick(name);
    });
    buildingNameInput.addEventListener('input', () => buildingNameInput.setCustomValidity(''));
    modeDragBtn.addEventListener('click', () => {
      if (editSubMode === 'replot') cancelPlotting();
    });
    modeReplotBtn.addEventListener('click', () => {
      if (editSubMode !== 'replot') setEditSubMode('replot');
    });
    finishPlotBtn.addEventListener('click', finishCurrentPlot);
    undoPlotBtn.addEventListener('click', undoLastPlotPoint);
    cancelPlotBtn.addEventListener('click', cancelPlotting);
    deleteBuildingBtn.addEventListener('click', handleDeleteBuildingClick);
    exportCodeBtn.addEventListener('click', exportCoordinatesCode);
    resetDefaultsBtn.addEventListener('click', resetToDefaults);
    undoEditBtn.addEventListener('click', () => restoreHistory(false));
    redoEditBtn.addEventListener('click', () => restoreHistory(true));
    [pointX, pointY].forEach((input) => input.addEventListener('change', () => {
      if (!pointX.value || !pointY.value || !Number.isFinite(pointX.valueAsNumber) || !Number.isFinite(pointY.valueAsNumber)) {
        updatePointInspector();
        return;
      }
      moveSelectedPoint(pointX.valueAsNumber, pointY.valueAsNumber);
    }));
    const focusRange = document.getElementById('focusRange');
    focusRange.addEventListener('input', () => {
      viewportCard.style.setProperty('--focus-brightness', 1 - Number(focusRange.value) / 100);
      document.getElementById('focusValue').value = `${focusRange.value}%`;
    });
    viewportCard.addEventListener('click', handleViewportClick);
    viewportCard.addEventListener('dblclick', (e) => {
      if (isEditing && editSubMode === 'replot' && !e.target.closest('.focus-control')) {
        e.preventDefault();
        finishCurrentPlot();
      }
    });
    viewportCard.addEventListener('pointermove', (e) => {
      if (!isEditing || dragPointIndex !== null || e.target.closest('.focus-control')) return;
      const [x, y] = getMouseImageCoords(e);
      document.getElementById('cursorReadout').textContent = `X ${String(x).padStart(4, '0')}   Y ${String(y).padStart(4, '0')}`;
      const guide = document.getElementById('replotCursorGuide');
      if (editSubMode === 'replot' && guide && replotPoints.length) {
        const [lastX, lastY] = replotPoints[replotPoints.length - 1];
        guide.setAttribute('x1', lastX);
        guide.setAttribute('y1', lastY);
        guide.setAttribute('x2', x);
        guide.setAttribute('y2', y);
        guide.style.display = 'block';
        svgOverlay.querySelector('.replot-first-dot')?.classList.toggle('is-snappable', nearFirstPoint(x, y));
      }
    });
    viewportCard.addEventListener('pointerleave', () => {
      document.getElementById('cursorReadout').textContent = 'X —   Y —';
      const guide = document.getElementById('replotCursorGuide');
      if (guide) guide.style.display = 'none';
      svgOverlay.querySelector('.replot-first-dot')?.classList.remove('is-snappable');
    });
  }

  function toggleEditMode() {
    if (dragPointIndex !== null) return;
    if (isEditing && editSubMode === 'replot') cancelPlotting(false);
    isEditing = !isEditing;
    document.body.classList.toggle('mode-editor', isEditing);
    editorBar.classList.toggle('open', isEditing);
    editToggleBtn.classList.toggle('active', isEditing);
    editToggleBtn.setAttribute('aria-pressed', String(isEditing));
    document.getElementById('editToggleLabel').textContent = isEditing ? 'Done editing' : 'Edit boundaries';
    footerModeInfo.textContent = isEditing ? 'MODE: BOUNDARY EDITOR' : 'VIEW MODE: HOVER TELEMETRY';
    selectedPointIndex = null;
    deactivateBuildingHover();
    clearEditorHandles();
    clearReplotLayer();
    viewportCard.style.setProperty('--focus-brightness', isEditing ? 1 - Number(document.getElementById('focusRange').value) / 100 : .55);
    if (isEditing) setEditSubMode('drag');
  }

  function selectBuilding(id) {
    if (dragPointIndex !== null) return;
    if (editSubMode === 'replot') cancelPlotting(false);
    editBuildingId = BUILDINGS.some((b) => b.id === id) ? id : BUILDINGS[0].id;
    selectedPointIndex = null;
    populateBuildingSelect();
    setEditSubMode('drag');
  }

  function setEditSubMode(mode) {
    editSubMode = mode;
    replotPoints = [];
    selectedPointIndex = null;
    modeDragBtn.classList.toggle('active', mode === 'drag');
    modeReplotBtn.classList.toggle('active', mode === 'replot');
    modeDragBtn.setAttribute('aria-pressed', String(mode === 'drag'));
    modeReplotBtn.setAttribute('aria-pressed', String(mode === 'replot'));
    plotActionCluster.hidden = mode !== 'replot';
    viewportCard.classList.toggle('is-plotting', mode === 'replot');
    clearEditorHandles();
    clearReplotLayer();
    updateCanvasSelection();
    if (mode === 'drag' && isEditing) renderEditorHandles();
    updatePlotActionButtons();
    updatePointInspector();
    updateHistoryButtons();
    editStatusReadout.textContent = mode === 'replot'
      ? 'Click around the building to trace its outline. Place at least 3 vertices.'
      : 'Drag a vertex to refine the boundary. Click a structure to select it.';
    if (mode === 'replot') setSaveStatus('Drawing · not saved', true);
    else if (saveStatus.dataset.failed) setSaveStatus('Not saved · copy coordinates to keep changes', true);
    else setSaveStatus('Saved on this device');
  }

  function updateCanvasSelection() {
    const bldg = getEditBuilding();
    const count = editSubMode === 'replot' ? replotPoints.length : bldg.polygon.length;
    document.getElementById('selectedBuildingName').textContent = bldg.name;
    document.getElementById('vertexCount').textContent = `${count} ${count === 1 ? 'vertex' : 'vertices'}${editSubMode === 'replot' ? ' placed' : ''}`;
    document.querySelectorAll('.building-vector-group').forEach((group) => {
      group.classList.toggle('is-editing', isEditing && group.dataset.id === bldg.id);
      group.classList.remove('active-building');
    });
    viewportCard.classList.toggle('has-focus', isEditing && editSubMode === 'drag' && bldg.polygon.length >= 3);
    if (bldg.polygon.length >= 3) applySpotlightCutout(bldg);
  }

  function updatePlotActionButtons() {
    const count = replotPoints.length;
    finishPlotBtn.disabled = count < 3;
    finishPlotBtn.innerHTML = count >= 3 ? `Finish · ${count} vertices <kbd>↵</kbd>` : 'Finish <kbd>↵</kbd>';
    undoPlotBtn.disabled = count === 0;
    updateCanvasSelection();
  }

  function handleNewBuildingClick(name) {
    if (editSubMode === 'replot') cancelPlotting(false);
    pendingBuilding = { before: captureSnapshot(), previousId: editBuildingId };
    const newBldg = {
      id: `bldg-custom-${Date.now()}`,
      name,
      code: `BLDG-${String(BUILDINGS.length + 1).padStart(2, '0')} // CUST`,
      category: 'Custom Architectural Structure',
      address: 'San Francisco SOMA',
      sensitivity: { physicalCondition: 0, developmentMomentum: 0, neighborhoodTrajectory: 0 },
      metrics: { valuation: '—', efficiency: '—' },
      facts: ['Custom boundary. Telemetry has not been assessed.'],
      polygon: [], roofPolygon: [], wireframeEdges: [], subFeatures: [], isCustom: true,
    };
    BUILDINGS.push(newBldg);
    renderBuildingSvgGroup(newBldg);
    editBuildingId = newBldg.id;
    populateBuildingSelect();
    setEditSubMode('replot');
  }

  function handleDeleteBuildingClick() {
    const bldg = getEditBuilding();
    if (!bldg?.isCustom) return;
    if (pendingBuilding) {
      cancelPlotting();
      return;
    }
    const before = captureSnapshot();
    if (editSubMode === 'replot') cancelPlotting(false);
    BUILDINGS.splice(BUILDINGS.findIndex((b) => b.id === bldg.id), 1);
    document.getElementById(`group-${bldg.id}`)?.remove();
    editBuildingId = BUILDINGS[0].id;
    commitHistory(before);
    saveCustomCoordinates();
    populateBuildingSelect();
    setEditSubMode('drag');
    showToast(`Deleted “${bldg.name}”. Undo to restore.`);
  }

  function getEditBuilding() {
    return BUILDINGS.find((b) => b.id === editBuildingId) || BUILDINGS[0];
  }

  function renderEditorHandles() {
    clearEditorHandles();
    if (!isEditing || editSubMode !== 'drag') return;
    updateCanvasSelection();
    const handlesLayer = document.getElementById('handlesLayer');
    getEditBuilding().polygon.forEach(([x, y], idx) => {
      const g = makeVertex(x, y, idx, 'drag-handle-group');
      g.dataset.index = idx;
      g.setAttribute('tabindex', '0');
      g.setAttribute('role', 'button');
      g.setAttribute('aria-label', `Vertex ${idx + 1}, X ${x}, Y ${y}. Use arrow keys to move.`);
      g.addEventListener('pointerdown', (e) => startDragHandle(e, idx));
      g.addEventListener('focus', () => {
        selectedPointIndex = idx;
        updatePointInspector();
      });
      handlesLayer.appendChild(g);
    });
    updatePointInspector();
  }

  function makeVertex(x, y, idx, className, first = false) {
    const ns = 'http://www.w3.org/2000/svg';
    const g = document.createElementNS(ns, 'g');
    g.setAttribute('class', className);
    g.setAttribute('transform', `translate(${x}, ${y})`);
    const visual = document.createElementNS(ns, 'g');
    visual.setAttribute('class', 'handle-visual');
    const hit = document.createElementNS(ns, 'circle');
    hit.setAttribute('class', 'handle-hit-area');
    hit.setAttribute('r', '16');
    const circle = document.createElementNS(ns, 'circle');
    circle.setAttribute('class', className === 'drag-handle-group' ? 'drag-handle-circle' : `replot-click-dot${first ? ' replot-first-dot' : ''}`);
    circle.setAttribute('r', '9');
    const label = document.createElementNS(ns, 'text');
    label.setAttribute('class', 'drag-handle-text');
    label.setAttribute('dy', '3');
    label.textContent = String(idx + 1).padStart(2, '0');
    visual.append(hit, circle, label);
    g.appendChild(visual);
    return g;
  }

  function startDragHandle(e, idx) {
    if (!isEditing || editSubMode !== 'drag' || !e.isPrimary || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    dragPointIndex = idx;
    selectedPointIndex = idx;
    const before = captureSnapshot();
    const bldg = getEditBuilding();
    const original = [...bldg.polygon[idx]];
    const handle = e.currentTarget;
    handle.focus({ preventScroll: true });
    handle.classList.add('is-dragging');
    handle.setPointerCapture(e.pointerId);
    updatePointInspector();
    function onMove(event) {
      if (event.pointerId !== e.pointerId) return;
      const [x, y] = getMouseImageCoords(event);
      bldg.polygon[idx] = [x, y];
      syncBuildingGeometry(bldg);
      applySpotlightCutout(bldg);
      handle.setAttribute('transform', `translate(${x}, ${y})`);
      updatePointInspector();
      setSaveStatus('Editing…', true);
    }
    function onEnd(event) {
      if (event.pointerId !== e.pointerId) return;
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onEnd);
      handle.removeEventListener('pointercancel', onEnd);
      handle.classList.remove('is-dragging');
      dragPointIndex = null;
      if (event.type === 'pointercancel') {
        bldg.polygon[idx] = original;
        syncBuildingGeometry(bldg);
        applySpotlightCutout(bldg);
        handle.setAttribute('transform', `translate(${original[0]}, ${original[1]})`);
      } else {
        commitHistory(before);
      }
      saveCustomCoordinates();
      updatePointInspector();
    }
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onEnd);
    handle.addEventListener('pointercancel', onEnd);
  }

  function updatePointInspector() {
    const point = editSubMode === 'drag' && selectedPointIndex !== null ? getEditBuilding().polygon[selectedPointIndex] : null;
    document.getElementById('selectedPointLabel').textContent = point ? `Vertex ${String(selectedPointIndex + 1).padStart(2, '0')}` : 'Select a vertex';
    pointX.disabled = pointY.disabled = !point;
    pointX.value = point ? point[0] : '';
    pointY.value = point ? point[1] : '';
    svgOverlay.querySelectorAll('.drag-handle-group').forEach((handle) => {
      const idx = Number(handle.dataset.index);
      handle.classList.toggle('is-selected', idx === selectedPointIndex);
      const [x, y] = getEditBuilding().polygon[idx];
      handle.setAttribute('aria-label', `Vertex ${idx + 1}, X ${x}, Y ${y}. Use arrow keys to move.`);
    });
  }

  function moveSelectedPoint(x, y) {
    if (selectedPointIndex === null || editSubMode !== 'drag') return;
    const before = captureSnapshot();
    const point = [Math.round(Math.max(0, Math.min(IMAGE_CONFIG.width, x))), Math.round(Math.max(0, Math.min(IMAGE_CONFIG.height, y)))];
    const bldg = getEditBuilding();
    bldg.polygon[selectedPointIndex] = point;
    syncBuildingGeometry(bldg);
    applySpotlightCutout(bldg);
    svgOverlay.querySelector(`.drag-handle-group[data-index="${selectedPointIndex}"]`)?.setAttribute('transform', `translate(${point[0]}, ${point[1]})`);
    commitHistory(before);
    saveCustomCoordinates();
    updatePointInspector();
  }

  function clearEditorHandles() {
    const layer = document.getElementById('handlesLayer');
    if (layer) layer.replaceChildren();
  }

  function clearReplotLayer() {
    const layer = document.getElementById('replotLayer');
    if (layer) layer.replaceChildren();
  }

  function nearFirstPoint(x, y) {
    if (replotPoints.length < 3) return false;
    const scale = svgOverlay.getBoundingClientRect().width / IMAGE_CONFIG.width;
    return Math.hypot(x - replotPoints[0][0], y - replotPoints[0][1]) * scale < 16;
  }

  function handleViewportClick(e) {
    if (!isEditing || editSubMode !== 'replot' || e.target.closest('.focus-control')) return;
    // The second click in a double-click must not add a duplicate vertex.
    if (e.detail > 1) return;
    const [x, y] = getMouseImageCoords(e);
    if (nearFirstPoint(x, y)) {
      finishCurrentPlot();
      return;
    }
    const last = replotPoints[replotPoints.length - 1];
    if (last && Math.hypot(x - last[0], y - last[1]) < 2) return;
    replotPoints.push([x, y]);
    renderReplotPreview();
    updatePlotActionButtons();
    editStatusReadout.textContent = replotPoints.length < 3
      ? `${replotPoints.length} placed. Add ${3 - replotPoints.length} more to form a boundary.`
      : 'Continue tracing, click the first vertex to close, or press Enter to finish.';
  }

  function finishCurrentPlot() {
    if (editSubMode !== 'replot') return;
    if (replotPoints.length < 3) {
      showToast('Place at least 3 vertices to form a boundary.');
      return;
    }
    const area = Math.abs(replotPoints.reduce((sum, [x, y], i) => {
      const [nx, ny] = replotPoints[(i + 1) % replotPoints.length];
      return sum + x * ny - nx * y;
    }, 0)) / 2;
    if (area < 1) {
      showToast('These points form a line. Add a vertex away from the line.');
      return;
    }
    const before = pendingBuilding?.before || captureSnapshot();
    const bldg = getEditBuilding();
    bldg.polygon = replotPoints.map((p) => [...p]);
    pendingBuilding = null;
    syncBuildingGeometry(bldg);
    commitHistory(before);
    saveCustomCoordinates();
    populateBuildingSelect();
    setEditSubMode('drag');
    showToast(`Boundary saved · ${bldg.polygon.length} vertices`);
  }

  function undoLastPlotPoint() {
    if (!replotPoints.length) return;
    replotPoints.pop();
    renderReplotPreview();
    updatePlotActionButtons();
    editStatusReadout.textContent = replotPoints.length >= 3
      ? 'Continue tracing, or close the boundary to finish.'
      : 'Click around the building to trace its outline. Place at least 3 vertices.';
  }

  function cancelPlotting(notify = true) {
    if (pendingBuilding) {
      const draftId = editBuildingId;
      BUILDINGS.splice(BUILDINGS.findIndex((b) => b.id === draftId), 1);
      document.getElementById(`group-${draftId}`)?.remove();
      editBuildingId = pendingBuilding.previousId;
      pendingBuilding = null;
      populateBuildingSelect();
    }
    setEditSubMode('drag');
    if (notify) showToast('Drawing cancelled. Original boundary preserved.');
  }

  function renderReplotPreview() {
    const layer = document.getElementById('replotLayer');
    layer.replaceChildren();
    const ns = 'http://www.w3.org/2000/svg';
    if (replotPoints.length > 1) {
      const poly = document.createElementNS(ns, 'polyline');
      poly.setAttribute('class', 'replot-preview-poly');
      poly.setAttribute('points', pointsToString(replotPoints));
      layer.appendChild(poly);
    }
    const guide = document.createElementNS(ns, 'line');
    guide.setAttribute('id', 'replotCursorGuide');
    guide.setAttribute('class', 'replot-cursor-guide');
    guide.style.display = 'none';
    layer.appendChild(guide);
    replotPoints.forEach(([x, y], idx) => {
      layer.appendChild(makeVertex(x, y, idx, 'replot-vertex', idx === 0 && replotPoints.length >= 3));
    });
  }

  async function exportCoordinatesCode() {
    const bldg = getEditBuilding();
    const ptsCode = bldg.polygon.map(([x, y], idx) => `      [${x}, ${y}], // [${idx}]`).join('\n');
    const snippet = bldg.isCustom ? JSON.stringify(bldg, null, 2)
      : `    // Updated coordinates for ${bldg.name} (${bldg.polygon.length} points)\n    polygon: [\n${ptsCode}\n    ],`;
    try {
      await navigator.clipboard.writeText(snippet);
      showToast('Coordinates copied. Ready to paste into data.js.');
    } catch {
      showToast('Clipboard unavailable. Downloading the coordinates instead.');
      const url = URL.createObjectURL(new Blob([snippet], { type: 'text/plain' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${bldg.id}-coordinates.txt`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  function captureSnapshot() {
    return { buildings: JSON.stringify(BUILDINGS), selectedId: editBuildingId };
  }

  function commitHistory(before) {
    if (before.buildings === JSON.stringify(BUILDINGS)) return;
    undoStack.push(before);
    if (undoStack.length > 50) undoStack.shift();
    redoStack.length = 0;
    updateHistoryButtons();
  }

  function restoreHistory(redo) {
    if (editSubMode !== 'drag' || dragPointIndex !== null) return;
    const source = redo ? redoStack : undoStack;
    const target = redo ? undoStack : redoStack;
    if (!source.length) return;
    target.push(captureSnapshot());
    const snapshot = source.pop();
    BUILDINGS.splice(0, BUILDINGS.length, ...JSON.parse(snapshot.buildings));
    editBuildingId = snapshot.selectedId;
    selectedPointIndex = null;
    initSvgLayers();
    BUILDINGS.forEach(syncBuildingGeometry);
    populateBuildingSelect();
    renderEditorHandles();
    saveCustomCoordinates();
    updateHistoryButtons();
    showToast(redo ? 'Edit restored.' : 'Edit undone.');
  }

  function updateHistoryButtons() {
    undoEditBtn.disabled = !undoStack.length || editSubMode !== 'drag';
    redoEditBtn.disabled = !redoStack.length || editSubMode !== 'drag';
    exportCodeBtn.disabled = editSubMode === 'replot';
  }

  function setSaveStatus(text, unsaved = false) {
    saveStatus.textContent = text;
    saveStatus.classList.toggle('is-unsaved', unsaved);
  }

  /**
   * Saves coordinates and custom buildings to localStorage
   */
  function saveCustomCoordinates() {
    try {
      const customData = {
        polygons: {},
        customBuildings: BUILDINGS.filter((b) => b.isCustom),
      };
      BUILDINGS.forEach((b) => {
        customData.polygons[b.id] = b.polygon;
      });
      localStorage.setItem(STORAGE_KEY, JSON.stringify(customData));
      delete saveStatus.dataset.failed;
      setSaveStatus('Saved on this device');
    } catch (e) {
      console.warn('Could not save custom coordinates to localStorage', e);
      saveStatus.dataset.failed = 'true';
      setSaveStatus('Not saved · copy coordinates to keep changes', true);
    }
  }

  /**
   * Loads custom coordinates and custom buildings from localStorage on startup
   */
  function loadSavedCoordinates() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);

        // 1. Restore any custom buildings
        if (parsed.customBuildings && Array.isArray(parsed.customBuildings)) {
          parsed.customBuildings.forEach((custBldg) => {
            if (!BUILDINGS.some((b) => b.id === custBldg.id)) {
              BUILDINGS.push(custBldg);
            }
          });
        }

        // 2. Restore polygons
        const polyMap = parsed.polygons || parsed;
        BUILDINGS.forEach((b) => {
          if (polyMap[b.id] && Array.isArray(polyMap[b.id])) {
            b.polygon = polyMap[b.id];
          }
        });
      }
    } catch (e) {
      console.warn('Could not load custom coordinates', e);
    }
  }

  /**
   * Resets all coordinates and removes custom buildings back to hardcoded defaults
   */
  function resetToDefaults() {
    if (!confirm('Revert all building coordinates and remove custom buildings back to original defaults?')) return;
    if (editSubMode === 'replot') cancelPlotting(false);
    const before = captureSnapshot();
    BUILDINGS.splice(0, BUILDINGS.length, ...JSON.parse(JSON.stringify(DEFAULT_BUILDINGS)));
    editBuildingId = BUILDINGS[0].id;
    selectedPointIndex = null;
    initSvgLayers();
    BUILDINGS.forEach(syncBuildingGeometry);
    commitHistory(before);
    saveCustomCoordinates();
    populateBuildingSelect();
    renderEditorHandles();
    showToast('Original boundaries restored. Undo to recover your edits.');
  }

  /**
   * Helper: converts client mouse event into 2210 x 1473 coordinate space
   */
  function getMouseImageCoords(e) {
    const rect = svgOverlay.getBoundingClientRect();
    const clientX = e.clientX - rect.left;
    const clientY = e.clientY - rect.top;

    const scaleX = IMAGE_CONFIG.width / rect.width;
    const scaleY = IMAGE_CONFIG.height / rect.height;

    const imgX = Math.round(Math.max(0, Math.min(IMAGE_CONFIG.width, clientX * scaleX)));
    const imgY = Math.round(Math.max(0, Math.min(IMAGE_CONFIG.height, clientY * scaleY)));

    return [imgX, imgY];
  }
});
