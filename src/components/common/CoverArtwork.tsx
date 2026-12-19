import { useEffect, useState } from 'react';
import { Disc3 } from 'lucide-react';

interface CoverArtworkProps {
  src: string;
  alt: string;
  className?: string;
  roundedClassName?: string;
}

export function CoverArtwork({
  src,
  alt,
  className = 'w-12 h-12',
  roundedClassName = 'rounded-lg',
}: CoverArtworkProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (failed || !src) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`${className} ${roundedClassName} relative overflow-hidden flex items-center justify-center bg-[#1e1e1e] shrink-0`}
      >
        <Disc3 className="w-1/2 h-1/2 text-white/35" aria-hidden="true" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} ${roundedClassName} object-cover shrink-0 bg-[#1e1e1e]`}
    />
  );
}
