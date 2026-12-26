import { useRouter } from 'next/router';
import { useEffect, useRef, useState } from 'react';

// a section counts as reached when its title gets here, just under the navigation bar
const READING_LINE = 120;
// the page line, in pixels from the left edge of the content: trunk, then the curve up to the stop
const TRUNK = 17;
const STOP = 36;
const BEND = 14;

/** Where the reader is among `tops` (the titles' positions in the page): the last one reached, and how far to the next. */
function progress(tops) {
  const end = document.documentElement.scrollHeight - window.innerHeight;
  const y = window.scrollY + 1;
  if (end < 8) return { here: 0, share: 0 };
  const at = tops.map((top) => top - READING_LINE);
  // the last sections may never get to the top: share what is left of the scroll among them
  const reachable = at.filter((top) => top < end).length;
  const from = reachable ? Math.max(at[reachable - 1], 0) : 0;
  for (let i = reachable; i < at.length; i++) at[i] = from + ((end - from) * (i - reachable + 1)) / (at.length - reachable);
  const here = at.filter((top) => top <= y).length - 1;
  if (here + 1 >= at.length) return { here, share: 0 };
  const start = here < 0 ? 0 : at[here];
  return { here, share: Math.min(Math.max((y - start) / Math.max(at[here + 1] - start, 1), 0), 1) };
}

const mark = (el, i, here) => {
  el.dataset.stop = i < here ? 'past' : i === here ? 'here' : 'ahead';
};
const along = (points, { here, share }, start) => {
  const from = here < 0 ? start : points[here];
  return from + (here + 1 < points.length ? (points[here + 1] - from) * share : 0);
};

/**
 * An index drawn as a line: fills the trunk and marks the entries (`items`, each `bend` pixels above its curve).
 * It follows the mouse while it is on the list (`pointer`, its height in the window), `resting` otherwise.
 * The look is in lineo-theme.css.
 */
function drawIndex(list, items, bend, pointer, resting) {
  const top = list.getBoundingClientRect().top - list.scrollTop;
  const bends = items.map((item) => item.getBoundingClientRect().top - top + bend);
  const last = bends[bends.length - 1];
  let { here, filled } = pointer === null ? resting(bends) : {};
  if (pointer !== null) {
    const y = pointer - top;
    here = bends.filter((start) => start <= y).length - 1;
    filled = Math.min(Math.max(y, 0), last);
  }
  items.forEach((item, i) => mark(item, i, here));
  drawTrunk(list, filled, bends[0], last);
  return { top, bends, here, filled };
}

function drawTrunk(list, filled, start, end) {
  list.style.setProperty('--line-y', `${filled}px`);
  list.style.setProperty('--line-start', `${start}px`);
  list.style.setProperty('--line-end', `${end}px`);
}

/**
 * Second level: the entries of a section are on a line of their own, which only lights up while the current entry is
 * in that section; the main line stops there, or passes by. `sectionOf` gives an entry's section (null for a section).
 */
function drawLevels(list, items, sectionOf, { bends, here, filled }, drawBranch) {
  const bendOf = (item) => bends[items.indexOf(item)];
  const sections = items.filter((item) => !sectionOf(item));
  const pagesOf = (section) => items.filter((item) => sectionOf(item) === section);
  const at = items[here];
  const current = at && (sectionOf(at) ?? (pagesOf(at).length ? at : null));
  drawTrunk(list, current ? Math.min(filled, bendOf(current)) : filled, bends[0], bendOf(sections[sections.length - 1]));
  sections.forEach((section) => {
    const pages = pagesOf(section);
    if (!pages.length) return;
    if (section !== current) pages.forEach((page) => mark(page, 1, 0));
    drawBranch(section, pages, bendOf, section === current ? filled : -1);
  });
}

const TOC = '.nextra-toc ul';
const SIDEBAR = '.nextra-sidebar-container .nextra-menu-desktop';

/** "On This Page": rests where the reader is. */
function drawToc(pointer) {
  const list = document.querySelector(TOC);
  if (!list) return;
  const stops = [...list.querySelectorAll('a[href^="#"]')]
    .map((a) => ({ item: a.parentElement, heading: document.getElementById(decodeURIComponent(a.hash.slice(1))) }))
    .filter((s) => s.heading);
  if (!stops.length) return;
  const items = stops.map((s) => s.item);
  const drawn = drawIndex(list, items, 1, pointer, (bends) => {
    const where = progress(stops.map((s) => s.heading.getBoundingClientRect().top + window.scrollY));
    return { here: where.here, filled: along(bends, where, 0) };
  });
  // the list is flat: a subsection belongs to the last section before it
  const sections = new Map();
  let section = null;
  stops.forEach(({ item, heading }) => {
    const sub = heading.tagName !== 'H2' && section !== null;
    sections.set(item, sub ? section : null);
    if (heading.tagName === 'H2') section = item;
    if (sub) item.dataset.sub = '';
    else delete item.dataset.sub;
  });
  drawLevels(list, items, (item) => sections.get(item), drawn, (parent, pages, bendOf, filled) => {
    // so its line is made of pieces, one per subsection, from the section's stop down
    let from = bendOf(parent) + 13;
    pages.forEach((page) => {
      const length = bendOf(page) - from;
      page.style.setProperty('--piece', `${length}px`);
      // when full, also the pixel that overlaps the bend
      const read = filled - from >= length ? length + 1 : Math.max(filled - from, 0);
      page.style.setProperty('--piece-y', `${read}px`);
      from = bendOf(page);
    });
  });
}

/**
 * The sidebar: sections, and the pages of the open ones on a line of their own that leaves from the section.
 * Rests on the page being read.
 */
function drawSidebar(pointer) {
  const list = document.querySelector(SIDEBAR);
  if (!list || !list.offsetHeight) return;
  const items = [];
  list.querySelectorAll('li').forEach((item) => {
    const section = item.parentElement.closest('li');
    if (!section || section.classList.contains('open')) items.push(item);
    else delete item.dataset.stop;
  });
  if (!items.length) return;
  const drawn = drawIndex(list, items, 8, pointer, (bends) => {
    // the page itself, or its section when that is closed
    const here = items.findLastIndex((item) => item.classList.contains('active') || item.querySelector('li.active'));
    return { here, filled: here < 0 ? 0 : bends[here] };
  });
  const sectionOf = (item) => item.parentElement.closest('li');
  drawLevels(list, items, sectionOf, drawn, (section, pages, bendOf, filled) => {
    const branch = pages[0].parentElement;
    const from = branch.getBoundingClientRect().top - drawn.top;
    const end = bendOf(pages[pages.length - 1]) - from;
    drawTrunk(branch, Math.min(Math.max(filled - from, 0), end), 0, end);
  });
}

/** The page's title and sections, measured in the page. */
function measure() {
  const main = document.querySelector('main');
  const title = main?.querySelector(':scope > h1');
  const sections = main ? [...main.querySelectorAll(':scope > h2')] : [];
  if (!title || sections.length < 2 || window.innerWidth < 768) return null;
  const middle = (el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const line = range.getClientRects()[0] ?? el.getBoundingClientRect();
    return Math.round(line.top + line.height / 2 + window.scrollY);
  };
  return {
    left: Math.round(main.getBoundingClientRect().left),
    start: middle(title),
    stops: sections.map(middle),
    tops: sections.map((el) => el.getBoundingClientRect().top + window.scrollY),
  };
}

/**
 * The line of the logo, drawn as the page is read: a trunk from the title that bends into each section,
 * whose stop lights up when it is reached. It also draws the two indexes, "On This Page" and the sidebar. The look is in lineo-theme.css.
 */
export function ScrollLine() {
  const { asPath } = useRouter();
  const [shape, setShape] = useState(null);
  const svg = useRef(null);

  useEffect(() => {
    let last = '';
    const remeasure = () => {
      const next = measure();
      const key = JSON.stringify(next);
      if (key !== last) setShape(next);
      last = key;
    };
    remeasure();
    // fonts, images and the window's size move the titles
    const resized = new ResizeObserver(remeasure);
    resized.observe(document.body);
    return () => resized.disconnect();
  }, [asPath]);

  useEffect(() => {
    let frame = 0;
    // the index the mouse is on, and its height in the window
    let pointer = { list: null, y: null };
    const update = () => {
      frame = 0;
      drawToc(pointer.list === TOC ? pointer.y : null);
      drawSidebar(pointer.list === SIDEBAR ? pointer.y : null);
      if (!shape || !svg.current) return;
      const where = progress(shape.tops);
      const bends = shape.stops.map((y) => y - BEND);
      const length = bends[bends.length - 1] - shape.start;
      svg.current.style.setProperty('--read', (along(bends, where, shape.start) - shape.start) / length);
      svg.current.querySelectorAll('g').forEach((g, i) => mark(g, i, where.here));
    };
    const schedule = () => {
      frame = frame || requestAnimationFrame(update);
    };
    const point = (event) => {
      const mouse = event.type === 'pointermove' && event.pointerType === 'mouse';
      const list = mouse ? [TOC, SIDEBAR].find((index) => event.target.closest?.(index)) ?? null : null;
      const y = list && event.clientY;
      if (list === pointer.list && y === pointer.y) return;
      pointer = { list, y };
      schedule();
    };
    schedule();
    // sections open and close
    const sidebar = document.querySelector(SIDEBAR);
    const resized = new ResizeObserver(schedule);
    if (sidebar) resized.observe(sidebar);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    window.addEventListener('pointermove', point, { passive: true });
    document.documentElement.addEventListener('pointerleave', point);
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('pointermove', point);
      document.documentElement.removeEventListener('pointerleave', point);
    };
  }, [shape, asPath]);

  if (!shape) return null;
  const { left, start, stops } = shape;
  const end = stops[stops.length - 1] - BEND;
  return (
    <svg ref={svg} key={asPath.split('#')[0]} className="lineo-line" aria-hidden="true" style={{ left }} width="48" height={end + BEND + 16}>
      <line className="track" x1={TRUNK} x2={TRUNK} y1={start} y2={end} />
      <rect className="read" x={TRUNK - 1} y={start} width="2" height={end - start} />
      {stops.map((y) => {
        const bend = `M${TRUNK} ${y - BEND} Q${TRUNK} ${y} ${TRUNK + BEND} ${y} H${STOP - 4}`;
        return (
          <g key={y}>
            <path className="track" d={bend} />
            <path className="read" d={bend} pathLength="1" />
            <circle className="halo" cx={STOP} cy={y} r="9" />
            <circle className="stop" cx={STOP} cy={y} r="4" />
          </g>
        );
      })}
      <circle className="start" cx={TRUNK} cy={start} r="5" />
    </svg>
  );
}
