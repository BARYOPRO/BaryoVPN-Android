from pathlib import Path

from PIL import Image


root = Path(__file__).resolve().parents[1]
source = root / "assets" / "images" / "icon.png"
targets = {
    "icon.png": 1024,
    "splash-icon.png": 512,
    "favicon.png": 256,
    "android-icon-foreground.png": 432,
}

with Image.open(source) as image:
    rgb = image.convert("RGB")
    for filename, edge in targets.items():
        output = rgb.resize((edge, edge), Image.Resampling.LANCZOS)
        output.save(root / "assets" / "images" / filename, format="PNG", optimize=True, compress_level=9)
