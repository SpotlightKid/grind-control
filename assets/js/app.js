/**
 * Behringer Grind Synthesizer Web MIDI SysEx Controller
 */

const GRIND_MANUFACTURER_ID = [0x00, 0x20, 0x32];
const GRIND_DEVICE_ID = [0x00, 0x01, 0x50];
const MSG_GET_CONFIG = 0x75;
const MSG_SET_CONFIG = 0x76;
const MSG_RESTORE_FACTORY_SETTING = 0x7D;
const MSG_TIMEOUT = 5000;

const PARAM_TYPES = {
    pitchBend: { type: 0x11, range: [0, 12], name: 'Pitch Bend Range', default: 12 },
    midiClockEnable: { type: 0x17, range: [0, 1], name: 'MIDI Clock Enable' },
    seqAutoPlay: { type: 0x1D, range: [0, 1], name: 'Sequencer Auto Play', default: 1 },
    clockSource: { type: 0x1B, range: [0, 4], name: 'Clock Source' },
    clockType: { type: 0x1A, range: [0, 4], name: 'Clock Type' },
    clockEdge: { type: 0x19, range: [0, 1], name: 'Clock Edge' },
    assignMode: { type: 0x1F, range: [0, 15], name: 'Assign Mode' },
    accentThreshold: { type: 0x1C, range: [0, 127], name: 'Accent Threshold', default: 0x60 },
};

let midiAccess = null;
let midiOutput = null;
let midiOutputId = '';
let uiElements = {};

/**
 * Initialize the application
 */
async function init() {
    // Cache UI elements
    cacheUIElements();

    // Register service worker for offline support
    if ('serviceWorker' in navigator) {
        try {
            await navigator.serviceWorker.register('sw.js');
        } catch (error) {
            console.warn('Service Worker registration failed:', error);
        }
    }

    // Request MIDI access
    try {
        midiAccess = await navigator.requestMIDIAccess({ sysex: true });
        populateMIDIDevices();
        midiAccess.addEventListener('statechange', populateMIDIDevices);
    } catch (error) {
        showStatus('Web MIDI not available. Please use a browser with Web MIDI support.', 'danger');
        console.error('MIDI access failed:', error);
    }

    // Set default values
    setConfigDefaults();

    // Setup event listeners
    setupEventListeners();
}

/**
 * Cache frequently accessed UI elements
 */
function cacheUIElements() {
    uiElements = {
        midiDevice: document.getElementById('midi-device'),
        getSettingsBtn: document.getElementById('get-settings-btn'),
        sendSettingsBtn: document.getElementById('send-settings-btn'),
        restoreFactoryBtn: document.getElementById('restore-factory-btn'),
        deviceStatus: document.getElementById('device-status'),
        pitchBend: document.getElementById('pitch-bend'),
        pitchBendValue: document.getElementById('pitch-bend-value'),
        midiClockEnable: document.getElementById('midi-clock-enable'),
        seqAutoPlay: document.getElementById('seq-auto-play'),
        clockSource: document.getElementById('clock-source'),
        clockType: document.getElementById('clock-type'),
        clockEdgeFalling: document.getElementById('clock-edge-falling'),
        clockEdgeRising: document.getElementById('clock-edge-rising'),
        assignMode: document.getElementById('assign-mode'),
        accentDisabled: document.getElementById('accent-disabled'),
        accentThreshold: document.getElementById('accent-threshold'),
        accentThresholdValue: document.getElementById('accent-threshold-value'),
        accentThresholdContainer: document.getElementById('accent-threshold-container'),
        accentThresholdLabel: document.getElementById('accent-threshold-label'),
    };
}

/**
 * Populate MIDI output device selector
 */
function populateMIDIDevices(event) {
    if (!midiAccess) return;

    console.log("Updating MIDI output device list...");
    const currentValue = uiElements.midiDevice.value;

    // Clear existing options except the first one
    while (uiElements.midiDevice.options.length > 1) {
        uiElements.midiDevice.remove(1);
    }

    if (!midiAccess) return;

    midiAccess.outputs.forEach((output, oid, map) => {
        const option = document.createElement('option');
        option.value = oid;
        option.textContent = output.name;
        uiElements.midiDevice.appendChild(option);
        // Restore previously selected device, if still available
        if (currentValue && oid == currentValue) {
            uiElements.midiDevice.value = currentValue;
        }
    });

    setupMIDIInput();
    updateDeviceStatus();
}

/**
 * Update device status display
 */
function updateDeviceStatus() {
    const selected = uiElements.midiDevice.value;
    window.localStorage?.setItem("midiOutputId", selected);

    if (selected && midiAccess) {
        const output = midiAccess.outputs.get(selected);
        if (output) {
            uiElements.deviceStatus.setAttribute('uk-icon', "check");
            uiElements.deviceStatus.setAttribute('uk-tooltip', "Connected");
        }
        else {
            uiElements.deviceStatus.setAttribute('uk-icon', "ban");
            uiElements.deviceStatus.setAttribute('uk-tooltip', "Disconnected");
        }
    } else {
        uiElements.deviceStatus.removeAttribute('uk-icon');
        uiElements.deviceStatus.removeAttribute('uk-tooltip');
    }
}


/**
 * Set all configuration settings to their default values
 */
function setConfigDefaults() {
    let data = [];

    for (name in PARAM_TYPES) {
        let param = PARAM_TYPES[name];
        data.push(typeof param.default == "undefined" ? 0 : param.default);

        if (name == "pitchBend") {
            data.push(0);
        }
    }

    parseConfigData(data);
}

/**
 * Setup event listeners for UI controls
 */
function setupEventListeners() {
    // MIDI device selection
    uiElements.midiDevice.addEventListener('change', updateDeviceStatus);

    // Get settings button
    uiElements.getSettingsBtn.addEventListener('click', getSettings);

    // Send settings button
    uiElements.sendSettingsBtn.addEventListener('click', sendSettings);

    // Restory factory settings button
    uiElements.restoreFactoryBtn.addEventListener('click', restoreFactorySettings);

    // Pitch bend slider
    uiElements.pitchBend.addEventListener('change', (e) => {
        uiElements.pitchBendValue.textContent = e.target.value;
        sendSysEx(PARAM_TYPES.pitchBend, [parseInt(e.target.value), 0]);
    });

    uiElements.pitchBend.addEventListener('input', (e) => {
        uiElements.pitchBendValue.textContent = e.target.value;
    });

    // MIDI clock enable
    uiElements.midiClockEnable.addEventListener('change', (e) => {
        sendSysEx(PARAM_TYPES.midiClockEnable, e.target.checked ? 1 : 0);
    });

    // Sequencer auto play
    uiElements.seqAutoPlay.addEventListener('change', (e) => {
        sendSysEx(PARAM_TYPES.seqAutoPlay, e.target.checked ? 1 : 0);
    });

    // Clock source
    uiElements.clockSource.addEventListener('change', (e) => {
        sendSysEx(PARAM_TYPES.clockSource, parseInt(e.target.value));
    });

    // Clock type
    uiElements.clockType.addEventListener('change', (e) => {
        sendSysEx(PARAM_TYPES.clockType, parseInt(e.target.value));
    });

    // Clock edge
    uiElements.clockEdgeFalling.addEventListener('change', (e) => {
        if (e.target.checked) sendSysEx(PARAM_TYPES.clockEdge, 0);
    });

    uiElements.clockEdgeRising.addEventListener('change', (e) => {
        if (e.target.checked) sendSysEx(PARAM_TYPES.clockEdge, 1);
    });

    // Assign mode
    uiElements.assignMode.addEventListener('change', (e) => {
        sendSysEx(PARAM_TYPES.assignMode, parseInt(e.target.value));
    });

    // Accent threshold disabled
    uiElements.accentDisabled.addEventListener('change', (e) => {
        assignThresholdDisable(e.target.checked);
        sendSysEx(PARAM_TYPES.accentThreshold, e.target.checked ? 0x7F : parseInt(uiElements.accentThreshold.value));
    });

    // Accent threshold slider
    uiElements.accentThreshold.addEventListener('change', (e) => {
        uiElements.accentThresholdValue.textContent = e.target.value;
        sendSysEx(PARAM_TYPES.accentThreshold, parseInt(e.target.value));
    });

    uiElements.accentThreshold.addEventListener('input', (e) => {
        uiElements.accentThresholdValue.textContent = e.target.value;
    });

    let midiSettingsC =  document.getElementById('midi-settings-container');

    if (midiSettingsC) {
        // Force MIDI device re-enumeration when MIDI settings panel is opened
        // to work-around missing supprt for 'statechange' event of MIDIAccess
        // object in Firefox.
        // See: https://developer.mozilla.org/en-US/docs/Web/API/MIDIAccess/statechange_event
        midiSettingsC.addEventListener("shown", populateMIDIDevices);
    }
}


function assignThresholdDisable(flag) {
    if (flag) {
        uiElements.accentThreshold.setAttribute("disabled", "");
        uiElements.accentThresholdLabel.classList.add("uk-text-muted");
    }
    else {
        uiElements.accentThreshold.removeAttribute("disabled");
        uiElements.accentThresholdLabel.classList.remove("uk-text-muted");
    }
}

/**
 * Send a SysEx message to the device
 */
function sendSysEx(paramType, data) {
    if (!midiOutput) {
        midiOutput = midiAccess?.outputs.get(uiElements.midiDevice.value);
    }

    if (!midiOutput) {
        showStatus('No MIDI device selected', 'warning');
        return;
    }

    if (typeof data === "number") {
        data = [data & 0x1F];
    }
    else {
        data = data.map((x) => x & 0x1F);
    }

    try {
        // Messages without subtype
        let message = [
            0xF0,
            ...GRIND_MANUFACTURER_ID,
            ...GRIND_DEVICE_ID,
            paramType.type,
            ...data,
            0xF7,
        ];

        midiOutput.send(message);
        console.log(`Sent ${paramType.name}:`, message);
    } catch (error) {
        showStatus(`Failed to send MIDI: ${error.message}`, 'danger');
        console.error('MIDI send error:', error);
    }
}

/**
 * Get current settings from the device
 */
function getSettings() {
    if (!midiOutput) {
        midiOutput = midiAccess?.outputs.get(uiElements.midiDevice.value);
    }

    if (!midiOutput) {
        showStatus('No MIDI device selected.', 'warning');
        return;
    }

    try {
        // Send get configuration request
        const message = [0xF0, ...GRIND_MANUFACTURER_ID, ...GRIND_DEVICE_ID, MSG_GET_CONFIG, 0xF7];
        midiOutput.send(message);
        console.log('Sent get configuration request:', message);
        showStatus('Waiting for settings from device...', 'primary');
    } catch (error) {
        showStatus(`Failed to get settings: ${error.message}`, 'danger');
        console.error('Error getting settings:', error);
    }
}

/**
 * Send all settings to the device
 */
function sendSettings() {
    if (!midiOutput) {
        midiOutput = midiAccess?.outputs.get(uiElements.midiDevice.value);
    }

    if (!midiOutput) {
        showStatus('No MIDI device selected.', 'warning');
        return;
    }

    let data = [
        parseInt(uiElements.pitchBend.value),
        0,
        uiElements.midiClockEnable.checked ? 1 : 0,
        uiElements.seqAutoPlay.checked ? 1 : 0,
        parseInt(uiElements.clockSource.value),
        parseInt(uiElements.clockType.value),
        uiElements.clockEdgeFalling.checked ? 0 : 1,
        parseInt(uiElements.assignMode.value),
        uiElements.accentDisabled.checked ? 0x7F : parseInt(uiElements.accentThreshold.value)
    ];

    try {
        // Send Set Configuration Parameters message
        const message = [0xF0, ...GRIND_MANUFACTURER_ID, ...GRIND_DEVICE_ID, MSG_SET_CONFIG, ...data, 0xF7];
        midiOutput.send(message);
        console.log('Sending all configuration settings:', message);
        showStatus('Sent all settings to MIDI device.', 'success');
    } catch (error) {
        showStatus(`Failed to send settings: ${error.message}`, 'danger');
        console.error('Error sending settings:', error);
    }
}

/**
 * Send Restore Factory Setting message
 */
function restoreFactorySettings() {
    if (!midiOutput) {
        midiOutput = midiAccess?.outputs.get(uiElements.midiDevice.value);
    }

    if (!midiOutput) {
        showStatus('No MIDI device selected.', 'warning');
        return;
    }

    UIkit.modal.confirm('<span class="uk-text-warning">Restore Grind factory settings?</span>').then(function() {
        try {
            // Send Restore Factory Setting message
            const message = [0xF0, ...GRIND_MANUFACTURER_ID, ...GRIND_DEVICE_ID, MSG_RESTORE_FACTORY_SETTING, 0xF7];
            midiOutput.send(message);
            console.log('Sent restore factory settings:', message);
            showStatus('Sent restore factory settings message to MIDI device.', 'success');
        } catch (error) {
            showStatus(`Failed to send message: ${error.message}`, 'danger');
            console.error('Error sending message:', error);
        }

        getSettings();
    }, function () {
        console.log('Restore factory settings action cancelled.')
    });
}

/**
 * Parse and display configuration data from device
 */
function parseConfigData(data) {
    // data should contain 9 bytes in order:
    // 0: pitch bend (0-12)
    // 1: <always zero>
    // 2: midi clock enable (0/1)
    // 3: seq auto play (0/1)
    // 4: clock source (0-4)
    // 5: clock type (0-4)
    // 6: clock edge (0-1)
    // 7: assign mode (0-15)
    // 8: accent threshold (0-127)

    if (data.length < 9) {
        throw new Error("Incomplete configuration data received");
    }

    uiElements.pitchBend.value = data[0];
    uiElements.pitchBendValue.textContent = data[0];
    uiElements.midiClockEnable.checked = data[2] !== 0;
    uiElements.seqAutoPlay.checked = data[3] !== 0;
    uiElements.clockSource.value = data[4];
    uiElements.clockType.value = data[5];
    const clockEdge = data[6];
    uiElements.clockEdgeFalling.checked = clockEdge === 0;
    uiElements.clockEdgeRising.checked = clockEdge === 1;
    uiElements.assignMode.value = data[7];
    const accentValue = data[8];
    uiElements.accentDisabled.checked = accentValue === 0x7F;
    assignThresholdDisable(accentValue === 0x7F);
    uiElements.accentThreshold.value = accentValue === 0x7F ? 96 : accentValue;
    uiElements.accentThresholdValue.textContent = accentValue === 0x7F ? "-" : accentValue;
}

/**
 * Show a status message
 */
function showStatus(message, type = 'primary') {
    UIkit.notification(
        message,
        {
            status: type,
            timeout: type == "success" ? MSG_TIMEOUT : 0
        }
    );
}

// Request MIDI input access to receive device responses
function setupMIDIInput() {
    if (midiAccess) {
        const inputs = Array.from(midiAccess.inputs.values());
        inputs.forEach((input) => {
            input.addEventListener('midimessage', handleMIDIMessage);
        });
    }
}

/**
 * Handle incoming MIDI messages
 */
function handleMIDIMessage(event) {
    const data = event.data;

    // Check for SysEx message
    if (data[0] !== 0xF0) return;

    // Check for our manufacturer and device ID
    if (data.length < 8) return;
    if (data[1] !== GRIND_MANUFACTURER_ID[0] ||
        data[2] !== GRIND_MANUFACTURER_ID[1] ||
        data[3] !== GRIND_MANUFACTURER_ID[2]) return;
    if (data[4] !== GRIND_DEVICE_ID[0] ||
        data[5] !== GRIND_DEVICE_ID[1] ||
        data[6] !== GRIND_DEVICE_ID[2]) return;

    console.log('Received SysEx message:', data);

    // Check message type
    if (data[7] === MSG_SET_CONFIG) {
        // Extract configuration data (skip F0, IDs, message type, and F7)
        const configData = Array.from(data.slice(8, -1));
        try {
            parseConfigData(configData);
            showStatus('Settings loaded from device', 'success');
        }
        catch (error) {
            showStatus(`Failed to load settings from device: ${error.message}` , 'danger');
        }
    }
}

// Initialize the app when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}

