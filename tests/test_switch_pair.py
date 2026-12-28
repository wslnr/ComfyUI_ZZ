from ..nodes.switch_pair import resolve_selected_pair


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
