"""Rebuild a BFS_SHOT list from an existing BFS Shot Join cache folder."""

import os
import re

_RUN_ID_RE = re.compile(r"^(?:tmp_)?[A-Za-z0-9_-]+$")
_SHOT_FILE_RE = re.compile(r"^shot_(\d{4,})\.pt$")


def _run_folder(run_id):
    import folder_paths

    output_dir = getattr(folder_paths, "get_output_directory", None)
    if run_id.startswith("tmp_") or output_dir is None:
        base = folder_paths.get_temp_directory()
    else:
        base = output_dir()
    return os.path.join(base, "bfs_shotloop", run_id)


class ZZBFSShotMyPlanner:
    """Read the original per-shot metadata written by BFS Shot Join; do not run a generation planner."""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "run_id": ("STRING", {"default": "", "multiline": False,
                                      "tooltip": "The BFS Shot Loop run_id. Use the exact folder ID, without a path."}),
            },
            "optional": {
                "audio": ("AUDIO", {"tooltip": "Optional soundtrack to pass to BFS Shot Join. Leave empty for silence."}),
            },
        }

    RETURN_TYPES = ("BFS_SHOT", "INT", "STRING", "STRING", "AUDIO")
    RETURN_NAMES = ("shots", "count", "run_id", "folder", "audio")
    OUTPUT_IS_LIST = (True, False, False, False, False)
    FUNCTION = "load_plan"
    CATEGORY = "ZZ/BFS"
    DESCRIPTION = (
        "Rebuild the BFS_SHOT list from shot_XXXX.pt metadata already stored by BFS Shot Join. "
        "This node does not run BFS Shot Planner or generate video."
    )

    def load_plan(self, run_id, audio=None):
        import torch

        run_id = str(run_id or "").strip()
        if not run_id or not _RUN_ID_RE.fullmatch(run_id) or run_id in {".", ".."}:
            raise ValueError("ZZ BFS Shot myPlanner: enter a valid BFS run_id (folder ID only).")

        folder = _run_folder(run_id)
        if not os.path.isdir(folder):
            raise FileNotFoundError(f"ZZ BFS Shot myPlanner: BFS run folder does not exist: {folder}")

        files = []
        for filename in os.listdir(folder):
            match = _SHOT_FILE_RE.fullmatch(filename)
            if match:
                files.append((int(match.group(1)), os.path.join(folder, filename)))
        files.sort(key=lambda item: item[0])
        if not files:
            raise FileNotFoundError(
                f"ZZ BFS Shot myPlanner: no BFS shot metadata files found in {folder}. "
                "Expected shot_0000.pt, shot_0001.pt, etc."
            )

        shots = []
        declared_count = None
        for expected_index, (index, path) in enumerate(files):
            if index != expected_index:
                raise ValueError(
                    f"ZZ BFS Shot myPlanner: shot metadata is incomplete; expected shot_{expected_index:04d}.pt "
                    f"but found shot_{index:04d}.pt. Restore the missing BFS Join cache files first."
                )
            try:
                payload = torch.load(path, map_location="cpu", weights_only=False)
            except Exception as exc:
                raise RuntimeError(f"ZZ BFS Shot myPlanner: cannot read {path}: {exc}") from exc

            meta = payload.get("shot") if isinstance(payload, dict) else None
            if not isinstance(meta, dict):
                raise ValueError(
                    f"ZZ BFS Shot myPlanner: {os.path.basename(path)} is not a BFS Shot Loop cache file "
                    "(missing its 'shot' metadata)."
                )

            try:
                meta_index = int(meta["index"])
                meta_count = int(meta["count"])
                length = int(meta["length"])
                fps = float(meta["fps"])
            except (KeyError, TypeError, ValueError) as exc:
                raise ValueError(
                    f"ZZ BFS Shot myPlanner: {os.path.basename(path)} is missing index/count/length/fps metadata."
                ) from exc

            if meta_index != index:
                raise ValueError(
                    f"ZZ BFS Shot myPlanner: filename index {index} does not match metadata index {meta_index}."
                )
            if meta_count <= 0 or length <= 0 or fps <= 0:
                raise ValueError(
                    f"ZZ BFS Shot myPlanner: {os.path.basename(path)} has invalid count, length, or fps metadata."
                )
            if declared_count is None:
                declared_count = meta_count
            elif meta_count != declared_count:
                raise ValueError(
                    f"ZZ BFS Shot myPlanner: inconsistent shot count in {os.path.basename(path)} "
                    f"({meta_count} vs {declared_count})."
                )

            # Keep BFS's own metadata fields intact for BFS Shot Join (cut_before, length, fps, prompt, etc.).
            shot = dict(meta)
            shot["run_id"] = run_id
            shots.append(shot)
            del payload

        if declared_count != len(shots):
            raise ValueError(
                f"ZZ BFS Shot myPlanner: the cache declares {declared_count} shots, "
                f"but {len(shots)} metadata files are present."
            )

        missing_latents = [
            f"shot_{int(shot['index']):04d}_latent.pt"
            for shot in shots
            if not os.path.isfile(os.path.join(folder, f"shot_{int(shot['index']):04d}_latent.pt"))
        ]
        if missing_latents:
            preview = ", ".join(missing_latents[:8])
            suffix = " ..." if len(missing_latents) > 8 else ""
            raise FileNotFoundError(
                f"ZZ BFS Shot myPlanner: {len(missing_latents)} saved latent file(s) are missing: "
                f"{preview}{suffix}. Run the original workflow with ZZ BFS Shot Latent Save connected "
                "for every shot before starting the restore workflow."
            )

        print(
            f"[ComfyUI-ZZ] Restored {len(shots)} BFS Shot metadata entries from {folder}",
            flush=True,
        )
        return (shots, len(shots), run_id, folder, audio)


NODE_CLASS_MAPPINGS = {
    "ZZBFSShotMyPlanner": ZZBFSShotMyPlanner,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "ZZBFSShotMyPlanner": "ZZ BFS Shot myPlanner",
}
