import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const procs = [];

function run(name, cmd, args, extraEnv = {}) {
  const p = spawn(cmd, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: isWin,
    env: { ...process.env, ...extraEnv },
  });
  const prefix = `[${name}] `;
  const pipe = (stream, out) => {
    let buf = '';
    stream.on('data', (d) => {
      buf += d.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? '';
      for (const l of lines) out.write(prefix + l + '\n');
    });
  };
  pipe(p.stdout, process.stdout);
  pipe(p.stderr, process.stderr);
  p.on('exit', (code) => {
    if (code !== 0 && code !== null) console.error(`${prefix}exit with code ${code}`);
  });
  procs.push(p);
  return p;
}

run('server', 'node', ['--watch', 'server/index.ts']);
run('client', 'npx', ['vite']);

const stop = () => {
  for (const p of procs) {
    try {
      if (isWin) spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { stdio: 'ignore', shell: true });
      else p.kill('SIGTERM');
    } catch {}
  }
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
