FROM node:22-bookworm-slim
WORKDIR /app

# The deployment owner supplies the real checkpoint in the build context.
# Copy it before installing dependencies so a missing artifact fails the build.
COPY minimind-training/out/pretrain_fast_768.pth minimind-training/out/pretrain_fast_768.pth
COPY minimind-training/out/lora_fitstreak_sft_v2_r16_768.pth minimind-training/out/lora_fitstreak_sft_v2_r16_768.pth
COPY minimind-training/out/lora_fitstreak_sft_v2_r16_768.json minimind-training/out/lora_fitstreak_sft_v2_r16_768.json
COPY minimind-training/minimind/model/__init__.py minimind-training/minimind/model/model_minimind.py minimind-training/minimind/model/model_lora.py minimind-training/minimind/model/fitstreak_lora.py minimind-training/minimind/model/tokenizer.json minimind-training/minimind/model/tokenizer_config.json minimind-training/minimind/model/
COPY minimind-requirements.txt ./
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv libgomp1 \
    && python3 -m venv /opt/minimind \
    && /opt/minimind/bin/pip install --no-cache-dir torch==2.6.0 --index-url https://download.pytorch.org/whl/cpu \
    && /opt/minimind/bin/pip install --no-cache-dir -r minimind-requirements.txt \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json server.js managed-minimind.js minimind-adapter.js minimind-inference.py mcp-adapter.js mcp-contracts.js ./
COPY index.html styles.css store.js app.js product.js ./
ENV NODE_ENV=production PORT=8000 FITSTREAK_HOST=0.0.0.0 FITSTREAK_MINIMIND_PYTHON=/opt/minimind/bin/python
USER node
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=180s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/coach/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
