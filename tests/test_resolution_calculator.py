import pytest

from ..nodes.resolution_calculator import ZZResolutionCalculator


@pytest.mark.parametrize(
    ("target_type", "target_size", "expected"),
    [
        ("Width", 1280, (1280, 720)),
        ("Height", 720, (1280, 720)),
    ],
)
def test_resolution_to_mp_preserves_aspect_ratio(target_type, target_size, expected):
    node = ZZResolutionCalculator()
    width, height, megapixels = node.calculate(
        "Resolution to MP", 1920, 1080, 1.0, target_size, target_type, 32
    )

    assert (width, height) == expected
    assert megapixels == pytest.approx(0.9216)


@pytest.mark.parametrize(
    ("multiple", "expected"),
    [
        (32, (1344, 736)),
        (64, (1344, 768)),
        (16, (1328, 752)),
    ],
)
def test_mp_to_resolution_uses_configurable_multiple(multiple, expected):
    node = ZZResolutionCalculator()
    width, height, megapixels = node.calculate(
        "MP to Resolution", 1920, 1080, 1.0, 1280, "Width", multiple
    )

    assert width % multiple == 0
    assert height % multiple == 0
    assert (width, height) == expected
    assert megapixels == pytest.approx(width * height / 1_000_000)


def test_rejects_zero_source_dimension():
    node = ZZResolutionCalculator()
    with pytest.raises(ValueError, match="Source width and height"):
        node.calculate("MP to Resolution", 0, 1080, 1.0, 1280, "Width", 32)


def test_rejects_zero_multiple_in_mp_mode():
    node = ZZResolutionCalculator()
    with pytest.raises(ValueError, match="Multiple"):
        node.calculate("MP to Resolution", 1920, 1080, 1.0, 1280, "Width", 0)
