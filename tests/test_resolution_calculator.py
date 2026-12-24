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
        "Resolution to MP", 1920, 1080, 1.0, target_size, target_type
    )

    assert (width, height) == expected
    assert megapixels == pytest.approx(0.9216)


def test_mp_to_resolution_snaps_dimensions_to_32():
    node = ZZResolutionCalculator()
    width, height, megapixels = node.calculate(
        "MP to Resolution", 1920, 1080, 1.0, 1280, "Width"
    )

    assert width % 32 == 0
    assert height % 32 == 0
    assert (width, height) == (1344, 736)
    assert megapixels == pytest.approx(1344 * 736 / 1_000_000)


def test_rejects_zero_source_dimension():
    node = ZZResolutionCalculator()
    with pytest.raises(ValueError, match="Source width and height"):
        node.calculate("MP to Resolution", 0, 1080, 1.0, 1280, "Width")
