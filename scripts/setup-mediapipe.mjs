// Copies the MediaPipe WASM runtime into public/ and downloads the face model if it is missing.
// Runs automatically before "npm run dev" and "npm run build". Run it by hand with: npm run setup
import { cpSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'mediapipe');
const quiet = process.argv.includes('--quiet');
const log = (...a) => { if (!quiet) console.log(...a); };

const wasmSrc = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
if (!existsSync(wasmSrc)) {
  console.error('MediaPipe is not installed yet. Run: npm install');
  process.exit(1);
}
mkdirSync(join(out, 'wasm'), { recursive: true });
cpSync(wasmSrc, join(out, 'wasm'), { recursive: true });
log('MediaPipe runtime copied to public/mediapipe/wasm');

const modelPath = join(out, 'face_landmarker.task');
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

if (existsSync(modelPath) && statSync(modelPath).size > 1_000_000) {
  log('Face model already present.');
} else {
  try {
    const res = await fetch(MODEL_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    writeFileSync(modelPath, Buffer.from(await res.arrayBuffer()));
    console.log('Downloaded the face model to public/mediapipe/face_landmarker.task');
  } catch (err) {
    console.warn('\nCould not download the face model automatically (' + err.message + ').');
    console.warn('Download this file in your browser and save it as public/mediapipe/face_landmarker.task :');
    console.warn(MODEL_URL + '\n');
  }
}
