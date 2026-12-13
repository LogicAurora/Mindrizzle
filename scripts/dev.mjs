import { spawn } from 'node:child_process';

const isWindows = process.platform === 'win32';
const spawnOptions = { shell: isWindows, stdio: 'inherit' };
const children = [];
let isStopping = false;

const stopServices = (signal, exitCode = 0) => {
  if (isStopping) return;
  isStopping = true;
  process.exitCode = exitCode;
  children.forEach((child) => child.kill(signal));
};

process.once('SIGINT', () => stopServices('SIGINT'));
process.once('SIGTERM', () => stopServices('SIGTERM'));

const wasmBuild = spawn(
  'wasm-pack',
  ['build', 'src-wasm', '--out-dir', 'pkg', '--target', 'bundler', '--profiling'],
  spawnOptions,
);
children.push(wasmBuild);

const buildExitCode = await new Promise((resolve, reject) => {
  wasmBuild.once('error', reject);
  wasmBuild.once('exit', resolve);
});

children.splice(children.indexOf(wasmBuild), 1);
if (!isStopping) {
  if (buildExitCode !== 0) throw new Error(`WASM 构建失败，状态码 ${buildExitCode}`);

  const rsw = spawn('rsw', ['watch'], spawnOptions);
  const vite = spawn('vite', [], spawnOptions);
  children.push(rsw, vite);

  children.forEach((child) => {
    child.once('error', (error) => {
      console.error(error);
      stopServices('SIGTERM', 1);
    });
    child.once('exit', (code) => {
      if (!isStopping) stopServices('SIGTERM', code ?? 1);
    });
  });
}
