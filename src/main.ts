import { Game } from './game/game';
import { UI } from './ui/ui';
import { audio } from './core/audio';
import { wipeProfile } from './game/profile';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const game = new Game(canvas);
game.ui = new UI(game);
(window as unknown as { game: Game }).game = game;
(window as unknown as { audio: typeof audio }).audio = audio;

const title = document.getElementById('title')!;
let started = false;
function begin(e?: Event) {
  if (started) return;
  if (e && (e as KeyboardEvent).key === 'Delete') { wipeProfile(); location.reload(); return; }
  started = true;
  audio.init();
  title.classList.add('gone');
  setTimeout(() => title.remove(), 3000);
  game.loadTown('home');
  game.fade.a = 1;
  game.fadeTo(0, 0.25);
}
title.addEventListener('click', () => begin());
window.addEventListener('keydown', (e) => { if (!started && (e.key === 'Enter' || e.key === ' ' || e.key === 'Delete')) begin(e); });

let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  game.update(dt);
  game.render();
  game.input.endFrame();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
