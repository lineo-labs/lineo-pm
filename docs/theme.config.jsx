import { useConfig } from 'nextra-theme-docs';

import { Clip, Shot } from './components/Shot';

const basePath = process.env.GITHUB_PAGES === 'true' ? '/lineo-pm' : '';
const tagline = 'Project memory for coding agents, built around tasks instead of chats.';

/** The logo inline, so the word follows the theme chosen on the site and not only the system's one. */
const Logo = () => (
  <svg viewBox="0 0 187 64" role="img" aria-label="Lineo" className="lineo-logo">
    <defs>
      <linearGradient id="lineo-tile" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#9a8cff" />
        <stop offset="1" stopColor="#5541d4" />
      </linearGradient>
      <radialGradient id="lineo-halo">
        <stop offset=".45" stopColor="#fff" stopOpacity=".35" />
        <stop offset="1" stopColor="#fff" stopOpacity="0" />
      </radialGradient>
    </defs>
    <rect width="64" height="64" rx="15" fill="url(#lineo-tile)" />
    <g fill="none" stroke="#fff" strokeLinecap="round" strokeWidth="5">
      <path d="M20 14 V34 Q20 44 30 44" />
      <path d="M30 44 H44" strokeOpacity=".38" />
    </g>
    <circle cx="20" cy="14" r="4.6" fill="#fff" />
    <circle cx="20" cy="27.5" r="3.9" fill="#7a68f0" stroke="#fff" strokeWidth="2.6" />
    <circle cx="30" cy="44" r="12" fill="url(#lineo-halo)" />
    <circle cx="30" cy="44" r="5.6" fill="#fff" />
    <circle cx="45" cy="44" r="3.3" fill="#6c5ae6" stroke="#fff" strokeOpacity=".55" strokeWidth="2.3" />
    <g fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M82 11.5 V46" />
      <path d="M95 24 V46" />
      <path d="M108 46 V24 M108 32.6 A9 9 0 0 1 126 32.6 V46" />
      <path d="M137 35 H154.2 A8.6 8.6 0 1 0 151.79 40.93" />
      <circle cx="173.8" cy="35" r="8.6" />
    </g>
    <circle className="lineo-logo-dot" cx="95" cy="13.7" r="3.4" />
  </svg>
);

function Head() {
  const { title } = useConfig();
  const full = !title || title === 'Lineo' ? 'Lineo: project memory for coding agents' : `${title} – Lineo`;
  return (
    <>
      <title>{full}</title>
      <meta property="og:title" content={full} />
      <meta name="description" content={tagline} />
      <meta property="og:description" content={tagline} />
      <link rel="icon" type="image/svg+xml" href={`${basePath}/logo-mark.svg`} />
    </>
  );
}

const config = {
  components: { Clip, Shot },
  logo: <Logo />,
  head: Head,
  // the violet of the logo
  color: {
    hue: 249,
    saturation: { light: 72, dark: 100 },
    lightness: { light: 56, dark: 76 },
  },
  backgroundColor: { light: '255,255,255', dark: '9,9,11' },
  project: {
    link: 'https://github.com/lineo-labs/lineo-pm'
  },
  docsRepositoryBase: 'https://github.com/lineo-labs/lineo-pm',
  sidebar: {
    defaultMenuCollapseLevel: 1,
  },
  footer: {
    content: 'Lineo Documentation © 2026'
  }
};

export default config;
