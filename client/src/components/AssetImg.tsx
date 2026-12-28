import { useEffect, useState, type ImgHTMLAttributes } from 'react';
import { assetObjectUrl, assetUrlSync } from '../lib/render';

/** An <img> for an image stored in this browser. */
export function AssetImg({ id, alt = '', ...rest }: { id: string; alt?: string } & Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'alt'>) {
  const [src, setSrc] = useState(() => assetUrlSync(id));
  useEffect(() => {
    let alive = true;
    assetObjectUrl(id).then((u) => alive && setSrc(u), () => alive && setSrc(''));
    return () => { alive = false; };
  }, [id]);
  return src ? <img src={src} alt={alt} {...rest} /> : <span className={rest.className} style={rest.style} />;
}
