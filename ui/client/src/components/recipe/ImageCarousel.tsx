import { useEffect, useRef, useState } from 'react';
import { Button } from '@blueprintjs/core';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import { MyImage } from '../helpers/Image';

import './ImageCarousel.scss';

interface IImageCarouselProps {
  images: string[];
  size: number;
  className?: string;
  initialIndex?: number;
  /** arrow keys switch images (for the lightbox) */
  keyboard?: boolean;
  onImageClick?: (index: number) => void;
  /** click next to the image, e.g. to close the lightbox */
  onBackgroundClick?: () => void;
}

/** Swipeable row of images built on CSS scroll-snap; dots and arrows only with several images. */
export function ImageCarousel(props: IImageCarouselProps) {
  const [t] = useTranslation();
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(props.initialIndex ?? 0);
  const count = props.images.length;

  const scrollTo = (i: number, behavior: ScrollBehavior = 'smooth') => {
    const track = trackRef.current;
    if (track) {
      track.scrollTo({ left: i * track.clientWidth, behavior });
    }
  };

  useEffect(() => {
    scrollTo(props.initialIndex ?? 0, 'instant');
  }, [props.initialIndex]);

  useEffect(() => {
    if (!props.keyboard) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') {
        scrollTo(Math.max(index - 1, 0));
      } else if (event.key === 'ArrowRight') {
        scrollTo(Math.min(index + 1, count - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props.keyboard, index, count]);

  const handleScroll = () => {
    const track = trackRef.current;
    if (track && track.clientWidth > 0) {
      setIndex(Math.round(track.scrollLeft / track.clientWidth));
    }
  };

  return (
    <div className={classNames('image-carousel', props.className)}>
      <div className="carousel-track" ref={trackRef} onScroll={handleScroll}>
        {props.images.map((image, i) => (
          <div
            className="carousel-slide"
            key={image}
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                props.onBackgroundClick?.();
              }
            }}
          >
            <MyImage
              image={image}
              size={props.size}
              fallback={false}
              onClick={() => props.onImageClick?.(i)}
            />
          </div>
        ))}
      </div>
      {count > 1 && (
        <>
          <Button
            className="carousel-arrow carousel-previous"
            icon="chevron-left"
            aria-label={t('previousImage')}
            disabled={index === 0}
            onClick={() => scrollTo(index - 1)}
          />
          <Button
            className="carousel-arrow carousel-next"
            icon="chevron-right"
            aria-label={t('nextImage')}
            disabled={index === count - 1}
            onClick={() => scrollTo(index + 1)}
          />
          <div className="carousel-dots">
            {props.images.map((image, i) => (
              <span key={image} className={classNames('dot', { active: i === index })} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
