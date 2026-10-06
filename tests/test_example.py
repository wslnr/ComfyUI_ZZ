from ..nodes.example import ZZExample


def test_zz_example():
    node = ZZExample()
    result = node.execute("Hello")
    assert result == ("Hello",)