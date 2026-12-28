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
