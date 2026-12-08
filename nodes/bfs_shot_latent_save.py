"""Save a BFS Shot's latent into the matching bfs_shotloop run folder."""

import os
import re
import tempfile


_RUN_ID_RE = re.compile(r"^tmp_[A-Za-z0-9_-]+$|^[A-Za-z0-9_-]+$")


def _run_folder(run_id):
    """Mirror BFSNodes' run_dir() location rules without depending on BFS internals."""
    import folder_paths

    output_dir = getattr(folder_paths, "get_output_directory", None)
    if run_id.startswith("tmp_") or output_dir is None:
        base = folder_paths.get_temp_directory()
    else:
        base = output_dir()

    return os.path.join(base, "bfs_shotloop", run_id)


class ZZBFSShotLatentSave:
    """Save a latent payload per BFS shot and pass it through unchanged."""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "latent": ("LATENT",),
                "shot": ("BFS_SHOT",),
            }
        }

    RETURN_TYPES = ("LATENT", "STRING", "STRING", "INT", "STRING")
    RETURN_NAMES = ("latent", "run_id", "folder", "shot_index", "file_path")

    FUNCTION = "save"
    CATEGORY = "ZZ/BFS"
    DESCRIPTION = (
        "Save the current BFS Shot latent to its bfs_shotloop run folder. "
        "The original LATENT is passed through unchanged."
    )

    def save(self, latent, shot):
        import torch

        if not isinstance(shot, dict):
            raise TypeError(
                "ZZ BFS Shot Latent Save: 'shot' must be the BFS_SHOT dictionary "
                "from BFS Shot Unpack."
            )

        run_id = str(shot.get("run_id") or "")
        if not run_id or not _RUN_ID_RE.fullmatch(run_id) or run_id in {".", ".."}:
            raise ValueError(
                "ZZ BFS Shot Latent Save: BFS Shot is missing a valid run_id."
            )

        try:
            shot_index = int(shot["index"])
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError(
                "ZZ BFS Shot Latent Save: BFS Shot is missing a valid index."
            ) from exc

        if shot_index < 0:
            raise ValueError("ZZ BFS Shot Latent Save: shot index cannot be negative.")

        folder = _run_folder(run_id)
        os.makedirs(folder, exist_ok=True)

        filename = f"shot_{shot_index:04d}_latent.pt"
        file_path = os.path.join(folder, filename)

        # Write to a temporary file first so an interrupted save cannot leave a
        # partially-written file under the final filename.
        fd, temporary_path = tempfile.mkstemp(
            prefix=f".{filename}.",
            suffix=".tmp",
            dir=folder,
        )
        os.close(fd)

        try:
            torch.save(
                {
                    "latent": latent,
                    "bfs": {
                        "run_id": run_id,
                        "index": shot_index,
                        "count": int(shot.get("count") or 0),
                    },
                },
                temporary_path,
            )
            os.replace(temporary_path, file_path)
        except Exception:
            try:
                os.unlink(temporary_path)
            except OSError:
                pass
            raise

        print(
            f"[ComfyUI-ZZ] Saved BFS Shot {shot_index + 1} latent: {file_path}",
            flush=True,
        )

        # Return the exact incoming object; this node does not transform or
        # replace any tensors in the H3 AV latent structure.
        return (latent, run_id, folder, shot_index, file_path)


NODE_CLASS_MAPPINGS = {
    "ZZBFSShotLatentSave": ZZBFSShotLatentSave,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "ZZBFSShotLatentSave": "ZZ BFS Shot Latent Save",
}
