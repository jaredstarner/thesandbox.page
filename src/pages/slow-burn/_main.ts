import { letterText } from './_letter';

type Tool = 'write' | 'match' | 'blow';

const HINTS: Record<Tool, string> = {
  write: 'Type on the sheet. Every word on it is real, selectable text.',
  match: 'Press and hold to strike a match and hold it to the paper.',
  blow: 'Press and drag to blow on the flames. Small ones go out.',
};

export function start(root: HTMLElement) {
  const letter = root.querySelector<HTMLElement>('[data-letter]');
  const hint = root.querySelector<HTMLElement>('[data-hint]');
  if (!letter || !hint) return;

  letter.textContent = letterText(new Date());

  const setTool = (tool: Tool) => {
    root.dataset.tool = tool;
    hint.textContent = HINTS[tool];
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-tool-btn]')) {
      b.setAttribute('aria-pressed', String(b.dataset.toolBtn === tool));
    }
  };
  for (const b of root.querySelectorAll<HTMLButtonElement>('[data-tool-btn]')) {
    b.addEventListener('click', () => setTool(b.dataset.toolBtn as Tool));
  }
}
