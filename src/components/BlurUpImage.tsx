import React, { useEffect, useRef, useState } from 'react';
import { ImageOff } from 'lucide-react';

interface BlurUpImageProps {
  src: string;
  alt: string;
  aspectRatio?: string;
  width?: number;
  height?: number;
  priority?: boolean;
  className?: string;
  imgClassName?: string;
  fallbackLabel?: string;
}

export function BlurUpImage({
  src,
  alt,
  aspectRatio = '16 / 9',
  width,
  height,
  priority = false,
  className = '',
  imgClassName = '',
  fallbackLabel = 'Preview unavailable',
}: BlurUpImageProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    setErrored(false);
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [src]);

  return (
    <div
      className={`relative overflow-hidden bg-[#EAEAE6] dark:bg-[#222222] ${className}`}
      style={{ aspectRatio }}
    >
      {/* Low-resolution SVG gradient placeholder matching neutral monochrome studio palette */}
      <div
        aria-hidden="true"
        className={`absolute inset-0 transition-opacity duration-500 ${
          loaded && !errored ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
        style={{
          background:
            'radial-gradient(circle at 22% 25%, rgba(255,255,255,0.45), transparent 55%), linear-gradient(135deg, #252525 0%, #161616 55%, #2b2b28 100%)',
          filter: 'blur(14px)',
          transform: 'scale(1.06)',
        }}
      />

      {!errored ? (
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          width={width}
          height={height}
          loading={priority ? 'eager' : 'lazy'}
          decoding={priority ? 'sync' : 'async'}
          onLoad={() => setLoaded(true)}
          onError={() => setErrored(true)}
          className={`w-full h-full object-cover transition-[opacity,filter,transform] duration-500 ease-out ${
            loaded ? 'opacity-100 blur-0 scale-100' : 'opacity-0 blur-md scale-[1.03]'
          } ${imgClassName}`}
        />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-4 text-center text-[#636363] dark:text-[#A3A3A3]">
          <ImageOff className="w-5 h-5" />
          <span className="text-xs font-medium">{fallbackLabel}</span>
        </div>
      )}
    </div>
  );
}
