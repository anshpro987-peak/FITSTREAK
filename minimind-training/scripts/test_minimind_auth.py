import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
AUTH = ROOT / "minimind" / "scripts" / "minimind_auth.py"

def main():
    spec = importlib.util.spec_from_file_location("minimind_auth", AUTH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.authorization_valid("Bearer secret", "secret")
    assert not module.authorization_valid("Bearer wrong", "secret")
    assert not module.authorization_valid("Bearer secret", "")
    limiter = module.RateLimiter(limit=1, window_seconds=60)
    assert limiter.allowed("127.0.0.1")
    assert not limiter.allowed("127.0.0.1")
    assert limiter.allowed("127.0.0.2")
    print("Passed: MiniMind bearer authorization helper")

if __name__ == "__main__":
    main()
