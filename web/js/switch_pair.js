import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const DEBUG_PREFIX = "[ZZ Switch Pair Debug]";
let debugListenersInstalled = false;

function debugLog(stage, details) {
    console.log(DEBUG_PREFIX, stage, details ?? "");
}

function installExecutionDebugListeners() {
    if (debugListenersInstalled) return;
    debugListenersInstalled = true;
    debugLog("diagnostics installed", { appGraphAvailable: Boolean(app.graph), apiAvailable: Boolean(api?.addEventListener) });

    for (const eventName of ["execution_start", "executing", "executed", "execution_success", "execution_error"]) {
        api.addEventListener(eventName, event => {
            const detail = event?.detail;
            if (eventName === "executed") {
                const rawNodeId = detail?.display_node ?? detail?.node;
                const numericNodeId = Number(rawNodeId);
                const graphNode = Number.isFinite(numericNodeId)
                    ? app.graph?.getNodeById?.(numericNodeId)
                    : null;
                debugLog("global executed event", {
                    node: detail?.node,
                    display_node: detail?.display_node,
                    prompt_id: detail?.prompt_id,
                    workflow_id: detail?.workflow_id,
                    currentGraphId: app.graph?.id,
                    graphNodeFound: Boolean(graphNode),
                    graphNodeType: graphNode?.comfyClass,
                    isSwitchPair: graphNode?.comfyClass === NODE_NAME,
                    output: detail?.output,
                });

                // Let ComfyUI's own executed listener run first. If it skips
                // node.onExecuted, recover only for this exact active graph/node.
                if (
                    graphNode?.comfyClass === NODE_NAME &&
                    String(detail?.workflow_id ?? "") === String(app.graph?.id ?? "")
                ) {
                    setTimeout(() => {
                        if (graphNode.zzSwitchPairLastOutputPayload === detail.output) {
                            debugLog("native callback handled output; fallback skipped", {
                                id: graphNode.id,
                                prompt_id: detail.prompt_id,
                            });
                            return;
                        }

                        const pair = readExecutionPair(detail.output);
                        debugLog("native callback missing; guarded fallback", {
                            id: graphNode.id,
                            prompt_id: detail.prompt_id,
                            pair,
                            output: detail.output,
                        });
                        if (!pair) return;

                        graphNode.zzSwitchPairLastOutput = pair;
                        graphNode.zzSwitchPairLastOutputPayload = detail.output;
                        updateResult(graphNode);
                        graphNode.setDirtyCanvas(true, true);
                        debugLog("guarded fallback updated DOM", {
                            id: graphNode.id,
                            pair,
                            status: graphNode.zzSwitchPairResultElements?.status?.textContent,
                            outputA: graphNode.zzSwitchPairResultElements?.valueA?.textContent,
                            outputB: graphNode.zzSwitchPairResultElements?.valueB?.textContent,
                        });
                    }, 0);
                }
            } else {
                debugLog("global " + eventName + " event", {
                    node: detail?.node,
                    prompt_id: detail?.prompt_id,
                    workflow_id: detail?.workflow_id,
                    detail,
                });
            }
        });
    }
}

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

function isInputConnected(node, input) {
    if (!input || input.link == null) return false;
    const links = node.graph?.links;
    // While a graph is being restored, keep any socket carrying a link id.
    // Once the graph link table exists, ignore stale ids that no longer resolve.
    return !links || Boolean(links[input.link]);
}

function getHighestConnectedGroup(node) {
    let highest = 0;
    for (let group = 1; group <= MAX_GROUPS; group += 1) {
        if (
            isInputConnected(node, getInput(node, inputName("a", group))) ||
            isInputConnected(node, getInput(node, inputName("b", group)))
        ) {
            highest = group;
        }
    }
    return highest;
}

function pruneTrailingGroups(node) {
    if (node.zzSwitchPairSyncing) return;
    node.zzSwitchPairSyncing = true;
    try {
        const targetCount = Math.max(
            MIN_GROUPS,
            Math.min(MAX_GROUPS, getHighestConnectedGroup(node) + 1)
        );
        for (let group = getGroupCount(node); group > targetCount; group -= 1) {
            // Remove only trailing, fully unconnected pairs. Empty middle groups
            // are intentionally retained so users can keep their group layout.
            for (const kind of ["b", "a"]) {
                const input = getInput(node, inputName(kind, group));
                if (!input || isInputConnected(node, input)) continue;
                const index = node.inputs.indexOf(input);
                if (index >= 0) node.removeInput(index);
            }
        }
        setInputLabels(node);
    } finally {
        node.zzSwitchPairSyncing = false;
    }
}

function getControlsHeight(node) {
    const root = node.zzSwitchPairRoot;
    const groups = node.zzSwitchPairGroupList;
    const result = node.zzSwitchPairResultElements?.status?.parentElement;
    if (!root || !groups || !result) return 112;

    // Do not use getBoundingClientRect() here. In the classic canvas the DOM
    // widget can be stretched to the node's current height. Measuring that
    // rectangle feeds the old node height back into computeSize and can make
    // the node grow on every refresh.
    const groupRows = Math.ceil(Math.max(MIN_GROUPS, getGroupCount(node)) / 2);
    const groupHeight = groupRows * 28 + Math.max(0, groupRows - 1) * 5;
    const resultHeight = Math.max(52, result.scrollHeight || 0);
    const gap = 8;
    const verticalPadding = 12;
    return Math.ceil(groupHeight + gap + resultHeight + verticalPadding);
}

function refreshNodeSize(node) {
    const widget = node.zzSwitchPairDomWidget;
    if (!widget) return;

    const widgetHeight = getControlsHeight(node);
    const width = node.size?.[0] || 220;
    widget.computeSize = () => [width, widgetHeight];
    widget.options = widget.options || {};
    widget.options.getMinHeight = () => widgetHeight;
    widget.options.getMaxHeight = () => widgetHeight;

    if (typeof node.computeSize === "function" && typeof node.setSize === "function") {
        const computed = node.computeSize();
        // computeSize() includes the input rows as well as this DOM widget.
        // Keep the current width and let LiteGraph calculate the full node
        // height from the widget's intrinsic content height.
        if (Array.isArray(computed) && Number.isFinite(computed[1]) && computed[1] > 0) {
            node.setSize([width, computed[1]]);
        }
    }
    node.setDirtyCanvas(true, true);
}

function scheduleNodeSizeRefresh(node) {
    if (node.zzSwitchPairSizeRefreshPending) return;
    node.zzSwitchPairSizeRefreshPending = true;
    const run = () => {
        node.zzSwitchPairSizeRefreshPending = false;
        refreshNodeSize(node);
    };
    if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(run);
    } else {
        setTimeout(run, 0);
    }
}

function ensureGroups(node) {
    if (node.zzSwitchPairSyncing) return;
    node.zzSwitchPairSyncing = true;
    try {
        const targetCount = Math.max(
            MIN_GROUPS,
            Math.min(MAX_GROUPS, getHighestConnectedGroup(node) + 1),
            getGroupCount(node)
        );
        for (let group = 1; group <= targetCount; group += 1) {
            addPair(node, group);
        }
        setInputLabels(node);
        updateGroupButtons(node);
        scheduleNodeSizeRefresh(node);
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
        "display:flex;flex-direction:column;gap:8px;width:100%;height:auto;min-height:0;align-self:flex-start;box-sizing:border-box;padding:6px 2px;color:var(--input-text,var(--fg-color,#ddd));font-size:12px;";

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
        getMinHeight: () => getControlsHeight(node),
        getMaxHeight: () => getControlsHeight(node),
    });
    if (widget) {
        widget.serialize = false;
        widget.options = widget.options || {};
        widget.options.serialize = false;
        widget.options.getMinHeight = () => getControlsHeight(node);
        widget.options.getMaxHeight = () => getControlsHeight(node);
        widget.computeSize = () => [node.size?.[0] || 220, getControlsHeight(node)];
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

function pairFromPayload(payload) {
    if (payload && !Array.isArray(payload) && typeof payload === "object") {
        const aValue = payload.a ?? payload.A ?? payload.value_a ?? payload.output_a;
        const bValue = payload.b ?? payload.B ?? payload.value_b ?? payload.output_b;
        const a = Number(aValue);
        const b = Number(bValue);
        if (aValue != null && bValue != null && Number.isFinite(a) && Number.isFinite(b)) {
            return [a, b];
        }
    }

    if (Array.isArray(payload)) {
        // ComfyUI UI payloads commonly wrap values in one or more arrays.
        // Accept [A, B], [[A, B]], and deeper list wrappers.
        if (payload.length >= 2 && !Array.isArray(payload[0]) && !Array.isArray(payload[1])) {
            const a = Number(payload[0]);
            const b = Number(payload[1]);
            if (Number.isFinite(a) && Number.isFinite(b)) return [a, b];
        }
        for (const item of payload) {
            const pair = pairFromPayload(item);
            if (pair) return pair;
        }
    }
    return null;
}

function pairFromText(textPayload) {
    const values = [];
    const visit = value => {
        if (Array.isArray(value)) {
            for (const item of value) visit(item);
        } else if (typeof value === "string") {
            const match = /^\s*Output\s+([AB])\s*:\s*(-?\d+)\s*$/i.exec(value);
            if (match) values[match[1].toUpperCase() === "A" ? 0 : 1] = Number(match[2]);
        }
    };
    visit(textPayload);
    return Number.isFinite(values[0]) && Number.isFinite(values[1])
        ? [values[0], values[1]]
        : null;
}

function readExecutionPair(message) {
    const candidates = [
        message?.zz_switch_pair,
        message?.ui?.zz_switch_pair,
        message?.output?.zz_switch_pair,
        message?.output?.ui?.zz_switch_pair,
        message?.detail?.zz_switch_pair,
        message?.detail?.output?.zz_switch_pair,
    ];
    for (const payload of candidates) {
        const pair = pairFromPayload(payload);
        if (pair) return pair;
    }

    const textCandidates = [
        message?.text,
        message?.ui?.text,
        message?.output?.text,
        message?.output?.ui?.text,
        message?.detail?.text,
        message?.detail?.output?.text,
    ];
    for (const payload of textCandidates) {
        const pair = pairFromText(payload);
        if (pair) return pair;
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
                setTimeout(() => {
                    pruneTrailingGroups(this);
                    ensureGroups(this);
                }, 40);
            }
        };

        const previousOnExecuted = node.onExecuted;
        node.onExecuted = function(message) {
            this.zzSwitchPairLastOutputPayload = message;
            debugLog("node.onExecuted ENTER", {
                id: this.id,
                comfyClass: this.comfyClass,
                payload: message,
            });
            if (typeof previousOnExecuted === "function") {
                try {
                    previousOnExecuted.call(this, message);
                } catch (error) {
                    console.error(DEBUG_PREFIX, "previous onExecuted threw", {
                        id: this.id,
                        error,
                        stack: error?.stack,
                    });
                }
            }
            const pair = readExecutionPair(message);
            debugLog("payload parsed", { id: this.id, pair, payload: message });
            if (pair) {
                this.zzSwitchPairLastOutput = pair;
                updateResult(this);
                this.setDirtyCanvas(true, true);
                debugLog("DOM result updated", {
                    id: this.id,
                    pair,
                    status: this.zzSwitchPairResultElements?.status?.textContent,
                    outputA: this.zzSwitchPairResultElements?.valueA?.textContent,
                    outputB: this.zzSwitchPairResultElements?.valueB?.textContent,
                });
            } else {
                console.warn(DEBUG_PREFIX, "node.onExecuted received payload but no A/B pair could be parsed.", {
                    id: this.id,
                    payload: message,
                });
            }
            debugLog("node.onExecuted EXIT", { id: this.id });
        };
    }

    ensureGroups(node);

    if (!node.zzSwitchPairResizeObserver && typeof ResizeObserver !== "undefined") {
        node.zzSwitchPairResizeObserver = new ResizeObserver(() => scheduleNodeSizeRefresh(node));
        node.zzSwitchPairResizeObserver.observe(node.zzSwitchPairRoot);
    }
}

app.registerExtension({
    name: "ComfyUI-ZZ.SwitchPair",

    async setup() {
        installExecutionDebugListeners();
    },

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
        const settleAndPrune = () => {
            removeSelectedGroupSocket(node);
            pruneTrailingGroups(node);
            ensureGroups(node);
            scheduleNodeSizeRefresh(node);
        };
        setTimeout(settleAndPrune, 150);
        setTimeout(settleAndPrune, 500);
    },
});
