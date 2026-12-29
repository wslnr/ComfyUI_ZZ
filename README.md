# ComfyUI-ZZ

Custom nodes for ComfyUI.

## Installation

Install through ComfyUI Manager or clone the repository into:

```
ComfyUI/custom_nodes/
```

Then install dependencies if required:

```bash
python -m pip install -r requirements.txt
```

Restart ComfyUI after installation.

## Nodes

### ZZ

- **ZZ Streaming Video Enhance**
  - Combines optional RelayVSR super-resolution, optional RIFE 4.26 frame interpolation, and FFmpeg encoding in one output node.
  - Accepts either ComfyUI's **Load Video** `VIDEO` output or an `IMAGE` batch. When both are connected, `VIDEO` takes priority. For `IMAGE` input, the required `fps` value is the source frame rate (default 24); optional `AUDIO` is muxed into the result. The IMAGE batch is staged one frame at a time to a temporary lossless FFV1 file, not an intermediate lossy MP4. VIDEO input is decoded directly from its source file frame by frame.
  - RelayVSR requires its matching **MODEL** and **VAE** inputs. Its official one-step / CFG 1 / Euler / Simple sampling path is run internally; the Flash decoder keeps only one keyframe window in memory.
  - RIFE is optional and loads only when interpolation is enabled. Download a RIFE 4.26 checkpoint (`.pth` or `.safetensors`) and put it in `ComfyUI/models/frame_interpolation/`. Select the checkpoint from **rife_checkpoint**; the node discovers files in ComfyUI's `frame_interpolation` model category and does not accept an arbitrary filesystem path or silently download weights. The checkpoint must contain weights compatible with the bundled RIFE 4.26 architecture.
  - The two operations can be enabled independently. At least one must be enabled. When both are enabled, RIFE runs on the RelayVSR output frames.
  - H.264 (`libx264`) and H.265 (`libx265`) software encoding are available. **CRF** is a manually entered value; preset controls encoder speed/compression tradeoff. Source audio is re-encoded to AAC.
  - Output is streamed directly to FFmpeg. Only the RelayVSR keyframes, one decode window, and one RIFE frame pair are retained; output frames are not accumulated in RAM.
- **ZZ Example**
  - Simple example node used for testing.
- **ZZ Prompt List**
  - Builds a prompt list from editable prompt rows.
- **ZZ Resolution Calculator**
  - Converts a target megapixel value into width and height while preserving the source aspect ratio.
  - In **MP to Resolution** mode, the `multiple` input controls the dimension snapping interval (default: 32; set it to 1 to disable snapping).
  - Converts a target width or height into the corresponding dimensions and actual megapixel count in **Resolution to MP** mode.
  - Outputs `width` (INT), `height` (INT), and `megapixels` (FLOAT). Megapixels always reports the actual output dimensions.
- **ZZ Switch Pair**
  - Switches between dynamically-added pairs of INT inputs and outputs the selected pair through two INT sockets.
  - Starts with two input groups. Connecting either value in the last group automatically adds another group, keeping one empty pair at the end.
  - Each group has its own **Select Group** button; only one group can be selected at a time.
  - Missing or empty values are output as `0`.
  - The execution result is displayed at the bottom of the node. The node can also execute as a standalone output node.

### ZZ / BFS

- **ZZ BFS Shot Latent Save**
  - Saves the current BFS Shot's latent payload into the same run folder used by ComfyUI-BFSNodes.
  - Passes the original `LATENT` object through unchanged.
  - Stores one file per shot as `shot_0000_latent.pt`, `shot_0001_latent.pt`, etc.
- **ZZ BFS Shot myPlanner**
  - Rebuilds a `BFS_SHOT` list from the original `shot_0000.pt`, `shot_0001.pt`, etc. metadata files in an existing BFS run folder.
  - Takes only the BFS `run_id`; it does not analyze a source video or invoke BFS Shot Planner.
  - Validates that every shot metadata file is present and that the stored shot count, indices, lengths, and frame rates are consistent.
  - Has an optional `audio` input that passes a soundtrack through to BFS Shot Join.
- **ZZ BFS Shot Latent Load**
  - Loads `shot_NNNN_latent.pt` for the incoming `BFS_SHOT` by matching its `run_id` and `index`.
  - Returns the saved `LATENT` dictionary unchanged for per-shot upscaling.

#### Saving the original shot latents

Place **ZZ BFS Shot Latent Save** inside the BFS Shot Planner → shot-processing → BFS Shot Join section, after the sampler and before VAE Decode.

Connect:

1. The sampler's `LATENT` output to the node's `latent` input.
2. `shot` from **BFS Shot Unpack** to the node's `shot` input.
3. The node's `latent` output to the same downstream input that previously received the sampler's latent (for example, VAE Decode).

The node reads `run_id` and `index` from the BFS shot dictionary. It mirrors BFS Shot Loop's cache location rules:

- Normal cache: `ComfyUI/output/bfs_shotloop/<run_id>/`
- When BFS Shot Planner uses **Shot cache = temp**: the corresponding folder is under ComfyUI's temp directory instead.

Each run folder contains two distinct file series:

```
bfs_shotloop/
└── <run_id>/
    ├── shot_0000.pt
    ├── shot_0000_latent.pt
    ├── shot_0001.pt
    ├── shot_0001_latent.pt
    └── ...
```

The original `shot_NNNN.pt` files are written by BFS Shot Join and contain the authoritative per-shot metadata used to rebuild the list (including `index`, `count`, `length`, `fps`, and `cut_before`). The `shot_NNNN_latent.pt` files are written by ZZ BFS Shot Latent Save and contain:

- `latent`: the complete incoming ComfyUI latent dictionary, including nested H3 AV latent structures.
- `bfs`: `run_id`, zero-based shot `index`, and total shot `count`.

**Important:** in the original BFS Shot Planner panel, set **Run** to **One run, shot by shot (recursive)** or **Queue loop (one shot per run)**, not **Auto loop (all shots at once)**. The stored `shot_NNNN.pt` metadata files are produced by BFS Shot Join's stored-run path. Run the original workflow through **BFS Shot Join** at least once so that both file series exist. Saving latents alone is not enough: the latent files currently do not contain the full Join metadata. If the original Join did not write `shot_NNNN.pt`, myPlanner will report the missing metadata rather than guessing the frame count or timing. Before returning the shot list, myPlanner also checks that every corresponding `shot_NNNN_latent.pt` file exists.

#### Restoring, upscaling, and joining

Use this graph:

```
ZZ BFS Shot myPlanner (run_id)
       ├── shots ──────────────────────────────────────────────────────┐
       │                                                               │
       └── audio (optional)                                            │
                                                                       ▼
ZZ BFS Shot Latent Load (shot) → latent upscale → VAE Decode → BFS Shot Join
                                                          images ──────┘
                                                          shots  ◄─────┘
                                                          audio  ◄── optional audio
```

Connections:

1. Enter the exact run folder ID in **ZZ BFS Shot myPlanner** (the folder name, not the full path).
2. Connect its `shots` output to **ZZ BFS Shot Latent Load**'s `shot` input.
3. Connect the Latent Load output to your latent upscale workflow. Keep the shot list flowing through the graph so ComfyUI processes one shot at a time in list order.
4. Connect the final upscaled latent to VAE Decode.
5. Connect VAE Decode's `IMAGE` output to **BFS Shot Join**'s `images` input.
6. Connect **myPlanner**'s `shots` output directly to **BFS Shot Join**'s `shots` input.
7. Optionally connect a soundtrack to myPlanner's `audio` input; connect its `audio` output to BFS Shot Join's `audio` input. Without audio, BFS Shot Join creates a silent track.

The stock BFS Shot Join is used unchanged. It receives the decoded image list and matching shot metadata list, sorts by shot index, trims each image batch to its original `length`, and applies its normal crossfade behavior unless `cut_before` marks a camera cut. The restored metadata intentionally does not invent Planner-only data such as crop masks, panel layouts, or original guide frames; this restore path is for ordinary decoded-shot joining, not reapplying the original crop/paste or comparison workflow.

For long videos, set BFS Shot Join's **save_to** option to **mp4 file**. In that mode BFS Shot Join writes the final MP4 itself; do not connect another video encoder after it. Its `images` output remains a preview/image sequence (scaled to fit available RAM), while `video_path` gives the written MP4 path.

Only load `.pt` files from sources you trust. PyTorch pickle-based files can execute code during deserialization.

## Development

Install pytest:

```bash
python -m pip install pytest
```

Run tests:

```bash
pytest -q
```

## Version

Current version: `0.2.0`

## License

MIT
