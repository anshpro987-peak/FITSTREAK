"""Optional full-path smoke test using temporary RANDOM weights, never a trained checkpoint."""
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent

GENERATE = """
import sys
from pathlib import Path
import torch
sys.path.insert(0, str(Path('minimind-training/minimind').resolve()))
from model.model_minimind import MiniMindConfig, MiniMindForCausalLM
torch.manual_seed(7)
torch.set_num_threads(4)
model = MiniMindForCausalLM(MiniMindConfig(hidden_size=768, num_hidden_layers=8, use_moe=False))
torch.save(model.state_dict(), sys.argv[1])
"""


def main():
    with tempfile.TemporaryDirectory(prefix="fitstreak-minimind-test-") as temp:
        checkpoint = Path(temp) / "random-test-only.pth"
        subprocess.run([sys.executable, "-c", GENERATE, str(checkpoint)], cwd=ROOT, check=True)
        if "--managed" in sys.argv:
            env = {**os.environ, "FITSTREAK_MINIMIND_CHECKPOINT": str(checkpoint),
                   "FITSTREAK_MINIMIND_PYTHON": sys.executable}
            subprocess.run(["node", "managed-minimind-smoke.cjs"], cwd=ROOT, env=env, check=True)
            return
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        url = f"http://127.0.0.1:{port}"
        with (Path(temp) / "service.log").open("w+", encoding="utf-8") as log:
            service = subprocess.Popen(
                [sys.executable, str(ROOT / "minimind-inference.py"), "--checkpoint", str(checkpoint),
                 "--device", "cpu", "--port", str(port)],
                cwd=ROOT, stdout=log, stderr=subprocess.STDOUT
            )
            try:
                deadline = time.monotonic() + 180
                while time.monotonic() < deadline and service.poll() is None:
                    try:
                        with urllib.request.urlopen(url + "/health", timeout=2) as response:
                            if response.status == 200:
                                break
                    except OSError:
                        time.sleep(1)
                else:
                    log.seek(0)
                    raise RuntimeError("Inference service did not start: " + log.read())
                env = {**os.environ, "MINIMIND_TEST_URL": url}
                subprocess.run(["node", "--test", "minimind-integration-tests.cjs"],
                               cwd=ROOT, env=env, check=True)
                print("Full path passed with RANDOM test weights. The trained checkpoint remains unverified.")
            finally:
                service.terminate()
                service.wait(timeout=15)


if __name__ == "__main__":
    main()
