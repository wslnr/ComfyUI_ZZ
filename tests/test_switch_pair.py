from ..nodes.switch_pair import ZZSwitchPair, resolve_selected_pair


def test_selected_group_is_a_socketless_widget_not_an_input_socket():
    required = ZZSwitchPair.INPUT_TYPES()["required"]
    assert required["selected_group"][1]["socketless"] is True


def test_selected_group_three_returns_its_own_pair():
    result = ZZSwitchPair().execute(
        selected_group=3,
        value_a_1=11,
        value_b_1=12,
        value_a_2=21,
        value_b_2=22,
        value_a_3=314,
        value_b_3=271,
    )
    assert result["result"] == (314, 271)
    assert result["ui"]["zz_switch_pair"] == [[314, 271]]


def test_selected_pair_defaults_missing_sockets_to_zero():
    assert resolve_selected_pair(3, {"value_a_3": 314}) == (314, 0)
    assert resolve_selected_pair(3, {"value_b_3": 271}) == (0, 271)
    assert resolve_selected_pair(4, {}) == (0, 0)


def test_invalid_and_empty_values_become_zero():
    assert resolve_selected_pair(
        1, {"value_a_1": None, "value_b_1": "not-an-int"}
    ) == (0, 0)


def test_selected_group_is_clamped_to_supported_range():
    assert resolve_selected_pair(0, {"value_a_1": 7, "value_b_1": 9}) == (7, 9)
    assert resolve_selected_pair(
        1001, {"value_a_1000": 70, "value_b_1000": 90}
    ) == (70, 90)


def test_dynamic_optional_schema_supports_membership_and_indexing():
    optional = ZZSwitchPair.INPUT_TYPES()["optional"]
    for name in ("value_a_1", "value_b_3", "value_a_1000"):
        assert name in optional
        assert optional[name] == ("INT", {})


def test_invalid_dynamic_input_names_are_rejected():
    optional = ZZSwitchPair.INPUT_TYPES()["optional"]
    for name in (
        "value_c_1",
        "value_a_0",
        "value_a_1001",
        "value_a_x",
        "value_a_" + ("9" * 5000),
    ):
        assert name not in optional
        try:
            optional[name]
        except KeyError:
            pass
        else:
            raise AssertionError(f"Unexpected schema entry for {name}")


def test_prompt_link_input_names_are_resolved_as_optional_ints():
    # Mirrors ComfyUI's legacy get_input_info membership-then-index lookup.
    optional = ZZSwitchPair.INPUT_TYPES()["optional"]
    prompt_inputs = {
        "value_a_3": ["source_a", 0],
        "value_b_3": ["source_b", 0],
    }
    resolved = {}
    for name, value in prompt_inputs.items():
        if name in optional:
            input_type, options = optional[name]
            resolved[name] = (input_type, options, value)

    assert resolved == {
        "value_a_3": ("INT", {}, ["source_a", 0]),
        "value_b_3": ("INT", {}, ["source_b", 0]),
    }


def test_execute_returns_int_outputs_and_ui_values():
    result = ZZSwitchPair().execute(
        selected_group=2,
        value_a_1=100,
        value_b_1=200,
        value_a_2=300,
        value_b_2=400,
    )
    assert result["result"] == (300, 400)
    assert result["ui"]["zz_switch_pair"] == [[300, 400]]
