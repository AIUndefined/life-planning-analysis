#!/usr/bin/env python3
"""Start/reuse this Flask app and expose it through a temporary Quick Tunnel."""
import argparse
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def health(url):
    try:
        with urllib.request.urlopen(url + "/health", timeout=3) as response:
            data = json.load(response)
            return response.status == 200 and isinstance(data, dict) and data.get("app") == "tempo" and data.get("status") == "ok"
    except (OSError, ValueError):
        return False


def main():
    parser = argparse.ArgumentParser(description="Start the Flask preview and Cloudflare Quick Tunnel. Ctrl+C stops only processes this script started.")
    parser.add_argument("--port", type=int, default=5055, help="Local Flask port (default: 5055)")
    parser.add_argument("--check", action="store_true", help="Check dependencies and local readiness without starting anything")
    parser.add_argument("--tunnel-only", action="store_true", help="Require an already-running Life Planning Analysis server")
    parser.add_argument("--timeout", type=int, default=300, help="Seconds to wait for the public URL to become ready")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535 or not 5 <= args.timeout <= 300:
        parser.error("port must be 1–65535; timeout must be 5–300 seconds")
    cloudflared = shutil.which("cloudflared")
    waitress = ROOT / ".venv" / "bin" / "waitress-serve"
    origin = f"http://127.0.0.1:{args.port}"
    ready = health(origin)
    if not cloudflared:
        print("找不到 cloudflared。macOS 可使用：brew install cloudflared", file=sys.stderr)
        return 1
    if not ready and not waitress.is_file():
        print("請先建立 .venv 並安裝 requirements.lock.txt，詳見 README.md。", file=sys.stderr)
        return 1
    if args.check:
        print(f"cloudflared: {cloudflared}\nFlask: {'running / 可重用' if ready else 'ready to start / 可啟動'}\nLocal URL: {origin}")
        return 0
    if args.tunnel_only and not ready:
        print(f"Flask 尚未就緒：{origin}。請先執行 npm start。", file=sys.stderr)
        return 1
    children, handles = [], []
    preview = ROOT / ".preview"
    preview.mkdir(exist_ok=True)
    run_id = f"{time.strftime('%Y%m%d-%H%M%S')}-{os.getpid()}"
    server_log = preview / f"flask-{run_id}.log"
    tunnel_log = preview / f"tunnel-{run_id}.log"

    def interrupted(_signum, _frame):
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, interrupted)
    try:
        if ready:
            print(f"重用現有 Flask / Reusing Flask: {origin}\n請保持原 Flask 程序運作；此腳本不負責管理既有程序。", flush=True)
        else:
            with socket.socket() as probe:
                try:
                    probe.bind(("127.0.0.1", args.port))
                except OSError:
                    raise RuntimeError(f"Port {args.port} 已被其他服務使用；請指定 --port，腳本不會終止其他程序。")
            output = server_log.open("w")
            handles.append(output)
            server = subprocess.Popen([str(waitress), "--host", "127.0.0.1", "--port", str(args.port), "app:app"], cwd=ROOT, stdout=output, stderr=subprocess.STDOUT)
            children.append(server)
            print(f"啟動 Flask / Starting Flask: {origin}", flush=True)
            deadline = time.monotonic() + 20
            while not health(origin):
                if server.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"Flask 啟動失敗；請查看 {server_log}")
                time.sleep(0.3)
        output = tunnel_log.open("w")
        handles.append(output)
        tunnel = subprocess.Popen([cloudflared, "tunnel", "--url", origin, "--protocol", "http2"], cwd=ROOT, stdout=output, stderr=subprocess.STDOUT)
        children.append(tunnel)
        print("建立 Cloudflare Quick Tunnel，並驗證公開網址…", flush=True)
        deadline = time.monotonic() + args.timeout
        public_url = None
        next_notice = time.monotonic() + 15
        while time.monotonic() < deadline:
            if any(child.poll() is not None for child in children):
                raise RuntimeError(f"預覽程序意外結束；請查看 {tunnel_log}")
            match = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com", tunnel_log.read_text(errors="replace"))
            if match:
                public_url = match.group(0)
                if health(public_url):
                    break
            if time.monotonic() >= next_notice:
                print("尚未就緒：等待一般 DNS 與公開 HTTPS 健康檢查通過…", flush=True)
                next_notice = time.monotonic() + 30
            time.sleep(0.5)
        else:
            raise RuntimeError(f"公開網址未在 {args.timeout} 秒內就緒；請查看 {tunnel_log}")
        (preview / "quick-tunnel-url.txt").write_text(public_url + "\n")
        print(f"\n預覽已就緒 / Preview ready:\n{public_url}\n\n網址已寫入 .preview/quick-tunnel-url.txt\n保持此終端機與電腦運作；Ctrl+C 結束本次預覽。\n重啟會產生新的臨時網址。\n", flush=True)
        failed_checks = 0
        while all(child.poll() is None for child in children):
            if "Unauthorized: Tunnel not found" in tunnel_log.read_text(errors="replace"):
                raise RuntimeError("Cloudflare 臨時隧道已失效；請重新執行 quick_tunnel.sh 取得新網址。")
            failed_checks = 0 if health(origin) else failed_checks + 1
            if failed_checks >= 3:
                raise RuntimeError(f"Flask 服務已中斷：{origin}；停止隧道以避免持續回傳 502。請重新啟動 quick_tunnel.sh。")
            time.sleep(5)
        raise RuntimeError(f"預覽程序已結束；請查看 {tunnel_log}")
    except KeyboardInterrupt:
        print("\n停止本次預覽。既有 Flask 服務不受影響。", flush=True)
        return 0
    except (OSError, RuntimeError) as exc:
        print(str(exc), file=sys.stderr)
        return 1
    finally:
        for child in reversed(children):
            if child.poll() is None:
                child.terminate()
                try:
                    child.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()
        for handle in handles:
            handle.close()


if __name__ == "__main__":
    sys.exit(main())
