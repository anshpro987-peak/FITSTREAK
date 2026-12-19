'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

async function startManagedMiniMind() {
  const checkpoint = path.resolve(process.env.FITSTREAK_MINIMIND_CHECKPOINT ||
    path.join(__dirname, 'minimind-training', 'out', 'pretrain_fast_768.pth'));
  if (!fs.existsSync(checkpoint) || !fs.statSync(checkpoint).isFile()) {
    throw new Error('MiniMind checkpoint is missing: ' + checkpoint);
  }
  const localPython = path.join(__dirname, '.venv-minimind',
    process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const python = process.env.FITSTREAK_MINIMIND_PYTHON ||
    (fs.existsSync(localPython) ? localPython : process.platform === 'win32' ? 'python' : 'python3');
  const startupMs = Number(process.env.FITSTREAK_MINIMIND_STARTUP_MS || 180000);
  let child, timer, stopped = false, port = 0, attempts = 0;

  function launch(requestedPort) {
    return new Promise((resolve, reject) => {
      const args = [path.join(__dirname, 'minimind-inference.py'), '--checkpoint', checkpoint,
        '--port', String(requestedPort)];
      if (process.env.FITSTREAK_MINIMIND_CONFIG) args.push('--config', process.env.FITSTREAK_MINIMIND_CONFIG);
      child = spawn(python, args, { cwd: __dirname, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      const running = child;
      let ready = false, output = '', errors = '';
      const timeout = setTimeout(() => {
        running.kill(); reject(new Error('MiniMind startup timed out.'));
      }, startupMs);
      running.stdout.on('data', chunk => {
        output = (output + chunk.toString()).slice(-4096);
        const match = output.match(/MINIMIND_READY (\d+)/);
        if (!ready && match) {
          ready = true; clearTimeout(timeout); resolve(Number(match[1]));
        }
      });
      running.stderr.on('data', chunk => { errors = (errors + chunk.toString()).slice(-2000); });
      running.once('error', error => { clearTimeout(timeout); reject(error); });
      running.once('exit', (code, signal) => {
        clearTimeout(timeout);
        if (!ready) reject(new Error('MiniMind startup failed (' + (code ?? signal) + '). ' + errors.trim()));
        else if (!stopped) scheduleRestart();
      });
    });
  }
  function scheduleRestart() {
    if (stopped) return;
    const delay = Math.min(30000, 2000 * (2 ** Math.min(attempts++, 4)));
    console.error('MiniMind stopped; retrying in ' + delay + ' ms.');
    timer = setTimeout(async () => {
      try { await launch(port); attempts = 0; }
      catch (error) { console.error(error.message); scheduleRestart(); }
    }, delay);
    timer.unref();
  }
  port = await launch(0);
  return {
    url: 'http://127.0.0.1:' + port,
    stop() { stopped = true; clearTimeout(timer); child?.kill(); }
  };
}

module.exports = { startManagedMiniMind };
