const limit = 220;
const boundary =
  'p,li,dt,dd,blockquote,table,td,th,tr,[role="row"],[role="cell"],[role="gridcell"],[role="heading"],h1,h2,h3,h4,h5,h6,figcaption,pre,article,section,br,hr,button,input,textarea,select,video,svg,canvas,[contenteditable]';

function inline(el: Element) {
  if (el.matches(boundary)) return false;
  const display = getComputedStyle(el).display;
  return display === 'inline' || display === 'contents';
}

// Walk out from the actual selection. A block boundary ends the excerpt even
// when the heading or table cell contains just one word.
function surrounding(node: Node, offset: number, before: boolean) {
  let text = '';
  let budget = 96;
  function visit(child: Node): boolean {
    if (--budget < 0 || text.length >= limit * 2) return false;
    if (child instanceof Text) {
      text = before ? child.data.slice(-limit * 2) + text : text + child.data.slice(0, limit * 2);
    } else if (child instanceof Element) {
      if (
        child.matches('script,style,noscript,template,[hidden],[aria-hidden="true"]') ||
        getComputedStyle(child).display === 'none'
      )
        return true;
      if (!inline(child) || getComputedStyle(child).visibility !== 'visible') return false;
      return siblings(before ? child.lastChild : child.firstChild);
    }
    return true;
  }
  function siblings(child: Node | null): boolean {
    while (child) {
      if (!visit(child)) return false;
      child = before ? child.previousSibling : child.nextSibling;
    }
    return true;
  }
  if (node instanceof Text) {
    text = before
      ? node.data.slice(Math.max(0, offset - limit * 2), offset)
      : node.data.slice(offset, offset + limit * 2);
  } else if (!siblings(node.childNodes.item(before ? offset - 1 : offset))) return text;
  while (node.parentElement && (!(node instanceof Element) || inline(node))) {
    if (!siblings(before ? node.previousSibling : node.nextSibling)) break;
    node = node.parentElement;
  }
  return text;
}

// The dictionary, selection and saved review can come from different lookups.
export function matchingContext(word: string, context?: string) {
  if (!context || !word.trim()) return;
  const normalize = (s: string) =>
    s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  const candidate = normalize(context);
  const needle = normalize(word);
  if (candidate === needle || !candidate.includes(needle)) return;
  // A lookup inside the card can also be a substring of the previous term.
  if (/^[a-z]+$/.test(needle) && !candidate.match(/\w+/g)?.includes(needle)) return;
  // Adjacent cells copied as one string often contain many fused labels.
  if ((context.match(/[a-z][A-Z]/g)?.length ?? 0) >= 4) return;
  return context;
}

export function selectionContext(range: Range, selected: string): string | undefined {
  const word = selected.replace(/\s+/g, ' ').trim();
  if (!word || word.length >= limit || range.collapsed) return;
  const lead = surrounding(range.startContainer, range.startOffset, true);
  const tail = surrounding(range.endContainer, range.endOffset, false);
  const raw = range.toString();
  const left = (lead + (/^\s/.test(raw) ? ' ' : ''))
    .replace(/\s+/g, ' ')
    .split(/[.!?]\s/)
    .at(-1)!
    .trimStart();
  const right = ((/\s$/.test(raw) ? ' ' : '') + tail)
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s/)[0]
    .trimEnd();
  const space = limit - word.length;
  const leftSize = Math.min(left.length, Math.max(Math.floor(space / 2), space - right.length));
  const rightSize = space - leftSize;
  const prefix =
    left.length <= leftSize
      ? left
      : leftSize > 1
        ? '…' + left.slice(1 - leftSize).replace(/^\S*\s/, '')
        : '';
  const suffix =
    right.length <= rightSize
      ? right
      : rightSize > 1
        ? right.slice(0, rightSize - 1).replace(/\s\S*$/, '') + '…'
        : '';
  if (/[\p{L}\p{N}]/u.test(prefix + suffix)) return matchingContext(word, prefix + word + suffix);
}
