"""Dynamically growing two-value switch node.

Dynamic sockets are created by the frontend and serialized with the workflow.
The legacy optional-input mapping accepts those socket names at execution time.
"""

class _AcceptAnyInputDict(dict):
    """Expose a schema entry for each supported frontend-created pair input."""

    @staticmethod
    def _is_dynamic_input(key):
        if not isinstance(key, str):
            return False
        prefix, separator, suffix = key.rpartition("_")
        # Bound the suffix length before int() to avoid pathological inputs.
        return (
            separator == "_"
            and prefix in {"value_a", "value_b"}
            and suffix.isascii()
            and suffix.isdigit()
            and 1 <= len(suffix) <= 4
            and 1 <= int(suffix) <= 1000
        )

    def __contains__(self, key):
        return self._is_dynamic_input(key) or super().__contains__(key)

    def __missing__(self, key):
        if self._is_dynamic_input(key):
            # ComfyUI's legacy execution path checks membership and then
            # indexes this mapping to resolve the linked prompt input.
            return ("INT", {})
        raise KeyError(key)


def _as_int(value):
    """Convert an optional input to INT; missing or invalid values become 0."""
    if value is None:
        return 0
    try:
        return int(value)
    except (TypeError, ValueError, OverflowError):
        return 0


def resolve_selected_pair(selected_group, dynamic_inputs):
    """Return the A/B values for the selected 1-based group."""
    group = min(1000, max(1, _as_int(selected_group)))
    value_a = _as_int(dynamic_inputs.get(f"value_a_{group}"))
    value_b = _as_int(dynamic_inputs.get(f"value_b_{group}"))
    return value_a, value_b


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
                        "socketless": True,
                        "tooltip": "Choose a group with the buttons below.",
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
        "Select one pair of INT inputs. Connecting either socket in the last "
        "group adds another pair. Existing groups are preserved on workflow load."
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


NODE_CLASS_MAPPINGS = {"ZZSwitchPair": ZZSwitchPair}
NODE_DISPLAY_NAME_MAPPINGS = {"ZZSwitchPair": "ZZ Switch Pair"}

__all__ = [
    "NODE_CLASS_MAPPINGS",
    "NODE_DISPLAY_NAME_MAPPINGS",
    "resolve_selected_pair",
]
