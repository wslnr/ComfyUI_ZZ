class ZZExample:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "text": (
                    "STRING",
                    {
                        "default": "Hello ComfyUI-ZZ!",
                        "multiline": False,
                    },
                ),
            }
        }

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("text",)

    FUNCTION = "execute"

    CATEGORY = "ZZ"

    def execute(self, text):
        return (text,)


NODE_CLASS_MAPPINGS = {
    "ZZExample": ZZExample,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "ZZExample": "ZZ Example",
}
