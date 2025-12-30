// Cesium Initialization

// ===========================================================
//                    FEATURE FLAGS
// ===========================================================
// Set to false to disable features before deployment
const FEATURES = {
    ghostPaths: false,
    azElRays: false,
    ambiguitySurface: false,
    followView: true,
    runwayCenterlines: true,
    reportingPoints: true,
    audioSync: true,
    historicalApproaches: false,  
};

// const FEATURES = {
//     ghostPaths: true,          // Ghost path visualizations in aircraft panel
//     azElRays: true,            // Azimuth/elevation rays
//     ambiguitySurface: true,    // Cone of ambiguity surface
//     followView: true,          // Cockpit follow camera
//     runwayCenterlines: true,   // Extended runway centerlines
//     reportingPoints: true,     // VFR reporting points
//     audioSync: true,           // Audio playback sync
// };
// ===========================================================


// Vista
export const CESIUM_ION_TOKEN = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJqdGkiOiJkODA4YzkwMS1hYmVkLTQ0Y2QtYWEwZi02YWVhMWE0NzNjNmMiLCJpZCI6MTE1MTE4LCJpYXQiOjE2Njg2MzYwNjJ9.TO9-iK7gqLDZqndIEqiXzGR0tda0Ka5DR6b0H5s0ZxA';


// ✅ Set Cesium Ion Token
Cesium.Ion.defaultAccessToken = CESIUM_ION_TOKEN;


// ✅ Initialize viewer only ONCE in drones.js
export const viewer = new Cesium.Viewer('cesiumContainer', {
    terrainProvider: Cesium.createWorldTerrain({
        requestVertexNormals: true,
        requestWaterMask: true
    }),
    imageryProvider: false, 
    baseLayerPicker: false 
});




window.viewer = viewer;




// ✅ Store layer references
let ionLayer, esriLayer;

// ✅ Load ESRI World Imagery by default
(async () => {
    try {
        esriLayer = viewer.imageryLayers.addImageryProvider(new Cesium.ArcGisMapServerImageryProvider({
            url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer'
        }));
    } catch (error) {
        console.error('Failed to load ESRI imagery:', error);
    }
})();


const DEBUG = false;

const GROUND_GEOID_OFFSET_FT = -91.9; // in feet

const centerLon = -115.189259;
const centerLat = 36.210167;
const centerAlt = 6000;

const ATCTLat = 36.210167;
const ATCTLon = -115.189259;
const ATCTHeight = (2168 + 70 + GROUND_GEOID_OFFSET_FT) / 3.28084;  // ~654m ellipsoid height

const atctPosition = Cesium.Cartesian3.fromDegrees(ATCTLon, ATCTLat, ATCTHeight);


import { setupUIOverlay } from './uiOverlay.js';
setupUIOverlay(viewer);

// Conditional feature imports
if (FEATURES.runwayCenterlines) {
    import("./runwayCenterlines.js").then(m => m.setupRunwayCenterlines(viewer));
}

import { setupMeasurements } from "./measurements.js";
setupMeasurements(viewer, ATCTLat, ATCTLon);

if (FEATURES.azElRays) {
    import("./azElRays.js").then(m => {
        m.setupAzElRays(viewer);
        if (FEATURES.ambiguitySurface) {
            m.setupAmbiguitySurface(viewer);
        }
    });
}

import { setupAircraftPanelUI } from "./aircraftPanel.js";
import { setupATCTView } from "./atctView.js";
import { setupFollowView, disableFollowView, isFollowEnabled, updateFollowCamera }
    from "./followView.js";


import { setupFalconLimits, toggleFalconLimits, setFalconLimitsVisible } from './FalconLimits.js';

// In your initialization:
setupFalconLimits(viewer, { visible: false });

// Or set directly:
setFalconLimitsVisible(false);

import { setupViewController, createChangeViewButton } from './viewController.js';


// 🌍 Store the Original Camera View
const originalView = {
    destination: Cesium.Cartesian3.fromDegrees(centerLon,centerLat, centerAlt), // lon, lat, height (meters)
    orientation: {
        heading: Cesium.Math.toRadians(0),  // Default heading (change if needed)
        pitch: Cesium.Math.toRadians(-90),  // Looking downward
        roll: 0
    }
};

// 🎯 Function to Reset to the Original View
function resetToOriginalView() {
    viewer.camera.setView(originalView);
    if (DEBUG) console.log("📍 Camera reset to original view.");
}


// After viewer and originalView are defined:
setupViewController(viewer, originalView);
createChangeViewButton(createButton, 125);

// Remove or comment out the old:
// createButton("Reset View", 125, resetToOriginalView);

// ----------------- Bank lookup for N97CX -----------------
export function getPiperRollAt(time) {
    let value = null;

    for (let i = piperRollData.length - 1; i >= 0; i--) {
        if (Cesium.JulianDate.lessThanOrEquals(piperRollData[i].timestamp, time)) {
            value = piperRollData[i].value;
            break;
        }
    }

    return value ?? null; // Return null, not 0
}


export function computeHeading(from, to) {
    const fromCarto = Cesium.Cartographic.fromCartesian(from);
    const toCarto = Cesium.Cartographic.fromCartesian(to);

    const lon1 = Cesium.Math.toRadians(fromCarto.longitude);
    const lat1 = Cesium.Math.toRadians(fromCarto.latitude);
    const lon2 = Cesium.Math.toRadians(toCarto.longitude);
    const lat2 = Cesium.Math.toRadians(toCarto.latitude);

    const dLon = lon2 - lon1;
    const y = Math.sin(dLon) * Math.cos(lat2);
    const x = Math.cos(lat1) * Math.sin(lat2) -
              Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);

    let heading = Math.atan2(y, x);
    return Cesium.Math.zeroToTwoPi(heading); // Normalize
}


/**
 * Estimate bank angle (degrees) from position data.
 * Assumes coordinated turn, no wind, level flight.
 */
export function estimateBankAngle(time, positionProp) {
    const dt = 1.0; // seconds before and after
    const g = 9.81; // gravity

    // Get three times: t0 < t1 < t2
    const t1 = time;
    const t0 = Cesium.JulianDate.addSeconds(time, -dt, new Cesium.JulianDate());
    const t2 = Cesium.JulianDate.addSeconds(time, +dt, new Cesium.JulianDate());

    const p0 = positionProp.getValue(t0);
    const p1 = positionProp.getValue(t1);
    const p2 = positionProp.getValue(t2);

    if (!p0 || !p1 || !p2) return 0; // Not enough data

    // Compute headings (in radians)
    const h01 = computeHeading(p0, p1);
    const h12 = computeHeading(p1, p2);

    // Change in heading (rate of turn)
    let dHeading = h12 - h01;
    if (dHeading > Math.PI) dHeading -= 2 * Math.PI;
    if (dHeading < -Math.PI) dHeading += 2 * Math.PI;

    const turnRate = dHeading / (2 * dt); // radians per second

    // Ground speed (m/s)
    const dist = Cesium.Cartesian3.distance(p0, p2);
    const speed = dist / (2 * dt);

    // Avoid divide by zero
    if (Math.abs(turnRate) < 0.00001 || speed < 1.0) return 0;

    // Turn radius
    const radius = speed / turnRate;

    // Bank angle in radians
    const bankRad = Math.atan(speed * speed / (g * radius));

    // Return bank angle in degrees, preserve sign
    const bankDeg = Cesium.Math.toDegrees(bankRad) * Math.sign(turnRate);

    return bankDeg;
}

let lastRoll = 0;
export function getSmoothedRoll(time) {
    const raw = estimateBankAngle(time, drone.position);
    const alpha = 0.2;
    lastRoll = alpha * raw + (1 - alpha) * lastRoll;
    return lastRoll;
}


// 📌 Global history time window (outside the function)
let HISTORY_TIME_WINDOW = 30; // seconds



// ===========================================================
//                   AIRCRAFT COLOR MANAGER
// ===========================================================

// Base palette (expand anytime)
const COLOR_PALETTE = [
    Cesium.Color.RED,
    Cesium.Color.BLUE,
    Cesium.Color.AQUA,
    Cesium.Color.FUCHSIA,
    Cesium.Color.LIGHTSEAGREEN,
    Cesium.Color.PLUM,
    Cesium.Color.DARKORANGE,
    Cesium.Color.MAGENTA,
    Cesium.Color.YELLOW,
    Cesium.Color.LAWNGREEN,
    Cesium.Color.CYAN,
    Cesium.Color.INDIGO,
    Cesium.Color.SALMON,
    Cesium.Color.CHARTREUSE
];

// ✅ Manually assign colors for known aircraft
const FIXED_ASSIGNMENTS = {
    "N97CX": Cesium.Color.RED,
    "N160RA": Cesium.Color.BLUE,
    "N738CY": Cesium.Color.GREEN,
    "N466MD": Cesium.Color.MAGENTA,
    "Olsen": Cesium.Color.YELLOW,
    // Ghost paths - all use same semi-transparent orange/amber
    "Ghost_080x": Cesium.Color.AQUA.withAlpha(0.7),
    "Ghost_090x": Cesium.Color.AQUA.withAlpha(0.7),
    "Ghost_110x": Cesium.Color.AQUA.withAlpha(0.7),
    "Ghost_120x": Cesium.Color.AQUA.withAlpha(0.7),
    "Ghost_130x": Cesium.Color.AQUA.withAlpha(0.7),
    "Ghost_140x": Cesium.Color.AQUA.withAlpha(0.7),
    "Ghost_150x": Cesium.Color.AQUA.withAlpha(0.7),
    "Ghost_080xv2": Cesium.Color.DARKORANGE.withAlpha(0.7),
    "Ghost_090xv2": Cesium.Color.DARKORANGE.withAlpha(0.7),
    "Ghost_110xv2": Cesium.Color.DARKORANGE.withAlpha(0.7),
    "Ghost_120xv2": Cesium.Color.DARKORANGE.withAlpha(0.7),
};


// Stores all aircraft-to-color mappings
const aircraftColorMap = {};

// ✅ Public API
export function getAircraftColor(droneID) {
    // 1. Fixed assignment
    if (FIXED_ASSIGNMENTS[droneID]) {
        aircraftColorMap[droneID] = FIXED_ASSIGNMENTS[droneID];
        return FIXED_ASSIGNMENTS[droneID];
    }

    // 2. Already assigned randomly
    if (aircraftColorMap[droneID]) {
        return aircraftColorMap[droneID];
    }

    // 3. Assign next available color from palette
    const usedColors = new Set(Object.values(aircraftColorMap));
    const nextColor = COLOR_PALETTE.find(c => !usedColors.has(c)) || Cesium.Color.WHITE;

    aircraftColorMap[droneID] = nextColor;
    return nextColor;
}


async function toggleImagery() {
    if (ionLayer) {
        // ✅ Remove Cesium Ion layer and switch to ESRI World Imagery
        viewer.imageryLayers.remove(ionLayer);
        ionLayer = null;
        console.log('Switched to ESRI World Imagery');

        // ✅ Load ESRI World Imagery (No API key required)
        esriLayer = viewer.imageryLayers.addImageryProvider(new Cesium.ArcGisMapServerImageryProvider({
            url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer'
        }));

    } else {
        // ✅ Remove ESRI Imagery and restore Cesium Ion imagery
        if (esriLayer) {
            viewer.imageryLayers.remove(esriLayer);
            esriLayer = null;
        }

        // ✅ Reload Cesium Ion imagery
        ionLayer = viewer.imageryLayers.addImageryProvider(new Cesium.IonImageryProvider({
            assetId: 3128787
        }));

        console.log('Switched back to Cesium Ion Imagery');
    }
}

// ✅ Add a UI Button to Toggle
const button = document.createElement('button');
button.textContent = "Toggle Imagery";
button.style.position = "absolute";
button.style.bottom = "75px";
button.style.right = "10px";
button.style.zIndex = "1000";
button.onclick = toggleImagery;
document.body.appendChild(button);


// 🎛️ Create Buttons UI
function createButton(text, bottomOffset, onClick) {
    const button = document.createElement("button");
    button.innerText = text;
    button.style.position = "absolute";
    button.style.bottom = `${bottomOffset}px`;
    button.style.right = "10px";
    button.style.zIndex = "1000";
    button.addEventListener("click", onClick);
    document.body.appendChild(button);
    return button;
}

// 🛠️ Add Buttons to UI


// // createButton("Reset to North", 300, resetToNorth);
// createButton("Reset View", 125, resetToOriginalView);


const followBtn = createButton("Follow N97CX", 150, () => {});
console.log("Created follow button =", followBtn);
setupFollowView(viewer, followBtn);

// ✅ Now attach actual follow behavior
setupFollowView(viewer, followBtn);



// Initialize ATCT View module
setupATCTView(viewer, ATCTLat, ATCTLon, ATCTHeight);



// Store Drone Entities
let activeDrones = {};

// Default Drones
const defaultDrones = ["N97CX", "N160RA","XSM55","N466MD","N738CY"];
const loadedDrones = new Set();

// Fetch List of Drone Files (Simulated for now)
const availableFiles = [
    "N97CX_xyz.csv", 
    "N160RA_xyz.csv", 
    "N90MX_xyz.csv",
    "N786TX_xyz.csv",
    "XSM55_xyz.csv",
    "N466MD_xyz.csv",
    "N738CY_xyz.csv",
    "Sim_xyz.csv",
    "Olsen_xyz.csv",
    "N2406P_xyz.csv",
    // Ghost paths (same azimuth/elevation from ATCT, different ranges)
    "Ghost_080x_xyz.csv",
    "Ghost_090x_xyz.csv",
    "Ghost_110x_xyz.csv",
    "Ghost_120x_xyz.csv",
    "Ghost_130x_xyz.csv",
    "Ghost_140x_xyz.csv",
    "Ghost_150x_xyz.csv",
    "Ghost_080xv2_xyz.csv",
    "Ghost_090xv2_xyz.csv",
    "Ghost_110xv2_xyz.csv",
    "Ghost_120xv2_xyz.csv",
   
];


const availableDrones = availableFiles.map(f => {
    // Handle Ghost files specially (they have format Ghost_NNNx_xyz.csv)
    if (f.startsWith("Ghost_")) {
        return f.replace("_xyz.csv", "");  // "Ghost_150x_xyz.csv" → "Ghost_150x"
    }
    return f.split("_")[0];  // "N97CX_xyz.csv" → "N97CX"
});

import { parseCSV } from './csvParser.js';

// Global variables
let allTimes = [];  // ✅ Ensure this is defined globally
const droneHistories = {}; 


// ===========================================================
//  REPLACEMENT CODE FOR drones.js
//  Replace your existing loadDrone function and setupAircraftPanelUI call
// ===========================================================

// ===========================================================
//  LOAD DRONE FUNCTION (replace existing)
// ===========================================================

function loadDrone(filename, droneID) {
    if (loadedDrones.has(droneID)) return;
    loadedDrones.add(droneID);
    
    fetch(`js/data/${filename}`)
        .then(response => response.text())
        .then(data => {
            const dronePosition = new Cesium.SampledPositionProperty();
            const flightData = parseCSV(data);
            
            if (!flightData.length) {
                console.error(`❌ No flight data for ${droneID}! Check CSV format.`);
                return;
            }
            
            // ========== Store full path positions for "All" display ==========
            const fullPathPositions = flightData.map(point => 
                Cesium.Cartesian3.fromDegrees(
                    point.lon,
                    point.lat,
                    (point.alt + GROUND_GEOID_OFFSET_FT) * 0.3048
                )
            );
            
            // ========== Prepare attitude samples ==========
            const attitudeSamples = new Map();
            
            flightData.forEach(point => {
                const sampleTime = Cesium.JulianDate.fromIso8601(point.time + "Z");
                const position = Cesium.Cartesian3.fromDegrees(
                    point.lon,
                    point.lat,
                    (point.alt + GROUND_GEOID_OFFSET_FT) * 0.3048
                );
                dronePosition.addSample(sampleTime, position);
                allTimes.push(sampleTime);
                
                attitudeSamples.set(sampleTime, {
                    heading: point.course,
                    pitch: point.pitch,
                    bank: point.bank
                });
            });
            
            console.log(`${droneID} first time: ${flightData[0]?.time}`);
            console.log(`${droneID} last time: ${flightData[flightData.length-1]?.time}`);
            console.log(`${droneID} total samples: ${flightData.length}`);
            
            // ========== Create Cesium Entity ==========
            const color = getAircraftColor(droneID) || Cesium.Color.YELLOW;
            
            const drone = viewer.entities.add({
                id: droneID,
                position: dronePosition,
                point: { pixelSize: 10, color: color },
                label: {
                    text: droneID,
                    showBackground: true,
                    font: "14px sans-serif",
                    horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
                    verticalOrigin: Cesium.VerticalOrigin.BOTTOM
                },
                path: { resolution: 1, material: color, width: 2 }
            });
            
            activeDrones[droneID] = drone;
            
            // ========== Attach data for later use ==========
            drone._attitudeSamples = attitudeSamples;
            drone._fullPathPositions = fullPathPositions;  // For "All" checkbox
            
            if (droneID === "N97CX") {
                console.log("✅ Loaded attitude samples for N97CX:", attitudeSamples.size);
                const firstSample = [...attitudeSamples.keys()][0];
                console.log("📅 First attitude timestamp:", firstSample.toString());
            }
            
            // ========== Add visuals ==========
            updateDroneLabel(droneID, dronePosition);
            manageDroneHistory(droneID, dronePosition);
            drawGroundLine(droneID, dronePosition);
            
            // ========== Clock setup ==========
            if (!initialZoomDone && loadedDrones.size >= defaultDrones.length) {
                setCesiumClock();
            }
            
            // ========== Start follow camera if enabled ==========
            if (droneID === "N97CX" && isFollowEnabled()) {
                updateFollowCamera(viewer.clock, "N97CX");
                console.log("📸 Follow camera activated for N97CX");
            }
        })
        .catch(error => console.error(`❌ Error loading drone data for ${droneID}:`, error));
}


// ===========================================================
//  SETUP AIRCRAFT PANEL UI CALL (replace existing)
// ===========================================================



setupAircraftPanelUI(
    viewer,
    availableDrones,
    defaultDrones,
    // Load callback
    (droneID) => loadDrone(`${droneID}_xyz.csv`, droneID),
    // Unload callback
    (droneID) => {
        viewer.entities.removeById(droneID);
        viewer.entities.removeById(`history-${droneID}`);
        viewer.entities.removeById(`groundline-${droneID}`);
        viewer.entities.removeById(`fullpath-${droneID}`);
        delete activeDrones[droneID];
        delete droneHistories[droneID];
        loadedDrones.delete(droneID);
    },
    // Options
    { 
        showGhostPaths: FEATURES.ghostPaths,
        
        showFullPath: (droneID) => {
            const drone = activeDrones[droneID];
            if (!drone || !drone._fullPathPositions) {
                console.warn(`No full path data for ${droneID}`);
                return;
            }
            
            const color = getAircraftColor(droneID) || Cesium.Color.YELLOW;
            
            viewer.entities.add({
                id: `fullpath-${droneID}`,
                polyline: {
                    positions: drone._fullPathPositions,
                    width: 3,
                    material: color.withAlpha(0.8),
                    clampToGround: false
                }
            });
            
            console.log(`📍 Showing full path for ${droneID} (${drone._fullPathPositions.length} points)`);
        },
        
        hideFullPath: (droneID) => {
            viewer.entities.removeById(`fullpath-${droneID}`);
            console.log(`📍 Hiding full path for ${droneID}`);
        },
        
        showHistoricalApproaches: FEATURES.historicalApproaches,
        historicalDataPath: 'js/data/historical/',
        historicalApproachFiles: [
            "20190711_184547_G02_arr_12R.csv",
            "20190823_195301_G04_arr_12R.csv",
            "20190831_181848_G06_arr_12L.csv",
            "20190921_181531_G08_arr_12R.csv",
            "20191005_183738_G10_arr_12R.csv",
            "20191013_193450_G12_arr_12R.csv",
            "20191020_193121_G14_arr_12R.csv",
            "20191102_192333_G16_arr_12R.csv",
            "20191108_185955_G18_arr_12R.csv",
            "20191117_192809_G20_arr_30L.csv",
            "20191126_204904_G22_arr_12R.csv",
            "20191201_230550_G24_arr_12R.csv",
            "20191209_225443_G26_arr_30L.csv",
            "20191229_205957_G28_arr_12R.csv",
            "20200112_225753_G30_arr_12R.csv",
            "20200125_191742_G32_arr_12R.csv",
            "20200501_200256_G34_arr_12R.csv",
            "20200509_184539_G36_arr_12R.csv",
            "20200516_192049_G38_arr_12R.csv",
            "20200525_211551_G40_arr_12R.csv",
            "20200602_174031_G42_arr_12R.csv",
            "20200612_171523_G44_arr_12R.csv",
            "20200622_202128_G46_arr_12R.csv",
            "20200627_183549_G48_arr_12R.csv",
            "20200707_005045_G50_arr_12R.csv",
            "20200801_173915_G52_arr_12R.csv",
            "20200807_192149_G54_arr_12R.csv",
            "20200829_190006_G56_arr_12R.csv",
            "20200911_220025_G58_arr_12R.csv",
            "20200926_183904_G60_arr_12R.csv",
            "20201007_205645_G62_arr_12R.csv",
            "20201014_201256_G64_arr_12R.csv",
            "20201030_192213_G66_arr_12R.csv",
            "20210301_224817_G73_arr_12R.csv",
            "20210316_183837_G75_arr_12L.csv",
            "20210328_210641_G77_arr_12R.csv",
            "20210403_183340_G79_arr_12R.csv",
            "20210410_183252_G81_arr_12R.csv",
            "20210419_185309_G83_arr_12R.csv",
            "20210607_195320_G85_arr_12R.csv",
            "20210613_165555_G87_arr_12R.csv",
            "20210624_182812_G89_arr_12R.csv",
            "20210703_175547_G91_arr_12R.csv",
            "20210713_203449_G93_arr_12R.csv",
            "20210801_204242_G95_arr_30L.csv",
            "20210823_202239_G97_arr_12R.csv",
            "20210906_203456_G99_arr_12R.csv",
            "20210925_212350_G101_arr_12R.csv",
            "20211007_182034_G103_arr_12R.csv",
            "20211017_192346_G105_arr_12L.csv",
            "20211101_203626_G107_arr_12R.csv",
            "20211113_191930_G109_arr_30L.csv",
            "20211120_171757_G111_arr_30L.csv",
            "20211126_215941_G113_arr_12R.csv",
            "20211204_192658_G115_arr_12R.csv",
            "20211218_195627_G117_arr_12R.csv",
            "20220110_215252_G119_arr_30L.csv",
            "20220124_205841_G121_arr_12R.csv",
            "20220217_195406_G123_arr_30L.csv",
            "20220227_210810_G125_arr_12R.csv",
            "20220318_205204_G127_arr_30L.csv",
            "20220403_192032_G129_arr_12R.csv",
            "20220422_192808_G131_arr_30L.csv",
            "20220504_202535_G133_arr_12R.csv",
            "20220514_182325_G135_arr_12R.csv",
            "20220604_193544_G137_arr_12R.csv",
            "20220705_191226_G139_arr_12R.csv",
            "20220717_185827_G141_arr_30R.csv"
        ]    }
);


// 📌 Function to Round Altitude to the Nearest 25 Feet
function roundAltitude(feet) {
    return Math.round(feet / 25) * 25; // Round to nearest 25 feet
}


// ✅ Load Piper Roll Data with JulianDate conversion
let piperRollData = [];

async function loadPiperRollData() {
    try {
        const response = await fetch('js/data/N97CX_roll.csv'); // Adjust path as needed
        const csvText = await response.text();
        const rows = csvText.split("\n").slice(1); // Skip the header

        piperRollData = rows.map(row => {
            const [timestamp, value] = row.split(",");

            return {
                timestamp: Cesium.JulianDate.fromIso8601(timestamp.trim() + "Z"), // Convert to Cesium.JulianDate
                value: parseFloat(value)
            };
        }).filter(entry => !isNaN(entry.value));

        console.log("✅ Piper Roll Data Loaded (Julian Dates):", piperRollData);
    } catch (error) {
        console.error("❌ Error loading Piper Roll Data:", error);
    }
}


// 🛠️ Modify updateDroneLabel to display the third line only when data is available
function updateDroneLabel(droneID, dronePosition) {
    viewer.entities.getById(droneID).label.text = new Cesium.CallbackProperty((time, result) => {
        const position = dronePosition.getValue(time);

        if (!Cesium.defined(position)) {
            return `${droneID}\nNo Data`;
        }

        const cartographic = Cesium.Cartographic.fromCartesian(position);
        const altitudeFeet = roundAltitude(cartographic.height * 3.28084); // Convert meters to feet

        // Special case for N97CX: Only show the third line if we have valid data
        if (droneID === "N97CX") {
            let closestValue = null;

            // Find the most recent valid timestamp before or at the current Cesium time
            for (let i = piperRollData.length - 1; i >= 0; i--) {
                if (Cesium.JulianDate.lessThanOrEquals(piperRollData[i].timestamp, time)) {
                    closestValue = Math.round(piperRollData[i].value);
                    break;
                }
            }

            // Construct label text dynamically
            let labelText = `${droneID}\n${altitudeFeet} ft`;
            if (closestValue !== null) {
                labelText += `\nBank: ${closestValue}`;
            }

            return labelText;
        }

        // Default label for other drones
        return `${droneID}\n${altitudeFeet} ft`;
    }, false);
}


// 🕒 Store last recorded time per drone
let lastDroneTime = {};

// 📊 History Window Control (TOP LEFT - separate container)
const historyContainer = document.createElement("div");
historyContainer.style.position = "absolute";
historyContainer.style.top = "10px";
historyContainer.style.left = "10px";
historyContainer.style.backgroundColor = "rgba(0, 0, 0, 0.7)";
historyContainer.style.color = 'White';
historyContainer.style.padding = "10px";
historyContainer.style.borderRadius = "5px";
historyContainer.style.zIndex = "1000";
document.body.appendChild(historyContainer);

// Toggle checkbox (default on)
const historyToggle = document.createElement("input");
historyToggle.type = "checkbox";
historyToggle.id = "historyToggle";
historyToggle.checked = true;
historyToggle.style.marginRight = "6px";
historyContainer.appendChild(historyToggle);

const historyLabel = document.createElement("label");
historyLabel.innerText = "Path history (sec): ";
historyLabel.htmlFor = "historyWindow";
historyContainer.appendChild(historyLabel);

const historyInput = document.createElement("input");
historyInput.id = "historyWindow";
historyInput.type = "text";
historyInput.value = "30";
historyInput.style.width = "50px";
historyInput.style.textAlign = "center";
historyContainer.appendChild(historyInput);

// ✅ Add listeners RIGHT HERE, after elements exist
historyInput.addEventListener("input", (event) => {
    const newValue = parseInt(event.target.value, 10);
    if (!isNaN(newValue) && newValue >= 5 && newValue <= 300) {
        HISTORY_TIME_WINDOW = newValue;
    }
});

historyToggle.addEventListener("change", (event) => {
    if (!event.target.checked) {
        Object.keys(droneHistories).forEach(id => {
            droneHistories[id] = [];
        });
    }
});


// 📌 Function to Manage Drone History (Updates & Clears as Needed)
function manageDroneHistory(droneID, dronePosition) {
    // ✅ Ensure history array is initialized
    if (!droneHistories[droneID]) {
        droneHistories[droneID] = [];
    }

    // Remove old history entity
    viewer.entities.removeById(`history-${droneID}`);
    
    // 🖊️ History Polyline
    viewer.entities.add({
        id: `history-${droneID}`,
        polyline: {
            positions: new Cesium.CallbackProperty((time, result) => {
                // Check if history is enabled
                const historyEnabled = historyToggle.checked;
                if (!historyEnabled) {
                    return result || [];
                }

                const currentTime = viewer.clock.currentTime;
                const latestPosition = dronePosition.getValue(currentTime);
                if (!Cesium.defined(latestPosition)) return result || [];

                // Scrub check - clear history if we went backwards in time
                if (lastDroneTime[droneID] && Cesium.JulianDate.lessThan(currentTime, lastDroneTime[droneID])) {
                    droneHistories[droneID] = [];
                }
                lastDroneTime[droneID] = currentTime.clone();

                // ✅ Only add if this timestamp is newer than the last entry
                const history = droneHistories[droneID];
                const lastEntry = history[history.length - 1];
                
                if (!lastEntry || Cesium.JulianDate.greaterThan(currentTime, lastEntry.time)) {
                    history.push({
                        time: currentTime.clone(),  // Clone to avoid reference issues
                        position: latestPosition.clone()  // Clone position too
                    });
                }

                // Prune old history
                droneHistories[droneID] = history.filter(entry =>
                    Cesium.JulianDate.secondsDifference(currentTime, entry.time) <= HISTORY_TIME_WINDOW
                );

                // ✅ Sort by time to ensure correct order
                droneHistories[droneID].sort((a, b) => 
                    Cesium.JulianDate.compare(a.time, b.time)
                );

                return droneHistories[droneID].map(entry => entry.position);
            }, false),
            material: getAircraftColor(droneID).withAlpha(0.7),
            width: 4
        }
    });
}



//  Ground Line
function drawGroundLine(droneID, dronePosition) {
    const groundLineID = `groundline-${droneID}`;

    // Remove old entity
    viewer.entities.removeById(groundLineID);

    const dynamicPositions = new Cesium.CallbackProperty((time, result) => {
        const droneCartesian = dronePosition.getValue(time);

        if (!Cesium.defined(droneCartesian)) {
            return [];
        }

        const carto = Cesium.Cartographic.fromCartesian(droneCartesian);
        const lon = Cesium.Math.toDegrees(carto.longitude);
        const lat = Cesium.Math.toDegrees(carto.latitude);

        // 🔥 Get the terrain elevation at that point
        const groundHeight =
            viewer.scene.globe.getHeight(
                Cesium.Cartographic.fromDegrees(lon, lat)
            ) ?? 0;

        const groundCartesian = Cesium.Cartesian3.fromDegrees(
            lon,
            lat,
            groundHeight
        );

        return [droneCartesian, groundCartesian];
    }, false);

    viewer.entities.add({
        id: groundLineID,
        polyline: {
            positions: dynamicPositions,
            material: getAircraftColor(droneID).withAlpha(0.7),
            width: 2,
            clampToGround: false
        }
    });
}



import {
    initReportingPoints,
    showAllReportingPoints,
    hideAllReportingPoints
} from "./reportingPoints.js";


// Audio
// 🎵 Audio Variables
let audioContext;
let audioBuffer;
let audioSource;
let audioStartTime = 0; // Start time in Cesium
let isPlaying = false;
let userInteracted = false; // Tracks if user clicked Play

// // 🎚️ Create "Play Audio" Button
// const audioPlayBtn = document.createElement("button");
// audioPlayBtn.innerText = "Play Audio";
// audioPlayBtn.style.position = "absolute";
// audioPlayBtn.style.bottom = "50px";
// audioPlayBtn.style.right = "10px";
// audioPlayBtn.style.zIndex = "1000";
// document.body.appendChild(audioPlayBtn);


// 🎚️ Create "Play Audio" Button
const audioPlayBtn = document.createElement("button");
audioPlayBtn.innerText = "Play Audio";
audioPlayBtn.style.position = "absolute";
audioPlayBtn.style.bottom = "50px";
audioPlayBtn.style.right = "10px";
audioPlayBtn.style.zIndex = "1000";
//audioPlayBtn.style.background = "rgba(48, 51, 54, 1.0)";
audioPlayBtn.style.backgroundColor = "White";
audioPlayBtn.style.color = "Black";
//audioPlayBtn.style.border = "1px solid #444";
//audioPlayBtn.style.padding = "5px 10px";
//audioPlayBtn.style.borderRadius = "4px";
audioPlayBtn.style.cursor = "pointer";
document.body.appendChild(audioPlayBtn);



// 🔄 Load the audio file into an AudioBuffer
async function loadAudio(url) {
    audioPlayBtn.innerText = "Loading Audio...";
    audioPlayBtn.style.backgroundColor = "White";
    audioPlayBtn.style.color = "Black";
    audioPlayBtn.disabled = true;
    audioPlayBtn.style.opacity = "1.0";
    
    if (!audioContext) {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
    
    try {
        const response = await fetch(url);
        const arrayBuffer = await response.arrayBuffer();
        audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
        
        audioPlayBtn.innerText = "Play Audio";
        audioPlayBtn.style.backgroundColor = "White";
        audioPlayBtn.style.color = "Black";
        audioPlayBtn.disabled = false;
        audioPlayBtn.style.opacity = "1.0";
        if (DEBUG) console.log("✅ Audio file loaded!");
    } catch (err) {
        audioPlayBtn.innerText = "Audio Failed";
        console.error("❌ Audio load error:", err);
    }
}

// 🎵 Play audio from a specific simulation time
function playAudioFrom(simulationTime) {
    if (!audioBuffer || !audioContext || !userInteracted) return; // Prevent autoplay issue

    stopAudio(); // Ensure any existing audio is stopped

    const elapsedAudioTime = simulationTime - audioStartTime;
    if (elapsedAudioTime < 0 || elapsedAudioTime > audioBuffer.duration) {
        console.warn("🚨 Audio is out of bounds!");
        return;
    }

    // Create and start a new audio source at the correct offset
    audioSource = audioContext.createBufferSource();
    audioSource.buffer = audioBuffer;
    audioSource.connect(audioContext.destination);
    audioSource.start(0, elapsedAudioTime);

    isPlaying = true;
    if (DEBUG) console.log(`🎵 Audio started at ${elapsedAudioTime} seconds.`);
}

// ⏹️ Stop audio playback
function stopAudio() {
    if (audioSource) {
        audioSource.stop();
        audioSource.disconnect();
        audioSource = null;
    }
    isPlaying = false;
}

// 🎚️ Sync audio with Cesium clock
function syncAudioToClock() {
    if (!userInteracted) return; // Prevent autoplay error before user interacts

    const simulationTime = Cesium.JulianDate.secondsDifference(
        viewer.clock.currentTime,
        viewer.clock.startTime
    ) + audioStartTime;

    if (!viewer.clock.shouldAnimate) {
        stopAudio(); // Pause audio when Cesium clock is paused
    } else {
        playAudioFrom(simulationTime); // Resume from correct position
    }
}

// ✅ Ensure user interaction before starting audio
function enableAudioPlayback() {
    if (!userInteracted) {
        userInteracted = true;

        // Only create AudioContext after user interaction
        if (!audioContext) {
            audioContext = new (window.AudioContext || window.webkitAudioContext)();
        }

        // Start audio sync with Cesium
        syncAudioToClock();

        // Disable or remove the button after click
        audioPlayBtn.disabled = true;
        audioPlayBtn.style.opacity = "1.0"; // Grays out button
        audioPlayBtn.innerText = "Audio Playing..."; // Update text

        if (DEBUG) console.log("🔊 User clicked Play Audio, playback enabled.");
    }
}

// 🖱️ Listen for Play Button Click
audioPlayBtn.addEventListener("click", enableAudioPlayback);

// 🎯 Sync audio on every tick (but only after user interacts)
viewer.clock.onTick.addEventListener(syncAudioToClock);


loadAudio("js/static/LC1_1845-1912.mp3").then(() => {
    if (DEBUG) console.log("🔊 Audio ready to sync with Cesium clock!");
});


// // 🎵 Load audio file (but won't play until user clicks button)
// loadAudio("js/static/LC1_1845-1912.wav").then(() => {
//     if (DEBUG) console.log("🔊 Audio ready to sync with Cesium clock!");
// });


function viewFromPoleTop() {
    viewer.camera.setView({
        destination: Cesium.Cartesian3.fromDegrees(ATCTLon, ATCTLat, ATCTHeight),
        orientation: {
            heading: Cesium.Math.toRadians(160),   // 
            pitch: Cesium.Math.toRadians(0),   // tilt
            roll: 0
        }
    });

    if (DEBUG) console.log("📍 Camera moved to top of the reference pole.");
}


//  Set Camera View

function setDefaultCamera() {
 
    // Move the camera to fit all drones
    viewer.camera.setView({
        destination: Cesium.Cartesian3.fromDegrees(centerLon,centerLat, centerAlt),
        orientation: {
            heading: Cesium.Math.toRadians(0),
            pitch: Cesium.Math.toRadians(-90),
            roll: 0.0
        }
    });

    if (DEBUG) console.log(`✅ Camera adjusted to view all drones: Center (${centerLon}, ${centerLat}), Altitude: ${centerAlt}`);
}


let initialZoomDone = false; // Prevent re-zooming
// ✅ Define Time Bounds Globally
const startTime = Cesium.JulianDate.fromIso8601("2022-07-17T18:45:00Z");
const endTime = Cesium.JulianDate.fromIso8601("2022-07-17T19:10:00Z");


function setCesiumClock() {
    // Use fixed time bounds instead of allTimes array
    const startTime = Cesium.JulianDate.fromIso8601("2022-07-17T18:45:00Z");
    const endTime = Cesium.JulianDate.fromIso8601("2022-07-17T19:10:00Z");

    viewer.clock.startTime   = startTime.clone();
    viewer.clock.stopTime    = endTime.clone();
    viewer.clock.currentTime = startTime.clone();
    
    viewer.clock.clockRange   = Cesium.ClockRange.CLAMPED;
    viewer.clock.multiplier   = 1;
    viewer.clock.shouldAnimate = true;

    if (viewer.timeline) {
        viewer.timeline.zoomTo(startTime, endTime);
    }

    // FOLLOW CAMERA HOOK
    viewer.clock.onTick.addEventListener((clock) => {
        if (isFollowEnabled()) {
            updateFollowCamera(clock, "N97CX");
        }
    });

    // Keep time inside [start, stop] but DO NOT disable animation
    viewer.clock.onTick.addEventListener((clock) => {
        if (Cesium.JulianDate.lessThan(clock.currentTime, viewer.clock.startTime)) {
            clock.currentTime = viewer.clock.startTime.clone();
        }
        if (Cesium.JulianDate.greaterThan(clock.currentTime, viewer.clock.stopTime)) {
            clock.currentTime = viewer.clock.stopTime.clone();
        }
    });

    if (!initialZoomDone) {
        setDefaultCamera();
        initialZoomDone = true;
    }
}



// ===========================================================
//                PLAYBACK SPEED CLAMP MODULE
// ===========================================================

const MAX_SPEED = 30;
const MIN_SPEED = -30;

// Hard clamp + optional snap to 1x if close
function clampPlaybackSpeed() {
    let m = viewer.clock.multiplier;

    // ----- HARD LIMITS -----
    if (m > MAX_SPEED) {
        viewer.clock.multiplier = MAX_SPEED;
        return;
    }
    if (m < MIN_SPEED) {
        viewer.clock.multiplier = MIN_SPEED;
        return;
    }

    // ----- OPTIONAL: SNAP NEAR 1x -----
    const SNAP_RANGE = 0.3;  // snap when between 0.7x and 1.3x

    if (Math.abs(m - 1) < SNAP_RANGE) {
        viewer.clock.multiplier = 1;
    }
}

// Attach to Cesium tick
viewer.clock.onTick.addEventListener(clampPlaybackSpeed);



// 🎚️ Define Magnet Threshold (How Close to Snap to 1x)
const MAGNET_THRESHOLD = 0.5; // Snaps when speed is between 0.7x and 1.3x

// 🔄 Monitor Playback Speed and Snap to 1x if Close
function checkPlaybackSpeed() {
    const currentSpeed = viewer.clock.multiplier;

    // ✅ Snap to 1x if within threshold
    if (currentSpeed > 1 - MAGNET_THRESHOLD && currentSpeed < 1 + MAGNET_THRESHOLD) {
        viewer.clock.multiplier = 1;
        if (DEBUG) console.log("🔄 Snapped playback speed to 1x.");
    }
}

// 🎯 Monitor Playback Speed During Scrubbing and Animation
viewer.clock.onTick.addEventListener(checkPlaybackSpeed);


// // Build Drone Toggle UI - pass feature flag for ghost paths
// setupAircraftPanelUI(
//     viewer,
//     availableDrones,
//     defaultDrones,
//     (droneID) => loadDrone(`${droneID}_xyz.csv`, droneID),   // load
//     (droneID) => {                                            // unload
//         viewer.entities.removeById(droneID);
//         viewer.entities.removeById(`history-${droneID}`);
//         viewer.entities.removeById(`groundline-${droneID}`);
//         viewer.entities.removeById(`fullpath-${droneID}`);   // Also remove full path
//         delete activeDrones[droneID];
//         delete droneHistories[droneID];
//         loadedDrones.delete(droneID);
//     },
//     { 
//         showGhostPaths: FEATURES.ghostPaths,
//         showFullPath: (droneID) => {
//             // Get the drone's full position data and create polyline
//             const drone = activeDrones[droneID];
//             if (!drone || !drone.positions) return;
            
//             viewer.entities.add({
//                 id: `fullpath-${droneID}`,
//                 polyline: {
//                     positions: drone.positions,  // All Cartesian3 positions
//                     width: 2,
//                     material: Cesium.Color.YELLOW.withAlpha(0.7)
//                 }
//             });
//         },
//         hideFullPath: (droneID) => {
//             viewer.entities.removeById(`fullpath-${droneID}`);
//         }
//     }
// );


if (FEATURES.reportingPoints) {
    initReportingPoints(viewer, ATCTLat, ATCTLon);
}
