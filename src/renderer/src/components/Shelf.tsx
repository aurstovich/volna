import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from './icons';

interface ShelfProps {
  title: string;
  linkTo?: string;
  linkLabel?: string;
  children: ReactNode;
}

export function Shelf({ title, linkTo, linkLabel = 'Все', children }: ShelfProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const update = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    update();
    el.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, [update, children]);

  const scrollBy = (direction: number) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * Math.max(300, el.clientWidth * 0.8), behavior: 'smooth' });
  };

  return (
    <section className="shelf">
      <div className="shelf-header">
        <div className="shelf-title-wrap">
          <h2 className="section-title">{title}</h2>
          {linkTo && (
            <Link to={linkTo} className="shelf-link">
              {linkLabel}
            </Link>
          )}
        </div>
        <div className="shelf-controls">
          <button
            type="button"
            className="shelf-arrow"
            onClick={() => scrollBy(-1)}
            disabled={!canLeft}
            aria-label="Прокрутить назад"
          >
            <Icon name="chevron-left" size={16} />
          </button>
          <button
            type="button"
            className="shelf-arrow"
            onClick={() => scrollBy(1)}
            disabled={!canRight}
            aria-label="Прокрутить вперёд"
          >
            <Icon name="chevron-right" size={16} />
          </button>
        </div>
      </div>
      <div className="shelf-track" ref={trackRef}>
        {children}
      </div>
    </section>
  );
}
