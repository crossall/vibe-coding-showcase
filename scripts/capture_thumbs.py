"""data/projects.csv의 각 주소를 헤드리스 Chrome/Edge로 캡처해 assets/thumbs/NN.jpg로 저장한다.

사용법: python scripts/capture_thumbs.py [번호 ...]   (번호를 주면 그 발표만 다시 캡처)
필요한 것: Chrome 또는 Edge, Pillow (pip install pillow)
"""
from __future__ import annotations

import csv
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "assets" / "thumbs"
VIEWPORT = (1280, 800)
THUMB_WIDTH = 800
JPEG_QUALITY = 78
LOAD_BUDGET_MS = 9000
TIMEOUT_SEC = 60
WORKERS = 4
BROWSER_CANDIDATES = (
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "google-chrome",
    "chromium",
)


def find_browser() -> str:
    for candidate in BROWSER_CANDIDATES:
        if Path(candidate).exists() or shutil.which(candidate):
            return candidate
    raise SystemExit("Chrome 또는 Edge를 찾지 못했습니다.")


def read_projects() -> list[tuple[int, str]]:
    with (ROOT / "data" / "projects.csv").open(encoding="utf-8-sig", newline="") as handle:
        return [(int(row["번호"]), row["주소"].strip()) for row in csv.DictReader(handle) if row.get("번호")]


def capture(browser: str, project_id: int, url: str) -> str:
    if not url.startswith(("https://", "http://")):
        return f"{project_id:02d} 건너뜀: http(s) 주소가 아닙니다"
    with tempfile.TemporaryDirectory(prefix="vc-thumb-") as tmp:
        shot = Path(tmp) / "shot.png"
        command = [
            browser, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
            "--mute-audio", f"--user-data-dir={Path(tmp) / 'profile'}",
            f"--window-size={VIEWPORT[0]},{VIEWPORT[1]}", f"--virtual-time-budget={LOAD_BUDGET_MS}",
            f"--screenshot={shot}", url,
        ]
        try:
            subprocess.run(command, capture_output=True, timeout=TIMEOUT_SEC, check=False)
        except subprocess.TimeoutExpired:
            return f"{project_id:02d} 실패: 시간 초과"
        if not shot.exists():
            return f"{project_id:02d} 실패: 캡처 파일이 만들어지지 않았습니다"
        with Image.open(shot) as image:
            height = round(image.height * THUMB_WIDTH / image.width)
            thumb = image.convert("RGB").resize((THUMB_WIDTH, height), Image.LANCZOS)
            thumb.save(OUT_DIR / f"{project_id:02d}.jpg", "JPEG", quality=JPEG_QUALITY, optimize=True)
    return f"{project_id:02d} 완료"


def main() -> None:
    browser = find_browser()
    wanted = {int(arg) for arg in sys.argv[1:]}
    projects = [p for p in read_projects() if not wanted or p[0] in wanted]
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        for line in pool.map(lambda p: capture(browser, *p), projects):
            print(line, flush=True)


if __name__ == "__main__":
    main()
