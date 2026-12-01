"""
Builds the Marketplace highlight and screenshot images from the cropped
screenshots in ./screens, using rsvg-convert (brew install librsvg).

Output (in marketplace/assets/):
  highlight-N-1840x900.png   full highlight image
  highlight-N-580x330.png    cropped highlight thumbnail
  screenshot-<name>-1840x900.png   additional screenshots

Run from anywhere:  python3 marketplace/assets/src/build_images.py
"""
import base64
import pathlib
import subprocess
from html import escape

from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
SCREENS = HERE / "screens"
OUT = HERE.parent

W, H = 1840, 900
FONT = "Helvetica Neue, Helvetica, Arial, sans-serif"

# (output name, screenshot, eyebrow, title lines, body lines)
IMAGES = [
    ("highlight-1", "readiness.png", "VERDICT",
     ["Know if a release", "is safe to ship"],
     ["Red, Amber or Green from seven", "deterministic rules over Jira, code,", "deployments and requirements.", "", "Every claim links to its source."]),
    ("highlight-2", "gaps.png", "GAPS",
     ["Close the gaps", "before you ship"],
     ["Each gap names its rule, severity", "and evidence.", "", "Notify owners or create a linked", "fix ticket in one click."]),
    ("highlight-3", "history.png", "DECISIONS",
     ["Learn which ship", "calls were right"],
     ["Record Go, Go with risk or No-go", "with a reason. Greenlight checks", "outcomes after release and shows", "how good your decisions are."]),
    ("screenshot-issue-panel", "issue-panel.png", "ISSUE PANEL",
     ["The release verdict", "on every work item"], []),
    ("screenshot-rovo-agent", "rovo-agent.png", "ROVO",
     ["Ask Rovo if it's", "safe to ship"], []),
    ("screenshot-jira-only", "jira-only.png", "WORKS ANYWHERE",
     ["Useful from day one,", "even without code tools"], []),
]


def data_uri(path: pathlib.Path) -> str:
    return "data:image/png;base64," + base64.b64encode(path.read_bytes()).decode()


def text_block(x, y, eyebrow, title, body, title_size=56):
    parts = [f'<text x="{x}" y="{y}" font-size="22" font-weight="700" letter-spacing="3" fill="#3DDC84">{escape(eyebrow)}</text>']
    ty = y + 70
    for line in title:
        parts.append(f'<text x="{x}" y="{ty}" font-size="{title_size}" font-weight="700" fill="#FFFFFF">{escape(line)}</text>')
        ty += title_size + 10
    by = ty + 30
    for line in body:
        if line:
            parts.append(f'<text x="{x}" y="{by}" font-size="28" fill="#B9D3E6">{escape(line)}</text>')
        by += 40
    return "\n".join(parts)


def framed_image(img_path, box):
    """Fit the screenshot inside box (x, y, w, h), keeping its aspect ratio."""
    bx, by, bw, bh = box
    iw, ih = Image.open(img_path).size
    scale = min(bw / iw, bh / ih)
    w, h = iw * scale, ih * scale
    x, y = bx + (bw - w) / 2, by + (bh - h) / 2
    return f"""
  <g filter="url(#shadow)"><rect x="{x}" y="{y}" width="{w}" height="{h}" rx="14" fill="#FFFFFF"/></g>
  <clipPath id="clip"><rect x="{x}" y="{y}" width="{w}" height="{h}" rx="14"/></clipPath>
  <image x="{x}" y="{y}" width="{w}" height="{h}" href="{data_uri(img_path)}" clip-path="url(#clip)" preserveAspectRatio="xMidYMid meet"/>"""


def svg(body: str, width=W, height=H) -> str:
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}" font-family="{FONT}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0F2A3F"/><stop offset="1" stop-color="#06131E"/>
    </linearGradient>
    <filter id="shadow" x="-10%" y="-10%" width="120%" height="120%">
      <feDropShadow dx="0" dy="12" stdDeviation="18" flood-color="#000" flood-opacity="0.45"/>
    </filter>
  </defs>
  <rect width="{width}" height="{height}" fill="url(#bg)"/>
  {body}
</svg>"""


def render(svg_text: str, out: pathlib.Path, width: int, height: int):
    subprocess.run(["rsvg-convert", "-w", str(width), "-h", str(height), "-o", str(out)],
                   input=svg_text.encode(), check=True)


for name, shot, eyebrow, title, body in IMAGES:
    img = SCREENS / shot
    iw, ih = Image.open(img).size
    if iw / ih < 1.7:
        # Text column on the left, screenshot on the right.
        content = text_block(90, 230, eyebrow, title, body) + framed_image(img, (640, 60, 1140, 780))
    else:
        # Wide screenshot: title on top, screenshot below.
        content = (text_block(90, 95, eyebrow, [" ".join(title)], body, title_size=48)
                   + framed_image(img, (90, 210, 1660, 640)))
    render(svg(content), OUT / f"{name}-1840x900.png", W, H)

    if name.startswith("highlight"):
        # Cropped thumbnail: the top of the screenshot, filling 580 x 330.
        thumb = f"""<svg xmlns="http://www.w3.org/2000/svg" width="580" height="330" viewBox="0 0 580 330">
  <rect width="580" height="330" fill="#FFFFFF"/>
  <image x="0" y="0" width="580" height="330" href="{data_uri(img)}" preserveAspectRatio="xMinYMin slice"/>
</svg>"""
        render(thumb, OUT / f"{name}-580x330.png", 580, 330)
    print("built", name)
