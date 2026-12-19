"""Train a separate LoRA adapter against the installed 768/8 dense checkpoint."""
import argparse
import hashlib
import json
import math
import random
import sys
import time
from pathlib import Path

import torch
import torch.nn.functional as F
from transformers import AutoTokenizer

ROOT = Path(__file__).resolve().parents[1]
MODEL = ROOT / "minimind"
sys.path.insert(0, str(MODEL))
from model.model_minimind import MiniMindConfig, MiniMindForCausalLM
from model.model_lora import save_lora
from model.fitstreak_lora import apply_fitstreak_lora


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def encode(tokenizer, row):
    messages = row["messages"]
    prompt = tokenizer.apply_chat_template(messages[:-1], tokenize=False,
                                           add_generation_prompt=True, open_thinking=False)
    prefix = tokenizer.encode(prompt, add_special_tokens=False)
    target = tokenizer.encode(messages[-1]["content"], add_special_tokens=False) + [tokenizer.eos_token_id]
    if len(prefix) + len(target) > 1024:
        raise ValueError("Training example exceeds 1024 tokens")
    return prefix + target, [-100] * len(prefix) + target


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--checkpoint", type=Path, default=ROOT / "out/pretrain_fast_768.pth")
    p.add_argument("--data", type=Path, default=ROOT / "dataset/fitstreak_instruction_sft_v2.jsonl")
    p.add_argument("--output", type=Path, default=ROOT / "out/lora_fitstreak_sft_v2_r16_768.pth")
    p.add_argument("--epochs", type=int, default=8)
    p.add_argument("--batch-size", type=int, default=8)
    p.add_argument("--rank", type=int, default=16)
    p.add_argument("--lr", type=float, default=0.001)
    p.add_argument("--device", default="auto")
    p.add_argument("--threads", type=int, default=6)
    args = p.parse_args()
    if args.output.exists() or args.output.with_suffix(".json").exists():
        p.error("Output already exists; choose a new --output to preserve it.")
    if min(args.epochs, args.batch_size, args.rank, args.threads) < 1:
        p.error("Epochs, batch size, rank and threads must be positive.")
    random.seed(42)
    torch.manual_seed(42)
    torch.set_num_threads(args.threads)
    torch.set_num_interop_threads(1)
    device = ("cuda" if torch.cuda.is_available() else "cpu") if args.device == "auto" else args.device
    start = time.perf_counter()
    tokenizer = AutoTokenizer.from_pretrained(str(MODEL / "model"), local_files_only=True)
    rows = [encode(tokenizer, json.loads(line)) for line in args.data.read_text(encoding="utf-8").splitlines() if line.strip()]
    if not rows:
        p.error("Dataset is empty.")
    model = MiniMindForCausalLM(MiniMindConfig(hidden_size=768, num_hidden_layers=8, use_moe=False))
    state = torch.load(args.checkpoint, map_location="cpu", weights_only=True, mmap=True)
    for key in ("state_dict", "model"):
        if isinstance(state.get(key), dict):
            state = state[key]
            break
    for prefix in ("_orig_mod.", "module."):
        if state and all(k.startswith(prefix) for k in state):
            state = {k[len(prefix):]: v for k, v in state.items()}
    model.load_state_dict(state, strict=True)
    del state
    model.to(device).requires_grad_(False)
    apply_fitstreak_lora(model, rank=args.rank)
    model.train()
    trainable = [v for v in model.parameters() if v.requires_grad]
    optimizer = torch.optim.AdamW(trainable, lr=args.lr, weight_decay=0.01)
    steps = math.ceil(len(rows) / args.batch_size) * args.epochs
    print(f"Training {len(rows)} examples, {steps} steps, {sum(x.numel() for x in trainable):,} trainable parameters on {device}", flush=True)
    step, losses = 0, []
    for epoch in range(args.epochs):
        random.shuffle(rows)
        for offset in range(0, len(rows), args.batch_size):
            batch = rows[offset:offset + args.batch_size]
            width = max(len(ids) for ids, _ in batch)
            ids = torch.tensor([a + [tokenizer.pad_token_id or 0] * (width-len(a)) for a, _ in batch], device=device)
            labels = torch.tensor([b + [-100] * (width-len(b)) for _, b in batch], device=device)
            mask = torch.tensor([[1] * len(a) + [0] * (width-len(a)) for a, _ in batch], device=device)
            optimizer.zero_grad(set_to_none=True)
            hidden, _, _ = model.model(ids, attention_mask=mask, use_cache=False)
            targets = labels[:, 1:]
            selected = targets != -100
            logits = model.lm_head(hidden[:, :-1, :][selected])
            loss = F.cross_entropy(logits.float(), targets[selected])
            if not torch.isfinite(loss):
                raise RuntimeError("Non-finite loss; adapter was not saved.")
            loss.backward()
            torch.nn.utils.clip_grad_norm_(trainable, 1.0)
            step += 1
            scale = min(1.0, step / max(1, steps * 0.05)) * (0.2 + 0.8 * (1 + math.cos(math.pi * step / steps)) / 2)
            for group in optimizer.param_groups:
                group["lr"] = args.lr * scale
            optimizer.step()
            losses.append(loss.item())
            if step % 10 == 0 or step == steps:
                print(f"epoch={epoch+1} step={step}/{steps} loss={sum(losses[-10:])/len(losses[-10:]):.4f} elapsed={time.perf_counter()-start:.1f}s", flush=True)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    save_lora(model, str(args.output))
    manifest = {"base_sha256": digest(args.checkpoint), "dataset_sha256": digest(args.data), "targets": "attention-and-mlp",
                "rank": args.rank, "epochs": args.epochs, "examples": len(rows), "steps": steps,
                "learning_rate": args.lr, "device": device, "seconds": round(time.perf_counter()-start, 2),
                "last_10_mean_loss": sum(losses[-10:])/len(losses[-10:])}
    args.output.with_suffix(".json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Saved {args.output} in {manifest['seconds']}s", flush=True)


if __name__ == "__main__":
    main()
