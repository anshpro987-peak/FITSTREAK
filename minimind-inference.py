"""Local MiniMind inference for FITSTREAK. No training is performed here."""
import argparse
import hashlib
import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MODEL_ROOT = ROOT / "minimind-training" / "minimind"


class MiniMindEngine:
    def __init__(self, checkpoint, tokenizer_dir, device="auto", config_path=None, adapter_path=None):
        import torch
        from transformers import AutoTokenizer

        sys.path.insert(0, str(MODEL_ROOT))
        from model.model_minimind import MiniMindConfig, MiniMindForCausalLM

        settings = {"hidden_size": 768, "num_hidden_layers": 8, "use_moe": False}
        if config_path:
            settings.update(json.loads(Path(config_path).read_text(encoding="utf-8")))
        if settings["hidden_size"] != 768 or settings["num_hidden_layers"] != 8 or settings["use_moe"]:
            raise ValueError("Expected the 8-layer, hidden-size-768 dense MiniMind configuration.")
        if device == "auto":
            device = "cuda" if torch.cuda.is_available() else "cpu"
        if device == "cpu":
            threads = int(os.environ.get("FITSTREAK_TORCH_THREADS", min(8, os.cpu_count() or 1)))
            torch.set_num_threads(max(1, threads))
            torch.set_num_interop_threads(1)
        self.device = torch.device(device)
        self.tokenizer = AutoTokenizer.from_pretrained(str(tokenizer_dir), local_files_only=True)
        model = MiniMindForCausalLM(MiniMindConfig(**settings))
        # Memory mapping avoids eagerly duplicating a modern checkpoint in RAM.
        try:
            state = torch.load(checkpoint, map_location="cpu", weights_only=True, mmap=True)
        except RuntimeError as error:
            if "mmap" not in str(error).lower():
                raise
            state = torch.load(checkpoint, map_location="cpu", weights_only=True)
        if isinstance(state, dict):
            for name in ("state_dict", "model"):
                if isinstance(state.get(name), dict):
                    state = state[name]
                    break
        if not isinstance(state, dict):
            raise ValueError("Checkpoint must contain a model state dictionary.")
        for prefix in ("_orig_mod.", "module."):
            if state and all(key.startswith(prefix) for key in state):
                state = {key[len(prefix):]: value for key, value in state.items()}
        model.load_state_dict(state, strict=True)
        del state
        self.model = model.eval().to(self.device)
        self.model_name = "minimind-768"
        if adapter_path:
            manifest_path = Path(adapter_path).with_suffix(".json")
            if not manifest_path.is_file():
                raise ValueError("The MiniMind adapter requires its matching training manifest.")
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            checksum = hashlib.sha256()
            with open(checkpoint, "rb") as base_file:
                for chunk in iter(lambda: base_file.read(1024 * 1024), b""):
                    checksum.update(chunk)
            if checksum.hexdigest() != manifest.get("base_sha256"):
                raise ValueError("The MiniMind adapter was trained against a different base checkpoint.")
            adapter = torch.load(adapter_path, map_location="cpu", weights_only=True)
            a_keys = [k for k in adapter if k.endswith(".lora.A.weight")]
            if not a_keys:
                raise ValueError("The MiniMind adapter has no LoRA weights.")
            rank = adapter[a_keys[0]].shape[0]
            if manifest.get("targets") == "attention-and-mlp":
                from model.fitstreak_lora import apply_fitstreak_lora
                apply_fitstreak_lora(self.model, rank=rank)
            else:
                from model.model_lora import apply_lora
                apply_lora(self.model, rank=rank)
            expected = set()
            for name, module in self.model.named_modules():
                if hasattr(module, "lora"):
                    keys = module.lora.state_dict().keys()
                    expected.update(f"{name}.lora.{key}" for key in keys)
            if set(adapter) != expected:
                raise ValueError("MiniMind adapter does not match the model's LoRA layers.")
            for name, module in self.model.named_modules():
                if hasattr(module, "lora"):
                    prefix = f"{name}.lora."
                    module.lora.load_state_dict({k[len(prefix):]: v for k, v in adapter.items() if k.startswith(prefix)}, strict=True)
            self.model.eval()
            self.model_name = "minimind-768-fitstreak"
        if self.device.type == "cuda":
            self.model.half()
        self.parameters = sum(p.numel() for p in self.model.parameters())
        self.lock = threading.Lock()
        print(f"MiniMind loaded: {self.parameters:,} parameters on {self.device}", flush=True)

    def complete(self, messages, max_tokens=128):
        import torch

        messages = list(messages)
        with self.lock, torch.inference_mode():
            while True:
                prompt = self.tokenizer.apply_chat_template(
                    messages, tokenize=False, add_generation_prompt=True, open_thinking=False
                )
                inputs = self.tokenizer(prompt, return_tensors="pt", add_special_tokens=False)
                if inputs.input_ids.shape[-1] <= 2048 - max_tokens:
                    break
                if len(messages) <= 2:
                    raise ValueError("The conversation exceeds the model input window.")
                # Keep the system instructions and most recent user turn.
                del messages[1]
            inputs = inputs.to(self.device)
            prompt_length = inputs.input_ids.shape[-1]
            output = self.model.generate(
                inputs=inputs.input_ids, attention_mask=inputs.attention_mask,
                max_new_tokens=max_tokens, do_sample=False, use_cache=True,
                repetition_penalty=1.1, eos_token_id=self.tokenizer.eos_token_id
            )
            return self.tokenizer.decode(output[0, prompt_length:], skip_special_tokens=True).strip()


def make_handler(engine):
    class Handler(BaseHTTPRequestHandler):
        def reply(self, status, data):
            body = json.dumps(data, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path != "/health":
                self.reply(404, {"error": "Not found."})
                return
            self.reply(200, {"status": "ready", "model": engine.model_name, "parameters": engine.parameters})

        def do_POST(self):
            if self.path != "/v1/chat/completions":
                self.reply(404, {"error": "Not found."})
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if not 0 < length <= 65536:
                    raise ValueError("Invalid request size.")
                body = json.loads(self.rfile.read(length))
                messages = body.get("messages")
                if not isinstance(messages, list) or not 1 <= len(messages) <= 21:
                    raise ValueError("Invalid messages.")
                for message in messages:
                    if (not isinstance(message, dict) or message.get("role") not in ("system", "user", "assistant")
                            or not isinstance(message.get("content"), str) or not message["content"].strip()
                            or len(message["content"]) > 12000):
                        raise ValueError("Invalid message.")
                tokens = body.get("max_tokens", 128)
                if type(tokens) is not int or not 1 <= tokens <= 160:
                    raise ValueError("Invalid token limit.")
                content = engine.complete(messages, tokens)
                if not content:
                    self.reply(502, {"error": "The model returned an empty response."})
                    return
                self.reply(200, {"model": engine.model_name, "choices": [
                    {"message": {"role": "assistant", "content": content}, "finish_reason": "stop"}
                ]})
            except (ValueError, TypeError, AttributeError, json.JSONDecodeError):
                self.reply(400, {"error": "Invalid inference request."})
            except Exception:
                self.reply(502, {"error": "Inference failed."})

        def log_message(self, fmt, *args):
            pass

    return Handler


def main():
    parser = argparse.ArgumentParser(description="Run the local FITSTREAK MiniMind service.")
    parser.add_argument("--checkpoint", default=os.environ.get("FITSTREAK_MINIMIND_CHECKPOINT"))
    parser.add_argument("--tokenizer", default=str(MODEL_ROOT / "model"))
    parser.add_argument("--config", help="Optional JSON MiniMindConfig overrides from the training run.")
    default_adapter = ROOT / "minimind-training" / "out" / "lora_fitstreak_sft_v2_r16_768.pth"
    parser.add_argument("--adapter", default=os.environ.get("FITSTREAK_MINIMIND_ADAPTER") or
                        (str(default_adapter) if default_adapter.is_file() else None))
    parser.add_argument("--device", default="auto", help="auto, cpu, or cuda:0")
    parser.add_argument("--port", type=int, default=8998)
    args = parser.parse_args()
    if not args.checkpoint or not Path(args.checkpoint).is_file():
        parser.error("Supply the existing checkpoint with --checkpoint or FITSTREAK_MINIMIND_CHECKPOINT.")
    if args.adapter and not Path(args.adapter).is_file():
        parser.error("The configured MiniMind adapter does not exist.")
    engine = MiniMindEngine(args.checkpoint, args.tokenizer, args.device, args.config, args.adapter)
    server = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(engine))
    print(f"MINIMIND_READY {server.server_address[1]}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
