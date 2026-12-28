import { app } from "../../scripts/app.js";

const NODE_NAME = "ZZSwitchPair";
const MIN_GROUPS = 2;
const MAX_GROUPS = 1000;

function inputName(kind, group) {
    return "value_" + kind + "_" + group;
}

function getInput(node, name) {
    return node.inputs?.find(input => input.name === name);
}

function removeSelectedGroupSocket(node) {
    // Older LiteGraph frontends do not understand the backend's socketless
    // input option. Remove only that generated socket; keep its widget so the
    // selection buttons can continue to update the value sent to Python.
    const input = getInput(node, "selected_group");
    if (!input || typeof node.removeInput !== "function") return;

    const index = node.inputs.indexOf(input);
    if (index >= 0) {
        node.removeInput(index);
        node.setDirtyCanvas(true, true);
    }
}

function getGroupCount(node) {
    let highest = 0;
    for (const input of node.inputs || []) {
        const match = /^(?:value_a|value_b)_(\d+)$/.exec(input.name || "");
        if (match) {
            const group = Number(match[1]);
            if (Number.isSafeInteger(group) && group <= MAX_GROUPS) {
                highest = Math.max(highest, group);
            }
        }
    }
    return highest;
}

function getSelectedWidget(node) {
    return node.widgets?.find(widget => widget.name === "selected_group");
}

function getSelectedGroup(node) {
    const value = Number(getSelectedWidget(node)?.value ?? 1);
    return Number.isFinite(value)
        ? Math.min(MAX_GROUPS, Math.max(1, Math.floor(value)))
        : 1;
}

function hideSelectedWidget(node) {
    const widget = getSelectedWidget(node);
    if (!widget) return;
    widget.hidden = true;
    widget.options = widget.options || {};
    widget.options.hidden = true;
    widget.computeSize = () => [0, 0];
}

function setInputLabels(node) {
    for (const input of node.inputs || []) {
        const match = /^(value_[ab])_(\d+)$/.exec(input.name || "");
        if (!match) continue;
        const label = match[1] === "value_a" ? "A" : "B";
        input.label = "Group " + Number(match[2]) + " · " + label;
    }
}

function addPair(node, group) {
    for (const kind of ["a", "b"]) {
        const name = inputName(kind, group);
        if (!getInput(node, name)) {
            node.addInput(name, "INT");
        }
    }
}

// IMPORTANT: this function only adds sockets. It never removes an existing
// socket, because during workflow restoration links may not have been rebound
// yet. Removing a temporarily-unlinked socket destroys the saved Group N link.
function ensureGroups(node) {
    if (node.zzSwitchPairSyncing) return;
    node.zzSwitchPairSyncing = true;
    try {
        let highestConnected = 0;
        for (let group = 1; group <= MAX_GROUPS; group += 1) {
            const a = getInput(node, inputName("a", group));
            const b = getInput(node, inputName("b", group));
            if ((a && a.link != null) || (b && b.link != null)) {
                highestConnected = group;
            }
        }

        const existingCount = getGroupCount(node);
        const targetCount = Math.max(
            MIN_GROUPS,
            existingCount,
            Math.min(MAX_GROUPS, highestConnected + 1)
        );

        for (let group = 1; group <= targetCount; group += 1) {
            addPair(node, group);
        }

        setInputLabels(node);
        updateGroupButtons(node);
        node.setDirtyCanvas(true, true);
    } finally {
        node.zzSwitchPairSyncing = false;
    }
}

function ensureDomWidget(node) {
    if (node.zzSwitchPairRoot) return;

    const root = document.createElement("div");
    root.className = "zz-switch-pair-controls";
    root.style.cssText =
        "display:flex;flex-direction:column;gap:8px;width:100%;box-sizing:border-box;padding:6px 2px;color:var(--input-text,var(--fg-color,#ddd));font-size:12px;";

    const groups = document.createElement("div");
    groups.style.cssText =
        "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px;width:100%;";

    const result = document.createElement("div");
    result.style.cssText =
        "display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;padding:7px;border:1px solid var(--border-color,#555);border-radius:5px;background:var(--comfy-input-bg,rgba(0,0,0,.12));";

    const status = document.createElement("div");
    status.style.cssText = "grid-column:1 / -1;opacity:.75";
    status.textContent = "Waiting for execution";

    const valueA = document.createElement("div");
    const valueB = document.createElement("div");
    valueA.textContent = "Output A: —";
    valueB.textContent = "Output B: —";
    result.append(status, valueA, valueB);
    root.append(groups, result);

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

    node.zzSwitchPairRoot = root;
    node.zzSwitchPairGroupList = groups;
    node.zzSwitchPairResultElements = { status, valueA, valueB };
    node.zzSwitchPairDomWidget = widget || null;
    node.zzSwitchPairRenderedCount = 0;
}

function updateResult(node) {
    const elements = node.zzSwitchPairResultElements;
    if (!elements) return;
    const pair = node.zzSwitchPairLastOutput;
    elements.status.textContent = pair ? "Executed · Group " + getSelectedGroup(node) : "Waiting for execution";
    elements.valueA.textContent = "Output A: " + (pair ? String(pair[0]) : "—");
    elements.valueB.textContent = "Output B: " + (pair ? String(pair[1]) : "—");
}

function updateGroupButtons(node) {
    ensureDomWidget(node);
    const count = Math.max(MIN_GROUPS, getGroupCount(node));
    const selected = getSelectedGroup(node);

    if (node.zzSwitchPairRenderedCount !== count) {
        node.zzSwitchPairGroupList.replaceChildren();
        node.zzSwitchPairGroupButtons = [];
        for (let group = 1; group <= count; group += 1) {
            const button = document.createElement("button");
            button.type = "button";
            button.style.cssText =
                "display:block;width:100%;height:28px;min-width:0;padding:0 8px;box-sizing:border-box;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:26px;border:1px solid var(--border-color,#666);border-radius:4px;background:var(--comfy-input-bg,rgba(0,0,0,.18));color:inherit;cursor:pointer;font:inherit;text-align:center;";
            button.addEventListener("click", event => {
                event.preventDefault();
                event.stopPropagation();
                selectGroup(node, group);
            });
            node.zzSwitchPairGroupList.appendChild(button);
            node.zzSwitchPairGroupButtons.push({ group, element: button });
        }
        node.zzSwitchPairRenderedCount = count;
    }

    for (const item of node.zzSwitchPairGroupButtons || []) {
        const active = item.group === selected;
        item.element.textContent = active
            ? "✓ Group " + item.group + " · Selected"
            : "Select Group " + item.group;
        item.element.setAttribute("aria-pressed", String(active));
        item.element.style.borderColor = active
            ? "var(--descrip-text,#8aa)"
            : "var(--border-color,#666)";
        item.element.style.background = active
            ? "var(--comfy-menu-bg,rgba(90,130,150,.28))"
            : "var(--comfy-input-bg,rgba(0,0,0,.18))";
    }
    updateResult(node);
}

function selectGroup(node, group) {
    const widget = getSelectedWidget(node);
    if (!widget) return;

    widget.value = Math.min(MAX_GROUPS, Math.max(1, group));
    if (typeof widget.callback === "function") {
        widget.callback(widget.value);
    }

    node.zzSwitchPairLastOutput = null;
    updateGroupButtons(node);
    node.setDirtyCanvas(true, true);
}

function readExecutionPair(message) {
    const candidates = [
        message?.zz_switch_pair,
        message?.ui?.zz_switch_pair,
        message?.output?.zz_switch_pair,
        message?.output?.ui?.zz_switch_pair,
    ];
    for (const payload of candidates) {
        if (!Array.isArray(payload)) continue;
        const pair = Array.isArray(payload[0]) ? payload[0] : payload;
        if (pair.length >= 2) {
            const a = Number(pair[0]);
            const b = Number(pair[1]);
            if (Number.isFinite(a) && Number.isFinite(b)) return [a, b];
        }
    }
    return null;
}

function setupNode(node) {
    hideSelectedWidget(node);
    ensureDomWidget(node);

    if (!node.zzSwitchPairHandlersInstalled) {
        node.zzSwitchPairHandlersInstalled = true;

        const previousConnectionsChange = node.onConnectionsChange;
        node.onConnectionsChange = function(type, slot, connected, linkInfo, output) {
            if (typeof previousConnectionsChange === "function") {
                previousConnectionsChange.call(this, type, slot, connected, linkInfo, output);
            }
            // LiteGraph.INPUT === 1. Defer until the connection record settles.
            if (type === 1) {
                setTimeout(() => ensureGroups(this), 0);
            }
        };

        const previousOnExecuted = node.onExecuted;
        node.onExecuted = function(message) {
            if (typeof previousOnExecuted === "function") {
                previousOnExecuted.call(this, message);
            }
            const pair = readExecutionPair(message);
            if (pair) {
                this.zzSwitchPairLastOutput = pair;
                updateResult(this);
                this.setDirtyCanvas(true, true);
            } else {
                console.warn("[ComfyUI-ZZ] Switch Pair execution result was not present in the UI payload.", message);
            }
        };
    }

    ensureGroups(node);
}

app.registerExtension({
    name: "ComfyUI-ZZ.SwitchPair",

    async nodeCreated(node) {
        if (node.comfyClass !== NODE_NAME) return;
        setupNode(node);
        // Fresh nodes have no links to restore, so the legacy socket can be
        // removed immediately without shifting any saved workflow link index.
        removeSelectedGroupSocket(node);
    },

    async loadedGraphNode(node) {
        if (node.comfyClass !== NODE_NAME) return;
        // Do not prune dynamic inputs here: workflow links may still be restoring.
        setupNode(node);
        // The classic frontend ignores socketless in the Python schema. Wait
        // until graph links have been rebound before removing that one obsolete
        // socket, otherwise later input indices could be shifted during loading.
        setTimeout(() => {
            removeSelectedGroupSocket(node);
            ensureGroups(node);
        }, 0);
        setTimeout(() => {
            removeSelectedGroupSocket(node);
            ensureGroups(node);
        }, 100);
    },
});
