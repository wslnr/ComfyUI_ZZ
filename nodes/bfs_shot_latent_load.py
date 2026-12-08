"""Load a saved latent payload for one BFS shot."""

import os
import re

_RUN_ID_RE = re.compile(r"^(?:tmp_)?[A-Za-z0-9_-]+$")


def _run_folder(run_id):
    import folder_paths

    output_dir = getattr(folder_paths, "get_output_directory", None)
    if run_id.startswith("tmp_") or output_dir is None:
        base = folder_paths.get_temp_directory()
    else:
        base = output_dir()
    return os.path.join(base, "bfs_shotloop", run_id)


class ZZBFSShotLatentLoad:
    """Load shot_NNNN_latent.pt using the run_id and index in the incoming BFS_SHOT."""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "shot": ("BFS_SHOT",),
            }
        }

    RETURN_TYPES = ("LATENT", "STRING", "INT", "STRING")
    RETURN_NAMES = ("latent", "run_id", "shot_index", "file_path")
    FUNCTION = "load"
    CATEGORY = "ZZ/BFS"
    DESCRIPTION = (
        "Load the exact saved LATENT for the incoming BFS Shot. "
        "Connect its LATENT output to the per-shot upscale workflow."
    )

    def load(self, shot):
        import torch

        if not isinstance(shot, dict):
            raise TypeError("ZZ BFS Shot Latent Load: 'shot' must be a BFS_SHOT dictionary.")

        run_id = str(shot.get("run_id") or "")
        if not run_id or not _RUN_ID_RE.fullmatch(run_id) or run_id in {".", ".."}:
            raise ValueError("ZZ BFS Shot Latent Load: the incoming BFS_SHOT has no valid run_id.")

        try:
            shot_index = int(shot["index"])
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError("ZZ BFS Shot Latent Load: the incoming BFS_SHOT has no valid index.") from exc
        if shot_index < 0:
            raise ValueError("ZZ BFS Shot Latent Load: shot index cannot be negative.")

        file_path = os.path.join(_run_folder(run_id), f"shot_{shot_index:04d}_latent.pt")
        if not os.path.isfile(file_path):
            raise FileNotFoundError(
                f"ZZ BFS Shot Latent Load: latent file not found for shot {shot_index}: {file_path}. "
                "Make sure ZZ BFS Shot Latent Save ran for every shot in this BFS run."
            )

        try:
            saved = torch.load(file_path, map_location="cpu", weights_only=False)
        except Exception as exc:
            raise RuntimeError(f"ZZ BFS Shot Latent Load: cannot read {file_path}: {exc}") from exc

        if not isinstance(saved, dict) or "latent" not in saved or not isinstance(saved.get("bfs"), dict):
            raise ValueError(f"ZZ BFS Shot Latent Load: invalid latent payload: {file_path}")

        info = saved["bfs"]
        try:
            saved_index = int(info.get("index", -1))
            saved_count = int(info.get("count", 0))
        except (TypeError, ValueError) as exc:
            raise ValueError(f"ZZ BFS Shot Latent Load: invalid BFS metadata in {file_path}") from exc
        if str(info.get("run_id") or "") != run_id or saved_index != shot_index:
            raise ValueError(
                f"ZZ BFS Shot Latent Load: the latent file metadata does not match run_id={run_id!r}, "
                f"shot index={shot_index}."
            )
        shot_count = int(shot.get("count") or 0)
        if saved_count and shot_count and saved_count != shot_count:
            raise ValueError(
                f"ZZ BFS Shot Latent Load: shot count mismatch for {file_path} "
                f"({saved_count} in latent vs {shot_count} in BFS metadata)."
            )

        latent = saved["latent"]
        if not isinstance(latent, dict):
            raise ValueError(f"ZZ BFS Shot Latent Load: saved LATENT payload is not a ComfyUI latent dictionary: {file_path}")

        print(
            f"[ComfyUI-ZZ] Loaded BFS Shot {shot_index + 1} latent: {file_path}",
            flush=True,
        )
        return (latent, run_id, shot_index, file_path)


NODE_CLASS_MAPPINGS = {
    "ZZBFSShotLatentLoad": ZZBFSShotLatentLoad,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "ZZBFSShotLatentLoad": "ZZ BFS Shot Latent Load",
}
