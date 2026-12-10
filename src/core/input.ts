/** Keyboard + mouse state, with per-frame "pressed" edges. */
export class Input {
  private down = new Set<string>();
  private pressedSet = new Set<string>();
  mouseX = 0;
  mouseY = 0;
  mouseDown = [false, false, false];
  private mousePressedArr = [false, false, false];
  private mouseReleasedArr = [false, false, false];
  /** When true, game ignores gameplay input (UI panel open). */
  uiCapture = false;

  constructor(target: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      // writing in the notebook is not walking
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT') && k !== 'escape') return;
      if (k === 'tab' || k === ' ') e.preventDefault();
      if (!this.down.has(k)) this.pressedSet.add(k);
      this.down.add(k);
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => {
      this.down.clear();
      this.mouseDown = [false, false, false];
    });
    target.addEventListener('mousemove', (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
    });
    target.addEventListener('mousedown', (e) => {
      if (e.button > 2) return;
      this.mouseDown[e.button] = true;
      this.mousePressedArr[e.button] = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button > 2) return;
      this.mouseDown[e.button] = false;
      this.mouseReleasedArr[e.button] = true;
    });
    target.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  isDown(k: string) {
    return this.down.has(k);
  }
  pressed(k: string) {
    return this.pressedSet.has(k);
  }
  mousePressed(b: number) {
    return this.mousePressedArr[b];
  }
  mouseReleased(b: number) {
    return this.mouseReleasedArr[b];
  }
  /** Call at end of each frame. */
  endFrame() {
    this.pressedSet.clear();
    this.mousePressedArr = [false, false, false];
    this.mouseReleasedArr = [false, false, false];
  }
}
