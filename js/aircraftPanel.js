// ===========================================================
//                   AIRCRAFT PANEL MODULE
// ===========================================================
//
// Public API (import into drones.js):
//   setupAircraftPanelUI(viewer, availableDrones, defaultDrones, loadDroneFn, unloadDroneFn, options)
//
// Options:
//   { 
//     showGhostPaths: true/false,           - whether to show ghost path checkboxes
//     showFullPath: (droneID) => {},        - callback to show full flight path polyline
//     hideFullPath: (droneID) => {},        - callback to hide full flight path polyline
//     showHistoricalApproaches: true/false, - whether to show historical approaches checkbox
//     historicalApproachFiles: [],          - array of CSV filenames for N97CX historical approaches
//     historicalDataPath: 'js/data/historical/'  - path to historical CSV files
//   }
//
// This module builds a collapsible Aircraft checkbox list
// in the upper-left corner with two columns:
//   - "Show" checkbox: toggles animated aircraft visibility
//   - "All" checkbox: toggles full flight path polyline display
//
// Historical approaches feature:
//   - Displays N97CX's past approaches as static polylines
//   - Alternating colors for visual distinction
//   - Hover to highlight and see filename
//
// ===========================================================

let viewerRef = null;
let available = [];
let defaults = [];
let loadDrone = null;
let unloadDrone = null;
let showFullPath = null;   // Callback for showing full flight path
let hideFullPath = null;   // Callback for hiding full flight path
let showGhostPaths = false;  // Feature flag for ghost paths
let showHistoricalApproaches = false;  // Feature flag for historical approaches

// Historical approaches config
let historicalApproachFiles = [];
let historicalDataPath = 'js/data/historical/';
let historicalEntities = [];  // Track created polyline entities
let historicalLabels = [];    // Track label entities for hover

let aircraftPanel;
let toggleBtn;
let listContainer;

const state = {
    expanded: false,
    checkboxes: {},      // droneID → checkbox element (visibility)
    fullPathCbs: {},     // droneID → checkbox element (full path)
    ghostV1Expanded: false,
    ghostV2Expanded: false,
    historicalExpanded: false,
    historicalVisible: false,
    historicalRunwayCheckboxes: {}  // runway → { checkbox, files }
};


// Aircraft above the separator line (main traffic)
const AIRCRAFT_ABOVE_LINE = [
    "N97CX",
    "N160RA",
    "XSM55",
    "N738CY",
    "N466MD",
    "N90MX",
    "N786TX"
];

// Aircraft below the separator line (other/reference)
const AIRCRAFT_BELOW_LINE = [
    "Sim",
    "Olsen",
    "N2406P"
];

// Combined order for Show All / Hide All
export const AIRCRAFT_ORDER = [...AIRCRAFT_ABOVE_LINE, ...AIRCRAFT_BELOW_LINE];

const GHOST_V1_IDS = [
    "Ghost_080x", "Ghost_090x", "Ghost_110x",
    "Ghost_120x", "Ghost_130x", "Ghost_140x", "Ghost_150x"
];

const GHOST_V2_IDS = [
    "Ghost_080xv2", "Ghost_090xv2", "Ghost_110xv2", "Ghost_120xv2"
];

// Color palette for historical approaches (alternating colors for distinction)
const HISTORICAL_COLORS = [
    Cesium.Color.fromCssColorString('#FF6B6B').withAlpha(0.6),  // Coral red
    Cesium.Color.fromCssColorString('#4ECDC4').withAlpha(0.6),  // Teal
    Cesium.Color.fromCssColorString('#FFE66D').withAlpha(0.6),  // Yellow
    Cesium.Color.fromCssColorString('#95E1D3').withAlpha(0.6),  // Mint
    Cesium.Color.fromCssColorString('#F38181').withAlpha(0.6),  // Pink
    Cesium.Color.fromCssColorString('#AA96DA').withAlpha(0.6),  // Lavender
    Cesium.Color.fromCssColorString('#FCBAD3').withAlpha(0.6),  // Light pink
    Cesium.Color.fromCssColorString('#A8D8EA').withAlpha(0.6),  // Light blue
    Cesium.Color.fromCssColorString('#F9ED69').withAlpha(0.6),  // Bright yellow
    Cesium.Color.fromCssColorString('#B5EAD7').withAlpha(0.6),  // Sage green
];

const HISTORICAL_HIGHLIGHT_COLOR = Cesium.Color.WHITE;
const HISTORICAL_LINE_WIDTH = 4;
const HISTORICAL_HIGHLIGHT_WIDTH = 8;

// Ground/geoid offset (same as drones.js)
const GROUND_GEOID_OFFSET_FT = -91.9;


// ===========================================================
//                       UI PANEL SETUP
// ===========================================================

function buildPanel() {
    aircraftPanel = document.createElement("div");
    aircraftPanel.style.position = "absolute";
    aircraftPanel.style.top = "60px";
    aircraftPanel.style.left = "10px";
    aircraftPanel.style.background = "rgba(0,0,0,0.7)";
    aircraftPanel.style.padding = "8px";
    aircraftPanel.style.borderRadius = "6px";
    aircraftPanel.style.color = "white";
    aircraftPanel.style.zIndex = "1000";
    aircraftPanel.style.width = "190px";
    aircraftPanel.style.maxHeight = "400px";
    aircraftPanel.style.overflowY = "auto";
    document.body.appendChild(aircraftPanel);

    // Header
    const header = document.createElement("div");
    header.style.display = "flex";
    header.style.justifyContent = "space-between";
    header.style.alignItems = "center";

    const title = document.createElement("span");
    title.innerText = "Aircraft";

    toggleBtn = document.createElement("button");
    toggleBtn.innerText = "+";
    toggleBtn.style.marginLeft = "8px";

    header.appendChild(title);
    header.appendChild(toggleBtn);
    aircraftPanel.appendChild(header);

    listContainer = document.createElement("div");
    listContainer.style.display = "none";
    listContainer.style.marginTop = "6px";
    aircraftPanel.appendChild(listContainer);

    toggleBtn.addEventListener("click", () => {
        state.expanded = !state.expanded;
        listContainer.style.display = state.expanded ? "block" : "none";
        toggleBtn.innerText = state.expanded ? "−" : "+";
    });
}

// ===========================================================
//                    HELPER: CREATE CHECKBOX ROW
// ===========================================================

function createAircraftRow(droneID) {
    if (!available.includes(droneID)) return null;

    const row = document.createElement("div");
    row.style.marginBottom = "4px";
    row.style.display = "flex";
    row.style.alignItems = "center";

    // Visibility checkbox (existing)
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = defaults.includes(droneID);
    cb.title = "Show/hide aircraft";

    cb.addEventListener("change", () => {
        if (cb.checked) {
            loadDrone(droneID);
        } else {
            unloadDrone(droneID);
            // Also uncheck full path if visibility is off
            if (state.fullPathCbs[droneID]) {
                state.fullPathCbs[droneID].checked = false;
                if (hideFullPath) hideFullPath(droneID);
            }
        }
    });

    // Full path checkbox (new "All" column)
    const fullPathCb = document.createElement("input");
    fullPathCb.type = "checkbox";
    fullPathCb.checked = false;
    fullPathCb.title = "Show full flight path";
    fullPathCb.style.marginLeft = "8px";

    fullPathCb.addEventListener("change", () => {
        if (fullPathCb.checked) {
            if (showFullPath) showFullPath(droneID);
        } else {
            if (hideFullPath) hideFullPath(droneID);
        }
    });

    const label = document.createElement("label");
    label.innerText = droneID;
    label.style.marginLeft = "4px";
    label.style.fontSize = "12px";
    label.style.flex = "1";

    row.appendChild(cb);
    row.appendChild(fullPathCb);
    row.appendChild(label);

    state.checkboxes[droneID] = cb;
    state.fullPathCbs[droneID] = fullPathCb;

    // Initial load if checked
    if (cb.checked) {
        loadDrone(droneID);
    }

    return row;
}

function createSeparator() {
    const separator = document.createElement("div");
    separator.style.borderTop = "1px solid #aaa";
    separator.style.margin = "6px 0";
    return separator;
}

/**
 * Creates an expandable ghost paths section with two-column layout (Show + All)
 * @param {string} label - Display label
 * @param {string[]} ghostIDs - Array of ghost IDs
 * @param {string} color - CSS color for the label
 * @param {string} stateKey - Key in state object for expanded state
 * @param {string} analysisLink - Optional link to analysis page
 */
function createGhostSection(label, ghostIDs, color, stateKey, analysisLink = null) {
    const container = document.createElement("div");
    container.style.marginBottom = "4px";
    
    // Header row with master checkbox, "All" master, and expand button
    const headerRow = document.createElement("div");
    headerRow.style.display = "flex";
    headerRow.style.alignItems = "center";
    
    // Master visibility checkbox
    const masterCb = document.createElement("input");
    masterCb.type = "checkbox";
    masterCb.checked = false;
    masterCb.title = "Show/hide all ghost paths";
    
    // Master "All" checkbox for full paths
    const masterAllCb = document.createElement("input");
    masterAllCb.type = "checkbox";
    masterAllCb.checked = false;
    masterAllCb.title = "Show all full flight paths";
    masterAllCb.style.marginLeft = "8px";
    
    // Label
    const labelSpan = document.createElement("label");
    labelSpan.innerText = label;
    labelSpan.style.marginLeft = "4px";
    labelSpan.style.fontSize = "12px";
    labelSpan.style.fontStyle = "italic";
    labelSpan.style.color = color;
    labelSpan.style.flex = "1";
    
    // Expand button
    const expandBtn = document.createElement("button");
    expandBtn.innerText = "+";
    expandBtn.style.marginLeft = "4px";
    expandBtn.style.padding = "0 4px";
    expandBtn.style.fontSize = "10px";
    expandBtn.style.cursor = "pointer";
    
    headerRow.appendChild(masterCb);
    headerRow.appendChild(masterAllCb);
    headerRow.appendChild(labelSpan);
    headerRow.appendChild(expandBtn);
    container.appendChild(headerRow);
    
    // Sub-list container (initially hidden)
    const subList = document.createElement("div");
    subList.style.display = "none";
    subList.style.marginLeft = "0px";
    subList.style.marginTop = "4px";
    
    // Create individual checkboxes for each ghost (two columns: Show + All)
    for (const id of ghostIDs) {
        const row = document.createElement("div");
        row.style.marginBottom = "2px";
        row.style.display = "flex";
        row.style.alignItems = "center";
        row.style.marginLeft = "18px";
        
        // Visibility checkbox
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = false;
        cb.title = "Show/hide ghost path";
        
        // Full path checkbox
        const fullPathCb = document.createElement("input");
        fullPathCb.type = "checkbox";
        fullPathCb.checked = false;
        fullPathCb.title = "Show full flight path";
        fullPathCb.style.marginLeft = "8px";
        
        // Extract short name (e.g., "080x" from "Ghost_080x")
        const shortName = id.replace("Ghost_", "");
        
        const lbl = document.createElement("label");
        lbl.innerText = shortName;
        lbl.style.marginLeft = "4px";
        lbl.style.fontSize = "11px";
        lbl.style.color = color;
        lbl.style.flex = "1";
        
        // Visibility checkbox handler
        cb.addEventListener("change", () => {
            if (cb.checked) {
                loadDrone(id);
            } else {
                unloadDrone(id);
                // Also uncheck full path if visibility is off
                if (state.fullPathCbs[id]) {
                    state.fullPathCbs[id].checked = false;
                    if (hideFullPath) hideFullPath(id);
                }
            }
            updateMasterCheckboxes();
        });
        
        // Full path checkbox handler
        fullPathCb.addEventListener("change", () => {
            if (fullPathCb.checked) {
                if (showFullPath) showFullPath(id);
            } else {
                if (hideFullPath) hideFullPath(id);
            }
            updateMasterAllCheckbox();
        });
        
        row.appendChild(cb);
        row.appendChild(fullPathCb);
        row.appendChild(lbl);
        subList.appendChild(row);
        
        state.checkboxes[id] = cb;
        state.fullPathCbs[id] = fullPathCb;
    }
    
    // Add analysis link if provided
    if (analysisLink) {
        const linkRow = document.createElement("div");
        linkRow.style.marginTop = "4px";
        linkRow.style.marginLeft = "18px";
        
        const link = document.createElement("a");
        link.href = analysisLink;
        link.target = "_blank";
        link.innerText = "📊 Parameters";
        link.style.color = color;
        link.style.fontSize = "10px";
        link.style.textDecoration = "underline";
        link.style.cursor = "pointer";
        
        linkRow.appendChild(link);
        subList.appendChild(linkRow);
    }
    
    container.appendChild(subList);
    
    // Update master visibility checkbox based on individual states
    function updateMasterCheckboxes() {
        const allChecked = ghostIDs.every(id => state.checkboxes[id]?.checked);
        const someChecked = ghostIDs.some(id => state.checkboxes[id]?.checked);
        masterCb.checked = allChecked;
        masterCb.indeterminate = someChecked && !allChecked;
    }
    
    // Update master "All" checkbox based on individual full path states
    function updateMasterAllCheckbox() {
        const allChecked = ghostIDs.every(id => state.fullPathCbs[id]?.checked);
        const someChecked = ghostIDs.some(id => state.fullPathCbs[id]?.checked);
        masterAllCb.checked = allChecked;
        masterAllCb.indeterminate = someChecked && !allChecked;
    }
    
    // Master visibility checkbox toggles all
    masterCb.addEventListener("change", () => {
        const newState = masterCb.checked;
        for (const id of ghostIDs) {
            const cb = state.checkboxes[id];
            if (cb && cb.checked !== newState) {
                cb.checked = newState;
                if (newState) {
                    loadDrone(id);
                } else {
                    unloadDrone(id);
                    // Also uncheck full path
                    if (state.fullPathCbs[id]) {
                        state.fullPathCbs[id].checked = false;
                        if (hideFullPath) hideFullPath(id);
                    }
                }
            }
        }
        if (!newState) {
            // Reset master "All" checkbox when hiding all
            masterAllCb.checked = false;
            masterAllCb.indeterminate = false;
        }
    });
    
    // Master "All" checkbox toggles all full paths
    masterAllCb.addEventListener("change", () => {
        const newState = masterAllCb.checked;
        for (const id of ghostIDs) {
            const fullPathCb = state.fullPathCbs[id];
            if (fullPathCb && fullPathCb.checked !== newState) {
                fullPathCb.checked = newState;
                if (newState) {
                    if (showFullPath) showFullPath(id);
                } else {
                    if (hideFullPath) hideFullPath(id);
                }
            }
        }
    });
    
    // Expand button toggles sub-list
    expandBtn.addEventListener("click", () => {
        state[stateKey] = !state[stateKey];
        subList.style.display = state[stateKey] ? "block" : "none";
        expandBtn.innerText = state[stateKey] ? "−" : "+";
    });
    
    // Store master checkbox references
    state.checkboxes[stateKey + "_master"] = masterCb;
    state.fullPathCbs[stateKey + "_master"] = masterAllCb;
    
    return container;
}


// ===========================================================
//              HISTORICAL APPROACHES SECTION
// ===========================================================

// VGT field elevation (geometric MSL)
const VGT_FIELD_ELEVATION_FT = 2181;

/**
 * Parse historical approach CSV data with pressure-to-geometric altitude correction
 * Format: TSDateTime,SV,LinkVersion,ICAO,AddrQualifier,Latitude,Longitude,PressureAlt,...
 * 
 * For approaches that landed, we calculate the offset between the final pressure altitude
 * and the known field elevation, then apply that correction to all altitudes.
 * G141 (accident flight) gets no correction as it never landed.
 */
function parseHistoricalCSV(csvText, filename) {
    const lines = csvText.trim().split('\n');
    if (lines.length < 2) return [];
    
    const header = lines[0].split(',');
    const latIdx = header.indexOf('Latitude');
    const lonIdx = header.indexOf('Longitude');
    const altIdx = header.indexOf('PressureAlt');
    
    if (latIdx === -1 || lonIdx === -1 || altIdx === -1) {
        console.error('Historical CSV missing required columns');
        return [];
    }
    
    // First pass: collect all valid data points
    const dataPoints = [];
    for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(',');
        if (cols.length > Math.max(latIdx, lonIdx, altIdx)) {
            const lat = parseFloat(cols[latIdx]);
            const lon = parseFloat(cols[lonIdx]);
            const alt = parseFloat(cols[altIdx]);
            
            if (!isNaN(lat) && !isNaN(lon) && !isNaN(alt)) {
                dataPoints.push({ lat, lon, alt });
            }
        }
    }
    
    if (dataPoints.length === 0) return [];
    
    // Calculate altitude correction
    let altitudeCorrection = 0;
    
    // Special case: G141 (accident flight) - no correction needed
    if (filename && filename.includes('G141')) {
        altitudeCorrection = 0;
        console.log(`${filename}: Accident flight - no altitude correction applied`);
    } else {
        // Average the last 5 points (or fewer if not enough data) for stability
        const numPointsToAverage = Math.min(5, dataPoints.length);
        const lastFewPoints = dataPoints.slice(-numPointsToAverage);
        const avgFinalPressureAlt = lastFewPoints.reduce((sum, p) => sum + p.alt, 0) / numPointsToAverage;
        
        altitudeCorrection = VGT_FIELD_ELEVATION_FT - avgFinalPressureAlt;
        console.log(`${filename}: Pressure→Geometric correction = ${altitudeCorrection.toFixed(0)} ft (final pressure alt: ${avgFinalPressureAlt.toFixed(0)} ft)`);
    }
    
    // Second pass: build Cesium positions with corrected altitudes
    const positions = dataPoints.map(p => {
        const geometricAlt = p.alt + altitudeCorrection;
        return Cesium.Cartesian3.fromDegrees(
            p.lon,
            p.lat,
            (geometricAlt + GROUND_GEOID_OFFSET_FT) * 0.3048  // Convert to meters
        );
    });
    
    return positions;
}

/**
 * Extract display name from filename
 * "20220318_205204_G127_arr_30L.csv" → "20220318_205204_G127_arr_30L"
 */
function getDisplayName(filename) {
    return filename.replace('.csv', '');
}

/**
 * Load all historical approach paths
 */
async function loadHistoricalApproaches() {
    if (historicalEntities.length > 0) {
        // Already loaded, just show them
        historicalEntities.forEach(entity => {
            entity.show = true;
        });
        return;
    }
    
    console.log(`Loading ${historicalApproachFiles.length} historical approaches...`);
    
    for (let i = 0; i < historicalApproachFiles.length; i++) {
        const filename = historicalApproachFiles[i];
        const color = HISTORICAL_COLORS[i % HISTORICAL_COLORS.length];
        const displayName = getDisplayName(filename);
        
        try {
            const response = await fetch(`${historicalDataPath}${filename}`);
            if (!response.ok) {
                console.warn(`Failed to load ${filename}: ${response.status}`);
                continue;
            }
            
            const csvText = await response.text();
            const positions = parseHistoricalCSV(csvText, filename);
            
            if (positions.length < 2) {
                console.warn(`${filename}: insufficient positions (${positions.length})`);
                continue;
            }
            
            // Create polyline entity
            const entity = viewerRef.entities.add({
                id: `historical_${displayName}`,
                name: displayName,
                polyline: {
                    positions: positions,
                    width: HISTORICAL_LINE_WIDTH,
                    material: color,
                    clampToGround: false
                },
                properties: {
                    filename: filename,
                    displayName: displayName,
                    originalColor: color,
                    isHistorical: true
                }
            });
            
            historicalEntities.push(entity);
            
        } catch (err) {
            console.error(`Error loading ${filename}:`, err);
        }
    }
    
    console.log(`✅ Loaded ${historicalEntities.length} historical approach paths`);
    
    // Setup hover handler if not already done
    setupHistoricalHoverHandler();
}

/**
 * Hide all historical approach paths
 */
function hideHistoricalApproaches() {
    historicalEntities.forEach(entity => {
        entity.show = false;
    });
}

/**
 * Remove all historical approach paths
 */
function removeHistoricalApproaches() {
    historicalEntities.forEach(entity => {
        viewerRef.entities.remove(entity);
    });
    historicalEntities = [];
    
    historicalLabels.forEach(label => {
        viewerRef.entities.remove(label);
    });
    historicalLabels = [];
}

// Track current hover state
let currentHoveredEntity = null;
let hoverLabel = null;

/**
 * Setup hover handler for historical paths
 */
function setupHistoricalHoverHandler() {
    const handler = new Cesium.ScreenSpaceEventHandler(viewerRef.scene.canvas);
    
    handler.setInputAction((movement) => {
        const pickedObject = viewerRef.scene.pick(movement.endPosition);
        
        // Reset previous hovered entity
        if (currentHoveredEntity) {
            const props = currentHoveredEntity.properties;
            if (props && props.isHistorical && props.isHistorical.getValue()) {
                currentHoveredEntity.polyline.width = HISTORICAL_LINE_WIDTH;
                currentHoveredEntity.polyline.material = props.originalColor.getValue();
            }
            currentHoveredEntity = null;
        }
        
        // Remove hover label
        if (hoverLabel) {
            viewerRef.entities.remove(hoverLabel);
            hoverLabel = null;
        }
        
        // Check if we picked a historical path
        if (Cesium.defined(pickedObject) && Cesium.defined(pickedObject.id)) {
            const entity = pickedObject.id;
            const props = entity.properties;
            
            if (props && props.isHistorical && props.isHistorical.getValue()) {
                // Highlight the path
                entity.polyline.width = HISTORICAL_HIGHLIGHT_WIDTH;
                entity.polyline.material = HISTORICAL_HIGHLIGHT_COLOR;
                currentHoveredEntity = entity;
                
                // Create label at cursor position
                const cartesian = viewerRef.scene.pickPosition(movement.endPosition);
                if (Cesium.defined(cartesian)) {
                    hoverLabel = viewerRef.entities.add({
                        position: cartesian,
                        label: {
                            text: props.displayName.getValue(),
                            font: '14px monospace',
                            fillColor: Cesium.Color.WHITE,
                            outlineColor: Cesium.Color.BLACK,
                            outlineWidth: 2,
                            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                            pixelOffset: new Cesium.Cartesian2(0, -10),
                            disableDepthTestDistance: Number.POSITIVE_INFINITY,
                            showBackground: true,
                            backgroundColor: Cesium.Color.BLACK.withAlpha(0.7)
                        }
                    });
                }
            }
        }
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);
}

/**
 * Categorize historical approach files by runway
 */
function categorizeByRunway(files) {
    const categories = {
        '12R': [],
        '12L': [],
        '30L': [],
        '30R': []
    };
    
    files.forEach(filename => {
        if (filename.includes('_arr_12R')) {
            categories['12R'].push(filename);
        } else if (filename.includes('_arr_12L')) {
            categories['12L'].push(filename);
        } else if (filename.includes('_arr_30L')) {
            categories['30L'].push(filename);
        } else if (filename.includes('_arr_30R')) {
            categories['30R'].push(filename);
        }
    });
    
    return categories;
}

/**
 * Create the historical approaches section with runway sub-checkboxes
 */
function createHistoricalApproachesSection() {
    if (historicalApproachFiles.length === 0) return null;
    
    const container = document.createElement("div");
    container.style.marginBottom = "4px";
    
    // Categorize files by runway
    const runwayCategories = categorizeByRunway(historicalApproachFiles);
    
    // Header row with master checkbox and expand button
    const headerRow = document.createElement("div");
    headerRow.style.display = "flex";
    headerRow.style.alignItems = "center";
    
    // Master checkbox
    const masterCb = document.createElement("input");
    masterCb.type = "checkbox";
    masterCb.checked = false;
    masterCb.title = "Show/hide all N97CX historical approaches";
    
    // Spacer to align with other rows (where "All" checkbox would be)
    const spacer = document.createElement("span");
    spacer.style.width = "26px";
    spacer.style.display = "inline-block";
    
    // Label
    const labelSpan = document.createElement("label");
    labelSpan.innerText = `N97CX Historical (${historicalApproachFiles.length})`;
    labelSpan.style.marginLeft = "4px";
    labelSpan.style.fontSize = "12px";
    labelSpan.style.color = "#FFB347";
    labelSpan.style.flex = "1";
    
    // Expand button
    const expandBtn = document.createElement("button");
    expandBtn.innerText = "+";
    expandBtn.style.marginLeft = "4px";
    expandBtn.style.padding = "0 4px";
    expandBtn.style.fontSize = "10px";
    expandBtn.style.cursor = "pointer";
    
    headerRow.appendChild(masterCb);
    headerRow.appendChild(spacer);
    headerRow.appendChild(labelSpan);
    headerRow.appendChild(expandBtn);
    container.appendChild(headerRow);
    
    // Sub-list container (initially hidden)
    const subList = document.createElement("div");
    subList.style.display = "none";
    subList.style.marginLeft = "18px";
    subList.style.marginTop = "4px";
    
    // Track runway checkboxes for master checkbox sync
    const runwayCheckboxes = {};
    
    // Create checkbox for each runway that has approaches
    const runwayOrder = ['12R', '12L', '30L', '30R'];
    const runwayColors = {
        '12R': '#4ECDC4',  // Teal
        '12L': '#95E1D3',  // Mint
        '30L': '#FFE66D',  // Yellow
        '30R': '#FF6B6B'   // Coral (accident flight)
    };
    
    runwayOrder.forEach(runway => {
        const files = runwayCategories[runway];
        if (files.length === 0) return;
        
        const row = document.createElement("div");
        row.style.marginBottom = "2px";
        row.style.display = "flex";
        row.style.alignItems = "center";
        
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = false;
        cb.title = `Show/hide approaches to runway ${runway}`;
        
        const lbl = document.createElement("label");
        lbl.innerText = `Rwy ${runway} (${files.length})`;
        lbl.style.marginLeft = "4px";
        lbl.style.fontSize = "11px";
        lbl.style.color = runwayColors[runway];
        lbl.style.flex = "1";
        
        // Store reference for master checkbox sync
        runwayCheckboxes[runway] = { checkbox: cb, files: files };
        
        cb.addEventListener("change", async () => {
            if (cb.checked) {
                await loadHistoricalApproachesByRunway(runway, files, runwayColors[runway]);
            } else {
                hideHistoricalApproachesByRunway(runway);
            }
            updateHistoricalMasterCheckbox();
        });
        
        row.appendChild(cb);
        row.appendChild(lbl);
        subList.appendChild(row);
    });
    
    container.appendChild(subList);
    
    // Update master checkbox based on individual runway states
    function updateHistoricalMasterCheckbox() {
        const allRunways = Object.values(runwayCheckboxes);
        const allChecked = allRunways.every(r => r.checkbox.checked);
        const someChecked = allRunways.some(r => r.checkbox.checked);
        masterCb.checked = allChecked;
        masterCb.indeterminate = someChecked && !allChecked;
    }
    
    // Master checkbox toggles all runways
    masterCb.addEventListener("change", async () => {
        const newState = masterCb.checked;
        for (const runway of runwayOrder) {
            const entry = runwayCheckboxes[runway];
            if (entry && entry.checkbox.checked !== newState) {
                entry.checkbox.checked = newState;
                if (newState) {
                    await loadHistoricalApproachesByRunway(runway, entry.files, runwayColors[runway]);
                } else {
                    hideHistoricalApproachesByRunway(runway);
                }
            }
        }
    });
    
    // Expand button toggles sub-list
    expandBtn.addEventListener("click", () => {
        state.historicalExpanded = !state.historicalExpanded;
        subList.style.display = state.historicalExpanded ? "block" : "none";
        expandBtn.innerText = state.historicalExpanded ? "−" : "+";
    });
    
    // Store reference
    state.checkboxes["historicalApproaches"] = masterCb;
    state.historicalRunwayCheckboxes = runwayCheckboxes;
    
    return container;
}

/**
 * Load historical approaches for a specific runway
 */
async function loadHistoricalApproachesByRunway(runway, files, baseColorHex) {
    console.log(`Loading ${files.length} historical approaches for runway ${runway}...`);
    
    // Create base color for this runway
    const baseColor = Cesium.Color.fromCssColorString(baseColorHex);
    
    for (let i = 0; i < files.length; i++) {
        const filename = files[i];
        const displayName = getDisplayName(filename);
        const entityId = `historical_${displayName}`;
        
        // Check if already loaded
        const existing = historicalEntities.find(e => e.id === entityId);
        if (existing) {
            existing.show = true;
            continue;
        }
        
        // Vary the color slightly for each approach within the runway
        // Adjust brightness by ±15% based on position in list
        const brightnessFactor = 0.85 + (i / Math.max(files.length - 1, 1)) * 0.3;  // Range: 0.85 to 1.15
        const color = new Cesium.Color(
            Math.min(1, baseColor.red * brightnessFactor),
            Math.min(1, baseColor.green * brightnessFactor),
            Math.min(1, baseColor.blue * brightnessFactor),
            0.6  // Alpha
        );
        
        try {
            const response = await fetch(`${historicalDataPath}${filename}`);
            if (!response.ok) {
                console.warn(`Failed to load ${filename}: ${response.status}`);
                continue;
            }
            
            const csvText = await response.text();
            const positions = parseHistoricalCSV(csvText, filename);
            
            if (positions.length < 2) {
                console.warn(`${filename}: insufficient positions (${positions.length})`);
                continue;
            }
            
            // Create polyline entity
            const entity = viewerRef.entities.add({
                id: entityId,
                name: displayName,
                polyline: {
                    positions: positions,
                    width: HISTORICAL_LINE_WIDTH,
                    material: color,
                    clampToGround: false
                },
                properties: {
                    filename: filename,
                    displayName: displayName,
                    originalColor: color,
                    runway: runway,
                    isHistorical: true
                }
            });
            
            historicalEntities.push(entity);
            
        } catch (err) {
            console.error(`Error loading ${filename}:`, err);
        }
    }
    
    console.log(`✅ Loaded approaches for runway ${runway}`);
    
    // Setup hover handler if not already done
    if (!hoverHandlerSetup) {
        setupHistoricalHoverHandler();
        hoverHandlerSetup = true;
    }
}

// Track if hover handler is set up
let hoverHandlerSetup = false;

/**
 * Hide historical approaches for a specific runway
 */
function hideHistoricalApproachesByRunway(runway) {
    historicalEntities.forEach(entity => {
        const props = entity.properties;
        if (props && props.runway && props.runway.getValue() === runway) {
            entity.show = false;
        }
    });
}


// ===========================================================
//                       BUILD CHECKBOXES
// ===========================================================

function buildAircraftList() {
    listContainer.innerHTML = "";
    state.checkboxes = {};
    state.fullPathCbs = {};

    // --- Master row (Show All / Hide All) ---
    const master = document.createElement("div");
    master.style.marginBottom = "6px";

    const showAll = document.createElement("button");
    showAll.innerText = "Show All";
    showAll.style.marginRight = "6px";
    showAll.onclick = () => {
        AIRCRAFT_ORDER.forEach(droneID => {
            if (state.checkboxes[droneID]) {
                state.checkboxes[droneID].checked = true;
            }
            if (available.includes(droneID)) {
                loadDrone(droneID);
            }
        });
    };

    const hideAll = document.createElement("button");
    hideAll.innerText = "Hide All";
    hideAll.onclick = () => {
        AIRCRAFT_ORDER.forEach(droneID => {
            if (state.checkboxes[droneID]) {
                state.checkboxes[droneID].checked = false;
            }
            if (state.fullPathCbs[droneID]) {
                state.fullPathCbs[droneID].checked = false;
                if (hideFullPath) hideFullPath(droneID);
            }
            if (available.includes(droneID)) {
                unloadDrone(droneID);
            }
        });
        // Also unload ghosts if they're enabled
        if (showGhostPaths) {
            // Unload V1
            GHOST_V1_IDS.forEach(id => {
                if (state.checkboxes[id]) {
                    state.checkboxes[id].checked = false;
                }
                if (state.fullPathCbs[id]) {
                    state.fullPathCbs[id].checked = false;
                    if (hideFullPath) hideFullPath(id);
                }
                unloadDrone(id);
            });
            if (state.checkboxes["ghostV1Expanded_master"]) {
                state.checkboxes["ghostV1Expanded_master"].checked = false;
                state.checkboxes["ghostV1Expanded_master"].indeterminate = false;
            }
            if (state.fullPathCbs["ghostV1Expanded_master"]) {
                state.fullPathCbs["ghostV1Expanded_master"].checked = false;
                state.fullPathCbs["ghostV1Expanded_master"].indeterminate = false;
            }
            // Unload V2
            GHOST_V2_IDS.forEach(id => {
                if (state.checkboxes[id]) {
                    state.checkboxes[id].checked = false;
                }
                if (state.fullPathCbs[id]) {
                    state.fullPathCbs[id].checked = false;
                    if (hideFullPath) hideFullPath(id);
                }
                unloadDrone(id);
            });
            if (state.checkboxes["ghostV2Expanded_master"]) {
                state.checkboxes["ghostV2Expanded_master"].checked = false;
                state.checkboxes["ghostV2Expanded_master"].indeterminate = false;
            }
            if (state.fullPathCbs["ghostV2Expanded_master"]) {
                state.fullPathCbs["ghostV2Expanded_master"].checked = false;
                state.fullPathCbs["ghostV2Expanded_master"].indeterminate = false;
            }
        }
        // Also hide historical approaches
        if (showHistoricalApproaches && state.checkboxes["historicalApproaches"]) {
            state.checkboxes["historicalApproaches"].checked = false;
            state.checkboxes["historicalApproaches"].indeterminate = false;
            // Hide all runway categories
            if (state.historicalRunwayCheckboxes) {
                Object.values(state.historicalRunwayCheckboxes).forEach(entry => {
                    entry.checkbox.checked = false;
                });
            }
            hideHistoricalApproaches();
            state.historicalVisible = false;
        }
    };

    master.appendChild(showAll);
    master.appendChild(hideAll);
    listContainer.appendChild(master);

    // --- Column headers ---
    const headerRow = document.createElement("div");
    headerRow.style.display = "flex";
    headerRow.style.alignItems = "center";
    headerRow.style.marginBottom = "4px";
    headerRow.style.fontSize = "10px";
    headerRow.style.color = "#aaa";
    
    const showHeader = document.createElement("span");
    showHeader.innerText = "Show";
    showHeader.style.width = "18px";
    showHeader.style.textAlign = "center";
    
    const allHeader = document.createElement("span");
    allHeader.innerText = "All";
    allHeader.style.width = "18px";
    allHeader.style.textAlign = "center";
    allHeader.style.marginLeft = "8px";
    
    const nameHeader = document.createElement("span");
    nameHeader.innerText = "";
    nameHeader.style.marginLeft = "4px";
    
    headerRow.appendChild(showHeader);
    headerRow.appendChild(allHeader);
    headerRow.appendChild(nameHeader);
    listContainer.appendChild(headerRow);

    // Aircraft above the line
    AIRCRAFT_ABOVE_LINE.forEach(id => {
        const row = createAircraftRow(id);
        if (row) listContainer.appendChild(row);
    });

    // Historical approaches (only if feature enabled and files provided)
    // Placed right after main aircraft, before ghosts
    if (showHistoricalApproaches && historicalApproachFiles.length > 0) {
        listContainer.appendChild(createSeparator());
        
        // Historical approaches section with runway sub-checkboxes
        const historicalSection = createHistoricalApproachesSection();
        if (historicalSection) {
            listContainer.appendChild(historicalSection);
        }
    }

    // Separator before ghost paths
    listContainer.appendChild(createSeparator());

    // Ghost paths (only if feature flag is enabled)
    if (showGhostPaths) {
        // V1 Ghost Paths - Aqua
        const v1Section = createGhostSection(
            "Ghost Paths (v1)",
            GHOST_V1_IDS,
            "#7FFFD4",  // Aqua
            "ghostV1Expanded",
            "ghost_v1_analysis_plot.html"  // Analysis link for V1
        );
        listContainer.appendChild(v1Section);
        
        // V2 Ghost Paths - Orange
        const v2Section = createGhostSection(
            "Ghost Paths (v2)",
            GHOST_V2_IDS,
            "#FF8C00",  // Dark orange
            "ghostV2Expanded",
            "ghost_v2_analysis_plot.html"  // Analysis link for V2
        );
        listContainer.appendChild(v2Section);
    }

    // Separator
    listContainer.appendChild(createSeparator());
    
    // Aircraft below the line
    AIRCRAFT_BELOW_LINE.forEach(id => {
        const row = createAircraftRow(id);
        if (row) listContainer.appendChild(row);
    });
}

// ===========================================================
//                        PUBLIC API
// ===========================================================

export function setupAircraftPanelUI(
    viewer,
    availableDrones,
    defaultDrones,
    loadDroneFn,
    unloadDroneFn,
    options = {}
) {
    viewerRef = viewer;
    available = availableDrones;
    defaults = defaultDrones;
    loadDrone = loadDroneFn;
    unloadDrone = unloadDroneFn;
    showFullPath = options.showFullPath || null;    // Callback: showFullPath(droneID)
    hideFullPath = options.hideFullPath || null;    // Callback: hideFullPath(droneID)
    showGhostPaths = options.showGhostPaths || false;  // Feature flag for ghost paths
    
    // Historical approaches config
    showHistoricalApproaches = options.showHistoricalApproaches || false;  // Feature flag
    historicalApproachFiles = options.historicalApproachFiles || [];
    historicalDataPath = options.historicalDataPath || 'js/data/historical/';

    buildPanel();
    buildAircraftList();

    // Start collapsed
    state.expanded = false;
    listContainer.style.display = "none";
    toggleBtn.innerText = "+";
}

export function refreshAircraftPanel() {
    buildAircraftList();
}

// Export for external access if needed
export function getHistoricalEntities() {
    return historicalEntities;
}