import math


class ZZResolutionCalculator:
    """Calculate image dimensions and megapixels while preserving aspect ratio."""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "mode": (
                    ["MP to Resolution", "Resolution to MP"],
                    {"default": "MP to Resolution"},
                ),
                "source_width": (
                    "INT",
                    {"default": 1920, "min": 1, "max": 16384, "step": 1},
                ),
                "source_height": (
                    "INT",
                    {"default": 1080, "min": 1, "max": 16384, "step": 1},
                ),
                "megapixels": (
                    "FLOAT",
                    {"default": 1.0, "min": 0.001, "max": 100.0, "step": 0.01},
                ),
                "target_size": (
                    "INT",
                    {"default": 1280, "min": 1, "max": 16384, "step": 1},
                ),
                "target_type": (
                    ["Width", "Height"],
                    {"default": "Width"},
                ),
                "multiple": (
                    "INT",
                    {"default": 32, "min": 1, "max": 4096, "step": 1},
                ),
            }
        }

    RETURN_TYPES = ("INT", "INT", "FLOAT")
    RETURN_NAMES = ("width", "height", "megapixels")
    FUNCTION = "calculate"
    CATEGORY = "ZZ"

    def calculate(
        self,
        mode,
        source_width,
        source_height,
        megapixels,
        target_size,
        target_type,
        multiple,
    ):
        if source_width <= 0 or source_height <= 0:
            raise ValueError("Source width and height must be greater than zero.")

        if mode == "MP to Resolution":
            if megapixels <= 0:
                raise ValueError("Megapixels must be greater than zero.")
            if multiple <= 0:
                raise ValueError("Multiple must be greater than zero.")

            # Scale to the requested pixel count, then snap each dimension
            # independently to the nearest user-configurable multiple.
            scale = math.sqrt(
                megapixels * 1_000_000 / (source_width * source_height)
            )
            width = max(multiple, round(source_width * scale / multiple) * multiple)
            height = max(multiple, round(source_height * scale / multiple) * multiple)

        elif mode == "Resolution to MP":
            if target_size <= 0:
                raise ValueError("Target size must be greater than zero.")

            if target_type == "Width":
                width = target_size
                height = max(1, round(source_height * target_size / source_width))
            elif target_type == "Height":
                height = target_size
                width = max(1, round(source_width * target_size / source_height))
            else:
                raise ValueError(f"Unsupported target type: {target_type}")

        else:
            raise ValueError(f"Unsupported mode: {mode}")

        actual_megapixels = (width * height) / 1_000_000
        return (int(width), int(height), float(actual_megapixels))


NODE_CLASS_MAPPINGS = {
    "ZZResolutionCalculator": ZZResolutionCalculator,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "ZZResolutionCalculator": "ZZ Resolution Calculator",
}
