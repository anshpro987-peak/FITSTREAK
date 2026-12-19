import argparse
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MINIMIND = ROOT / "minimind"

def main():
    parser = argparse.ArgumentParser(description="Train a FITSTREAK LoRA with official MiniMind")
    parser.add_argument("--epochs", type=int, default=10)
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--learning-rate", type=float, default=1e-4)
    parser.add_argument("--device", default="cuda:0")
    parser.add_argument("--from-weight", default="full_sft")
    parser.add_argument("--lora-name", default="lora_fitstreak")
    parser.add_argument("--lora-rank", type=int, default=16)
    parser.add_argument("--save-dir", default=str(ROOT / "out"))
    parser.add_argument("--data-path", default=str(ROOT / "dataset" / "fitness_coaching_sft.jsonl"))
    args = parser.parse_args()

    command = [
        sys.executable, str(MINIMIND / "trainer" / "train_lora.py"),
        "--epochs", str(args.epochs),
        "--batch_size", str(args.batch_size),
        "--learning_rate", str(args.learning_rate),
        "--device", args.device,
        "--from_weight", args.from_weight,
        "--lora_name", args.lora_name,
        "--lora_rank", str(args.lora_rank),
        "--save_dir", args.save_dir,
        "--data_path", args.data_path,
        "--log_interval", "10",
        "--save_interval", "1000"
    ]
    print("Running:", " ".join(command))
    subprocess.run(command, cwd=MINIMIND, check=True)

if __name__ == "__main__":
    main()
