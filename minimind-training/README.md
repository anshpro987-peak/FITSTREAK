# FITSTREAK MiniMind Training Workspace

This directory is isolated from the FITSTREAK runtime. It contains a local clone of the official MiniMind repository, a synthetic fitness-coaching SFT dataset, LoRA training wrapper, and evaluation suite.

## What is included

- `minimind/`: official MiniMind repository clone.
- `scripts/build_fitness_dataset.py`: creates synthetic SFT examples and evaluation scenarios.
- `scripts/train_fitstreak_lora.py`: invokes official `trainer/train_lora.py`.
- `scripts/evaluate_fitstreak.py`: compares a rule-based baseline with a server-backed coach.
- `dataset/fitness_coaching_sft.jsonl`: generated synthetic training examples.
- `evaluation/fitness_coach_eval.jsonl`: generated evaluation scenarios.

No real user activity records are included.

## Hardware result

The current machine has CPU-only PyTorch:

```text
torch 2.15.0+cpu
cuda False
device none
```

No GPU was available, so MiniMind training was not performed. This is not a successful training claim.

## Reproduce dataset

```powershell
python scripts/build_fitness_dataset.py
```

## Train LoRA

Prerequisites:

1. Install MiniMind requirements in a GPU environment.
2. Obtain or train a compatible MiniMind base checkpoint.
3. Place the base checkpoint at `minimind-training/out/full_sft_768.pth` or pass another `--from-weight` name.
4. Run:

```powershell
python scripts/train_fitstreak_lora.py --device cuda:0 --epochs 10 --batch-size 32 --lora-rank 16
```

The wrapper invokes the official `trainer/train_lora.py` and writes the LoRA checkpoint to `minimind-training/out/`.

Do not overwrite existing checkpoints. The default LoRA name is `lora_fitstreak`.

## Evaluate

Start FITSTREAK server in provider mode or development-demo mode:

```powershell
node ..\server.js
```

Then:

```powershell
python scripts/evaluate_fitstreak.py --mode server --url http://127.0.0.1:8000/api/coach
python scripts/evaluate_fitstreak.py --mode rule-based --output evaluation/rule-based-results.json
```

The evaluator uses the same scenarios for both modes and reports deterministic checks for:

- Required values.
- Forbidden medical/calorie claims.
- Draft correctness.
- Context accuracy.

A trained MiniMind checkpoint can be evaluated by pointing the FITSTREAK server at its OpenAI-compatible endpoint.

## Required configuration

- `FITSTREAK_AI_BASE_URL`
- `FITSTREAK_AI_API_KEY`
- `FITSTREAK_AI_MODEL`
- `FITSTREAK_AI_TIMEOUT_MS`

The server keeps credentials out of frontend JavaScript.

## MiniMind inference server security

The official MiniMind server is a separate training-workspace service. It now:

- Requires `MINIMIND_API_KEY` via `Authorization: Bearer`.
- Applies a process-local per-IP rate limit (`MINIMIND_RATE_LIMIT`, default 30/minute).
- Binds to `127.0.0.1` by default.
- Requires an explicit host override and reverse proxy for remote access.

Start it with:

```powershell
$env:MINIMIND_API_KEY="server-only-minimind-secret"
$env:MINIMIND_RATE_LIMIT="30"
python minimind/scripts/serve_openai_api.py --load_from ../model --host 127.0.0.1
```

Do not expose the MiniMind server directly to the internet.
