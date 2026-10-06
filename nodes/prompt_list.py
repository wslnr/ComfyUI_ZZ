import json


class ZZPromptList:
    """
    Dynamic Prompt List.

    Frontend dynamically manages prompt rows and stores them
    in zz_prompt_data.

    optional_prompt_list is prepended to the dynamic prompts.
    """

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "zz_prompt_data": (
                    "STRING",
                    {
                        "default": '[{"enabled": true, "text": ""}]',
                        "multiline": False,
                    },
                ),
            },

            "optional": {
                "optional_prompt_list": (
                    "LIST",
                    {
                        "default": [],
                    },
                ),
            },
        }

    RETURN_TYPES = ("LIST", "STRING")
    RETURN_NAMES = ("prompt_list", "prompt_strings")

    FUNCTION = "execute"

    CATEGORY = "ZZ"

    def execute(
        self,
        zz_prompt_data="[]",
        optional_prompt_list=None,
    ):
        prompts = []

        # ---------------------------------------------------------
        # 1. optional_prompt_list
        #
        # Easy-Use behavior:
        # external prompt list comes FIRST.
        # ---------------------------------------------------------

        if optional_prompt_list is not None:

            if isinstance(optional_prompt_list, (list, tuple)):

                for item in optional_prompt_list:

                    if item is None:
                        continue

                    text = str(item).strip()

                    if text:
                        prompts.append(text)

            else:

                text = str(optional_prompt_list).strip()

                if text:
                    prompts.append(text)

        # ---------------------------------------------------------
        # 2. Parse frontend dynamic prompt data
        # ---------------------------------------------------------

        try:
            data = json.loads(zz_prompt_data)

        except (TypeError, json.JSONDecodeError):
            data = []

        if not isinstance(data, list):
            data = []

        # ---------------------------------------------------------
        # 3. Add enabled local prompts
        # ---------------------------------------------------------

        for item in data:

            if not isinstance(item, dict):
                continue

            enabled = item.get("enabled", True)
            text = item.get("text", "")

            if not enabled:
                continue

            if text is None:
                continue

            text = str(text).strip()

            if not text:
                continue

            prompts.append(text)

        # ---------------------------------------------------------
        # 4. Outputs
        # ---------------------------------------------------------

        prompt_list = prompts

        # Easy-Use style:
        # every prompt becomes one line in the string output.
        prompt_strings = "\n".join(prompts)

        return (
            prompt_list,
            prompt_strings,
        )


NODE_CLASS_MAPPINGS = {
    "ZZPromptList": ZZPromptList,
}


NODE_DISPLAY_NAME_MAPPINGS = {
    "ZZPromptList": "ZZ Prompt List",
}