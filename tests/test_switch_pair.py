from ..nodes.switch_pair import ZZSwitchPair, resolve_selected_pair


def test_resolve_complete_selected_pair():
    assert resolve_selected_pair(
        2,
        {
            "value_a_1": 1024,
            "value_b_1": 1536,
            "value_a_2": 832,
            "value_b_2": 1216,
        },
    ) == (832, 1216)


def test_missing_a_value_defaults_to_zero():
    assert resolve_selected_pair(2, {"value_b_2": 1216}) == (0, 1216)


def test_missing_b_value_defaults_to_zero():
    assert resolve_selected_pair(1, {"value_a_1": 1024}) == (1024, 0)


def test_empty_pair_defaults_to_two_zeros():
    assert resolve_selected_pair(3, {}) == (0, 0)


def test_none_and_invalid_values_default_to_zero():
    assert resolve_selected_pair(
        1,
        {"value_a_1": None, "value_b_1": "not-an-int"},
    ) == (0, 0)


def test_selected_group_is_one_based_and_clamped_to_one():
    assert resolve_selected_pair(0, {"value_a_1": 7, "value_b_1": 9}) == (7, 9)


def test_dynamic_input_names_are_accepted_by_legacy_schema():
    optional = ZZSwitchPair.INPUT_TYPES()["optional"]
    assert "value_a_1" in optional
    assert "value_b_25" in optional
    assert optional["value_a_1"] == ("INT", {})
    assert optional["value_b_25"] == ("INT", {})


def test_invalid_dynamic_input_names_are_rejected():
    optional = ZZSwitchPair.INPUT_TYPES()["optional"]
    for name in ("value_c_1", "value_a_0", "value_a_1001", "value_a_x"):
        assert name not in optional
        try:
            optional[name]
        except KeyError:
            pass
        else:
            raise AssertionError(f"Unexpected schema entry for {name}")


def test_execute_returns_values_and_frontend_ui_payload():
    result = ZZSwitchPair().execute(
        selected_group=2,
        value_a_1=100,
        value_b_1=200,
        value_a_2=300,
        value_b_2=400,
    )
    assert result["result"] == (300, 400)
    assert result["ui"]["zz_switch_pair"] == [[300, 400]]
