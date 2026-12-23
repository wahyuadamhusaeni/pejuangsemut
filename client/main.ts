import '@fontsource/baloo-2/latin-400.css';
import '@fontsource/baloo-2/latin-500.css';
import '@fontsource/baloo-2/latin-600.css';
import '@fontsource/baloo-2/latin-700.css';
import '@fontsource/baloo-2/latin-800.css';
import '@fontsource/nunito/latin-400.css';
import '@fontsource/nunito/latin-600.css';
import '@fontsource/nunito/latin-700.css';
import '@fontsource/nunito/latin-800.css';
import './styles.css';
import { App } from './app.ts';

function showFatalError(message: string): void {
  const root = document.getElementById('ui-root');
  if (!root) return;
  root.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'fatal-error';
  const title = document.createElement('h1');
  title.textContent = '🐜 Aduh, Pejuang Semut gagal dimuat';
  const text = document.createElement('p');
  text.textContent = message;
  const btn = document.createElement('button');
  btn.className = 'btn btn-primary';
  btn.type = 'button';
  btn.textContent = '🔄 Muat Ulang';
  btn.addEventListener('click', () => location.reload());
  box.append(title, text, btn);
  root.appendChild(box);
}

async function main(): Promise<void> {
  try {
    const app = new App();
    await app.boot();
  } catch (err) {
    console.error('[pejuang-semut] gagal boot:', err);
    showFatalError(
      'Browser-mu mungkin belum mendukung WebGL/Canvas yang dibutuhkan PixiJS. Coba perbarui browser atau aktifkan akselerasi hardware, lalu muat ulang halaman.',
    );
  }
}

void main();
