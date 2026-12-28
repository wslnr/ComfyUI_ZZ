"""Dynamically growing two-value switch node."""

try:
    from comfy_api.latest import io
except ImportError:  # Keep the repository's unit tests importable outside ComfyUI.
    io = None


def _as_int(value):
    """Convert an optional input to INT; missing/empty values become zero."""
    if value is None:
        return 0
    try:
        return int(value)
    except (TypeError, ValueError, OverflowError):
        return 0


def resolve_selected_pair(selected_group, dynamic_inputs):
    """Return the two values belonging to the selected 1-based group."""
    group = max(1, _as_int(selected_group))
    return (
        _as_int(dynamic_inputs.get(f"value_a_{group}")),
        _as_int(dynamic_inputs.get(f"value_b_{group}")),
    )


if io is not None:

    class ZZSwitchPair(io.ComfyNode):
        """Select one dynamically-added pair of INT inputs."""

        @classmethod
        def define_schema(cls):
            return io.Schema(
                node_id="ZZSwitchPair",
                display_name="ZZ Switch Pair",
                category="ZZ",
                description=(
                    "Select one pair of INT inputs. A new pair is added automatically "
                    "when either input in the last pair is connected. Missing values output 0."
                ),
                inputs=[
                    io.Int.Input(
                        "selected_group",
                        default=1,
                        min=1,
                        max=1000,
                        socketless=True,
                        tooltip="Internal selection state; use the Select button on each group.",
                    ),
                ],
                outputs=[
                    io.Int.Output("value_a", display_name="A"),
                    io.Int.Output("value_b", display_name="B"),
                ],
                is_output_node=True,
                accept_all_inputs=True,
            )

        @classmethod
        def execute(cls, selected_group=1, **kwargs):
            value_a, value_b = resolve_selected_pair(selected_group, kwargs)
            return io.NodeOutput(
                value_a,
                value_b,
                ui={
                    "text": [[f"Output A: {value_a}", f"Output B: {value_b}"]],
                    "zz_switch_pair": [[value_a, value_b]],
                },
            )


    NODE_CLASS_MAPPINGS = {
        "ZZSwitchPair": ZZSwitchPair,
    }

    NODE_DISPLAY_NAME_MAPPINGS = {
        "ZZSwitchPair": "ZZ Switch Pair",
    }

else:
    NODE_CLASS_MAPPINGS = {}
    NODE_DISPLAY_NAME_MAPPINGS = {}


__all__ = [
    "NODE_CLASS_MAPPINGS",
    "NODE_DISPLAY_NAME_MAPPINGS",
    "resolve_selected_pair",
]
