'use strict';

const fs = require('node:fs');
const path = require('node:path');

function stageCheckpoint(source, destination) {
  if (!source) {
    if (!fs.existsSync(destination) || !fs.statSync(destination).isFile() || !fs.statSync(destination).size) {
      throw new Error('Set FITSTREAK_MINIMIND_ARTIFACT to the deployment artifact path.');
    }
    return;
  }
  const input = path.resolve(source);
  if (!fs.statSync(input).isFile() || !fs.statSync(input).size) throw new Error('Checkpoint artifact is empty.');
  if (input === path.resolve(destination)) return;
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  // Never replace an existing checkpoint.
  fs.copyFileSync(input, destination, fs.constants.COPYFILE_EXCL);
}

if (require.main === module) {
  try {
    stageCheckpoint(process.env.FITSTREAK_MINIMIND_ARTIFACT,
      path.join(__dirname, 'minimind-training', 'out', 'pretrain_fast_768.pth'));
    stageCheckpoint(process.env.FITSTREAK_MINIMIND_ADAPTER_ARTIFACT,
      path.join(__dirname, 'minimind-training', 'out', 'lora_fitstreak_sft_v2_r16_768.pth'));
    stageCheckpoint(process.env.FITSTREAK_MINIMIND_ADAPTER_MANIFEST,
      path.join(__dirname, 'minimind-training', 'out', 'lora_fitstreak_sft_v2_r16_768.json'));
    console.log('MiniMind base and FITSTREAK adapter artifacts are staged.');
  } catch (error) {
    console.error('MiniMind staging failed:', error.message);
    process.exitCode = 1;
  }
}
module.exports = { stageCheckpoint };
