import { useRouter } from 'next/router';

import sizes from './screens.json';

/** A screenshot of the UI in the theme of the site: `name` as in docs/screens/shots.mjs. */
export const Shot = ({ name, alt, children }) => {
  const { basePath } = useRouter();
  const [width, height] = sizes[name];
  return (
    <figure className="shot">
      {['light', 'dark'].map((theme) => {
        const src = `${basePath}/screens/${name}-${theme}.webp`;
        return (
          <a key={theme} className={`shot-${theme}`} href={src} target="_blank" rel="noreferrer" title="Open at full size">
            <img src={src} alt={alt} width={width} height={height} loading="lazy" />
          </a>
        );
      })}
      {children && <figcaption>{children}</figcaption>}
    </figure>
  );
};

/** An animation from docs/public. */
export const Clip = ({ src, alt, width, height, children }) => {
  const { basePath } = useRouter();
  return (
    <figure className="shot">
      <img src={`${basePath}/${src}`} alt={alt} width={width} height={height} loading="lazy" style={{ maxWidth: `min(100%, ${width}px)` }} />
      {children && <figcaption>{children}</figcaption>}
    </figure>
  );
};
