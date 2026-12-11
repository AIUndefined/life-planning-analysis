"""Verify Python, JavaScript, template rendering, and CSV analysis before preview."""
import compileall
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
if not compileall.compile_file(str(root / "app.py"), quiet=1) or not compileall.compile_file(str(root / "analysis.py"), quiet=1):
    sys.exit(1)
subprocess.run(["node", "--check", "static/i18n.js"], cwd=root, check=True)
subprocess.run(["node", "--check", "static/app.js"], cwd=root, check=True)
subprocess.run(["node", "--check", "static/log-history.js"], cwd=root, check=True)
subprocess.run(["node", "--check", "static/calendar.js"], cwd=root, check=True)
subprocess.run(["node", "--check", "static/activity-content.js"], cwd=root, check=True)
subprocess.run(["node", "tests/activity-content.test.cjs"], cwd=root, check=True)
subprocess.run([sys.executable, "-m", "unittest", "discover", "-s", "tests", "-v"], cwd=root, check=True)
print("Build ready: Flask source, JavaScript, template, static assets, and time-log analysis verified.")
