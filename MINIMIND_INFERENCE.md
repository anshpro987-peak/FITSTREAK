# FITSTREAK MiniMind

Node starts and monitors the Python inference process on a loopback port. The
browser calls `/api/coach`. Node computes activity totals and supplies a compact
summary and recent entries to the model. Generated text never saves activities.
The existing activity form handles confirmation.

## Model artifacts

The base is `minimind-training/out/pretrain_fast_768.pth`, a dense 8-layer,
768-hidden MiniMind checkpoint. The FITSTREAK adapter is
`minimind-training/out/lora_fitstreak_sft_v2_r16_768.pth` with its matching `.json`
manifest. The service checks the base SHA-256 against the manifest and loads all
LoRA tensors strictly. The base is never modified. If no adapter is present,
local inference uses the base model and labels it pretrained. An explicitly
configured adapter with missing or mismatched files fails startup.

`FITSTREAK_MINIMIND_ADAPTER` can point to another adapter with a same-stem
manifest. Other operator overrides include `FITSTREAK_MINIMIND_CHECKPOINT`,
`FITSTREAK_MINIMIND_PYTHON`, `FITSTREAK_MINIMIND_CONFIG`,
`FITSTREAK_TORCH_THREADS`, and `FITSTREAK_MINIMIND_STARTUP_MS`.

## Local startup

Use an environment with PyTorch and the packages in
`minimind-requirements.txt`. The managed launcher discovers `.venv-minimind`.
Place the private artifacts at the paths above and run:

```powershell
$env:PORT = "8002"
npm start
```

Open `http://127.0.0.1:8002`. `/api/coach/health` reports readiness. CPU latency
depends on the host. `FITSTREAK_MINIMIND_TIMEOUT_MS` controls the Node timeout.

## Training and evaluation

The script builds fictional, prompt-aligned examples and trains only the LoRA
parameters. It refuses to replace an existing output. Run from the project root:

```powershell
& .\.venv-minimind\Scripts\python.exe minimind-training/scripts/build_fitstreak_sft.py
& .\.venv-minimind\Scripts\python.exe minimind-training/scripts/train_fitstreak_sft.py --epochs 8 --batch-size 8 --rank 16 --lr 0.001 --threads 6
node minimind-training/scripts/smoke_fitstreak_model.cjs
```

For a GPU use the same scripts with `--device cuda --batch-size 8`. For another
run specify a new `--output` path. The smoke test starts a real managed model
and sends fictional requests through the Node coach endpoint. It writes its
results once to `minimind-training/evaluation/fitstreak_guarded_quality_smoke.json` and
returns a failing exit code when basic checks fail. Review the actual responses
for coherence and factual accuracy. Move the previous report to a new filename
before rerunning. These checks do not establish general model quality.

## Container preparation

The Dockerfile packages the base, adapter, manifest, tokenizer and CPU runtime.
The artifacts are excluded from Git. Stage private files in the build context
before `npm run deploy:build`. Optional source variables are
`FITSTREAK_MINIMIND_ARTIFACT`, `FITSTREAK_MINIMIND_ADAPTER_ARTIFACT`, and
`FITSTREAK_MINIMIND_ADAPTER_MANIFEST`. Staging refuses to overwrite an existing
destination. No deployment is performed by the staging step.

Use a host that supports a long-running process and sufficient RAM for
PyTorch. Static hosting cannot run the service. Verify latency, memory and
health on the target host. The small synthetic dataset and LoRA adapter do not
make the model production-grade. Generated replies can still be irrelevant or
incorrect. Verify important figures against the dashboard.
