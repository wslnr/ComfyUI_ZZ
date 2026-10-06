import { app } from "../../scripts/app.js";

app.registerExtension({
    name: "ComfyUI-ZZ",

    async setup() {
        console.log("[ComfyUI-ZZ] Frontend extension loaded");
    },

    async nodeCreated(node) {
        if (node.comfyClass === "ZZExample") {
            console.log("[ComfyUI-ZZ] ZZ Example created", node);
        }
    },
});
