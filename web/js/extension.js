import { app } from "../../scripts/app.js";


const NODE_NAME = "ZZPromptList";
const DATA_WIDGET_NAME = "zz_prompt_data";


// ============================================================
// Row ID
//
// rowId is the REAL identity of a row.
//
// Display index may change:
//     Prompt 1
//     Prompt 2
//     Prompt 3
//
// But rowId never changes during the lifetime of the row.
// ============================================================

let nextRowId = 1;


function createRowId() {

    const id = `zz_row_${nextRowId}`;

    nextRowId += 1;

    return id;
}


// ============================================================
// Get hidden JSON widget
// ============================================================

function getDataWidget(node) {

    return node.widgets?.find(
        widget =>
            widget.name === DATA_WIDGET_NAME
    );
}


// ============================================================
// Mark a frontend-only widget
//
// Two different serialization systems exist:
//
// widget.serialize = false
//     -> do NOT save into workflow widgets_values
//
// widget.options.serialize = false
//     -> do NOT send to backend API prompt
//
// We want dynamic UI widgets to be completely frontend-only.
// ============================================================

function markFrontendOnly(widget) {

    if (!widget) {
        return;
    }


    widget.serialize = false;


    widget.options =
        widget.options || {};


    widget.options.serialize = false;
}


// ============================================================
// Get prompt rows
//
// IMPORTANT:
//
// Only TEXT widgets represent rows.
//
// Previously this function selected all three widgets:
//
//     enabled
//     text
//     delete
//
// That caused:
//
//     row count × 3
//
// and also caused boolean true to be interpreted as prompt text.
//
// This is the critical fix.
// ============================================================

function getPromptRows(node) {

    const rows = [];


    const textWidgets =
        node.widgets?.filter(
            widget =>
                widget.zzPromptRowId &&
                widget.zzPromptWidgetType === "text"
        ) || [];


    for (const textWidget of textWidgets) {

        const rowId =
            textWidget.zzPromptRowId;


        const enabledWidget =
            node.widgets.find(
                widget =>
                    widget.zzPromptRowId === rowId &&
                    widget.zzPromptWidgetType === "enabled"
            );


        const deleteWidget =
            node.widgets.find(
                widget =>
                    widget.zzPromptRowId === rowId &&
                    widget.zzPromptWidgetType === "delete"
            );


        rows.push({

            rowId,

            textWidget,

            enabledWidget,

            deleteWidget,

            index:
                textWidget.zzPromptIndex || 0,

        });
    }


    rows.sort(
        (a, b) =>
            a.index - b.index
    );


    return rows;
}


// ============================================================
// Read current prompt rows
// ============================================================

function readPromptData(node) {

    const rows =
        getPromptRows(node);


    return rows.map(row => {

        return {

            enabled:
                row.enabledWidget
                    ? Boolean(
                        row.enabledWidget.value
                    )
                    : true,

            text:
                row.textWidget?.value ?? "",

        };

    });
}


// ============================================================
// Sync frontend rows -> hidden JSON
// ============================================================

function syncPromptData(node) {

    const dataWidget =
        getDataWidget(node);


    if (!dataWidget) {
        return;
    }


    const data =
        readPromptData(node);


    const json =
        JSON.stringify(data);


    dataWidget.value =
        json;


    // Tell ComfyUI that the actual backend input changed.

    if (
        typeof dataWidget.callback ===
        "function"
    ) {

        dataWidget.callback(
            dataWidget.value
        );
    }


    node.setDirtyCanvas(
        true,
        true
    );
}


// ============================================================
// Remove widget from node
// ============================================================

function removeWidget(
    node,
    widget
) {

    if (!widget) {
        return;
    }


    const index =
        node.widgets.indexOf(widget);


    if (index !== -1) {

        node.widgets.splice(
            index,
            1
        );
    }
}


// ============================================================
// Delete one prompt row
// ============================================================

function removePromptRow(
    node,
    rowId
) {

    const rows =
        getPromptRows(node);


    const row =
        rows.find(
            item =>
                item.rowId === rowId
        );


    if (!row) {

        console.warn(
            "[ComfyUI-ZZ] Row not found:",
            rowId
        );

        return;
    }


    // Remove all widgets belonging
    // to this exact row.

    removeWidget(
        node,
        row.enabledWidget
    );


    removeWidget(
        node,
        row.textWidget
    );


    removeWidget(
        node,
        row.deleteWidget
    );


    // Re-number display labels.

    renumberPrompts(node);


    // Rebuild hidden JSON.

    syncPromptData(node);


    node.setDirtyCanvas(
        true,
        true
    );
}


// ============================================================
// Renumber visible prompt labels
//
// IMPORTANT:
//
// This only changes DISPLAY information.
//
// rowId stays unchanged.
// ============================================================

function renumberPrompts(node) {

    const rows =
        getPromptRows(node);


    rows.forEach(
        (row, position) => {

            const newIndex =
                position + 1;


            // ------------------------------------------------
            // Save display index
            // ------------------------------------------------

            if (row.textWidget) {

                row.textWidget.zzPromptIndex =
                    newIndex;

                row.textWidget.label =
                    `Prompt ${newIndex}`;
            }


            if (row.enabledWidget) {

                row.enabledWidget.zzPromptIndex =
                    newIndex;

                row.enabledWidget.label =
                    `Enable ${newIndex}`;
            }


            if (row.deleteWidget) {

                row.deleteWidget.zzPromptIndex =
                    newIndex;

                row.deleteWidget.label =
                    "Delete";
            }

        }
    );
}


// ============================================================
// Create one prompt row
// ============================================================

function createPromptRow(
    node,
    text = "",
    enabled = true
) {

    // IMPORTANT:
    //
    // getPromptRows() now counts ONLY text widgets.
    //
    // Therefore this is the real row count.

    const index =
        getPromptRows(node).length + 1;


    const rowId =
        createRowId();


    // ========================================================
    // Enable
    // ========================================================

    const enabledWidget =
        node.addWidget(
            "toggle",
            `zz_prompt_enabled_${rowId}`,
            Boolean(enabled),
            () => {

                syncPromptData(node);

            }
        );


    enabledWidget.label =
        `Enable ${index}`;


    enabledWidget.zzPromptIndex =
        index;


    enabledWidget.zzPromptRowId =
        rowId;


    enabledWidget.zzPromptWidgetType =
        "enabled";


    // Frontend only.

    markFrontendOnly(
        enabledWidget
    );


    // ========================================================
    // Prompt textarea
    // ========================================================

    const textWidget =
        node.addWidget(
            "textarea",
            `zz_prompt_text_${rowId}`,
            text,
            () => {

                syncPromptData(node);

            }
        );


    textWidget.label =
        `Prompt ${index}`;


    textWidget.zzPromptIndex =
        index;


    textWidget.zzPromptRowId =
        rowId;


    textWidget.zzPromptWidgetType =
        "text";


    // Frontend only.

    markFrontendOnly(
        textWidget
    );


    // ========================================================
    // Delete
    // ========================================================

    const deleteWidget =
        node.addWidget(
            "button",
            `zz_prompt_delete_${rowId}`,
            null,
            () => {

                removePromptRow(
                    node,
                    rowId
                );

            }
        );


    deleteWidget.label =
        "Delete";


    deleteWidget.zzPromptIndex =
        index;


    deleteWidget.zzPromptRowId =
        rowId;


    deleteWidget.zzPromptWidgetType =
        "delete";


    // Frontend only.

    markFrontendOnly(
        deleteWidget
    );


    return {

        rowId,

        enabledWidget,

        textWidget,

        deleteWidget,

    };
}


// ============================================================
// Add prompt
// ============================================================

function addPrompt(
    node,
    text = "",
    enabled = true
) {

    console.log(
        "[ComfyUI-ZZ] Adding prompt row"
    );


    createPromptRow(
        node,
        text,
        enabled
    );


    renumberPrompts(node);


    syncPromptData(node);


    console.log(
        "[ComfyUI-ZZ] Current prompt data:",
        readPromptData(node)
    );


    node.setDirtyCanvas(
        true,
        true
    );
}


// ============================================================
// Remove all dynamic widgets
// ============================================================

function clearDynamicRows(node) {

    const widgets =
        node.widgets.filter(
            widget =>
                widget.zzPromptRowId
        );


    for (const widget of widgets) {

        removeWidget(
            node,
            widget
        );
    }
}


// ============================================================
// Load JSON -> dynamic rows
// ============================================================

function loadPromptData(node) {

    const dataWidget =
        getDataWidget(node);


    if (!dataWidget) {
        return;
    }


    let data = [];


    try {

        data =
            JSON.parse(
                dataWidget.value || "[]"
            );

    } catch (error) {

        console.warn(
            "[ComfyUI-ZZ] Invalid prompt data:",
            error
        );

        data = [];
    }


    if (!Array.isArray(data)) {

        data = [];

    }


    clearDynamicRows(node);


    // ========================================================
    // Empty data
    // ========================================================

    if (data.length === 0) {

        createPromptRow(
            node,
            "",
            true
        );


        renumberPrompts(node);


        syncPromptData(node);


        return;
    }


    // ========================================================
    // Restore rows
    // ========================================================

    for (const item of data) {

        if (
            !item ||
            typeof item !== "object"
        ) {

            continue;

        }


        createPromptRow(
            node,
            item.text ?? "",
            item.enabled !== false
        );
    }


    // Make sure there is at least one row.

    if (
        getPromptRows(node).length === 0
    ) {

        createPromptRow(
            node,
            "",
            true
        );
    }


    renumberPrompts(node);


    node.setDirtyCanvas(
        true,
        true
    );
}


// ============================================================
// Hide hidden JSON widget
// ============================================================

function hideDataWidget(node) {

    const dataWidget =
        getDataWidget(node);


    if (!dataWidget) {
        return;
    }


    dataWidget.hidden =
        true;


    dataWidget.options =
        dataWidget.options || {};


    dataWidget.options.hidden =
        true;


    dataWidget.computeSize =
        () => [0, 0];
}


// ============================================================
// Setup node
// ============================================================

function setupNode(node) {

    if (node.zzPromptListInitialized) {

        return;

    }


    node.zzPromptListInitialized =
        true;


    const dataWidget =
        getDataWidget(node);


    if (!dataWidget) {

        console.error(
            "[ComfyUI-ZZ] Missing zz_prompt_data"
        );

        return;

    }


    // The JSON widget IS the real backend input.

    dataWidget.options =
        dataWidget.options || {};


    dataWidget.options.serialize =
        true;


    dataWidget.serialize =
        true;


    hideDataWidget(node);


    // ========================================================
    // Add Prompt button
    // ========================================================

    const addButton =
        node.addWidget(
            "button",
            "Add Prompt",
            null,
            () => {

                addPrompt(node);

            }
        );


    // Add Prompt is frontend-only.

    markFrontendOnly(
        addButton
    );

    // ========================================================
    // Node size
    // ========================================================

    node.setSize([

        Math.max(
            node.size[0],
            420
        ),

        Math.max(
            node.size[1],
            360
        ),

    ]);


    node.setDirtyCanvas(
        true,
        true
    );
}


// ============================================================
// ComfyUI Extension
// ============================================================

app.registerExtension({

    name: "ComfyUI-ZZ",


    async setup() {

        console.log(
            "[ComfyUI-ZZ] Frontend extension loaded"
        );

    },


    async nodeCreated(node) {

        if (
            node.comfyClass !== NODE_NAME
        ) {

            return;

        }


        console.log(
            "[ComfyUI-ZZ] ZZ Prompt List created",
            node
        );


        setupNode(node);

        // New node:
        // create the default prompt row.

        loadPromptData(node);

    },


    // ========================================================
    // Workflow reload
    //
    // nodeCreated() happens before the saved widget values
    // are fully restored.
    //
    // loadedGraphNode() happens after the node has been
    // configured from the saved workflow.
    //
    // Therefore we rebuild the dynamic prompt UI here.
    // ========================================================

    async loadedGraphNode(node) {

        if (
            node.comfyClass !== NODE_NAME
        ) {

            return;

        }


        console.log(
            "[ComfyUI-ZZ] ZZ Prompt List loaded from workflow",
            node
        );


        // Make sure the basic node setup exists.

        setupNode(node);


        // The workflow's saved value has now been restored.
        //
        // Rebuild the dynamic prompt rows from it.

        loadPromptData(node);


        node.setDirtyCanvas(
            true,
            true
        );

    },

});


// ============================================================
// ZZ Switch Pair
//
// Dynamic INT input pairs are named value_a_N / value_b_N.
// The hidden selected_group widget persists the selected group.
// ============================================================

const SWITCH_PAIR_NODE_NAME = "ZZSwitchPair";
const SWITCH_PAIR_MIN_GROUPS = 2;

function switchPairInputName(kind, group) {
    return "value_" + kind + "_" + group;
}

function switchPairGetInput(node, name) {
    return node.inputs?.find(input => input.name === name);
}

function switchPairGroupCount(node) {
    let highest = 0;
    for (const input of node.inputs || []) {
        const match = /^(?:value_a|value_b)_(\d+)$/.exec(input.name || "");
        if (match) {
            highest = Math.max(highest, Number(match[1]));
        }
    }
    return highest;
}

function switchPairInputConnected(node, name) {
    const input = switchPairGetInput(node, name);
    return Boolean(input && input.link != null);
}

function switchPairSelectedWidget(node) {
    return node.widgets?.find(widget => widget.name === "selected_group");
}

function switchPairSelectedGroup(node) {
    const widget = switchPairSelectedWidget(node);
    const value = Number(widget?.value ?? 1);
    return Number.isFinite(value) ? Math.max(1, Math.floor(value)) : 1;
}

function switchPairSetSelectedGroup(node, group) {
    const widget = switchPairSelectedWidget(node);
    if (!widget) {
        return;
    }

    const count = Math.max(SWITCH_PAIR_MIN_GROUPS, switchPairGroupCount(node));
    widget.value = Math.max(1, Math.min(count, Number(group) || 1));

    if (typeof widget.callback === "function") {
        widget.callback(widget.value);
    }

    node.zzSwitchPairLastOutput = null;
    switchPairUpdateGroupButtonLabels(node);
    switchPairUpdateResultWidgets(node);
    node.setDirtyCanvas(true, true);
}

function switchPairMarkFrontendOnly(widget) {
    if (!widget) {
        return;
    }
    widget.serialize = false;
    widget.options = widget.options || {};
    widget.options.serialize = false;
}

function switchPairEnsureDomWidget(node) {
    if (node.zzSwitchPairDomRoot) return node.zzSwitchPairDomRoot;

    const root = document.createElement("div");
    root.className = "zz-switch-pair-controls";
    root.style.cssText = "display:flex;flex-direction:column;gap:8px;width:100%;box-sizing:border-box;padding:6px 2px;color:var(--input-text, var(--fg-color, #ddd));font-size:12px;";

    const groupList = document.createElement("div");
    groupList.style.cssText = "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px;width:100%;";

    const resultPanel = document.createElement("div");
    resultPanel.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;padding:7px;border:1px solid var(--border-color, #555);border-radius:5px;background:var(--comfy-input-bg, rgba(0,0,0,.12));";
    const status = document.createElement("div");
    status.style.cssText = "grid-column:1 / -1;opacity:.75";
    status.textContent = "Waiting for execution";
    const valueA = document.createElement("div");
    const valueB = document.createElement("div");
    valueA.textContent = "Output A: —";
    valueB.textContent = "Output B: —";
    resultPanel.append(status, valueA, valueB);
    root.append(groupList, resultPanel);

    const widget = node.addDOMWidget("zz_switch_pair_controls", "div", root, {
        hideOnZoom: false,
        getMinHeight: () => root.scrollHeight,
        getMaxHeight: () => root.scrollHeight,
    });
    if (widget) {
        widget.serialize = false;
        widget.options = widget.options || {};
        widget.options.serialize = false;
    }

    node.zzSwitchPairDomRoot = root;
    node.zzSwitchPairGroupList = groupList;
    node.zzSwitchPairResultElements = { status, valueA, valueB };
    node.zzSwitchPairDomWidget = widget || null;
    return root;
}

function switchPairUpdateGroupButtonLabels(node) {
    switchPairEnsureDomWidget(node);
    const selected = switchPairSelectedGroup(node);
    const count = Math.max(SWITCH_PAIR_MIN_GROUPS, switchPairGroupCount(node));

    if (node.zzSwitchPairRenderedGroupCount !== count) {
        node.zzSwitchPairGroupList.replaceChildren();
        node.zzSwitchPairGroupButtons = [];
        for (let group = 1; group <= count; group += 1) {
            const button = document.createElement("button");
            button.type = "button";
            button.style.cssText = "display:block;width:100%;height:28px;min-width:0;max-width:100%;padding:0 8px;box-sizing:border-box;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:26px;border:1px solid var(--border-color, #666);border-radius:4px;background:var(--comfy-input-bg, rgba(0,0,0,.18));color:inherit;cursor:pointer;font:inherit;text-align:center;";
            button.addEventListener("click", event => {
                event.preventDefault();
                event.stopPropagation();
                switchPairSetSelectedGroup(node, group);
            });
            node.zzSwitchPairGroupList.appendChild(button);
            node.zzSwitchPairGroupButtons.push({ group, element: button });
        }
        node.zzSwitchPairRenderedGroupCount = count;
    }

    for (const item of node.zzSwitchPairGroupButtons || []) {
        const isSelected = item.group === selected;
        item.element.textContent = isSelected ? "✓ Group " + item.group + " · Selected" : "Select Group " + item.group;
        item.element.setAttribute("aria-pressed", String(isSelected));
        item.element.style.borderColor = isSelected ? "var(--descrip-text, #8aa)" : "var(--border-color, #666)";
        item.element.style.background = isSelected ? "var(--comfy-menu-bg, rgba(90,130,150,.28))" : "var(--comfy-input-bg, rgba(0,0,0,.18))";
    }

}

function switchPairUpdateResultWidgets(node) {
    const elements = node.zzSwitchPairResultElements;
    if (!elements) return;
    const result = node.zzSwitchPairLastOutput;
    elements.status.textContent = result ? "Executed" : "Waiting for execution";
    elements.valueA.textContent = "Output A: " + (result ? String(result[0]) : "—");
    elements.valueB.textContent = "Output B: " + (result ? String(result[1]) : "—");
}

function switchPairCreateUiWidgets(node) {
    switchPairEnsureDomWidget(node);
    switchPairUpdateGroupButtonLabels(node);
    switchPairUpdateResultWidgets(node);
}
function switchPairHideSelectionWidget(node) {
    const widget = switchPairSelectedWidget(node);
    if (!widget) {
        return;
    }

    widget.hidden = true;
    widget.options = widget.options || {};
    widget.options.hidden = true;
    widget.computeSize = () => [0, 0];
}

function switchPairSetInputLabels(node) {
    for (const input of node.inputs || []) {
        const match = /^(value_[ab])_(\d+)$/.exec(input.name || "");
        if (!match) {
            continue;
        }

        const group = Number(match[2]);
        const valueName = match[1] === "value_a" ? "Value A" : "Value B";
        input.label = "Group " + group + " · " + valueName;
    }
}

function switchPairAddGroup(node, group) {
    for (const kind of ["a", "b"]) {
        const name = switchPairInputName(kind, group);
        if (!switchPairGetInput(node, name)) {
            node.addInput(name, "INT");
        }
    }
    switchPairSetInputLabels(node);
}

function switchPairDeduplicateInputs(node) {
    const indicesByName = new Map();

    for (let index = 0; index < (node.inputs || []).length; index += 1) {
        const name = node.inputs[index]?.name;
        if (!/^(?:value_a|value_b)_\\d+$/.test(name || "")) continue;
        if (!indicesByName.has(name)) indicesByName.set(name, []);
        indicesByName.get(name).push(index);
    }

    const removeIndices = [];
    for (const [name, indices] of indicesByName.entries()) {
        if (indices.length < 2) continue;

        // Prefer the copy that currently owns the connection.
        const connected = indices.filter(index => node.inputs[index]?.link != null);
        const keepIndex = connected.length ? connected[0] : indices[0];

        if (connected.length > 1) {
            console.warn("[ComfyUI-ZZ] Duplicate Switch Pair sockets are both connected:", name);
        }

        for (const index of indices) {
            if (index !== keepIndex) removeIndices.push(index);
        }
    }

    // Remove from the end so earlier slot indices remain stable.
    removeIndices.sort((a, b) => b - a);
    for (const index of removeIndices) {
        node.removeInput(index);
    }
}

function switchPairSyncInputs(node) {
    if (node.zzSwitchPairSyncing) {
        return;
    }

    node.zzSwitchPairSyncing = true;
    try {
        // V1 dynamic inputs are stable across workflow load; remove any
        // duplicate sockets left by workflows created with earlier builds.
        switchPairDeduplicateInputs(node);
        const existingCount = switchPairGroupCount(node);
        const scanCount = Math.max(SWITCH_PAIR_MIN_GROUPS, existingCount);
        let highestConnected = 0;

        for (let group = 1; group <= scanCount; group += 1) {
            const connected =
                switchPairInputConnected(node, switchPairInputName("a", group)) ||
                switchPairInputConnected(node, switchPairInputName("b", group));

            if (connected) {
                highestConnected = group;
            }
        }

        // Keep exactly one empty pair after the last connected pair,
        // with two pairs present at minimum.
        const desiredCount = Math.max(
            SWITCH_PAIR_MIN_GROUPS,
            highestConnected + 1
        );

        // Create any missing sockets, including the initial two groups.
        for (let group = 1; group <= desiredCount; group += 1) {
            switchPairAddGroup(node, group);
        }

        let count = existingCount;

        if (count > desiredCount) {
            for (let index = node.inputs.length - 1; index >= 0; index -= 1) {
                const input = node.inputs[index];
                const match = /^(?:value_a|value_b)_(\d+)$/.exec(input.name || "");
                if (match && Number(match[1]) > desiredCount) {
                    node.removeInput(index);
                }
            }
        }

        count = Math.max(SWITCH_PAIR_MIN_GROUPS, switchPairGroupCount(node));
        switchPairSetInputLabels(node);

        const selectedWidget = switchPairSelectedWidget(node);
        if (selectedWidget) {
            const selected = switchPairSelectedGroup(node);
            if (selected > count) {
                selectedWidget.value = count;
                if (typeof selectedWidget.callback === "function") {
                    selectedWidget.callback(count);
                }
            }
        }

        if (node.zzSwitchPairLastGroupCount !== count) {
            node.zzSwitchPairLastGroupCount = count;
            node.zzSwitchPairLastOutput = null;
            switchPairCreateUiWidgets(node);
        } else {
            switchPairUpdateGroupButtonLabels(node);
        }

        const computed = node.computeSize();
        node.setSize([
            Math.max(node.size?.[0] || 0, 260),
            Math.max(computed?.[1] || 0, 180),
        ]);
        node.setDirtyCanvas(true, true);
    } finally {
        node.zzSwitchPairSyncing = false;
    }
}

function switchPairSetupNode(node) {
    if (node.zzSwitchPairSetupComplete) {
        switchPairHideSelectionWidget(node);
        switchPairSyncInputs(node);
        return;
    }

    node.zzSwitchPairSetupComplete = true;
    node.zzSwitchPairLastOutput = null;
    switchPairHideSelectionWidget(node);

    const previousConnectionsChange = node.onConnectionsChange;
    node.onConnectionsChange = function(type, slot, connected, linkInfo, output) {
        if (typeof previousConnectionsChange === "function") {
            previousConnectionsChange.call(this, type, slot, connected, linkInfo, output);
        }

        // LiteGraph.INPUT is 1. Only input connections affect auto-growth.
        if (type === 1) {
            setTimeout(() => switchPairSyncInputs(this), 0);
        }
    };

    const previousOnExecuted = node.onExecuted;
    node.onExecuted = function(message) {
        if (typeof previousOnExecuted === "function") {
            previousOnExecuted.call(this, message);
        }

        const payload =
            message?.zz_switch_pair ??
            message?.ui?.zz_switch_pair ??
            message?.output?.zz_switch_pair;
        const values = Array.isArray(payload?.[0]) ? payload[0] : payload;

        if (Array.isArray(values) && values.length >= 2) {
            this.zzSwitchPairLastOutput = [
                Number(values[0]) || 0,
                Number(values[1]) || 0,
            ];
            switchPairUpdateResultWidgets(this);
            this.setDirtyCanvas(true, true);
        } else {
            console.warn("[ComfyUI-ZZ] Switch Pair execution UI payload was not found:", message);
        }
    };

    switchPairSyncInputs(node);
}

app.registerExtension({
    name: "ComfyUI-ZZ.SwitchPair",

    async nodeCreated(node) {
        if (node.comfyClass === SWITCH_PAIR_NODE_NAME) {
            switchPairSetupNode(node);
        }
    },

    async loadedGraphNode(node) {
        if (node.comfyClass === SWITCH_PAIR_NODE_NAME) {
            switchPairSetupNode(node);
        }
    },
});
