"""Dynamically growing two-value switch node.

This node intentionally uses the legacy V1 node API. ComfyUI's V3 frontend
re-applies the schema and currently resets paired inputs added with
node.addInput(), which makes paired dynamic sockets unreliable.
"""

class _AcceptAnyInputDict(dict):
    """Provide a backend schema entry for each frontend-created pair input."""

    @staticmethod
    def _is_dynamic_input(key):
        if not isinstance(key, str):
            return False
        prefix, separator, suffix = key.rpartition("_")
        return (
            separator == "_"
            and prefix in {"value_a", "value_b"}
            and suffix.isdigit()
            and 1 <= int(suffix) <= 1000
        )

    def __contains__(self, key):
        return self._is_dynamic_input(key) or super().__contains__(key)

    def __missing__(self, key):
        if self._is_dynamic_input(key):
            # ComfyUI's execution graph indexes the optional schema directly;
            # __contains__ alone is insufficient and still raises KeyError.
            return ("INT", {})
        raise KeyError(key)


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


class ZZSwitchPair:
    """Select one dynamically-added pair of INT inputs."""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "selected_group": (
                    "INT",
                    {
                        "default": 1,
                        "min": 1,
                        "max": 1000,
                        "tooltip": "Internal selection state; use the Select button on each group.",
                    },
                ),
            },
            "optional": _AcceptAnyInputDict(),
        }

    RETURN_TYPES = ("INT", "INT")
    RETURN_NAMES = ("A", "B")
    FUNCTION = "execute"
    CATEGORY = "ZZ"
    OUTPUT_NODE = True
    DESCRIPTION = (
        "Select one pair of INT inputs. A new pair is added automatically "
        "when either input in the last pair is connected. Missing values output 0."
    )

    def execute(self, selected_group=1, **kwargs):
        value_a, value_b = resolve_selected_pair(selected_group, kwargs)
        return {
            "ui": {
                "text": [[f"Output A: {value_a}", f"Output B: {value_b}"]],
                "zz_switch_pair": [[value_a, value_b]],
            },
            "result": (value_a, value_b),
        }


NODE_CLASS_MAPPINGS = {
    "ZZSwitchPair": ZZSwitchPair,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "ZZSwitchPair": "ZZ Switch Pair",
}


__all__ = [
    "NODE_CLASS_MAPPINGS",
    "NODE_DISPLAY_NAME_MAPPINGS",
    "resolve_selected_pair",
]
