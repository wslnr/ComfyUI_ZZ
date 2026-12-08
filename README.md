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

- **ZZ Example**
  - Simple example node used for testing.
- **ZZ Prompt List**
  - Builds a prompt list from editable prompt rows.

### ZZ / BFS

- **ZZ BFS Shot Latent Save**
  - Saves the current BFS Shot's latent payload into the same run folder used by ComfyUI-BFSNodes.
  - Passes the original `LATENT` object through unchanged.
  - Stores one file per shot as `shot_0000_latent.pt`, `shot_0001_latent.pt`, etc.

#### Using ZZ BFS Shot Latent Save

Place this node inside the BFS Shot Planner → shot-processing → BFS Shot Join section of the workflow, after the H3 sampler and before VAE Decode.

Connect:

1. H3 Sampler's `LATENT` output to the node's `latent` input.
2. `shot` from **BFS Shot Unpack** to the node's `shot` input.
3. The node's `latent` output to the same downstream input that previously received the sampler's latent (for example, VAE Decode).

The node reads `run_id` and `index` from the BFS shot dictionary. It mirrors BFS Shot Loop's cache location rules:

- Normal cache: `ComfyUI/output/bfs_shotloop/<run_id>/`
- When BFS Shot Planner uses **Shot cache = temp**: the corresponding folder is under ComfyUI's temp directory instead.

Each shot is saved as:

```
bfs_shotloop/
└── <run_id>/
    ├── shot_0000_latent.pt
    ├── shot_0001_latent.pt
    └── shot_0002_latent.pt
```

The saved file is a PyTorch payload containing:

- `latent`: the complete incoming ComfyUI latent dictionary, preserved as-is (including H3 AV latent structures).
- `bfs`: `run_id`, zero-based shot `index`, and total shot `count`.

Example load:

```python
import torch

saved = torch.load(
    "shot_0000_latent.pt",
    map_location="cpu",
    weights_only=False,
)
latent = saved["latent"]
```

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

Current version: `0.1.0`

## License

MIT
